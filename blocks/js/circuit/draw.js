// How each part looks. Drawn unrotated in units of U per breadboard pitch,
// with terminals at their pin positions. A drawing may return a function that
// shows what the simulation says.
// Cómo se ve cada pieza. Si hay simulación, la función devuelta la refleja.

import { svg } from '../view.js';
import { PARTS, PICO_PINS, LED_COLORS, BB_ROWS, tempOf } from './sim.js';

export const U = 10;
export const HEX = { red: '#ff453a', yellow: '#ffd60a', green: '#32d74b', blue: '#2f8cff', white: '#f4f7ff' };
const BAND = ['#141414', '#7a4a2b', '#c8322b', '#f08a24', '#f5c518', '#1b7f45', '#1f63d6', '#7b3fc4', '#626b77', '#f4f5f7'];

export function ohmText(r) {
  if (r >= 1000000) return r / 1000000 + ' MΩ';
  if (r >= 1000) return r / 1000 + ' kΩ';
  return r + ' Ω';
}
export function bands(ohms) {
  let exp = 0, v = ohms;
  while (v >= 100) { v /= 10; exp++; }
  v = Math.round(v);
  return [BAND[v / 10 | 0], BAND[v % 10], BAND[exp]];
}

const line = (g, d, cls = 'leg') => svg('path', { d, class: cls }, g);
const rect = (g, x, y, w, h, fill, rx = 2, cls) => svg('rect', { x, y, width: w, height: h, rx, fill, class: cls }, g);
const circle = (g, cx, cy, r, fill, cls) => svg('circle', { cx, cy, r, fill, class: cls }, g);
const text = (g, x, y, t, size = 6, fill = '#fff', anchor = 'middle') => {
  const el = svg('text', { x, y, 'font-size': size, fill, 'text-anchor': anchor, class: 'ptext' }, g);
  el.textContent = t;
  return el;
};
const glow = (g, cx, cy, r, color) => {
  const el = circle(g, cx, cy, r, color, 'aura');
  el.style.opacity = 0;
  return el;
};

export const DRAW = {
  board(g, part) {
    const cols = { mini: 17, long: 50 }[part.props.size] ?? 30, mini = part.props.size === 'mini';
    const [x0, y0, x1, y1] = PARTS.board.box(part);
    rect(g, x0 * U, y0 * U, (x1 - x0) * U, (y1 - y0) * U, '#e9e5da', 6, 'bb');
    rect(g, -0.9 * U, 8.1 * U, (cols + 0.8) * U, 0.8 * U, '#cfc9ba', 2);
    if (!mini) for (const [row, color] of [['tp', '#d6332a'], ['tn', '#2660c9'], ['bn', '#2660c9'], ['bp', '#d6332a']]) {
      const y = BB_ROWS[row] + (row === 'tp' || row === 'bn' ? -0.62 : 0.62);
      rect(g, -0.5 * U, y * U - 0.6, cols * U, 1.2, color, 0);
      text(g, -1.05 * U, BB_ROWS[row] * U + 3, row.endsWith('p') ? '+' : '−', 10, color);
    }
    for (const [row, y] of Object.entries(BB_ROWS)) {
      if (row.length > 1) { if (mini) continue; } else {
        text(g, -1.05 * U, y * U + 2.5, row, 7, '#6d675b');
        text(g, (cols + 0.05) * U, y * U + 2.5, row, 7, '#6d675b');
      }
      for (let x = 0; x < cols; x++) rect(g, x * U - 2, y * U - 2, 4, 4, '#54504a', 1);
    }
    for (let x = 0; x < cols; x++) if (x === 0 || (x + 1) % 5 === 0) {
      text(g, x * U, 2.1 * U + 2, x + 1, 5.5, '#6d675b');
      text(g, x * U, 15 * U + 2, x + 1, 5.5, '#6d675b');
    }
  },

  pico(g) {
    rect(g, -0.8 * U, -1.6 * U, 8.6 * U, 21.4 * U, '#1b7f45', 4);
    rect(g, 2 * U, -2.2 * U, 3 * U, 2.2 * U, '#c9d1da', 1.5);
    rect(g, 1.7 * U, 8 * U, 3.6 * U, 3.6 * U, '#15181d', 1.5);
    text(g, 3.5 * U, 10.1 * U, 'RP2040', 6, '#a9b3bf');
    const led = circle(g, 1.5 * U, 2.2 * U, 2.4, '#2c5f3e', 'onboard');
    const halo = glow(g, 1.5 * U, 2.2 * U, 9, '#32d74b');
    for (const p of PICO_PINS) {
      const x = p.x * U, y = p.y * U, left = p.x === 0;
      circle(g, x, y, 3.4, p.label === 'GND' ? '#1d1f23' : '#dba53a');
      circle(g, x, y, 1.3, '#0e3f23');
      text(g, x + (left ? 4.8 : -4.8), y + 1.9, p.label, p.label.length > 4 ? 3.9 : 4.7, '#fff', left ? 'start' : 'end');
    }
    return r => { halo.style.opacity = r?.board ?? 0; led.setAttribute('fill', r?.board > 0.02 ? '#7dff9a' : '#2c5f3e'); };
  },

  bat9(g) {
    line(g, 'M0 0V10M20 0V10');
    rect(g, -12, 8, 44, 80, '#20242b', 5);
    rect(g, -12, 8, 44, 30, '#c9842c', 5);
    rect(g, -5, 2, 10, 8, '#c8ced6', 2); rect(g, 14.5, 3, 11, 7, '#9aa3ad', 1);
    text(g, 0, 22, '+', 11); text(g, 20, 22, '−', 11);
    text(g, 10, 62, '9 V', 13);
  },
  aa(g, part) {
    const n = part.props.cells, h = n * 17 + 8;
    line(g, 'M0 0V12M20 0V12');
    rect(g, -18, 10, 56, h, '#2b3038', 4);
    for (let i = 0; i < n; i++) {
      const y = 15 + i * 17;
      rect(g, -13, y, 46, 13, '#d99a2b', 3);
      rect(g, i % 2 ? -16 : 33, y + 4, 3, 5, '#c8ced6', 1);
      text(g, 10, y + 9.5, 'AA 1,5 V', 6.5, '#20160a');
    }
    text(g, 0, 8.5, '+', 9, '#ff6b61'); text(g, 20, 8.5, '−', 9, '#c8ced6');
  },
  coin(g) {
    line(g, 'M0 0V14M20 0V14');
    circle(g, 10, 27, 20, '#c8ced6', 'metal');
    circle(g, 10, 27, 15.5, '#dfe3e9');
    text(g, 10, 26, 'CR2032', 6.5, '#2b3038'); text(g, 10, 35, '3 V', 7.5, '#2b3038');
    text(g, -2, 13, '+', 9, '#d6332a'); text(g, 22, 13, '−', 9, '#2b3038');
  },

  resistor(g, part) {
    line(g, 'M0 0H40');
    rect(g, 8, -7, 24, 14, '#d9bd8b', 6, 'res-body');
    const b = bands(part.props.ohms);
    for (const [i, c] of [[0, b[0]], [1, b[1]], [2, b[2]], [3, '#c9a227']]) rect(g, 12 + i * 4.4 + (i === 3 ? 2 : 0), -7, 2.6, 14, c, 0);
  },

  led(g, part) {
    const color = HEX[part.props.color];
    line(g, 'M0 0V-6L-3 -9L1 -13V-16M10 0V-16'); // the long, bent one is positive
    const halo = glow(g, 5, -26, 24, color);
    const dome = svg('path', { d: 'M-5 -16V-27a10 10 0 0 1 20 0V-16Z', fill: color, 'fill-opacity': 0.45, stroke: color, 'stroke-width': 1.2 }, g);
    rect(g, -6, -18, 21, 4, color, 1); // flat on the negative side
    line(g, 'M-1 -26a7 7 0 0 1 6 -7', 'shine');
    const burnt = line(g, 'M0 -30L10 -20M10 -30L0 -20', 'cross');
    text(g, -6.5, -2, '+', 6.5, 'currentColor'); text(g, 15, -2, '−', 7, 'currentColor');
    return r => {
      const b = r?.glow?.[0] ?? 0;
      halo.style.opacity = b * 0.7;
      dome.setAttribute('fill-opacity', 0.45 + b * 0.55);
      burnt.style.display = r?.burned ? '' : 'none';
      if (r?.burned) dome.setAttribute('fill-opacity', 0.15);
    };
  },
  rgb(g) {
    line(g, 'M0 0V-12M10 0V-16M20 0V-12M30 0V-12');
    const halo = glow(g, 15, -26, 28, '#fff');
    const dome = svg('path', { d: 'M1 -15V-24a14 14 0 0 1 28 0V-15Z', fill: '#e8edf5', 'fill-opacity': 0.5, stroke: '#aab4c3' }, g);
    rect(g, -1, -17, 32, 4, '#aab4c3', 1);
    for (const [x, c] of [[0, 'R'], [10, '−'], [20, 'G'], [30, 'B']]) text(g, x + 3, -5, c, 5.5, 'currentColor');
    const burnt = line(g, 'M8 -30L22 -18M22 -30L8 -18', 'cross');
    return r => {
      const [a = 0, b = 0, c = 0] = r?.glow ?? [];
      const top = Math.max(a, b, c);
      const color = `rgb(${[a, b, c].map(v => Math.round(v / (top || 1) * 255)).join(' ')})`;
      halo.style.opacity = top * 0.8;
      halo.setAttribute('fill', top ? color : '#fff');
      dome.setAttribute('fill', top ? color : '#e8edf5');
      dome.setAttribute('fill-opacity', 0.5 + top * 0.5);
      burnt.style.display = r?.burned ? '' : 'none';
    };
  },
  bulb(g, part) {
    line(g, 'M0 0V-8L5 -11M20 0V-8L15 -11');
    const halo = glow(g, 10, -36, 36, '#ffd86b');
    rect(g, 3, -22, 14, 12, '#aab2bd', 2);
    for (const y of [-19, -15]) rect(g, 3, y, 14, 1.4, '#6d7681', 0);
    const glass = circle(g, 10, -36, 17, '#dfe9f5', 'glass');
    const filament = line(g, 'M5 -22V-34l3 -5 2 5 2 -5 3 5V-22', 'filament');
    text(g, 10, -1.5, part.props.volts + ' V', 6, 'currentColor');
    const burnt = line(g, 'M4 -42L16 -30M16 -42L4 -30', 'cross');
    return r => {
      const b = r?.glow?.[0] ?? 0;
      halo.style.opacity = b * 0.8;
      glass.style.fill = b > 0.01 ? `rgb(255 ${Math.round(233 - 20 * (1 - b))} ${Math.round(150 - 90 * (1 - b))} / ${0.35 + b * 0.6})` : '';
      filament.style.stroke = b > 0.01 ? '#fff3c4' : '';
      burnt.style.display = r?.burned ? '' : 'none';
    };
  },
  diode(g) {
    line(g, 'M0 0H40');
    rect(g, 10, -6, 20, 12, '#1c1f25', 2);
    rect(g, 24, -6, 3, 12, '#cfd5de', 0);
    text(g, 4, -4, '+', 7, 'currentColor');
  },
  capacitor(g, part) {
    line(g, 'M0 0V-10M10 0V-10');
    rect(g, -7, -36, 24, 28, '#22406e', 4);
    rect(g, 10, -36, 5, 28, '#9fb0c9', 0);
    text(g, 2, -18, part.props.uf, 6.5); text(g, 2, -11.5, 'µF', 6);
    text(g, 12.5, -20, '−', 9, '#22406e'); text(g, -3, -2, '+', 6.5, 'currentColor');
  },

  switch(g, part) {
    line(g, 'M0 0V-7M10 0V-7M20 0V-7');
    rect(g, -7, -19, 34, 13, '#c8ced6', 2);
    const knob = rect(g, part.props.on ? 11 : -1, -23, 10, 12, '#2b3038', 2);
    return () => knob.setAttribute('x', part.props.on ? 11 : -1);
  },
  button(g, part) {
    line(g, 'M0 0L2 7M20 0L18 7M0 30L2 23M20 30L18 23');
    rect(g, -3, 4, 26, 22, '#3a4049', 3);
    line(g, 'M2 7V23M18 7V23', 'inside'); // which legs are joined / qué patas van unidas
    for (const [x, y] of [[1, 8], [19, 8], [1, 22], [19, 22]]) circle(g, x, y, 1.3, '#a7b0bc');
    const cap = circle(g, 10, 15, 6.5, '#e0483d', 'btncap');
    return () => cap.setAttribute('r', part.props.down ? 5 : 6.5);
  },
  pot(g, part) {
    line(g, 'M0 0L7 -14M20 0V-10M40 0L33 -14');
    circle(g, 20, -27, 19, '#2f6fbf');
    circle(g, 20, -27, 13, '#dfe3e9', 'knobface');
    const hand = line(g, 'M20 -27V-39', 'hand');
    text(g, 2, -8, '1', 5, 'currentColor'); text(g, 38, -8, '3', 5, 'currentColor');
    const turn = () => hand.setAttribute('transform', `rotate(${part.props.turn * 270 - 135} 20 -27)`);
    turn();
    return turn;
  },
  ldr(g, part) {
    line(g, 'M0 0L5 -13M20 0L15 -13');
    circle(g, 10, -21, 11, '#e7d9c2');
    line(g, 'M4 -26h12M4 -22h12M4 -18h12M16 -26v4M4 -22v4', 'track');
    const sun = circle(g, 10, -21, 11, '#fff2b3', 'aura');
    const show = () => { sun.style.opacity = part.props.light * 0.5; };
    show();
    return show;
  },

  lcd(g) {
    line(g, 'M0 0V-12M10 0V-12M20 0V-12M30 0V-12');
    ['GND', 'VCC', 'SDA', 'SCL'].forEach((n, i) => text(g, i * 10, -13, n, 3.6, '#97a3b1'));
    rect(g, -40, -100, 190, 82, '#1b6b3a', 4);
    const glass = rect(g, -30, -88, 170, 56, '#24402c', 3);
    const rows = [-66, -44].map(y => {
      const row = text(g, -23, y, '', 16, '#0d2233', 'start');
      row.setAttribute('font-family', 'ui-monospace, Menlo, monospace');
      row.setAttribute('textLength', 156);
      row.style.whiteSpace = 'pre';
      return row;
    });
    return r => {
      glass.setAttribute('fill', r?.lit ? '#9fd66b' : '#24402c');
      rows.forEach((row, i) => { row.textContent = r?.lit ? (r.lines?.[i] ?? '').replace(/ /g, '\u00a0') : ''; });
    };
  },
  hc06(g) {
    line(g, 'M0 0V-12M10 0V-12M20 0V-12M30 0V-12');
    rect(g, -8, -80, 46, 68, '#1d3f8f', 4);
    rect(g, -1, -56, 32, 26, '#20242b', 2);
    text(g, 15, -40, 'HC-06', 7);
    line(g, 'M2 -76h26v8h-20v-4h14', 'track');
    ['VCC', 'GND', 'TXD', 'RXD'].forEach((n, i) => text(g, i * 10, -16, n, 3.6));
    const led = circle(g, 31, -22, 2.5, '#5b2020');
    return r => led.setAttribute('fill', r?.powered ? '#ff453a' : '#5b2020');
  },
  buzzer(g) {
    line(g, 'M0 0V-10M20 0V-10');
    const body = svg('g', { class: 'shake' }, g);
    circle(body, 10, -23, 20, '#1d2025');
    circle(body, 10, -23, 14, 'none', 'rim');
    circle(body, 10, -23, 3.5, '#0a0b0d');
    text(body, -1, -30, '+', 8);
    const waves = line(g, 'M34 -32a14 14 0 0 1 0 18M39 -37a21 21 0 0 1 0 28', 'waves');
    return r => {
      const loud = !!r?.hz;
      body.classList.toggle('loud', loud);
      waves.style.display = loud ? '' : 'none';
    };
  },
  abuzzer(g) {
    line(g, 'M0 0V-10M20 0V-10');
    const body = svg('g', { class: 'shake' }, g);
    circle(body, 10, -23, 20, '#1d2025');
    circle(body, 10, -23, 12, '#e8e2d0'); // the sticker they come with
    circle(body, 10, -23, 3, '#0a0b0d');
    text(body, -1, -30, '+', 8);
    const waves = line(g, 'M34 -32a14 14 0 0 1 0 18M39 -37a21 21 0 0 1 0 28', 'waves');
    return r => {
      const loud = !!r?.hz;
      body.classList.toggle('loud', loud);
      waves.style.display = loud ? '' : 'none';
    };
  },
  motor(g) {
    line(g, 'M0 0V-14M20 0V-14');
    rect(g, -14, -52, 48, 38, '#b9c1cc', 8);
    rect(g, -14, -52, 10, 38, '#d6332a', 4);
    rect(g, 7, -58, 6, 8, '#8b95a2', 1);
    const fan = svg('g', { class: 'fan' }, g);
    for (const a of [0, 120, 240]) svg('ellipse', { cx: 10, cy: -68, rx: 4, ry: 9, fill: '#ff8a1f', transform: `rotate(${a} 10 -59)` }, fan);
    circle(fan, 10, -59, 3.5, '#3a4049');
    let angle = 0, speed = 0, frame = 0, last = 0;
    const spin = now => {
      angle = (angle + speed * (now - last) * 1.3) % 360;
      last = now;
      fan.setAttribute('transform', `rotate(${angle} 10 -59)`);
      frame = speed && fan.isConnected ? requestAnimationFrame(spin) : 0;
    };
    return r => {
      speed = r?.speed ?? 0;
      if (speed && !frame) { last = performance.now(); frame = requestAnimationFrame(spin); }
    };
  },
  servo(g) {
    line(g, 'M0 0V-12', 'leg gndwire'); line(g, 'M10 0V-12', 'leg vccwire'); line(g, 'M20 0V-12', 'leg sigwire');
    rect(g, -15, -48, 50, 36, '#2457c5', 3);
    rect(g, -22, -38, 8, 14, '#1b429a', 1); rect(g, 34, -38, 8, 14, '#1b429a', 1);
    circle(g, 10, -40, 9, '#1b429a');
    const horn = svg('path', { d: 'M5 -40a5 5 0 0 0 10 0l-2.5 -22a2.5 2.5 0 0 0 -5 0Z', fill: '#f4f5f7', stroke: '#8b95a2' }, g);
    circle(g, 10, -40, 2, '#8b95a2');
    const turn = deg => horn.setAttribute('transform', `rotate(${deg - 90} 10 -40)`);
    turn(90);
    text(g, 0, -15, 'GND', 4.5); text(g, 10, -15, 'V+', 4.5); text(g, 20, -15, 'S', 4.5);
    return r => { if (r?.angle !== undefined) turn(r.angle); };
  },
  strip(g) {
    line(g, 'M0 0V-8M10 0V-8M20 0V-8');
    rect(g, -6, -24, 132, 17, '#15181d', 3);
    text(g, 0, -10, '5V', 4.5); text(g, 10, -10, 'DIN', 4.5); text(g, 20, -10, 'GND', 4.5);
    const pixels = [];
    for (let i = 0; i < 8; i++) pixels.push(rect(g, 28 + i * 12, -21, 10, 10, '#d8dde3', 2, 'led-px'));
    return r => pixels.forEach((p, i) => {
      const rgb = r?.pixels?.[i] ?? 0, c = [rgb >> 16 & 255, rgb >> 8 & 255, rgb & 255], top = Math.max(...c);
      const lift = top ? 255 * Math.pow(top / 255, 0.45) / top : 0;
      p.style.fill = top ? `rgb(${c.map(x => Math.round(x * lift)).join(' ')})` : '';
      p.style.filter = top ? 'drop-shadow(0 0 4px currentColor)' : '';
      p.style.color = p.style.fill;
    });
  },

  seg7(g) {
    line(g, [0, 1, 2, 3, 4, 5, 6, 7].map(i => `M${i * U} 0V-10`).join(''));
    rect(g, -5, -72, 80, 62, '#15181d', 4);
    const at = ['M24 -65h22', 'M48 -63v20', 'M48 -39v20', 'M24 -17h22', 'M22 -39v20', 'M22 -63v20', 'M24 -41h22'];
    const segs = at.map(d => line(g, d, 'seg'));
    for (const [i, c] of [...'abcdefg−'].entries()) text(g, i * U, -2, c, 5, 'currentColor');
    return r => segs.forEach((s, i) => { s.style.stroke = r?.glow?.[i] ? `rgb(255 69 58 / ${0.35 + r.glow[i] * 0.65})` : ''; });
  },
  ledbar(g) {
    line(g, [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => `M${i * U} 0V-10`).join(''));
    rect(g, -6, -48, 92, 38, '#15181d', 3);
    const bars = [0, 1, 2, 3, 4, 5, 6, 7].map(i => rect(g, i * U - 3, -44, 6, 30, '#3a4049', 1.5));
    text(g, 80, -2, '−', 7, 'currentColor');
    return r => bars.forEach((b, i) => { b.style.fill = r?.glow?.[i] ? `rgb(50 215 75 / ${0.35 + r.glow[i] * 0.65})` : ''; });
  },
  temp(g, part) {
    line(g, 'M0 0V-12M10 0V-12M20 0V-12');
    svg('path', { d: 'M-5 -11V-24a15 12 0 0 1 30 0V-11Z', fill: '#1c1f25' }, g);
    const value = text(g, 10, -20, '', 7);
    text(g, 0, -13, '+', 6); text(g, 10, -13, 'S', 5); text(g, 20, -13, '−', 7);
    const show = () => { value.textContent = tempOf(part) + ' °C'; };
    show();
    return show;
  },
  pir(g, part) {
    line(g, 'M0 0V-10M10 0V-10M20 0V-10');
    rect(g, -18, -52, 56, 43, '#1b7f45', 4);
    const dome = circle(g, 10, -32, 17, '#eef2f7', 'btncap');
    text(g, 0, -12, '+', 6); text(g, 10, -12, 'S', 5); text(g, 20, -12, '−', 7);
    return () => dome.setAttribute('fill', part.props.down ? '#ff9f43' : '#eef2f7');
  },
  joystick(g, part) {
    line(g, 'M0 0V-10M10 0V-10M20 0V-10M30 0V-10M40 0V-10');
    rect(g, -10, -68, 60, 59, '#1b429a', 4);
    circle(g, 20, -40, 22, '#15181d');
    const stick = circle(g, 20, -40, 12, '#4a515c', 'btncap');
    for (const [i, c] of ['−', '+', 'X', 'Y', 'B'].entries()) text(g, i * U, -11, c, 6);
    const move = () => {
      stick.setAttribute('cx', 20 + (part.props.jx - 0.5) * 18);
      stick.setAttribute('cy', -40 + (part.props.jy - 0.5) * 18);
      stick.setAttribute('r', part.props.down ? 10 : 12);
    };
    move();
    return move;
  },
  relay(g) {
    line(g, 'M0 0V-10M10 0V-10M20 0V-10M30 0V-10M40 0V-10M50 0V-10');
    rect(g, -8, -56, 66, 47, '#1b7f45', 3);
    rect(g, 6, -52, 38, 28, '#2457c5', 2);
    text(g, 25, -34, 'RELÉ', 7);
    const led = circle(g, 51, -48, 2.5, '#2c5f3e');
    for (const [i, c] of ['+', '−', 'IN', 'COM', 'NO', 'NC'].entries()) text(g, i * U, -12, c, 4);
    return r => led.setAttribute('fill', r?.on ? '#ff453a' : '#2c5f3e');
  },
  npn(g) {
    line(g, 'M0 0V-12M10 0V-12M20 0V-12');
    svg('path', { d: 'M-4 -11V-22a14 12 0 0 1 28 0V-11Z', fill: '#1c1f25' }, g);
    text(g, 10, -24, 'NPN', 6);
    text(g, 0, -13, 'C', 6); text(g, 10, -13, 'B', 6); text(g, 20, -13, 'E', 6);
  },
  meter(g, part) {
    line(g, 'M0 0V-14', 'leg vccwire'); line(g, 'M40 0V-14', 'leg gndwire');
    rect(g, -12, -68, 64, 56, '#e8a21c', 7);
    rect(g, -6, -62, 52, 26, '#b9d3b2', 3);
    const value = text(g, 20, -44, '', 11, '#17240f');
    value.classList.add('digits');
    text(g, 20, -23, part.props.mode === 'ohm' ? 'Ω' : part.props.mode, 12, '#20160a');
    text(g, 0, -17, '+', 8, '#8b1c14'); text(g, 40, -17, '−', 9, '#20160a');
    return r => {
      const v = r?.reading;
      value.textContent = v === null || v === undefined ? '----' : v === Infinity ? 'OL'
        : part.props.mode === 'ohm' ? ohmText(Math.round(v)) : part.props.mode === 'mA' ? v.toFixed(1) + ' mA' : v.toFixed(2) + ' V';
    };
  },
};
export { LED_COLORS };
