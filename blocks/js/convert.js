// Blocks <-> mloop code. write() turns the stacks into a program; read() goes back.
// Whatever has no block of its own stays as a "code" block, so nothing is lost.
// Bloques <-> código; lo que no tiene bloque propio queda como bloque "código".

import { Parser, parse, print, exprText, CONSTANTS, BUILTINS, cleanName } from './lang.js';
import { DEFS, argsOf, count, create, fill, pinNumber, pinFits, isSocket } from './defs.js';

const num = text => ({ t: 'num', text: String(text) });
const name = text => ({ t: 'name', name: text });
const str = (...parts) => ({ t: 'str', parts });
const call = (fn, ...args) => ({ t: 'call', name: fn, args });
const NUMBER = /^-?(\d(_?\d)*(\.\d+)?|0x[0-9a-f_]+|0b[01_]+)$/i;

// ---- NeoPixel library, added to the program only when its blocks are used ----

const LIBRARY = parse(`pio ws2812 {
.side_set 1
.wrap_target
next:
    out x, 1 side 0 [2]
    jmp !x zero side 1 [1]
    jmp next side 1 [4]
zero:
    nop side 0 [4]
.wrap
}
let neo_sm = 0
let neo = []
fn neo_begin(pin, n) {
    neo = list(n, 0)
    neo_sm = pio.start(ws2812, side=pin, autopull=24, out_shift="left", join="tx", freq=8000000)
    neo_show()
}
fn neo_show() {
    pio.put(neo_sm, neo)
    sleep(1)
}
fn rgb(r, g, b) => (g << 24) | (r << 16) | (b << 8)
fn rainbow(h) {
    let c = h % 85 * 3
    if h % 255 < 85 { return rgb(255 - c, c, 0) }
    if h % 255 < 170 { return rgb(0, 255 - c, c) }
    return rgb(c, 0, 255 - c)
}`).map(node => ({ node, name: node.name, text: print([node]).text }));
const STRIP = ['ws2812', 'neo_sm', 'neo', 'neo_begin', 'neo_show'];
const NEEDS = { neo_begin: STRIP, neo_set: STRIP, neo_fill: STRIP, neo_show: STRIP, rgb: ['rgb'], rainbow: ['rgb', 'rainbow'] };
const LIB_NAMES = new Set(LIBRARY.map(i => i.name));

// Adds the library to a program that uses it without having it
export function withLibrary(text) {
  const has = new Set(), uses = new Set();
  walk(parse(text), n => {
    if (n.t === 'fn') has.add(n.name);
    if (n.t === 'call' && n.name in NEEDS && !has.has(n.name)) for (const x of NEEDS[n.name]) uses.add(x);
  });
  const pieces = LIBRARY.filter(i => uses.has(i.name) && !has.has(i.name)).map(i => i.text);
  return pieces.length ? pieces.join('') + '\n' + text : text;
}

// ---- Templates / plantillas ----

const isValue = def => def.kind === 'value' || def.kind === 'bool';
function compile(def, text) {
  const p = new Parser(text, true);
  return isValue(def) ? p.expr() : p.program()[0];
}
const PATTERNS = new Map(); // type -> [{ option, pattern }], the first one writes
const READ = { expr: new Map(), stmt: new Map() };
function key(n) {
  if (n.t === 'expr') return 'expr ' + key(n.e);
  return n.t + ' ' + (n.t === 'call' ? n.name : n.op ?? '');
}
for (const def of [...DEFS.values()].sort((a, b) => !!b.first - !!a.first)) {
  if (!def.code || def.kind === 'pio') continue;
  const list = [];
  if (typeof def.code === 'string') {
    for (const text of [def.code, ...def.also ?? []]) list.push({ pattern: compile(def, text) });
  } else {
    for (const [option, text] of Object.entries(def.code)) {
      if (option !== 'by') list.push({ option, pattern: compile(def, text) });
    }
  }
  PATTERNS.set(def.type, list);
  if (def.kind === 'hat' || def.type === 'after') continue; // read as events
  for (const { option, pattern } of list) {
    const table = isValue(def) ? READ.expr : READ.stmt, k = key(pattern);
    if (!table.has(k)) table.set(k, []);
    table.get(k).push({ def, option, pattern });
  }
}

// Does the tree have the shape of the template? The holes keep what they matched
function fits(p, n, holes) {
  if (p?.t === 'hole') {
    holes[p.name] = n;
    return n !== undefined && n !== null;
  }
  if (Array.isArray(p)) return Array.isArray(n) && p.length === n.length && p.every((x, i) => fits(x, n[i], holes));
  if (p && typeof p === 'object') {
    return !!n && typeof n === 'object' && !(n.named && !p.named) &&
      Object.keys(p).every(k => k === 'start' || k === 'end' || fits(p[k], n[k], holes));
  }
  if (typeof p === 'string' && p[0] === '$') {
    holes[p.slice(1)] = typeof n === 'string' ? name(n) : n;
    return typeof n === 'string';
  }
  return p === n || (p == null && n == null);
}
function build(p, get) {
  if (p?.t === 'hole') return get(p.name);
  if (Array.isArray(p)) return p.map(x => build(x, get));
  if (p && typeof p === 'object') {
    return Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'start' && k !== 'end').map(([k, v]) => [k, build(v, get)]));
  }
  return typeof p === 'string' && p[0] === '$' ? get(p.slice(1)).name : p;
}

// Visits every node of a tree, parents first / recorre el árbol
function walk(n, visit) {
  if (Array.isArray(n)) {
    for (const x of n) walk(x, visit);
    return;
  }
  if (!n || typeof n !== 'object') return;
  if (n.t && visit(n) === false) return;
  for (const [k, v] of Object.entries(n)) if (v && typeof v === 'object' && k !== 'lines') walk(v, visit);
}

export function* blocksIn(list) {
  for (const b of list) {
    yield b;
    for (const sub of Object.values(b.subs)) if (sub) yield* blocksIn([sub]);
    for (const body of Object.values(b.bodies)) yield* blocksIn(body);
  }
}

// Takes time or waits: events must be ready before it / tarda o espera
const SLOW = new Set(['sleep', 'sleep_us', 'pio.get', 'i2c.read', 'i2c.read_reg']);
function isLong(node, slowFns) {
  let long = false;
  walk(node, n => {
    if (['loop', 'times', 'while', 'for', 'each', 'raw'].includes(n.t)) long = true;
    if (n.t === 'call' && (SLOW.has(n.name) || slowFns.has(n.name))) long = true;
    return !long;
  });
  return long;
}
function slowFunctions(fns) { // also those that call a slow one
  const slow = new Set();
  for (let again = true; again;) {
    again = false;
    for (const f of fns) if (!slow.has(f.name) && isLong(f.body, slow)) { slow.add(f.name); again = true; }
  }
  return slow;
}

const EVENTS = { on_button: 'pin.on', on_pin: 'pin.on', every: 'every' };
const PULLUP = new Set(['button', 'on_button']); // a button to GND needs a pull-up

export function pullups(stacks) {
  const pins = new Set();
  for (const s of stacks) {
    for (const b of blocksIn(s.blocks)) {
      if (PULLUP.has(b.type) && !b.subs.pin && pinNumber(b.args.pin) >= 0) pins.add(b.args.pin);
    }
  }
  return pins;
}

// ======== Code to blocks / de código a bloques ========

class Reader {
  constructor(program) {
    this.lib = new Set();
    const seen = new Set();
    // Library pieces are taken out; the blocks bring them back
    program = program.filter(n => {
      const item = n.name && LIBRARY.find(i => i.name === n.name);
      if (!item || seen.has(n.name) || print([n]).text !== item.text) return true;
      seen.add(n.name);
      return false;
    });
    if (STRIP.every(n => seen.has(n))) for (const t of ['neo_begin', 'neo_set', 'neo_fill', 'neo_show']) this.lib.add(t);
    if (seen.has('rgb')) this.lib.add('rgb');
    if (seen.has('rgb') && seen.has('rainbow')) this.lib.add('rainbow');

    this.fns = new Map();
    this.pios = new Map();
    this.main = [];
    this.notes = new Map(); // notes above a function belong to it
    let notes = [];
    for (const n of program) {
      if (n.t === 'note') { notes.push(n); continue; }
      const home = n.t === 'fn' ? this.fns : n.t === 'pio' ? this.pios : null;
      if (home && !home.has(n.name)) {
        home.set(n.name, n);
        this.notes.set(n, notes);
      } else this.main.push(...notes, home ? { t: 'raw', text: print([n]).text.trimEnd() } : n);
      notes = [];
    }
    this.main.push(...notes);

    this.uses = new Map(); // how many times each function is named
    walk(program, n => {
      if (n.t === 'name' || n.t === 'call') this.uses.set(n.name, (this.uses.get(n.name) ?? 0) + 1);
    });
    this.globals = new Set();
    walk(this.main, n => { if (['let', 'assign', 'for', 'each'].includes(n.t)) this.globals.add(n.name); });
    this.local = null; // names of the current function
  }

  read() {
    const stacks = [], events = [];
    const slow = slowFunctions([...this.fns.values()]);
    let start = this.main.findIndex(n => isLong(n, slow));
    if (start < 0) start = this.main.length;
    const settled = !this.main.slice(0, start).some(n => ['cancel', 'pin.off'].includes(n.e?.name));
    const rest = this.main.filter((n, i) => {
      const hat = i < start && settled && this.event(n);
      if (hat) events.push(hat);
      return !hat;
    });
    const blocks = this.list(rest);
    if (blocks.length) stacks.push({ blocks: [create('start'), ...blocks] });
    stacks.push(...events);
    for (const f of this.fns.values()) if (!f.taken) stacks.push(this.fn(f));
    for (const p of this.pios.values()) stacks.push(this.pio(p));

    // "pin.mode(15, IN_PULLUP)" is written again by the button blocks
    const auto = pullups(stacks), main = stacks[0]?.blocks;
    if (main?.[0].type === 'start') {
      stacks[0].blocks = main.filter(b => !(b.type === 'pin_mode' && b.args.mode === 'IN_PULLUP' && !b.subs.pin && auto.has(b.args.pin)));
      if (stacks[0].blocks.length === 1 && stacks.length > 1) stacks.shift();
    }
    return { stacks };
  }

  // The body of a function used only here, or null / función usada solo aquí
  handler(node) {
    const f = node?.t === 'name' && this.fns.get(node.name);
    return f && !f.params.length && !f.taken && this.uses.get(f.name) === 1 && !this.returns(f) ? f : null;
  }
  returns(f) {
    let value = false;
    walk(f.body, n => { if (n.t === 'return' && n.value) value = true; });
    return value;
  }
  event(n) {
    if (n.t !== 'expr' || n.e.t !== 'call') return null;
    const [a, edge, fn, quiet] = n.e.args;
    if (n.e.name === 'every' && n.e.args.length === 2 && this.handler(edge)) return this.hat('every', { ms: a }, edge);
    if (n.e.name !== 'pin.on' || !this.handler(fn) || !(edge.name in { RISE: 1, FALL: 1, CHANGE: 1 })) return null;
    if (quiet && !(quiet.t === 'num' && Number(quiet.text) > 0)) return null;
    const hat = this.hat(quiet ? 'on_button' : 'on_pin', { pin: a, edge }, fn);
    if (quiet && quiet.text !== '50') hat.blocks[0].quiet = quiet.text;
    return hat;
  }
  hat(type, args, fn) {
    const f = this.handler(fn);
    f.taken = true;
    const b = create(type, {}, { fn: f.name });
    for (const [k, node] of Object.entries(args)) this.arg(b, k, DEFS.get(type).args[k], node);
    return { blocks: [b, ...this.body(f)] };
  }
  body(f) {
    this.local = { params: new Set(f.params.map(p => p.name)), names: new Set() };
    walk(f.body, n => { if (n.t === 'let') this.local.names.add(n.name); });
    const list = [...(this.notes.get(f) ?? []).map(n => this.stmt(n)), ...this.list(f.body)];
    this.local = null;
    return list;
  }
  fn(f) {
    const b = create('fn', { name: f.name }, { params: f.params.map(p => p.name) });
    if (f.params.some(p => p.def)) b.defs = f.params.map(p => p.def ? exprText(p.def) : '');
    // "fn f() => print(1)": nothing useful to return
    const only = f.body.length === 1 && f.body[0];
    if (only?.t === 'return' && only.value?.t === 'call' && ['print', 'write', 'led', 'sleep', 'tone', 'servo', 'pwm',
      'pin.write', 'pin.toggle', 'pin.mode', 'pio.put', 'push', 'i2c.write', 'spi.write', 'uart.write'].includes(only.value.name)) {
      f.body = [{ t: 'expr', e: only.value }];
    }
    return { blocks: [fill(b), ...this.body(f)] };
  }
  pio(p) {
    const lines = p.lines.map(readPio);
    return { blocks: [create('pio', { name: p.name }), ...(this.notes.get(p) ?? []).map(n => create('pio_note', { t: n.text })), ...lines] };
  }

  list(nodes) { return nodes.map(n => this.stmt(n)); }

  stmt(n) {
    if (n.t === 'note') return create('note', { t: n.text });
    if (n.t === 'raw') return create('code', { t: n.text });
    if (n.t === 'let' && !this.local) n = { ...n, t: 'assign', index: null, op: '=' };
    if (n.t === 'assign' && !n.index && n.op === '=' && this.local && !this.globals.has(n.name) && !this.local.params.has(n.name)) {
      n = { t: 'let', name: n.name, value: n.value }; // a new name inside a function is local
    }
    if (n.t === 'if') {
      const b = create('if', {}, { n: n.clauses.length - 1, other: !!n.other });
      n.clauses.forEach((c, i) => {
        this.arg(b, 'c' + i, { k: 'bool' }, c.cond);
        b.bodies['do' + i] = this.list(c.body);
      });
      if (n.other) b.bodies.other = this.list(n.other);
      return b;
    }
    if (n.t === 'expr' && n.e.t === 'call') {
      const { name: fn, args } = n.e;
      if (fn === 'print' && args.length) return this.many('print', args);
      if (this.fns.has(fn)) return this.many('call', args, { fn });
      const f = fn === 'after' && args.length === 2 && this.handler(args[1]);
      if (f) {
        f.taken = true;
        const b = create('after', {}, { fn: f.name });
        this.arg(b, 'ms', DEFS.get('after').args.ms, args[0]);
        const local = this.local;
        b.bodies.do = this.body(f);
        this.local = local;
        return b;
      }
    }
    const b = this.match(READ.stmt, n);
    if (b) return b;
    if (n.t === 'expr') {
      const run = create('run');
      this.arg(run, 'x', { k: 'any', d: '' }, n.e);
      return run;
    }
    return create('code', { t: print([n]).text.trimEnd() });
  }

  many(type, args, more = {}) {
    const b = create(type, more, { n: args.length });
    args.forEach((a, i) => this.arg(b, 'a' + i, { k: 'any', d: '' }, a));
    return b;
  }

  match(table, n) {
    for (const { def, option, pattern } of table.get(key(n)) ?? []) {
      if (def.lib && !this.lib.has(def.type)) continue;
      const holes = {};
      if (!fits(pattern, n, holes)) continue;
      const b = create(def.type);
      if (option !== undefined) b.args[def.code.by] = option;
      const good = Object.entries(def.args).every(([k, spec]) => {
        if (spec.k === 'param') return true;
        if (holes[k] === undefined) {
          if (def.miss?.[k]) b.args[k] = def.miss[k];
          return true;
        }
        if (spec.k !== 'body') return this.arg(b, k, spec, holes[k]);
        b.bodies[k] = this.list(holes[k]);
        return true;
      });
      if (good) return b;
    }
    return null;
  }

  // Puts a node in an argument: as a plain value when it can, else as a block
  arg(b, k, spec, n) {
    const lit = this.literal(spec, n);
    if (lit !== null) {
      b.args[k] = lit;
      return true;
    }
    if (!isSocket(spec)) return false;
    b.args[k] ??= spec.d ?? '';
    if (spec.k === 'bool' && n.t === 'num') n = { t: 'bool', v: Number(n.text) !== 0 };
    if (spec.k !== 'bool' || n.t !== 'bool' || n.v) b.subs[k] = this.value(n); // an empty one is false
    return true;
  }
  literal(spec, n) {
    const text = n.t === 'num' ? n.text : n.t === 'name' ? n.name : n.t === 'bool' ? String(n.v) : null;
    const plain = n.t === 'str' && n.parts.length === 1 && typeof n.parts[0] === 'string' ? n.parts[0] : null;
    switch (spec.k) {
      case 'num': return n.t === 'num' ? text : null;
      case 'str': return plain !== null && !/[\n\r\t\0]/.test(plain) ? plain : null;
      case 'any':
        if (spec.list) return n.t === 'list' && !n.items.length ? '' : null;
        return n.t === 'num' ? text : plain && !NUMBER.test(plain) && plain === plain.trim() && !/[\n\r\t\0]/.test(plain) ? plain : null;
      case 'pin': return (n.t === 'num' && /^\d+$/.test(text) && text < 30) || (text === 'LED' && !this.globals.has(text)) ? text : null;
      case 'level': return { HIGH: 'HIGH', LOW: 'LOW', true: 'HIGH', false: 'LOW', 1: 'HIGH', 0: 'LOW' }[text] ?? null;
      case 'menu': return n.t !== 'str' && text in spec.o ? text : null;
      case 'var': return n.t === 'name' && !(n.name in CONSTANTS) ? text : null;
      case 'fn': return n.t === 'name' && this.fns.has(text) ? text : null;
      case 'color':
        if (text === '0') return '#000000';
        if (n.t !== 'call' || n.name !== 'rgb' || !this.lib.has('rgb')) return null;
        if (!n.args.every(a => a.t === 'num' && /^\d+$/.test(a.text) && a.text < 256)) return null;
        return '#' + n.args.map(a => Number(a.text).toString(16).padStart(2, '0')).join('');
    }
    return null;
  }

  value(n) {
    if (n.t === 'raw') return create('code_value', { t: n.text });
    if (n.t === 'str') {
      const parts = n.parts.flatMap(p => p.t === 'str' ? p.parts : [p]);
      if (parts.every(p => typeof p === 'string')) return create('text', { s: parts.join('') });
      return this.join(parts);
    }
    if (n.t === 'bin' && n.op === '+') { // "a" + b is a text too
      const terms = [];
      let e = n;
      for (; e.t === 'bin' && e.op === '+'; e = e.a) terms.unshift(e.b);
      terms.unshift(e);
      const first = terms.findIndex(t => t.t === 'str');
      if (first >= 0) {
        const sum = terms.slice(0, first);
        const head = sum.length ? [sum.reduce((a, b) => ({ t: 'bin', op: '+', a, b }))] : [];
        return this.join([...head, ...terms.slice(first).flatMap(t => t.t === 'str' ? t.parts : [t])]);
      }
    }
    if (n.t === 'list') return this.many('list', n.items);
    if (n.t === 'name') {
      const known = this.globals.has(n.name) || this.local?.params.has(n.name) || this.local?.names.has(n.name);
      if (known || !(n.name in CONSTANTS || this.fns.has(n.name) || this.pios.has(n.name))) return create('var', { v: n.name });
    }
    if (n.t === 'call') {
      if (this.fns.has(n.name)) return this.many('call_value', n.args, { fn: n.name });
      if (n.name === 'pio.start' && n.args[0]?.t === 'name' && this.pios.has(n.args[0].name)) {
        const b = this.pioStart(n);
        if (b) return b;
      }
    }
    return this.match(READ.expr, n) ?? create('code_value', { t: exprText(n) });
  }
  join(parts) {
    const b = create('join', {}, { n: parts.length });
    parts.forEach((p, i) => {
      if (typeof p === 'string') b.args['a' + i] = p;
      else if (p.t === 'num' && /^-?(0|[1-9]\d{0,8})$/.test(p.text)) b.args['a' + i] = p.text;
      else {
        b.args['a' + i] = '';
        b.subs['a' + i] = this.value(p);
      }
    });
    return b;
  }
  pioStart(n) {
    const b = create('pio_start', { prog: n.args[0].name }, { n: n.named?.length ?? 0 });
    (n.named ?? []).forEach(([k], i) => { b.args['k' + i] = k; });
    const specs = argsOf(b);
    const good = (n.named ?? []).every(([k, v], i) => {
      const spec = specs['a' + i];
      if (!(k in specs['k' + i].o)) return false;
      if (spec.k !== 'menu') return this.arg(b, 'a' + i, spec, v);
      const text = v.t === 'str' ? v.parts[0] : null;
      b.args['a' + i] = text;
      return text in spec.o;
    });
    return good ? fill(b) : null;
  }
}

const PIO_FORMS = [
  ['pio_nop', /^nop$/, []],
  ['pio_set', /^set (pins|x|y|pindirs) ?,? ?(.+)$/, ['dest', 'n']],
  ['pio_out', /^out (pins|x|y|null|pindirs|pc|isr|exec) ?,? ?(.+)$/, ['dest', 'n']],
  ['pio_in', /^in (pins|x|y|null|isr|osr) ?,? ?(.+)$/, ['src', 'n']],
  ['pio_mov', /^mov (pins|x|y|exec|pc|isr|osr) ?,? ?(!|~|::|) ?(pins|x|y|null|status|isr|osr)$/, ['dest', 'how', 'src']],
  ['pio_jmp', /^jmp (?:(! ?x|x ?--|! ?y|y ?--|x ?!= ?y|pin|! ?osre) ?,? ?)?([A-Za-z_]\w*|\d+)$/, ['cond', 'to']],
  ['pio_wait', /^wait (?:([01]) )?(pin|gpio|irq) ?,? ?(.+)$/, ['v', 'src', 'n']],
  ['pio_pull', /^pull(?: (ifempty))?(?: (block|noblock))?$/, ['if', 'block']],
  ['pio_push', /^push(?: (iffull))?(?: (block|noblock))?$/, ['if', 'block']],
  ['pio_irq', /^irq (?:(set|nowait|wait|clear) )?(.+)$/, ['how', 'n']],
  ['pio_wrap', /^(\.wrap_target|\.wrap)$/, ['w']],
  ['pio_side', /^\.side_set ([1-5])(?: (opt|pindirs))?$/, ['n', 'opt']],
];
function readPio(line) {
  if (line.note !== undefined) return create('pio_note', { t: line.note });
  if (line.label) return create('pio_label', { name: line.label });
  let code = line.code, side = '', delay = '';
  code = code.replace(/ ?\[([^\]]*)\]/, (_, v) => { delay = v.trim(); return ''; })
    .replace(/ (?:side|sideset) (\S+)/, (_, v) => { side = v; return ''; }).trim();
  for (const [type, form, names] of PIO_FORMS) {
    const m = code.match(form);
    if (!m) continue;
    const b = create(type), specs = argsOf(b);
    const good = names.every((k, i) => {
      let v = m[i + 1];
      if (v === undefined) return true; // the default of the block
      if (k === 'cond' || k === 'how') v = v.replace(/ /g, '').replace('~', '!').replace('nowait', 'set');
      b.args[k] = v;
      return specs[k].k !== 'menu' || v in specs[k].o;
    });
    if (!good || ((side || delay) && !specs.side)) continue;
    if (specs.side) Object.assign(b.args, { side, delay });
    return b;
  }
  return create('pio_raw', { t: line.code });
}

export const read = text => new Reader(parse(text)).read();

// Typed in a socket: "2 * x" becomes blocks / una fórmula escrita se vuelve bloques
export function readValue(text, fns = new Map()) {
  const [node] = parse('print(' + text + ')');
  const r = new Reader([node]);
  r.fns = new Map([...fns].map(([k, f]) => [k, { name: k, params: f.params.map(p => ({ name: p })) }]));
  r.lib = new Set(['rgb', 'rainbow']);
  return node.e?.name === 'print' && node.e.args.length === 1 ? r.value(node.e.args[0]) : null;
}

// ======== Blocks to code / de bloques a código ========

class Writer {
  constructor(stacks) {
    this.stacks = stacks;
    this.problems = [];
    this.lib = new Set();
    this.names = new Set(); // functions and PIO programs in use
    this.fns = [];
    this.fnBlocks = functionsOf(stacks);
  }

  problem(b, key, data = {}) { this.problems.push({ id: b.id, key, ...data }); }

  write() {
    const heads = type => this.stacks.filter(s => s.blocks[0]?.type === type);
    const order = (a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0);
    for (const s of heads('fn')) {
      const f = s.blocks[0];
      if (this.names.has(f.args.name)) this.problem(f, 'twice', { name: f.args.name });
      this.names.add(f.args.name);
    }
    for (const s of heads('pio')) this.names.add(s.blocks[0].args.name);

    const main = heads('start').sort(order).flatMap(s => this.list(s.blocks.slice(1)));
    for (const s of heads('fn')) this.fns.push(this.fn(s));
    const events = Object.keys(EVENTS).flatMap(heads).sort(order).map(s => this.event(s));
    const pios = heads('pio').map(s => this.pio(s));
    main.unshift(...this.declare(main));
    for (const p of [...pullups(this.stacks)].sort((a, b) => a - b).reverse()) {
      let set = false;
      walk([main, this.fns], n => {
        if (n.t === 'call' && n.name === 'pin.mode' && exprText(n.args[0]) === p) set = true;
      });
      if (!set) main.unshift({ t: 'expr', e: call('pin.mode', num(p), name('IN_PULLUP')) });
    }
    const slow = slowFunctions(this.fns);
    let at = main.findIndex(n => isLong(n, slow));
    if (at < 0) at = main.length;
    main.splice(at, 0, ...events);
    const early = pios.filter(p => {
      // A PIO program may use a variable of the program: it goes after it
      const words = p.lines.map(l => l.code ?? '').join(' ');
      const last = main.findLastIndex(n => n.t === 'let' && new RegExp(`\\b${n.name}\\b`).test(words));
      if (last >= 0) main.splice(last + 1, 0, p);
      return last < 0;
    });

    const library = LIBRARY.filter(i => this.lib.has(i.name)).map(i => i.node);
    const parts = [library, early, ...this.fns.map(f => [f]), main].filter(p => p.length);
    const program = parts.flatMap((p, i) => i ? [{ t: 'blank' }, ...p] : p);
    const { text, at: nodes } = print(program);
    return { text, lines: nodes.map(n => n?.block ?? null), problems: this.problems };
  }

  // Decides where each variable is born: at its first "set" when everything else
  // comes after it, or at the top / dónde nace cada variable
  declare(main) {
    const inFns = new Set(), lists = new Set(), names = new Set(), born = new Set(), raws = [];
    const fnNames = new Set(this.fns.map(f => f.name));
    const scan = (nodes, locals, found) => walk(nodes, n => {
      if (n.t === 'for' || n.t === 'each') locals.add(n.name);
      if (n.t === 'times' && n.index) locals.add('i');
      if (n.t === 'try' && n.name) locals.add(n.name);
      if (n.t === 'let') locals.add(n.name);
      if (n.t === 'assign') { found.add(n.name); if (n.index) lists.add(n.name); }
      if (n.t === 'name') found.add(n.name);
      if (n.t === 'call' && ['push', 'insert', 'remove', 'pop', 'clear', 'len', 'join', 'sort'].includes(n.name) && n.args[0]?.t === 'name') lists.add(n.args[0].name);
      if (n.t === 'each' && n.list.t === 'name') lists.add(n.list.name);
      if (n.t !== 'raw') return;
      if (nodes !== main) raws.push(n.text);
      // Code written by hand may create its own names: let [a, b] = ...
      for (const m of n.text.matchAll(/\b(?:let|const|var|val|mut)\s*(?:[[(]([^\])]*)[\])]|(\w+))/g)) {
        for (const v of (m[1] ?? m[2]).split(',')) (nodes === main ? born : locals).add(v.trim());
      }
    });
    const mentions = (text, v) => new RegExp(`\\b${v}\\b`).test(text);
    for (const f of this.fns) {
      const locals = new Set(f.params.map(p => p.name)), found = new Set();
      scan(f.body, locals, found);
      for (const v of found) if (!locals.has(v)) inFns.add(v);
    }
    const loops = new Set();
    scan(main, loops, names);
    for (const v of names) if (raws.some(text => mentions(text, v))) inFns.add(v);
    const skip = v => v in CONSTANTS || this.names.has(v) || fnNames.has(v) || LIB_NAMES.has(v);
    const uses = (node, v) => {
      let n = 0;
      walk(node, x => { if (x.t === 'raw' ? mentions(x.text, v) : x.name === v && ['name', 'assign'].includes(x.t)) n++; });
      return n;
    };
    const callsFn = node => {
      let yes = false;
      walk(node, x => { if (x.t === 'call' && fnNames.has(x.name)) yes = true; });
      return yes;
    };
    // First assignment in reading order, with the list that holds it
    const first = (list, v) => {
      for (let i = 0; i < list.length; i++) {
        const n = list[i];
        if (!uses(n, v)) continue;
        if (n.t === 'assign' && n.name === v) return n.op === '=' && !n.index && !uses(n.value, v) ? { list, i } : null;
        for (const inner of [n.body, n.handler, n.other, ...(n.clauses ?? []).map(c => c.body)]) {
          if (Array.isArray(inner) && uses(inner, v)) {
            return uses(n, v) === uses(inner, v) ? first(inner, v) : null;
          }
        }
        return null;
      }
      return null;
    };
    const slow = slowFunctions(this.fns), lets = [];
    for (const v of new Set([...names, ...inFns])) {
      if (skip(v) || born.has(v)) continue;
      const total = uses(main, v), f = total ? first(main, v) : null;
      const covered = f && f.list.slice(f.i).reduce((n, x) => n + uses(x, v), 0) === total;
      const before = f && f.list.slice(0, f.i + 1);
      if (covered && (!inFns.has(v) || (f.list === main && !before.some(n => callsFn(n) || isLong(n, slow))))) {
        const n = f.list[f.i];
        f.list[f.i] = { t: 'let', name: v, value: n.value, block: n.block };
      } else if (loops.has(v) && !inFns.has(v) && this.bornInside(main, v)) continue;
      else lets.push({ t: 'let', name: v, value: lists.has(v) ? { t: 'list', items: [] } : num(0) });
    }
    return lets;
  }
  // The variable of a "for" needs nothing else while it is used inside it
  bornInside(list, v) {
    let outside = false;
    walk(list, n => {
      if ((n.t === 'for' || n.t === 'each') && n.name === v) return false;
      if (n.t === 'times' && n.index && v === 'i') return false;
      if (n.t === 'try' && n.name === v) return false;
      if (n.name === v && ['name', 'assign'].includes(n.t)) outside = true;
    });
    return !outside;
  }

  unique(wanted) {
    let n = wanted;
    for (let i = 2; this.names.has(n) || BUILTINS.has(n) || LIB_NAMES.has(n); i++) n = wanted.slice(0, 20) + '_' + i;
    this.names.add(n);
    return n;
  }
  fn(s) {
    const b = s.blocks[0];
    const params = b.params.map((p, i) => ({ name: p, def: b.defs?.[i] ? new Parser(b.defs[i]).expr() : null }));
    return { t: 'fn', name: b.args.name, params, body: this.list(s.blocks.slice(1)), block: b.id };
  }
  event(s) {
    const b = s.blocks[0], a = b.args;
    const label = b.type === 'every' ? `every_${/^\d+$/.test(a.ms) && !b.subs.ms ? a.ms : 'some'}_ms`
      : { on_button: { FALL: 'press', RISE: 'release', CHANGE: 'button' }, on_pin: { FALL: 'fall', RISE: 'rise', CHANGE: 'change' } }[b.type][a.edge] + '_' + (b.subs.pin ? 'pin' : a.pin);
    const fn = this.handler(b, label, s.blocks.slice(1));
    const node = this.template(b, { fn });
    if (b.type === 'on_button' && b.quiet) node.e.args[3] = num(b.quiet);
    return node;
  }
  handler(b, label, body) {
    const fn = this.unique(b.fn && !this.names.has(b.fn) ? b.fn : label);
    this.fns.push({ t: 'fn', name: fn, params: [], body: this.list(body), block: b.id });
    return name(fn);
  }
  pio(s) {
    const sides = s.blocks.some(b => b.type === 'pio_side' && b.args.opt !== 'opt'); // then every line needs one
    const lines = s.blocks.slice(1).filter(b => b.type !== 'pio_note' || b.args.t).map(b => {
      const a = b.args;
      if (b.type === 'pio_note') return { note: a.t };
      if (b.type === 'pio_label') return { label: a.name, block: b.id };
      let code = b.type === 'pio_raw' ? a.t : DEFS.get(b.type).code.replace(/\$(\w+)/g, (_, k) => a[k] === 'block' ? '' : a[k]);
      if (a.side || (sides && a.side === '')) code += ` side ${a.side || 0}`;
      if (a.delay && a.delay !== '0') code += ` [${a.delay}]`;
      return { code: code.replace(/\s+/g, ' ').trim(), block: b.id };
    });
    if (!lines.some(l => l.code && l.code[0] !== '.')) this.problem(s.blocks[0], 'pio_empty');
    return { t: 'pio', name: s.blocks[0].args.name, lines, block: s.blocks[0].id };
  }

  list(blocks) {
    const out = [];
    blocks.forEach((b, i) => {
      const n = this.stmt(b);
      n.block = b.id;
      out.push(n);
      if (b.type === 'forever' && i < blocks.length - 1 && !this.breaks(b)) this.problem(blocks[i + 1], 'never');
    });
    return out;
  }
  breaks(b) { // does this loop have a way out?
    return b.bodies.do.some(x => x.type === 'break' || x.type === 'return' || x.type === 'leave' || x.type === 'code' ||
      (['if', 'try'].includes(x.type) && Object.values(x.bodies).some(body => this.breaks({ bodies: { do: body } }))));
  }

  need(b) {
    for (const n of NEEDS[b.type] ?? []) this.lib.add(n);
  }

  stmt(b) {
    const a = b.args;
    this.need(b);
    switch (b.type) {
      case 'note': return { t: 'note', text: a.t };
      case 'code':
        try { parse(a.t); } catch (e) { this.problem(b, e.key ?? 'syntax'); }
        return { t: 'raw', text: a.t };
      case 'run': return { t: 'expr', e: this.arg(b, 'x') };
      case 'print': return { t: 'expr', e: call('print', ...this.items(b)) };
      case 'call': return { t: 'expr', e: this.call(b) };
      case 'if': return {
        t: 'if',
        clauses: Array.from({ length: b.n + 1 }, (_, i) => ({ cond: this.arg(b, 'c' + i), body: this.list(b.bodies['do' + i]) })),
        other: b.other ? this.list(b.bodies.other) : null,
      };
      case 'after': return this.template(b, { fn: this.handler(b, 'later', b.bodies.do) });
    }
    return this.template(b);
  }
  items(b) { return Array.from({ length: count(b) }, (_, i) => this.arg(b, 'a' + i)); }
  call(b) {
    if (!this.names.has(b.args.fn)) this.problem(b, 'no_fn', { name: b.args.fn });
    return call(b.args.fn || 'nada', ...this.items(b));
  }

  template(b, extra = {}) {
    const def = DEFS.get(b.type), specs = def.args;
    const list = PATTERNS.get(b.type);
    const { pattern } = def.code.by ? list.find(p => p.option === b.args[def.code.by]) : list[0];
    return build(pattern, k => extra[k] ?? (specs[k].k === 'body' ? this.list(b.bodies[k]) : this.arg(b, k)));
  }

  value(b) {
    this.need(b);
    switch (b.type) {
      case 'var': return name(b.args.v);
      case 'text': return str(b.args.s);
      case 'list': return { t: 'list', items: this.items(b) };
      case 'call_value': return this.call(b);
      case 'code_value':
        try { return { t: 'raw', text: b.args.t, ok: parse(`print(${b.args.t})`) && undefined }; } catch (e) {
          this.problem(b, e.key ?? 'syntax');
          return { t: 'raw', text: b.args.t };
        }
      case 'join': {
        const parts = [];
        for (let i = 0; i < count(b); i++) {
          const sub = b.subs['a' + i];
          const v = sub ? this.value(sub) : str(b.args['a' + i]);
          for (const p of v.t === 'str' ? v.parts : [v]) {
            if (typeof p === 'string' && typeof parts.at(-1) === 'string') parts.push(parts.pop() + p);
            else if (p !== '') parts.push(p);
          }
        }
        return str(...parts.length ? parts : ['']);
      }
      case 'pio_start': {
        if (!this.names.has(b.args.prog)) this.problem(b, 'no_pio', { name: b.args.prog });
        const node = call('pio.start', name(b.args.prog || 'nada'));
        const specs = argsOf(b);
        node.named = Array.from({ length: count(b) }, (_, i) =>
          [b.args['k' + i], specs['a' + i].k === 'menu' ? str(b.args['a' + i]) : this.arg(b, 'a' + i, specs['a' + i])]);
        return node;
      }
    }
    return this.template(b);
  }

  arg(b, k, spec = argsOf(b)[k]) {
    if (b.subs[k]) return this.value(b.subs[k]);
    const v = b.args[k] ?? spec.d;
    switch (spec.k) {
      case 'num': return num(NUMBER.test(v) ? v : 0);
      case 'any':
        if (spec.list) return { t: 'list', items: [] };
        return NUMBER.test(v) ? num(v) : str(v);
      case 'str': return str(v);
      case 'bool': return { t: 'bool', v: false };
      case 'pin': {
        const pin = pinNumber(v);
        if (!pinFits(spec.role, pin, Number(b.args.bus ?? 0))) this.problem(b, 'pin', { pin: v, role: spec.role });
        return v === 'LED' ? name(v) : num(v);
      }
      case 'color':
        this.lib.add('rgb');
        return call('rgb', ...[1, 3, 5].map(i => num(parseInt(v.slice(i, i + 2), 16))));
      case 'fn':
        if (!this.names.has(v)) this.problem(b, 'no_fn', { name: v });
        return name(v || 'nada');
      case 'menu': return /^\d/.test(v) ? num(v) : name(v);
    }
    return name(v);
  }
}

export const write = stacks => new Writer(stacks).write();

// Function blocks by name, for the call blocks / funciones por nombre
export function functionsOf(stacks) {
  return new Map(stacks.filter(s => s.blocks[0]?.type === 'fn').map(s => [s.blocks[0].args.name, s.blocks[0]]));
}
export function programsOf(stacks) {
  return stacks.filter(s => s.blocks[0]?.type === 'pio').map(s => s.blocks[0].args.name);
}

// Names of the variables in use, in order of appearance / variables en uso
export function variablesOf(stacks) {
  const names = new Set();
  for (const s of stacks) {
    for (const b of blocksIn(s.blocks)) {
      for (const [k, spec] of Object.entries(argsOf(b))) if (spec.k === 'var' && b.args[k]) names.add(b.args[k]);
    }
  }
  return [...names];
}
export { cleanName };
