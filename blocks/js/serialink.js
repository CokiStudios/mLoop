// CS SeriaLink: the web driver for a Pico with the MicroLoop firmware. The board
// is not a serial port, so only a driver that sends the "open" request is heard.
// See MicroLoop/src/serialink/. Programs go with ":edit" ... ":end" and ":run".
// Driver web de CS SeriaLink: la placa no es un puerto serie.

const VID = 0x2e8a, PID = 0x4353, OPEN = 0x01, CLOSE = 0x02, KEY = 0x4353;
// RP I/O: orders the board obeys even while a program is busy
const ORDERS = { stop: 0x10, restart: 0x11, reboot: 0x12, bootsel: 0x13, update: 0x15, rollback: 0x16 }, INFO = 0x14;

// The newest MicroLoop published, or null without internet. blocks/mloop.json
const HOME = new URL('../', import.meta.url);
export async function latest() {
  try {
    const answer = await fetch(new URL('mloop.json', HOME), { cache: 'no-store' });
    return answer.ok ? await answer.json() : null;
  } catch { return null; }
}
// Its .uf2, checked against the manifest
export async function firmware(m) { // m: the manifest, or its .bin entry
  const data = await (await fetch(new URL(`${m.file}?v=${m.sha256.slice(0, 8)}`, HOME))).arrayBuffer();
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join('');
  if (data.byteLength !== m.size || hash !== m.sha256) throw new Error('bad firmware');
  return data;
}
function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
export const selfUpdates = version => !!version && !newer('0.5', version);
export const goesBack = version => !!version && !newer('0.6', version);
export const newer = (a, b) => a.localeCompare(b, 'en', { numeric: true }) > 0;
const wait = ms => new Promise(done => setTimeout(done, ms));
const request = (request, value = 0) => ({ requestType: 'vendor', recipient: 'interface', request, value, index: 0 });
const ours = d => d.vendorId === VID && d.productId === PID;

export class Link {
  static get works() { return 'usb' in navigator; }

  // on: { text(string), change(connected) }
  constructor(on) {
    this.on = on;
    this.port = null; // the USBDevice
    this.heard = '';
    this.quiet = false;
    if (Link.works) navigator.usb.addEventListener('disconnect', e => { if (e.device === this.port) this.closed(); });
  }

  // A board the person already allowed / una placa ya permitida
  async known() { return Link.works ? (await navigator.usb.getDevices()).find(ours) ?? null : null; }

  async open(device) {
    if (this.port) return;
    device ??= await navigator.usb.requestDevice({ filters: [{ vendorId: VID, productId: PID }] });
    await device.open();
    try {
      if (!device.configuration) await device.selectConfiguration(1);
      await device.claimInterface(0);
      await device.controlTransferOut(request(OPEN, KEY));
    } catch (e) {
      await device.close().catch(() => {});
      throw e;
    }
    this.port = device;
    this.read(device);
    this.on.change(true);
  }

  async read(device) {
    const decoder = new TextDecoder();
    try {
      while (this.port === device) {
        const { data, status } = await device.transferIn(1, 64);
        if (status === 'stall') { await device.clearHalt('in', 1); continue; }
        const text = decoder.decode(data, { stream: true }).replace(/\r/g, '');
        this.heard = (this.heard + text).slice(-4000);
        if (!this.quiet && text) this.on.text(text);
      }
    } catch { if (this.port === device) this.closed(); } // unplugged
  }

  write(text) { return this.port.transferOut(1, new TextEncoder().encode(text)); }
  async until(pattern, ms) {
    for (const end = Date.now() + ms; Date.now() < end; await wait(20)) {
      const m = this.heard.match(pattern);
      if (m) return m[0];
    }
    return null;
  }

  // Saves the program in the board and runs it. Returns what went wrong, or null
  async send(code) {
    this.quiet = true;
    try {
      this.heard = '';
      await this.write('\x03');
      if (!await this.until(/mloop> $/, 1500)) {
        await this.write('\x03'); // it had just been plugged in
        if (!await this.until(/mloop> $/, 2500)) return 'deaf';
      }
      this.heard = '';
      await this.write(':edit\n');
      if (!await this.until(/:edit\n/, 1500)) return 'deaf';
      for (let i = 0; i < code.length; i += 512) await this.write(code.slice(i, i + 512));
      await this.write((code.endsWith('\n') ? '' : '\n') + ':end\n');
      const said = await this.until(/Saved|Too long|Empty|Flash error/, 10000);
      if (said !== 'Saved') return { 'Too long': 'long', Empty: 'empty', 'Flash error': 'flash' }[said] ?? 'deaf';
      if (!await this.until(/mloop> $/, 2000)) return 'deaf';
      this.quiet = false;
      await this.write(':run\n');
      return null;
    } finally { this.quiet = false; }
  }
  stop() { return this.write('\x03'); }

  // false: the board has an older MicroLoop, without RP I/O
  async order(name) {
    const done = await this.port.controlTransferOut(request(ORDERS[name])).catch(() => null);
    return done?.status === 'ok';
  }
  // Sends mloop.bin; the board checks it, installs it and reboots.
  // Returns what went wrong, or null. MicroLoop 0.5 or newer
  async update(image, progress) {
    const bytes = new Uint8Array(image), header = new DataView(new ArrayBuffer(8));
    header.setUint32(0, bytes.length, true);
    header.setUint32(4, crc32(bytes), true);
    const answer = () => this.until(/SLU (ready|next|done|error \w+)\n/, 10000);
    this.quiet = true;
    try {
      this.heard = '';
      if (!await this.order('update')) return 'old';
      if (await answer() !== 'SLU ready\n') return 'deaf';
      this.heard = '';
      await this.write8(new Uint8Array(header.buffer));
      if (await answer() !== 'SLU next\n') return 'deaf';
      for (let at = 0; at < bytes.length; at += 4096) {
        this.heard = '';
        await this.write8(bytes.subarray(at, at + 4096));
        if (await answer() !== 'SLU next\n') return 'deaf';
        this.heard = this.heard.replace('SLU next\n', ''); // "done" may follow at once
        progress?.(Math.min(100, Math.round((at + 4096) * 100 / bytes.length)));
        if (at + 4096 >= bytes.length) {
          const end = await answer();
          return end === 'SLU done\n' ? null : 'bad';
        }
      }
      return 'bad';
    } finally { this.quiet = false; }
  }
  // Back to the firmware before the last update. MicroLoop 0.6 or newer
  async rollback() {
    this.quiet = true;
    try {
      this.heard = '';
      if (!await this.order('rollback')) return 'old';
      const said = await this.until(/SLU (done|error \w+)\n/, 20000);
      return said === 'SLU done\n' ? null : said ? 'none' : 'deaf';
    } finally { this.quiet = false; }
  }
  write8(data) { return this.port.transferOut(1, data); }
  async version() {
    const got = await this.port.controlTransferIn(request(INFO), 16).catch(() => null);
    return got?.status === 'ok' ? new TextDecoder().decode(got.data) : null;
  }

  async close() {
    const device = this.port;
    if (!device) return;
    this.port = null;
    await device.controlTransferOut(request(CLOSE)).catch(() => {});
    await device.close().catch(() => {});
    this.on.change(false);
  }
  closed() {
    if (!this.port) return;
    this.port.close().catch(() => {});
    this.port = null;
    this.on.change(false);
  }
}

// ---- Wireless SeriaLink: an HC-05 (BLE), HM-10 or similar on GP0 and GP1 ----
// The board listens only after Ctrl+C and the key set with ":bt on KEY", and
// hands the module back to the program on ":run" or ":bye".
// La placa solo escucha tras Ctrl+C y la clave.

const UART_SERVICE = 0xffe0, UART_CHAR = 0xffe1;

export class AirLink extends Link {
  static get works() { return 'bluetooth' in navigator; }

  constructor(on) {
    super(on);
    this.pipe = null;
    this.key = '';
  }

  async open() {
    if (this.port) return;
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [UART_SERVICE] }, ...['Wireless', 'HC-0', 'BT0', 'MLT-BT', 'HMSoft', 'JDY'].map(namePrefix => ({ namePrefix }))],
      optionalServices: [UART_SERVICE],
    });
    const server = await device.gatt.connect();
    this.pipe = await (await server.getPrimaryService(UART_SERVICE)).getCharacteristic(UART_CHAR);
    const decoder = new TextDecoder();
    this.pipe.addEventListener('characteristicvaluechanged', e => {
      const text = decoder.decode(e.target.value, { stream: true }).replace(/\r/g, '');
      this.heard = (this.heard + text).slice(-4000);
      if (!this.quiet && text) this.on.text(text);
    });
    await this.pipe.startNotifications();
    device.ongattserverdisconnected = () => { if (this.port === device) this.closed(); };
    this.port = device;
    this.on.change(true);
  }

  async write(text) { // 20 bytes at a time, confirmed / de 20 en 20
    const bytes = new TextEncoder().encode(text);
    for (let at = 0; at < bytes.length; at += 20) await this.pipe.writeValueWithResponse(bytes.slice(at, at + 20));
  }

  // The same updater as over USB, asked for on the console. MicroLoop 0.9.3
  async order(name) {
    if (name !== 'update' || !await this.enter()) return false;
    await this.write(':update\n');
    this.quiet = true;
    return true;
  }
  async write8(bytes) {
    for (let at = 0; at < bytes.length; at += 20) await this.pipe.writeValueWithResponse(bytes.slice(at, at + 20));
  }
  // Without a key: the board tells it once its BOOTSEL button is pressed
  async pair() {
    this.quiet = true;
    try {
      this.heard = '';
      await this.write('\x03?pair\n');
      const said = await this.until(/KEY \w+\n/, 40000);
      return said && (this.key = said.slice(4).trim());
    } finally { this.quiet = false; }
  }
  // Gives the key: the program stops and the board listens
  async enter() {
    this.quiet = true;
    try {
      this.heard = '';
      await this.write(`\x03${this.key}\n`);
      if (!await this.until(/mloop> $/, 4000)) return false;
      await wait(300);
      return true;
    } finally { this.quiet = false; }
  }
  async send(code) {
    if (!await this.enter()) return 'key';
    const wrong = await super.send(code);
    if (wrong) await this.write(':bye\n').catch(() => {});
    return wrong;
  }
  async stop() {
    if (await this.enter()) await this.write(':bye\n');
  }

  async close() {
    const device = this.port;
    if (!device) return;
    this.port = null;
    device.gatt.disconnect();
    this.on.change(false);
  }
  closed() {
    if (!this.port) return;
    this.port = null;
    this.on.change(false);
  }
}
