// Draws blocks as SVG. Each one looks like a small circuit module: gold header
// pins below, holes above, so what fits together is easy to see.
// Dibuja los bloques en SVG: pines dorados abajo y sus huecos arriba.

import { argsOf, labelOf, kindOf, DEFS, optionText, pinNumber, count, LIMITS } from './defs.js';

const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs, parent) {
  const el = document.createElementNS(NS, tag);
  for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) el.setAttribute(k, attrs[k]);
  parent?.append(el);
  return el;
}

// Sizes in block units / medidas
export const G = {
  row: 34, value: 26, field: 22, gap: 6, pad: 10,
  arm: 14, foot: 14, mouth: 22,   // C-shaped blocks
  pin: 6, pinX: 14, pinH: 4,      // header pins: two, 6 wide, 6 apart
  r: 3, hat: 12, hole: 30,
};

const FONT = {
  label: '500 13px Outfit, system-ui, sans-serif',
  field: '500 13px Outfit, system-ui, sans-serif',
  code: '500 12px "JetBrains Mono", ui-monospace, Menlo, monospace',
};
const ruler = document.createElement('canvas').getContext('2d');
let widths = new Map();
export function textWidth(text, font = 'label') {
  const k = font + text;
  if (!widths.has(k)) {
    ruler.font = FONT[font];
    widths.set(k, Math.ceil(ruler.measureText(text).width));
  }
  return widths.get(k);
}
export const forgetWidths = () => { widths = new Map(); }; // when the fonts arrive

const HOLES = 'v5h8v-5h4v5h8v-5'; // one more than the pin on each side
const pinsPath = (x, y) => `M${x} ${y}h6v4h-6zM${x + 12} ${y}h6v4h-6z`;

function stackPath(w, parts, hat, r = G.r) {
  const R = G.hat;
  let d = hat ? `M0 ${R}a${R} ${R} 0 0 1 ${R} ${-R}H${w - R}a${R} ${R} 0 0 1 ${R} ${R}`
    : `M0 ${r}a${r} ${r} 0 0 1 ${r} ${-r}H${G.pinX - 1}${HOLES}H${w - r}a${r} ${r} 0 0 1 ${r} ${r}`;
  let y = 0;
  parts.forEach((p, i) => {
    y += p.h;
    if (p.body) d += `V${y - r}a${r} ${r} 0 0 0 ${r} ${r}H${G.arm + G.pinX - 1}${HOLES}H${w - r}a${r} ${r} 0 0 1 ${r} ${r}`;
    else if (parts[i + 1]?.body) d += `V${y - r}a${r} ${r} 0 0 1 ${-r} ${r}H${G.arm + r}a${r} ${r} 0 0 0 ${-r} ${r}`;
  });
  return d + `V${y - r}a${r} ${r} 0 0 1 ${-r} ${r}H${r}a${r} ${r} 0 0 1 ${-r} ${-r}Z`;
}
const pillPath = (w, h, r = Math.min(h / 2, 13)) =>
  `M${r} 0H${w - r}a${r} ${r} 0 0 1 ${r} ${r}V${h - r}a${r} ${r} 0 0 1 ${-r} ${r}H${r}a${r} ${r} 0 0 1 ${-r} ${-r}V${r}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
function hexPath(w, h) {
  const p = Math.min(h / 2, 13);
  return `M${p} 0H${w - p}L${w} ${h / 2}L${w - p} ${h}H${p}L0 ${h / 2}Z`;
}

const cut = (text, n) => text.length > n ? text.slice(0, n - 1) + '…' : text;
const isNumber = v => /^-?(\d(_?\d)*(\.\d+)?|0x[0-9a-f_]+|0b[01_]+)$/i.test(v);

export class View {
  constructor() {
    this.lang = 'es';
    this.ctx = { fns: new Map() };
  }

  // ---- Size of everything / medidas de todo ----

  field(b, name, spec) {
    const v = b.args[name] ?? spec.d ?? '';
    const f = { k: 'field', name, spec, v, h: G.field, text: v, font: 'field', look: 'white', shape: 'rect' };
    const box = (extra, min) => { f.w = Math.max(min, textWidth(f.text, f.font) + extra); };
    switch (spec.k) {
      case 'num': f.shape = 'pill'; box(16, 32); break;
      case 'any':
        if (spec.list && v === '') { Object.assign(f, { look: 'empty', text: this.lang === 'es' ? 'lista' : 'list' }); box(14, 34); break;}
        f.shape = isNumber(v) ? 'pill' : 'rect';
        f.text = cut(v, 40);
        box(16, 28);
        break;
      case 'str': f.text = cut(v, 40); box(16, 28); break;
      case 'word': box(16, 28); break;
      case 'bool': Object.assign(f, { look: 'empty', shape: 'hex', text: '', w: 40 }); break;
      case 'pin': {
        const n = pinNumber(v);
        Object.assign(f, { look: 'pin', text: v === 'LED' ? 'LED' : 'GP' + v, wire: n < 0 ? null : n % 10 });
        box(24, 48);
        break;
      }
      case 'color': Object.assign(f, { look: 'color', shape: 'pill', text: '', w: 38 }); break;
      case 'note': case 'code':
        f.font = spec.k === 'code' ? 'code' : 'field';
        f.lines = v.split('\n').map(l => cut(l, 56));
        f.w = Math.max(40, ...f.lines.map(l => textWidth(l, f.font) + 16));
        f.h = f.lines.length * 17 + 7;
        break;
      case 'param': Object.assign(f, { look: 'param', shape: 'pill' }); box(18, 26); break;
      case 'side': Object.assign(f, { look: 'menu', text: v === '' ? '–' : v, lead: 'side' }); f.w = textWidth('side', 'field') + textWidth(f.text, 'field') + 20; break;
      case 'delay': Object.assign(f, { look: 'menu', text: '+' + (v || '0') }); box(14, 28); break;
      default: // menu, level, var, fn, prog
        f.look = 'menu';
        if (spec.k === 'level') f.shape = 'pill';
        f.text = spec.o ? optionText(spec, v, this.lang) : v || (this.lang === 'es' ? 'elegir' : 'choose');
        box(28, 40);
    }
    return f;
  }

  layout(b) {
    const kind = kindOf(b), specs = argsOf(b), value = kind === 'value' || kind === 'bool';
    const L = { b, kind, value, parts: [], subs: {}, bodies: {} };
    let line = [];
    const newLine = () => { if (line.length) L.parts.push({ items: line }); line = []; };
    for (const token of labelOf(b, this.lang, this.ctx)) {
      if (typeof token === 'string') line.push({ k: 'text', text: token, w: textWidth(token), h: 16 });
      else if (token.arg) {
        const sub = b.subs[token.arg];
        if (sub) {
          const c = this.layout(sub);
          line.push({ k: 'sub', name: token.arg, L: c, w: c.w, h: c.h });
        } else line.push(this.field(b, token.arg, specs[token.arg]));
      } else if (token.body) {
        newLine();
        const list = this.list(b.bodies[token.body]);
        L.parts.push({ body: token.body, list, h: Math.max(G.mouth, list.h) });
      } else {
        const [min, max] = LIMITS[b.type] ?? [];
        if (token.button === 'more' && count(b) >= max && b.type !== 'if') continue;
        if (token.button === 'less' && (b.type === 'if' ? !b.n && !b.other : count(b) <= min)) continue;
        line.push({ k: 'button', button: token.button, w: 18, h: 18 });
      }
    }
    newLine();
    if (L.parts.at(-1)?.body) L.parts.push({ items: [] });

    const v = value && b.type === 'var';
    for (const p of L.parts) {
      if (p.body) continue;
      const edge = it => !it || it.k === 'text' ? (kind === 'bool' ? 15 : G.pad) : kind === 'bool' ? 13 : value ? 5 : 8;
      let x = kind === 'hat' && p === L.parts[0] ? G.hole : edge(p.items[0]);
      let h = 0;
      for (const it of p.items) {
        it.x = x;
        x += it.w + G.gap;
        h = Math.max(h, it.h);
      }
      p.w = x - G.gap + edge(p.items.at(-1));
      const foot = p !== L.parts[0] && !p.items.some(i => i.k !== 'button');
      p.h = foot ? Math.max(G.foot, h ? h + 6 : 0) : value ? Math.max(G.value, h + 4) : Math.max(G.row, h + 10);
    }
    if (v) { // a variable is just its name / una variable es solo su nombre
      const it = L.parts[0].items[0];
      Object.assign(it, { look: 'bare', w: textWidth(it.text), x: 11 });
      Object.assign(L.parts[0], { w: it.w + 22, h: G.value });
    }
    L.w = Math.max(value ? 34 : kind === 'hat' ? 130 : 70, ...L.parts.map(p => p.w ?? 0));
    L.h = L.parts.reduce((h, p) => h + p.h, 0);
    // Width with what hangs inside, to arrange the stacks / ancho con lo de adentro
    L.full = Math.max(L.w, ...L.parts.filter(p => p.body).map(p => G.arm + p.list.w));
    return L;
  }

  list(blocks) {
    const items = blocks.map(b => this.layout(b));
    return { items, h: items.reduce((h, l) => h + l.h, 0), w: Math.max(0, ...items.map(l => l.full)) };
  }

  // ---- Drawing / dibujo ----
  // x, y: inside the parent. X, Y: in the workspace, which is what geo keeps

  drawList(list, parent, x, y, X, Y, geo, where) {
    list.items.forEach((L, i) => {
      this.draw(L, parent, x, y, X, Y, geo, { ...where, index: i });
      y += L.h;
      Y += L.h;
    });
  }

  draw(L, parent, x, y, X, Y, geo, where = {}) {
    const { b, kind } = L, def = DEFS.get(b.type), stack = where.stack;
    const g = svg('g', { class: `b c${def.cat} ${kind}`, transform: `translate(${x} ${y})`, 'data-b': b.id }, parent);
    const at = { b, L, el: g, x: X, y: Y, w: L.w, h: L.h, sockets: {}, bodies: {}, ...where };
    geo?.set(b.id, at);
    const d = kind === 'value' ? pillPath(L.w, L.h) : kind === 'bool' ? hexPath(L.w, L.h) : stackPath(L.w, L.parts, kind === 'hat');
    svg('path', { class: 'body', d }, g);
    let pins = '', top = 0;
    for (const p of L.parts) {
      if (p.body) pins += pinsPath(G.arm + G.pinX, top);
      top += p.h;
    }
    if (kind !== 'end' && !L.value) pins += pinsPath(G.pinX, L.h);
    if (pins) svg('path', { class: 'pins', d: pins }, g);
    if (kind === 'hat') this.mark(b, g, L.parts[0].h / 2);

    top = 0;
    for (const p of L.parts) {
      if (p.body) {
        at.bodies[p.body] = { x: X + G.arm, y: Y + top, h: p.h };
        this.drawList(p.list, g, G.arm, top, X + G.arm, Y + top, geo, { stack, parent: b, body: p.body, list: b.bodies[p.body] });
      } else {
        for (const it of p.items) this.item(it, g, top + p.h / 2, X, Y, at, geo);
      }
      top += p.h;
    }
    return g;
  }

  // The gold ring of a hat; in "start" it is a play button
  mark(b, g, y) {
    if (b.type !== 'start') {
      svg('circle', { class: 'ring', cx: 16, cy: y, r: 5 }, g);
      return;
    }
    const el = svg('g', { class: 'play', transform: `translate(16 ${y})`, 'data-btn': 'run' }, g);
    svg('circle', { r: 9 }, el);
    svg('path', { d: 'M-2.8 -4.5V4.5L4.8 0Z' }, el);
  }

  item(it, g, middle, X, Y, at, geo) {
    const top = middle - it.h / 2, x = it.x;
    if (it.k === 'text') {
      svg('text', { x, y: middle + 4.5 }, g).textContent = it.text;
    } else if (it.k === 'sub') {
      at.sockets[it.name] = { x: X + x, y: Y + top, w: it.w, h: it.h, sub: true };
      this.draw(it.L, g, x, top, X + x, Y + top, geo, { stack: at.stack, parent: at.b, slot: it.name });
    } else if (it.k === 'button') {
      const el = svg('g', { class: 'btn', transform: `translate(${x} ${top})`, 'data-btn': it.button }, g);
      svg('rect', { width: 18, height: 18, rx: 9 }, el);
      svg('path', { d: it.button === 'less' ? 'M5.5 9h7' : 'M9 5.5v7M5.5 9h7' }, el);
    } else {
      const el = svg('g', { class: `f ${it.look} ${it.spec.k}`, transform: `translate(${x} ${top})`, 'data-arg': it.name }, g);
      at.sockets[it.name] = { x: X + x, y: Y + top, w: it.w, h: it.h, el };
      if (it.look !== 'bare') {
        const shape = it.shape === 'hex' ? hexPath(it.w, it.h) : pillPath(it.w, it.h, it.shape === 'pill' ? it.h / 2 : 4);
        const path = svg('path', { class: 'box', d: shape }, el);
        if (it.look === 'color') path.style.fill = it.v;
      }
      let tx = it.w / 2;
      if (it.look === 'pin') {
        svg('path', { class: 'wire' + (it.wire === null ? '' : ' w' + it.wire), d: `M4 0H8V${it.h}H4A4 4 0 0 1 0 ${it.h - 4}V4A4 4 0 0 1 4 0Z` }, el);
        tx = (it.w + 8) / 2;
      }
      if (it.look === 'menu' && !['side', 'delay'].includes(it.spec.k)) {
        svg('path', { class: 'arrow', d: `M${it.w - 16} ${it.h / 2 - 2}l4 4l4 -4` }, el);
        tx = (it.w - 13) / 2;
      }
      if (it.lines) {
        it.lines.forEach((line, i) => {
          svg('text', { x: 8, y: 16 + i * 17, class: it.font }, el).textContent = line;
        });
      } else if (it.text) {
        svg('text', { x: tx, y: it.h / 2 + 4.5, 'text-anchor': 'middle' }, el).textContent = it.lead ? `${it.lead} ${it.text}` : it.text;
      }
    }
  }
}
