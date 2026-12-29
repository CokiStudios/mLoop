// The page's side of the simulator: start, stop, inputs and console.
// El lado de la página: iniciar, parar, entradas y consola.

const STOP = 0, HEAD = 1, TAIL = 2, LINE = 3; // same as worker.js
const ROOM = 1 << 16;
export const MAX_CODE = 16 * 1024; // like the flash of the board
export const OPEN = 2;

export class Runner {
  // on: { text(string), frame(view, at, line), end({ error, line, detail, name }) }
  constructor(on) {
    this.on = on;
    this.running = false;
    this.outside = new Int32Array(30).fill(OPEN);
    this.adc = Int32Array.from([2048, 2048, 2048, 0, 876]); // half way; the chip at 27 °C
    this.slow = 0;
    this.device = this.phone = this.rxSeq = this.rxBus = 0;
    this.rx = [];
    this.run = 0;
  }
  static get works() { return globalThis.crossOriginIsolated === true && typeof SharedArrayBuffer === 'function'; }

  boot() {
    return this.ready ??= new Promise((done, fail) => {
      this.worker = new Worker(new URL('worker.js', import.meta.url));
      this.worker.onerror = e => { this.ready = null; fail(new Error(e.message || 'worker')); };
      this.worker.onmessage = ({ data }) => {
        if (data.broken) { this.ready = null; fail(new Error(data.broken)); }
        if (data.ready) {
          const { shared, at } = data.ready;
          this.at = at;
          this.view = new Int32Array(shared, 0, at.size);
          this.ctl = new Int32Array(shared, at.size * 4, 8);
          this.out = new Uint8Array(shared, at.size * 4 + 32, ROOM);
          done();
        }
        if (data.end?.run === this.run && this.running) this.finish(data.end);
      };
    });
  }

  async start(text) {
    if (this.running) return;
    this.running = true;
    const run = ++this.run;
    try { await this.boot(); } catch (e) {
      this.running = false;
      throw e;
    }
    if (run !== this.run || !this.running) return;
    this.ctl.fill(0);
    this.view.fill(0);
    this.view.fill(-1, this.at.mode, this.at.mode + 30);
    this.view.fill(-1, this.at.strip_pin, this.at.strip_pin + 4);
    this.inputs();
    this.decoder = new TextDecoder();
    this.worker.postMessage({ text, run });
    const frame = () => {
      if (!this.running || run !== this.run) return;
      this.pump();
      this.on.frame(this.view, this.at, this.slow ? Atomics.load(this.ctl, LINE) : 0);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  inputs() {
    if (!this.view) return;
    this.view.set(this.outside, this.at.outside);
    this.view.set(this.adc, this.at.adc);
    this.view[this.at.slow] = this.slow;
    this.view[this.at.device] = this.device;
    this.view[this.at.phone] = this.phone;
    this.view.set(this.rx, this.at.rx);
    this.view[this.at.rx_len] = this.rx.length;
    this.view[this.at.rx_bus] = this.rxBus;
    this.view[this.at.rx_seq] = this.rxSeq;
  }
  // Text that arrives on a serial port / texto que llega por un puerto serie
  receive(bus, text) {
    this.rxBus = bus;
    this.rx = Array.from(new TextEncoder().encode(text).slice(0, 64));
    this.rxSeq++;
    this.inputs();
  }
  set(pin, level) { this.outside[pin] = level; this.inputs(); }
  setAdc(channel, value) { this.adc[channel] = value; this.inputs(); }
  setSlow(on) { this.slow = on ? 1 : 0; this.inputs(); }

  pump() {
    const head = Atomics.load(this.ctl, HEAD), tail = Atomics.load(this.ctl, TAIL);
    if (head === tail) return;
    const bytes = new Uint8Array(head - tail), from = tail % ROOM, first = Math.min(bytes.length, ROOM - from);
    bytes.set(this.out.subarray(from, from + first));
    bytes.set(this.out.subarray(0, bytes.length - first), first);
    Atomics.store(this.ctl, TAIL, head);
    Atomics.notify(this.ctl, TAIL);
    this.on.text(this.decoder.decode(bytes, { stream: true }));
  }

  finish(end) {
    this.pump();
    this.running = false;
    this.on.frame(this.view, this.at, 0);
    this.on.end(end);
  }
  stop() {
    if (!this.running) return;
    if (!this.ctl) { this.running = false; this.on.end({ error: 7 }); return; }
    const run = this.run;
    Atomics.store(this.ctl, STOP, 1);
    Atomics.notify(this.ctl, TAIL);
    setTimeout(() => { // it did not answer: start over with a new one
      if (!this.running || run !== this.run) return;
      this.worker.terminate();
      this.ready = null;
      this.finish({ error: 7 });
    }, 1500);
  }
}
