// Runs the circuit: reads what the Pico does, solves the circuit and tells
// the Pico what its inputs see. Works with or without a program.
// Hace correr el circuito junto con la Pico, con o sin programa.

import { simulate, newMemory } from './sim.js';
import { OPEN } from '../runner.js';
import { Screen, LCD_ADDRESS } from './modules.js';

const FUNC = { GPIO: 1, PWM: 2, PIO: 3, I2C: 4, ADC: 7 };

export class Bench {
  // on: { message(part, id), tick() }
  constructor(canvas, runner, sound, on) {
    Object.assign(this, { canvas, runner, sound, on, running: false });
  }

  start() {
    this.running = true;
    this.memory = newMemory();
    this.prev = null;
    this.level = {};
    this.told = new Set();
    this.screens = new Map();
    this.buses = {};
    const has = type => this.canvas.parts.some(p => p.type === type);
    this.runner.device = has('lcd') ? LCD_ADDRESS : 0;
    this.runner.phone = has('hc06') ? 1 : 0;
    this.last = performance.now();
    this.tick();
    const loop = () => {
      if (!this.running) return;
      this.frame = requestAnimationFrame(loop);
      this.tick();
    };
    this.frame = requestAnimationFrame(loop);
  }
  stop() {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.frame);
    this.sound.quiet();
    this.canvas.quiet();
    this.runner.device = this.runner.phone = 0;
    this.on.tick();
  }

  // Is this module powered and wired to these two Pico pins?
  wired(type, a, b) {
    return this.canvas.parts.filter(p => p.type === type).filter(p => {
      const r = this.result?.parts.get(p.id);
      return r?.powered && r.wires[0].includes(a) && r.wires[1].includes(b);
    });
  }

  // Bus notes of the board; true when a module took them / avisos de los buses
  bus(kind, act, data) {
    if (!this.running) return false;
    const [n, ...rest] = data;
    if (act === 'open') { this.buses[kind + n] = [Number(rest[0]), Number(rest[1])]; return false; }
    const pins = this.buses[kind + n];
    if (act !== 'write' || !pins) return false;
    if (kind === 'i2c') {
      const [address, ...bytes] = rest.map(h => parseInt(h, 16));
      const screens = address === LCD_ADDRESS ? this.wired('lcd', ...pins) : [];
      for (const p of screens) {
        if (!this.screens.has(p.id)) this.screens.set(p.id, new Screen());
        for (const b of bytes) this.screens.get(p.id).byte(b);
      }
      return screens.length > 0;
    }
    if (kind === 'uart' && this.wired('hc06', ...pins).length) {
      this.on.reply(rest.map(h => h === '...' ? '…' : String.fromCharCode(parseInt(h, 16))).join(''));
      return true;
    }
    return false;
  }

  // The phone writes to the Pico / el celular le escribe a la Pico
  phone(part, text) {
    const bus = Object.keys(this.buses).find(k => k.startsWith('uart') && this.wired('hc06', ...this.buses[k]).includes(part));
    if (!bus) return false;
    this.runner.receive(Number(bus.slice(4)), text + '\r\n');
    return true;
  }

  // The Pico's pins as the circuit sees them
  pico() {
    const { view: v, at } = this.runner;
    const pins = {};
    if (!v || !this.programmed) return { pins };
    const now = v[at.time_ms], dt = this.prev ? now - this.prev.t : 0;
    for (let n = 0; n <= 28; n++) {
      if (n === 23 || n === 24 || n === 25) continue;
      const f = v[at.func + n], mode = v[at.mode + n];
      if (f === FUNC.PWM) pins[n] = { mode: 'out', duty: v[at.duty + n] / 65535, hz: v[at.hz + n] };
      else if (f === FUNC.PIO || f === FUNC.GPIO && mode === 1) {
        let duty = v[at.level + n], hz = 0;
        if (dt > 1) {
          duty = Math.min(1, (v[at.high_us + n] - this.prev.high[n] >>> 0) / 1000 / dt);
          hz = (v[at.rises + n] - this.prev.rises[n]) * 1000 / dt;
          this.level[n] = { duty, hz };
        } else if (this.level[n]) ({ duty, hz } = this.level[n]); // the board has not advanced yet
        pins[n] = { mode: 'out', duty, hz };
      } else if (f === FUNC.GPIO && mode === 4) pins[n] = v[at.level + n] ? { mode: 'up' } : { mode: 'out', duty: 0 };
      else if (mode === 2 || f === FUNC.I2C) pins[n] = { mode: 'up' };
      else if (mode === 3 || mode === -1) pins[n] = { mode: 'down' };
      else pins[n] = { mode: 'in' };
    }
    if (dt > 1 || !this.prev) this.prev = { t: now, high: v.slice(at.high_us, at.high_us + 30), rises: v.slice(at.rises, at.rises + 30) };
    return { pins, board: this.led(v, at, dt) };
  }
  led(v, at, dt) {
    if (v[at.func + 25] === FUNC.PWM) return v[at.duty + 25] / 65535;
    return this.level[25]?.duty ?? v[at.level + 25];
  }

  tick() {
    const now = performance.now(), dt = Math.max(0.001, Math.min(0.05, (now - this.last) / 1000));
    this.last = now;
    const pico = this.pico();
    const { view: v, at } = this.runner;
    if (v && this.programmed && v[at.func + 25] === FUNC.GPIO) {
      const d = this.prev && v[at.time_ms] > this.prev.t ? null : this.level[25];
      this.level[25] = d ?? { duty: v[at.level + 25], hz: 0 };
      pico.board = this.level[25].duty;
    }
    // A few small steps so capacitors charge smoothly
    let result;
    for (let i = 0; i < 4; i++) result = simulate(this.canvas.data(), pico, dt / 4, this.memory);
    this.result = result;
    const picoPart = this.canvas.pico;
    if (picoPart) result.parts.get(picoPart.id).board = pico.board ?? 0;
    for (const p of this.canvas.parts) {
      const r = result.parts.get(p.id);
      if (p.type === 'lcd') {
        const screen = this.screens.get(p.id);
        r.lines = screen?.lines();
        r.lit = r.powered && (screen ? screen.light : true);
      }
      if (p.type === 'buzzer' || p.type === 'abuzzer') this.sound.play('c' + p.id, r.burned ? 0 : r.hz);
      if (p.type === 'strip' && r.pin !== undefined && v) {
        for (let i = 0; i < 4; i++) if (v[at.strip_pin + i] === r.pin) r.pixels = Array.from(v.subarray(at.pixels + i * 256, at.pixels + i * 256 + Math.min(8, v[at.strip_len + i])));
      }
    }
    this.feed(result, picoPart);
    this.canvas.show(result);
    for (const w of result.warnings) {
      const k = w.part + w.id;
      if (!this.told.has(k)) { this.told.add(k); this.on.message(w.part, w.id); }
    }
    this.on.tick();
  }

  // What the inputs of the Pico see / lo que ven las entradas
  feed(result, picoPart) {
    if (!picoPart) return;
    let changed = false;
    for (let n = 0; n <= 28; n++) {
      const level = result.pinIn[n] ?? OPEN;
      if (this.runner.outside[n] !== level) { this.runner.outside[n] = level; changed = true; }
    }
    for (let c = 0; c < 3; c++) {
      const value = result.adc[c] ?? 2048;
      if (this.runner.adc[c] !== value) { this.runner.adc[c] = value; changed = true; }
    }
    if (changed) this.runner.inputs();
  }
}
