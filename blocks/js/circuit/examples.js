// Circuits to start from. Positions are in pitches; board holes are named like "a5".
// Circuitos para empezar.

import { EXAMPLES } from '../examples.js';

const P = (id, type, x, y, rot = 0, props = {}) => ({ id, type, x, y, rot, props });
const W = (n, a, at, b, bt, color) => ({ id: 'w' + n, a: { p: a, t: at }, b: { p: b, t: bt }, color });
const RED = '#d6332a', BLACK = '#181b20', BLUE = '#1f63d6', GREEN = '#1b7f45', YELLOW = '#f5c518', ORANGE = '#f08a24';
const code = id => EXAMPLES.find(e => e.id === id);
const board = P('bd', 'board', 0, 0);
// The Pico over the gap, USB to the left; its pins are in rows h and c
const pico = P('pi', 'pico', 1, 12, 3);

export const CIRCUITS = [
  {
    id: 'light', es: 'LED con pila', en: 'LED and battery', project: '',
    parts: [board, P('bat', 'bat9', -9, 2), P('r', 'resistor', 4, 7, 0, { ohms: 470 }), P('led', 'led', 8, 6)],
    wires: [W(1, 'bat', '+', 'bd', 'tp1', RED), W(2, 'bat', '-', 'bd', 'tn1', BLACK), W(3, 'bd', 'tp5', 'bd', 'a5', RED), W(4, 'bd', 'e10', 'bd', 'tn14', BLACK)],
  },
  {
    id: 'motor', es: 'Motor con interruptor', en: 'Motor and switch', project: '',
    parts: [board, P('bat', 'aa', -9, 2, 0, { cells: 3 }), P('sw', 'switch', 4, 6), P('m', 'motor', 14, 26)],
    wires: [W(1, 'bat', '+', 'bd', 'tp1', RED), W(2, 'bat', '-', 'bd', 'tn1', BLACK), W(3, 'bd', 'tp6', 'bd', 'a6', RED), W(4, 'bd', 'b7', 'm', '1', ORANGE), W(5, 'm', '2', 'bd', 'tn16', BLACK)],
  },
  {
    id: 'capacitor', es: 'Condensador que se apaga despacio', en: 'Slowly fading capacitor', project: '',
    parts: [board, P('bat', 'bat9', -9, 2), P('b', 'button', 3, 7), P('c', 'capacitor', 11, 6, 0, { uf: 1000 }), P('r', 'resistor', 11, 11, 0, { ohms: 1000 }), P('led', 'led', 17, 12)],
    wires: [W(1, 'bat', '+', 'bd', 'tp1', RED), W(2, 'bat', '-', 'bd', 'tn1', BLACK), W(3, 'bd', 'tp4', 'bd', 'a4', RED), W(4, 'bd', 'c6', 'bd', 'c12', YELLOW), W(5, 'bd', 'e13', 'bd', 'tn13', BLACK), W(6, 'bd', 'd12', 'bd', 'i12', YELLOW), W(7, 'bd', 'j16', 'bd', 'j18', GREEN), W(8, 'bd', 'j19', 'bd', 'bn19', BLACK), W(9, 'bd', 'tn2', 'bd', 'bn2', BLACK)],
  },
  {
    id: 'traffic', es: 'Semáforo con la Pico', en: 'Traffic light with the Pico', project: 'traffic',
    parts: [board, pico,
      P('r1', 'resistor', 22, 7, 1, { ohms: 330 }), P('r2', 'resistor', 25, 7, 1, { ohms: 330 }), P('r3', 'resistor', 28, 7, 1, { ohms: 330 }),
      P('l1', 'led', 22, 6, 0, { color: 'red' }), P('l2', 'led', 25, 6, 0, { color: 'yellow' }), P('l3', 'led', 28, 6, 0, { color: 'green' })],
    wires: [
      W(1, 'bd', 'j17', 'bd', 'j23', RED), W(2, 'bd', 'j20', 'bd', 'j26', YELLOW), W(3, 'bd', 'j21', 'bd', 'j29', GREEN),
      W(4, 'bd', 'e24', 'bd', 'bn24', BLACK), W(5, 'bd', 'e27', 'bd', 'bn27', BLACK), W(6, 'bd', 'e30', 'bd', 'bn30', BLACK),
      W(7, 'bd', 'j4', 'bd', 'bn5', BLACK),
    ],
  },
  {
    id: 'beep', es: 'Semáforo con pitido y la Pico', en: 'Beeping traffic light with the Pico', project: 'beep',
    parts: [board, pico,
      P('r1', 'resistor', 22, 7, 1, { ohms: 330 }), P('r2', 'resistor', 25, 7, 1, { ohms: 330 }), P('r3', 'resistor', 28, 7, 1, { ohms: 330 }),
      P('l1', 'led', 22, 6, 0, { color: 'red' }), P('l2', 'led', 25, 6, 0, { color: 'yellow' }), P('l3', 'led', 28, 6, 0, { color: 'green' }),
      P('r4', 'resistor', 23, 12, 0, { ohms: 1000 }), P('z', 'buzzer', 25, 23)],
    wires: [
      W(1, 'bd', 'j17', 'bd', 'j23', RED), W(2, 'bd', 'j20', 'bd', 'j26', YELLOW), W(3, 'bd', 'j21', 'bd', 'j29', GREEN),
      W(4, 'bd', 'e24', 'bd', 'bn24', BLACK), W(5, 'bd', 'e27', 'bd', 'bn27', BLACK), W(6, 'bd', 'e30', 'bd', 'bn30', BLACK),
      W(7, 'bd', 'j4', 'bd', 'bn5', BLACK),
      W(8, 'bd', 'j18', 'bd', 'j24', BLUE), W(9, 'bd', 'j28', 'z', '+', ORANGE), W(10, 'z', '-', 'bd', 'bn29', BLACK),
    ],
  },
  {
    id: 'abuzzer', es: 'Buzzer activo con transistor y la Pico', en: 'Active buzzer, transistor and the Pico', project: 'abuzzer',
    // Everything in the top half, turned so that no wire crosses another / sin cruces
    parts: [board, pico, P('r', 'resistor', 20, 4, 0, { ohms: 1000 }), P('q', 'npn', 25, 5, 2), P('d', 'diode', 25, 4), P('z', 'abuzzer', 23, -4)],
    wires: [
      W(1, 'bd', 'a2', 'bd', 'tp2', RED), W(2, 'bd', 'a4', 'bd', 'tn4', BLACK), W(3, 'bd', 'a24', 'bd', 'tn24', BLACK),
      W(4, 'bd', 'a30', 'bd', 'tp30', RED), W(5, 'z', '+', 'bd', 'tp23', RED), W(6, 'z', '-', 'bd', 'a26', ORANGE),
    ],
  },
  {
    id: 'notes', es: 'Notas con buzzer pasivo y la Pico', en: 'Notes on a passive buzzer with the Pico', project: 'notes',
    parts: [board, pico, P('r', 'resistor', 20, 4, 0, { ohms: 1000 }), P('z', 'buzzer', 24, -4)],
    wires: [W(1, 'bd', 'a4', 'bd', 'tn4', BLACK), W(2, 'z', '+', 'bd', 'a25', ORANGE), W(3, 'z', '-', 'bd', 'tn27', BLACK)],
  },
  {
    id: 'button', es: 'Botón y luz con la Pico', en: 'Button and light with the Pico', project: 'button',
    parts: [board, pico, P('r', 'resistor', 23, 7, 1, { ohms: 330 }), P('led', 'led', 23, 6), P('b', 'button', 26, 7)],
    wires: [
      W(1, 'bd', 'j17', 'bd', 'j24', RED), W(2, 'bd', 'e25', 'bd', 'bn25', BLACK), W(3, 'bd', 'j21', 'bd', 'j27', GREEN),
      W(4, 'bd', 'h29', 'bd', 'bn29', BLACK), W(5, 'bd', 'bn5', 'bd', 'j4', BLACK),
    ],
  },
  {
    id: 'daylight', es: 'Fotorresistencia y 2 LEDs con la Pico', en: 'Light sensor and 2 LEDs with the Pico', project: 'daylight',
    // The light sensor sits where the button of 'button' was / donde estaba el botón
    parts: [board, pico,
      P('r1', 'resistor', 21, 7, 1, { ohms: 330 }), P('l1', 'led', 21, 6, 0, { color: 'green' }),
      P('r2', 'resistor', 23, 7, 1, { ohms: 330 }), P('l2', 'led', 23, 6, 0, { color: 'red' }),
      P('s', 'ldr', 26, 11)],
    wires: [
      W(1, 'bd', 'j17', 'bd', 'j22', GREEN), W(2, 'bd', 'e23', 'bd', 'bn23', BLACK),
      W(3, 'bd', 'a21', 'bd', 'j24', RED), W(4, 'bd', 'e25', 'bd', 'bn25', BLACK),
      W(5, 'bd', 'j21', 'bd', 'j27', YELLOW), W(6, 'bd', 'j29', 'bd', 'bn29', BLACK),
      W(7, 'bd', 'bn5', 'bd', 'j4', BLACK),
    ],
  },
  {
    id: 'sides', es: '3 botones y 4 LEDs con la Pico', en: '3 buttons and 4 LEDs with the Pico', project: 'sides',
    // Each LED has its resistor across the channel / cada resistencia cruza el canal
    parts: [{ ...board, props: { size: 'long' } }, pico,
      P('r1', 'resistor', 22, 7, 1, { ohms: 1000 }), P('l1', 'led', 22, 6, 0, { color: 'yellow' }),
      P('r2', 'resistor', 25, 7, 1, { ohms: 1000 }), P('l2', 'led', 25, 6, 0, { color: 'yellow' }),
      P('r3', 'resistor', 44, 7, 1, { ohms: 1000 }), P('l3', 'led', 44, 6, 0, { color: 'yellow' }),
      P('r4', 'resistor', 47, 7, 1, { ohms: 1000 }), P('l4', 'led', 47, 6, 0, { color: 'yellow' }),
      P('b1', 'button', 29, 7),
      P('b2', 'button', 34, 7),
      P('b3', 'button', 39, 7)],
    wires: [
      W(1, 'bd', 'j21', 'bd', 'g23', ORANGE),
      W(2, 'bd', 'e24', 'bd', 'bn24', BLACK),
      W(3, 'bd', 'j20', 'bd', 'i26', YELLOW),
      W(4, 'bd', 'e27', 'bd', 'bn27', BLACK),
      W(5, 'bd', 'j18', 'bd', 'h45', ORANGE),
      W(6, 'bd', 'e46', 'bd', 'bn46', BLACK),
      W(7, 'bd', 'j17', 'bd', 'j48', YELLOW),
      W(8, 'bd', 'e49', 'bd', 'bn49', BLACK),
      W(9, 'bd', 'a21', 'bd', 'a30', BLUE),
      W(10, 'bd', 'j32', 'bd', 'bn32', BLACK),
      W(11, 'bd', 'a20', 'bd', 'b35', GREEN),
      W(12, 'bd', 'j37', 'bd', 'bn37', BLACK),
      W(13, 'bd', 'a18', 'bd', 'c40', RED),
      W(14, 'bd', 'j42', 'bd', 'bn42', BLACK),
      W(15, 'bd', 'bn5', 'bd', 'j4', BLACK),
    ],
  },
  {
    id: 'btlcd', es: 'Mensajes del celular en LCD', en: 'Phone messages on an LCD', project: 'btlcd',
    parts: [board, pico, P('lcd', 'lcd', 6, -5), P('bt', 'hc06', 24, -5)],
    wires: [
      W(1, 'lcd', 'gnd', 'pi', 'GND1', BLACK), W(2, 'lcd', 'vcc', 'pi', 'VBUS', RED), W(3, 'lcd', 'sda', 'pi', 'GP2', BLUE), W(4, 'lcd', 'scl', 'pi', 'GP3', YELLOW),
      W(5, 'bt', 'vcc', 'pi', 'VBUS', RED), W(6, 'bt', 'gnd', 'pi', 'GND1', BLACK), W(7, 'bt', 'txd', 'pi', 'GP1', GREEN), W(8, 'bt', 'rxd', 'pi', 'GP0', ORANGE),
    ],
  },
  // Built from its program, like any example / se arma desde su programa
  { id: 'servo', es: 'Servo con perilla y la Pico', en: 'Servo, knob and the Pico', project: 'servo', auto: true },
].map(c => ({ ...c, code: lang => c.project ? code(c.project).code(lang) : '' }));
