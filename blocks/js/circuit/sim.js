// The electrical side of the circuit canvas: parts, how they connect and what flows.
// No DOM, so it can be tested on its own. Positions are in breadboard pitches (0.1 in).
// La parte eléctrica del lienzo: piezas, conexiones y corrientes. Sin DOM.

export const LED_COLORS = { red: 1.9, yellow: 2.0, green: 2.2, blue: 3.0, white: 3.0 };
export const BULBS = { 3: 30, 6: 40, 12: 60 }; // rated volts -> filament ohms
export const RESISTORS = [100, 220, 330, 470, 1000, 2200, 4700, 10000, 47000, 100000];
export const CAPS = [1, 10, 100, 470, 1000, 4700]; // microfarads
export const PIN_OUT_OHMS = 50, PULL_OHMS = 50000;

const PICO_LEFT = ['GP0', 'GP1', 'GND', 'GP2', 'GP3', 'GP4', 'GP5', 'GND', 'GP6', 'GP7', 'GP8', 'GP9', 'GND', 'GP10', 'GP11', 'GP12', 'GP13', 'GND', 'GP14', 'GP15'];
const PICO_RIGHT = ['VBUS', 'VSYS', 'GND', '3V3_EN', '3V3', 'VREF', 'GP28', 'GND', 'GP27', 'GP26', 'RUN', 'GP22', 'GND', 'GP21', 'GP20', 'GP19', 'GP18', 'GND', 'GP17', 'GP16'];
let gnd = 0;
export const PICO_PINS = [...PICO_LEFT.map((name, i) => ({ name, x: 0, y: i })), ...PICO_RIGHT.map((name, i) => ({ name, x: 7, y: i }))]
  .map(p => ({ ...p, t: p.name === 'GND' ? 'GND' + ++gnd : p.name, label: p.name }));

export const BB_ROWS = { tp: 0, tn: 1, a: 3, b: 4, c: 5, d: 6, e: 7, f: 10, g: 11, h: 12, i: 13, j: 14, bn: 16, bp: 17 };
function breadboard(cols, rails) {
  const out = [];
  for (const [row, y] of Object.entries(BB_ROWS)) {
    if (!rails && row.length > 1) continue;
    for (let x = 0; x < cols; x++) {
      const strip = row.length > 1 ? row : (y < 8 ? 'u' : 'l') + x;
      out.push({ t: row + (x + 1), x, y, strip, row });
    }
  }
  return out;
}
const BB = { full: breadboard(30, true), mini: breadboard(17, false), long: breadboard(50, true) };

const two = (a, b, dx = 2, dy = 0) => [{ t: a, x: 0, y: 0 }, { t: b, x: dx, y: dy }];
const three = (a, b, c, step = 1) => [{ t: a, x: 0, y: 0 }, { t: b, x: step, y: 0 }, { t: c, x: step * 2, y: 0 }];

// Each part: its terminals (pitches from its origin), its box and its default settings
export const PARTS = {
  board: { pins: p => BB[p.props.size], box: p => p.props.size === 'mini' ? [-1.5, 1.5, 17.5, 15.5] : [-1.6, -1.2, p.props.size === 'long' ? 50.6 : 30.6, 18.2], props: { size: 'full' }, under: true },
  pico: { pins: () => PICO_PINS, box: () => [-0.8, -2.2, 7.8, 20], props: {} },
  bat9: { pins: () => two('+', '-', 2), box: () => [-1.5, 0, 3.5, 9], props: {} },
  aa: { pins: () => two('+', '-', 2), box: p => [-2, 0, 4, 3 + p.props.cells * 1.7], props: { cells: 2 } },
  coin: { pins: () => two('+', '-', 2), box: () => [-1.3, -0.2, 3.3, 4.8], props: {} },
  resistor: { pins: () => two('1', '2', 4), box: () => [0, -1, 4, 1], props: { ohms: 330 } },
  led: { pins: () => two('+', '-', 1), box: () => [-0.7, -3.6, 1.7, 0.3], props: { color: 'red' } },
  rgb: { pins: () => [{ t: 'r', x: 0, y: 0 }, { t: '-', x: 1, y: 0 }, { t: 'g', x: 2, y: 0 }, { t: 'b', x: 3, y: 0 }], box: () => [-0.3, -3.8, 3.3, 0.3], props: {} },
  bulb: { pins: () => two('1', '2', 2), box: () => [-0.6, -5.4, 2.6, 0.3], props: { volts: 6 } },
  diode: { pins: () => two('+', '-', 4), box: () => [0, -0.9, 4, 0.9], props: {} },
  capacitor: { pins: () => two('+', '-', 1), box: () => [-0.9, -3.6, 1.9, 0.3], props: { uf: 100 } },
  switch: { pins: () => three('a', 'c', 'b'), box: () => [-0.8, -2.2, 2.8, 0.4], props: { on: false } },
  // Four legs, joined in pairs inside (1 with 1b, 2 with 2b); it goes across the middle of a board
  // Cuatro patas unidas por pares; va atravesando el canal de la protoboard
  button: { pins: () => [{ t: '1', x: 0, y: 0, strip: 'one' }, { t: '2', x: 2, y: 0, strip: 'two' }, { t: '1b', x: 0, y: 3, strip: 'one' }, { t: '2b', x: 2, y: 3, strip: 'two' }], box: () => [-0.7, -0.4, 2.7, 3.4], props: {} },
  pot: { pins: () => three('a', 'w', 'b', 2), box: () => [-0.7, -4.8, 4.7, 0.4], props: { turn: 0.5 } },
  ldr: { pins: () => two('1', '2', 2), box: () => [-0.4, -3.2, 2.4, 0.3], props: { light: 0.5 } },
  // 16x2 screen with its I2C backpack, and a Bluetooth module
  lcd: { pins: () => ['gnd', 'vcc', 'sda', 'scl'].map((t, x) => ({ t, x, y: 0 })), box: () => [-4, -10, 15, 0.3], props: {} },
  hc06: { pins: () => ['vcc', 'gnd', 'txd', 'rxd'].map((t, x) => ({ t, x, y: 0 })), box: () => [-0.8, -8, 3.8, 0.3], props: {} },
  buzzer: { pins: () => two('+', '-', 2), box: () => [-1, -4.3, 3, 0.3], props: {} },
  abuzzer: { pins: () => two('+', '-', 2), box: () => [-1, -4.3, 3, 0.3], props: {} },
  motor: { pins: () => two('1', '2', 2), box: () => [-1.6, -6.6, 3.6, 0.3], props: {} },
  servo: { pins: () => three('gnd', 'vcc', 'sig'), box: () => [-1.7, -6.5, 4.2, 0.3], props: {} },
  strip: { pins: () => three('vcc', 'din', 'gnd'), box: () => [-0.6, -2.4, 12.6, 0.3], props: {} },
  seg7: { pins: () => 'abcdefg-'.split('').map((t, x) => ({ t, x, y: 0 })), box: () => [-0.6, -7.4, 7.6, 0.3], props: {} },
  ledbar: { pins: () => ['1', '2', '3', '4', '5', '6', '7', '8', '-'].map((t, x) => ({ t, x, y: 0 })), box: () => [-0.6, -5, 8.6, 0.3], props: {} },
  temp: { pins: () => three('vcc', 'out', 'gnd'), box: () => [-0.8, -3.6, 2.8, 0.3], props: { heat: 0.5 } },
  pir: { pins: () => three('vcc', 'out', 'gnd'), box: () => [-1.8, -5.4, 3.8, 0.3], props: {} },
  joystick: { pins: () => ['gnd', 'vcc', 'x', 'y', 'sw'].map((t, x) => ({ t, x, y: 0 })), box: () => [-1, -7, 5, 0.3], props: { jx: 0.5, jy: 0.5 } },
  relay: { pins: () => ['vcc', 'gnd', 'in', 'com', 'no', 'nc'].map((t, x) => ({ t, x, y: 0 })), box: () => [-0.8, -5.6, 5.8, 0.3], props: {} },
  npn: { pins: () => three('c', 'b', 'e'), box: () => [-0.6, -3.4, 2.6, 0.3], props: {} },
  meter: { pins: () => two('+', '-', 4), box: () => [-1.2, -6.8, 5.2, 0.3], props: { mode: 'V' } },
};

export function rotate(x, y, rot) {
  return [[x, y], [-y, x], [-x, -y], [y, -x]][rot & 3];
}
export function terminalAt(part, pin) {
  const [x, y] = rotate(pin.x, pin.y, part.rot);
  return [part.x + x, part.y + y];
}
export const terminalsOf = part => PARTS[part.type].pins(part).map(pin => {
  const [x, y] = terminalAt(part, pin);
  return { ...pin, part: part.id, x, y };
});
export const boxOf = part => {
  const [x0, y0, x1, y1] = PARTS[part.type].box(part);
  const a = rotate(x0, y0, part.rot), b = rotate(x1, y1, part.rot);
  return [part.x + Math.min(a[0], b[0]), part.y + Math.min(a[1], b[1]), part.x + Math.max(a[0], b[0]), part.y + Math.max(a[1], b[1])];
};
export const key = (part, t) => part + ':' + t;

// ---- Which terminals are the same wire / qué terminales son el mismo cable ----
export function netsOf({ parts, wires }) {
  const up = new Map();
  const find = k => {
    let p = up.get(k);
    if (p === undefined) { up.set(k, k); return k; }
    while (p !== up.get(p)) { up.set(p, up.get(up.get(p))); p = up.get(p); }
    return p;
  };
  const join = (a, b) => up.set(find(a), find(b));
  const spots = new Map();
  for (const part of parts) {
    const inside = new Map();
    for (const t of terminalsOf(part)) {
      const k = key(part.id, t.t);
      find(k);
      const at = t.x + ',' + t.y;
      if (spots.has(at)) join(k, spots.get(at));
      else spots.set(at, k);
      const same = t.strip ?? (part.type === 'pico' && t.t.startsWith('GND') ? 'GND' : null);
      if (same === null) continue;
      if (inside.has(same)) join(k, inside.get(same));
      else inside.set(same, k);
    }
  }
  for (const w of wires) if (up.has(key(w.a.p, w.a.t)) && up.has(key(w.b.p, w.b.t))) join(key(w.a.p, w.a.t), key(w.b.p, w.b.t));
  const net = new Map();
  for (const k of up.keys()) net.set(k, find(k));
  return net;
}

// ---- What each part is, electrically ----
// R: resistor, V: source with its own resistance (a is +), D: diode, C: capacitor
function elementsOf(part, pico, seg, active) {
  const p = part.props, R = (a, b, r, x) => ({ kind: 'R', a, b, r, ...x }), V = (a, b, v, r, x) => ({ kind: 'V', a, b, v, r, ...x });
  const D = (a, b, vf, rs, x) => ({ kind: 'D', a, b, vf, rs, ...x });
  switch (part.type) {
    case 'bat9': return [V('+', '-', 9, 1.5, { battery: true })];
    case 'aa': return [V('+', '-', 1.5 * p.cells, 0.25 * p.cells, { battery: true })];
    case 'coin': return [V('+', '-', 3, 20, { battery: true })];
    case 'resistor': return [R('1', '2', p.ohms)];
    case 'led': return [D('+', '-', LED_COLORS[p.color], 25)];
    case 'rgb': return [D('r', '-', 1.9, 25), D('g', '-', 3, 25), D('b', '-', 3, 25)];
    case 'bulb': return [R('1', '2', BULBS[p.volts])];
    case 'diode': return [D('+', '-', 0.7, 1)];
    case 'capacitor': return [{ kind: 'C', a: '+', b: '-', c: p.uf * 1e-6 }];
    case 'switch': return [R('c', p.on ? 'b' : 'a', 0.05)];
    case 'button': return p.down ? [R('1', '2', 0.05)] : [];
    case 'pot': {
      const t = Math.max(0, Math.min(1, p.turn));
      return [R('a', 'w', Math.max(1, 10000 * t)), R('w', 'b', Math.max(1, 10000 * (1 - t)))];
    }
    case 'ldr': return [R('1', '2', 200000 * Math.pow(0.001, Math.max(0, Math.min(1, p.light))))];
    case 'lcd': return [R('vcc', 'gnd', 200)];
    case 'hc06': return [R('vcc', 'gnd', 400)];
    case 'buzzer': return [R('+', '-', 470)];
    case 'abuzzer': return [R('+', '-', 170)]; // about 30 mA at 5 V: a pin needs a transistor
    case 'motor': return [R('1', '2', 30)];
    case 'servo': return [R('vcc', 'gnd', 250), R('sig', 'gnd', 100000)];
    case 'strip': return [R('vcc', 'gnd', 500), R('din', 'gnd', 1000000)];
    case 'seg7': return 'abcdefg'.split('').map(t => D(t, '-', 2, 120));
    case 'ledbar': return ['1', '2', '3', '4', '5', '6', '7', '8'].map(t => D(t, '-', 2, 120));
    case 'temp': return [R('vcc', 'gnd', 100000), V('out', 'gnd', 0.5 + tempOf(part) / 100, 100)];
    case 'pir': return [R('vcc', 'gnd', 50000), V('out', 'gnd', p.down ? 3.3 : 0, 1000)];
    case 'joystick': {
      const axis = (t, v) => [R('vcc', t, Math.max(1, 10000 * (1 - v))), R(t, 'gnd', Math.max(1, 10000 * v))];
      return [...axis('x', p.jx), ...axis('y', p.jy), ...p.down ? [R('sw', 'gnd', 0.05)] : []];
    }
    case 'relay': return [R('vcc', 'gnd', 1000), R('in', 'gnd', 2000), R('com', active ? 'no' : 'nc', 0.05)];
    case 'npn': return [D('b', 'e', 0.7, 50), ...active ? [R('c', 'e', 2)] : []];
    case 'meter': return p.mode === 'mA' ? [R('+', '-', 0.5)] : p.mode === 'V' ? [R('+', '-', 1e7)] : [];
    case 'pico': {
      const out = [V('3V3', 'GND1', 3.3, 0.5, { rail: true }), V('VBUS', 'GND1', 5, 0.5, { rail: true }), D('VBUS', 'VSYS', 0.3, 1)];
      for (const [n, pin] of Object.entries(pico?.pins ?? {})) {
        if (pin.mode === 'out') out.push(V('GP' + n, 'GND1', seg(pin) ? 3.3 : 0, PIN_OUT_OHMS, { gpio: Number(n) }));
        else if (pin.mode === 'up') out.push(V('GP' + n, 'GND1', 3.3, PULL_OHMS, { pull: Number(n) }));
        else if (pin.mode === 'down') out.push(R('GP' + n, 'GND1', PULL_OHMS, { pull: Number(n) }));
      }
      return out;
    }
    default: return [];
  }
}

// ---- Solving one instant / resolver un instante ----
const GMIN = 1e-9;
function solveLinear(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[best][c])) best = r;
    [A[c], A[best]] = [A[best], A[c]];
    [b[c], b[best]] = [b[best], b[c]];
    const pivot = A[c][c] || GMIN;
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / pivot;
      if (!f) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
    x[r] = s / (A[r][r] || GMIN);
  }
  return x;
}

// Diodes are either conducting or not: try, look, correct, until nothing changes
function solve(list, count, capV, dt, extra) {
  const on = list.map(() => false);
  let V;
  for (let round = 0; round <= list.length + 20; round++) {
    const A = Array.from({ length: count }, (_, i) => { const row = new Float64Array(count); row[i] = GMIN; return row; });
    const b = new Float64Array(count);
    const stamp = (i, j, g, current) => { // current is pushed into i and taken from j
      A[i][i] += g; A[j][j] += g; A[i][j] -= g; A[j][i] -= g;
      b[i] += current; b[j] -= current;
    };
    list.forEach((e, k) => {
      if (e.kind === 'R') stamp(e.i, e.j, 1 / e.r, 0);
      else if (e.kind === 'V') stamp(e.i, e.j, 1 / e.r, e.v / e.r);
      else if (e.kind === 'C') stamp(e.i, e.j, e.c / dt, e.c / dt * (capV.get(e.id) ?? 0));
      else if (on[k]) stamp(e.i, e.j, 1 / e.rs, e.vf / e.rs);
    });
    if (extra) stamp(extra.i, extra.j, 0, extra.amps);
    V = solveLinear(A, b);
    let worst = -1, by = 1e-7;
    list.forEach((e, k) => {
      if (e.kind !== 'D') return;
      const v = V[e.i] - V[e.j], off = on[k] ? e.vf - v : v - e.vf; // how wrong the guess is
      if (off > by) { by = off; worst = k; }
    });
    if (worst < 0) break;
    on[worst] = !on[worst];
  }
  return { V, on };
}

function current(e, V, on, capV, dt) {
  const v = V[e.i] - V[e.j];
  if (e.kind === 'R') return v / e.r;
  if (e.kind === 'V') return (v - e.v) / e.r; // negative while it delivers
  if (e.kind === 'C') return e.c / dt * (v - (capV.get(e.id) ?? 0));
  return on ? (v - e.vf) / e.rs : 0;
}

export const newMemory = () => ({ capV: new Map(), burned: new Set(), active: new Set() });
export const tempOf = part => Math.round(-10 + 70 * part.props.heat); // °C

// circuit: { parts, wires }; pico: { pins: { n: { mode, duty, hz } } }; dt in seconds
export function simulate(circuit, pico, dt, memory = newMemory()) {
  const nets = netsOf(circuit), index = new Map();
  const at = (part, t) => {
    const net = nets.get(key(part, t));
    if (net === undefined) return undefined;
    if (!index.has(net)) index.set(net, index.size);
    return index.get(net);
  };
  // PWM pins: all start high together, so cut the period where one of them drops
  const cuts = new Set([0, 1]);
  for (const pin of Object.values(pico?.pins ?? {})) if (pin.mode === 'out' && pin.duty > 0 && pin.duty < 1) cuts.add(pin.duty);
  const edges = [...cuts].sort((a, b) => a - b), slices = [];
  for (let i = 1; i < edges.length; i++) slices.push({ from: edges[i - 1], weight: edges[i] - edges[i - 1] });

  const results = [], capNext = new Map();
  for (const slice of slices) {
    const list = [];
    for (const part of circuit.parts) {
      if (memory.burned.has(part.id)) continue;
      elementsOf(part, pico, pin => pin.duty > slice.from, memory.active.has(part.id)).forEach((e, n) => {
        const i = at(part.id, e.a), j = at(part.id, e.b);
        if (i !== undefined && j !== undefined) list.push({ ...e, i, j, part: part.id, n, id: part.id + '/' + n });
      });
    }
    const { V, on } = solve(list, index.size, memory.capV, dt);
    const flow = list.map((e, k) => ({ e, v: V[e.i] - V[e.j], i: current(e, V, on[k], memory.capV, dt), on: on[k] }));
    for (const f of flow) if (f.e.kind === 'C') capNext.set(f.e.id, (capNext.get(f.e.id) ?? 0) + f.v * slice.weight);
    results.push({ slice, V, flow, list });
  }
  for (const [id, v] of capNext) memory.capV.set(id, v);

  // Average of the slices, per element and per terminal
  const elements = new Map(), volts = new Map();
  for (const { slice, V, flow } of results) {
    for (const f of flow) {
      let s = elements.get(f.e.id);
      if (!s) elements.set(f.e.id, s = { e: f.e, v: 0, i: 0, abs: 0, power: 0, lo: Infinity, hi: -Infinity });
      s.v += f.v * slice.weight;
      s.i += f.i * slice.weight;
      s.abs += Math.abs(f.i) * slice.weight;
      s.power += Math.abs(f.v * f.i) * slice.weight;
      s.lo = Math.min(s.lo, f.v);
      s.hi = Math.max(s.hi, f.v);
    }
    for (const [k, net] of nets) if (index.has(net)) volts.set(k, (volts.get(k) ?? 0) + V[index.get(net)] * slice.weight);
  }
  const voltAt = (part, t) => volts.get(key(part, t)) ?? 0;

  // Nets that something actually holds at a voltage (not left in the air)
  const reach = (skip) => {
    const list = results.at(-1)?.list ?? [], seen = new Set(), queue = [];
    const seed = n => { if (!seen.has(n)) { seen.add(n); queue.push(n); } };
    for (const e of list) if (e.kind === 'V' && e.gpio !== skip && e.pull !== skip) { seed(e.i); seed(e.j); }
    while (queue.length) {
      const n = queue.pop();
      for (const e of list) {
        if (e.gpio === skip && skip !== undefined || e.pull === skip && skip !== undefined) continue;
        if (e.i === n) seed(e.j); else if (e.j === n) seed(e.i);
      }
    }
    return seen;
  };

  const parts = new Map(), warnings = [], pinIn = {}, adc = {};
  const warn = (part, id) => warnings.push({ part, id });
  const get = (part, n = 0) => elements.get(part + '/' + n) ?? { v: 0, i: 0, abs: 0, power: 0, lo: 0, hi: 0 };
  const picoPart = circuit.parts.find(p => p.type === 'pico');
  const netOf = (part, t) => nets.get(key(part, t));
  const gpioOn = (part, t) => { // which Pico pins are on the same wire
    if (!picoPart) return [];
    const net = netOf(part, t);
    return PICO_PINS.filter(p => p.t.startsWith('GP') && netOf(picoPart.id, p.t) === net).map(p => Number(p.t.slice(2)));
  };
  const commonGround = (part, t) => picoPart && netOf(part, t) === netOf(picoPart.id, 'GND1');

  for (const part of circuit.parts) {
    const e = get(part.id), r = { v: e.v, i: e.abs, burned: memory.burned.has(part.id) };
    parts.set(part.id, r);
    if (r.burned) continue;
    switch (part.type) {
      case 'led': case 'rgb': {
        const all = part.type === 'rgb' ? [0, 1, 2].map(n => get(part.id, n)) : [e];
        r.glow = all.map(x => x.i > 0.0002 ? Math.min(1, Math.sqrt(x.i / 0.012)) : 0);
        r.i = all.reduce((s, x) => s + Math.max(0, x.i), 0);
        const top = Math.max(...all.map(x => x.i));
        if (top > 0.06) { memory.burned.add(part.id); r.burned = true; r.glow = r.glow.map(() => 0); warn(part.id, 'burned'); }
        else if (top > 0.025) warn(part.id, 'hot');
        else if (part.type === 'led' && e.lo < -5) warn(part.id, 'reverse');
        break;
      }
      case 'bulb': {
        const rated = part.props.volts, watts = rated * rated / BULBS[rated];
        r.glow = [Math.min(1, Math.pow(e.power / watts, 0.6))];
        if (e.power > watts * 2.6) { memory.burned.add(part.id); r.burned = true; r.glow = [0]; warn(part.id, 'burned'); }
        else if (e.power > watts * 1.3) warn(part.id, 'hot');
        break;
      }
      case 'resistor': if (e.power > 0.5) warn(part.id, 'hot'); break;
      case 'motor': {
        const v = Math.abs(e.v);
        r.speed = v < 0.6 ? 0 : Math.sign(e.v) * Math.min(1.4, (v - 0.6) / 5.4);
        break;
      }
      case 'buzzer': {
        const ac = e.hi - e.lo;
        r.hz = 0;
        if (ac > 1) { // a tone: who is switching it?
          const pins = Object.values(pico?.pins ?? {}).filter(p => p.mode === 'out' && p.duty > 0 && p.duty < 1);
          const hz = Math.max(0, ...pins.map(p => p.hz ?? 0));
          if (hz >= 20 && hz < 20000) r.hz = hz;
        }
        if (!r.hz && Math.abs(e.v) > 1.5) r.hz = 2400;
        break;
      }
      // It has its own oscillator: power is enough, always the same note
      case 'abuzzer': r.hz = e.v > 2.5 ? 2300 : 0; break;
      case 'lcd': case 'hc06': {
        const supply = voltAt(part.id, 'vcc') - voltAt(part.id, 'gnd');
        r.powered = supply >= 3 && supply <= 5.5 && commonGround(part.id, 'gnd');
        const [a, b] = part.type === 'lcd' ? ['sda', 'scl'] : ['rxd', 'txd'];
        r.wires = [gpioOn(part.id, a), gpioOn(part.id, b)];
        break;
      }
      case 'servo': {
        const supply = voltAt(part.id, 'vcc') - voltAt(part.id, 'gnd');
        r.powered = supply >= 3 && supply <= 8;
        const pin = gpioOn(part.id, 'sig').find(n => pico?.pins[n]?.mode === 'out' && pico.pins[n].hz);
        if (pin === undefined || !r.powered) break;
        if (!commonGround(part.id, 'gnd')) { warn(part.id, 'ground'); break; }
        const p = pico.pins[pin], us = p.duty * 1e6 / p.hz;
        if (us > 200 && us < 3000) r.angle = Math.max(0, Math.min(180, (us - 500) / 2000 * 180));
        break;
      }
      case 'strip': {
        const supply = voltAt(part.id, 'vcc') - voltAt(part.id, 'gnd');
        r.powered = supply >= 3 && supply <= 5.5;
        r.pin = r.powered && commonGround(part.id, 'gnd') ? gpioOn(part.id, 'din')[0] : undefined;
        break;
      }
      case 'seg7': case 'ledbar': {
        const all = Array.from({ length: part.type === 'seg7' ? 7 : 8 }, (_, n) => get(part.id, n));
        r.glow = all.map(x => x.i > 0.0002 ? Math.min(1, Math.sqrt(x.i / 0.008)) : 0);
        r.i = all.reduce((s, x) => s + Math.max(0, x.i), 0);
        const top = Math.max(...all.map(x => x.i));
        if (top > 0.04) { memory.burned.add(part.id); r.burned = true; r.glow = r.glow.map(() => 0); warn(part.id, 'burned'); }
        else if (top > 0.025) warn(part.id, 'hot');
        break;
      }
      // Switches that follow their control pin: applied on the next step
      case 'relay': {
        r.on = voltAt(part.id, 'vcc') - voltAt(part.id, 'gnd') > 3 && voltAt(part.id, 'in') - voltAt(part.id, 'gnd') > 2;
        memory.active[r.on ? 'add' : 'delete'](part.id);
        break;
      }
      case 'npn': {
        r.on = get(part.id, 0).i > 0.00003;
        memory.active[r.on ? 'add' : 'delete'](part.id);
        break;
      }
      case 'capacitor': if (e.v < -1) warn(part.id, 'reverse'); r.i = e.abs; break;
      case 'meter': {
        r.reading = part.props.mode === 'V' ? e.v : part.props.mode === 'mA' ? e.i * 1000 : null;
        if (part.props.mode === 'ohm') r.reading = ohms(circuit, part, nets, pico);
        break;
      }
      case 'pico': {
        for (const [n, x] of elements) if (x.e.part === part.id && x.e.gpio !== undefined && x.abs > 0.02) warn(part.id, 'pin');
        break;
      }
    }
    for (const [, x] of elements) if (x.e.part === part.id && x.e.kind === 'V' && (x.e.battery || x.e.rail) && x.abs > (part.type === 'coin' ? 0.1 : 0.9)) { warn(part.id, 'short'); break; }
  }

  if (picoPart) {
    const ground = voltAt(picoPart.id, 'GND1');
    for (let n = 0; n <= 28; n++) {
      const t = 'GP' + n, net = netOf(picoPart.id, t);
      if (net === undefined) continue;
      // Is anything else plugged into this pin?
      const others = [...nets].some(([k, v]) => v === net && !k.startsWith(picoPart.id + ':') && !k.startsWith('wire'));
      if (!others) { pinIn[n] = null; if (n >= 26) adc[n - 26] = null; continue; }
      const i = index.get(net);
      const held = i !== undefined && reach(n).has(i);
      const pulled = pico?.pins[n]?.mode === 'up' || pico?.pins[n]?.mode === 'down';
      const v = voltAt(picoPart.id, t) - ground;
      pinIn[n] = held || pulled ? (v >= 1.65 ? 1 : 0) : null;
      if (n >= 26) adc[n - 26] = Math.max(0, Math.min(4095, Math.round(v / 3.3 * 4095)));
    }
  }
  return { nets, parts, warnings, pinIn, adc, volts };
}

// Resistance seen by the meter, with every source switched off
function ohms(circuit, meter, nets, pico) {
  const index = new Map(), list = [];
  const at = (part, t) => {
    const net = nets.get(key(part, t));
    if (net === undefined) return undefined;
    if (!index.has(net)) index.set(net, index.size);
    return index.get(net);
  };
  for (const part of circuit.parts) {
    if (part.id === meter.id || part.type === 'pico') continue;
    elementsOf(part, pico, () => false).forEach((e, n) => {
      const i = at(part.id, e.a), j = at(part.id, e.b);
      if (i === undefined || j === undefined || e.kind === 'D' || e.kind === 'C') return;
      list.push(e.kind === 'V' ? { kind: 'R', r: e.r, i, j, id: part.id + n } : { ...e, i, j });
    });
  }
  const i = at(meter.id, '+'), j = at(meter.id, '-');
  const { V } = solve(list, index.size, new Map(), 1, { i, j, amps: 0.001 });
  const r = (V[i] - V[j]) / 0.001;
  return r > 9e6 ? Infinity : r;
}
