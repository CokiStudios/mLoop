// Bare circuits to start a project from, with just the code their parts need.
// Circuitos base para empezar un proyecto, con el código justo para sus piezas.

import { EXAMPLES, LCD, inLang } from './examples.js';

const P = (id, type, x, y, rot = 0, props = {}) => ({ id, type, x, y, rot, props });
const W = (n, a, at, b, bt, color) => ({ id: 'w' + n, a: { p: a, t: at }, b: { p: b, t: bt }, color });
const RED = '#d6332a', BLACK = '#181b20', BLUE = '#1f63d6', GREEN = '#1b7f45', YELLOW = '#f5c518', ORANGE = '#f08a24';
const board = (size = 'full') => P('bd', 'board', 0, 0, 0, { size });
const pico = P('pi', 'pico', 1, 12, 3);
// The long lines on top: − is ground and + is 3.3 V or 5 V. Ground at the bottom too
const power3 = [W(1, 'bd', 'a4', 'bd', 'tn4', BLACK), W(2, 'bd', 'a6', 'bd', 'tp6', RED), W(3, 'bd', 'j4', 'bd', 'bn5', BLACK)];
const power5 = [W(1, 'bd', 'a4', 'bd', 'tn4', BLACK), W(2, 'bd', 'a2', 'bd', 'tp2', RED)];

// Where every wire comes straight down and none crosses / sin cruces
const lcd = P('lcd', 'lcd', 2, -4);
const lcdWires = [W(11, 'lcd', 'gnd', 'bd', 'tn3', BLACK), W(12, 'lcd', 'vcc', 'bd', 'tp4', RED), W(13, 'lcd', 'sda', 'bd', 'j5', BLUE), W(14, 'lcd', 'scl', 'bd', 'j6', YELLOW)];
// Below the board, upside down, with power taken to the bottom lines
const bt = P('bt', 'hc06', 4, 20, 2);
const btWires = [
  W(21, 'bd', 'tp28', 'bd', 'bp28', RED), W(22, 'bd', 'tn30', 'bd', 'bn30', BLACK),
  W(23, 'bt', 'vcc', 'bd', 'bp5', RED), W(24, 'bt', 'gnd', 'bd', 'bn4', BLACK), W(25, 'bt', 'txd', 'bd', 'j3', GREEN), W(26, 'bt', 'rxd', 'bd', 'j2', ORANGE),
];

export const TEMPLATES = [
  { id: 'pico', es: 'Pico sola', en: 'Pico alone', parts: [P('pi', 'pico', 0, 0)], wires: [] },
  { id: 'proto', es: 'Pico y protoboard', en: 'Pico and breadboard', parts: [board(), pico], wires: power3 },
  { id: 'long', es: 'Pico y protoboard grande', en: 'Pico and long breadboard', parts: [board('long'), pico], wires: power3 },
  {
    id: 'lcd', es: 'Pico, protoboard y LCD', en: 'Pico, breadboard and LCD',
    parts: [board(), pico, lcd], wires: [...power5, ...lcdWires],
    text: `${LCD}// «LCD 16x2 I2C: SDA en GP2, SCL en GP3|16x2 I2C LCD: SDA on GP2, SCL on GP3»
i2c.open(1, 2, 3, 100000)
sleep(500)
«iniciar|start»()
«mostrar|show»("«Hola|Hello»")`,
  },
  {
    id: 'bt', es: 'Pico, protoboard y Bluetooth', en: 'Pico, breadboard and Bluetooth',
    parts: [board(), pico, bt], wires: [...power5, ...btWires],
    text: `// «Bluetooth: TXD a GP1, RXD a GP0|Bluetooth: TXD to GP1, RXD to GP0»
uart.open(0, 0, 1, 9600)
let «escrito|typed» = ""

loop {
    let «datos|data» = uart.read(0)
    for i in 0..len(«datos|data») {
        let c = «datos|data»[i]
        if ord(c) == 10 or ord(c) == 13 {
            if len(«escrito|typed») > 0 {
                print("«Llegó: {escrito}|Got: {typed}»")
                uart.write(0, "«Recibido|Received»")
                «escrito|typed» = ""
            }
        } else {
            «escrito|typed» = «escrito|typed» + c
        }
    }
    sleep(20)
}`,
  },
  {
    id: 'btlcd', es: 'Pico, protoboard, LCD y Bluetooth', en: 'Pico, breadboard, LCD and Bluetooth', example: 'btlcd',
    parts: [board(), pico, lcd, bt], wires: [...power5, ...lcdWires, ...btWires],
  },
  {
    id: 'servo', es: 'Pico, protoboard y servo', en: 'Pico, breadboard and servo',
    parts: [board(), pico, P('s', 'servo', 18, -3)],
    wires: [...power5, W(3, 's', 'gnd', 'bd', 'tn19', BLACK), W(4, 's', 'vcc', 'bd', 'tp20', RED), W(5, 's', 'sig', 'bd', 'a21', ORANGE)],
    text: 'servo(16, 90)',
  },
  {
    id: 'battery', es: 'Protoboard y batería, sin Pico', en: 'Breadboard and battery, no Pico',
    parts: [board(), P('bat', 'bat9', -9, 2)], wires: [W(1, 'bat', '+', 'bd', 'tp1', RED), W(2, 'bat', '-', 'bd', 'tn1', BLACK)],
  },
].map(p => ({ ...p, code: lang => p.example ? EXAMPLES.find(e => e.id === p.example).code(lang) : inLang(p.text ?? '', lang) }));
