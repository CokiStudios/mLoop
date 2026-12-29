// The circuit canvas: place parts, wire them, select, move, rotate and undo.
// El lienzo del circuito: poner piezas, cablear, mover, girar y deshacer.

import { svg } from '../view.js';
import { el } from '../popup.js';
import { PARTS, LED_COLORS, BULBS, RESISTORS, CAPS, terminalsOf, boxOf, netsOf, key } from './sim.js';
import { DRAW, U, HEX, ohmText } from './draw.js';

export const WIRE_COLORS = ['#1f63d6', '#1b7f45', '#f5c518', '#f08a24', '#7b3fc4', '#e9ecf1', '#d6332a', '#181b20'];
export const GROUPS = [
  ['boards', [['board', { size: 'full' }], ['board', { size: 'long' }], ['board', { size: 'mini' }], ['pico']]],
  ['power', [['bat9'], ['aa'], ['coin']]],
  ['basics', [['resistor'], ['led'], ['rgb'], ['bulb'], ['diode'], ['capacitor'], ['npn']]],
  ['controls', [['button'], ['switch'], ['pot'], ['ldr'], ['joystick']]],
  ['sensors', [['temp'], ['pir']]],
  ['outputs', [['buzzer'], ['abuzzer'], ['motor'], ['servo'], ['strip'], ['seg7'], ['ledbar'], ['relay'], ['lcd'], ['hc06']]],
  ['tools', [['meter']]],
];
const DEFAULTS = type => ({ ...PARTS[type].props });
const nameOf = (t, type, props) => t('c_' + type + (type === 'board' && props?.size && props.size !== 'full' ? '_' + props.size : ''));
const fmt = (n, d = 2) => Number(n.toFixed(d)).toString();

function thumb(type, props) {
  const part = { id: 'thumb', type, x: 0, y: 0, rot: 0, props: { ...DEFAULTS(type), ...props } };
  const [x0, y0, x1, y1] = PARTS[type].box(part), w = (x1 - x0) * U, h = (y1 - y0) * U;
  const s = svg('svg', { viewBox: `${x0 * U - 4} ${y0 * U - 4} ${w + 8} ${h + 8}`, 'aria-hidden': 'true', class: 'thumb' });
  const g = svg('g', { class: 'part t-' + type }, s);
  DRAW[type](g, part);
  return s;
}

export class Canvas {
  // ui: { t, say }; on: { change() the circuit changed, poke() an input moved }
  constructor(host, list, ui, on) {
    Object.assign(this, { host, list, ui, on, parts: [], wires: [], sel: null, draft: null, k: 1.4, px: 60, py: 60 });
    this.undos = [];
    this.redos = [];
    this.saved = this.snapshot();
    this.live = new Map();
    this.result = null;
    this.seq = 0;
    this.pointers = new Map();
    this.svg = svg('svg', { class: 'bench', tabindex: 0, role: 'application' }, null);
    this.world = svg('g', {}, this.svg);
    this.layer = {};
    for (const name of ['boards', 'parts', 'wires', 'pins', 'marks']) this.layer[name] = svg('g', { class: 'l-' + name }, this.world);
    this.hint = el('p', { className: 'bench-hint' });
    this.card = el('div', { className: 'inspector', hidden: true });
    this.zoomers = el('div', { className: 'view' });
    host.append(this.svg, this.hint, this.card, this.zoomers);
    this.buildZoom();
    this.svg.addEventListener('pointerdown', e => this.down(e));
    this.svg.addEventListener('pointermove', e => this.hover(e));
    this.svg.addEventListener('wheel', e => this.wheel(e), { passive: false });
    this.svg.addEventListener('keydown', e => this.key(e));
    this.svg.addEventListener('contextmenu', e => { e.preventDefault(); this.cancelDraft(); });
    let width = 0, height = 0;
    new ResizeObserver(() => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      // A new shape (the phone turned, the panel moved) frames the circuit again
      if (this.wantFit || Math.abs(w - width) > 60 || Math.abs(h - height) > 160) { this.wantFit = false; this.fit(); }
      width = w;
      height = h;
    }).observe(host);
    this.camera();
  }

  // ---- Document / documento ----
  data() { return { parts: this.parts, wires: this.wires }; }
  snapshot() { return JSON.stringify(this.data(), (k, v) => k === 'down' ? undefined : v); }
  load(doc, { keep } = {}) {
    const good = (doc?.parts ?? []).filter(p => PARTS[p.type] && Number.isFinite(p.x) && Number.isFinite(p.y));
    this.parts = structuredClone(good).map(p => ({ ...p, rot: p.rot & 3, props: { ...DEFAULTS(p.type), ...p.props, down: undefined } }));
    this.wires = structuredClone(doc?.wires ?? []).filter(w => w?.a && w?.b && this.term(w.a) && this.term(w.b));
    this.sel = this.draft = null;
    this.seq = Math.max(0, ...[...this.parts, ...this.wires].map(p => Number(String(p.id).slice(1)) || 0));
    if (keep) this.commit();
    else { this.undos = []; this.redos = []; this.saved = this.snapshot(); this.render(); this.on.change(); }
  }
  get empty() { return !this.parts.length; }
  get pico() { return this.parts.find(p => p.type === 'pico'); }
  part(id) { return this.parts.find(p => p.id === id); }
  term(ref) {
    const p = this.part(ref.p);
    return p && terminalsOf(p).find(t => t.t === ref.t);
  }
  commit() {
    const now = this.snapshot();
    if (now !== this.saved) {
      this.undos.push(this.saved);
      if (this.undos.length > 80) this.undos.shift();
      this.redos = [];
      this.saved = now;
    }
    this.render();
    this.on.change();
  }
  travel(from, to) {
    const s = from.pop();
    if (!s) return;
    to.push(this.saved);
    this.saved = s;
    const doc = JSON.parse(s);
    this.parts = doc.parts;
    this.wires = doc.wires;
    this.sel = this.draft = null;
    this.render();
    this.on.change();
  }
  undo() { this.travel(this.undos, this.redos); }
  redo() { this.travel(this.redos, this.undos); }

  // ---- Actions / acciones ----
  make(type, props, x, y) {
    const part = { id: 'p' + ++this.seq, type, x, y, rot: type === 'pico' ? 3 : 0, props: { ...DEFAULTS(type), ...props } };
    return part;
  }
  // A free spot near the middle of what is on screen
  spot(part) {
    const r = this.host.getBoundingClientRect(), mid = this.toPitch(r.left + r.width / 2, r.top + r.height / 2);
    const overlaps = () => {
      const a = boxOf(part);
      return this.parts.some(o => { if (o.type === 'board' && part.type !== 'board') return false; const b = boxOf(o); return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]; });
    };
    const [x0, y0, x1, y1] = boxOf({ ...part, x: 0, y: 0 });
    const cx = Math.round(mid[0] - (x0 + x1) / 2), cy = Math.round(mid[1] - (y0 + y1) / 2);
    for (let ring = 0; ring < 14; ring++) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      part.x = cx + dx * ring * 5;
      part.y = cy + dy * ring * 5;
      if (!overlaps()) return part;
    }
    part.x = cx; part.y = cy;
    return part;
  }
  add(type, props, at) {
    const part = this.make(type, props, 0, 0);
    if (at) { [part.x, part.y] = at; }
    else this.spot(part);
    this.parts.push(part);
    this.sel = { kind: 'part', id: part.id };
    this.commit();
    this.svg.focus({ preventScroll: true });
    if (!at) this.ensureSeen(part);
    return part;
  }
  ensureSeen(part) {
    const r = this.host.getBoundingClientRect();
    const [x0, y0, x1, y1] = boxOf(part).map((v, i) => v * U * this.k + (i % 2 ? this.py : this.px));
    if (x0 < 0 || y0 < 0 || x1 > r.width || y1 > r.height) this.fit();
  }
  remove() {
    const s = this.sel;
    if (!s) return;
    if (s.kind === 'wire') this.wires = this.wires.filter(w => w.id !== s.id);
    else {
      this.parts = this.parts.filter(p => p.id !== s.id);
      this.wires = this.wires.filter(w => w.a.p !== s.id && w.b.p !== s.id);
    }
    this.sel = null;
    this.commit();
  }
  rotate() {
    const p = this.sel?.kind === 'part' && this.part(this.sel.id);
    if (!p) return;
    // Around its middle, keeping the holes
    const before = boxOf(p);
    p.rot = (p.rot + 1) & 3;
    const after = boxOf(p);
    p.x += Math.round((before[0] + before[2] - after[0] - after[2]) / 2);
    p.y += Math.round((before[1] + before[3] - after[1] - after[3]) / 2);
    this.commit();
  }
  duplicate() {
    const p = this.sel?.kind === 'part' && this.part(this.sel.id);
    if (!p || p.type === 'pico') return;
    const copy = { ...structuredClone(p), id: 'p' + ++this.seq, x: p.x + 2, y: p.y + 2 };
    this.parts.push(copy);
    this.sel = { kind: 'part', id: copy.id };
    this.commit();
  }
  clear() {
    this.parts = [];
    this.wires = [];
    this.sel = this.draft = null;
    this.commit();
  }

  // ---- Camera / cámara ----
  buildZoom() {
    const b = (id, d, run) => {
      const n = el('button', { type: 'button', className: 'icon' });
      n.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${d}"/></svg>`;
      n.onclick = run;
      n.dataset.tip = id;
      this.zoomers.append(n);
    };
    b('zoomOut', 'M5 10h10', () => this.zoom(this.k / 1.25));
    b('fit', 'M4 8V4h4M12 4h4v4M16 12v4h-4M8 16H4v-4', () => this.fit());
    b('zoomIn', 'M10 5v10M5 10h10', () => this.zoom(this.k * 1.25));
  }
  camera() { this.world.setAttribute('transform', `translate(${this.px} ${this.py}) scale(${this.k})`); }
  zoom(k, cx, cy) {
    const r = this.host.getBoundingClientRect();
    const x = (cx ?? r.left + r.width / 2) - r.left, y = (cy ?? r.top + r.height / 2) - r.top;
    k = Math.max(0.35, Math.min(5, k));
    this.px = x - (x - this.px) * k / this.k;
    this.py = y - (y - this.py) * k / this.k;
    this.k = k;
    this.camera();
  }
  fit() {
    const r = this.host.getBoundingClientRect();
    if (!r.width || !r.height) { this.wantFit = true; return; }
    if (!this.parts.length) { this.k = 1.4; this.px = 60; this.py = 80; return this.camera(); }
    const boxes = this.parts.map(boxOf);
    const x0 = Math.min(...boxes.map(b => b[0])) * U - 20, y0 = Math.min(...boxes.map(b => b[1])) * U - 20;
    const x1 = Math.max(...boxes.map(b => b[2])) * U + 20, y1 = Math.max(...boxes.map(b => b[3])) * U + 20;
    this.k = Math.max(0.35, Math.min(2.4, Math.min(r.width / (x1 - x0), r.height / (y1 - y0))));
    this.px = (r.width - (x1 - x0) * this.k) / 2 - x0 * this.k;
    this.py = (r.height - (y1 - y0) * this.k) / 2 - y0 * this.k;
    this.camera();
  }
  toWorld(cx, cy) {
    const r = this.svg.getBoundingClientRect();
    return [(cx - r.left - this.px) / this.k, (cy - r.top - this.py) / this.k];
  }
  toPitch(cx, cy) { return this.toWorld(cx, cy).map(v => v / U); }
  // The wheel only zooms; dragging the background moves. Guessing which one a
  // wheel meant made it do both. / La rueda solo hace zoom; el fondo se arrastra.
  wheel(e) {
    e.preventDefault();
    const pinch = e.ctrlKey || e.metaKey;
    const step = Math.max(-100, Math.min(100, e.deltaY * (e.deltaMode ? 24 : 1)));
    this.zoom(this.k * Math.exp(-step * (pinch ? 0.008 : 0.002)), e.clientX, e.clientY);
  }

  // ---- Drawing / dibujo ----
  render() {
    const { t } = this.ui;
    for (const l of Object.values(this.layer)) l.replaceChildren();
    this.live.clear();
    for (const p of this.parts) this.drawPart(p);
    this.drawWires();
    this.drawPins();
    this.hint.hidden = this.parts.length > 0;
    this.hint.textContent = t('benchStart');
    this.svg.setAttribute('aria-label', t('benchLabel'));
    this.drawCard();
    if (this.result) this.show(this.result);
  }
  drawPart(p) {
    const g = svg('g', { class: `part t-${p.type}${this.sel?.id === p.id ? ' sel' : ''}`, 'data-id': p.id, transform: this.where(p) },
      this.layer[p.type === 'board' ? 'boards' : 'parts']);
    const [x0, y0, x1, y1] = PARTS[p.type].box(p);
    if (p.type !== 'board') svg('rect', { class: 'grab', x: x0 * U, y: y0 * U, width: (x1 - x0) * U, height: (y1 - y0) * U, rx: 4 }, g);
    const live = DRAW[p.type](g, p);
    if (live) this.live.set(p.id, live);
    if (this.sel?.id === p.id) svg('rect', { class: 'halo-sel', x: x0 * U - 2, y: y0 * U - 2, width: (x1 - x0) * U + 4, height: (y1 - y0) * U + 4, rx: 6 }, g);
    if (p.type === 'board') for (const tm of PARTS.board.pins(p)) svg('circle', { class: 'bbhole', cx: tm.x * U, cy: tm.y * U, r: 4.6, 'data-part': p.id, 'data-t': tm.t, 'data-strip': tm.strip }, g);
    return g;
  }
  where(p) { return `translate(${p.x * U} ${p.y * U}) rotate(${p.rot * 90})`; }
  wirePath(w, draftEnd) {
    const a = this.term(w.a), b = draftEnd ?? this.term(w.b);
    if (!a || !b) return '';
    const pts = [[a.x * U, a.y * U], ...(w.bends ?? []).map(q => [q.x * U, q.y * U]), [b.x * U, b.y * U]];
    if (pts.length === 2) { // almost straight, just enough to tell two wires apart
      const [[x0, y0], [x1, y1]] = pts, d = Math.hypot(x1 - x0, y1 - y0), lift = Math.min(5, d * 0.03);
      return `M${x0} ${y0}C${x0 + (x1 - x0) * 0.25} ${y0 - lift} ${x0 + (x1 - x0) * 0.75} ${y1 - lift} ${x1} ${y1}`;
    }
    return 'M' + pts.map(q => q.join(' ')).join('L');
  }
  drawWires() {
    this.layer.wires.replaceChildren();
    for (const w of this.wires) {
      const d = this.wirePath(w), g = svg('g', { class: `wire${this.sel?.id === w.id ? ' sel' : ''}`, 'data-wire': w.id }, this.layer.wires);
      svg('path', { class: 'hit', d }, g);
      svg('path', { class: 'edge', d }, g);
      svg('path', { class: 'core', d, stroke: w.color }, g);
      for (const ref of [w.a, w.b]) {
        const tm = this.term(ref);
        svg('circle', { class: 'plug', cx: tm.x * U, cy: tm.y * U, r: 2.6, fill: w.color }, g);
      }
    }
    if (this.draft) this.drawDraft();
  }
  drawDraft() {
    this.layer.marks.querySelector('.draft')?.remove();
    const w = this.draft;
    if (!w) return;
    const end = w.at ? { x: w.at[0] / U, y: w.at[1] / U } : this.term(w.a);
    svg('path', { class: 'draft', d: this.wirePath(w, end), stroke: w.color }, this.layer.marks);
  }
  drawPins() {
    this.layer.pins.replaceChildren();
    for (const p of this.parts) {
      if (p.type === 'board') continue;
      const name = nameOf(this.ui.t, p.type, p.props);
      for (const tm of terminalsOf(p)) {
        const c = svg('circle', { class: 'pin', cx: tm.x * U, cy: tm.y * U, r: 3.8, 'data-part': p.id, 'data-t': tm.t, tabindex: 0, role: 'button', 'aria-label': `${name}, ${tm.label ?? this.ui.t('pin_' + tm.t)}` }, this.layer.pins);
        svg('title', {}, c).textContent = tm.label ?? this.ui.t('pin_' + tm.t);
      }
    }
  }

  // ---- Pointer / puntero ----
  hover(e) {
    const hole = e.target.closest?.('[data-strip]');
    this.layer.marks.querySelector('.strip-glow')?.remove();
    if (hole && !this.busy) {
      const p = this.part(hole.dataset.part);
      const g = svg('g', { class: 'strip-glow' }, this.layer.marks);
      for (const tm of terminalsOf(p)) if (tm.strip === hole.dataset.strip) svg('circle', { cx: tm.x * U, cy: tm.y * U, r: 3.4 }, g);
    }
    if (this.draft && !this.busy) {
      this.draft.at = this.toWorld(e.clientX, e.clientY);
      this.drawDraft();
    }
  }
  drag(e, { move, end, click }) {
    const x0 = e.clientX, y0 = e.clientY;
    let moved = false;
    this.busy = true;
    const mv = ev => {
      if (ev.pointerId !== e.pointerId || this.pinching) return;
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      moved = true;
      move?.(ev);
    };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      this.busy = false;
      removeEventListener('pointermove', mv);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      if (moved) end?.(ev, ev.type === 'pointercancel');
      else if (ev.type === 'pointerup') click?.(ev);
    };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }
  down(e) {
    this.pointers.set(e.pointerId, e);
    const lift = () => { this.pointers.delete(e.pointerId); this.pinching = this.pointers.size > 1; };
    addEventListener('pointerup', lift, { once: true });
    addEventListener('pointercancel', lift, { once: true });
    if (this.pointers.size === 2) return this.pinch();
    if (e.button === 2) return;
    const pin = e.target.closest('[data-t]'), wire = e.target.closest('[data-wire]'), group = e.target.closest('[data-id]');
    if (pin) { e.preventDefault(); return this.wireAt(e, { p: pin.dataset.part, t: pin.dataset.t }); }
    this.svg.focus({ preventScroll: true });
    if (this.draft) return this.bend(e);
    if (wire) return this.select({ kind: 'wire', id: wire.dataset.wire });
    if (group) {
      const p = this.part(group.dataset.id);
      if (['button', 'pir', 'joystick'].includes(p.type) && e.target.closest('.btncap')) return this.press(e, p);
      if (p.type === 'pot' && e.target.closest('.knobface, .hand')) return this.twist(e, p);
      return this.lift(e, p);
    }
    const { px, py } = this;
    this.drag(e, {
      move: ev => { this.px = px + ev.clientX - e.clientX; this.py = py + ev.clientY - e.clientY; this.camera(); },
      click: () => this.select(null),
    });
  }
  pinch() {
    this.pinching = true;
    const start = [...this.pointers.values()], ids = start.map(p => p.pointerId), now = new Map(start.map(p => [p.pointerId, p]));
    const span = () => { const [a, b] = ids.map(i => now.get(i)); return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1; };
    const mid = () => { const [a, b] = ids.map(i => now.get(i)); return [(a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2]; };
    let d = span(), m = mid();
    const move = ev => {
      if (!now.has(ev.pointerId)) return;
      now.set(ev.pointerId, ev);
      const d2 = span(), m2 = mid();
      this.px += m2[0] - m[0];
      this.py += m2[1] - m[1];
      this.zoom(this.k * d2 / d, ...m2);
      d = d2; m = m2;
    };
    const end = ev => {
      if (!now.has(ev.pointerId)) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  }
  press(e, p) {
    this.select({ kind: 'part', id: p.id }, { quiet: true });
    const since = performance.now();
    const set = down => { p.props.down = down; this.live.get(p.id)?.(); this.on.poke(); };
    set(true);
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      setTimeout(() => set(false), Math.max(0, 150 - (performance.now() - since))); // a tap lasts like a finger
    };
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }
  twist(e, p) {
    this.select({ kind: 'part', id: p.id }, { quiet: true });
    const center = () => {
      const [ax, ay] = [20, -27], [cx, cy] = [[ax, ay], [-ay, ax], [-ax, -ay], [ay, -ax]][p.rot];
      const r = this.svg.getBoundingClientRect();
      return [r.left + this.px + (p.x * U + cx) * this.k, r.top + this.py + (p.y * U + cy) * this.k];
    };
    const turn = ev => {
      const [x, y] = center();
      let a = Math.atan2(ev.clientX - x, y - ev.clientY) * 180 / Math.PI - p.rot * 90;
      a = ((a + 540) % 360) - 180;
      const t = (Math.max(-135, Math.min(135, a)) + 135) / 270;
      if (ev.type !== 'pointerdown' && Math.abs(t - p.props.turn) > 0.6) return; // no jump from end to end
      p.props.turn = Math.round(t * 100) / 100;
      this.live.get(p.id)?.();
      this.on.poke();
    };
    turn(e);
    this.drag(e, { move: turn, end: () => this.commit(), click: () => this.commit() });
  }
  // Moving a board carries what is plugged into it / la placa lleva lo enchufado
  plugged(board) {
    const holes = new Set(terminalsOf(board).map(t => t.x + ',' + t.y));
    return this.parts.filter(p => p !== board && p.type !== 'board' && terminalsOf(p).some(t => holes.has(t.x + ',' + t.y)));
  }
  lift(e, p) {
    this.select({ kind: 'part', id: p.id });
    const set = p.type === 'board' ? [p, ...this.plugged(p)] : [p], from = new Map(set.map(q => [q, [q.x, q.y]]));
    const ids = new Set(set.map(q => q.id));
    const [sx, sy] = this.toPitch(e.clientX, e.clientY);
    const bends = this.wires.filter(w => ids.has(w.a.p) && ids.has(w.b.p) && w.bends?.length).map(w => [w, w.bends.map(b => ({ ...b }))]);
    this.drag(e, {
      move: ev => {
        const [x, y] = this.toPitch(ev.clientX, ev.clientY), dx = Math.round(x - sx), dy = Math.round(y - sy);
        for (const [q, [ox, oy]] of from) {
          q.x = ox + dx;
          q.y = oy + dy;
          this.world.querySelector(`[data-id="${q.id}"]`)?.setAttribute('transform', this.where(q));
        }
        for (const [w, old] of bends) w.bends = old.map(b => ({ x: b.x + dx, y: b.y + dy }));
        this.drawWires();
        this.drawPins();
        this.marks(set);
        this.host.classList.toggle('trashing-part', !!document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-trash]'));
      },
      end: (ev, cancelled) => {
        this.host.classList.remove('trashing-part');
        this.layer.marks.replaceChildren();
        if (cancelled) for (const [q, [ox, oy]] of from) { q.x = ox; q.y = oy; }
        else if (document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-trash]')) return this.remove();
        this.commit();
      },
      click: () => { if (p.type === 'switch') { p.props.on = !p.props.on; this.commit(); } },
    });
  }
  // Which holes the legs would go into / en qué agujeros entrarían las patas
  marks(set) {
    this.layer.marks.querySelector('.plugs')?.remove();
    const holes = new Set();
    for (const b of this.parts) if (b.type === 'board' && !set.includes(b)) for (const t of terminalsOf(b)) holes.add(t.x + ',' + t.y);
    const g = svg('g', { class: 'plugs' }, this.layer.marks);
    for (const p of set) if (p.type !== 'board') for (const t of terminalsOf(p)) if (holes.has(t.x + ',' + t.y)) svg('circle', { cx: t.x * U, cy: t.y * U, r: 4.5 }, g);
  }

  // ---- Wires / cables ----
  pickColor(a, b) {
    for (const ref of [a, b]) {
      const p = this.part(ref.p);
      const plus = /^(\+|3V3|VBUS|VSYS)$/.test(ref.t) && ['bat9', 'aa', 'coin', 'pico'].includes(p.type) || /^(tp|bp)\d/.test(ref.t);
      const minus = /^(-|GND\d)$/.test(ref.t) && ['bat9', 'aa', 'coin', 'pico'].includes(p.type) || /^(tn|bn)\d/.test(ref.t);
      if (plus) return '#d6332a';
      if (minus) return '#181b20';
    }
    return WIRE_COLORS[this.wires.length % 6];
  }
  finish(a, b) {
    if (a.p === b.p && a.t === b.t) return false;
    const exists = this.wires.some(w => [w.a, w.b].every(r => (r.p === a.p && r.t === a.t) || (r.p === b.p && r.t === b.t)));
    const bends = this.draft?.bends ?? [];
    this.ui.unsay(this.ui.t('wiring'));
    this.draft = null;
    this.layer.marks.replaceChildren();
    if (exists) return true;
    this.wires.push({ id: 'w' + ++this.seq, a, b, color: this.pickColor(a, b), bends });
    this.sel = null;
    this.commit();
    return true;
  }
  startDraft(a) {
    this.draft = { a, bends: [], color: this.pickColor(a, a), at: null };
    this.select(null, { quiet: true });
    this.ui.say(this.ui.t('wiring'));
  }
  cancelDraft() {
    this.ui.unsay(this.ui.t('wiring'));
    this.draft = null;
    this.layer.marks.replaceChildren();
  }
  wireAt(e, ref) {
    if (this.draft) { this.finish(this.draft.a, ref); return; }
    this.startDraft(ref);
    this.drag(e, {
      move: ev => { if (this.draft) { this.draft.at = this.toWorld(ev.clientX, ev.clientY); this.drawDraft(); } },
      end: ev => {
        const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-t]');
        if (over && this.draft) this.finish(this.draft.a, { p: over.dataset.part, t: over.dataset.t });
      },
    });
  }
  bend(e) {
    const { px, py } = this;
    this.drag(e, {
      move: ev => { this.px = px + ev.clientX - e.clientX; this.py = py + ev.clientY - e.clientY; this.camera(); },
      click: ev => {
        if (!this.draft) return;
        const [x, y] = this.toPitch(ev.clientX, ev.clientY);
        this.draft.bends.push({ x: Math.round(x), y: Math.round(y) });
        this.drawDraft();
      },
    });
  }

  // ---- Selection and keyboard / selección y teclado ----
  select(sel, { quiet } = {}) {
    if (this.sel?.id === sel?.id) return;
    this.sel = sel;
    for (const n of this.world.querySelectorAll('.sel')) n.classList.remove('sel');
    this.world.querySelector('.halo-sel')?.remove();
    if (sel) {
      const node = this.world.querySelector(sel.kind === 'wire' ? `[data-wire="${sel.id}"]` : `[data-id="${sel.id}"]`);
      node?.classList.add('sel');
      if (node && sel.kind === 'part') {
        const [x0, y0, x1, y1] = PARTS[this.part(sel.id).type].box(this.part(sel.id));
        svg('rect', { class: 'halo-sel', x: x0 * U - 2, y: y0 * U - 2, width: (x1 - x0) * U + 4, height: (y1 - y0) * U + 4, rx: 6 }, node);
      }
    }
    this.drawCard();
    if (!quiet && this.result) this.show(this.result);
  }
  key(e) {
    const cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    const pin = e.target.closest?.('[data-t]');
    if (pin && (k === 'enter' || k === ' ')) {
      e.preventDefault();
      const ref = { p: pin.dataset.part, t: pin.dataset.t };
      if (this.draft) this.finish(this.draft.a, ref);
      else this.startDraft(ref);
      return;
    }
    if (cmd) {
      const act = { z: () => e.shiftKey ? this.redo() : this.undo(), y: () => this.redo(), d: () => this.duplicate(), '0': () => this.fit() }[k];
      if (act && !e.altKey) { e.preventDefault(); act(); }
      return;
    }
    if (k === 'escape') { if (this.draft) this.cancelDraft(); else this.select(null); return; }
    if (k === 'delete' || k === 'backspace') { e.preventDefault(); return this.remove(); }
    if (k === 'r') { e.preventDefault(); return this.rotate(); }
    const step = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
    const p = this.sel?.kind === 'part' && this.part(this.sel.id);
    if (step && p) {
      e.preventDefault();
      for (const q of p.type === 'board' ? [p, ...this.plugged(p)] : [p]) { q.x += step[0]; q.y += step[1]; }
      this.commit();
    }
  }

  // ---- The card of the selected part / la ficha de la pieza ----
  drawCard() {
    const { t } = this.ui, s = this.sel, card = this.card;
    this.readout = null;
    card.replaceChildren();
    if (!s) { card.hidden = true; return; }
    card.hidden = false;
    const button = (text, run, cls) => { const b = el('button', { type: 'button', className: cls ?? '' }, text); b.onclick = run; return b; };
    const head = name => el('div', { className: 'head' }, el('h2', {}, name), button('×', () => this.select(null), 'x'));
    if (s.kind === 'wire') {
      const w = this.wires.find(x => x.id === s.id);
      if (!w) { card.hidden = true; return; }
      const row = el('div', { className: 'swatches', role: 'group', 'aria-label': t('wireColor') });
      for (const c of WIRE_COLORS) {
        const b = button('', () => { w.color = c; this.commit(); });
        b.style.background = c;
        b.setAttribute('aria-label', c);
        b.setAttribute('aria-pressed', c === w.color);
        row.append(b);
      }
      card.append(head(t('c_wire')), row, el('div', { className: 'actions' }, button(t('delete'), () => this.remove())));
      return;
    }
    const p = this.part(s.id);
    if (!p) { card.hidden = true; return; }
    card.append(head(nameOf(t, p.type, p.props)));
    const choose = (label, prop, options) => {
      const sel = el('select', {}, ...options.map(([v, text]) => el('option', { value: String(v), selected: String(p.props[prop]) === String(v) }, text)));
      sel.onchange = () => { p.props[prop] = typeof options[0][0] === 'number' ? Number(sel.value) : sel.value; this.commit(); };
      return el('label', {}, el('span', {}, label), sel);
    };
    const slide = (label, prop) => {
      const r = el('input', { type: 'range', min: 0, max: 100, value: Math.round(p.props[prop] * 100) });
      r.oninput = () => { p.props[prop] = r.value / 100; this.live.get(p.id)?.(); this.on.poke(); };
      r.onchange = () => this.commit();
      return el('label', {}, el('span', {}, label), r);
    };
    // Full and long boards share their holes, so what is plugged in stays put
    if (p.type === 'board' && p.props.size !== 'mini') card.append(choose(t('boardSize'), 'size', [['full', '30 ' + t('cols')], ['long', '50 ' + t('cols')]]));
    if (p.type === 'resistor') card.append(choose(t('resistance'), 'ohms', RESISTORS.map(v => [v, ohmText(v)])));
    if (p.type === 'capacitor') card.append(choose(t('capacitance'), 'uf', CAPS.map(v => [v, v + ' µF'])));
    if (p.type === 'bulb') card.append(choose(t('voltage'), 'volts', Object.keys(BULBS).map(v => [Number(v), v + ' V'])));
    if (p.type === 'aa') card.append(choose(t('cells'), 'cells', [1, 2, 3, 4].map(v => [v, `${v} (${fmt(v * 1.5, 1)} V)`])));
    if (p.type === 'meter') card.append(choose(t('measure'), 'mode', [['V', t('measV')], ['mA', t('measA')], ['ohm', t('measR')]]));
    if (p.type === 'led') {
      const row = el('div', { className: 'swatches', role: 'group', 'aria-label': t('chooseColor') });
      for (const c of Object.keys(LED_COLORS)) {
        const b = button('', () => { p.props.color = c; this.commit(); });
        b.style.background = HEX[c];
        b.setAttribute('aria-label', t('light_' + c));
        b.setAttribute('aria-pressed', c === p.props.color);
        row.append(b);
      }
      card.append(row);
    }
    if (p.type === 'pot') card.append(slide(t('turn'), 'turn'));
    if (p.type === 'ldr') card.append(slide(t('brightness'), 'light'));
    if (p.type === 'temp') card.append(slide(t('temperature'), 'heat'));
    if (p.type === 'joystick') card.append(slide(t('axisX'), 'jx'), slide(t('axisY'), 'jy'));
    if (p.type === 'switch') {
      const b = button(p.props.on ? t('switchOn') : t('switchOff'), () => { p.props.on = !p.props.on; this.commit(); }, 'line');
      card.append(b);
    }
    if (p.type === 'hc06') { // the phone on the other side / el celular del otro lado
      const input = el('input', { type: 'text', maxLength: 32, placeholder: t('phoneText'), 'aria-label': t('phoneText') });
      const go = () => { if (this.on.send(p, input.value)) input.value = ''; };
      input.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') go(); };
      card.append(el('label', {}, el('span', {}, t('phone')), input), button(t('phoneSend'), go, 'line'));
    }
    const how = t('h_' + p.type);
    if (how !== 'h_' + p.type) card.append(el('p', { className: 'how' }, how));
    this.readout = el('dl', { className: 'readout' });
    this.warnLine = el('p', { className: 'warnline', role: 'status' });
    card.append(this.readout, this.warnLine, el('div', { className: 'actions' },
      button(t('turnIt'), () => this.rotate()), p.type === 'pico' ? null : button(t('duplicate'), () => this.duplicate()), button(t('delete'), () => this.remove(), 'del')));
  }

  // ---- What the simulation says / lo que dice la simulación ----
  show(result) {
    this.result = result;
    const { t } = this.ui;
    for (const [id, live] of this.live) live(result.parts.get(id));
    this.world.querySelectorAll('.badge').forEach(n => n.remove());
    const worst = new Map();
    for (const w of result.warnings) if (!worst.has(w.part)) worst.set(w.part, w.id);
    for (const [id, what] of worst) {
      const p = this.part(id);
      if (!p) continue;
      const [x0, y0, x1] = boxOf(p);
      const g = svg('g', { class: 'badge ' + what, transform: `translate(${(x0 + x1) / 2 * U} ${y0 * U - 9})` }, this.layer.marks);
      svg('path', { d: 'M0 -9L10 8H-10Z' }, g);
      svg('text', { y: 6, 'text-anchor': 'middle' }, g).textContent = '!';
      svg('title', {}, g).textContent = t('w_' + what);
    }
    if (!this.readout || this.sel?.kind !== 'part') return;
    const r = result.parts.get(this.sel.id), p = this.part(this.sel.id);
    if (!r || !p) return;
    const rows = [];
    if (!['board', 'pico', 'meter'].includes(p.type)) {
      rows.push([t('volts'), fmt(Math.abs(r.v)) + ' V']);
      rows.push([t('amps'), fmt(r.i * 1000, 1) + ' mA']);
    }
    if (p.type === 'motor') rows.push([t('speed'), Math.round(Math.abs(r.speed ?? 0) * 100) + ' %']);
    if (p.type === 'servo') rows.push([t('angle'), r.angle === undefined ? '—' : Math.round(r.angle) + '°']);
    this.readout.replaceChildren(...rows.flatMap(([a, b]) => [el('dt', {}, a), el('dd', {}, b)]));
    this.warnLine.textContent = worst.has(p.id) ? t('w_' + worst.get(p.id)) : '';
  }
  quiet() {
    this.result = null;
    for (const p of this.parts) delete p.props.down;
    for (const [, live] of this.live) live(undefined);
    this.world.querySelectorAll('.badge').forEach(n => n.remove());
    this.readout?.replaceChildren();
    if (this.warnLine) this.warnLine.textContent = '';
  }

  // ---- The list of parts / la lista de piezas ----
  drawList() {
    const { t } = this.ui, nodes = [];
    for (const [group, items] of GROUPS) {
      nodes.push(el('h2', {}, t('g_' + group)));
      const grid = el('div', { className: 'grid' });
      for (const [type, props = {}] of items) {
        const name = nameOf(t, type, props);
        const b = el('button', { type: 'button', className: 'item' }, thumb(type, props), el('span', {}, name));
        let dragged = false;
        b.addEventListener('pointerdown', e => {
          if (e.button) return;
          dragged = false;
          const x0 = e.clientX, y0 = e.clientY;
          let ghost = null;
          const move = ev => {
            if (ev.pointerId !== e.pointerId) return;
            const dx = Math.abs(ev.clientX - x0), dy = Math.abs(ev.clientY - y0);
            if (!ghost) {
              if (Math.hypot(dx, dy) < 6 || e.pointerType === 'touch' && dx <= dy) return; // that is scrolling
              dragged = true;
              ghost = thumb(type, props);
              ghost.classList.add('ghost-part');
              const [bx0, by0, bx1, by1] = PARTS[type].box({ type, props: { ...DEFAULTS(type), ...props } });
              ghost.style.width = (bx1 - bx0) * U * this.k + 'px';
              ghost.style.height = (by1 - by0) * U * this.k + 'px';
              document.body.append(ghost);
              document.body.classList.remove('parts-open');
            }
            ghost.style.left = ev.clientX + 'px';
            ghost.style.top = ev.clientY + 'px';
          };
          const up = ev => {
            if (ev.pointerId !== e.pointerId) return;
            removeEventListener('pointermove', move);
            removeEventListener('pointerup', up);
            removeEventListener('pointercancel', up);
            if (!ghost) return;
            ghost.remove();
            if (ev.type === 'pointercancel' || !this.svg.contains(document.elementFromPoint(ev.clientX, ev.clientY))) return;
            // the part's box is centred under the finger
            const part = this.make(type, props, 0, 0), [x, y] = this.toPitch(ev.clientX, ev.clientY), box = boxOf(part);
            this.add(type, props, [Math.round(x - (box[0] + box[2]) / 2), Math.round(y - (box[1] + box[3]) / 2)]);
          };
          addEventListener('pointermove', move);
          addEventListener('pointerup', up);
          addEventListener('pointercancel', up);
        });
        b.addEventListener('click', () => {
          if (dragged) return;
          document.body.classList.remove('parts-open');
          this.add(type, props);
        });
        grid.append(b);
      }
      nodes.push(grid);
    }
    this.list.replaceChildren(...nodes);
    for (const b of this.zoomers.children) { b.title = t(b.dataset.tip); b.setAttribute('aria-label', t(b.dataset.tip)); }
  }
}
export { netsOf, key };
