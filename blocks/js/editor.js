// The workspace: drag, connect, edit, undo, move with the keyboard.
// El espacio de trabajo: arrastrar, conectar, editar, deshacer y usar el teclado.

import { View, svg, G } from './view.js';
import { LIMITS, argsOf, count, create, fill, isSocket, kindOf, labelOf, newId } from './defs.js';
import { blocksIn, cleanName, functionsOf, programsOf, readValue, variablesOf } from './convert.js';
import { NAME_MAX, isFree } from './lang.js';

const REACH = 42; // how close a block must be to connect / distancia para conectar
const isValue = b => kindOf(b) === 'value' || kindOf(b) === 'bool';
const isHat = b => kindOf(b) === 'hat';
const inPio = list => !!list[0] && (list[0].type === 'pio' || kindOf(list[0]) === 'pio');
const NUMBER = /^-?(\d(_?\d)*(\.\d+)?|0x[0-9a-f_]+|0b[01_]+)$/i;
const TYPED = new Set(['num', 'any', 'str', 'word', 'param', 'side', 'delay', 'note', 'code']);

export function copy(blocks) {
  const list = structuredClone(blocks);
  for (const b of blocksIn(list)) b.id = newId();
  return list;
}
// Text of a block, to search and to read aloud / el texto de un bloque
export function describe(b, lang, ctx) {
  const specs = argsOf(b);
  return labelOf(b, lang, ctx).map(t => {
    if (typeof t === 'string') return t;
    if (!t.arg) return '';
    if (b.subs[t.arg]) return `(${describe(b.subs[t.arg], lang, ctx)})`;
    const v = b.args[t.arg] ?? '', o = specs[t.arg].o?.[v];
    return o ? o[lang === 'es' ? 0 : 1] : specs[t.arg].k === 'pin' && v !== 'LED' ? 'GP' + v : v;
  }).filter(Boolean).join(' ');
}

export class Editor {
  // ui: { menu, pins, color, piano, ask, say, t } from popup.js and app.js
  constructor(host, ui, on) {
    Object.assign(this, { host, ui, on, view: new View(), stacks: [], vars: [], geo: new Map() });
    this.sel = null;
    this.k = 1;
    this.px = this.py = 32;
    this.undos = [];
    this.redos = [];
    this.saved = this.snapshot();
    this.problems = new Map();
    this.ghosts = new Set();
    this.pointers = new Map();

    this.svg = svg('svg', { class: 'work', tabindex: 0, role: 'application' }, host);
    const defs = svg('defs', {}, this.svg);
    this.dots = svg('pattern', { id: 'board-dots', width: 24, height: 24, patternUnits: 'userSpaceOnUse' }, defs);
    svg('circle', { cx: 12, cy: 12, r: 1.4 }, this.dots);
    svg('rect', { class: 'ground', width: '100%', height: '100%', fill: 'url(#board-dots)' }, this.svg);
    this.world = svg('g', {}, this.svg);
    this.float = svg('svg', { class: 'float', 'aria-hidden': 'true' }, document.body);

    this.svg.addEventListener('pointerdown', e => this.down(e));
    this.svg.addEventListener('contextmenu', e => this.context(e));
    this.svg.addEventListener('wheel', e => this.wheel(e), { passive: false });
    this.svg.addEventListener('keydown', e => this.key(e));
    this.svg.addEventListener('dblclick', e => e.preventDefault());
  }

  // ---- State / estado ----

  snapshot() { return JSON.stringify({ stacks: this.stacks, vars: this.vars }); }
  restore(text) {
    const { stacks, vars } = JSON.parse(text);
    this.stacks = stacks;
    this.vars = vars;
    this.saved = text;
    if (this.sel && ![...this.all()].some(b => b.id === this.sel.id)) this.sel = null;
    this.render();
    this.on.change();
  }
  *all() { for (const s of this.stacks) yield* blocksIn(s.blocks); }

  // Everything that changes the program ends here / todo cambio termina aquí
  commit() {
    this.stacks = this.stacks.filter(s => s.blocks.length);
    const now = this.snapshot();
    if (now === this.saved) return this.render();
    this.undos.push(this.saved);
    if (this.undos.length > 200) this.undos.shift();
    this.redos = [];
    this.saved = now;
    this.render();
    this.on.change();
  }
  undo() {
    if (!this.undos.length) return;
    this.redos.push(this.saved);
    this.restore(this.undos.pop());
  }
  redo() {
    if (!this.redos.length) return;
    this.undos.push(this.saved);
    this.restore(this.redos.pop());
  }

  // A program from code: each stack keeps its place if it was already here
  load(stacks, { keep = false, vars = this.vars } = {}) {
    const title = s => s.blocks[0].type + ' ' + (s.blocks[0].args.name ?? s.blocks[0].fn ?? '');
    const old = keep ? new Map(this.stacks.map(s => [title(s), s])) : new Map();
    if (keep) stacks.push(...this.stacks.filter(s => !isHat(s.blocks[0]))); // loose pieces are not in the code
    for (const s of stacks) {
      const was = old.get(title(s));
      if (was && s.x === undefined) Object.assign(s, { x: was.x, y: was.y });
    }
    this.stacks = stacks;
    this.vars = vars;
    this.sel = null;
    this.arrange(stacks.filter(s => s.x === undefined), keep);
    this.commit();
  }

  // Puts the stacks in columns without overlapping / en columnas, sin encimarse
  arrange(list = this.stacks, around = false) {
    this.view.ctx = { fns: functionsOf(this.stacks) };
    const size = new Map(this.stacks.map(s => [s, this.view.list(s.blocks)]));
    const fixed = around ? this.stacks.filter(s => !list.includes(s)) : [];
    let x = 0, y = 0, width = 0;
    if (fixed.length) x = Math.max(...fixed.map(s => s.x + size.get(s).w)) + 48;
    const limit = Math.max(620, ...list.map(s => size.get(s).h));
    for (const s of list) {
      const { w, h } = size.get(s);
      if (y && y + h > limit) {
        x += width + 48;
        y = width = 0;
      }
      Object.assign(s, { x, y });
      y += h + 36;
      width = Math.max(width, w);
    }
  }

  // ---- Drawing / dibujo ----

  render() {
    this.view.lang = this.ui.lang();
    this.view.ctx = { fns: functionsOf(this.stacks) };
    this.geo = new Map();
    this.world.replaceChildren();
    for (const s of this.stacks) {
      const g = svg('g', { class: isHat(s.blocks[0]) ? 'stack' : 'stack loose', transform: `translate(${s.x} ${s.y})` }, this.world);
      this.view.drawList(this.view.list(s.blocks), g, 0, 0, s.x, s.y, this.geo, { stack: s, list: s.blocks });
    }
    for (const id of this.ghosts) this.geo.get(id)?.el.classList.add('ghost');
    this.mark();
    this.camera();
    this.on.draw?.();
  }

  // Selection and problems, over what is drawn / selección y problemas
  mark() {
    this.world.querySelectorAll('.sel').forEach(el => el.classList.remove('sel'));
    this.world.querySelectorAll('.warn').forEach(el => el.remove());
    const at = this.sel && this.geo.get(this.sel.id);
    if (at) (this.sel.arg && at.sockets[this.sel.arg]?.el || at.el).classList.add('sel');
    for (const [id, text] of this.problems) {
      const p = this.geo.get(id);
      if (!p) continue;
      const g = svg('g', { class: 'warn', transform: `translate(${p.w - 4} 2)` }, p.el);
      svg('path', { d: 'M0 -9L10 8H-10Z' }, g);
      svg('path', { class: 'bang', d: 'M0 -3V2M0 4.6v.4' }, g);
      svg('title', {}, g).textContent = text;
    }
  }
  setProblems(list) {
    this.problems = new Map(list.map(p => [p.id, p.text]));
    this.mark();
  }

  camera() {
    const move = `translate(${this.px} ${this.py}) scale(${this.k})`;
    this.world.setAttribute('transform', move);
    this.dots.setAttribute('patternTransform', move);
  }
  toWorld(cx, cy) {
    const r = this.svg.getBoundingClientRect();
    return { x: (cx - r.left - this.px) / this.k, y: (cy - r.top - this.py) / this.k };
  }
  zoom(k, cx, cy) {
    const r = this.svg.getBoundingClientRect();
    cx ??= r.left + r.width / 2;
    cy ??= r.top + r.height / 2;
    const p = this.toWorld(cx, cy);
    this.k = Math.min(2.5, Math.max(0.3, k));
    this.px = cx - r.left - p.x * this.k;
    this.py = cy - r.top - p.y * this.k;
    this.camera();
    this.on.move?.();
  }
  // Shows the whole program, never bigger than its real size / ver todo
  fit() {
    const r = this.svg.getBoundingClientRect();
    if (!this.stacks.length || !r.width) return;
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const s of this.stacks) {
      const { w, h } = this.view.list(s.blocks);
      box[0] = Math.min(box[0], s.x);
      box[1] = Math.min(box[1], s.y);
      box[2] = Math.max(box[2], s.x + w);
      box[3] = Math.max(box[3], s.y + h);
    }
    const pad = Math.min(32, r.width * 0.06);
    this.k = Math.min(1, Math.max(0.5, Math.min((r.width - pad * 2) / (box[2] - box[0]), (r.height - pad * 2) / (box[3] - box[1]))));
    this.px = pad - box[0] * this.k;
    this.py = pad - box[1] * this.k;
    this.camera();
    this.on.move?.();
  }
  reveal(id) {
    const at = this.geo.get(id);
    if (!at) return;
    const r = this.svg.getBoundingClientRect();
    const x = at.x * this.k + this.px, y = at.y * this.k + this.py;
    if (x < 0 || x + 60 > r.width) this.px += r.width * 0.2 - x;
    if (y < 0 || y + 40 > r.height) this.py += r.height * 0.3 - y;
    this.camera();
  }

  // ---- Pointer / ratón y dedos ----

  hit(el) {
    const block = el.closest?.('[data-b]');
    if (!block) return null;
    const inner = el.closest('[data-arg],[data-btn]');
    const own = inner && inner.closest('[data-b]') === block ? inner.dataset : {};
    return { id: block.dataset.b, arg: own.arg, btn: own.btn };
  }

  down(e) {
    this.ui.close();
    this.pointers.set(e.pointerId, e);
    if (this.pointers.size === 2 && !this.dragging) return this.pinch();
    const lift = () => this.pointers.delete(e.pointerId);
    addEventListener('pointerup', lift, { once: true });
    addEventListener('pointercancel', lift, { once: true });
    if (e.button === 2 || this.dragging) return;
    const at = this.hit(e.target);
    if (!at) {
      this.gesture(e, {
        drag: () => this.pan(e),
        click: () => { this.select(null); },
        hold: ev => this.context(ev),
      });
      return;
    }
    this.gesture(e, {
      drag: () => this.pull(at, e),
      click: () => this.click(at),
      hold: ev => this.context(ev),
    });
  }

  // One press becomes a click, a drag or, with a finger, a long press
  // scrolls: up and down with a finger moves the list, so only sideways drags
  gesture(e, { drag, click, hold, scrolls }) {
    const x0 = e.clientX, y0 = e.clientY;
    let on = null, timer = 0;
    const stop = () => {
      clearTimeout(timer);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      this.stopGesture = null;
    };
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      if (!on) {
        const dx = Math.abs(ev.clientX - x0), dy = Math.abs(ev.clientY - y0);
        if (Math.hypot(dx, dy) < 5 || scrolls && e.pointerType === 'touch' && dx <= dy) return;
        clearTimeout(timer);
        on = drag();
        if (!on) return stop();
      }
      on.move(ev);
    };
    const end = ev => {
      if (ev.pointerId !== e.pointerId) return;
      stop();
      if (on) on.end(ev.type === 'pointercancel');
      else if (ev.type === 'pointerup') click?.(ev);
    };
    if (hold && e.pointerType !== 'mouse') timer = setTimeout(() => { stop(); hold(e); }, 550);
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    this.stopGesture = () => { stop(); on?.end(true); };
  }

  pan(e) {
    const { px, py } = this;
    this.host.classList.add('panning');
    return {
      move: ev => {
        this.px = px + ev.clientX - e.clientX;
        this.py = py + ev.clientY - e.clientY;
        this.camera();
        this.on.move?.();
      },
      end: () => this.host.classList.remove('panning'),
    };
  }
  pinch() {
    this.stopGesture?.();
    const start = [...this.pointers.values()], ids = start.map(p => p.pointerId);
    const now = new Map(start.map(p => [p.pointerId, p]));
    const span = () => { const [a, b] = ids.map(i => now.get(i)); return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); };
    const mid = () => { const [a, b] = ids.map(i => now.get(i)); return [(a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2]; };
    let d = span(), m = mid();
    const move = ev => {
      if (!now.has(ev.pointerId)) return;
      now.set(ev.pointerId, ev);
      const d2 = span(), m2 = mid();
      this.px += m2[0] - m[0];
      this.py += m2[1] - m[1];
      this.zoom(this.k * d2 / d, ...m2);
      d = d2;
      m = m2;
    };
    const end = ev => {
      if (!now.has(ev.pointerId)) return;
      this.pointers.clear();
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  }
  wheel(e) {
    e.preventDefault();
    this.ui.close();
    if (e.ctrlKey || e.metaKey) return this.zoom(this.k * Math.exp(-e.deltaY * 0.008), e.clientX, e.clientY);
    const unit = e.deltaMode ? 24 : 1;
    this.px -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit;
    this.py -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit;
    this.camera();
    this.on.move?.();
  }

  click({ id, arg, btn }) {
    this.svg.focus({ preventScroll: true });
    if (btn) return this.press(id, btn);
    if (arg && this.geo.get(id)) return this.open(id, arg);
    this.select(id);
  }
  select(id, arg) {
    this.sel = id ? { id, arg } : null;
    this.mark();
    this.on.select?.(id);
  }

  // ---- Drag / arrastre ----

  // Out of the model: a block and what follows it (or only it)
  take(id, only = false) {
    const at = this.geo.get(id);
    if (at.slot) {
      delete at.parent.subs[at.slot];
      return [at.b];
    }
    const { list, index, stack } = at;
    const out = list.splice(index, only ? 1 : list.length - index);
    if (list === stack.blocks && only && !index) stack.y += at.h;
    if (!stack.blocks.length) this.stacks = this.stacks.filter(s => s !== stack);
    return out;
  }

  // From the workspace / desde el espacio
  pull({ id, arg }, e) {
    const at = this.geo.get(id);
    if (!at) return null;
    const p = this.toWorld(e.clientX, e.clientY);
    const spec = arg && argsOf(at.b)[arg];
    if (spec?.k === 'param') { // the name of a parameter gives its variable
      return this.drag([create('var', { v: at.b.args[arg] })], { x: 20, y: G.value / 2 }, e, true);
    }
    const blocks = this.take(id, e.altKey);
    return this.drag(blocks, { x: p.x - at.x, y: p.y - at.y }, e);
  }
  // From the palette / desde la paleta
  bring(blocks, grab, e) { return this.drag(blocks, grab, e, true); }

  drag(blocks, grab, e, fresh = false) {
    this.render();
    this.ui.close();
    this.dragging = true;
    this.sel = null;
    const L = this.view.list(blocks);
    const g = svg('g', {}, this.float);
    this.view.drawList(L, g, 0, 0, 0, 0, null, {});
    document.body.classList.add('dragging');
    const spots = this.spots(blocks, L);
    let spot = null, undo = null, trash = false, last = e, frame = 0;

    const preview = next => {
      if (next === spot) return;
      undo?.();
      undo = null;
      this.world.querySelector('.drop')?.classList.remove('drop');
      spot = next;
      if (spot && !spot.slot) {
        undo = this.put(blocks, spot);
        this.ghosts = new Set(blocks.map(b => b.id));
      } else this.ghosts.clear();
      this.render();
      if (spot?.slot) this.outline(spot);
    };
    const move = ev => {
      last = ev;
      g.setAttribute('transform', `translate(${ev.clientX - grab.x * this.k} ${ev.clientY - grab.y * this.k}) scale(${this.k})`);
      const over = document.elementFromPoint(ev.clientX, ev.clientY);
      trash = !!over?.closest('[data-trash]');
      document.body.classList.toggle('trashing', trash && !fresh);
      const p = this.toWorld(ev.clientX, ev.clientY);
      preview(over && this.host.contains(over) ? this.nearest(spots, p.x - grab.x, p.y - grab.y, p, L) : null);
    };
    const scroll = () => { // near the edge, the workspace moves
      frame = requestAnimationFrame(scroll);
      const r = this.svg.getBoundingClientRect(), edge = 36;
      const { clientX: x, clientY: y } = last;
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return;
      const push = (at, from, to) => at < from + edge ? from + edge - at : at > to - edge ? to - edge - at : 0;
      const dx = push(x, r.left, r.right) / 3, dy = push(y, r.top, r.bottom) / 3;
      if (!dx && !dy) return;
      this.px += dx;
      this.py += dy;
      this.camera();
      move(last);
    };
    frame = requestAnimationFrame(scroll);

    return {
      move,
      end: cancelled => {
        cancelAnimationFrame(frame);
        g.remove();
        document.body.classList.remove('dragging', 'trashing');
        this.dragging = false;
        this.ghosts.clear();
        this.world.querySelector('.drop')?.classList.remove('drop');
        if (cancelled) {
          undo?.();
          const { stacks, vars } = JSON.parse(this.saved);
          this.stacks = stacks;
          this.vars = vars;
          return this.render();
        }
        const p = this.toWorld(last.clientX, last.clientY);
        const inside = this.host.contains(document.elementFromPoint(last.clientX, last.clientY));
        if (spot) {
          if (spot.slot) this.put(blocks, spot);
          this.select(blocks[0].id);
        } else if (inside) {
          this.stacks.push({ x: Math.round(p.x - grab.x), y: Math.round(p.y - grab.y), blocks });
          this.select(blocks[0].id);
        } else if (!trash && !fresh) this.stacks.push({ x: this.toWorld(this.svg.getBoundingClientRect().left, 0).x + 20, y: Math.round(p.y - grab.y), blocks });
        this.svg.focus({ preventScroll: true });
        this.commit();
      },
    };
  }

  // Every place where these blocks could connect / dónde pueden conectarse
  spots(blocks, { h }) {
    const out = [], first = blocks[0];
    if (isValue(first)) {
      for (const at of this.geo.values()) {
        const specs = argsOf(at.b);
        for (const [slot, s] of Object.entries(at.sockets)) {
          if (isSocket(specs[slot])) out.push({ parent: at.b, slot, x: s.x, y: s.y, w: s.w, h: s.h });
        }
      }
      return out;
    }
    const pio = inPio(blocks), hat = isHat(first), ends = kindOf(blocks.at(-1)) === 'end';
    const wrap = blocks.length === 1 && Object.keys(first.bodies).find(k => !first.bodies[k].length);
    const scan = (list, x, y, stack, top) => {
      for (let index = 0; index <= list.length; index++) {
        const before = list[index - 1], after = list[index];
        const free = !(before && kindOf(before) === 'end') && !(after && isHat(after));
        if (free && top && !index) {
          if (!ends) out.push({ list, index, stack, x, y: y - h, up: h });
          if (wrap) out.push({ list, index, x, y, wrap });
        } else if (free && !hat) {
          if (after && wrap) out.push({ list, index, x, y, wrap });
          else if (!after || !ends) out.push({ list, index, x, y });
        }
        if (after) y += this.geo.get(after.id).h;
      }
    };
    for (const s of this.stacks) {
      if (!isValue(s.blocks[0]) && inPio(s.blocks) === pio) scan(s.blocks, s.x, s.y, s, true);
    }
    if (!pio) {
      for (const at of this.geo.values()) {
        for (const [name, body] of Object.entries(at.bodies)) scan(at.b.bodies[name], body.x, body.y);
      }
    }
    return out;
  }
  nearest(spots, x, y, p, { h }) {
    let best = null, least = Infinity;
    const away = (s, q) => Math.hypot(Math.max(s.x - q.x, 0, q.x - s.x - s.w), Math.max(s.y - q.y, 0, q.y - s.y - s.h));
    for (const s of spots) {
      const d = s.slot ? Math.min(away(s, p), away(s, { x: x + 6, y: y + h / 2 })) + s.w * s.h * 1e-5
        : Math.hypot((x - s.x) * 0.6, y - s.y);
      if (d < least && d < (s.slot ? 20 : REACH)) {
        best = s;
        least = d;
      }
    }
    return best;
  }
  // Places the blocks; returns how to undo it / coloca y devuelve cómo deshacerlo
  put(blocks, s) {
    if (s.slot) {
      const old = s.parent.subs[s.slot];
      s.parent.subs[s.slot] = blocks[0];
      if (old) {
        const at = this.geo.get(old.id);
        this.stacks.push({ x: Math.round(at.x + 28), y: Math.round(at.y + 44), blocks: [old] });
      }
      return null;
    }
    const body = s.wrap && blocks[0].bodies[s.wrap];
    if (body) body.push(...s.list.splice(s.index));
    s.list.splice(s.index, 0, ...blocks);
    if (s.up) s.stack.y -= s.up;
    return () => {
      s.list.splice(s.index, blocks.length);
      if (body) s.list.push(...body.splice(0));
      if (s.up) s.stack.y += s.up;
    };
  }
  outline(s) {
    const at = this.geo.get(s.parent.id), sub = s.parent.subs[s.slot];
    (sub ? this.geo.get(sub.id).el : at.sockets[s.slot].el).classList.add('drop');
  }

  // ---- Edit / editar ----

  // The small round buttons: + and - / los botones redondos
  press(id, btn) {
    if (btn === 'run') return this.on.run();
    const { b } = this.geo.get(id);
    if (btn === 'params') return this.addParam(b);
    if (b.type === 'if') {
      if (btn === 'more') {
        if (b.other) b.n++;
        else b.other = true;
      } else if (b.n) {
        this.spill(id, [b.subs['c' + b.n]], b.bodies['do' + b.n]);
        delete b.subs['c' + b.n];
        delete b.bodies['do' + b.n];
        b.n--;
      } else {
        this.spill(id, [], b.bodies.other);
        delete b.bodies.other;
        b.other = false;
      }
    } else if (btn === 'more') b.n++;
    else {
      b.n--;
      for (const k of ['a', 'k']) {
        this.spill(id, [b.subs[k + b.n]]);
        delete b.subs[k + b.n];
        delete b.args[k + b.n];
      }
    }
    if (b.type === 'pio_start') this.freeOption(b);
    fill(b);
    this.commit();
  }
  // A new row of "start PIO" takes an option that is not there yet
  freeOption(b) {
    fill(b);
    const used = new Set();
    for (let i = 0; i < count(b); i++) {
      if (used.has(b.args['k' + i])) {
        b.args['k' + i] = Object.keys(argsOf(b)['k' + i].o).find(o => !used.has(o));
        delete b.args['a' + i];
      }
      used.add(b.args['k' + i]);
    }
  }
  // What was inside something removed stays loose, never lost
  spill(id, values, list = []) {
    const at = this.geo.get(id);
    let y = at.y + at.h + 24;
    for (const blocks of [list.splice(0), ...values.filter(Boolean).map(v => [v])]) {
      if (!blocks.length) continue;
      this.stacks.push({ x: Math.round(at.x + 40), y: Math.round(y), blocks });
      y += this.view.list(blocks).h + 16;
    }
  }

  open(id, name) {
    const at = this.geo.get(id);
    if (!at) return;
    const { b } = at, el = at.sockets[name]?.el, spec = argsOf(b)[name], t = this.ui.t;
    this.select(id, name);
    if (!el) return;
    const set = v => {
      const now = this.geo.get(id).b;
      now.args[name] = v;
      if (now.type === 'pio_start' && name[0] === 'k') delete now.args['a' + name.slice(1)];
      this.fixCalls();
      fill(now);
      this.commit();
    };
    switch (spec.k) {
      case 'level': return set(b.args[name] === 'HIGH' ? 'LOW' : 'HIGH');
      case 'menu':
        return this.ui.menu(el, Object.entries(spec.o).map(([v, text]) => ({
          text: text[this.view.lang === 'es' ? 0 : 1], on: v === b.args[name], run: () => set(v),
        })));
      case 'var': return this.ui.menu(el, [
        ...this.variables().map(v => ({ text: v, on: v === b.args[name], run: () => set(v) })),
        null,
        { text: t('newVar'), run: () => this.newVariable(set) },
        { text: t('renameVar', { name: b.args[name] }), run: () => this.renameVariable(b.args[name]) },
      ]);
      case 'fn': {
        const names = [...functionsOf(this.stacks).keys()];
        return this.ui.menu(el, names.length ? names.map(v => ({ text: v, on: v === b.args[name], run: () => set(v) })) : [{ text: t('noFns'), off: true }]);
      }
      case 'prog': {
        const names = programsOf(this.stacks);
        return this.ui.menu(el, names.length ? names.map(v => ({ text: v, on: v === b.args[name], run: () => set(v) })) : [{ text: t('noPrograms'), off: true }]);
      }
      case 'pin': return this.ui.pins(el, { role: spec.role, bus: Number(b.args.bus ?? 0), now: b.args[name] }, set);
      case 'color': return this.ui.color(el, b.args[name], set);
      case 'bool': return this.on.want('bool');
      case 'any': if (spec.list) return this.on.want('list');
    }
    if (TYPED.has(spec.k)) this.type(id, name, spec);
  }

  variables() { return [...new Set([...this.vars, ...variablesOf(this.stacks)])]; }

  // A text box right over the field / una caja de texto encima del campo
  type(id, name, spec) {
    const at = () => this.geo.get(id), old = at().b.args[name];
    const many = spec.k === 'note' || spec.k === 'code';
    const box = document.createElement(many ? 'textarea' : 'input');
    box.className = 'typing' + (spec.k === 'code' ? ' code' : '');
    box.value = old;
    box.spellcheck = false;
    box.autocapitalize = 'off';
    box.setAttribute('aria-label', this.ui.t('value'));
    if (spec.k === 'num') box.inputMode = 'text';
    this.host.append(box);
    const place = () => {
      const el = at()?.sockets[name]?.el;
      if (!el) return;
      const r = el.querySelector('.box').getBoundingClientRect(), h = this.host.getBoundingClientRect();
      Object.assign(box.style, {
        left: r.left - h.left + 'px', top: r.top - h.top + 'px', fontSize: 13 * this.k + 'px',
        width: Math.max(r.width, 44 * this.k) + (many ? 24 : 0) + 'px', height: r.height + (many ? 6 : 0) + 'px',
        borderRadius: (spec.k === 'num' ? 11 : 4) * this.k + 'px',
      });
    };
    const show = () => {
      at().b.args[name] = box.value;
      this.render();
      place();
    };
    let done = false;
    const close = (keep = true) => {
      if (done) return;
      done = true;
      this.typing = null;
      const b = at()?.b;
      box.remove();
      if (spec.piano) this.ui.close();
      if (!b) return;
      b.args[name] = old;
      if (keep) this.accept(b, name, spec, box.value, old);
      this.commit();
      this.svg.focus({ preventScroll: true });
    };
    box.addEventListener('input', show);
    box.addEventListener('blur', () => close());
    box.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') close(false);
      else if (e.key === 'Enter' && (!many || e.metaKey || e.ctrlKey)) close();
      else if (e.key === 'Tab') {
        e.preventDefault();
        close();
        this.nextField(id, name, e.shiftKey ? -1 : 1);
      }
    });
    this.typing = { close, place };
    place();
    box.focus();
    box.select();
    if (spec.piano) this.ui.piano(at().sockets[name].el, hz => { box.value = String(hz); show(); });
  }

  accept(b, name, spec, text, old) {
    const v = text.trim(), t = this.ui.t;
    const formula = src => {
      try {
        const block = readValue(src, functionsOf(this.stacks));
        if (!block) throw 0;
        if (['text', 'yes_no'].includes(block.type) && spec.k !== 'num') b.args[name] = block.args.s ?? block.args.v;
        else b.subs[name] = block;
      } catch { this.ui.say(t('badFormula', { text: src })); }
    };
    switch (spec.k) {
      case 'num':
        if (/^-?\d+,\d+$/.test(v)) b.args[name] = v.replace(',', '.');
        else if (NUMBER.test(v)) b.args[name] = v;
        else if (/^-?\.\d+$/.test(v)) b.args[name] = v.replace('.', '0.');
        else if (v) formula(v.replace(/^=/, ''));
        break;
      case 'any':
        if (v[0] === '=' && v.length > 1) formula(v.slice(1));
        else b.args[name] = /^-?\d+,\d+$/.test(v) ? v.replace(',', '.') : text;
        break;
      case 'word': this.rename(b, name, v); break;
      case 'param': this.renameParam(b, name, v); break;
      case 'side': case 'delay': b.args[name] = v === '0' && spec.k === 'delay' ? '' : /^\w*$/.test(v) ? v : old; break;
      default: b.args[name] = text;
    }
  }

  nextField(id, name, step) {
    const names = Object.entries(this.geo.get(id)?.sockets ?? {}).filter(([, s]) => s.el).map(([k]) => k);
    const next = names[names.indexOf(name) + step];
    if (next) this.open(id, next);
  }

  // ---- Names / nombres ----

  rename(b, name, text) {
    const old = b.args[name];
    if (b.type === 'fn' || b.type === 'pio') {
      const taken = [...functionsOf(this.stacks).keys(), ...programsOf(this.stacks), ...this.variables()].filter(n => n !== old);
      const next = cleanName(text, old);
      if (next === old) return;
      if (taken.includes(next) || !isFree(next)) return this.ui.say(this.ui.t('taken', { name: next }));
      b.args[name] = next;
      for (const x of this.all()) {
        for (const [k, spec] of Object.entries(argsOf(x))) {
          if (spec.k === (b.type === 'fn' ? 'fn' : 'prog') && x.args[k] === old) x.args[k] = next;
        }
      }
    } else b.args[name] = text || old; // words of PIO: labels, counts
  }
  renameParam(b, name, text) {
    if (b.type !== 'fn') return;
    const i = Number(name.slice(1)), old = b.params[i], body = this.geo.get(b.id).stack.blocks;
    if (!text) { // without a name it goes away / sin nombre, se quita
      b.params.splice(i, 1);
      b.defs?.splice(i, 1);
      for (const k of Object.keys(b.args)) if (/^p\d+$/.test(k)) delete b.args[k];
      for (const x of this.all()) {
        if (!['call', 'call_value'].includes(x.type) || x.args.fn !== b.args.name) continue;
        for (let j = i; j < x.n; j++) for (const from of [x.args, x.subs]) {
          if (from['a' + (j + 1)] !== undefined) from['a' + j] = from['a' + (j + 1)];
          else delete from['a' + j];
        }
      }
    } else {
      const next = cleanName(text, old);
      if (next === old || b.params.includes(next) || !isFree(next)) return;
      b.params[i] = next;
      for (const x of blocksIn(body)) {
        for (const [k, spec] of Object.entries(argsOf(x))) if (spec.k === 'var' && x.args[k] === old) x.args[k] = next;
      }
    }
    fill(b);
    this.fixCalls();
  }
  addParam(b) {
    const used = new Set([...b.params, ...this.variables()]);
    const name = [...'abcdefghjkmnpqrstuvwxyz'].find(c => !used.has(c) && isFree(c)) ?? cleanName('dato' + b.params.length, 'dato');
    b.params.push(name);
    if (b.defs) b.defs.push('');
    fill(b);
    this.fixCalls();
    this.commit();
    this.open(b.id, 'p' + (b.params.length - 1));
  }
  // The calls have as many boxes as the function has parameters
  fixCalls() {
    const fns = functionsOf(this.stacks);
    for (const b of this.all()) {
      const f = ['call', 'call_value'].includes(b.type) && fns.get(b.args.fn);
      if (!f) continue;
      const need = f.defs ? Math.max(f.defs.filter(d => !d).length, Math.min(b.n, f.params.length)) : f.params.length;
      if (b.n === need) continue;
      b.n = need;
      fill(b);
    }
  }

  newVariable(then) {
    this.ui.ask(this.ui.t('newVarTitle'), '', text => {
      const name = cleanName(text, '');
      if (!name) return;
      if (!isFree(name) || functionsOf(this.stacks).has(name) || programsOf(this.stacks).includes(name)) return this.ui.say(this.ui.t('taken', { name }));
      if (!this.vars.includes(name)) this.vars.push(name);
      if (then) then(name);
      this.commit();
    });
  }
  renameVariable(old) {
    this.ui.ask(this.ui.t('renameVarTitle', { name: old }), old, text => {
      const name = cleanName(text, old);
      if (name === old) return;
      if (!isFree(name) || functionsOf(this.stacks).has(name) || programsOf(this.stacks).includes(name)) return this.ui.say(this.ui.t('taken', { name }));
      this.vars = [...new Set(this.vars.map(v => v === old ? name : v))];
      for (const x of this.all()) {
        for (const [k, spec] of Object.entries(argsOf(x))) if (spec.k === 'var' && x.args[k] === old) x.args[k] = name;
      }
      this.commit();
    });
  }

  // ---- Menu, clipboard and keyboard / menú, copiar y teclado ----

  context(e) {
    e.preventDefault?.();
    this.typing?.close();
    const at = this.hit(e.target), t = this.ui.t;
    const spot = { getBoundingClientRect: () => new DOMRect(e.clientX, e.clientY, 0, 0) };
    if (!at || !this.geo.get(at.id)) {
      const p = this.toWorld(e.clientX, e.clientY);
      return this.ui.menu(spot, [
        { text: t('paste'), key: 'V', off: !this.board, run: () => this.paste(p) },
        { text: t('undo'), key: 'Z', off: !this.undos.length, run: () => this.undo() },
        { text: t('redo'), key: '⇧Z', off: !this.redos.length, run: () => this.redo() },
        null,
        { text: t('tidy'), off: !this.stacks.length, run: () => { this.arrange(); this.commit(); this.fit(); } },
        { text: t('deleteAll'), off: !this.stacks.length, run: () => { this.stacks = []; this.sel = null; this.commit(); } },
      ]);
    }
    this.select(at.id);
    const { b, list, index } = this.geo.get(at.id);
    const more = list && index < list.length - 1;
    this.ui.menu(spot, [
      { text: t('duplicate'), key: 'D', run: () => this.duplicate() },
      { text: t('copy'), key: 'C', run: () => this.copy() },
      { text: t('showCode'), run: () => this.on.showCode(b.id) },
      null,
      { text: t('delete'), key: '⌫', run: () => this.remove() },
      more && { text: t('deleteBelow'), run: () => { this.take(b.id); this.sel = null; this.commit(); } },
    ].filter(x => x !== false && x !== undefined));
  }

  remove() {
    if (!this.sel) return;
    const at = this.geo.get(this.sel.id);
    if (!at) return;
    const next = at.slot ? { id: at.parent.id, arg: at.slot } : at.list[at.index - 1] ?? at.parent ?? at.list[at.index + 1];
    const [b] = this.take(this.sel.id, !(isHat(at.b)));
    // What a loop holds stays / lo de adentro se queda
    const inside = at.slot ? [] : Object.values(b.bodies).flat();
    if (inside.length) {
      if (at.stack.blocks.length || at.parent) at.list.splice(at.index, 0, ...inside);
      else this.stacks.push({ x: at.stack.x, y: at.stack.y, blocks: inside });
    }
    this.sel = next ? { id: next.id, arg: next.arg } : null;
    this.commit();
  }
  copy() {
    const at = this.sel && this.geo.get(this.sel.id);
    if (!at) return;
    this.board = structuredClone(isHat(at.b) ? at.stack.blocks : [at.b]);
  }
  paste(p) {
    if (!this.board) return;
    this.insert(copy(this.board), p);
  }
  duplicate() {
    const at = this.sel && this.geo.get(this.sel.id);
    if (!at) return;
    const blocks = copy(isHat(at.b) ? at.stack.blocks : [at.b]);
    if (at.slot || isHat(at.b)) {
      this.stacks.push({ x: Math.round(at.x + 36), y: Math.round(at.y + at.h + 20), blocks });
    } else at.list.splice(at.index + 1, 0, ...blocks);
    this.sel = { id: blocks[0].id };
    this.commit();
  }

  // Without dragging: after the selected block, or in the selected box
  insert(blocks, p) {
    const at = this.sel && this.geo.get(this.sel.id), b = blocks[0];
    const free = !p && at;
    if (isValue(b)) {
      const specs = free && argsOf(at.b);
      const slot = free && (this.sel.arg && isSocket(specs[this.sel.arg]) ? this.sel.arg
        : Object.keys(at.sockets).find(k => isSocket(specs[k]) && !at.b.subs[k] && (kindOf(b) === 'bool') === (specs[k].k === 'bool')));
      if (slot) this.put(blocks, { parent: at.b, slot });
      else this.loose(blocks, p);
    } else {
      let list = null, index = 0;
      if (free && !isHat(b) && inPio(at.stack.blocks) === inPio(blocks)) {
        if (at.list) {
          const empty = Object.values(at.b.bodies).find(l => !l.length);
          [list, index] = empty ? [empty, 0] : [at.list, at.index + 1];
          if (kindOf(at.b) === 'end' || (kindOf(blocks.at(-1)) === 'end' && list[index])) list = null;
        }
      } else if (!p && !isHat(b)) { // nothing selected: at the end of the program
        const main = this.stacks.find(s => s.blocks[0].type === (inPio(blocks) ? 'pio' : 'start'));
        let end = main?.blocks;
        while (end?.at(-1)?.bodies.do && ['forever', 'repeat', 'while', 'until'].includes(end.at(-1).type)) end = end.at(-1).bodies.do;
        if (end && !(end.length && kindOf(end.at(-1)) === 'end')) [list, index] = [end, end.length];
      }
      if (list) list.splice(index, 0, ...blocks);
      else this.loose(blocks, p);
    }
    this.sel = { id: b.id };
    this.fixCalls();
    this.commit();
    this.reveal(b.id);
  }
  loose(blocks, p) {
    const r = this.svg.getBoundingClientRect();
    p ??= this.toWorld(r.left + r.width * 0.3, r.top + r.height * 0.3);
    let { x, y } = p;
    while (this.stacks.some(s => Math.abs(s.x - x) < 20 && Math.abs(s.y - y) < 20)) { x += 28; y += 28; }
    this.stacks.push({ x: Math.round(x), y: Math.round(y), blocks });
  }

  key(e) {
    const cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    const act = {
      z: () => e.shiftKey ? this.redo() : this.undo(), y: () => this.redo(), c: () => this.copy(), v: () => this.paste(),
      x: () => { this.copy(); this.remove(); }, d: () => this.duplicate(), '0': () => this.fit(),
      '=': () => this.zoom(this.k * 1.2), '+': () => this.zoom(this.k * 1.2), '-': () => this.zoom(this.k / 1.2),
    };
    if (cmd) {
      if (!act[k] || e.altKey) return;
      e.preventDefault();
      return act[k]();
    }
    const plain = {
      arrowdown: () => this.step(1), arrowup: () => this.step(-1), arrowright: () => this.across(1), arrowleft: () => this.across(-1),
      delete: () => this.remove(), backspace: () => this.remove(),
      enter: () => this.enter(), ' ': () => this.enter(),
      escape: () => this.sel?.arg ? this.select(this.sel.id) : this.select(null),
    }[k];
    if (!plain) return;
    e.preventDefault();
    plain();
  }
  // Up and down: the blocks as they are read / arriba y abajo, en orden de lectura
  step(by) {
    const order = [];
    const visit = list => { for (const b of list) { order.push(b.id); for (const l of Object.values(b.bodies)) visit(l); } };
    for (const s of [...this.stacks].sort((a, b) => a.x - b.x || a.y - b.y)) visit(s.blocks);
    if (!order.length) return;
    let id = this.sel?.id;
    while (id && !order.includes(id)) id = this.geo.get(id)?.parent.id; // a value: go from its block
    const i = id ? order.indexOf(id) + by : by > 0 ? 0 : order.length - 1;
    if (!order[i]) return;
    this.select(order[i]);
    this.reveal(order[i]);
    this.speak();
  }
  // Left and right: the boxes of the block / izquierda y derecha, sus casillas
  across(by) {
    const at = this.sel && this.geo.get(this.sel.id);
    if (!at) return;
    const stops = [];
    const visit = b => {
      stops.push({ id: b.id });
      for (const k of Object.keys(this.geo.get(b.id).sockets)) b.subs[k] ? visit(b.subs[k]) : stops.push({ id: b.id, arg: k });
    };
    let root = at;
    while (root.slot) root = this.geo.get(root.parent.id);
    visit(root.b);
    const i = stops.findIndex(s => s.id === this.sel.id && s.arg === this.sel.arg) + by;
    if (stops[i]) this.select(stops[i].id, stops[i].arg);
    this.speak();
  }
  enter() {
    if (!this.sel) return;
    const at = this.geo.get(this.sel.id), arg = this.sel.arg ?? Object.keys(at.sockets).find(k => !at.b.subs[k]);
    if (arg) this.open(this.sel.id, arg);
  }
  speak() {
    const at = this.sel && this.geo.get(this.sel.id);
    if (at) this.ui.speak(this.sel.arg ? String(at.b.args[this.sel.arg] || this.ui.t('emptyBox')) : describe(at.b, this.view.lang, this.view.ctx));
  }
}
export { LIMITS };
