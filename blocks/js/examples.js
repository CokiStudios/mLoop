// Projects to start from. «español|English» picks the language.
// Proyectos para empezar; los comentarios se vuelven notas entre los bloques.

// Functions to write on a 16x2 I2C screen / funciones para escribir en la pantalla
export const LCD = `fn «mitad|half»(v, rs) {
    let b = v + 8 + rs
    i2c.write(1, 0x27, [b + 4])
    sleep(1)
    i2c.write(1, 0x27, [b])
    sleep(1)
}

fn «mandar|command»(v, rs) {
    «mitad|half»(v - v % 16, rs)
    «mitad|half»(v % 16 * 16, rs)
}

fn «iniciar|start»() {
    «mitad|half»(48, 0)
    sleep(5)
    «mitad|half»(48, 0)
    «mitad|half»(48, 0)
    «mitad|half»(32, 0)
    «mandar|command»(40, 0)
    «mandar|command»(12, 0)
    «mandar|command»(6, 0)
}

// «Reparte el mensaje en las dos líneas de 16 letras|Splits the message over the two 16 letter lines»
fn «mostrar|show»(«texto|message») {
    for i in 0..32 {
        if i == 0 {
            «mandar|command»(128, 0)
        }
        if i == 16 {
            «mandar|command»(192, 0)
        }
        let c = " "
        if i < len(«texto|message») {
            c = «texto|message»[i]
        }
        «mandar|command»(ord(c), 1)
    }
}

`;

const LIST = [
  ['blink', 'Parpadeo', 'Blink', `// «El LED de la placa prende y apaga|The board LED turns on and off»
loop {
    led(HIGH)
    sleep(500)
    led(LOW)
    sleep(500)
}`],
  ['traffic', 'Semáforo', 'Traffic light', `// «Rojo en GP12, amarillo en GP14 y verde en GP15. Va y vuelve|Red on GP12, yellow on GP14 and green on GP15. There and back»
loop {
    pin.write(12, HIGH)
    sleep(3 * 1000)
    pin.write(12, LOW)
    pin.write(14, HIGH)
    sleep(1000)
    pin.write(14, LOW)
    pin.write(15, HIGH)
    sleep(3 * 1000)
    pin.write(15, LOW)
    pin.write(14, HIGH)
    sleep(1000)
    pin.write(14, LOW)
}`],
  ['beep', 'Semáforo con pitido', 'Beeping traffic light', `// «Buzzer pasivo en GP13, con una resistencia de 1 kΩ|Passive buzzer on GP13, with a 1 kΩ resistor»
loop {
    pin.write(12, HIGH)
    sleep(3 * 1000)
    pin.write(12, LOW)
    pin.write(15, HIGH)
    sleep(3 * 1000)
    pin.write(15, LOW)
    repeat 3 {
        pin.write(14, HIGH)
        tone(13, 880)
        sleep(300)
        pin.write(14, LOW)
        tone(13, 0)
        sleep(300)
    }
}`],
  ['abuzzer', 'Buzzer activo con transistor', 'Active buzzer with a transistor', `// «GP16 va a la base del transistor con 1 kΩ. El buzzer toma la fuerza de VBUS|GP16 drives the transistor base through 1 kΩ. The buzzer takes its power from VBUS»
pin.mode(16, OUT)

loop {
    repeat 2 {
        pin.write(16, HIGH)
        sleep(100)
        pin.write(16, LOW)
        sleep(100)
    }
    sleep(1000)
}`],
  ['notes', 'Notas con buzzer pasivo', 'Notes on a passive buzzer', `// «Buzzer pasivo en GP16 con 1 kΩ. El 20 es el volumen, de 0 a 128|Passive buzzer on GP16 with 1 kΩ. The 20 is the volume, 0 to 128»
let notas = [262, 294, 330, 349, 392, 440, 494, 523]

loop {
    for i in 0..len(notas) {
        pwm(16, 20, notas[i])
        sleep(300)
        pwm.stop(16)
        sleep(50)
    }
    sleep(1000)
}`],
  ['serialink', 'Control de juego (SeriaLink)', 'Game controller (SeriaLink)', `// «La Pico avisa cada vez que presionas el botón|The Pico tells the computer about each press»
pin.mode(15, IN_PULLUP)

fn press_15() {
    serialink.send("«salto|jump»")
}

pin.on(15, FALL, press_15, 50)`],
  ['arrows', 'Control de flechas (SeriaLink)', 'Arrow controller (SeriaLink)', `// «Flechas: GP10 arriba, GP11 abajo, GP12 izquierda, GP13 derecha|Arrows: GP10 up, GP11 down, GP12 left, GP13 right»
pin.mode(10, IN_PULLUP)
pin.mode(11, IN_PULLUP)
pin.mode(12, IN_PULLUP)
pin.mode(13, IN_PULLUP)
let up = 1
let down = 1
let left = 1
let right = 1
loop {
    if pin.read(10) == 0 and up == 1 {
        serialink.send("up")
    }
    up = pin.read(10)
    if pin.read(11) == 0 and down == 1 {
        serialink.send("down")
    }
    down = pin.read(11)
    if pin.read(12) == 0 and left == 1 {
        serialink.send("left")
    }
    left = pin.read(12)
    if pin.read(13) == 0 and right == 1 {
        serialink.send("right")
    }
    right = pin.read(13)

    let said = serialink.read()
    if said == "eat" {
        led(HIGH)
        sleep(60)
        led(LOW)
    } else if said == "over" {
        repeat 3 {
            led(HIGH)
            sleep(120)
            led(LOW)
            sleep(120)
        }
    }
    sleep(10)
}`],
  ['button', 'Botón y luz', 'Button and light', `let «veces|count» = 0

fn press_15() {
    «veces|count» += 1
    pin.toggle(12)
    print("«Van {veces}|That makes {count}»")
}

pin.mode(15, IN_PULLUP)
pin.on(15, FALL, press_15, 50)`],
  ['daylight', 'Fotorresistencia y 2 LEDs', 'Light sensor and 2 LEDs', `// «La fotorresistencia va entre GP15 y GND. Con luz prende GP12; a oscuras, GP16|The light sensor goes between GP15 and GND. In light GP12 turns on; in the dark, GP16»
pin.mode(15, IN_PULLUP)
loop {
    if pin.read(15) == 0 {
        pin.write(12, HIGH)
        pin.write(16, LOW)
    } else {
        pin.write(12, LOW)
        pin.write(16, HIGH)
    }
    sleep(100)
}`],
  ['sides', '3 botones y 4 LEDs', '3 buttons and 4 LEDs', `// «Izquierdo en GP16, centro en GP17 y derecho en GP18|Left on GP16, middle on GP17 and right on GP18»
pin.mode(16, IN_PULLUP)
pin.mode(17, IN_PULLUP)
pin.mode(18, IN_PULLUP)
loop {
    let «centro|middle» = pin.read(17) == 0
    let «izq|left» = pin.read(16) == 0 or «centro|middle»
    let «der|right» = pin.read(18) == 0 or «centro|middle»
    pin.write(15, «izq|left»)
    pin.write(14, «izq|left»)
    pin.write(13, «der|right»)
    pin.write(12, «der|right»)
    sleep(10)
}`],
  ['night', 'Luz de noche', 'Night light', `// «Gira la perilla: menos luz afuera, más brillo adentro|Turn the knob: the darker it gets, the brighter the light»
loop {
    let «luz|light» = adc.read(26)
    if «luz|light» < 2000 {
        pwm(15, map(«luz|light», 0, 2000, 255, 0))
    } else {
        pin.write(15, LOW)
    }
    sleep(20)
}`],
  ['servo', 'Servo con perilla', 'Servo and knob', `loop {
    servo(16, map(adc.read(26), 0, 4095, 0, 180))
    sleep(20)
}`],
  ['piano', 'Piano de botones', 'Button piano', `// «Tres botones, tres notas|Three buttons, three notes»
pin.mode(13, IN_PULLUP)
pin.mode(14, IN_PULLUP)
pin.mode(15, IN_PULLUP)
loop {
    if pin.read(13) == 0 {
        tone(18, 262)
    } else if pin.read(14) == 0 {
        tone(18, 330)
    } else if pin.read(15) == 0 {
        tone(18, 392)
    } else {
        tone(18, 0)
    }
    sleep(10)
}`],
  ['reflex', 'Reflejos', 'Reflexes', `// «Presiona en cuanto prenda la luz|Press as soon as the light turns on»
pin.mode(15, IN_PULLUP)
loop {
    print("«Prepárate...|Get ready...»")
    sleep(random(1000, 4000))
    pin.write(12, HIGH)
    let «inicio|start» = millis()
    while not (pin.read(15) == 0) {
        sleep(1)
    }
    print("«Tardaste {millis() - inicio} ms|You took {millis() - start} ms»")
    pin.write(12, LOW)
    sleep(2 * 1000)
}`],
  ['rainbow', 'Arcoíris', 'Rainbow', `neo_begin(17, 8)
let «giro|turn» = 0
loop {
    for n in 0..8 {
        neo[n] = rainbow(«giro|turn» + n * 32)
    }
    neo_show()
    «giro|turn» += 4
    sleep(20)
}`],
  ['thermometer', 'Termómetro', 'Thermometer', `fn every_1000_ms() {
    let «grados|degrees» = round(adc.temp(), 1)
    print("«El chip está a {grados} °C|The chip is at {degrees} °C»")
    if «grados|degrees» > 40 {
        led(HIGH)
    } else {
        led(LOW)
    }
}

every(1000, every_1000_ms)`],
  ['btlcd', 'Mensajes del celular en LCD', 'Phone messages on an LCD', `${LCD}// «LCD 16x2 I2C: SDA en GP2, SCL en GP3. HC-06: TXD a GP1, RXD a GP0|16x2 I2C LCD: SDA on GP2, SCL on GP3. HC-06: TXD to GP1, RXD to GP0»
i2c.open(1, 2, 3, 100000)
uart.open(0, 0, 1, 9600)
sleep(500)
«iniciar|start»()
let «mensaje|text» = "«Esperando cel...|Waiting...»"
let «escrito|typed» = ""
«mostrar|show»(«mensaje|text»)

loop {
    let «datos|data» = uart.read(0)
    for i in 0..len(«datos|data») {
        let c = «datos|data»[i]
        if ord(c) == 10 or ord(c) == 13 {
            if len(«escrito|typed») > 0 {
                «mensaje|text» = «escrito|typed»
                «escrito|typed» = ""
                «mostrar|show»(«mensaje|text»)
                uart.write(0, "«Recibido|Received»")
            }
        } else {
            «escrito|typed» = «escrito|typed» + c
        }
    }
    sleep(20)
}`],
  ['wave', 'Onda con PIO', 'PIO wave', `// «Una onda de 1000 Hz en GP2 que no gasta procesador|A 1000 Hz wave on GP2 that takes no processor time»
pio «cuadrada|square» {
.wrap_target
    set pins, 1 [31]
    set pins, 0 [31]
.wrap
}

let «motor|machine» = pio.start(«cuadrada|square», set=2, freq=64000)
print("«Suena en la máquina {motor}|Running on machine {machine}»")
sleep(5 * 1000)
pio.stop(«motor|machine»)`],
];

export const inLang = (code, lang) => code.replace(/«([^|»]*)\|([^»]*)»/g, lang === 'es' ? '$1' : '$2');

export const EXAMPLES = LIST.map(([id, es, en, code]) => ({
  id, es, en, code: lang => inLang(code, lang),
}));
