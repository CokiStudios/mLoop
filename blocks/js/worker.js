// Runs mloop.wasm away from the page and paces it with the real clock.
// Corre mloop.wasm aparte de la página, al ritmo del reloj real.
'use strict';

const STOP = 0, HEAD = 1, TAIL = 2, LINE = 3, WAIT = 4; // same as runner.js
const ROOM = 1 << 16, SLOW_MS = 320;
const NAMES = ['size', 'outside', 'adc', 'slow', 'func', 'mode', 'level', 'hz', 'duty', 'rises', 'high_us', 'time_ms', 'strip_pin', 'strip_len', 'pixels', 'lines', 'device', 'phone', 'rx_seq', 'rx_bus', 'rx_len', 'rx'];

let ex, at, mem, view, ctl, out, t0 = 0, shown = 0;
const stopped = () => Atomics.load(ctl, STOP);
const show = () => { view.set(mem.subarray(at.func), at.func); };  // board -> page
const read = () => { mem.set(view.subarray(0, at.func)); };        // page -> board
const rest = ms => { Atomics.wait(ctl, WAIT, 0, ms); };

const env = {
  print(ptr, n) {
    const bytes = new Uint8Array(ex.memory.buffer, ptr, n);
    for (let i = 0; i < n;) {
      const head = Atomics.load(ctl, HEAD), tail = Atomics.load(ctl, TAIL), free = ROOM - (head - tail);
      if (!free) { // the page is behind: wait for it / la página va atrás
        if (stopped()) return;
        show();
        Atomics.wait(ctl, TAIL, tail, 200);
        continue;
      }
      const to = head % ROOM, k = Math.min(n - i, free, ROOM - to);
      out.set(bytes.subarray(i, i + k), to);
      Atomics.store(ctl, HEAD, head + k);
      i += k;
    }
  },
  // Every simulated millisecond: neither ahead of the clock nor in a hurry to catch up
  sync(us) {
    const ms = us / 1000;
    let ahead = ms - (performance.now() - t0);
    if (ahead < -250) {
      t0 = performance.now() - ms;
      ahead = 0;
    }
    if (ahead >= 4 || ms - shown >= 8) {
      show();
      shown = ms;
    }
    if (ahead >= 4) rest(ahead);
    read();
    return stopped();
  },
  step(line) {
    Atomics.store(ctl, LINE, line);
    show();
    const from = performance.now();
    while (!stopped() && view[at.slow] && performance.now() - from < SLOW_MS) rest(20);
    t0 += performance.now() - from; // simulated time stands still
    read();
    return stopped();
  },
  sinf: Math.sin, cosf: Math.cos, tanf: Math.tan, expf: Math.exp, logf: Math.log, powf: Math.pow, atan2f: Math.atan2,
  fmodf: (a, b) => a % b,
};

const text = ptr => {
  const all = new Uint8Array(ex.memory.buffer);
  let end = ptr;
  while (all[end]) end++;
  return new TextDecoder().decode(all.slice(ptr, end));
};

async function load() {
  const code = await fetch('../mloop.wasm').then(r => {
    if (!r.ok) throw new Error('mloop.wasm ' + r.status);
    return r.arrayBuffer();
  });
  ({ exports: ex } = (await WebAssembly.instantiate(code, { env })).instance);
  ex.init();
  const table = new Int32Array(ex.memory.buffer, ex.layout(), NAMES.length);
  at = Object.fromEntries(NAMES.map((n, i) => [n, table[i]]));
  mem = new Int32Array(ex.memory.buffer, ex.shared(), at.size);
  const shared = new SharedArrayBuffer(at.size * 4 + 32 + ROOM);
  view = new Int32Array(shared, 0, at.size);
  ctl = new Int32Array(shared, at.size * 4, 8);
  out = new Uint8Array(shared, at.size * 4 + 32, ROOM);
  postMessage({ ready: { shared, at } });
}
const ready = load().catch(e => postMessage({ broken: String(e.message ?? e) }));

onmessage = async ({ data }) => {
  await ready;
  if (!ex) return;
  const code = new TextEncoder().encode(data.text), room = new Uint8Array(ex.memory.buffer, ex.source(), 16385);
  room.set(code.subarray(0, 16384));
  room[Math.min(code.length, 16384)] = 0;
  read();
  t0 = performance.now();
  shown = 0;
  const error = ex.run();
  show();
  postMessage({ end: { run: data.run, error, line: ex.error_line(), detail: text(ex.error_detail()), name: text(ex.error_name(error)) } });
};
