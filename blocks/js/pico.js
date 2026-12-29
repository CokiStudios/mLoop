// The Raspberry Pi Pico: where each pin is, and its drawing.
// La placa: dónde está cada pin y su dibujo.

import { svg } from './view.js';

const LEFT = [0, 1, 'GND', 2, 3, 4, 5, 'GND', 6, 7, 8, 9, 'GND', 10, 11, 12, 13, 'GND', 14, 15];
const RIGHT = ['VBUS', 'VSYS', 'GND', '3V3_EN', '3V3', 'VREF', 28, 'AGND', 27, 26, 'RUN', 22, 'GND', 21, 20, 19, 18, 'GND', 17, 16];
export const PITCH = 14;
export const BOARD = { w: 116, h: 20 * PITCH + 12 };

export const PADS = [...LEFT.map((pin, i) => ({ pin, left: true, i })), ...RIGHT.map((pin, i) => ({ pin, left: false, i }))]
  .map(p => ({ ...p, x: p.left ? 6 : BOARD.w - 6, y: 13 + p.i * PITCH }));
export const padOf = pin => PADS.find(p => p.pin === pin);

export function drawPico(parent) {
  const g = svg('g', { class: 'pico' }, parent), { w, h } = BOARD, m = w / 2;
  svg('rect', { class: 'pcb', width: w, height: h, rx: 5 }, g);
  svg('rect', { class: 'usb', x: m - 15, y: -7, width: 30, height: 22, rx: 2 }, g);
  svg('path', { class: 'silk', d: `M${m - 20} 26h40M22 ${h - 26}h${w - 44}` }, g);
  svg('rect', { class: 'boot', x: m + 14, y: 50, width: 13, height: 17, rx: 2 }, g);
  svg('circle', { class: 'bootsel', cx: m + 20.5, cy: 58.5, r: 4 }, g);
  svg('rect', { class: 'chip', x: m - 21, y: 118, width: 42, height: 42, rx: 2 }, g);
  svg('circle', { class: 'dot', cx: m - 15, cy: 124, r: 1.6 }, g);
  svg('text', { class: 'chipname', x: m, y: 143, 'text-anchor': 'middle' }, g).textContent = 'RP2040';
  svg('path', { class: 'chip', d: `M${m - 24} 84h18v14h-18zM${m + 6} 92h12v6h-12zM${m - 20} 184h11v7h-11zM${m + 8} 180h9v12h-9z` }, g);
  const led = svg('g', { class: 'onboard', 'data-pin': 'LED', transform: `translate(${m - 22} 40)` }, g);
  svg('circle', { class: 'glow', r: 11 }, led);
  svg('rect', { x: -3, y: -5, width: 6, height: 10, rx: 1 }, led);
  for (const p of PADS) {
    const pad = svg('g', { class: typeof p.pin === 'number' ? 'pad io' : p.pin.endsWith('GND') ? 'pad gnd' : 'pad', 'data-pad': p.pin, transform: `translate(${p.x} ${p.y})` }, g);
    svg(p.pin === 'GND' ? 'rect' : 'circle', p.pin === 'GND' ? { x: -4, y: -4, width: 8, height: 8, rx: 1 } : { r: 4 }, pad);
    svg('circle', { class: 'drill', r: 1.7 }, pad);
  }
  return g;
}
