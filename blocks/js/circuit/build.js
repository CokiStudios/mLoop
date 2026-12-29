// Builds a circuit on a breadboard for the pins the blocks use: the Pico over
// the middle gap, the parts to its right and every wire in a hole.
// Arma sobre protoboard el circuito de los pines que usa el programa.

import { PICO_PINS } from './sim.js';

const RED = '#d6332a', BLACK = '#181b20', SIGNAL = ['#1f63d6', '#1b7f45', '#f5c518', '#f08a24', '#7b3fc4'];
const LIGHTS = ['red', 'yellow', 'green', 'blue', 'white'];
const WIDTH = { led: 3, button: 4, switch: 4, knob: 6, speaker: 6, servo: 0, strip: 0 }; // board columns
const FIRST = 23; // the Pico takes columns 2 to 21

// The free hole next to a Pico pin: rows j below, a above
const hole = t => {
  const p = PICO_PINS.find(q => q.t === t);
  return (p.x === 0 ? 'j' : 'a') + (p.y + 2);
};
const column = t => PICO_PINS.find(q => q.t === t).y + 2;

// plan: what planOf() says. The Pico is always there: it has its own light.
export function circuitFor(plan) {
  const wanted = [...plan.pins.values()]
    .filter(p => p.kind in WIDTH && PICO_PINS.some(x => x.t === 'GP' + p.pin))
    .sort((a, b) => a.pin - b.pin);
  const needs = FIRST - 1 + wanted.reduce((s, p) => s + WIDTH[p.kind], 0) - 1;
  const size = needs > 30 ? 'long' : 'full', last = size === 'long' ? 50 : 30;

  const parts = [{ id: 'p1', type: 'board', x: 0, y: 0, rot: 0, props: { size } }, { id: 'p2', type: 'pico', x: 1, y: 12, rot: 3, props: {} }];
  const wires = [];
  let n = 2, lights = 0, signal = 0, col = FIRST, outside = 16;
  const part = (type, x, y, props = {}, rot = 0) => { const id = 'p' + ++n; parts.push({ id, type, x, y, rot, props }); return id; };
  const wire = (a, at, b, bt, color) => wires.push({ id: 'w' + ++n, a: { p: a, t: at }, b: { p: b, t: bt }, color });
  const jumper = (from, to, color) => wire('p1', from, 'p1', to, color);

  // The long lines: − is ground, the top + is 3V3 and the bottom + is 5 V
  const power = new Set();
  const feed = (name, from, to, color) => { if (!power.has(name)) { power.add(name); jumper(from, to, color); } };
  const ground = c => { feed('gnd', 'j4', 'bn5', BLACK); return 'bn' + c; };
  const v33 = c => { feed('3v3', 'a6', 'tp6', RED); return 'tp' + c; };
  const v5 = c => { feed('5v', 'a2', 'bp2', RED); return 'bp' + c; };

  for (const p of wanted) {
    const pin = 'GP' + p.pin, from = hole(pin), color = SIGNAL[signal++ % SIGNAL.length];
    const c = col;
    if (c + WIDTH[p.kind] - 2 > last) continue; // no room left
    // Signals end on different rows, so the jumpers don't hide each other
    const row = 'ghi'[signal % 3];
    if (p.kind === 'led') {
      part('resistor', c - 1, 7, { ohms: 330 }, 1);
      const led = part('led', c - 1, 6, { color: LIGHTS[lights++ % LIGHTS.length] });
      jumper(from, (row === 'g' ? 'j' : row) + c, color); // the resistor is in g
      jumper('e' + (c + 1), ground(c + 1), BLACK);
    } else if (p.kind === 'button') {
      part('button', c - 1, 7);
      jumper(from, row + c, color);
      jumper('j' + (c + 2), ground(c + 2), BLACK);
    } else if (p.kind === 'switch') {
      part('switch', c - 1, 11);
      jumper(from, 'j' + (c + 1), color);
      jumper('j' + c, ground(c), BLACK);
      jumper('j' + (c + 2), v33(c + 2), RED);
    } else if (p.kind === 'knob') {
      part('pot', c - 1, 11);
      jumper(from, 'j' + (c + 2), color);
      jumper('j' + c, v33(c), RED);
      jumper('j' + (c + 4), ground(c + 4), BLACK);
    } else if (p.kind === 'speaker') {
      // A resistor on the board, the buzzer outside: it would cover the holes
      part('resistor', c - 1, 12, { ohms: 1000 });
      const z = part('buzzer', outside, 24);
      outside += 6;
      jumper(from, 'j' + c, color);
      wire('p1', 'j' + (c + 4), z, '+', color);
      wire(z, '-', 'p1', ground(c + 5), BLACK);
    } else if (p.kind === 'servo') {
      const s = part('servo', outside, 27);
      wire('p1', from, s, 'sig', color);
      wire(s, 'vcc', 'p1', v5(outside + 2), RED);
      wire(s, 'gnd', 'p1', ground(outside + 1), BLACK);
      outside += 7;
    } else {
      const s = part('strip', outside, 23);
      wire('p1', from, s, 'din', color);
      wire(s, 'vcc', 'p1', v5(outside + 1), RED);
      wire(s, 'gnd', 'p1', ground(outside + 3), BLACK);
      outside += 15;
    }
    col += WIDTH[p.kind];
  }
  return { parts, wires };
}
