// mloop text <-> syntax tree. Follows MicroLoop/include/mloop.hpp: same rules for
// new lines, precedence and "{value}" inside texts.
// Texto de mloop <-> árbol, con las mismas reglas que el intérprete.

export const BUILTINS = new Set(`abs adc.read adc.temp adc.volts after atan2 avg bin bootsel bytes cancel ceil chr
clamp clear contains cos cpu.clock cpu.hz cpu.id ends_with every exp float floor hex i2c.open i2c.read i2c.read_reg
i2c.scan i2c.write i2c.write_reg index_of insert int join led len list log lower map max mem.free micros millis min
ord out pin.drive pin.mode pin.off pin.on pin.read pin.toggle pin.write pin_mode pin_read pin_write pins.read
pins.write pio.exec pio.get pio.put pio.ready pio.start pio.stop pop pow print println push pwm pwm.stop pwm.write
random range reboot reg.read reg.write remove replace reverse round seed serialink.read serialink.send servo sin sleep sleep_ms sleep_us slice sort
spi.open spi.read spi.transfer spi.write split sqrt starts_with str sum tan tone trim type uart.open uart.read
uart.ready uart.write upper watchdog watchdog.feed write`.split(/\s+/));

const ALIASES = { out: 'print', println: 'print', pin_mode: 'pin.mode', pin_read: 'pin.read',
  pin_write: 'pin.write', sleep_ms: 'sleep' };

export const CONSTANTS = { HIGH: 1, LOW: 0, IN: 0, OUT: 1, IN_PULLUP: 2, IN_PULLDOWN: 3, OPEN_DRAIN: 4,
  LED: 25, RISE: 1, FALL: 2, CHANGE: 3, PI: Math.PI };

const KEYWORDS = new Set(`break continue const fn for if else let loop mut match return repeat set try catch throw
val var while pio true false nil and or not in step then to print println out write`.split(/\s+/));

export const NAME_MAX = 23;

// A name mloop accepts, from whatever was typed / nombre válido a partir de lo escrito
export function cleanName(text, fallback = 'x') {
  let name = text.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+(?=.)|_+$/g, '').slice(0, NAME_MAX);
  if (!name) return fallback;
  if (/^\d/.test(name)) name = ('n' + name).slice(0, NAME_MAX);
  return isFree(name) ? name : (name + '_').slice(0, NAME_MAX);
}
export const isFree = name => !KEYWORDS.has(name) && !BUILTINS.has(name) && !(name in CONSTANTS);

export class LangError extends Error {
  constructor(key, pos, line) {
    super(key);
    this.key = key;
    this.pos = pos;
    this.line = line;
  }
}

const isAlpha = c => c !== undefined && /[A-Za-z_]/.test(c);
const isDigit = c => c >= '0' && c <= '9';
const isWord = c => isAlpha(c) || isDigit(c);

// op: [name in the tree, precedence]
const OPS = {
  '??': ['??', 1], or: ['or', 2], '||': ['or', 2], and: ['and', 3], '&&': ['and', 3],
  '==': ['==', 5], '!=': ['!=', 5], '<=': ['<=', 5], '>=': ['>=', 5], '<': ['<', 5], '>': ['>', 5],
  '|': ['|', 6], '~': ['~', 7], '&': ['&', 8], '<<': ['<<', 9], '>>': ['>>', 9],
  '+': ['+', 10], '-': ['-', 10], '*': ['*', 11], '/': ['/', 11], '%': ['%', 11], '^': ['^', 12],
};
export const precedence = op => Object.values(OPS).find(o => o[0] === op)[1];

const num = text => ({ t: 'num', text: String(text) });
const call = (name, ...args) => ({ t: 'call', name, args });

export class Parser {
  // In a template, $name stands for any piece / en una plantilla, $nombre es un hueco
  constructor(text, template = false) {
    this.s = text;
    this.p = 0;
    this.paren = 0;
    this.noBar = false;
    this.template = template;
  }

  fail(key, pos = this.p) {
    let line = 1;
    for (let i = 0; i < pos && i < this.s.length; i++) if (this.s[i] === '\n') line++;
    throw new LangError(this.s[pos] === undefined && key === 'syntax' ? 'eof' : key, pos, line);
  }

  // ---- Reading / lectura ----

  at(n = 0) { return this.s[this.p + n]; }
  comment() { return this.at() === '#' || (this.at() === '/' && this.at(1) === '/'); }
  skipLine() { while (this.at() !== undefined && this.at() !== '\n') this.p++; }
  skipSpace() {
    for (;;) {
      const c = this.at();
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === ';') this.p++;
      else if (this.comment()) this.skipLine();
      else return;
    }
  }
  skipInline() {
    if (this.paren) return this.skipSpace();
    while (this.at() === ' ' || this.at() === '\t' || this.at() === '\r') this.p++;
    if (this.comment()) this.skipLine();
  }
  endOfStmt() {
    this.skipInline();
    const c = this.at();
    return c === undefined || c === '\n' || c === ';' || c === '}' || c === ')';
  }
  eat(c) {
    this.skipSpace();
    if (this.at() !== c) return false;
    this.p++;
    return true;
  }
  expect(c) { if (!this.eat(c)) this.fail('syntax'); }
  eatArrow() {
    this.skipInline();
    if ((this.at() !== '-' && this.at() !== '=') || this.at(1) !== '>') return false;
    this.p += 2;
    return true;
  }
  atWord(w) { return this.s.startsWith(w, this.p) && !isWord(this.at(w.length)); }
  eatWord(w) {
    this.skipInline();
    if (!this.atWord(w)) return false;
    this.p += w.length;
    return true;
  }
  hole() {
    if (!this.template || this.at() !== '$' || !isAlpha(this.at(1))) return null;
    const start = ++this.p;
    while (isWord(this.at())) this.p++;
    return { t: 'hole', name: this.s.slice(start, this.p) };
  }
  ident() {
    this.skipSpace();
    const h = this.hole();
    if (h) return '$' + h.name;
    if (!isAlpha(this.at())) this.fail('syntax');
    const start = this.p;
    while (isWord(this.at())) this.p++;
    if (this.p - start > NAME_MAX) this.fail('long', start);
    return this.s.slice(start, this.p);
  }
  skipString() {
    const q = this.at();
    for (this.p++; this.at() !== q; this.p++) {
      if (this.at() === undefined) this.fail('eof');
      if (this.at() === '\\') this.p++;
    }
    this.p++;
  }
  skipToClose(open, close) {
    for (let depth = 1; depth;) {
      this.skipSpace();
      const c = this.at();
      if (c === undefined) this.fail('eof');
      if (c === '"' || c === "'") { this.skipString(); continue; }
      this.p++;
      if (c === open) depth++;
      else if (c === close) depth--;
    }
  }

  // ---- Statements / instrucciones ----

  program() {
    const list = this.statements(false);
    return list;
  }

  // Comments become notes; one after a statement goes before it
  statements(braces) {
    const list = [];
    let lastEnd = -1;
    for (;;) {
      const c = this.at();
      if (c === undefined) {
        if (braces) this.fail('eof');
        return list;
      }
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === ';') { this.p++; continue; }
      if (this.comment()) {
        const start = this.p;
        this.skipLine();
        const text = this.s.slice(start, this.p).replace(/^(#+|\/\/+) ?/, '').trimEnd();
        const same = lastEnd >= 0 && !this.s.slice(lastEnd, start).includes('\n');
        if (text || !same) list.splice(same ? list.length - 1 : list.length, 0, { t: 'note', text });
        continue;
      }
      if (braces && c === '}') {
        this.p++;
        return list;
      }
      const start = this.p;
      const node = this.statement();
      node.start = start;
      node.end = lastEnd = this.p;
      list.push(node);
    }
  }

  block() {
    this.expect('{');
    const paren = this.paren;
    this.paren = 0;
    const list = this.statements(true);
    this.paren = paren;
    if (this.template && list.length === 1 && list[0].t === 'expr' && list[0].e.t === 'hole') return list[0].e;
    return list;
  }

  // "{ ... }", "-> stmt", "=> stmt", "then stmt" or a statement on the same line
  body() {
    this.skipInline();
    if (!this.eatArrow() && !this.eatWord('then') && (this.at() === '\n' || this.at() === undefined)) {
      this.skipSpace();
      if (this.at() !== '{') this.fail('syntax');
    }
    this.skipSpace();
    if (this.at() === '{') return this.block();
    if (this.at() === undefined) this.fail('eof');
    const start = this.p, node = this.statement();
    node.start = start;
    node.end = this.p;
    return [node];
  }

  statement() {
    const start = this.p;
    if (isAlpha(this.at()) || (this.template && this.at() === '$')) {
      const id = this.ident();
      switch (id) {
        case 'break': return { t: 'break' };
        case 'continue': return { t: 'continue' };
        case 'const': case 'let': case 'mut': return this.letStmt(start);
        case 'fn': return this.fnStmt();
        case 'for': return this.forStmt();
        case 'if': return this.ifStmt();
        case 'loop':
          this.skipSpace();
          if (this.at() === '{') return { t: 'loop', body: this.block() };
          return { t: 'times', index: true, count: this.expr(), body: this.body() };
        case 'repeat': return { t: 'times', index: false, count: this.expr(), body: this.body() };
        case 'while': return { t: 'while', cond: this.expr(), body: this.body() };
        case 'match': return this.matchStmt(start);
        case 'return': return { t: 'return', value: this.endOfStmt() ? null : this.expr() };
        case 'throw': return { t: 'throw', value: this.expr() };
        case 'try': return this.tryStmt();
        case 'set':
          this.skipInline();
          if (isAlpha(this.at())) {
            const name = this.ident();
            if (!this.eatWord('to')) this.assignSign();
            this.skipSpace();
            return { t: 'assign', name, op: '=', value: this.expr() };
          }
          break;
        case 'val': case 'var':
          this.skipInline();
          if (isAlpha(this.at()) || this.at() === '[' || this.at() === '(') return this.letStmt(start);
          break;
        case 'pio':
          this.skipInline();
          if (isAlpha(this.at())) return this.pioStmt();
      }
      const assign = this.assign(id);
      if (assign) return assign;
      if (id === 'print' || id === 'println' || id === 'out' || id === 'write') {
        const name = ALIASES[id] ?? id;
        this.skipInline();
        if (this.at() === '(' && this.ownParens()) return { t: 'expr', e: this.callArgs(name, []) };
        const args = [];
        while (!this.endOfStmt()) {
          args.push(this.expr());
          this.skipInline();
          if (this.at() !== ',') break;
          this.p++;
          this.skipSpace();
        }
        return { t: 'expr', e: call(name, ...args) };
      }
      this.p = start;
    }
    return { t: 'expr', e: this.expr() };
  }

  // After "print" and "(": are these the call's own parentheses?
  ownParens() {
    const start = this.p++;
    this.skipToClose('(', ')');
    while (this.at() === ' ' || this.at() === '\t') this.p++;
    const c = this.at();
    const more = (c !== undefined && '+-*%^?|&<>=!~.[,'.includes(c)) || (c === '/' && this.at(1) !== '/') ||
      this.atWord('and') || this.atWord('or');
    this.p = start;
    return !more;
  }

  assignSign() { // ": type = " or ":="
    this.skipInline();
    if (this.at() === ':' && this.at(1) !== '=') {
      this.p++;
      this.ident();
    }
    this.skipInline();
    if (this.at() === ':') this.p++;
    this.expect('=');
  }

  letStmt(start) {
    this.skipSpace();
    const open = this.at();
    if (open === '[' || open === '(') { // let [a, b] = list
      const close = open === '[' ? ']' : ')';
      this.p++;
      this.skipToClose(open, close);
      this.expect('=');
      this.skipSpace();
      if (this.at() === '(') { this.p++; this.items(')'); } else this.expr();
      return this.raw(start);
    }
    const name = this.ident();
    this.assignSign();
    this.skipSpace();
    return { t: 'let', name, value: this.expr() };
  }

  raw(start) { return { t: 'raw', text: dedent(this.s.slice(start, this.p), this.column(start)) }; }
  column(pos) { return pos - (this.s.lastIndexOf('\n', pos - 1) + 1); }

  assign(name) {
    const start = this.p;
    this.skipInline();
    let index = null;
    if (this.at() === '[') {
      this.p++;
      this.paren++;
      index = this.expr();
      const closed = this.eat(']');
      this.paren--;
      if (!closed) this.fail('syntax');
    }
    this.skipInline();
    const c = this.at(), n = this.at(1);
    let op = null;
    if (c === '=' && n !== '=' && n !== '>') { this.p++; op = '='; }
    else if (c === ':' && n === '=') { this.p += 2; op = '='; }
    else if (n === '=' && c && '+-*/%&|~^'.includes(c)) { this.p += 2; op = c + '='; }
    else if ((c === '<' || c === '>') && n === c && this.at(2) === '=') { this.p += 3; op = c + c + '='; }
    else if ((c === '+' || c === '-') && n === c) {
      this.p += 2;
      return { t: 'assign', name, index, op: c + '=', value: num(1) };
    }
    if (!op) {
      this.p = start;
      return null;
    }
    this.skipSpace();
    return { t: 'assign', name, index, op, value: this.expr() };
  }

  ifStmt() {
    const node = { t: 'if', clauses: [], other: null };
    for (;;) {
      node.clauses.push({ cond: this.expr(), body: this.body() });
      const after = this.p;
      this.skipSpace();
      if (!this.atWord('else')) {
        this.p = after;
        return node;
      }
      this.p += 4;
      if (this.eatWord('if')) continue;
      node.other = this.body();
      return node;
    }
  }

  range() {
    this.skipInline();
    if (this.at() !== '.' || this.at(1) !== '.') return null;
    this.p += 2;
    if (this.at() !== '=') return '..';
    this.p++;
    return '..=';
  }

  forStmt() {
    const parens = this.eat('(');
    if (parens) this.paren++;
    const name = this.ident();
    if (!this.eatWord('in')) this.fail('syntax');
    const from = this.expr(), range = this.range();
    let to = null, step = null;
    if (range) {
      to = this.expr();
      if (this.eatWord('step')) step = this.expr();
    }
    if (parens) {
      this.expect(')');
      this.paren--;
    }
    const body = this.body();
    return range ? { t: 'for', name, from, range, to, step, body } : { t: 'each', name, list: from, body };
  }

  matchStmt(start) {
    this.expr();
    this.expect('{');
    while (!this.eat('}')) {
      if (this.at() === undefined) this.fail('eof');
      do {
        this.skipSpace();
        if (this.atWord('_')) { this.p++; this.skipInline(); continue; }
        const bar = this.noBar;
        this.noBar = true;
        this.expr();
        if (this.range()) this.expr();
        this.noBar = bar;
        this.skipInline();
      } while (this.at() === '|' && ++this.p);
      if (!this.eatArrow()) this.fail('syntax');
      this.body();
      this.skipInline();
      if (this.at() === ',') this.p++;
    }
    return this.raw(start);
  }

  tryStmt() {
    const body = this.block();
    let name = null;
    this.skipSpace();
    if (!this.atWord('catch')) this.fail('syntax');
    this.p += 5;
    this.skipSpace();
    if (this.at() !== '{') {
      const parens = this.eat('(');
      name = this.ident();
      if (parens) this.expect(')');
    }
    return { t: 'try', body, name, handler: this.block() };
  }

  fnStmt() {
    const node = { t: 'fn', name: this.ident(), params: [], body: null };
    this.expect('(');
    while (!this.eat(')')) {
      const param = { name: this.ident(), def: null };
      if (this.eat('=')) param.def = this.expr();
      node.params.push(param);
      if (!this.eat(',') && this.at() !== ')') this.fail('syntax');
    }
    this.skipSpace();
    if (this.eatArrow()) {
      this.skipSpace();
      node.body = [{ t: 'return', value: this.expr() }];
    } else node.body = this.block();
    if (node.params.length > 8) this.fail('args');
    return node;
  }

  // pio name { one instruction per line }
  pioStmt() {
    const name = this.ident();
    this.expect('{');
    const start = this.p;
    this.skipToClose('{', '}');
    const lines = [];
    for (const line of this.s.slice(start, this.p - 1).split(/[\n;]/)) {
      const m = line.match(/^(.*?)\s*(?:(?:\/\/|#)\s?(.*))?$/);
      let code = m[1].trim();
      if (m[2]?.trim()) lines.push({ note: m[2].trim() });
      const label = code.match(/^([A-Za-z_]\w*)\s*:(?!:)\s*(.*)$/);
      if (label) {
        lines.push({ label: label[1] });
        code = label[2];
      }
      if (code) lines.push({ code: code.replace(/\s+/g, ' ') });
    }
    return { t: 'pio', name, lines };
  }

  // ---- Expressions / expresiones ----

  peekOp() {
    this.skipInline();
    const c = this.at(), n = this.at(1);
    if (c === undefined) return null;
    if (c === 'o' || c === 'a') return this.atWord('or') ? 'or' : this.atWord('and') ? 'and' : null;
    if (c + n === '??' || c + n === '||' || c + n === '&&' || c + n === '==' || c + n === '!=') return c + n;
    if (c === '<' || c === '>') {
      if (n === '=') return c + n;
      if (n === c) return this.at(2) === '=' ? null : c + n;
      return c;
    }
    if (c === '|') return n !== '>' && n !== '=' && !this.noBar ? c : null;
    if (c === '-' && n === '>') return null;
    return '&~+-*/%^'.includes(c) && n !== '=' ? c : null;
  }

  expr() {
    let v = this.binary(1);
    this.skipInline();
    if (this.at() === '?') {
      this.p++;
      this.skipSpace();
      const a = this.expr();
      this.expect(':');
      this.skipSpace();
      v = { t: 'tern', c: v, a, b: this.expr() };
    }
    for (;;) { // value |> f(more)
      const before = this.p;
      this.skipInline();
      if (this.at() === '\n') this.skipSpace();
      if (this.at() !== '|' || this.at(1) !== '>') {
        this.p = before;
        return v;
      }
      this.p += 2;
      let name = this.ident();
      if (this.at() === '.' && isAlpha(this.at(1))) {
        this.p++;
        name += '.' + this.ident();
      }
      name = this.canonical(name);
      this.skipInline();
      v = this.at() === '(' ? this.callArgs(name, [v]) : call(name, v);
    }
  }

  binary(min) {
    let a = this.unary();
    for (;;) {
      const text = this.peekOp();
      if (!text || OPS[text][1] < min) return a;
      this.p += text.length;
      this.skipSpace();
      const [op, prec] = OPS[text];
      a = { t: 'bin', op, a, b: this.binary(prec + 1) };
    }
  }

  unary() {
    this.skipInline();
    const c = this.at();
    if (c === 'n' && this.atWord('not')) {
      this.p += 3;
      return { t: 'un', op: 'not', x: this.binary(5) };
    }
    if (c !== '-' && c !== '!' && c !== '~') return this.postfix();
    this.p++;
    const x = this.unary();
    if (c === '-' && x.t === 'num' && !x.text.startsWith('-')) return num('-' + x.text);
    return { t: 'un', op: c === '!' ? 'not' : c, x };
  }

  postfix() {
    let v = this.primary();
    for (;;) {
      this.skipInline();
      if (this.at() === '[') {
        this.p++;
        this.paren++;
        const i = this.expr();
        this.paren--;
        this.expect(']');
        v = { t: 'index', obj: v, i };
      } else if (this.at() === '.' && isAlpha(this.at(1))) {
        this.p++;
        const name = this.canonical(this.ident());
        this.skipInline();
        if (this.at() !== '(') this.fail('syntax');
        v = this.callArgs(name, [v]);
      } else return v;
    }
  }

  canonical(name) {
    if (name.startsWith('math.')) name = name.slice(5);
    return Object.hasOwn(ALIASES, name) ? ALIASES[name] : name;
  }

  number() {
    const m = /0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d(?:_?\d)*(?:\.\d+)?/y;
    m.lastIndex = this.p;
    const text = m.exec(this.s)?.[0];
    if (!text) this.fail('syntax');
    this.p += text.length;
    if (/^0[xb]/i.test(text) && isWord(this.at())) this.fail('syntax');
    return num(text);
  }

  text() {
    const q = this.at(), parts = [];
    let now = '';
    this.p++;
    while (this.at() !== q) {
      const c = this.at();
      if (c === undefined) this.fail('eof');
      if (c === '{' && q === '"') {
        const back = [this.p, this.paren];
        this.p++;
        try {
          const e = this.expr();
          if (this.eat('}')) {
            if (now) parts.push(now);
            now = '';
            parts.push(e);
            continue;
          }
        } catch (e) {
          if (!(e instanceof LangError)) throw e;
        }
        [this.p, this.paren] = back; // just a brace / solo una llave
      }
      this.p++;
      if (c === '\\' && this.at() !== undefined) {
        const e = this.at();
        now += { n: '\n', t: '\t', r: '\r', 0: '\0' }[e] ?? e;
        this.p++;
      } else now += c;
    }
    this.p++;
    if (now || !parts.length) parts.push(now);
    return { t: 'str', parts };
  }

  items(close) {
    const list = [];
    this.paren++;
    while (!this.eat(close)) {
      list.push(this.expr());
      if (!this.eat(',') && this.at() !== close) this.fail('syntax');
    }
    this.paren--;
    return list;
  }

  primary() {
    this.skipInline();
    const c = this.at();
    const h = this.hole();
    if (h) return this.at() === '(' ? this.callArgs('$' + h.name, []) : h;
    if (isDigit(c)) return this.number();
    if (c === '"' || c === "'") return this.text();
    if (c === '$' && this.at(1) === '"') {
      this.p++;
      return this.text();
    }
    if (c === '[') {
      this.p++;
      return { t: 'list', items: this.items(']') };
    }
    if (c === '(') {
      this.p++;
      this.paren++;
      const bar = this.noBar;
      this.noBar = false;
      const v = this.expr();
      this.noBar = bar;
      this.paren--;
      this.expect(')');
      return v;
    }
    if (!isAlpha(c)) this.fail('syntax');
    const id = this.ident();
    if (id === 'true' || id === 'false') return { t: 'bool', v: id === 'true' };
    if (id === 'nil') return { t: 'nil' };
    if (this.at() === '(') return this.callArgs(this.canonical(id), []);
    if (this.at() === '.' && isAlpha(this.at(1))) {
      const dot = this.p++;
      const full = id + '.' + this.ident();
      if (full === 'math.pi') return { t: 'name', name: 'PI' };
      if (this.at() === '(' && (BUILTINS.has(full) || id === 'math')) return this.callArgs(this.canonical(full), []);
      this.p = dot; // a method of the variable
    }
    return { t: 'name', name: id };
  }

  callArgs(name, args) { // at "("
    const node = { t: 'call', name, args };
    this.p++;
    this.paren++;
    const bar = this.noBar;
    this.noBar = false;
    while (!this.eat(')')) {
      if (name === 'pio.start' && node.args.length) { // out=2, freq=64000
        const key = this.ident();
        this.expect('=');
        (node.named ??= []).push([key, this.expr()]);
      } else node.args.push(this.expr());
      if (!this.eat(',') && this.at() !== ')') this.fail('syntax');
    }
    this.noBar = bar;
    this.paren--;
    if (node.args.length > 8) this.fail('args');
    return node;
  }
}

function dedent(text, column) {
  const pad = new RegExp(`^[ \\t]{0,${column}}`);
  return text.split('\n').map((line, i) => i ? line.replace(pad, '') : line).join('\n');
}

export const parse = text => new Parser(text).program();
export function parseExpr(text) {
  const p = new Parser(text);
  const e = p.expr();
  p.skipSpace();
  if (p.at() !== undefined) p.fail('syntax');
  return e;
}

// ---- Tree to text / árbol a texto ----

const TAB = '    ';

// Inside "...{here}..." texts go in single quotes, so the interpreter can still
// tell where the outer one ends / dentro de {} van con comillas simples
function quote(text, inside) {
  let r = '';
  for (const c of text) {
    r += c === '\n' ? '\\n' : c === '\t' ? '\\t' : c === '\r' ? '\\r' : c === '\0' ? '\\0'
      : c === '"' || c === '\\' || (inside ? c === "'" : c === '{') ? '\\' + c : c;
  }
  return inside ? `'${r}'` : r;
}
const plain = e => e.parts.every(p => typeof p === 'string');
function mixes(e) { // does it have a text with values in it?
  if (e.t === 'str' && !plain(e)) return true;
  return [e.x, e.a, e.b, e.c, e.obj, e.i, ...(e.args ?? []), ...(e.items ?? []), ...(e.named ?? []).map(n => n[1])]
    .some(c => c && mixes(c));
}

// min: what the place accepts without parentheses / lo que cabe sin paréntesis
export function exprText(e, min = 0, inside = false) {
  const wrap = (prec, text) => prec < min ? `(${text})` : text;
  const sub = (x, m = 0) => exprText(x, m, inside);
  switch (e.t) {
    case 'num': return e.text[0] === '-' ? wrap(15, e.text) : e.text;
    case 'bool': return String(e.v);
    case 'nil': return 'nil';
    case 'name': return e.name;
    case 'raw': return min > 0 && !/^[\w.]+$/.test(e.text) ? `(${e.text})` : e.text;
    case 'str': {
      if (inside) return quote(e.parts.join(''), true);
      if (!e.parts.some(p => typeof p !== 'string' && mixes(p))) {
        return '"' + e.parts.map(p => typeof p === 'string' ? quote(p) : `{${exprText(p, 0, true)}}`).join('') + '"';
      }
      const parts = typeof e.parts[0] === 'string' ? e.parts : ['', ...e.parts];
      return wrap(10, parts.map(p => typeof p === 'string' ? `"${quote(p)}"` : sub(p, 11)).join(' + '));
    }
    case 'list': return `[${e.items.map(i => sub(i)).join(', ')}]`;
    case 'call': {
      const args = e.args.map(a => sub(a));
      for (const [key, v] of e.named ?? []) args.push(`${key}=${sub(v)}`);
      return `${e.name}(${args.join(', ')})`;
    }
    case 'index': return `${sub(e.obj, 20)}[${sub(e.i)}]`;
    case 'tern': return wrap(0.5, `${sub(e.c, 1)} ? ${sub(e.a)} : ${sub(e.b)}`);
    // "not" takes the whole comparison on its right, so it needs its own ( ) next to one
    case 'un': return e.op === 'not' ? wrap(4, `not ${sub(e.x, 5)}`) : wrap(15, e.op + sub(e.x, 15));
    case 'bin': {
      const p = precedence(e.op);
      return wrap(p, `${sub(e.a, p)} ${e.op} ${sub(e.b, p + 1)}`);
    }
  }
  throw new Error('exprText: ' + e.t);
}

// Returns the text and, for each line, the node that starts there
export function print(program) {
  const lines = [], at = [null];
  const add = (text, depth, node = null) => {
    lines.push(text ? TAB.repeat(depth) + text : '');
    at.push(node);
  };
  const block = (list, depth) => { for (const n of list) stmt(n, depth); };
  const head = (text, body, depth, node, close = '}') => {
    add(text + ' {', depth, node);
    block(body, depth + 1);
    if (close !== null) add(close, depth);
  };
  const stmt = (n, d) => {
    switch (n.t) {
      case 'blank': return add('', 0);
      case 'note': return n.text.split('\n').forEach(line => add(('// ' + line).trimEnd(), d));
      case 'raw': return n.text.split('\n').forEach((line, i) => add(line, d, i ? null : n));
      case 'expr': return add(exprText(n.e), d, n);
      case 'let': return add(`let ${n.name} = ${exprText(n.value)}`, d, n);
      case 'assign': return add(`${n.name}${n.index ? `[${exprText(n.index)}]` : ''} ${n.op} ${exprText(n.value)}`, d, n);
      case 'break': case 'continue': return add(n.t, d, n);
      case 'return': return add(n.value ? `return ${exprText(n.value)}` : 'return', d, n);
      case 'throw': return add(`throw ${exprText(n.value)}`, d, n);
      case 'loop': return head('loop', n.body, d, n);
      case 'times': return head(n.index ? `loop (${exprText(n.count)})` : `repeat ${exprText(n.count, 1)}`, n.body, d, n);
      case 'while': return head(`while ${exprText(n.cond)}`, n.body, d, n);
      case 'for': return head(`for ${n.name} in ${exprText(n.from, 1)}${n.range}${exprText(n.to, 1)}` +
        (n.step ? ` step ${exprText(n.step, 1)}` : ''), n.body, d, n);
      case 'each': return head(`for ${n.name} in ${exprText(n.list, 1)}`, n.body, d, n);
      case 'if': {
        const last = n.clauses.length - 1;
        n.clauses.forEach((c, i) => {
          head(`${i ? '} else if' : 'if'} ${exprText(c.cond)}`, c.body, d, i ? null : n, i === last && !n.other ? '}' : null);
        });
        if (n.other) head('} else', n.other, d, null);
        return;
      }
      case 'try':
        head('try', n.body, d, n, null);
        return head(n.name ? `} catch (${n.name})` : '} catch', n.handler, d, null);
      case 'fn': {
        const params = n.params.map(p => p.def ? `${p.name} = ${exprText(p.def)}` : p.name).join(', ');
        const only = n.body.length === 1 && n.body[0].t === 'return' && n.body[0].value;
        if (only) return add(`fn ${n.name}(${params}) => ${exprText(only)}`, d, n.body[0]);
        return head(`fn ${n.name}(${params})`, n.body, d, null);
      }
      case 'pio':
        add(`pio ${n.name} {`, d, n);
        for (const line of n.lines) {
          if (line.note !== undefined) add(('// ' + line.note).trimEnd(), d + 1);
          else if (line.label) add(line.label + ':', d, line);
          else add(line.code, line.code[0] === '.' ? d : d + 1, line);
        }
        return add('}', d);
    }
    throw new Error('print: ' + n.t);
  };
  block(program, 0);
  return { text: lines.join('\n') + (lines.length ? '\n' : ''), at };
}
