// What the I2C screen and the Bluetooth module understand.
// Lo que entienden la pantalla I2C y el módulo Bluetooth.

export const LCD_ADDRESS = 0x27;

// A 16x2 HD44780 behind a PCF8574: bit 0 RS, bit 2 E, bit 3 light, bits 4-7 data
export class Screen {
  constructor() {
    Object.assign(this, { ram: new Array(128).fill(' '), at: 0, four: false, high: null, last: 0, light: false });
  }
  byte(b) {
    this.light = !!(b & 8);
    if (this.last & 4 && !(b & 4)) this.pulse(this.last >> 4, this.last & 1);
    this.last = b;
  }
  pulse(nibble, rs) {
    if (!this.four) return this.take(nibble << 4, rs);
    if (this.high === null) { this.high = nibble; return; }
    const value = this.high << 4 | nibble;
    this.high = null;
    this.take(value, rs);
  }
  take(v, rs) {
    if (rs) { this.ram[this.at] = v >= 32 && v < 127 ? String.fromCharCode(v) : ' '; this.at = (this.at + 1) & 127; }
    else if (v & 0x80) this.at = v & 127;
    else if ((v & 0xe0) === 0x20) { this.four = !(v & 0x10); this.high = null; }
    else if (v === 1) { this.ram.fill(' '); this.at = 0; }
    else if (v === 2 || v === 3) this.at = 0;
  }
  lines() { return [0, 64].map(from => this.ram.slice(from, from + 16).join('')); }
}
