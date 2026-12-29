// MicroLoop (mLoop) board for the browser: the real interpreter plus a simulated
// Raspberry Pi Pico. Built with "make web"; blocks/js/worker.js is the other half.
// Placa simulada para el navegador, con el mismo intérprete que la Pico.

#include "mloop.hpp"
#include "mloop_pio_sim.hpp"

using namespace mloop;

// The mLIDE Mac app compiles this file natively and provides print, sync and step
#ifdef __wasm__
#define JS_IMPORT(name) extern "C" __attribute__((import_module("env"), import_name(name)))
#define JS_EXPORT(name) extern "C" __attribute__((export_name(name)))
#else
#define JS_IMPORT(name) extern "C"
#define JS_EXPORT(name) extern "C"
#endif

JS_IMPORT("print") void js_print(const char* s, size_t n);
// Shows the board, waits for the real clock and reads the inputs; 1 = stop
JS_IMPORT("sync") int js_sync(double us);
JS_IMPORT("step") int js_step(uint32_t line); // slow mode, one statement at a time

// ---- C library / librería de C ----

#ifdef __wasm__
extern "C" {
int __cxa_atexit(void (*)(void*), void*, void*) { return 0; } // it never exits
void* memcpy(void* to, const void* from, size_t n) {
    char* a = (char*)to;
    const char* b = (const char*)from;
    while (n--) *a++ = *b++;
    return to;
}
void* memmove(void* to, const void* from, size_t n) {
    char* a = (char*)to;
    const char* b = (const char*)from;
    if (a <= b) return memcpy(to, from, n);
    while (n--) a[n] = b[n];
    return to;
}
void* memset(void* to, int value, size_t n) {
    char* a = (char*)to;
    while (n--) *a++ = (char)value;
    return to;
}
int memcmp(const void* a, const void* b, size_t n) {
    const unsigned char *x = (const unsigned char*)a, *y = (const unsigned char*)b;
    for (; n; --n, ++x, ++y) if (*x != *y) return *x - *y;
    return 0;
}
size_t strlen(const char* s) {
    size_t n = 0;
    while (s[n]) ++n;
    return n;
}
int strcmp(const char* a, const char* b) {
    while (*a && *a == *b) { ++a; ++b; }
    return (unsigned char)*a - (unsigned char)*b;
}
int strncmp(const char* a, const char* b, size_t n) {
    for (; n && *a && *a == *b; --n) { ++a; ++b; }
    return n ? (unsigned char)*a - (unsigned char)*b : 0;
}
char* strcpy(char* to, const char* from) {
    char* p = to;
    while ((*p++ = *from++)) {}
    return to;
}
const char* strchr(const char* s, int c) {
    for (;; ++s) {
        if (*s == (char)c) return s;
        if (!*s) return nullptr;
    }
}
}

#endif // __wasm__

// ---- What the page and the board share / lo que comparten página y placa ----

static constexpr int PINS = MLOOP_PIN_COUNT, LINES = 1024, STRIPS = 4, PIXELS = 256;
enum Func : int32_t { NONE, GPIO, PWM, PIO, I2C, SPI, UART, ADC };
enum { OPEN = 2 }; // nothing connected to the pin / pin al aire

static struct {
    // The page writes / escribe la página
    int32_t outside[PINS]; // 0, 1 or OPEN
    int32_t adc[5];
    int32_t slow;
    // Modules on the circuit: an I2C screen and a phone behind an HC-06
    int32_t device, phone, rx_seq, rx_bus, rx_len, rx[64];
    // The board writes / escribe la placa
    int32_t func[PINS], mode[PINS], level[PINS], hz[PINS], duty[PINS];
    int32_t rises[PINS], high_us[PINS]; // totals: brightness and pitch of any signal
    int32_t time_ms;
    int32_t strip_pin[STRIPS], strip_len[STRIPS], pixels[STRIPS][PIXELS]; // WS2812, 0xRRGGBB
    int32_t lines[LINES]; // when each line last ran, in ms + 1; [0] is the line running now
} s;

// Offsets in 32-bit words, in the order of blocks/js/worker.js
JS_EXPORT("layout") const int32_t* sim_layout() {
#define AT(field) (int32_t)(offsetof(decltype(s), field) / 4)
    static const int32_t table[] = {
        (int32_t)(sizeof(s) / 4), AT(outside), AT(adc), AT(slow), AT(func), AT(mode), AT(level), AT(hz), AT(duty),
        AT(rises), AT(high_us), AT(time_ms), AT(strip_pin), AT(strip_len), AT(pixels), AT(lines),
        AT(device), AT(phone), AT(rx_seq), AT(rx_bus), AT(rx_len), AT(rx),
    };
#undef AT
    return table;
}
JS_EXPORT("shared") int32_t* sim_shared() { return reinterpret_cast<int32_t*>(&s); }

static char g_source[16 * 1024 + 1]; // like the flash of the board
JS_EXPORT("source") char* sim_source() { return g_source; }

static uint64_t g_us, g_synced, g_cycle;
static uint32_t g_mhz, g_out;       // CPU clock, output levels
static uint64_t g_high[PINS], g_since[PINS]; // cycles
static uint8_t g_irq[PINS], g_block[PINS];
static uint8_t g_edge_pin[32], g_edge_kind[32];
static uint32_t g_edge_in, g_edge_out, g_hints;
static uint32_t g_watchdog, g_fed;
static uint8_t g_uart[2][256];
static size_t g_uart_len[2];
static bool g_stop;
static int32_t g_rx_seen;
static PioSim g_pio;

// A line for the console that is not program output: "\1name 12 0x3c\n"
struct Note {
    char text[160];
    size_t n = 0;
    explicit Note(const char* name) {
        text[n++] = '\1';
        while (*name) text[n++] = *name++;
    }
    ~Note() {
        text[n++] = '\n';
        js_print(text, n);
    }
    Note& add(uint32_t v) {
        char tmp[10];
        int k = 0;
        do tmp[k++] = (char)('0' + v % 10); while (v /= 10);
        text[n++] = ' ';
        while (k) text[n++] = tmp[--k];
        return *this;
    }
    Note& bytes(const uint8_t* p, size_t count) {
        for (size_t i = 0; i < count && i < 16; ++i) {
            text[n++] = ' ';
            text[n++] = "0123456789abcdef"[p[i] >> 4];
            text[n++] = "0123456789abcdef"[p[i] & 15];
        }
        if (count > 16) for (const char* c = " ..."; *c;) text[n++] = *c++;
        return *this;
    }
};
static bool hint(uint32_t bit) { // each warning shows once / cada aviso sale una vez
    if (g_hints & bit) return false;
    g_hints |= bit;
    return true;
}

// ---- WS2812 strips: decoded from the signal, like the real lights do ----

static struct { uint32_t shift, count; bool valid; } g_neo[PINS];
static uint32_t g_frame[STRIPS][PIXELS];

static int strip_slot(uint8_t pin) {
    for (int i = 0; i < STRIPS; ++i) if (s.strip_pin[i] == pin) return i;
    for (int i = 0; i < STRIPS; ++i) if (s.strip_pin[i] < 0) { s.strip_pin[i] = pin; return i; }
    return -1;
}
// 50 us without a signal: the lights change / las luces cambian
static void strip_latch(uint8_t pin) {
    auto& neo = g_neo[pin];
    uint32_t leds = neo.count / 24;
    if (neo.valid && leds && neo.count % 24 == 0) {
        int i = strip_slot(pin);
        if (i >= 0) {
            if (leds > PIXELS) leds = PIXELS;
            memcpy(s.pixels[i], g_frame[i], leds * 4);
            if (s.strip_len[i] < (int32_t)leds) s.strip_len[i] = (int32_t)leds;
        }
    }
    neo = {0, 0, true};
}
static void strip_edge(uint8_t pin, bool high, uint64_t cycle) {
    auto& neo = g_neo[pin];
    if (high) {
        if (cycle - g_since[pin] >= 50u * g_mhz) strip_latch(pin);
        return;
    }
    uint32_t ns = (uint32_t)((cycle - g_since[pin]) * 1000 / g_mhz);
    if (ns < 150 || ns > 1300) neo.valid = false;
    if (!neo.valid) return;
    neo.shift = neo.shift << 1 | (ns > 550);
    if (++neo.count % 24 || neo.count > 24u * PIXELS) return;
    int i = strip_slot(pin);
    if (i < 0) return;
    uint32_t v = neo.shift; // green, red, blue
    g_frame[i][neo.count / 24 - 1] = (v >> 8 & 255) << 16 | (v >> 16 & 255) << 8 | (v & 255);
}

// ---- Pins / pines ----

static bool resolve(uint8_t p) {
    int32_t mode = s.mode[p], f = s.func[p];
    if (f == PIO && g_pio.drives(g_block[p], p)) return g_pio.high(g_block[p], p);
    if (f == GPIO) {
        bool out = g_out >> p & 1;
        if (mode == PIN_OUT) return out;
        if (mode == PIN_OPEN_DRAIN && !out) return false;
    }
    if (f == PWM) {
        uint64_t period = 1000000u / (s.hz[p] ? (uint32_t)s.hz[p] : 1u);
        return period ? g_us % period * 65536 < period * (uint64_t)s.duty[p] : s.duty[p] > 32767;
    }
    if (s.outside[p] != OPEN) return s.outside[p];
    return mode == PIN_IN_PULLUP || mode == PIN_OPEN_DRAIN || f == I2C;
}

static void refresh(uint8_t p, uint64_t cycle) {
    bool v = resolve(p);
    if (v == (s.level[p] != 0)) return;
    if (s.func[p] == PIO) strip_edge(p, v, cycle);
    if (v) ++s.rises[p];
    else g_high[p] += cycle - g_since[p];
    g_since[p] = cycle;
    s.level[p] = v;
    uint8_t kind = v ? EDGE_RISE : EDGE_FALL;
    if ((g_irq[p] & kind) && g_edge_in - g_edge_out < 32) {
        g_edge_pin[g_edge_in % 32] = p;
        g_edge_kind[g_edge_in++ % 32] = kind;
    }
}

static void use(uint8_t p, int32_t f) {
    s.func[p] = f;
    refresh(p, g_cycle);
}

static void feed_pads() {
    uint32_t v = 0;
    for (int p = 0; p < PINS; ++p) if (s.level[p]) v |= 1u << p;
    g_pio.pads(v);
}

static void publish() {
    for (int p = 0; p < PINS; ++p) {
        uint64_t high = g_high[p] + (s.level[p] ? g_cycle - g_since[p] : 0);
        s.high_us[p] = (int32_t)(uint32_t)(high / g_mhz);
        if (g_neo[p].count && g_cycle - g_since[p] >= 50u * g_mhz) strip_latch((uint8_t)p);
    }
    s.time_ms = (int32_t)(g_us / 1000);
}

static void sync() {
    publish();
    if (js_sync((double)g_us)) g_stop = true;
    g_synced = g_us;
    if (s.rx_seq != g_rx_seen) { // the phone sent something / llegó algo del celular
        g_rx_seen = s.rx_seq;
        int bus = s.rx_bus & 1;
        for (int i = 0; i < s.rx_len && i < 64 && g_uart_len[bus] < sizeof(g_uart[0]); ++i)
            g_uart[bus][g_uart_len[bus]++] = (uint8_t)s.rx[i];
    }
    for (int p = 0; p < PINS; ++p) if (s.func[p] != PWM) refresh((uint8_t)p, g_cycle);
}

// Time only moves here / el tiempo solo avanza aquí
static void advance(uint32_t us) {
    while (us && !g_stop) {
        uint32_t part = us > 1000 ? 1000 : us;
        us -= part;
        g_us += part;
        g_cycle += (uint64_t)part * g_mhz;
        if (g_pio.busy()) {
            feed_pads();
            g_pio.run(g_cycle, 40000);
        }
        if (g_us - g_synced >= 1000) sync();
    }
    if (g_watchdog && (uint32_t)(g_us / 1000) - g_fed > g_watchdog) {
        g_watchdog = 0;
        Note("watchdog");
        g_stop = true;
    }
}

static Hal web_hal() {
    Hal h;
    h.print = [](const char* text, size_t n) { js_print(text, n); };
    h.should_stop = []() {
        advance(12); // about what a Pico takes / más o menos lo que tarda una Pico
        return g_stop;
    };
    h.trace = [](uint32_t line) {
        if (line < LINES) s.lines[line] = (int32_t)(g_us / 1000) + 1;
        s.lines[0] = (int32_t)line;
        if (!s.slow) return;
        publish();
        if (js_step(line)) g_stop = true;
    };
    h.link_read = [](char*, size_t) -> size_t { return 0; }; // no computer in the simulator
    h.millis = []() { return (uint32_t)(g_us / 1000); };
    h.micros = []() { return (uint32_t)g_us; };
    h.sleep_ms = [](uint32_t ms) { while (ms-- && !g_stop) advance(1000); };
    h.sleep_us = [](uint32_t us) { advance(us); };

    h.pin_mode = [](uint8_t p, uint8_t mode) {
        g_out &= ~(1u << p); // gpio_init(): output level 0
        if (mode == PIN_OPEN_DRAIN) g_out |= 1u << p;
        s.mode[p] = mode;
        use(p, GPIO);
    };
    h.pin_write = [](uint8_t p, bool high) {
        g_out = high ? g_out | 1u << p : g_out & ~(1u << p);
        if (s.func[p] == NONE || s.func[p] == PWM || s.func[p] == ADC) {
            if (s.mode[p] != PIN_OPEN_DRAIN) s.mode[p] = PIN_OUT;
            s.func[p] = GPIO;
        }
        refresh(p, g_cycle);
    };
    h.pin_read = [](uint8_t p) {
        if (s.func[p] == PWM) return resolve(p);
        if (s.func[p] == GPIO && s.mode[p] == PIN_IN && s.outside[p] == OPEN && hint(1)) Note("floating").add(p);
        return s.level[p] != 0;
    };
    h.pin_drive = [](uint8_t, uint8_t) {};
    h.pins_read = []() {
        feed_pads();
        uint32_t v = 0;
        for (int p = 0; p < PINS; ++p) if (s.level[p]) v |= 1u << p;
        return v;
    };
    h.pins_write = [](uint32_t mask, uint32_t v) {
        g_out = (g_out & ~mask) | (v & mask);
        for (int p = 0; p < PINS; ++p) if (mask >> p & 1) refresh((uint8_t)p, g_cycle);
    };
    h.pin_irq = [](uint8_t p, uint8_t edges) { g_irq[p] = edges; };
    h.next_edge = [](uint8_t* pin, uint8_t* edges) {
        if (g_edge_in == g_edge_out) return false;
        *pin = g_edge_pin[g_edge_out % 32];
        *edges = g_edge_kind[g_edge_out++ % 32];
        return true;
    };

    h.pwm = [](uint8_t p, uint32_t hz, uint16_t duty) {
        // Same limits as the board / los mismos límites que la placa
        uint64_t ticks = (uint64_t)g_mhz * 16000000u;
        uint64_t div = (ticks + (uint64_t)hz * 65535 - 1) / ((uint64_t)hz * 65535);
        if (div < 16) div = 16;
        if (div > 255 * 16 + 15 || ticks / (div * hz) < 2) return false;
        // GP0/GP1, GP2/GP3... share one timer: the last frequency wins
        for (uint8_t q = 0; q < PINS; ++q) {
            if (q == p || s.func[q] != PWM || (q >> 1 & 7) != (p >> 1 & 7) || (uint32_t)s.hz[q] == hz) continue;
            s.hz[q] = (int32_t)hz;
            if (hint(2)) Note("pwm_shared").add(q).add(p).add(hz);
        }
        s.hz[p] = (int32_t)hz;
        s.duty[p] = duty;
        s.func[p] = PWM;
        return true;
    };
    h.pwm_off = [](uint8_t p) {
        g_out &= ~(1u << p);
        s.mode[p] = PIN_OUT;
        s.duty[p] = 0;
        use(p, GPIO);
    };
    h.adc = [](uint8_t channel) {
        if (channel < 4) s.func[26 + channel] = ADC;
        return (uint16_t)s.adc[channel];
    };

    h.i2c_open = [](uint8_t bus, uint8_t sda, uint8_t scl, uint32_t hz) {
        use(sda, I2C);
        use(scl, I2C);
        Note("i2c_open").add(bus).add(sda).add(scl).add(hz);
    };
    h.i2c_xfer = [](uint8_t bus, uint8_t addr, const uint8_t* tx, size_t ntx, uint8_t* rx, size_t nrx) {
        advance((uint32_t)(ntx + nrx + 1) * 25);
        if (!ntx && nrx == 1) return s.device && addr == s.device ? 0 : -1; // i2c.scan()
        if (ntx) Note("i2c_write").add(bus).bytes(&addr, 1).bytes(tx, ntx);
        if (nrx && hint(4)) Note("i2c_read").add(bus).bytes(&addr, 1);
        memset(rx, 0, nrx);
        return 0;
    };
    h.spi_open = [](uint8_t bus, uint8_t sck, int8_t mosi, int8_t miso, uint32_t hz, uint8_t) {
        use(sck, SPI);
        if (mosi >= 0) use((uint8_t)mosi, SPI);
        if (miso >= 0) use((uint8_t)miso, SPI);
        Note("spi_open").add(bus).add(sck).add(hz);
    };
    h.spi_xfer = [](uint8_t bus, const uint8_t* tx, uint8_t* rx, size_t n) { // loopback
        Note("spi_write").add(bus).bytes(tx, n);
        memmove(rx, tx, n);
    };
    h.uart_open = [](uint8_t bus, uint8_t tx, uint8_t rx, uint32_t baud) {
        use(tx, UART);
        use(rx, UART);
        Note("uart_open").add(bus).add(tx).add(rx).add(baud);
    };
    h.uart_write = [](uint8_t bus, const uint8_t* p, size_t n) { // loopback without a module
        Note("uart_write").add(bus).bytes(p, n);
        if (s.phone) return;
        for (size_t i = 0; i < n && g_uart_len[bus] < sizeof(g_uart[0]); ++i) g_uart[bus][g_uart_len[bus]++] = p[i];
    };
    h.uart_read = [](uint8_t bus, uint8_t* p, size_t max) {
        size_t n = g_uart_len[bus] < max ? g_uart_len[bus] : max;
        memcpy(p, g_uart[bus], n);
        memmove(g_uart[bus], g_uart[bus] + n, g_uart_len[bus] - n);
        g_uart_len[bus] -= n;
        return n;
    };
    h.uart_ready = [](uint8_t bus) { return g_uart_len[bus]; };

    h.pio_start = [](const PioProgram& p, const PioConfig& c) {
        int sm = g_pio.start(p, c, g_mhz * 1000000);
        if (sm < 0) return sm;
        auto take = [&](int8_t base, int count) {
            for (int i = 0; base >= 0 && i < count; ++i) {
                g_block[base + i] = (uint8_t)(sm / 4);
                g_neo[base + i] = {0, 0, true};
                use((uint8_t)(base + i), PIO);
            }
        };
        take(c.out, c.out_count);
        take(c.set, c.set_count);
        take(c.side, p.side_bits - (p.side_opt ? 1 : 0));
        return sm;
    };
    h.pio_stop = [](uint8_t sm) { g_pio.stop(sm); };
    h.pio_put = [](uint8_t sm, uint32_t v) { return g_pio.put(sm, v); };
    h.pio_get = [](uint8_t sm, uint32_t* v) { return g_pio.get(sm, v); };
    h.pio_ready = [](uint8_t sm) { return g_pio.ready(sm); };
    h.pio_exec = [](uint8_t sm, uint16_t code) { g_pio.exec(sm, code); };

    h.watchdog = [](uint32_t ms) { g_watchdog = ms; g_fed = (uint32_t)(g_us / 1000); };
    h.watchdog_feed = []() { g_fed = (uint32_t)(g_us / 1000); };
    h.reboot = [](bool bootsel) { Note(bootsel ? "bootsel" : "reboot"); g_stop = true; };
    h.clock_hz = []() { return g_mhz * 1000000; };
    h.set_clock_khz = [](uint32_t khz) { g_mhz = khz / 1000; return true; };
    h.chip_id = [](char* out, size_t max) {
        const char* id = "SIMULADOR";
        size_t n = strlen(id) < max ? strlen(id) : max;
        memcpy(out, id, n);
        return n;
    };
    return h;
}

static const Hal g_hal = web_hal();
static Runtime g_rt(g_hal);

static void power_on() {
    memset(s.func, 0, sizeof(s) - offsetof(decltype(s), func)); // keeps what the page wrote
    for (int32_t& m : s.mode) m = -1; // pins wake up with a weak pull-down
    for (int32_t& p : s.strip_pin) p = -1;
    memset(g_high, 0, sizeof(g_high));
    memset(g_since, 0, sizeof(g_since));
    memset(g_irq, 0, sizeof(g_irq));
    memset(g_uart_len, 0, sizeof(g_uart_len));
    memset(g_neo, 0, sizeof(g_neo));
    g_us = g_synced = g_cycle = 0;
    g_mhz = 125;
    g_out = g_edge_in = g_edge_out = g_hints = g_watchdog = 0;
    g_stop = false;
    g_rx_seen = s.rx_seq;
    g_pio.reset([](uint8_t block, uint8_t pin, uint64_t cycle) {
        if (s.func[pin] != PIO || g_block[pin] != block) return;
        refresh(pin, cycle);
        feed_pads();
    });
}

// Something still moves after the last line / algo sigue después de la última línea
static bool busy() {
    if (g_rt.has_events() || g_pio.busy()) return true;
    for (int p = 0; p < PINS; ++p) if (s.func[p] == PWM && s.duty[p]) return true;
    return false;
}

// Runs the program in source() until it ends or the page says stop
JS_EXPORT("run") int sim_run() {
    g_rt.reset();
    power_on();
    sync();
    Error e = g_rt.run(g_source);
    while (e == ERR_NONE && !g_stop && busy()) {
        s.lines[0] = 0; // only waiting for events / solo espera eventos
        advance(1000);
        e = g_rt.poll();
    }
    publish();
    js_sync((double)g_us);
    return g_stop ? ERR_STOPPED : e;
}
JS_EXPORT("error_line") uint32_t sim_error_line() { return g_rt.error_line(); }
JS_EXPORT("error_detail") const char* sim_error_detail() { return g_rt.error_detail(); }
JS_EXPORT("error_name") const char* sim_error_name(int e) { return error_name((Error)e); }

#ifdef __wasm__
extern "C" void __wasm_call_ctors();
#endif
JS_EXPORT("init") void sim_init() {
#ifdef __wasm__
    __wasm_call_ctors();
#endif
    for (int32_t& v : s.outside) v = OPEN;
    s.adc[4] = 876; // 27 °C
    power_on();
}
