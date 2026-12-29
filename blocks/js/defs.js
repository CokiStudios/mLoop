// Every block, once: its text in both languages, its arguments and the mloop code.
// The same template writes the code and recognizes it (see convert.js).
// Cada bloque se define una vez; la plantilla sirve para escribir y para leer código.

// Categories follow the resistor color code: number = color = keyboard shortcut
export const CATEGORIES = [
  { n: 0, id: 'pio', es: 'Luces y PIO', en: 'Lights and PIO' },
  { n: 1, id: 'vars', es: 'Variables', en: 'Variables' },
  { n: 2, id: 'fns', es: 'Funciones', en: 'Functions' },
  { n: 3, id: 'control', es: 'Control', en: 'Control' },
  { n: 4, id: 'events', es: 'Eventos', en: 'Events' },
  { n: 5, id: 'math', es: 'Operadores', en: 'Operators' },
  { n: 6, id: 'pins', es: 'Pines', en: 'Pins' },
  { n: 7, id: 'sensors', es: 'Sensores', en: 'Sensors' },
  { n: 8, id: 'buses', es: 'Buses y chip', en: 'Buses and chip' },
  { n: 9, id: 'text', es: 'Texto', en: 'Text' },
];

// ---- Arguments / argumentos ----
// num, str, any, bool, pin, level and color are sockets: a value or another block.
// menu, var, fn and word are fixed fields. body holds a stack of blocks.
const N = d => ({ k: 'num', d: String(d) });
const S = d => ({ k: 'str', d });
const A = d => ({ k: 'any', d: String(d) });
const B = { k: 'bool', d: '' };
const P = (d, role) => ({ k: 'pin', d: String(d), role });
const M = (d, o) => ({ k: 'menu', d, o });
const L = (d, o) => ({ k: 'level', d, o });
const V = (d, list = false) => ({ k: 'var', d, list });
const F = { k: 'fn', d: '' };
const W = d => ({ k: 'word', d });
const C = d => ({ k: 'color', d });
const DO = { k: 'body' };

const ON_OFF = { HIGH: ['encendido', 'on'], LOW: ['apagado', 'off'] };
const BUS = M('0', { 0: ['0', '0'], 1: ['1', '1'] });
const same = list => Object.fromEntries(list.split(' ').map(w => [w, [w, w]]));

// ---- Table / tabla ----
// kind: hat, do (stacks), end (nothing after it), value, bool, pio (inside a PIO program)
// code: template, or { by: menu, option: template }. also: other ways to write it, only read.
// show: presets for the palette; false hides it. lib: needs the NeoPixel library.

const TABLE = [
  // 4 Events / eventos
  ['start', 4, 'hat', 'al empezar', 'when it starts', {}, null],
  ['on_button', 4, 'hat', 'cuando el botón %pin %edge', 'when button %pin %edge',
    { pin: P(15, 'button'), edge: M('FALL', { FALL: ['se presiona', 'is pressed'], RISE: ['se suelta', 'is released'], CHANGE: ['cambia', 'changes'] }) },
    'pin.on($pin, $edge, $fn, 50)'],
  ['on_pin', 4, 'hat', 'cuando el pin %pin %edge', 'when pin %pin %edge',
    { pin: P(14, 'in'), edge: M('RISE', { RISE: ['sube', 'goes high'], FALL: ['baja', 'goes low'], CHANGE: ['cambia', 'changes'] }) },
    'pin.on($pin, $edge, $fn)'],
  ['every', 4, 'hat', 'cada %ms ms', 'every %ms ms', { ms: N(1000) }, 'every($ms, $fn)'],
  ['after', 4, 'do', 'dentro de %ms ms %do', 'after %ms ms %do', { ms: N(500), do: DO }, 'after($ms, $fn)'],
  ['every_call', 4, 'do', 'cada %ms ms llamar a %fn', 'every %ms ms call %fn', { ms: N(1000), fn: F }, 'every($ms, $fn)'],
  ['after_call', 4, 'do', 'dentro de %ms ms llamar a %fn', 'after %ms ms call %fn', { ms: N(500), fn: F }, 'after($ms, $fn)', { show: false }],
  ['on_call', 4, 'do', 'cuando el pin %pin %edge llamar a %fn', 'when pin %pin %edge call %fn',
    { pin: P(14, 'in'), edge: M('RISE', { RISE: ['sube', 'goes high'], FALL: ['baja', 'goes low'], CHANGE: ['cambia', 'changes'] }), fn: F },
    'pin.on($pin, $edge, $fn)', { show: false }],
  ['pin_off', 4, 'do', 'dejar de escuchar el pin %pin', 'stop listening to pin %pin', { pin: P(15, 'in') }, 'pin.off($pin)'],
  ['every_id', 4, 'value', 'temporizador: cada %ms ms llamar a %fn', 'timer: every %ms ms call %fn', { ms: N(1000), fn: F }, 'every($ms, $fn)'],
  ['cancel', 4, 'do', 'parar el temporizador %id', 'stop timer %id', { id: N(1) }, 'cancel($id)'],

  // 3 Control
  ['wait', 3, 'do', 'esperar %n %unit', 'wait %n %unit',
    { n: N(500), unit: M('ms', { ms: ['ms', 'ms'], s: ['segundos', 'seconds'], us: ['µs', 'µs'] }) },
    { by: 'unit', s: 'sleep($n * 1000)', us: 'sleep_us($n)', ms: 'sleep($n)' }, { show: [{}, { n: '1', unit: 's' }] }],
  ['forever', 3, 'do', 'por siempre %do', 'forever %do', { do: DO }, 'loop { $do }'],
  ['repeat', 3, 'do', 'repetir %n veces %do', 'repeat %n times %do', { n: N(10), do: DO }, 'repeat $n { $do }'],
  ['times', 3, 'do', 'repetir %n veces, vuelta %i %do', 'repeat %n times, round %i %do', { n: N(10), i: { k: 'param', d: 'i' }, do: DO }, 'loop ($n) { $do }'],
  ['for', 3, 'do', 'contar con %v de %a %r %b %do', 'count with %v from %a %r %b %do',
    { v: V('n'), a: N(1), r: M('..=', { '..=': ['hasta', 'to'], '..': ['hasta antes de', 'to just before'] }), b: N(10), do: DO },
    { by: 'r', '..=': 'for $v in $a..=$b { $do }', '..': 'for $v in $a..$b { $do }' }],
  ['for_step', 3, 'do', 'contar con %v de %a %r %b, de %s en %s %do', 'count with %v from %a %r %b by %s %do',
    { v: V('n'), a: N(0), r: M('..=', { '..=': ['hasta', 'to'], '..': ['hasta antes de', 'to just before'] }), b: N(255), s: N(5), do: DO },
    { by: 'r', '..=': 'for $v in $a..=$b step $s { $do }', '..': 'for $v in $a..$b step $s { $do }' }],
  ['each', 3, 'do', 'para cada %v en %l %do', 'for each %v in %l %do', { v: V('x'), l: { k: 'any', d: '', list: true }, do: DO }, 'for $v in $l { $do }'],
  ['if', 3, 'do', '', '', {}, null],
  ['if', 3, 'do', '', '', {}, null, { again: { other: true } }],
  ['until', 3, 'do', 'repetir hasta que %c %do', 'repeat until %c %do', { c: B, do: DO }, 'while not $c { $do }'],
  ['while', 3, 'do', 'mientras %c %do', 'while %c %do', { c: B, do: DO }, 'while $c { $do }'],
  ['wait_until', 3, 'do', 'esperar hasta que %c', 'wait until %c', { c: B }, 'while not $c { sleep(1) }', { first: true }],
  ['break', 3, 'end', 'salir del ciclo', 'leave the loop', {}, 'break'],
  ['continue', 3, 'end', 'ir a la siguiente vuelta', 'go to the next round', {}, 'continue'],
  ['try', 3, 'do', 'intentar %do si falla, guardar en %err %fix', 'try %do if it fails, keep it in %err %fix', { do: DO, err: V('error'), fix: DO },
    'try { $do } catch ($err) { $fix }', { also: ['try { $do } catch { $fix }'] }],
  ['throw', 3, 'end', 'fallar con %x', 'fail with %x', { x: A('algo salió mal') }, 'throw $x'],

  // 6 Pins / pines
  ['led', 6, 'do', 'LED de la placa %v', 'board LED %v', { v: L('HIGH', ON_OFF) }, 'led($v)'],
  ['pin_write', 6, 'do', 'pin %pin %v', 'pin %pin %v', { pin: P(15, 'out'), v: L('HIGH', ON_OFF) }, 'pin.write($pin, $v)'],
  ['pin_toggle', 6, 'do', 'invertir pin %pin', 'flip pin %pin', { pin: P('LED', 'out') }, 'pin.toggle($pin)'],
  ['pwm', 6, 'do', 'brillo del pin %pin a %v', 'brightness of pin %pin to %v', { pin: P(15, 'out'), v: N(128) }, 'pwm($pin, $v)'],
  ['servo', 6, 'do', 'girar servo %pin a %deg °', 'turn servo %pin to %deg °', { pin: P(16, 'servo'), deg: N(90) }, 'servo($pin, $deg)'],
  ['tone', 6, 'do', 'tocar %hz Hz en el pin %pin', 'play %hz Hz on pin %pin', { hz: { ...N(440), piano: true }, pin: P(18, 'sound') }, 'tone($pin, $hz)'],
  ['quiet', 6, 'do', 'callar el pin %pin', 'silence pin %pin', { pin: P(18, 'sound') }, 'tone($pin, 0)', { first: true }],
  ['pin_mode', 6, 'do', 'usar pin %pin como %mode', 'use pin %pin as %mode',
    { pin: P(15, 'any'), mode: M('OUT', { OUT: ['salida', 'output'], IN: ['entrada', 'input'], IN_PULLUP: ['entrada con pull-up', 'input with pull-up'], IN_PULLDOWN: ['entrada con pull-down', 'input with pull-down'], OPEN_DRAIN: ['colector abierto', 'open drain'] }) },
    'pin.mode($pin, $mode)'],
  ['pwm_hz', 6, 'do', 'PWM en el pin %pin: %v de 255 a %hz Hz', 'PWM on pin %pin: %v of 255 at %hz Hz', { pin: P(15, 'out'), v: N(128), hz: N(1000) }, 'pwm($pin, $v, $hz)'],
  ['pwm_fine', 6, 'do', 'PWM en el pin %pin: %v de 65535 a %hz Hz', 'PWM on pin %pin: %v of 65535 at %hz Hz', { pin: P(15, 'out'), v: N(32768), hz: N(1000) }, 'pwm.write($pin, $v, $hz)'],
  ['pwm_stop', 6, 'do', 'apagar el PWM del pin %pin', 'stop PWM on pin %pin', { pin: P(15, 'out') }, 'pwm.stop($pin)'],
  ['pin_drive', 6, 'do', 'fuerza del pin %pin: %ma mA', 'strength of pin %pin: %ma mA', { pin: P(15, 'out'), ma: M('8', same('2 4 8 12')) }, 'pin.drive($pin, $ma)'],
  ['pins_write', 6, 'do', 'escribir varios pines: máscara %m, valor %v', 'write several pins: mask %m, value %v', { m: N('0xff'), v: N('0x0f') }, 'pins.write($m, $v)'],

  // 7 Sensors / sensores
  ['button', 7, 'bool', '¿botón %pin presionado?', 'button %pin pressed?', { pin: P(15, 'button') }, 'pin.read($pin) == 0',
    { also: ['pin.read($pin) == LOW', 'not pin.read($pin)'], first: true }],
  ['pin_read', 7, 'value', 'leer pin %pin', 'read pin %pin', { pin: P(14, 'in') }, 'pin.read($pin)'],
  ['adc', 7, 'value', 'valor analógico del pin %pin', 'analog value of pin %pin', { pin: P(26, 'adc') }, 'adc.read($pin)'],
  ['volts', 7, 'value', 'voltaje del pin %pin', 'voltage of pin %pin', { pin: P(26, 'adc') }, 'adc.volts($pin)'],
  ['temp', 7, 'value', 'temperatura del chip', 'chip temperature', {}, 'adc.temp()'],
  ['millis', 7, 'value', 'milisegundos desde el inicio', 'milliseconds since start', {}, 'millis()'],
  ['micros', 7, 'value', 'microsegundos desde el inicio', 'microseconds since start', {}, 'micros()'],
  ['pins_read', 7, 'value', 'todos los pines juntos', 'all pins together', {}, 'pins.read()'],

  // 5 Operators / operadores
  ['arith', 5, 'value', '%a %op %b', '%a %op %b',
    { a: N(1), op: M('+', { '+': ['+', '+'], '-': ['−', '−'], '*': ['×', '×'], '/': ['÷', '÷'], '%': ['resto de ÷', 'remainder of ÷'], '^': ['elevado a', 'to the power of'] }), b: N(1) },
    { by: 'op', '+': '$a + $b', '-': '$a - $b', '*': '$a * $b', '/': '$a / $b', '%': '$a % $b', '^': '$a ^ $b' },
    { show: [{}, { op: '-' }, { op: '*' }, { op: '/' }, { op: '%', a: '10', b: '3' }] }],
  ['compare', 5, 'bool', '%a %op %b', '%a %op %b',
    { a: A(1), op: M('==', { '==': ['=', '='], '!=': ['≠', '≠'], '<': ['<', '<'], '<=': ['≤', '≤'], '>': ['>', '>'], '>=': ['≥', '≥'] }), b: A(1) },
    { by: 'op', '==': '$a == $b', '!=': '$a != $b', '<': '$a < $b', '<=': '$a <= $b', '>': '$a > $b', '>=': '$a >= $b' },
    { show: [{ op: '>' }, { op: '<' }, {}] }],
  ['logic', 5, 'bool', '%a %op %b', '%a %op %b', { a: B, op: M('and', { and: ['y', 'and'], or: ['o', 'or'] }), b: B },
    { by: 'op', and: '$a and $b', or: '$a or $b' }, { show: [{}, { op: 'or' }] }],
  ['not', 5, 'bool', 'no %a', 'not %a', { a: B }, 'not $a'],
  ['yes_no', 5, 'bool', '%v', '%v', { v: M('true', { true: ['verdadero', 'true'], false: ['falso', 'false'] }) }, { by: 'v', true: 'true', false: 'false' }],
  ['random', 5, 'value', 'número al azar de %a a %b', 'random number from %a to %b', { a: N(1), b: N(6) }, 'random($a, $b)'],
  ['map', 5, 'value', 'convertir %v de %a a %b, a escala de %c a %d', 'scale %v from %a - %b to %c - %d', { v: N(0), a: N(0), b: N(4095), c: N(0), d: N(255) }, 'map($v, $a, $b, $c, $d)'],
  ['clamp', 5, 'value', 'limitar %v entre %a y %b', 'limit %v between %a and %b', { v: N(50), a: N(0), b: N(255) }, 'clamp($v, $a, $b)'],
  ['round', 5, 'value', 'redondear %v', 'round %v', { v: N('3.7') }, 'round($v)'],
  ['round_n', 5, 'value', 'redondear %v a %n decimales', 'round %v to %n decimals', { v: N('3.14159'), n: N(2) }, 'round($v, $n)'],
  ['math', 5, 'value', '%f de %x', '%f of %x',
    { f: M('sqrt', { sqrt: ['raíz cuadrada', 'square root'], abs: ['valor absoluto', 'absolute value'], floor: ['entero hacia abajo', 'round down'], ceil: ['entero hacia arriba', 'round up'], sin: ['seno', 'sine'], cos: ['coseno', 'cosine'], tan: ['tangente', 'tangent'], log: ['logaritmo natural', 'natural log'], exp: ['exponencial', 'exponential'] }), x: N(9) },
    { by: 'f', ...Object.fromEntries('sqrt abs floor ceil sin cos tan log exp'.split(' ').map(f => [f, `${f}($x)`])) }],
  ['minmax', 5, 'value', '%f entre %a y %b', '%f of %a and %b', { f: M('max', { max: ['el mayor', 'the larger'], min: ['el menor', 'the smaller'] }), a: N(1), b: N(2) },
    { by: 'f', max: 'max($a, $b)', min: 'min($a, $b)' }],
  ['pick', 5, 'value', 'si %c vale %a, si no %b', 'if %c then %a else %b', { c: B, a: A(1), b: A(0) }, '$c ? $a : $b'],
  ['or_else', 5, 'value', '%a, o si no hay nada %b', '%a, or if empty %b', { a: A(0), b: A(0) }, '$a ?? $b', { show: false }],
  ['pi', 5, 'value', 'π', 'π', {}, 'PI'],
  ['atan2', 5, 'value', 'ángulo hacia x %x, y %y', 'angle to x %x, y %y', { x: N(1), y: N(1) }, 'atan2($y, $x)'],
  ['bits', 5, 'value', '%a %op %b', '%a %op %b',
    { a: N(6), op: M('&', { '&': ['AND de bits', 'bit AND'], '|': ['OR de bits', 'bit OR'], '~': ['XOR de bits', 'bit XOR'], '<<': ['bits a la izquierda', 'bits left'], '>>': ['bits a la derecha', 'bits right'] }), b: N(3) },
    { by: 'op', '&': '$a & $b', '|': '$a | $b', '~': '$a ~ $b', '<<': '$a << $b', '>>': '$a >> $b' }],
  ['bit_not', 5, 'value', 'invertir los bits de %a', 'flip the bits of %a', { a: N(0) }, '~$a'],
  ['nothing', 5, 'value', 'nada', 'nothing', {}, 'nil', { show: false }],

  // 1 Variables
  ['var', 1, 'value', '', '', { v: V('x') }, null, { show: false }],
  ['set', 1, 'do', 'poner %v a %x', 'set %v to %x', { v: V('x'), x: A(0) }, '$v = $x', { show: false }],
  ['add', 1, 'do', 'sumar %x a %v', 'add %x to %v', { x: N(1), v: V('x') }, '$v += $x', { show: false }],
  ['change', 1, 'do', 'cambiar %v %op %x', 'change %v %op %x',
    { v: V('x'), op: M('-=', { '-=': ['−', '−'], '*=': ['×', '×'], '/=': ['÷', '÷'], '%=': ['resto de ÷', 'remainder of ÷'], '^=': ['elevado a', 'to the power of'], '&=': ['AND', 'AND'], '|=': ['OR', 'OR'], '~=': ['XOR', 'XOR'], '<<=': ['<<', '<<'], '>>=': ['>>', '>>'] }), x: N(1) },
    { by: 'op', ...Object.fromEntries('-= *= /= %= ^= &= |= ~= <<= >>='.split(' ').map(op => [op, `$v ${op} $x`])) }, { show: false }],
  ['let', 1, 'do', 'variable local %v = %x', 'local variable %v = %x', { v: V('t'), x: A(0) }, 'let $v = $x', { show: false }],
  ['list', 1, 'value', '', '', {}, null],
  ['list_n', 1, 'value', 'lista de %n veces %x', 'list of %n times %x', { n: N(8), x: A(0) }, 'list($n, $x)'],
  ['range', 1, 'value', 'lista de números de %a hasta antes de %b', 'list of numbers from %a to just before %b', { a: N(0), b: N(10) }, 'range($a, $b)', { also: ['range($b)'], miss: { a: '0' } }],
  ['item', 1, 'value', 'posición %i de %l', 'item %i of %l', { i: N(0), l: { k: 'any', d: '', list: true } }, '$l[$i]'],
  ['set_item', 1, 'do', 'poner la posición %i de %v a %x', 'set item %i of %v to %x', { i: N(0), v: V('lista', true), x: A(0) }, '$v[$i] = $x'],
  ['add_item', 1, 'do', 'sumar %x a la posición %i de %v', 'add %x to item %i of %v', { x: N(1), i: N(0), v: V('lista', true) }, '$v[$i] += $x', { show: false }],
  ['push', 1, 'do', 'agregar %x a %l', 'append %x to %l', { x: A(0), l: { k: 'any', d: '', list: true } }, 'push($l, $x)'],
  ['insert', 1, 'do', 'insertar %x en la posición %i de %l', 'insert %x at item %i of %l', { x: A(0), i: N(0), l: { k: 'any', d: '', list: true } }, 'insert($l, $i, $x)'],
  ['remove', 1, 'do', 'quitar la posición %i de %l', 'remove item %i of %l', { i: N(0), l: { k: 'any', d: '', list: true } }, 'remove($l, $i)'],
  ['take', 1, 'value', 'sacar la posición %i de %l', 'take item %i out of %l', { i: N(0), l: { k: 'any', d: '', list: true } }, 'remove($l, $i)', { show: false }],
  ['clear', 1, 'do', 'vaciar %l', 'empty %l', { l: { k: 'any', d: '', list: true } }, 'clear($l)'],
  ['pop', 1, 'value', 'sacar el último de %l', 'take the last of %l', { l: { k: 'any', d: '', list: true } }, 'pop($l)'],
  ['len', 1, 'value', 'largo de %l', 'length of %l', { l: { k: 'any', d: '', list: true } }, 'len($l)'],
  ['list_fn', 1, 'value', '%f %l', '%f %l',
    { f: M('sum', { sum: ['suma de', 'sum of'], avg: ['promedio de', 'average of'], max: ['el mayor de', 'largest of'], min: ['el menor de', 'smallest of'], sort: ['copia ordenada de', 'sorted copy of'], reverse: ['copia al revés de', 'reversed copy of'] }), l: { k: 'any', d: '', list: true } },
    { by: 'f', ...Object.fromEntries('sum avg max min sort reverse'.split(' ').map(f => [f, `${f}($l)`])) }],
  ['contains', 1, 'bool', '¿%l contiene %x?', 'does %l contain %x?', { l: { k: 'any', d: '', list: true }, x: A(0) }, 'contains($l, $x)'],
  ['index_of', 1, 'value', 'posición de %x en %l', 'position of %x in %l', { x: A(0), l: { k: 'any', d: '', list: true } }, 'index_of($l, $x)'],
  ['slice', 1, 'value', 'parte de %l desde %a hasta antes de %b', 'part of %l from %a to just before %b', { l: { k: 'any', d: '', list: true }, a: N(0), b: N(2) }, 'slice($l, $a, $b)'],
  ['slice_end', 1, 'value', 'parte de %l desde %a', 'part of %l from %a', { l: { k: 'any', d: '', list: true }, a: N(1) }, 'slice($l, $a)', { show: false }],

  // 2 Functions / funciones
  ['fn', 2, 'hat', '', '', { name: W('saludar') }, null],
  ['call', 2, 'do', '', '', { fn: F }, null, { show: false }],
  ['call_value', 2, 'value', '', '', { fn: F }, null, { show: false }],
  ['return', 2, 'end', 'devolver %x', 'return %x', { x: A(0) }, 'return $x'],
  ['leave', 2, 'end', 'terminar la función', 'leave the function', {}, 'return'],
  ['run', 2, 'do', 'ejecutar %x', 'run %x', { x: A(0) }, null, { show: false }],

  // 9 Text / texto
  ['print', 9, 'do', '', '', {}, null],
  ['write', 9, 'do', 'mostrar %x sin bajar de línea', 'show %x without a new line', { x: A('.') }, 'write($x)'],
  ['text', 9, 'value', '“ %s ”', '“ %s ”', { s: S('hola') }, null],
  ['join', 9, 'value', '', '', {}, null],
  ['case', 9, 'value', '%x %f', '%x %f', { x: S('hola'), f: M('upper', { upper: ['en mayúsculas', 'in upper case'], lower: ['en minúsculas', 'in lower case'], trim: ['sin espacios alrededor', 'without outer spaces'] }) },
    { by: 'f', upper: 'upper($x)', lower: 'lower($x)', trim: 'trim($x)' }],
  ['split', 9, 'value', 'separar %x por %by', 'split %x by %by', { x: S('a,b,c'), by: S(',') }, 'split($x, $by)'],
  ['join_list', 9, 'value', 'unir la lista %l con %by', 'join the list %l with %by', { l: { k: 'any', d: '', list: true }, by: S(', ') }, 'join($l, $by)'],
  ['replace', 9, 'value', 'en %x cambiar %a por %b', 'in %x replace %a with %b', { x: S('hola'), a: S('h'), b: S('b') }, 'replace($x, $a, $b)'],
  ['ends', 9, 'bool', '¿%x %f %a?', '%x %f %a?', { x: S('hola'), f: M('starts_with', { starts_with: ['empieza con', 'starts with'], ends_with: ['termina con', 'ends with'] }), a: S('h') },
    { by: 'f', starts_with: 'starts_with($x, $a)', ends_with: 'ends_with($x, $a)' }],
  ['convert', 9, 'value', 'convertir %x a %f', 'convert %x to %f',
    { x: A('42'), f: M('int', { int: ['entero', 'whole number'], float: ['decimal', 'decimal'], str: ['texto', 'text'], hex: ['hexadecimal', 'hexadecimal'], bin: ['binario', 'binary'], chr: ['letra', 'letter'], ord: ['código de letra', 'letter code'], bytes: ['bytes', 'bytes'], type: ['nombre de su tipo', 'name of its type'] }) },
    { by: 'f', ...Object.fromEntries('int float str hex bin chr ord bytes type'.split(' ').map(f => [f, `${f}($x)`])) }],
  ['note', 9, 'do', 'nota %t', 'note %t', { t: { k: 'note', d: 'escribe aquí' } }, null],
  ['code', 9, 'do', 'código %t', 'code %t', { t: { k: 'code', d: 'print("hola")' } }, null],
  ['code_value', 9, 'value', 'código %t', 'code %t', { t: { k: 'code', d: 'millis() / 1000' } }, null],

  // 8 Buses and chip / buses y chip
  ['i2c_open', 8, 'do', 'abrir I2C %bus con SDA %sda, SCL %scl a %hz Hz', 'open I2C %bus with SDA %sda, SCL %scl at %hz Hz',
    { bus: BUS, sda: P(4, 'sda'), scl: P(5, 'scl'), hz: N(400000) }, 'i2c.open($bus, $sda, $scl, $hz)', { also: ['i2c.open($bus, $sda, $scl)'], miss: { hz: '100000' } }],
  ['i2c_scan', 8, 'value', 'dispositivos en I2C %bus', 'devices on I2C %bus', { bus: BUS }, 'i2c.scan($bus)'],
  ['serial_send', 8, 'do', 'SeriaLink: enviar %x', 'SeriaLink: send %x', { x: A('salto') }, 'serialink.send($x)'],
  ['serial_read', 8, 'value', 'SeriaLink: mensaje recibido', 'SeriaLink: received message', {}, 'serialink.read()'],
  ['i2c_write', 8, 'do', 'I2C %bus: enviar %x a %to', 'I2C %bus: send %x to %to', { bus: BUS, x: A(0), to: N('0x3c') }, 'i2c.write($bus, $to, $x)'],
  ['i2c_write_reg', 8, 'do', 'I2C %bus: escribir %x en el registro %reg de %to', 'I2C %bus: write %x to register %reg of %to', { bus: BUS, x: A(0), reg: N(0), to: N('0x3c') }, 'i2c.write_reg($bus, $to, $reg, $x)'],
  ['i2c_read', 8, 'value', 'I2C %bus: leer %n bytes de %to', 'I2C %bus: read %n bytes from %to', { bus: BUS, n: N(1), to: N('0x3c') }, 'i2c.read($bus, $to, $n)'],
  ['i2c_read_reg', 8, 'value', 'I2C %bus: leer %n bytes del registro %reg de %to', 'I2C %bus: read %n bytes from register %reg of %to', { bus: BUS, n: N(1), reg: N(0), to: N('0x3c') }, 'i2c.read_reg($bus, $to, $reg, $n)'],
  ['spi_open', 8, 'do', 'abrir SPI %bus con SCK %sck, MOSI %mosi, MISO %miso a %hz Hz, modo %mode', 'open SPI %bus with SCK %sck, MOSI %mosi, MISO %miso at %hz Hz, mode %mode',
    { bus: BUS, sck: P(18, 'sck'), mosi: P(19, 'mosi'), miso: P(16, 'miso'), hz: N(1000000), mode: M('0', same('0 1 2 3')) }, 'spi.open($bus, $sck, $mosi, $miso, $hz, $mode)',
    { also: ['spi.open($bus, $sck, $mosi, $miso, $hz)', 'spi.open($bus, $sck, $mosi, $miso)'] }],
  ['spi_write', 8, 'do', 'SPI %bus: enviar %x', 'SPI %bus: send %x', { bus: BUS, x: A(0) }, 'spi.write($bus, $x)'],
  ['spi_transfer', 8, 'value', 'SPI %bus: enviar %x y leer', 'SPI %bus: send %x and read', { bus: BUS, x: A(0) }, 'spi.transfer($bus, $x)'],
  ['spi_read', 8, 'value', 'SPI %bus: leer %n bytes', 'SPI %bus: read %n bytes', { bus: BUS, n: N(1) }, 'spi.read($bus, $n)'],
  ['uart_open', 8, 'do', 'abrir UART %bus con TX %tx, RX %rx a %baud baudios', 'open UART %bus with TX %tx, RX %rx at %baud baud',
    { bus: BUS, tx: P(0, 'tx'), rx: P(1, 'rx'), baud: N(9600) }, 'uart.open($bus, $tx, $rx, $baud)', { also: ['uart.open($bus, $tx, $rx)'], miss: { baud: '115200' } }],
  ['uart_write', 8, 'do', 'UART %bus: enviar %x', 'UART %bus: send %x', { bus: BUS, x: A('hola') }, 'uart.write($bus, $x)'],
  ['uart_read', 8, 'value', 'UART %bus: texto recibido', 'UART %bus: received text', { bus: BUS }, 'uart.read($bus)'],
  ['uart_ready', 8, 'value', 'UART %bus: bytes que esperan', 'UART %bus: bytes waiting', { bus: BUS }, 'uart.ready($bus)'],
  ['watchdog', 8, 'do', 'reiniciar la placa si se traba %ms ms', 'restart the board if it hangs for %ms ms', { ms: N(2000) }, 'watchdog($ms)'],
  ['feed', 8, 'do', 'avisar que todo va bien', 'say that all is well', {}, 'watchdog.feed()'],
  ['reboot', 8, 'end', 'reiniciar la placa', 'restart the board', {}, 'reboot()'],
  ['bootsel', 8, 'end', 'reiniciar para instalar firmware', 'restart to install firmware', {}, 'bootsel()'],
  ['cpu_clock', 8, 'do', 'velocidad del chip: %khz kHz', 'chip speed: %khz kHz', { khz: N(133000) }, 'cpu.clock($khz)'],
  ['chip', 8, 'value', '%f', '%f', { f: M('cpu.hz', { 'cpu.hz': ['velocidad del chip', 'chip speed'], 'cpu.id': ['número de serie', 'serial number'], 'mem.free': ['memoria libre', 'free memory'] }) },
    { by: 'f', 'cpu.hz': 'cpu.hz()', 'cpu.id': 'cpu.id()', 'mem.free': 'mem.free()' }],
  ['reg_write', 8, 'do', 'escribir %v en el registro %addr del chip', 'write %v to chip register %addr', { v: N(0), addr: N('0xd0000014') }, 'reg.write($addr, $v)'],
  ['reg_read', 8, 'value', 'registro %addr del chip', 'chip register %addr', { addr: N('0xd0000004') }, 'reg.read($addr)'],

  // 0 NeoPixel lights and PIO / luces y PIO
  ['neo_begin', 0, 'do', 'tira de luces en el pin %pin con %n luces', 'light strip on pin %pin with %n lights', { pin: P(17, 'strip'), n: N(8) }, 'neo_begin($pin, $n)', { lib: true }],
  ['neo_set', 0, 'do', 'luz %i de color %c', 'light %i color %c', { i: N(0), c: C('#ff3b30') }, 'neo[$i] = $c', { lib: true, first: true }],
  ['neo_fill', 0, 'do', 'todas las luces de color %c', 'all lights color %c', { c: C('#0a84ff') }, 'neo = list(len(neo), $c)', { lib: true, first: true }],
  ['neo_show', 0, 'do', 'encender la tira', 'light up the strip', {}, 'neo_show()', { lib: true }],
  ['rgb', 0, 'value', 'color rojo %r verde %g azul %b', 'color red %r green %g blue %b', { r: N(255), g: N(120), b: N(0) }, 'rgb($r, $g, $b)', { lib: true }],
  ['rainbow', 0, 'value', 'color %h del arcoíris', 'rainbow color %h', { h: N(0) }, 'rainbow($h)', { lib: true }],
  ['pio', 0, 'hat', 'programa PIO %name', 'PIO program %name', { name: W('cuadrada') }, null],
  ['pio_set', 0, 'pio', 'set %dest a %n %side %delay', 'set %dest to %n %side %delay', { dest: M('pins', same('pins x y pindirs')), n: W('1') }, 'set $dest, $n'],
  ['pio_out', 0, 'pio', 'out %dest, %n bits %side %delay', 'out %dest, %n bits %side %delay', { dest: M('pins', same('pins x y null pindirs pc isr exec')), n: W('1') }, 'out $dest, $n'],
  ['pio_in', 0, 'pio', 'in %src, %n bits %side %delay', 'in %src, %n bits %side %delay', { src: M('pins', same('pins x y null isr osr')), n: W('1') }, 'in $src, $n'],
  ['pio_mov', 0, 'pio', 'mov %dest de %how %src %side %delay', 'mov %dest from %how %src %side %delay',
    { dest: M('x', same('pins x y exec pc isr osr')), how: M('', { '': ['–', '–'], '!': ['invertido', 'inverted'], '::': ['al revés', 'reversed'] }), src: M('osr', same('pins x y null status isr osr')) }, 'mov $dest, $how$src'],
  ['pio_jmp', 0, 'pio', 'saltar a %to %cond %side %delay', 'jump to %to %cond %side %delay',
    { to: W('inicio'), cond: M('', { '': ['siempre', 'always'], '!x': ['si x es 0', 'if x is 0'], 'x--': ['si x no es 0, y restar 1', 'if x is not 0, then subtract 1'], '!y': ['si y es 0', 'if y is 0'], 'y--': ['si y no es 0, y restar 1', 'if y is not 0, then subtract 1'], 'x!=y': ['si x ≠ y', 'if x ≠ y'], pin: ['si el pin está alto', 'if the pin is high'], '!osre': ['si quedan bits', 'if bits remain'] }) }, 'jmp $cond $to'],
  ['pio_label', 0, 'pio', 'etiqueta %name', 'label %name', { name: W('inicio') }, null],
  ['pio_wait', 0, 'pio', 'esperar %v en %src %n %side %delay', 'wait for %v on %src %n %side %delay', { v: M('1', same('1 0')), src: M('pin', same('pin gpio irq')), n: W('0') }, 'wait $v $src $n'],
  ['pio_pull', 0, 'pio', 'pull %if %block %side %delay', 'pull %if %block %side %delay', { if: M('', { '': ['siempre', 'always'], ifempty: ['si está vacío', 'if empty'] }), block: M('block', { block: ['y esperar', 'and wait'], noblock: ['sin esperar', 'without waiting'] }) }, 'pull $if $block'],
  ['pio_push', 0, 'pio', 'push %if %block %side %delay', 'push %if %block %side %delay', { if: M('', { '': ['siempre', 'always'], iffull: ['si está lleno', 'if full'] }), block: M('block', { block: ['y esperar', 'and wait'], noblock: ['sin esperar', 'without waiting'] }) }, 'push $if $block'],
  ['pio_irq', 0, 'pio', 'irq %how %n %side %delay', 'irq %how %n %side %delay', { how: M('set', { set: ['activar', 'set'], wait: ['activar y esperar', 'set and wait'], clear: ['apagar', 'clear'] }), n: W('0') }, 'irq $how $n'],
  ['pio_nop', 0, 'pio', 'nada %side %delay', 'nothing %side %delay', {}, 'nop'],
  ['pio_wrap', 0, 'pio', '%w', '%w', { w: M('.wrap_target', { '.wrap_target': ['aquí empieza la vuelta', 'the loop starts here'], '.wrap': ['aquí termina la vuelta', 'the loop ends here'] }) }, '$w', { show: [{}, { w: '.wrap' }] }],
  ['pio_side', 0, 'pio', 'usar %n pines laterales %opt', 'use %n side pins %opt', { n: M('1', same('1 2 3 4 5')), opt: M('', { '': ['siempre', 'always'], opt: ['opcionales', 'optional'], pindirs: ['como dirección', 'as directions'] }) }, '.side_set $n $opt'],
  ['pio_note', 0, 'pio', 'nota %t', 'note %t', { t: { k: 'note', d: '' } }, null, { show: false }],
  ['pio_raw', 0, 'pio', '%t', '%t', { t: { k: 'code', d: 'nop' } }, null, { show: false }],
  ['pio_start', 0, 'value', '', '', {}, null],
  ['pio_put', 0, 'do', 'PIO %sm: enviar %x', 'PIO %sm: send %x', { sm: N(0), x: A(0) }, 'pio.put($sm, $x)'],
  ['pio_get', 0, 'value', 'PIO %sm: recibir', 'PIO %sm: receive', { sm: N(0) }, 'pio.get($sm)'],
  ['pio_ready', 0, 'value', 'PIO %sm: datos que esperan', 'PIO %sm: data waiting', { sm: N(0) }, 'pio.ready($sm)'],
  ['pio_exec', 0, 'do', 'PIO %sm: ejecutar %x', 'PIO %sm: run %x', { sm: N(0), x: S('set x, 1') }, 'pio.exec($sm, $x)'],
  ['pio_stop', 0, 'do', 'PIO %sm: parar', 'PIO %sm: stop', { sm: N(0) }, 'pio.stop($sm)'],
];

export const DEFS = new Map();
export const PALETTE = CATEGORIES.map(() => []); // [{ type, preset }]
for (const [type, cat, kind, es, en, args, code, more = {}] of TABLE) {
  if (!DEFS.has(type)) {
    if (kind === 'pio' && es.includes('%side')) {
      args.side = { k: 'side', d: '' };
      args.delay = { k: 'delay', d: '' };
    }
    DEFS.set(type, { type, cat, kind, es, en, args, code, ...more });
  }
  if (more.show === false) continue;
  for (const preset of more.show ?? [{}]) PALETTE[cat].push({ type, args: preset, ...more.again });
}

// Options of pio.start(program, out=2, ...)
export const PIO_OPTIONS = {
  set: ['pin de set', 'set pin'], out: ['pin de out', 'out pin'], side: ['pin lateral', 'side pin'],
  in: ['pin de in', 'in pin'], jmp: ['pin de salto', 'jump pin'], freq: ['frecuencia (Hz)', 'frequency (Hz)'],
  set_count: ['cuántos set', 'how many set'], out_count: ['cuántos out', 'how many out'],
  autopull: ['autopull cada (bits)', 'autopull every (bits)'], autopush: ['autopush cada (bits)', 'autopush every (bits)'],
  out_shift: ['out hacia', 'out shifts'], in_shift: ['in hacia', 'in shifts'], join: ['juntar colas en', 'join queues for'],
};
const PIO_VALUES = {
  out_shift: { left: ['la izquierda', 'left'], right: ['la derecha', 'right'] },
  in_shift: { left: ['la izquierda', 'left'], right: ['la derecha', 'right'] },
  join: { tx: ['enviar', 'sending'], rx: ['recibir', 'receiving'] },
};
const PIO_PINS = new Set(['set', 'out', 'side', 'in', 'jmp']);

// ---- What a block looks like now / cómo es un bloque ahora mismo ----
// Some change with their content: if, print, join, list, calls and pio.start

// { name: spec } of every argument
export function argsOf(b, ctx) {
  const def = DEFS.get(b.type);
  const args = { ...def.args };
  switch (b.type) {
    case 'if':
      for (let i = 0; i <= b.n; i++) {
        args['c' + i] = B;
        args['do' + i] = DO;
      }
      if (b.other) args.other = DO;
      break;
    case 'print': case 'join': case 'list': {
      const d = { print: ['hola'], join: ['hola ', 'mundo'], list: ['1', '2', '3'] }[b.type];
      for (let i = 0; i < count(b); i++) args['a' + i] = A(d[i] ?? '');
      break;
    }
    case 'call': case 'call_value':
      for (let i = 0; i < count(b); i++) args['a' + i] = A(0);
      break;
    case 'fn':
      b.params.forEach((name, i) => { args['p' + i] = { k: 'param', d: name }; });
      break;
    case 'pio_start':
      args.prog = { k: 'prog', d: '' };
      for (let i = 0; i < count(b); i++) {
        args['k' + i] = M(i ? 'freq' : 'set', PIO_OPTIONS);
        const key = b.args?.['k' + i] ?? args['k' + i].d;
        args['a' + i] = PIO_PINS.has(key) ? P(2, 'any') : PIO_VALUES[key]
          ? M(Object.keys(PIO_VALUES[key])[0], PIO_VALUES[key]) : N(key === 'freq' ? 64000 : key.startsWith('auto') ? 32 : 1);
      }
      break;
  }
  return args;
}

const COUNT = { print: 1, join: 2, list: 3, call: 0, call_value: 0, pio_start: 2, if: 0 };
export const count = b => b.n;
export const LIMITS = { print: [1, 8], join: [2, 12], list: [0, 40], pio_start: [0, 13], if: [0, 20] };

// Pieces to draw: text, { arg }, { body }, { button }
export function labelOf(b, lang, ctx) {
  const t = (es, en) => lang === 'es' ? es : en;
  const def = DEFS.get(b.type), out = [];
  const list = n => { for (let i = 0; i < n; i++) out.push({ arg: 'a' + i }); };
  switch (b.type) {
    case 'if':
      for (let i = 0; i <= b.n; i++) {
        out.push(i ? t('si no, si', 'else if') : t('si', 'if'), { arg: 'c' + i }, { body: 'do' + i });
      }
      if (b.other) out.push(t('si no', 'else'), { body: 'other' });
      out.push({ button: 'more' }, { button: 'less' });
      return out;
    case 'print': case 'join': case 'list':
      out.push({ print: t('mostrar', 'show'), join: t('unir', 'join'), list: t('lista', 'list') }[b.type]);
      list(count(b));
      out.push({ button: 'less' }, { button: 'more' });
      return out;
    case 'fn':
      out.push(t('definir', 'define'), { arg: 'name' });
      b.params.forEach((_, i) => out.push({ arg: 'p' + i }));
      out.push({ button: 'params' });
      return out;
    case 'call': case 'call_value': {
      const params = ctx?.fns?.get(b.args.fn)?.params ?? [];
      out.push({ arg: 'fn' });
      for (let i = 0; i < count(b); i++) {
        if (params[i]) out.push(params[i]);
        out.push({ arg: 'a' + i });
      }
      return out;
    }
    case 'var': return [{ arg: 'v' }];
    case 'run': return [t('ejecutar', 'run'), { arg: 'x' }];
    case 'pio_start':
      out.push(t('iniciar PIO', 'start PIO'), { arg: 'prog' });
      for (let i = 0; i < count(b); i++) out.push({ arg: 'k' + i }, { arg: 'a' + i });
      out.push({ button: 'less' }, { button: 'more' });
      return out;
  }
  for (const part of def[lang].split(/(%\w+)/)) {
    if (part[0] === '%') {
      const name = part.slice(1);
      out.push(def.args[name].k === 'body' ? { body: name } : { arg: name });
    } else if (part.trim()) out.push(part.trim());
  }
  return out;
}

export const kindOf = b => DEFS.get(b.type).kind;
export const isSocket = spec => ['num', 'str', 'any', 'bool', 'pin', 'level', 'color'].includes(spec.k);
export const optionText = (spec, value, lang) => spec.o?.[value]?.[lang === 'es' ? 0 : 1] ?? value;

let nextId = 1;
export const newId = () => 'b' + nextId++;
export function keepIds(max) { if (max >= nextId) nextId = max + 1; }

// A new block with its default values / bloque nuevo con sus valores iniciales
export function create(type, args = {}, more = {}) {
  const b = { id: newId(), type, args: {}, subs: {}, bodies: {}, ...more };
  for (const [name, value] of Object.entries(args)) b.args[name] = value;
  return fill(b);
}
// Adds what is missing after a change / completa lo que falte tras un cambio
export function fill(b) {
  if (b.type in COUNT) b.n ??= COUNT[b.type];
  if (b.type === 'if') b.other ??= false;
  if (b.type === 'fn') b.params ??= [];
  const specs = argsOf(b);
  for (const [name, spec] of Object.entries(specs)) {
    if (spec.k === 'body') b.bodies[name] ??= [];
    else if (spec.k === 'param') b.args[name] = spec.d;
    else if (b.args[name] === undefined) b.args[name] = spec.d;
    else if (spec.k === 'menu' && !(b.args[name] in spec.o)) b.args[name] = spec.d;
  }
  return b;
}

// ---- Which pins fit / qué pines sirven ----

export const PINS = [...Array(23).keys(), 25, 26, 27, 28];
export const pinNumber = text => text === 'LED' ? 25 : /^\d+$/.test(text) ? Number(text) : -1;
export function pinFits(role, pin, bus = 0) {
  switch (role) {
    case 'adc': return pin >= 26 && pin <= 28;
    case 'sda': return pin !== 25 && pin % 4 === bus * 2;
    case 'scl': return pin !== 25 && pin % 4 === bus * 2 + 1;
    case 'sck': return pin !== 25 && pin % 4 === 2 && (pin >> 3) % 2 === bus;
    case 'mosi': return pin !== 25 && pin % 4 === 3 && (pin >> 3) % 2 === bus;
    case 'miso': return pin !== 25 && pin % 4 === 0 && (pin >> 3) % 2 === bus;
    case 'tx': return pin !== 25 && pin % 4 === 0 && ((pin + 4) >> 3) % 2 === bus;
    case 'rx': return pin !== 25 && pin % 4 === 1 && ((pin + 4) >> 3) % 2 === bus;
    case 'button': case 'in': case 'servo': case 'sound': case 'strip': return pin !== 25;
  }
  return true;
}
