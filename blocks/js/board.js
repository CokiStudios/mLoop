// The simulated board and the parts connected to it. The parts appear by themselves:
// each pin the program uses gets what makes sense (a light, a button, a servo...).
// La placa simulada; las piezas aparecen solas según los pines que usa el programa.

import { svg } from './view.js';
import { BOARD, drawPico, padOf } from './pico.js';
import { argsOf, pinNumber } from './defs.js';
import { blocksIn } from './convert.js';
import { el } from './popup.js';
import { OPEN } from './runner.js';

const SIDE = 124, GAP = 30, WIDTH = SIDE * 2 + GAP * 2 + BOARD.w;
const FROM_ROLE = { out: 'led', button: 'button', in: 'switch', servo: 'servo', sound: 'speaker', strip: 'strip', adc: 'knob', sda: 'i2c', scl: 'i2c', sck: 'spi', mosi: 'spi', miso: 'spi', tx: 'uart', rx: 'uart' };
const RANK = ['strip', 'servo', 'speaker', 'i2c', 'spi', 'uart', 'knob', 'button', 'switch', 'led', 'none'];
const HEIGHT = { led: 60, button: 60, switch: 62, knob: 84, servo: 76, speaker: 62, i2c: 52, spi: 52, uart: 52 };
// A light takes the color of its wire; brown, black and gray lights do not exist
const LIGHT = ['#f4f7ff', '#ff9d5c', '#ff453a', '#ff8c1a', '#ffd60a', '#32d74b', '#2f8cff', '#bf6bff', '#f4f7ff', '#f4f7ff'];
export const LIGHTS = { red: '#ff453a', yellow: '#ffd60a', green: '#32d74b', blue: '#2f8cff', white: '#f4f7ff' };

// What the blocks say about each pin / lo que dicen los bloques de cada pin
export function planOf(stacks) {
  const pins = new Map(), extra = { temp: false };
  const add = (value, kind, more = {}) => {
    const pin = pinNumber(value), was = pins.get(pin);
    if (pin < 0 || pin === 25) return;
    if (!was || RANK.indexOf(kind) < RANK.indexOf(was.kind)) pins.set(pin, { ...was, pin, kind, ...more });
  };
  for (const s of stacks) {
    for (const b of blocksIn(s.blocks)) {
      if (b.type === 'temp') extra.temp = true;
      for (const [k, spec] of Object.entries(argsOf(b))) {
        if (spec.k !== 'pin' || b.subs[k]) continue;
        const v = b.args[k];
        if (b.type === 'pin_mode') add(v, { OUT: 'led', IN_PULLUP: 'button' }[b.args.mode] ?? 'switch');
        else if (b.type === 'pio_start') add(v, ['in', 'jmp'].includes(b.args['k' + k.slice(1)]) ? 'switch' : 'led');
        else if (b.type === 'on_pin' || b.type === 'on_call' || FROM_ROLE[spec.role]) {
          add(v, FROM_ROLE[spec.role], { bus: b.args.bus, wire: spec.role, n: Number(b.args.n) || 8 });
        }
      }
    }
  }
  return { pins, extra };
}

export class Board {
  // ui: { t, menu, sound }
  constructor(host, runner, ui, onChange) {
    Object.assign(this, { host, runner, ui, onChange, own: {}, seen: new Map(), parts: [] });
    this.held = new Map(); // value of knobs and switches, by pin
    this.last = null;
    this.tools = el('div', { className: 'tools' });
    this.frame = el('div', { className: 'frame' });
    this.heat = el('label', { className: 'heat', hidden: true });
    host.append(this.tools, this.frame, this.heat);
  }

  plan(stacks) {
    this.wanted = planOf(stacks);
    const key = JSON.stringify([[...this.wanted.pins.values()], this.wanted.extra, this.own, this.ui.lang()]);
    if (key === this.key) return;
    this.key = key;
    this.build();
  }

  // Parts of the program, those found while running and what the person chose
  list() {
    const all = new Map([...this.seen, ...this.wanted.pins]), buses = new Map(), out = [];
    for (const p of [...all.values()]) {
      const own = this.own[p.pin], part = { ...p, ...own };
      if (['i2c', 'spi', 'uart'].includes(part.kind)) {
        const id = part.kind + (part.bus ?? 0), bus = buses.get(id);
        if (bus) { bus.pins.push(p.pin); continue; }
        part.pins = [p.pin];
        buses.set(id, part);
      } else part.pins = [p.pin];
      out.push(part);
    }
    return out;
  }

  build() {
    const { t } = this.ui, parts = this.list();
    this.last = null;
    for (const p of parts) {
      p.left = p.pins[0] < 16;
      p.y = p.pins.reduce((n, pin) => n + padOf(pin).y, 0) / p.pins.length;
      p.h = p.kind === 'none' ? 20 : p.kind === 'strip' ? 26 + Math.ceil(Math.min(p.n, 64) / 8) * 14 : HEIGHT[p.kind];
    }
    let height = BOARD.h;
    for (const left of [true, false]) { // each part near its pin, without overlapping
      const side = parts.filter(p => p.left === left).sort((a, b) => a.y - b.y);
      let y = 0;
      for (const p of side) {
        p.top = Math.max(y, p.y - p.h / 2);
        y = p.top + p.h + 6;
      }
      let floor = Math.max(BOARD.h, y - 6 - Math.max(0, y - 6 - Math.max(BOARD.h, side.reduce((n, p) => n + p.h + 6, -6))));
      height = Math.max(height, floor);
      for (const p of side.reverse()) {
        p.top = Math.min(p.top, floor - p.h);
        floor = p.top - 6;
      }
    }
    const s = svg('svg', { viewBox: `0 -14 ${WIDTH} ${height + 24}`, role: 'group', 'aria-label': t('boardLabel') });
    const wires = svg('g', { class: 'wires' }, s);
    const pico = svg('g', { transform: `translate(${SIDE + GAP} 0)` }, s);
    this.pico = drawPico(pico);
    this.lamp = this.pico.querySelector('.onboard');
    for (const p of parts) {
      const edge = p.left ? SIDE : WIDTH - SIDE;
      p.pins.forEach((pin, i) => {
        const pad = padOf(pin), x = SIDE + GAP + pad.x, y = p.top + p.h / 2 + (i - (p.pins.length - 1) / 2) * 10;
        const bend = p.left ? -GAP : GAP;
        const d = `M${x} ${pad.y}C${x + bend} ${pad.y} ${edge - bend} ${y} ${edge} ${y}`;
        svg('path', { class: `under w${pin % 10}`, d }, wires);
        svg('path', { class: `over w${pin % 10}`, d }, wires);
        this.pico.querySelector(`[data-pad="${pin}"]`)?.classList.add('used');
      });
      p.g = svg('g', { class: `part ${p.kind} w${p.pins[0] % 10}`, transform: `translate(${p.left ? 0 : WIDTH - SIDE} ${p.top})` }, s);
      this[p.kind]?.(p, v => p.left ? SIDE - v : v, p.h / 2);
    }
    this.parts = parts;
    this.frame.replaceChildren(s);
    if (!parts.length) this.frame.append(el('p', { className: 'tip' }, t('boardEmpty')));
    this.drawHeat();
    this.connect();
  }

  // Which level each input gives now / qué nivel da cada entrada
  connect() {
    this.runner.outside.fill(OPEN);
    for (const p of this.parts) {
      const [pin] = p.pins;
      if (p.kind === 'switch') this.runner.outside[pin] = this.held.get(pin) ? 1 : 0;
      if (p.kind === 'knob') this.runner.adc[pin - 26] = this.held.get(pin) ?? 2048;
    }
    this.runner.inputs();
  }

  // The name of the part: opens what it is and how to connect it
  label(p, x, y, text) {
    const anchor = p.left ? 'end' : 'start';
    const g = svg('g', { class: 'name', role: 'button', tabindex: 0 }, p.g);
    const gp = svg('text', { class: 'gp', x, y: y + 4.5, 'text-anchor': anchor }, g);
    gp.textContent = text ?? 'GP' + p.pins[0];
    p.info = svg('text', { class: 'info', x, y: y + 13, 'text-anchor': anchor }, g);
    p.tell = s => { // the name moves up to make room / el nombre sube para dejar lugar
      if (p.info.textContent === s) return;
      p.info.textContent = s;
      gp.setAttribute('y', s ? y - 2 : y + 4.5);
    };
    g.setAttribute('aria-label', `${this.ui.t('kind_' + p.kind)} ${text ?? 'GP' + p.pins[0]}`);
    const open = () => this.choose(p, g);
    g.addEventListener('click', open);
    g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    return g;
  }
  choose(p, anchor) {
    const { t } = this.ui, pin = p.pins[0], items = [];
    const set = own => {
      this.own = { ...this.own, [pin]: own };
      this.key = '';
      this.onChange();
    };
    const outputs = ['led', 'speaker', 'servo'], inputs = ['button', 'switch'];
    if (outputs.includes(p.kind)) {
      for (const c of Object.keys(LIGHTS)) items.push({ text: t('light_' + c), on: p.kind === 'led' && p.color === c, run: () => set({ kind: 'led', color: c }) });
      for (const k of ['speaker', 'servo']) items.push({ text: t('kind_' + k), on: p.kind === k, run: () => set({ kind: k }) });
    } else if (inputs.includes(p.kind)) {
      for (const k of inputs) items.push({ text: t('kind_' + k), on: p.kind === k, run: () => set({ kind: k }) });
    }
    const box = this.ui.menu(anchor, items);
    box.prepend(el('p', { className: 'how' }, t('how_' + p.kind, { pin: 'GP' + pin, pins: p.pins.map(x => 'GP' + x).join(', ') })));
  }

  // ---- The parts / las piezas ----
  // x(v): distance from the wire, so left and right mirror each other

  // A leg that goes to a power rail, with its name / una pata a alimentación o tierra
  rail(p, cx, from, to, name = 'GND') {
    svg('path', { class: 'leg', d: `M${cx} ${from}V${to}` }, p.g);
    svg('text', { class: 'rail', x: cx, y: to + 7, 'text-anchor': 'middle' }, p.g).textContent = name;
  }

  // Two legs: the long, bent one is positive; the short one goes to GND
  led(p, x, y) {
    const color = LIGHTS[p.color] ?? LIGHT[p.pins[0] % 10];
    p.g.style.setProperty('--l', color);
    const a = x(48), k = x(60), c = x(54), top = y - 13; // anode, cathode, middle
    svg('path', { class: 'leg', d: `M${x(0)} ${y}H${x(6)}V${y + 12}H${a}V${y + 7}L${x(51)} ${y + 3}V${top + 8}` }, p.g);
    svg('rect', { class: 'ohm', x: Math.min(x(10), x(30)), y: y + 7.5, width: 20, height: 9, rx: 4 }, p.g);
    for (const [v, f] of [[15, '#f08a24'], [19, '#f08a24'], [23, '#7a4a2b']]) svg('rect', { x: x(v) - 1.2, y: y + 7.5, width: 2.4, height: 9, fill: f }, p.g); // 330 ohm
    this.rail(p, k, top + 8, y + 14);
    svg('circle', { class: 'halo', cx: c, cy: top - 2, r: 22 }, p.g);
    svg('path', { class: 'bulb', d: `M${c - 11} ${top + 9}V${top - 2}a11 11 0 0 1 22 0V${top + 9}Z` }, p.g);
    svg('path', { class: 'rim', d: `M${Math.min(c - 13 * Math.sign(k - a), c + 11 * Math.sign(k - a))} ${top + 9}h24` }, p.g); // flat on the negative side
    svg('path', { class: 'shine', d: `M${c - 5} ${top - 6}a6.5 6.5 0 0 1 5 -3.4` }, p.g);
    this.label(p, x(70), y);
  }

  button(p, x, y) {
    const [pin] = p.pins, cx = x(44), g = svg('g', { class: 'push', role: 'button', tabindex: 0, 'aria-label': `${this.ui.t('kind_button')} GP${pin}` }, p.g);
    // Four legs, joined two by two: the wires use opposite corners
    // Cuatro patas unidas de dos en dos: los cables van en esquinas opuestas
    svg('path', { class: 'leg', d: `M${x(0)} ${y}H${x(12)}L${x(21)} ${y - 10}H${x(30)}` }, p.g);
    svg('path', { class: 'leg', d: `M${x(30)} ${y + 10}H${x(21)}M${x(58)} ${y - 10}h${x(67) - x(58)}M${x(58)} ${y + 10}H${x(67)}` }, p.g);
    this.rail(p, x(67), y + 10, y + 21);
    svg('rect', { class: 'case', x: cx - 18, y: y - 18, width: 36, height: 36, rx: 5 }, g);
    for (const [a, b] of [[-13, -13], [13, -13], [-13, 13], [13, 13]]) svg('circle', { class: 'rivet', cx: cx + a, cy: y + b, r: 1.6 }, g);
    svg('circle', { class: 'cap', cx, cy: y, r: 11 }, g);
    const press = down => {
      if (p.down === down) return;
      p.down = down;
      clearTimeout(p.timer);
      // A very quick click still lasts what a finger does, so the program notices it
      // Un clic muy rápido dura lo que un dedo, para que el programa lo note
      const left = down ? 0 : 150 - (performance.now() - p.since);
      if (down) p.since = performance.now();
      const apply = () => {
        g.classList.toggle('down', down);
        g.setAttribute('aria-pressed', down);
        // To GND, or to 3V3 when the pin has a pull-down
        this.runner.set(pin, down ? this.last?.mode[pin] === 3 ? 1 : 0 : OPEN);
      };
      if (left > 0) p.timer = setTimeout(apply, left);
      else apply();
    };
    g.addEventListener('pointerdown', e => {
      e.preventDefault();
      g.focus({ preventScroll: true });
      press(true);
      const up = () => { press(false); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
      addEventListener('pointerup', up);
      addEventListener('pointercancel', up);
    });
    g.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); press(true); } });
    g.addEventListener('keyup', () => press(false));
    g.addEventListener('blur', () => press(false));
    this.label(p, x(66), y);
  }

  switch(p, x, y) {
    const [pin] = p.pins, cx = x(38), g = svg('g', { class: 'slide', role: 'switch', tabindex: 0, 'aria-label': `${this.ui.t('kind_switch')} GP${pin}` }, p.g);
    svg('path', { class: 'leg', d: `M${x(0)} ${y}H${x(8)}V${y + 27}H${cx}V${y + 11}` }, p.g); // middle leg to the pin
    this.rail(p, cx - 15, y + 11, y + 17);
    this.rail(p, cx + 15, y + 11, y + 17, '3V3');
    svg('rect', { class: 'case', x: cx - 20, y: y - 11, width: 40, height: 22, rx: 5 }, g);
    const knob = svg('rect', { class: 'cap', y: y - 8, width: 17, height: 16, rx: 3 }, g);
    const show = () => {
      const on = !!this.held.get(pin);
      knob.setAttribute('x', on ? cx : cx - 17);
      g.setAttribute('aria-checked', on);
      p.tell(on ? '3.3 V' : '0 V');
      this.runner.set(pin, on ? 1 : 0);
    };
    const flip = () => { this.held.set(pin, !this.held.get(pin)); show(); };
    g.addEventListener('click', flip);
    g.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } });
    this.label(p, x(66), y);
    show();
  }

  knob(p, x, y) {
    const [pin] = p.pins, cx = x(40);
    const g = svg('g', { class: 'dial', role: 'slider', tabindex: 0, 'aria-label': `${this.ui.t('kind_knob')} GP${pin}`, 'aria-valuemin': 0, 'aria-valuemax': 4095 }, p.g);
    svg('path', { class: 'leg', d: `M${x(0)} ${y}H${x(10)}V${y + 38}H${cx}V${y + 22}` }, p.g); // middle leg to the pin
    this.rail(p, cx - 16, y + 16, y + 28);
    this.rail(p, cx + 16, y + 16, y + 28, '3V3');
    svg('circle', { class: 'case', cx, cy: y, r: 23 }, g);
    const arc = svg('path', { class: 'arc' }, g);
    svg('circle', { class: 'cap', cx, cy: y, r: 14 }, g);
    const hand = svg('path', { class: 'hand', d: 'M0 -4V-13' }, g);
    const set = v => {
      v = Math.round(Math.max(0, Math.min(4095, v)));
      this.held.set(pin, v);
      this.runner.setAdc(pin - 26, v);
      const a = v / 4095 * 270 - 135, point = (d, r) => `${cx + r * Math.sin(d * Math.PI / 180)} ${y - r * Math.cos(d * Math.PI / 180)}`;
      hand.setAttribute('transform', `translate(${cx} ${y}) rotate(${a})`);
      arc.setAttribute('d', `M${point(-135, 18.5)}A18.5 18.5 0 ${a > 45 ? 1 : 0} 1 ${point(a, 18.5)}`);
      g.setAttribute('aria-valuenow', v);
      p.tell((v / 4095 * 3.3).toFixed(2) + ' V');
    };
    this.label(p, x(70), y);
    set(this.held.get(pin) ?? 2048);
    g.addEventListener('pointerdown', e => {
      e.preventDefault();
      g.focus({ preventScroll: true });
      const turn = ev => {
        const r = g.querySelector('.case').getBoundingClientRect();
        const a = Math.atan2(ev.clientX - r.left - r.width / 2, r.top + r.height / 2 - ev.clientY) * 180 / Math.PI;
        const v = (Math.max(-135, Math.min(135, a)) + 135) / 270 * 4095;
        // At the bottom it does not jump from one end to the other
        if (ev.type === 'pointerdown' || Math.abs(v - this.held.get(pin)) < 2400) set(v);
      };
      const up = () => { removeEventListener('pointermove', turn); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
      turn(e);
      addEventListener('pointermove', turn);
      addEventListener('pointerup', up);
      addEventListener('pointercancel', up);
    });
    g.addEventListener('keydown', e => {
      const by = { ArrowUp: 64, ArrowRight: 64, ArrowDown: -64, ArrowLeft: -64, PageUp: 512, PageDown: -512, Home: -4095, End: 4095 }[e.key];
      if (!by) return;
      e.preventDefault();
      set(this.held.get(pin) + by);
    });
  }

  servo(p, x, y) {
    const cx = x(40);
    svg('path', { class: 'leg', d: `M${x(0)} ${y}H${x(16)}` }, p.g);
    this.rail(p, x(28), y + 23, y + 30, '5V');
    this.rail(p, x(52), y + 23, y + 30);
    svg('rect', { class: 'motor', x: cx - 25, y: y - 13, width: 50, height: 36, rx: 3 }, p.g);
    svg('path', { class: 'ears', d: `M${cx - 32} ${y}h7v9h-7zM${cx + 25} ${y}h7v9h-7z` }, p.g);
    p.arm = svg('path', { class: 'horn', d: 'M-5 0A5 5 0 0 0 5 0L2.5 -24A2.5 2.5 0 0 0 -2.5 -24Z' }, p.g);
    p.turn = deg => { p.arm.setAttribute('transform', `translate(${cx} ${y - 2}) rotate(${deg - 90})`); };
    p.turn(90);
    this.label(p, x(78), y);
  }

  speaker(p, x, y) {
    const cx = x(38);
    svg('path', { class: 'leg', d: `M${x(0)} ${y}H${x(20)}` }, p.g);
    this.rail(p, x(38), y + 19, y + 23);
    p.cone = svg('g', { class: 'cone' }, p.g);
    svg('circle', { class: 'case', cx, cy: y, r: 20 }, p.cone);
    svg('circle', { class: 'ringed', cx, cy: y, r: 14 }, p.cone);
    svg('circle', { class: 'hole', cx, cy: y, r: 3.5 }, p.cone);
    this.label(p, x(66), y);
  }

  strip(p, x, y) {
    const n = Math.min(p.n, 64);
    p.lights = [];
    for (let i = 0; i < n; i++) {
      const col = i % 8, row = i >> 3, cx = x(14 + col * 14), cy = 26 + row * 14;
      p.lights.push(svg('rect', { class: 'pixel', x: cx - 5.5, y: cy - 5.5, width: 11, height: 11, rx: 2 }, p.g));
    }
    svg('path', { class: 'leg', d: `M${x(0)} ${y}V26H${x(8)}` }, p.g);
    this.label(p, x(8), 12, 'GP' + p.pins[0]);
    p.info.remove();
  }

  bus(p, x, y, name) {
    svg('rect', { class: 'module', x: Math.min(x(8), x(SIDE - 2)), y: 1, width: SIDE - 10, height: p.h - 2, rx: 5 }, p.g);
    this.label(p, x(18), y - 4, name);
    p.info.setAttribute('class', 'info data');
  }
  i2c(p, x, y) { this.bus(p, x, y, 'I2C ' + (p.bus ?? 0)); }
  spi(p, x, y) { this.bus(p, x, y, 'SPI ' + (p.bus ?? 0)); }
  uart(p, x, y) { this.bus(p, x, y, 'UART ' + (p.bus ?? 0)); }

  drawHeat() {
    this.heat.hidden = !this.wanted.extra.temp;
    if (this.heat.hidden) return;
    const range = el('input', { type: 'range', min: -10, max: 85, value: this.degrees ?? 27 }), text = el('output', {});
    const set = () => {
      this.degrees = Number(range.value);
      text.textContent = this.degrees + ' °C';
      this.runner.setAdc(4, Math.round((0.706 - (this.degrees - 27) * 0.001721) / 3.3 * 4096)); // RP2040 sensor
    };
    range.oninput = set;
    this.heat.replaceChildren(el('span', {}, this.ui.t('chipTemp')), range, text);
    set();
  }

  // ---- While it runs / mientras corre ----

  // What a bus sent, as it is written in the console notes
  data(kind, bus, text) {
    const p = this.parts.find(q => q.kind === kind && String(q.bus ?? 0) === bus);
    if (p?.info) p.tell(text.length > 15 ? text.slice(0, 14) + '…' : text);
  }

  update(v, at) {
    if (!this.lamp) return; // not drawn yet
    const now = { t: v[at.time_ms], rises: v.slice(at.rises, at.rises + 30), high: v.slice(at.high_us, at.high_us + 30), mode: v.slice(at.mode, at.mode + 30) };
    const was = this.last;
    if (was && now.t === was.t && !was.fresh) return;
    const dt = was ? (now.t - was.t) || 1 : 0;
    this.last = now;
    let found = false;
    for (let pin = 0; pin < 30; pin++) { // pins the blocks did not tell about
      if (pin === 25 || pin > 28 || pin === 23 || pin === 24 || this.seen.has(pin) || this.wanted.pins.has(pin)) continue;
      const f = v[at.func + pin], mode = now.mode[pin];
      const kind = f === 1 && mode >= 0 ? { 1: 'led', 4: 'led', 2: 'button', 0: 'switch', 3: 'button' }[mode] : f === 2 || f === 3 ? 'led' : f === 7 ? 'knob' : null;
      if (kind) { this.seen.set(pin, { pin, kind }); found = true; }
    }
    if (found) { this.build(); this.last = now; }

    const pwm = pin => v[at.func + pin] === 2;
    const light = pin => pwm(pin) ? v[at.duty + pin] / 65535
      : dt > 1 && was ? Math.min(1, (now.high[pin] - was.high[pin] >>> 0) / 1000 / dt) : v[at.level + pin];
    const rate = pin => pwm(pin) ? v[at.duty + pin] ? v[at.hz + pin] : 0 : was && dt > 1 ? (now.rises[pin] - was.rises[pin]) * 1000 / dt : 0;
    const glow = b => b > 0.004 ? 0.25 + 0.75 * Math.sqrt(b) : 0;

    const on = glow(light(25));
    this.lamp.style.setProperty('--on', on.toFixed(2));
    for (const p of this.parts) {
      const [pin] = p.pins;
      if (p.kind === 'led') {
        const b = light(pin), hz = rate(pin);
        p.g.style.setProperty('--on', glow(b).toFixed(2));
        p.soft = p.soft === undefined ? b : p.soft * 0.8 + b * 0.2;
        p.tell(pwm(pin) || (hz > 25 && p.soft > 0.02) ? Math.round((pwm(pin) ? b : p.soft) * 100) + ' %' : '');
      } else if (p.kind === 'servo' && pwm(pin) && v[at.hz + pin]) {
        const us = v[at.duty + pin] / 65535 * 1e6 / v[at.hz + pin];
        const deg = Math.max(0, Math.min(180, (us - 500) / 2000 * 180));
        p.turn(deg);
        p.tell(Math.round(deg) + '°');
      } else if (p.kind === 'speaker') {
        const hz = Math.round(rate(pin)), loud = hz >= 20 && hz < 20000;
        p.cone.classList.toggle('loud', loud);
        p.tell(loud ? hz + ' Hz' : '');
        this.ui.sound.play(pin, loud ? hz : 0);
      } else if (p.kind === 'strip') {
        for (let i = 0; i < 4; i++) {
          if (v[at.strip_pin + i] !== pin) continue;
          p.lights.forEach((r, k) => {
            const rgb = k < v[at.strip_len + i] ? v[at.pixels + i * 256 + k] : 0;
            if (r.rgb === rgb) return;
            r.rgb = rgb;
            // Real lights look bright long before 255
            const c = [rgb >> 16 & 255, rgb >> 8 & 255, rgb & 255], top = Math.max(...c);
            const lift = top ? 255 * Math.pow(top / 255, 0.45) / top : 0;
            r.style.fill = top ? `rgb(${c.map(x => Math.round(x * lift)).join(' ')})` : '';
          });
        }
      }
    }
  }

  // Everything off, as when the power goes away / todo apagado
  off() {
    this.last = null;
    this.ui.sound.quiet();
    this.lamp?.style.removeProperty('--on');
    for (const p of this.parts) {
      p.g.style.removeProperty('--on');
      p.cone?.classList.remove('loud');
      p.lights?.forEach(r => { r.rgb = 0; r.style.fill = ''; });
      if (['led', 'speaker', 'servo', 'i2c', 'spi', 'uart'].includes(p.kind) && p.info) p.tell('');
    }
  }
  forget() { this.seen.clear(); this.key = ''; }
}

// Square waves like the ones the pin makes / ondas cuadradas como las del pin
export class Sound {
  constructor() { this.on = true; this.voices = new Map(); }
  wake() {
    this.ctx ??= new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }
  play(id, hz) {
    let v = this.voices.get(id);
    if (!hz || !this.on || !this.ctx) {
      if (v?.hz) { v.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.004); v.hz = 0; }
      return;
    }
    if (!v) {
      v = { osc: this.ctx.createOscillator(), gain: this.ctx.createGain(), hz: 0 };
      v.osc.type = 'square';
      v.gain.gain.value = 0;
      v.osc.connect(v.gain).connect(this.ctx.destination);
      v.osc.start();
      this.voices.set(id, v);
    }
    if (v.hz === hz) return;
    v.osc.frequency.setValueAtTime(hz, this.ctx.currentTime);
    if (!v.hz) v.gain.gain.setTargetAtTime(0.015, this.ctx.currentTime, 0.004);
    v.hz = hz;
  }
  note(hz) { // a short one, for the piano
    this.wake();
    this.play('note', hz);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.play('note', 0), 220);
  }
  quiet() { for (const id of this.voices.keys()) this.play(id, 0); }
}
