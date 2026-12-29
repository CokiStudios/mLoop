// MicroLoop (mLoop) v0.3 — Looping for microcontrollers, without the game parts.
// Looping para microcontroladores, sin la parte de juegos.
// Fixed memory: no malloc, no exceptions, no RTTI.
//
// Languages: Spanish & English (Coki Studios)

#ifndef MLOOP_HPP
#define MLOOP_HPP

#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "mloop_hal.hpp"
#include "mloop_pio.hpp"
#include "mloop_value.hpp"

#define MLOOP_VERSION "0.9.3"

#ifndef MLOOP_MAX_VARS
#define MLOOP_MAX_VARS 96 // globals + locals of the active functions
#endif

#ifndef MLOOP_NAME_LEN
#define MLOOP_NAME_LEN 24
#endif

#ifndef MLOOP_MAX_FNS
#define MLOOP_MAX_FNS 32
#endif

#ifndef MLOOP_CODE_SIZE
#define MLOOP_CODE_SIZE 8192 // text of every fn / texto de las funciones
#endif

#ifndef MLOOP_MAX_PIO
#define MLOOP_MAX_PIO 8 // pio blocks / bloques pio
#endif

#ifndef MLOOP_MAX_TIMERS
#define MLOOP_MAX_TIMERS 8
#endif

#ifndef MLOOP_MAX_ARGS
#define MLOOP_MAX_ARGS 8
#endif

// Limit for while/loop. 0 = none (devices with Ctrl+C) / sin límite
#ifndef MLOOP_MAX_LOOP_ITERS
#define MLOOP_MAX_LOOP_ITERS 100000
#endif

// Nesting is also limited by the real stack use, in bytes
#ifndef MLOOP_MAX_DEPTH
#define MLOOP_MAX_DEPTH 100
#endif
#ifndef MLOOP_STACK_LIMIT
#define MLOOP_STACK_LIMIT (256 * 1024)
#endif

#define MLOOP_NOINLINE __attribute__((noinline))

namespace mloop {

enum Error : uint8_t {
    ERR_NONE = 0,
    ERR_SYNTAX,
    ERR_VAR_FULL,
    ERR_UNDEFINED,
    ERR_DIV_ZERO,
    ERR_LOOP_LIMIT,
    ERR_UNEXPECTED_EOF,
    ERR_STOPPED,
    ERR_BAD_ARGS,
    ERR_BAD_PIN,
    ERR_NAME_TOO_LONG,
    ERR_TOO_DEEP,
    ERR_TYPE,
    ERR_MEMORY,
    ERR_THROWN,
    ERR_PIO,
    ERR_NO_HARDWARE,
    ERR_BUSY,
    ERR_IO,
    ERR_NOT_OPEN,
};

inline const char* error_name(Error e) {
    static const char* const names[] = {
        "ok", "syntax / sintaxis", "too many variables / demasiadas variables",
        "undefined / no definido", "division by zero / división por cero",
        "loop limit / límite de vueltas", "unexpected end / falta cerrar",
        "stopped / detenido", "bad arguments / argumentos incorrectos",
        "bad pin / pin inválido", "name too long / nombre muy largo",
        "too deeply nested / demasiado anidado", "wrong type / tipo incorrecto",
        "out of memory / sin memoria", "thrown / lanzado",
        "bad PIO code / código PIO inválido", "not available here / no disponible aquí",
        "no free slot / no queda espacio", "no response / sin respuesta",
        "open it first / ábrelo primero",
    };
    return e <= ERR_NOT_OPEN ? names[e] : "?";
}

// One row per function, sorted by name. Arguments:
//   i integer  n number  s text  l list  d bytes (text, list or number)
//   f function  a anything  | the rest is optional  * any amount
#define MLOOP_BUILTINS(X) \
    X("abs", ABS, "n") X("adc.read", ADC_READ, "i") X("adc.temp", ADC_TEMP, "") \
    X("adc.volts", ADC_VOLTS, "i") X("after", AFTER, "if") X("atan2", ATAN2, "nn") \
    X("avg", AVG, "l") X("bin", BIN, "i") X("bootsel", BOOTSEL, "") X("bytes", BYTES, "d") \
    X("cancel", CANCEL, "i") X("ceil", CEIL, "n") X("chr", CHR, "i") X("clamp", CLAMP, "nnn") \
    X("clear", CLEAR, "l") X("contains", CONTAINS, "aa") X("cos", COS, "n") \
    X("cpu.clock", CPU_CLOCK, "i") X("cpu.hz", CPU_HZ, "") X("cpu.id", CPU_ID, "") \
    X("ends_with", ENDS_WITH, "ss") X("every", EVERY, "if") X("exp", EXP, "n") \
    X("float", FLOAT, "a") X("floor", FLOOR, "n") X("hex", HEX, "i") \
    X("i2c.open", I2C_OPEN, "iii|i") X("i2c.read", I2C_READ, "iii") \
    X("i2c.read_reg", I2C_READ_REG, "iiii") X("i2c.scan", I2C_SCAN, "i") \
    X("i2c.write", I2C_WRITE, "iid") X("i2c.write_reg", I2C_WRITE_REG, "iiid") \
    X("index_of", INDEX_OF, "aa") X("insert", INSERT, "lia") X("int", INT, "a") \
    X("join", JOIN, "l|s") X("led", LED, "a") X("len", LEN, "a") X("list", LIST, "i|a") \
    X("log", LOG, "n") X("lower", LOWER, "s") X("map", MAP, "nnnnn") X("max", MAX, "*") \
    X("mem.free", MEM_FREE, "") X("micros", MICROS, "") X("millis", MILLIS, "") \
    X("min", MIN, "*") X("ord", ORD, "s") X("out", PRINT, "*") \
    X("pin.drive", PIN_DRIVE, "ii") X("pin.mode", PIN_MODE, "ii") X("pin.off", PIN_OFF, "i") \
    X("pin.on", PIN_ON, "iif|i") X("pin.read", PIN_READ, "i") X("pin.toggle", PIN_TOGGLE, "i") \
    X("pin.write", PIN_WRITE, "ia") X("pin_mode", PIN_MODE, "ii") X("pin_read", PIN_READ, "i") \
    X("pin_write", PIN_WRITE, "ia") X("pins.read", PINS_READ, "") X("pins.write", PINS_WRITE, "ii") \
    X("pio.exec", PIO_EXEC, "is") X("pio.get", PIO_GET, "i") X("pio.put", PIO_PUT, "ia") \
    X("pio.ready", PIO_READY, "i") X("pio.start", PIO_START, "a") X("pio.stop", PIO_STOP, "i") \
    X("pop", POP, "l") X("pow", POW, "nn") X("print", PRINT, "*") X("println", PRINT, "*") \
    X("push", PUSH, "la") X("pwm", PWM, "ii|i") X("pwm.stop", PWM_STOP, "i") \
    X("pwm.write", PWM_WRITE, "ii|i") X("random", RANDOM, "|ii") X("range", RANGE, "i|ii") \
    X("reboot", REBOOT, "") X("reg.read", REG_READ, "i") X("reg.write", REG_WRITE, "ii") \
    X("remove", REMOVE, "li") X("replace", REPLACE, "sss") X("reverse", REVERSE, "l") \
    X("round", ROUND, "n|i") X("seed", SEED, "i") X("serialink.read", LINK_READ, "") X("serialink.send", PRINT, "*") X("servo", SERVO, "in") X("sin", SIN, "n") \
    X("sleep", SLEEP, "i") X("sleep_ms", SLEEP, "i") X("sleep_us", SLEEP_US, "i") \
    X("slice", SLICE, "ai|i") X("sort", SORT, "l") X("spi.open", SPI_OPEN, "iiii|ii") \
    X("spi.read", SPI_READ, "ii") X("spi.transfer", SPI_TRANSFER, "id") \
    X("spi.write", SPI_WRITE, "id") X("split", SPLIT, "ss") X("sqrt", SQRT, "n") \
    X("starts_with", STARTS_WITH, "ss") X("str", STR, "a") X("sum", SUM, "l") X("tan", TAN, "n") \
    X("tone", TONE, "ii") X("trim", TRIM, "s") X("type", TYPE, "a") X("uart.open", UART_OPEN, "iii|i") \
    X("uart.read", UART_READ, "i") X("uart.ready", UART_READY, "i") X("uart.write", UART_WRITE, "id") \
    X("upper", UPPER, "s") X("watchdog", WATCHDOG, "i") X("watchdog.feed", WATCHDOG_FEED, "") \
    X("write", WRITE, "*")

// Aliases repeat an id, so ids are listed once here / los alias repiten id
enum BuiltinId : uint8_t {
    B_ABS, B_ADC_READ, B_ADC_TEMP, B_ADC_VOLTS, B_AFTER, B_ATAN2, B_AVG, B_BIN, B_BOOTSEL, B_BYTES,
    B_CANCEL, B_CEIL, B_CHR, B_CLAMP, B_CLEAR, B_CONTAINS, B_COS, B_CPU_CLOCK, B_CPU_HZ, B_CPU_ID,
    B_ENDS_WITH, B_EVERY, B_EXP, B_FLOAT, B_FLOOR, B_HEX, B_I2C_OPEN, B_I2C_READ, B_I2C_READ_REG,
    B_I2C_SCAN, B_I2C_WRITE, B_I2C_WRITE_REG, B_INDEX_OF, B_INSERT, B_INT, B_JOIN, B_LED, B_LEN,
    B_LIST, B_LOG, B_LOWER, B_MAP, B_MAX, B_MEM_FREE, B_MICROS, B_MILLIS, B_MIN, B_ORD, B_PRINT,
    B_PIN_DRIVE, B_PIN_MODE, B_PIN_OFF, B_PIN_ON, B_PIN_READ, B_PIN_TOGGLE, B_PIN_WRITE,
    B_PINS_READ, B_PINS_WRITE, B_PIO_EXEC, B_PIO_GET, B_PIO_PUT, B_PIO_READY, B_PIO_START,
    B_PIO_STOP, B_POP, B_POW, B_PUSH, B_PWM, B_PWM_STOP, B_PWM_WRITE, B_RANDOM, B_RANGE, B_REBOOT,
    B_REG_READ, B_REG_WRITE, B_REMOVE, B_REPLACE, B_REVERSE, B_ROUND, B_SEED, B_SERVO, B_SIN,
    B_SLEEP, B_SLEEP_US, B_SLICE, B_SORT, B_SPI_OPEN, B_SPI_READ, B_SPI_TRANSFER, B_SPI_WRITE,
    B_SPLIT, B_SQRT, B_STARTS_WITH, B_STR, B_SUM, B_TAN, B_TONE, B_TRIM, B_TYPE, B_UART_OPEN,
    B_UART_READ, B_UART_READY, B_UART_WRITE, B_UPPER, B_WATCHDOG, B_WATCHDOG_FEED, B_WRITE, B_LINK_READ,
};

struct Builtin {
    const char* name;
    BuiltinId id;
    const char* sig;
};

constexpr Builtin BUILTINS[] = {
#define MLOOP_ROW(name, id, sig) {name, B_##id, sig},
    MLOOP_BUILTINS(MLOOP_ROW)
#undef MLOOP_ROW
};
constexpr int BUILTIN_COUNT = (int)(sizeof(BUILTINS) / sizeof(BUILTINS[0]));

constexpr bool name_less(const char* a, const char* b) {
    while (*a && *a == *b) { ++a; ++b; }
    return (unsigned char)*a < (unsigned char)*b;
}
constexpr bool builtins_sorted() {
    for (int i = 1; i < BUILTIN_COUNT; ++i) {
        if (!name_less(BUILTINS[i - 1].name, BUILTINS[i].name)) return false;
    }
    return true;
}
static_assert(builtins_sorted(), "MLOOP_BUILTINS must be sorted by name");

class Runtime {
public:
    static constexpr uint8_t LED_PIN = 25; // RP2040 onboard LED

    explicit Runtime(const Hal& hal) : hal_(hal) { reset(); }

    void reset() {
        pop_vars(0);
        for (Fn& f : fns_) f.name[0] = '\0';
        for (PioDef& p : pios_) p.name[0] = '\0';
        code_len_ = 0;
        clear_events();
        last_error_ = ERR_NONE;
    }

    Error last_error() const { return last_error_; }

    // Line of the last error (1-based) / línea del último error
    uint32_t error_line() const { return error_line_; }

    // Name or thrown text behind the last error, or "" / detalle del error
    const char* error_detail() const { return detail_; }

    // Prints the value of loose expressions (REPL) / muestra el valor suelto
    void set_echo(bool on) { echo_ = on; }

    Error run(const char* src) {
        if (!src) return ERR_NONE;
        begin();
        src_ = src;
        pos_ = 0;
        line_base_ = 0;
        exec_block(false);
        flow_ = FLOW_NONE;
        ret_ = Value();
        return last_error_;
    }

    // Timers and pin events still active after run() / quedan eventos activos
    bool has_events() const {
        for (const Timer& t : timers_) if (t.fn != NO_FN) return true;
        return pin_events_ > 0;
    }

    // Call it often while idle; an error turns every event off
    Error poll() {
        if (!has_events()) return ERR_NONE;
        begin();
        src_ = "";
        pos_ = 0;
        line_base_ = 0;
        run_events();
        if (last_error_ != ERR_NONE) clear_events();
        return last_error_;
    }

    void clear_events() {
        for (Timer& t : timers_) t.fn = NO_FN;
        for (uint8_t p = 0; p < MLOOP_PIN_COUNT; ++p) {
            if (pin_events_ && pin_fn_[p] != NO_FN && hal_.pin_irq) hal_.pin_irq(p, 0);
            pin_fn_[p] = NO_FN;
        }
        pin_events_ = 0;
    }

    bool get_var(const char* name, int32_t& out) {
        Value* v = find_var(name);
        if (!v || !v->is_num()) return false;
        out = v->to_int();
        return true;
    }

private:
    static constexpr uint8_t NO_FN = 255;
    enum Flow : uint8_t { FLOW_NONE, FLOW_BREAK, FLOW_CONTINUE, FLOW_RETURN };

    struct Var {
        char name[MLOOP_NAME_LEN];
        Value v;
    };
    struct Fn {
        char name[MLOOP_NAME_LEN];
        uint32_t off, len, line;
        uint8_t params;
    };
    struct PioDef {
        char name[MLOOP_NAME_LEN];
        PioProgram program;
    };
    struct Timer {
        uint32_t period, next;
        uint8_t fn;
        bool once;
    };

    const Hal& hal_;
    Var vars_[MLOOP_MAX_VARS];
    uint16_t var_count_ = 0, frame_base_ = 0, globals_ = 0;
    Fn fns_[MLOOP_MAX_FNS] = {};
    char code_[MLOOP_CODE_SIZE];
    uint32_t code_len_ = 0;
    PioDef pios_[MLOOP_MAX_PIO] = {};
    Timer timers_[MLOOP_MAX_TIMERS] = {};
    uint8_t pin_fn_[MLOOP_PIN_COUNT] = {};
    uint8_t pin_edges_[MLOOP_PIN_COUNT] = {};
    uint16_t pin_quiet_[MLOOP_PIN_COUNT] = {}; // debounce in ms / antirrebote
    uint32_t pin_last_[MLOOP_PIN_COUNT] = {};
    uint8_t pin_events_ = 0;
    uint8_t sm_program_[8] = {};
    uint16_t opening_ = 0;
    uint16_t open_ = 0; // bits: i2c 0-1, spi 2-3, uart 4-5, pio 8-15
    uint8_t io_[256];

    const char* src_ = "";
    size_t pos_ = 0;
    uint32_t line_base_ = 0;
    Error last_error_ = ERR_NONE;
    uint32_t error_line_ = 0;
    char detail_[48] = {};
    Value thrown_, ret_;
    const char* stack_base_ = nullptr;
    uint32_t rng_ = 0;
    uint16_t depth_ = 0, call_depth_ = 0;
    uint16_t dry_ = 0;   // >0: parse without side effects
    uint16_t paren_ = 0; // >0: new lines do not end an expression
    Flow flow_ = FLOW_NONE;
    bool in_event_ = false;
    bool no_bar_ = false; // '|' separates patterns in match
    bool echo_ = false;

    // ---- State and errors / estado y errores ----

    void begin() {
        last_error_ = ERR_NONE;
        error_line_ = 0;
        detail_[0] = '\0';
        thrown_ = ret_ = Value();
        depth_ = call_depth_ = dry_ = paren_ = 0;
        frame_base_ = 0;
        flow_ = FLOW_NONE;
        no_bar_ = in_event_ = false;
        stack_base_ = static_cast<const char*>(__builtin_frame_address(0));
    }

    bool ok() const { return last_error_ == ERR_NONE; }

    MLOOP_NOINLINE void fail(Error e, const char* detail = nullptr) {
        if (last_error_ != ERR_NONE) return;
        last_error_ = e;
        error_line_ = line_here();
        detail_[0] = '\0';
        if (detail) set_detail(detail, strlen(detail));
    }

    uint32_t line_here() const {
        uint32_t line = line_base_ + 1;
        for (size_t i = 0; i < pos_ && src_[i]; ++i) if (src_[i] == '\n') ++line;
        return line;
    }

    void set_detail(const char* s, size_t n) {
        if (n >= sizeof(detail_)) n = sizeof(detail_) - 1;
        memcpy(detail_, s, n);
        detail_[n] = '\0';
    }

    bool enter() {
        const char* here = static_cast<const char*>(__builtin_frame_address(0));
        if (depth_ >= MLOOP_MAX_DEPTH || stack_base_ - here > (ptrdiff_t)MLOOP_STACK_LIMIT) {
            fail(ERR_TOO_DEEP);
            return false;
        }
        ++depth_;
        return true;
    }

    void leave() { --depth_; }

    bool stop_requested() {
        if (hal_.should_stop && hal_.should_stop()) fail(ERR_STOPPED);
        return !ok();
    }

    // ---- Reading text / lectura ----

    static bool is_alpha(char c) {
        return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_';
    }
    static bool is_digit(char c) { return c >= '0' && c <= '9'; }
    static bool is_alnum(char c) { return is_alpha(c) || is_digit(c); }

    // Never reads past the end of the text / nunca lee después del final
    char at(size_t n = 0) const {
        const char* p = src_ + pos_;
        while (n && *p) { ++p; --n; }
        return *p;
    }

    void skip_comment() {
        while (src_[pos_] && src_[pos_] != '\n') ++pos_;
    }

    // Spaces, new lines, ';' and comments
    void skip_ws() {
        while (true) {
            char c = at();
            if (c == ' ' || c == '\t' || c == '\r' || c == '\n' || c == ';') ++pos_;
            else if (c == '#' || (c == '/' && at(1) == '/')) skip_comment();
            else return;
        }
    }

    // Same line only, unless inside ( ) or [ ]
    void skip_inline() {
        if (paren_) {
            skip_ws();
            return;
        }
        while (at() == ' ' || at() == '\t' || at() == '\r') ++pos_;
        if (at() == '#' || (at() == '/' && at(1) == '/')) skip_comment();
    }

    bool end_of_stmt() {
        skip_inline();
        char c = at();
        return !c || c == '\n' || c == ';' || c == '}' || c == ')';
    }

    bool match_char(char c) {
        skip_ws();
        if (at() != c) return false;
        ++pos_;
        return true;
    }

    bool expect(char c) {
        if (!ok()) return false;
        if (match_char(c)) return true;
        fail(at() ? ERR_SYNTAX : ERR_UNEXPECTED_EOF);
        return false;
    }

    // "->" or "=>"
    bool eat_arrow() {
        skip_inline();
        if ((at() != '-' && at() != '=') || at(1) != '>') return false;
        pos_ += 2;
        return true;
    }

    bool read_ident(char* out) {
        skip_ws();
        if (!is_alpha(at())) {
            fail(at() ? ERR_SYNTAX : ERR_UNEXPECTED_EOF);
            return false;
        }
        size_t n = 0;
        while (is_alnum(at())) {
            if (n + 1 >= MLOOP_NAME_LEN) {
                fail(ERR_NAME_TOO_LONG);
                return false;
            }
            out[n++] = src_[pos_++];
        }
        out[n] = '\0';
        return true;
    }

    bool at_word(const char* w) const {
        size_t n = strlen(w);
        return strncmp(src_ + pos_, w, n) == 0 && !is_alnum(src_[pos_ + n]);
    }

    bool eat_word(const char* w) {
        skip_inline();
        if (!at_word(w)) return false;
        pos_ += strlen(w);
        return true;
    }

    // At a quote: jump past the text / salta un texto completo
    void skip_string() {
        char q = src_[pos_++];
        while (at() && at() != q) {
            if (at() == '\\' && at(1)) ++pos_;
            ++pos_;
        }
        if (at()) ++pos_;
        else fail(ERR_UNEXPECTED_EOF);
    }

    // Jump past the bracket that closes the one already read
    void skip_to_close(char open = '{', char close = '}') {
        int depth = 1;
        while (depth > 0 && ok()) {
            skip_ws();
            char c = at();
            if (!c) {
                fail(ERR_UNEXPECTED_EOF);
                return;
            }
            if (c == '"' || c == '\'') {
                skip_string();
                continue;
            }
            ++pos_;
            if (c == open) ++depth;
            else if (c == close) --depth;
        }
    }

    void skip_block() {
        if (expect('{')) skip_to_close();
    }

    // ---- Variables ----

    Value* find_var(const char* name) {
        for (int i = var_count_ - 1; i >= frame_base_; --i) {
            if (!strcmp(vars_[i].name, name)) return &vars_[i].v;
        }
        if (call_depth_) {
            for (int i = 0; i < globals_; ++i) {
                if (!strcmp(vars_[i].name, name)) return &vars_[i].v;
            }
        }
        return nullptr;
    }

    // New variable in the current function (or global) / variable nueva
    void declare(const char* name, Value v) {
        if (dry_ || !ok()) return;
        for (int i = frame_base_; i < var_count_; ++i) {
            if (!strcmp(vars_[i].name, name)) {
                vars_[i].v = static_cast<Value&&>(v);
                return;
            }
        }
        if (var_count_ >= MLOOP_MAX_VARS) {
            fail(ERR_VAR_FULL);
            return;
        }
        strcpy(vars_[var_count_].name, name);
        vars_[var_count_++].v = static_cast<Value&&>(v);
    }

    void assign(const char* name, Value v) {
        if (dry_ || !ok()) return;
        Value* var = find_var(name);
        if (var) *var = static_cast<Value&&>(v);
        else declare(name, static_cast<Value&&>(v));
    }

    void pop_vars(uint16_t keep) {
        while (var_count_ > keep) vars_[--var_count_].v = Value();
    }

    static bool constant(const char* name, Value& out) {
        static const struct { const char* name; int32_t v; } table[] = {
            {"HIGH", 1}, {"LOW", 0}, {"IN", PIN_IN}, {"OUT", PIN_OUT},
            {"IN_PULLUP", PIN_IN_PULLUP}, {"IN_PULLDOWN", PIN_IN_PULLDOWN},
            {"OPEN_DRAIN", PIN_OPEN_DRAIN}, {"LED", LED_PIN},
            {"RISE", EDGE_RISE}, {"FALL", EDGE_FALL}, {"CHANGE", EDGE_CHANGE},
        };
        for (const auto& c : table) {
            if (!strcmp(c.name, name)) {
                out = Value::of(c.v);
                return true;
            }
        }
        if (strcmp(name, "PI") && strcmp(name, "math.pi")) return false;
        out = Value::of(3.14159265f);
        return true;
    }

    int find_fn(const char* name) const {
        for (int i = 0; i < MLOOP_MAX_FNS; ++i) {
            if (fns_[i].name[0] && !strcmp(fns_[i].name, name)) return i;
        }
        return -1;
    }

    static const Builtin* find_builtin(const char* name) {
        if (!strncmp(name, "math.", 5)) name += 5;
        int lo = 0, hi = BUILTIN_COUNT - 1;
        while (lo <= hi) {
            int mid = (lo + hi) / 2;
            int c = strcmp(name, BUILTINS[mid].name);
            if (c == 0) return &BUILTINS[mid];
            if (c < 0) hi = mid - 1;
            else lo = mid + 1;
        }
        return nullptr;
    }

    // ---- Text output / salida de texto ----
    // h = text object to grow, or NONE to print / a dónde va el texto

    void put(uint8_t h, const char* s, size_t n) {
        if (!ok() || !n) return;
        if (h == Heap::NONE) {
            if (hal_.print) hal_.print(s, n);
            return;
        }
        uint32_t len = g_heap.len(h);
        if (!g_heap.reserve(h, len + (uint32_t)n)) {
            fail(ERR_MEMORY);
            return;
        }
        memcpy(g_heap.data(h) + len, s, n);
        g_heap.set_len(h, len + (uint32_t)n);
    }

    // Copies in pieces: growing h may move the source text
    void put_text(uint8_t h, uint8_t from) {
        if (h == Heap::NONE) {
            put(h, g_heap.data(from), g_heap.len(from));
            return;
        }
        uint32_t len = g_heap.len(h), n = g_heap.len(from);
        if (!g_heap.reserve(h, len + n)) {
            fail(ERR_MEMORY);
            return;
        }
        memcpy(g_heap.data(h) + len, g_heap.data(from), n);
        g_heap.set_len(h, len + n);
    }

    static size_t format_int(int32_t v, char* out) {
        char tmp[12];
        uint32_t u = v < 0 ? 0u - (uint32_t)v : (uint32_t)v;
        size_t n = 0, len = 0;
        do tmp[n++] = (char)('0' + u % 10); while (u /= 10);
        if (v < 0) out[len++] = '-';
        while (n) out[len++] = tmp[--n];
        return len;
    }

    static size_t format_float(float f, char* out) {
        if (f != f) { memcpy(out, "nan", 3); return 3; }
        size_t len = 0;
        if (f < 0) { out[len++] = '-'; f = -f; }
        if (f > 3.4028234e38f) { memcpy(out + len, "inf", 3); return len + 3; }
        if (f == 0) { out[len++] = '0'; return len; }
        double v = (double)f;
        int e = 0;
        while (v >= 10) { v /= 10; ++e; }
        while (v < 1) { v *= 10; --e; }
        uint32_t m = (uint32_t)(v * 1e6 + 0.5); // 7 digits
        if (m >= 10000000) { m /= 10; ++e; }
        char d[7];
        for (int i = 6; i >= 0; --i, m /= 10) d[i] = (char)('0' + m % 10);
        int digits = 7;
        while (digits > 1 && d[digits - 1] == '0') --digits;
        bool exp = e < -5 || e > 9;
        int whole = exp ? 1 : e + 1; // digits before the point
        if (whole <= 0) {
            out[len++] = '0';
            out[len++] = '.';
            for (int i = whole; i < 0; ++i) out[len++] = '0';
            whole = 0;
        }
        for (int i = 0; i < digits || i < whole; ++i) {
            if (i == whole && i > 0) out[len++] = '.';
            out[len++] = i < digits ? d[i] : '0';
        }
        if (exp) {
            out[len++] = 'e';
            len += format_int(e, out + len);
        }
        return len;
    }

    MLOOP_NOINLINE void put_value(uint8_t h, const Value& v, bool quoted = false) {
        char buf[24];
        switch (v.type()) {
            case T_NIL: put(h, "nil", 3); break;
            case T_BOOL: put(h, v.i() ? "true" : "false", v.i() ? 4 : 5); break;
            case T_INT: put(h, buf, format_int(v.i(), buf)); break;
            case T_FLOAT: put(h, buf, format_float(v.to_float(), buf)); break;
            case T_FN: put(h, "fn ", 3); put(h, fns_[v.i()].name, strlen(fns_[v.i()].name)); break;
            case T_PIO: put(h, "pio ", 4); put(h, pios_[v.i()].name, strlen(pios_[v.i()].name)); break;
            case T_STR:
                if (quoted) put(h, "\"", 1);
                put_text(h, v.h());
                if (quoted) put(h, "\"", 1);
                break;
            default: // lists never hold lists, so this goes one level deep
                put(h, "[", 1);
                for (uint32_t i = 0; i < g_heap.count(v.h()); ++i) {
                    if (i) put(h, ", ", 2);
                    put_value(h, Value(g_heap.slots(v.h())[i]), true);
                }
                put(h, "]", 1);
        }
    }

    Value new_object(uint8_t type, uint32_t cap) {
        uint8_t h = ok() ? g_heap.alloc(type, cap) : Heap::NONE;
        if (h == Heap::NONE) {
            fail(ERR_MEMORY);
            return Value();
        }
        return Value::own(type, h);
    }

    // s must not point into the heap / s no puede vivir en la arena
    Value new_text(const char* s, size_t n) {
        Value v = new_object(T_STR, (uint32_t)n);
        if (ok()) put(v.h(), s, n);
        return v;
    }

    Value sub_text(const Value& from, uint32_t start, uint32_t n) {
        Value v = new_object(T_STR, n);
        if (ok()) {
            memcpy(g_heap.data(v.h()), g_heap.data(from.h()) + start, n);
            g_heap.set_len(v.h(), n);
        }
        return v;
    }

    void list_push(const Value& list, Value v) {
        if (!ok()) return;
        if (v.is_list()) {
            fail(ERR_TYPE);
            return;
        }
        uint32_t len = g_heap.len(list.h());
        if (!g_heap.reserve(list.h(), len + sizeof(Slot))) {
            fail(ERR_MEMORY);
            return;
        }
        g_heap.slots(list.h())[len / sizeof(Slot)] = v.release();
        g_heap.set_len(list.h(), len + sizeof(Slot));
    }

    // ---- Statements / instrucciones ----

    void exec_block(bool braces) {
        if (braces) {
            if (dry_) {
                skip_block();
                return;
            }
            if (!expect('{') || !enter()) return;
        }
        while (ok() && flow_ == FLOW_NONE) {
            if (stop_requested()) break;
            run_events();
            if (!ok()) break;
            skip_ws();
            if (!at()) {
                if (braces) fail(ERR_UNEXPECTED_EOF);
                break;
            }
            if (braces && at() == '}') {
                ++pos_;
                break;
            }
            if (hal_.trace) hal_.trace(line_here());
            exec_stmt();
            if ((flow_ == FLOW_BREAK || flow_ == FLOW_CONTINUE) && braces && ok()) skip_to_close();
        }
        if (braces) leave();
    }

    // "{ ... }", "-> stmt", "=> stmt", "then stmt" or a statement on the same line
    void exec_body(bool run) {
        skip_inline();
        if (!eat_arrow() && !eat_word("then") && (at() == '\n' || !at())) {
            skip_ws();
            if (at() != '{') {
                fail(at() ? ERR_SYNTAX : ERR_UNEXPECTED_EOF);
                return;
            }
        }
        skip_ws();
        if (at() == '{') {
            if (run) exec_block(true);
            else skip_block();
            return;
        }
        if (!run) ++dry_;
        exec_stmt();
        if (!run) --dry_;
    }

    void exec_if() {
        bool done = false;
        while (ok()) {
            if (done) ++dry_;
            bool cond = parse_expr().truthy();
            if (done) --dry_;
            if (!ok()) return;
            exec_body(cond && !done);
            if (!ok() || flow_ == FLOW_RETURN) return;
            if (cond) done = true;
            size_t after = pos_;
            skip_ws();
            if (!at_word("else")) {
                pos_ = after;
                return;
            }
            pos_ += 4;
            if (eat_word("if")) continue;
            exec_body(!done);
            return;
        }
    }

    // Runs the body once; false = leave the loop
    bool run_body(size_t body_pos, uint32_t* iters) {
        if (iters && MLOOP_MAX_LOOP_ITERS > 0 && ++*iters > (uint32_t)MLOOP_MAX_LOOP_ITERS) {
            fail(ERR_LOOP_LIMIT);
            return false;
        }
        pos_ = body_pos;
        exec_body(true);
        if (!ok() || flow_ == FLOW_RETURN) return false;
        bool more = flow_ != FLOW_BREAK;
        flow_ = FLOW_NONE;
        return more && !stop_requested();
    }

    // Body skipped without running it / salta el cuerpo
    bool skip_if_dry() {
        if (dry_) exec_body(false);
        return dry_ || !ok();
    }

    void exec_while() {
        size_t cond_pos = pos_;
        uint32_t iters = 0;
        while (ok()) {
            pos_ = cond_pos;
            bool cond = parse_expr().truthy();
            if (skip_if_dry()) return;
            if (!cond) {
                exec_body(false);
                return;
            }
            if (!run_body(pos_, &iters)) return;
        }
    }

    // loop { }, loop (N) { } (index in i), repeat N { }
    void exec_loop(bool index) {
        skip_ws();
        if (index && at() == '{') {
            size_t body = pos_;
            uint32_t iters = 0;
            if (skip_if_dry()) return;
            while (run_body(body, &iters)) {}
            return;
        }
        Value count = parse_expr();
        if (skip_if_dry()) return;
        if (!count.is_num()) {
            fail(ERR_TYPE);
            return;
        }
        size_t body = pos_;
        int32_t n = count.to_int();
        if (n <= 0) exec_body(false);
        for (int32_t i = 0; i < n; ++i) {
            if (index) declare("i", Value::of(i));
            if (!run_body(body, nullptr)) return;
        }
    }

    // ".." or "..=" after a value / rango
    bool eat_range(bool& inclusive) {
        skip_inline();
        if (at() != '.' || at(1) != '.') return false;
        pos_ += 2;
        inclusive = at() == '=';
        if (inclusive) ++pos_;
        return true;
    }

    MLOOP_NOINLINE void exec_for() {
        char name[MLOOP_NAME_LEN];
        bool parens = match_char('(');
        if (parens) ++paren_;
        if (!read_ident(name)) return;
        if (!eat_word("in")) {
            fail(ERR_SYNTAX);
            return;
        }
        Value from = parse_expr(), to;
        bool inclusive = false, range = eat_range(inclusive);
        int32_t step = 0;
        if (range) {
            to = parse_expr();
            if (eat_word("step")) {
                step = parse_expr().to_int();
                if (!step && !dry_) fail(ERR_BAD_ARGS);
            }
        }
        if (parens) {
            expect(')');
            --paren_;
        }
        if (skip_if_dry()) return;
        size_t body = pos_;
        bool ran = false;
        if (range) {
            if (!from.is_num() || !to.is_num()) {
                fail(ERR_TYPE);
                return;
            }
            int64_t i = from.to_int(), end = to.to_int();
            if (!step) step = end >= i ? 1 : -1;
            if (inclusive) end += step > 0 ? 1 : -1;
            for (; step > 0 ? i < end : i > end; i += step) {
                ran = true;
                declare(name, Value::of((int32_t)i));
                if (!run_body(body, nullptr)) return;
            }
        } else {
            if (!from.is_list() && !from.is_str()) {
                fail(ERR_TYPE);
                return;
            }
            for (int32_t i = 0; i < length(from); ++i) {
                ran = true;
                declare(name, item(from, i));
                if (!run_body(body, nullptr)) return;
            }
        }
        if (!ran && ok()) exec_body(false);
    }

    void exec_match() {
        Value v = parse_expr();
        bool done = false;
        if (!expect('{')) return;
        while (ok()) {
            if (match_char('}')) return;
            if (!at()) {
                fail(ERR_UNEXPECTED_EOF);
                return;
            }
            bool hit = false;
            if (done) ++dry_;
            do {
                skip_ws();
                if (at_word("_")) {
                    ++pos_;
                    hit = true;
                    continue;
                }
                bool saved = no_bar_, inclusive = false;
                no_bar_ = true;
                Value a = parse_expr();
                if (eat_range(inclusive)) {
                    Value b = parse_expr();
                    if (v.is_num() && a.is_num() && b.is_num()) {
                        float x = v.to_float(), hi = b.to_float();
                        if (x >= a.to_float() && (inclusive ? x <= hi : x < hi)) hit = true;
                    }
                } else if (equal(v, a)) {
                    hit = true;
                }
                no_bar_ = saved;
                skip_inline();
            } while (ok() && at() == '|' && ++pos_);
            if (done) --dry_;
            if (!ok()) return;
            if (!eat_arrow()) {
                fail(ERR_SYNTAX);
                return;
            }
            bool run = hit && !done && !dry_;
            exec_body(run);
            if (flow_ == FLOW_RETURN) return;
            if (run) done = true;
            skip_inline();
            if (at() == ',') ++pos_;
        }
    }

    void exec_try() {
        size_t body = pos_;
        uint16_t depth = depth_, paren = paren_, dry = dry_;
        exec_block(true);
        bool caught = false;
        if (!ok()) {
            if (last_error_ == ERR_SYNTAX || last_error_ == ERR_UNEXPECTED_EOF ||
                last_error_ == ERR_STOPPED) return;
            caught = true;
            depth_ = depth;
            paren_ = paren;
            dry_ = dry;
            no_bar_ = false;
        }
        Error e = last_error_;
        last_error_ = ERR_NONE;
        if (caught) {
            pos_ = body;
            skip_block();
        }
        if (flow_ == FLOW_RETURN) return;
        skip_ws();
        if (!at_word("catch")) {
            fail(ERR_SYNTAX);
            return;
        }
        pos_ += 5;
        skip_ws();
        if (at() != '{') {
            char name[MLOOP_NAME_LEN];
            bool parens = match_char('(');
            if (!read_ident(name) || (parens && !expect(')'))) return;
            if (caught) {
                const char* text = error_name(e);
                declare(name, e == ERR_THROWN ? thrown_ : new_text(text, strlen(text)));
            }
        }
        thrown_ = Value();
        if (caught) exec_block(true);
        else skip_block();
    }

    void exec_throw() {
        Value v = parse_expr();
        if (dry_ || !ok()) return;
        fail(ERR_THROWN);
        if (v.is_str()) set_detail(g_heap.data(v.h()), g_heap.len(v.h()));
        else {
            char buf[24];
            size_t n = v.type() == T_FLOAT ? format_float(v.to_float(), buf) : format_int(v.to_int(), buf);
            set_detail(buf, n);
        }
        thrown_ = static_cast<Value&&>(v);
    }

    // fn name(a, b = 2) => expr   |   fn name(a) { ... }
    void exec_fn() {
        char name[MLOOP_NAME_LEN];
        if (!read_ident(name)) return;
        skip_ws();
        size_t start = pos_;
        uint8_t params = 0;
        if (!expect('(')) return;
        ++dry_;
        while (ok() && !match_char(')')) {
            char param[MLOOP_NAME_LEN];
            if (!read_ident(param)) break;
            if (match_char('=')) parse_expr();
            ++params;
            if (!match_char(',') && at() != ')') fail(at() ? ERR_SYNTAX : ERR_UNEXPECTED_EOF);
        }
        skip_ws();
        if (eat_arrow()) parse_expr();
        else skip_block();
        --dry_;
        if (params > MLOOP_MAX_ARGS) fail(ERR_BAD_ARGS);
        if (!ok() || dry_) return;

        uint32_t len = (uint32_t)(pos_ - start);
        int idx = find_fn(name);
        if (idx >= 0) {
            Fn& f = fns_[idx];
            if (f.len == len && !memcmp(code_ + f.off, src_ + start, len)) return;
            if (call_depth_) { // its text may be running right now
                fail(ERR_BUSY, name);
                return;
            }
            uint32_t off = f.off, size = f.len + 1;
            memmove(code_ + off, code_ + off + size, code_len_ - off - size);
            code_len_ -= size;
            for (Fn& o : fns_) if (o.name[0] && o.off > off) o.off -= size;
            f.name[0] = '\0';
        } else {
            for (idx = 0; idx < MLOOP_MAX_FNS && fns_[idx].name[0]; ++idx) {}
        }
        if (idx == MLOOP_MAX_FNS || code_len_ + len + 1 > MLOOP_CODE_SIZE) {
            fail(ERR_MEMORY, name);
            return;
        }
        Fn& f = fns_[idx];
        strcpy(f.name, name);
        f.off = code_len_;
        f.len = len;
        f.params = params;
        f.line = line_base_;
        for (size_t i = 0; i < start; ++i) if (src_[i] == '\n') ++f.line;
        memcpy(code_ + code_len_, src_ + start, len);
        code_[code_len_ + len] = '\0';
        code_len_ += len + 1;
    }

    static bool pio_lookup(void* self, const char* name, int32_t* out) {
        Runtime* rt = static_cast<Runtime*>(self);
        if (rt->get_var(name, *out)) return true;
        Value v;
        if (!constant(name, v) || !v.is_int()) return false;
        *out = v.i();
        return true;
    }

    // pio name { ...PIO instructions... }
    MLOOP_NOINLINE void exec_pio() {
        char name[MLOOP_NAME_LEN];
        if (!read_ident(name) || !expect('{')) return;
        size_t start = pos_;
        skip_to_close();
        if (!ok() || dry_) return;
        size_t end = pos_;
        int idx = -1;
        for (int i = MLOOP_MAX_PIO - 1; i >= 0; --i) {
            if (!strcmp(pios_[i].name, name)) { idx = i; break; }
            if (!pios_[i].name[0]) idx = i;
        }
        if (idx < 0) {
            fail(ERR_BUSY, name);
            return;
        }
        PioAssembler as(src_, start, end - 1, pio_lookup, this);
        PioProgram program;
        if (!as.assemble(program)) {
            pos_ = as.error_pos();
            fail(ERR_PIO, name);
            return;
        }
        strcpy(pios_[idx].name, name);
        pios_[idx].program = program;
    }

    // let [a, b] = list   |   let (a, b) = (1, 2)
    void exec_let_many(char close) {
        size_t names = ++pos_;
        skip_to_close(close == ']' ? '[' : '(', close);
        if (!expect('=')) return;
        skip_ws();
        Value list;
        if (at() == '(') {
            ++pos_;
            list = parse_items(')');
        } else {
            list = parse_expr();
        }
        if (dry_ || !ok()) return;
        if (!list.is_list()) {
            fail(ERR_TYPE);
            return;
        }
        size_t end = pos_;
        pos_ = names;
        char name[MLOOP_NAME_LEN];
        for (int32_t i = 0; ok() && !match_char(close); ++i) {
            if (!read_ident(name)) return;
            declare(name, item(list, i));
            match_char(',');
        }
        pos_ = end;
    }

    // let / mut / val / var / const / set
    void exec_let(bool set) {
        skip_ws();
        if (at() == '[' || at() == '(') {
            exec_let_many(at() == '[' ? ']' : ')');
            return;
        }
        char name[MLOOP_NAME_LEN];
        if (!read_ident(name)) return;
        if (!set || !eat_word("to")) {
            skip_inline();
            if (at() == ':' && at(1) != '=') { // optional type
                char type[MLOOP_NAME_LEN];
                ++pos_;
                if (!read_ident(type)) return;
            }
            skip_inline();
            if (at() == ':') ++pos_;
            if (!expect('=')) return;
        }
        skip_ws();
        Value v = parse_expr();
        if (set) assign(name, static_cast<Value&&>(v));
        else declare(name, static_cast<Value&&>(v));
    }

    // Reads =, :=, +=, -=, ... ; op gets '=' or the operation. 0 = none
    char eat_assign() {
        skip_inline();
        char c = at(), n = at(1);
        if (c == '=' && n != '=' && n != '>') { ++pos_; return '='; }
        if (c == ':' && n == '=') { pos_ += 2; return '='; }
        if (n == '=' && c && strchr("+-*/%&|~^", c)) { pos_ += 2; return c; }
        if ((c == '<' || c == '>') && n == c && at(2) == '=') { pos_ += 3; return c == '<' ? 'l' : 'r'; }
        if ((c == '+' || c == '-') && n == c) { pos_ += 2; return c == '+' ? 'I' : 'D'; }
        return 0;
    }

    // Value to store after the operator / valor que se va a guardar
    Value assigned(char op, const Value& old) {
        if (op == 'I' || op == 'D') return binary(op == 'I' ? '+' : '-', old, Value::of((int32_t)1));
        skip_ws();
        Value v = parse_expr();
        if (op == '=' || dry_ || !ok()) return v;
        return binary(op, old, v);
    }

    // name = v, name[i] = v, name++ ... false = not an assignment
    bool exec_assign(const char* name) {
        size_t start = pos_;
        skip_inline();
        bool index = at() == '[';
        if (index) { // look ahead without running anything
            ++pos_;
            ++dry_;
            ++paren_;
            parse_expr();
            bool closed = match_char(']');
            --paren_;
            --dry_;
            if (!ok()) return true;
            if (!closed) {
                fail(ERR_SYNTAX);
                return true;
            }
        }
        char op = eat_assign();
        if (!op) {
            pos_ = start;
            return false;
        }
        size_t rhs = pos_;
        Value* var = find_var(name);
        if (!index) {
            if (op != '=' && !var && !dry_) {
                fail(ERR_UNDEFINED, name);
                return true;
            }
            assign(name, assigned(op, var ? *var : Value()));
            return true;
        }
        if (!var && !dry_) {
            fail(ERR_UNDEFINED, name);
            return true;
        }
        Value list = var ? *var : Value();
        pos_ = start;
        skip_inline();
        ++pos_;
        ++paren_;
        int32_t i = parse_expr().to_int();
        --paren_;
        pos_ = rhs;
        if (!dry_ && ok()) {
            if (!list.is_list()) fail(ERR_TYPE, name);
            else if (!fix_index(list, i)) fail(ERR_BAD_ARGS, name);
        }
        Value v = assigned(op, dry_ || !ok() ? Value() : item(list, i));
        if (dry_ || !ok()) return true;
        if (v.is_list()) {
            fail(ERR_TYPE, name);
            return true;
        }
        if (!fix_index(list, i)) { // the right side may have shortened it
            fail(ERR_BAD_ARGS, name);
            return true;
        }
        Slot& s = g_heap.slots(list.h())[i];
        Value old = take(s);
        s = v.release();
        return true;
    }

    // After "print" and "(": are these the call's own parentheses?
    bool own_parens() {
        size_t start = pos_;
        ++pos_;
        skip_to_close('(', ')');
        while (at() == ' ' || at() == '\t') ++pos_;
        char c = at();
        bool more = (c && strchr("+-*%^?|&<>=!~.[,", c)) || (c == '/' && at(1) != '/') ||
                    at_word("and") || at_word("or");
        pos_ = start;
        return !more;
    }

    void exec_print(const char* name) {
        Value args[MLOOP_MAX_ARGS];
        uint8_t argc = 0;
        while (!end_of_stmt() && ok()) {
            if (argc == MLOOP_MAX_ARGS) {
                fail(ERR_BAD_ARGS, name);
                return;
            }
            args[argc++] = parse_expr();
            skip_inline();
            if (at() != ',') break;
            ++pos_;
            skip_ws();
        }
        if (!dry_ && ok()) builtin(*find_builtin(name), args, argc);
    }

    void exec_stmt() {
        if (is_alpha(at())) {
            size_t start = pos_;
            char id[MLOOP_NAME_LEN];
            if (!read_ident(id)) return;
            switch (id[0]) {
                case 'b':
                    if (!strcmp(id, "break")) { if (!dry_) flow_ = FLOW_BREAK; return; }
                    break;
                case 'c':
                    if (!strcmp(id, "continue")) { if (!dry_) flow_ = FLOW_CONTINUE; return; }
                    if (!strcmp(id, "const")) return exec_let(false);
                    break;
                case 'f':
                    if (!strcmp(id, "fn")) return exec_fn();
                    if (!strcmp(id, "for")) return exec_for();
                    break;
                case 'i':
                    if (!strcmp(id, "if")) return exec_if();
                    break;
                case 'l':
                    if (!strcmp(id, "let")) return exec_let(false);
                    if (!strcmp(id, "loop")) return exec_loop(true);
                    break;
                case 'm':
                    if (!strcmp(id, "mut")) return exec_let(false);
                    if (!strcmp(id, "match")) return exec_match();
                    break;
                case 'r':
                    if (!strcmp(id, "return")) {
                        Value v;
                        if (!end_of_stmt()) v = parse_expr();
                        if (dry_ || !ok()) return;
                        ret_ = static_cast<Value&&>(v);
                        flow_ = FLOW_RETURN;
                        return;
                    }
                    if (!strcmp(id, "repeat")) return exec_loop(false);
                    break;
                case 's':
                    if (!strcmp(id, "set")) {
                        skip_inline();
                        if (is_alpha(at())) return exec_let(true);
                    }
                    break;
                case 't':
                    if (!strcmp(id, "try")) return exec_try();
                    if (!strcmp(id, "throw")) return exec_throw();
                    break;
                case 'v':
                    if (!strcmp(id, "val") || !strcmp(id, "var")) {
                        skip_inline();
                        if (is_alpha(at()) || at() == '[' || at() == '(') return exec_let(false);
                    }
                    break;
                case 'w':
                    if (!strcmp(id, "while")) return exec_while();
                    break;
            }
            if (!strcmp(id, "pio")) {
                skip_inline();
                if (is_alpha(at())) return exec_pio();
            }
            if (exec_assign(id)) return;
            if (!strcmp(id, "print") || !strcmp(id, "println") || !strcmp(id, "out") || !strcmp(id, "write")) {
                skip_inline();
                if (at() != '(' || !own_parens()) return exec_print(id);
                parse_call(id, nullptr); // "print (x)", with a space
                return;
            }
            pos_ = start;
        }
        Value v = parse_expr();
        if (echo_ && !dry_ && ok() && !call_depth_ && !v.is_nil()) {
            put_value(Heap::NONE, v, true);
            put(Heap::NONE, "\n", 1);
        }
    }

    // ---- Expressions / expresiones ----

    struct Op {
        char code; // see binary()
        uint8_t len, prec;
    };

    Op peek_op() {
        skip_inline();
        char c = at(), n = at(1);
        switch (c) {
            case '?': if (n == '?') return {'?', 2, 1}; break;
            case 'o': if (at_word("or")) return {'O', 2, 2}; break;
            case 'a': if (at_word("and")) return {'A', 3, 3}; break;
            case '|':
                if (n == '|') return {'O', 2, 2};
                if (n != '>' && n != '=' && !no_bar_) return {'|', 1, 6};
                break;
            case '&':
                if (n == '&') return {'A', 2, 3};
                if (n != '=') return {'&', 1, 8};
                break;
            case '=': if (n == '=') return {'e', 2, 5}; break;
            case '!': if (n == '=') return {'n', 2, 5}; break;
            case '<':
                if (n == '=') return {'L', 2, 5};
                if (n == '<') { if (at(2) != '=') return {'l', 2, 9}; break; }
                return {'<', 1, 5};
            case '>':
                if (n == '=') return {'G', 2, 5};
                if (n == '>') { if (at(2) != '=') return {'r', 2, 9}; break; }
                return {'>', 1, 5};
            case '~': if (n != '=') return {'~', 1, 7}; break;
            case '-': if (n == '>') break; // fall through
            case '+': if (n != '=') return {c, 1, 10}; break;
            case '*': case '/': case '%': if (n != '=') return {c, 1, 11}; break;
            case '^': if (n != '=') return {c, 1, 12}; break;
        }
        return {0, 0, 0};
    }

    Value parse_expr() {
        if (!ok() || !enter()) return Value();
        Value v = parse_binary(1);
        skip_inline();
        if (ok() && at() == '?') {
            ++pos_;
            bool c = v.truthy();
            skip_ws();
            if (!c) ++dry_;
            Value a = parse_expr();
            if (!c) --dry_;
            if (expect(':')) {
                skip_ws();
                if (c) ++dry_;
                Value b = parse_expr();
                if (c) --dry_;
                v = c ? a : b;
            }
        }
        while (ok()) {
            size_t before = pos_;
            skip_inline();
            if (at() == '\n') skip_ws(); // a pipeline may start the next line
            if (at() != '|' || at(1) != '>') {
                pos_ = before;
                break;
            }
            pos_ += 2;
            v = parse_pipe(v);
        }
        leave();
        return v;
    }

    // value |> f   |   value |> f(more)   |   value |> pin.write(1)
    Value parse_pipe(const Value& v) {
        char name[MLOOP_NAME_LEN];
        if (!read_ident(name)) return Value();
        if (at() == '.' && is_alpha(at(1)) && !join_member(name)) return Value();
        skip_inline();
        if (at() == '(') return parse_call(name, &v);
        if (dry_) return Value();
        Value arg = v;
        return call(name, &arg, 1);
    }

    // "pio" + ".start" in name
    bool join_member(char* name) {
        char member[MLOOP_NAME_LEN];
        ++pos_;
        if (!read_ident(member)) return false;
        size_t n = strlen(name);
        if (n + strlen(member) + 2 > MLOOP_NAME_LEN) {
            fail(ERR_UNDEFINED, member);
            return false;
        }
        name[n] = '.';
        strcpy(name + n + 1, member);
        return true;
    }

    Value parse_binary(uint8_t min) {
        Value lhs = parse_unary();
        while (ok()) {
            Op op = peek_op();
            if (!op.len || op.prec < min) break;
            pos_ += op.len;
            skip_ws();
            bool skip = (op.code == 'O' && lhs.truthy()) || (op.code == 'A' && !lhs.truthy()) ||
                        (op.code == '?' && !lhs.is_nil());
            if (!enter()) break;
            if (skip) ++dry_;
            Value rhs = parse_binary((uint8_t)(op.prec + 1));
            if (skip) --dry_;
            leave();
            if (dry_ || !ok()) continue;
            if (op.code == 'O') lhs = Value::of(lhs.truthy() || rhs.truthy());
            else if (op.code == 'A') lhs = Value::of(lhs.truthy() && rhs.truthy());
            else if (op.code == '?') { if (!skip) lhs = rhs; }
            else lhs = binary(op.code, lhs, rhs);
        }
        return lhs;
    }

    static bool equal(const Value& a, const Value& b) {
        if (a.is_num() && b.is_num()) {
            return a.is_int() && b.is_int() ? a.i() == b.i() : a.to_float() == b.to_float();
        }
        if (a.type() != b.type()) return false;
        if (a.is_nil()) return true;
        if (a.is_str()) {
            return g_heap.len(a.h()) == g_heap.len(b.h()) &&
                   !memcmp(g_heap.data(a.h()), g_heap.data(b.h()), g_heap.len(a.h()));
        }
        if (!a.is_list() || a.h() == b.h()) return a.slot().i == b.slot().i || a.is_list();
        if (g_heap.len(a.h()) != g_heap.len(b.h())) return false;
        for (uint32_t i = 0; i < g_heap.count(a.h()); ++i) {
            if (!equal(Value(g_heap.slots(a.h())[i]), Value(g_heap.slots(b.h())[i]))) return false;
        }
        return true;
    }

    // <0, 0, >0
    int compare(const Value& a, const Value& b) {
        if (a.is_int() && b.is_int()) return a.i() < b.i() ? -1 : a.i() > b.i();
        if (a.is_num() && b.is_num()) {
            float x = a.to_float(), y = b.to_float();
            return x < y ? -1 : x > y;
        }
        if (a.is_str() && b.is_str()) {
            uint32_t n = g_heap.len(a.h()), m = g_heap.len(b.h());
            int c = memcmp(g_heap.data(a.h()), g_heap.data(b.h()), n < m ? n : m);
            return c ? c : (n < m ? -1 : n > m);
        }
        fail(ERR_TYPE);
        return 0;
    }

    // Integers wrap around on overflow / los enteros dan la vuelta
    static Value wrap(uint32_t v) { return Value::of((int32_t)v); }

    MLOOP_NOINLINE Value binary(char op, const Value& a, const Value& b) {
        switch (op) {
            case 'e': return Value::of(equal(a, b));
            case 'n': return Value::of(!equal(a, b));
            case '<': return Value::of(compare(a, b) < 0);
            case '>': return Value::of(compare(a, b) > 0);
            case 'L': return Value::of(compare(a, b) <= 0);
            case 'G': return Value::of(compare(a, b) >= 0);
        }
        if (op == '+' && (a.is_str() || b.is_str())) {
            Value t = new_object(T_STR, 0);
            if (ok()) put_value(t.h(), a);
            if (ok()) put_value(t.h(), b);
            return t;
        }
        if (!a.is_num() || !b.is_num()) {
            fail(ERR_TYPE);
            return Value();
        }
        uint32_t x = (uint32_t)a.to_int(), y = (uint32_t)b.to_int();
        switch (op) {
            case '&': return wrap(x & y);
            case '|': return wrap(x | y);
            case '~': return wrap(x ^ y);
            case 'l': return wrap(y < 32 ? x << y : 0);
            case 'r': return wrap(y < 32 ? x >> y : 0);
        }
        if ((op == '/' || op == '%') && b.to_float() == 0) {
            fail(ERR_DIV_ZERO);
            return Value();
        }
        if (a.is_int() && b.is_int()) {
            int32_t p = (int32_t)x, q = (int32_t)y;
            switch (op) {
                case '+': return wrap(x + y);
                case '-': return wrap(x - y);
                case '*': return wrap(x * y);
                case '%': return Value::of(q == -1 ? (int32_t)0 : p % q);
                case '/': // exact divisions stay integers, like Looping
                    if (q == -1) return wrap(0u - x);
                    if (p % q == 0) return Value::of(p / q);
                    break;
                case '^':
                    if (q < 0) break;
                    uint32_t r = 1;
                    for (; y; y >>= 1, x *= x) if (y & 1) r *= x;
                    return wrap(r);
            }
        }
        float f = a.to_float(), g = b.to_float();
        switch (op) {
            case '+': return Value::of(f + g);
            case '-': return Value::of(f - g);
            case '*': return Value::of(f * g);
            case '/': return Value::of(f / g);
            case '%': return Value::of(fmodf(f, g));
            default: return Value::of(powf(f, g));
        }
    }

    Value parse_unary() {
        skip_inline();
        char op = at();
        if (op == 'n' && at_word("not")) {
            pos_ += 3;
            if (!enter()) return Value();
            Value v = parse_binary(5);
            leave();
            return Value::of(!v.truthy());
        }
        if (op != '-' && op != '!' && op != '~') return parse_postfix();
        ++pos_;
        if (!enter()) return Value();
        Value v = parse_unary();
        leave();
        if (op == '!') return Value::of(!v.truthy());
        if (dry_ || !ok()) return Value();
        if (!v.is_num()) {
            fail(ERR_TYPE);
            return Value();
        }
        if (op == '~') return wrap(~(uint32_t)v.to_int());
        return v.is_int() ? wrap(0u - (uint32_t)v.i()) : Value::of(-v.to_float());
    }

    Value parse_postfix() {
        Value v = parse_primary();
        while (ok()) {
            skip_inline();
            if (at() == '[') {
                ++pos_;
                ++paren_;
                Value i = parse_expr();
                --paren_;
                expect(']');
                if (!dry_ && ok()) {
                    int32_t n = i.to_int();
                    if (!v.is_list() && !v.is_str()) fail(ERR_TYPE);
                    else if (!i.is_num()) fail(ERR_TYPE);
                    else v = fix_index(v, n) ? item(v, n) : Value();
                }
            } else if (at() == '.' && is_alpha(at(1))) {
                char name[MLOOP_NAME_LEN];
                ++pos_;
                if (!read_ident(name)) break;
                skip_inline();
                if (at() != '(') {
                    fail(ERR_SYNTAX);
                    break;
                }
                v = parse_call(name, &v);
            } else {
                break;
            }
        }
        return v;
    }

    Value parse_number() {
        uint32_t v = 0;
        char kind = at() == '0' ? at(1) : '\0';
        if (kind == 'x' || kind == 'X' || kind == 'b' || kind == 'B') {
            uint32_t base = (kind | 32) == 'x' ? 16 : 2;
            pos_ += 2;
            size_t start = pos_;
            while (true) {
                char c = at();
                uint32_t d = is_digit(c) ? (uint32_t)(c - '0') : 99;
                if ((c | 32) >= 'a' && (c | 32) <= 'f') d = (uint32_t)((c | 32) - 'a' + 10);
                if (c != '_' && d >= base) break;
                if (c != '_') v = v * base + d;
                ++pos_;
            }
            if (pos_ == start || is_alnum(at())) fail(ERR_SYNTAX);
            return wrap(v);
        }
        while (is_digit(at()) || (at() == '_' && is_digit(at(1)))) {
            if (at() != '_') v = v * 10u + (uint32_t)(at() - '0');
            ++pos_;
        }
        if (at() == '.' && is_digit(at(1))) {
            double f = v, scale = 1;
            ++pos_;
            for (; is_digit(at()); ++pos_) {
                if (scale > 1e9) continue;
                f = f * 10 + (at() - '0');
                scale *= 10;
            }
            return Value::of((float)(f / scale));
        }
        return wrap(v);
    }

    // Text; {expr} inside "..." shows its value / interpolación
    MLOOP_NOINLINE Value parse_text() {
        char q = src_[pos_++];
        Value text;
        if (!dry_) text = new_object(T_STR, 0);
        uint8_t h = text.is_str() ? text.h() : Heap::NONE;
        while (ok() && at() != q) {
            char c = at();
            if (!c) {
                fail(ERR_UNEXPECTED_EOF);
                break;
            }
            if (c == '{' && q == '"' && insert_value(h)) continue;
            size_t start = pos_;
            if (c == '\\' && at(1)) {
                pos_ += 2;
                c = src_[pos_ - 1];
                if (c == 'n') c = '\n';
                else if (c == 't') c = '\t';
                else if (c == 'r') c = '\r';
                else if (c == '0') c = '\0';
                if (!dry_) put(h, &c, 1);
                continue;
            }
            do ++pos_; while (at() && at() != q && at() != '\\' && at() != '{');
            if (!dry_) put(h, src_ + start, pos_ - start);
        }
        if (at()) ++pos_;
        return text;
    }

    // At '{'. false = plain text, like "{}" or "{a: 1}"
    bool insert_value(uint8_t h) {
        size_t start = pos_++;
        uint16_t depth = depth_, dry = dry_;
        ++dry_;
        parse_expr();
        bool good = ok() && match_char('}');
        if (!good && last_error_ != ERR_TOO_DEEP) last_error_ = ERR_NONE;
        depth_ = depth;
        dry_ = dry;
        pos_ = good ? start + 1 : start;
        if (!good) return false;
        Value v = parse_expr();
        match_char('}');
        if (!dry_ && ok()) put_value(h, v);
        return true;
    }

    // Items up to close, as a list / elementos hasta el cierre
    Value parse_items(char close) {
        Value list;
        if (!dry_) list = new_object(T_LIST, 0);
        ++paren_;
        while (ok() && !match_char(close)) {
            Value v = parse_expr();
            if (!dry_) list_push(list, v);
            if (!match_char(',') && at() != close) fail(at() ? ERR_SYNTAX : ERR_UNEXPECTED_EOF);
        }
        --paren_;
        return list;
    }

    Value parse_primary() {
        skip_inline();
        char c = at();
        if (is_digit(c)) return parse_number();
        if (c == '"' || c == '\'') return parse_text();
        if (c == '$' && at(1) == '"') {
            ++pos_;
            return parse_text();
        }
        if (c == '[') {
            ++pos_;
            return parse_items(']');
        }
        if (c == '(') {
            ++pos_;
            ++paren_;
            bool bar = no_bar_;
            no_bar_ = false;
            Value v = parse_expr();
            no_bar_ = bar;
            --paren_;
            expect(')');
            return v;
        }
        if (is_alpha(c)) return parse_name();
        fail(c ? ERR_SYNTAX : ERR_UNEXPECTED_EOF);
        return Value();
    }

    Value parse_name() {
        char id[MLOOP_NAME_LEN];
        if (!read_ident(id)) return Value();
        if (!strcmp(id, "true")) return Value::of(true);
        if (!strcmp(id, "false")) return Value::of(false);
        if (!strcmp(id, "nil")) return Value();
        if (at() == '(') return parse_call(id, nullptr);
        Value* var = find_var(id);
        if (at() == '.' && is_alpha(at(1))) {
            // A text or list variable takes methods; else look for "pin.write"
            if (var && (var->is_str() || var->is_list())) return *var;
            size_t dot = pos_;
            char full[MLOOP_NAME_LEN];
            strcpy(full, id);
            if (!join_member(full)) return Value();
            if (at() == '(' && (!var || find_builtin(full))) return parse_call(full, nullptr);
            if (!var) {
                Value v;
                if (!constant(full, v) && !dry_) fail(ERR_UNDEFINED, full);
                return v;
            }
            pos_ = dot;
        }
        if (dry_) return Value();
        if (var) return *var;
        Value v;
        if (constant(id, v)) return v;
        int fn = find_fn(id);
        if (fn >= 0) return Value::raw(T_FN, fn);
        for (int i = 0; i < MLOOP_MAX_PIO; ++i) {
            if (!strcmp(pios_[i].name, id)) return Value::raw(T_PIO, i);
        }
        fail(ERR_UNDEFINED, id);
        return v;
    }

    // At '('. self goes first: list.push(3) is push(list, 3)
    Value parse_call(const char* name, const Value* self) {
        Value args[MLOOP_MAX_ARGS];
        uint8_t argc = 0;
        if (self) args[argc++] = *self;
        if (!enter()) return Value();
        ++pos_;
        ++paren_;
        bool bar = no_bar_;
        no_bar_ = false;
        Value result;
        if (!strcmp(name, "pio.start")) {
            result = parse_pio_start();
        } else {
            while (ok() && !match_char(')')) {
                if (argc == MLOOP_MAX_ARGS) {
                    fail(ERR_BAD_ARGS, name);
                    break;
                }
                args[argc++] = parse_expr();
                if (!match_char(',') && at() != ')') {
                    fail(!at() ? ERR_UNEXPECTED_EOF : ERR_SYNTAX);
                }
            }
        }
        no_bar_ = bar;
        --paren_;
        if (!dry_ && ok() && strcmp(name, "pio.start")) result = call(name, args, argc);
        leave();
        return result;
    }

    Value call(const char* name, Value* args, uint8_t argc) {
        int fn = find_fn(name);
        if (fn < 0) {
            Value* var = find_var(name);
            if (var && var->type() == T_FN) fn = var->i();
        }
        if (fn >= 0) return call_fn((uint8_t)fn, args, argc);
        const Builtin* b = find_builtin(name);
        if (!b) {
            fail(ERR_UNDEFINED, name);
            return Value();
        }
        return builtin(*b, args, argc);
    }

    Value call_fn(uint8_t idx, Value* args, uint8_t argc) {
        const Fn& f = fns_[idx];
        if (argc > f.params) {
            fail(ERR_BAD_ARGS, f.name);
            return Value();
        }
        if (!enter()) return Value();
        const char* src = src_;
        size_t pos = pos_;
        uint32_t line_base = line_base_;
        uint16_t paren = paren_, base = frame_base_, vars = var_count_;
        bool bar = no_bar_;
        if (!call_depth_++) globals_ = vars;
        src_ = code_ + f.off;
        pos_ = 1; // past '('
        line_base_ = f.line;
        paren_ = 0;
        no_bar_ = false;
        frame_base_ = vars;

        for (uint8_t i = 0; ok() && !match_char(')'); ++i) {
            char param[MLOOP_NAME_LEN];
            if (!read_ident(param)) break;
            Value v;
            if (i < argc) v = static_cast<Value&&>(args[i]);
            if (match_char('=')) {
                if (i < argc) ++dry_;
                Value def = parse_expr();
                if (i < argc) --dry_;
                else v = def;
            } else if (i >= argc) {
                fail(ERR_BAD_ARGS, f.name);
            }
            declare(param, v);
            match_char(',');
        }
        Value result;
        skip_ws();
        if (ok()) {
            if (eat_arrow()) {
                skip_ws();
                result = parse_expr();
            } else {
                exec_block(true);
                if (flow_ == FLOW_RETURN) result = static_cast<Value&&>(ret_);
                flow_ = FLOW_NONE;
            }
        }
        pop_vars(vars);
        --call_depth_;
        frame_base_ = base;
        src_ = src;
        pos_ = pos;
        line_base_ = line_base;
        paren_ = paren;
        no_bar_ = bar;
        leave();
        return result;
    }

    // ---- Events / eventos ----

    bool call_event(uint8_t fn, int32_t a, int32_t b, uint8_t argc) {
        Value args[2] = {Value::of(a), Value::of(b)};
        if (argc > fns_[fn].params) argc = fns_[fn].params;
        call_fn(fn, args, argc);
        return ok();
    }

    void run_events() {
        if (in_event_ || dry_ || !ok()) return;
        in_event_ = true;
        if (hal_.millis) {
            uint32_t now = hal_.millis();
            for (Timer& t : timers_) {
                if (t.fn == NO_FN || (int32_t)(now - t.next) < 0) continue;
                uint8_t fn = t.fn;
                if (t.once) t.fn = NO_FN;
                else if (now - t.next >= t.period) t.next = now + t.period; // running late
                else t.next += t.period;
                if (!call_event(fn, 0, 0, 0)) break;
            }
        }
        uint8_t pin, edges;
        while (ok() && pin_events_ && hal_.next_edge && hal_.next_edge(&pin, &edges)) {
            if (pin >= MLOOP_PIN_COUNT || pin_fn_[pin] == NO_FN) continue;
            if (pin_quiet_[pin]) { // a bouncing button counts once / el rebote cuenta una vez
                uint32_t now = hal_.millis(), gap = now - pin_last_[pin];
                pin_last_[pin] = now;
                if (gap < pin_quiet_[pin] || !(edges & pin_edges_[pin])) continue;
            }
            call_event(pin_fn_[pin], pin, edges, 2);
        }
        in_event_ = false;
    }

    void do_sleep(int32_t ms) {
        if (ms <= 0) return;
        if (!need(hal_.sleep_ms)) return;
        uint32_t left = (uint32_t)ms;
        uint32_t last = hal_.millis ? hal_.millis() : 0;
        while (left && !stop_requested()) {
            run_events();
            if (!ok()) return;
            // Short naps so Ctrl+C and events answer quickly
            uint32_t nap = has_events() && !in_event_ ? 1 : 50;
            if (hal_.millis) {
                uint32_t now = hal_.millis();
                uint32_t gone = now - last;
                last = now;
                if ((int32_t)gone < 0) gone = 0;
                if (gone >= left) return;
                left -= gone;
            }
            if (nap > left) nap = left;
            hal_.sleep_ms(nap);
            if (hal_.millis) last += nap;
            left -= nap;
        }
    }

    Value add_timer(const Value* args, bool once) {
        if (!need(hal_.millis)) return Value();
        int32_t ms = args[0].to_int();
        if (ms < (once ? 0 : 1)) {
            fail(ERR_BAD_ARGS);
            return Value();
        }
        for (int i = 0; i < MLOOP_MAX_TIMERS; ++i) {
            if (timers_[i].fn != NO_FN) continue;
            timers_[i] = {(uint32_t)ms, hal_.millis() + (uint32_t)ms, (uint8_t)args[1].i(), once};
            return Value::of((int32_t)(i + 1));
        }
        fail(ERR_BUSY);
        return Value();
    }

    // ---- Lists and text / listas y textos ----

    int32_t length(const Value& v) {
        return (int32_t)(v.is_list() ? g_heap.count(v.h()) : g_heap.len(v.h()));
    }

    // Negative counts from the end / negativo cuenta desde el final
    bool fix_index(const Value& v, int32_t& i) {
        int32_t n = length(v);
        if (i < 0) i += n;
        return i >= 0 && i < n;
    }

    Value item(const Value& v, int32_t i) {
        if (i >= length(v)) return Value();
        if (v.is_list()) return Value(g_heap.slots(v.h())[i]);
        return sub_text(v, (uint32_t)i, 1);
    }

    // Takes the reference out of a list slot
    static Value take(Slot& s) {
        Value v = s.type == T_STR ? Value::own(T_STR, s.h) : Value(s);
        s.type = T_NIL;
        return v;
    }

    int32_t find_text(const Value& in, const Value& what, int32_t from) {
        int32_t n = length(in), m = length(what);
        for (int32_t i = from; i + m <= n; ++i) {
            if (!memcmp(g_heap.data(in.h()) + i, g_heap.data(what.h()), (size_t)m)) return i;
        }
        return -1;
    }

    int32_t index_of(const Value& in, const Value& what) {
        if (in.is_str() && what.is_str()) return find_text(in, what, 0);
        if (!in.is_list()) {
            fail(ERR_TYPE);
            return -1;
        }
        for (int32_t i = 0; i < length(in); ++i) if (equal(item(in, i), what)) return i;
        return -1;
    }

    Value slice(const Value& v, int32_t from, int32_t to) {
        if (!v.is_list() && !v.is_str()) {
            fail(ERR_TYPE);
            return Value();
        }
        int32_t n = length(v);
        if (from < 0) from += n;
        if (to < 0) to += n;
        if (from < 0) from = 0;
        if (to > n) to = n;
        if (to < from) to = from;
        if (from > n) from = to = n;
        if (v.is_str()) return sub_text(v, (uint32_t)from, (uint32_t)(to - from));
        Value r = new_object(T_LIST, (uint32_t)(to - from) * sizeof(Slot));
        for (int32_t i = from; i < to && ok(); ++i) list_push(r, item(v, i));
        return r;
    }

    Value remove_at(const Value& list, int32_t i) {
        if (!fix_index(list, i)) return Value();
        Slot* s = g_heap.slots(list.h());
        Value v = take(s[i]);
        int32_t n = length(list);
        memmove(static_cast<void*>(s + i), s + i + 1, (size_t)(n - i - 1) * sizeof(Slot));
        g_heap.set_len(list.h(), (uint32_t)(n - 1) * sizeof(Slot));
        return v;
    }

    void insert_at(const Value& list, int32_t i, const Value& v) {
        int32_t n = length(list);
        if (i < 0) i += n;
        if (i < 0 || i > n) {
            fail(ERR_BAD_ARGS);
            return;
        }
        list_push(list, v);
        if (!ok()) return;
        Slot* s = g_heap.slots(list.h());
        Slot last = s[n];
        memmove(static_cast<void*>(s + i + 1), s + i, (size_t)(n - i) * sizeof(Slot));
        s[i] = last;
    }

    // In place, small lists / en el mismo lugar
    void sort(const Value& list) {
        int32_t n = length(list);
        Slot* s = g_heap.slots(list.h()); // nothing below allocates
        for (int32_t gap = n / 2; gap > 0; gap /= 2) {
            for (int32_t i = gap; i < n && ok(); ++i) {
                Slot x = s[i];
                int32_t j = i;
                while (j >= gap && compare(Value(s[j - gap]), Value(x)) > 0) {
                    s[j] = s[j - gap];
                    j -= gap;
                }
                s[j] = x;
            }
        }
    }

    Value split(const Value& v, const Value& sep) {
        Value r = new_object(T_LIST, 0);
        int32_t n = length(v), m = length(sep), start = 0;
        while (ok()) {
            int32_t end = m ? find_text(v, sep, start) : (start + 1 < n ? start + 1 : -1);
            list_push(r, sub_text(v, (uint32_t)start, (uint32_t)((end < 0 ? n : end) - start)));
            if (end < 0) break;
            start = end + m;
        }
        return r;
    }

    Value replace(const Value& v, const Value& what, const Value& with) {
        int32_t n = length(v), m = length(what), start = 0;
        if (!m) return v;
        Value r = new_object(T_STR, 0);
        while (ok()) {
            int32_t end = find_text(v, what, start);
            Value part = sub_text(v, (uint32_t)start, (uint32_t)((end < 0 ? n : end) - start));
            if (!ok()) break;
            put_text(r.h(), part.h());
            if (end < 0) break;
            put_text(r.h(), with.h());
            start = end + m;
        }
        return r;
    }

    Value change_case(const Value& v, bool upper) {
        Value r = sub_text(v, 0, (uint32_t)length(v));
        if (!ok()) return r;
        char* p = g_heap.data(r.h());
        for (int32_t i = 0; i < length(r); ++i) {
            if (upper && p[i] >= 'a' && p[i] <= 'z') p[i] = (char)(p[i] - 32);
            else if (!upper && p[i] >= 'A' && p[i] <= 'Z') p[i] = (char)(p[i] + 32);
        }
        return r;
    }

    Value trim(const Value& v) {
        const char* p = g_heap.data(v.h());
        int32_t a = 0, b = length(v);
        auto blank = [](char c) { return c == ' ' || c == '\t' || c == '\r' || c == '\n'; };
        while (a < b && blank(p[a])) ++a;
        while (b > a && blank(p[b - 1])) --b;
        return sub_text(v, (uint32_t)a, (uint32_t)(b - a));
    }

    // Text to number; nil when it is not one / nil si no es un número
    Value to_number(const Value& v, bool integer) {
        if (v.is_num()) {
            if (integer) return Value::of(v.to_int());
            return Value::of(v.to_float());
        }
        if (!v.is_str()) return Value();
        char buf[32];
        Value t = trim(v);
        if (!ok() || !length(t) || length(t) >= (int32_t)sizeof(buf)) return Value();
        memcpy(buf, g_heap.data(t.h()), (size_t)length(t));
        buf[length(t)] = '\0';
        const char* src = src_;
        size_t pos = pos_;
        bool neg = buf[0] == '-';
        src_ = buf;
        pos_ = neg ? 1 : 0;
        Value r;
        if (is_digit(at())) r = parse_number();
        bool whole = !at();
        src_ = src;
        pos_ = pos;
        if (last_error_ == ERR_SYNTAX) last_error_ = ERR_NONE;
        if (!whole || r.is_nil()) return Value();
        if (integer) return neg ? wrap(0u - (uint32_t)r.to_int()) : Value::of(r.to_int());
        return Value::of(neg ? -r.to_float() : r.to_float());
    }

    Value digits(uint32_t v, uint32_t base) {
        char buf[36];
        size_t n = sizeof(buf);
        do buf[--n] = "0123456789abcdef"[v % base]; while (v /= base);
        buf[--n] = base == 16 ? 'x' : 'b';
        buf[--n] = '0';
        return new_text(buf + n, sizeof(buf) - n);
    }

    Value min_max(const Value* args, uint8_t argc, bool max) {
        bool list = argc == 1 && args[0].is_list();
        int32_t n = list ? length(args[0]) : argc;
        Value best;
        for (int32_t i = 0; i < n && ok(); ++i) {
            Value v = list ? item(args[0], i) : args[i];
            if (!i) { best = v; continue; }
            int c = compare(v, best);
            if (max ? c > 0 : c < 0) best = v;
        }
        return best;
    }

    uint32_t next_random() {
        if (!rng_) rng_ = (hal_.micros ? hal_.micros() : 0) * 2654435761u ^ 0x9E3779B9u;
        if (!rng_) rng_ = 1;
        rng_ ^= rng_ << 13;
        rng_ ^= rng_ >> 17;
        rng_ ^= rng_ << 5;
        return rng_;
    }

    // ---- Bytes for the buses / bytes para los buses ----

    static uint32_t byte_count(const Value& v) {
        return v.is_num() ? 1 : v.is_str() ? g_heap.len(v.h()) : g_heap.count(v.h());
    }

    void copy_bytes(const Value& v, uint32_t from, uint8_t* out, uint32_t n) {
        if (v.is_str()) {
            memcpy(out, g_heap.data(v.h()) + from, n);
            return;
        }
        for (uint32_t i = 0; i < n; ++i) {
            out[i] = (uint8_t)(v.is_num() ? v.to_int() : Value(g_heap.slots(v.h())[from + i]).to_int());
        }
    }

    void push_bytes(const Value& list, const uint8_t* p, size_t n) {
        for (size_t i = 0; i < n && ok(); ++i) list_push(list, Value::of((int32_t)p[i]));
    }

    bool check_pin(int32_t pin) {
        if (pin >= 0 && pin < MLOOP_PIN_COUNT) return true;
        fail(ERR_BAD_PIN);
        return false;
    }

    template <typename F>
    bool need(F f) {
        if (f) return true;
        fail(ERR_NO_HARDWARE);
        return false;
    }

    // RP2040 pin table, by position: GP0 I2C0 SDA, GP1 I2C0 SCL, GP2 I2C1 SDA...
    bool bus_pin(bool good) {
        if (!good) fail(ERR_BAD_PIN);
        return good;
    }
    static bool i2c_pin(int32_t bus, int32_t pin, int32_t role) {
        return pin >= 0 && pin < MLOOP_PIN_COUNT && pin % 4 == bus * 2 + role;
    }
    static bool spi_pin(int32_t bus, int32_t pin, int32_t role) {
        return pin >= 0 && pin < MLOOP_PIN_COUNT && pin % 4 == role && pin / 8 % 2 == bus;
    }
    static bool uart_pin(int32_t bus, int32_t pin, int32_t role) {
        return pin >= 0 && pin < MLOOP_PIN_COUNT && pin % 4 == role && (pin + 4) / 8 % 2 == bus;
    }

    Value i2c(int32_t bus, int32_t addr, size_t ntx, int32_t nrx) {
        if (!need(hal_.i2c_xfer)) return Value();
        if (addr < 0 || addr > 127 || nrx < 0 || nrx > (int32_t)sizeof(io_)) {
            fail(ERR_BAD_ARGS);
            return Value();
        }
        // TX and RX share the buffer: writing always ends before reading starts
        if (hal_.i2c_xfer((uint8_t)bus, (uint8_t)addr, io_, ntx, io_, (size_t)nrx) < 0) {
            fail(ERR_IO);
            return Value();
        }
        if (!nrx) return Value();
        Value r = new_object(T_LIST, (uint32_t)nrx * sizeof(Slot));
        push_bytes(r, io_, (size_t)nrx);
        return r;
    }

    // pio.start(program, out=2, set=LED, freq=2000, ...)
    MLOOP_NOINLINE Value parse_pio_start() {
        Value program = parse_expr();
        PioConfig c;
        while (ok() && match_char(',')) {
            char key[MLOOP_NAME_LEN];
            if (!read_ident(key) || !expect('=')) break;
            Value v = parse_expr();
            if (dry_ || !ok()) continue;
            int32_t n = v.to_int();
            int8_t* pin = !strcmp(key, "out") ? &c.out : !strcmp(key, "set") ? &c.set
                        : !strcmp(key, "side") ? &c.side : !strcmp(key, "in") ? &c.in
                        : !strcmp(key, "jmp") ? &c.jmp : nullptr;
            bool good = true;
            if (pin) {
                if (!v.is_num()) good = false;
                else if (check_pin(n)) *pin = (int8_t)n;
            }
            else if (!strcmp(key, "out_count")) { c.out_count = (uint8_t)n; good = n >= 1 && n <= 30; }
            else if (!strcmp(key, "set_count")) { c.set_count = (uint8_t)n; good = n >= 1 && n <= 5; }
            else if (!strcmp(key, "autopull")) { c.autopull = (uint8_t)n; good = n >= 0 && n <= 32; }
            else if (!strcmp(key, "autopush")) { c.autopush = (uint8_t)n; good = n >= 0 && n <= 32; }
            else if (!strcmp(key, "out_shift")) good = shift_side(v, c.out_left);
            else if (!strcmp(key, "in_shift")) good = shift_side(v, c.in_left);
            else if (!strcmp(key, "join")) {
                c.join = is_text(v, "tx") ? 1 : is_text(v, "rx") ? 2 : 0;
                good = c.join != 0;
            }
            else if (!strcmp(key, "freq")) { c.freq = v.to_float(); good = c.freq > 0; }
            else good = false;
            if (!good) fail(ERR_BAD_ARGS, key);
        }
        expect(')');
        if (dry_ || !ok()) return Value();
        if (program.type() != T_PIO) {
            fail(ERR_TYPE, "pio.start");
            return Value();
        }
        const PioProgram& p = pios_[program.i()].program;
        int side_pins = p.side_bits - (p.side_opt ? 1 : 0);
        if ((c.out >= 0 && c.out + c.out_count > MLOOP_PIN_COUNT) ||
            (c.set >= 0 && c.set + c.set_count > MLOOP_PIN_COUNT) ||
            (c.side >= 0 && c.side + side_pins > MLOOP_PIN_COUNT)) {
            fail(ERR_BAD_PIN);
            return Value();
        }
        if (c.freq > 0 && hal_.clock_hz) { // the divider goes from 1 to 65536
            float hz = (float)hal_.clock_hz();
            if (c.freq > hz || c.freq * 65536.0f < hz) {
                fail(ERR_BAD_ARGS, "freq");
                return Value();
            }
        }
        if (!need(hal_.pio_start)) return Value();
        int sm = hal_.pio_start(p, c);
        if (sm < 0 || sm > 7) {
            fail(ERR_BUSY, "pio.start");
            return Value();
        }
        sm_program_[sm] = (uint8_t)program.i();
        open_ |= (uint16_t)(1u << (8 + sm));
        return Value::of((int32_t)sm);
    }

    static bool is_text(const Value& v, const char* s) {
        return v.is_str() && g_heap.len(v.h()) == strlen(s) && !memcmp(g_heap.data(v.h()), s, strlen(s));
    }
    static bool shift_side(const Value& v, bool& left) {
        left = is_text(v, "left");
        return left || is_text(v, "right");
    }

    bool pio_put(uint8_t sm, uint32_t v) {
        while (!hal_.pio_put(sm, v)) {
            if (stop_requested()) return false;
            if (hal_.sleep_us) hal_.sleep_us(1);
        }
        return true;
    }

    // ---- Built-in functions / funciones incluidas ----

    // Checks args against the signature / revisa los argumentos
    bool check_args(const Builtin& b, const Value* args, uint8_t argc) {
        uint8_t n = 0;
        bool optional = false;
        for (const char* s = b.sig; *s; ++s) {
            if (*s == '*') return true;
            if (*s == '|') { optional = true; continue; }
            if (n >= argc) {
                if (!optional) fail(ERR_BAD_ARGS, b.name);
                return optional;
            }
            const Value& v = args[n++];
            bool good = true;
            switch (*s) {
                case 'i': case 'n': good = v.is_num(); break;
                case 's': good = v.is_str(); break;
                case 'l': good = v.is_list(); break;
                case 'd': good = v.is_num() || v.is_str() || v.is_list(); break;
                case 'f': good = v.type() == T_FN; break;
            }
            if (!good) {
                fail(ERR_TYPE, b.name);
                return false;
            }
        }
        if (n < argc) fail(ERR_BAD_ARGS, b.name);
        return n == argc;
    }

    MLOOP_NOINLINE Value builtin(const Builtin& b, Value* args, uint8_t argc) {
        if (!check_args(b, args, argc)) return Value();
        const Value nil;
        const Value& a0 = argc > 0 ? args[0] : nil;
        const Value& a1 = argc > 1 ? args[1] : nil;
        const Value& a2 = argc > 2 ? args[2] : nil;
        const Value& a3 = argc > 3 ? args[3] : nil;
        const int32_t i0 = a0.to_int(), i1 = a1.to_int(), i2 = a2.to_int(), i3 = a3.to_int();
        const float f0 = a0.to_float();

        // The first argument of pins and buses is checked here once
        const char* sig_pin = b.name;
        bool is_pin = !strncmp(sig_pin, "pin.", 4) || !strncmp(sig_pin, "pin_", 4) || !strncmp(sig_pin, "pwm", 3) ||
                      b.id == B_SERVO || b.id == B_TONE;
        if (is_pin && !check_pin(i0)) return Value();
        bool is_bus = !strncmp(b.name, "i2c.", 4) || !strncmp(b.name, "spi.", 4) || !strncmp(b.name, "uart.", 5);
        bool is_sm = !strncmp(b.name, "pio.", 4) && b.id != B_PIO_START;
        if ((is_bus && (i0 < 0 || i0 > 1)) || (is_sm && (i0 < 0 || i0 > 7))) {
            fail(ERR_BAD_ARGS, b.name);
            return Value();
        }
        const uint8_t u0 = (uint8_t)i0;
        if (is_bus || is_sm) { // touching a sleeping bus would hang the chip
            uint16_t bit = (uint16_t)(1u << (i0 + (is_sm ? 8 : b.name[0] == 'i' ? 0 : b.name[0] == 's' ? 2 : 4)));
            if (!strcmp(strchr(b.name, '.'), ".open")) opening_ = bit;
            else if (!(open_ & bit)) {
                fail(ERR_NOT_OPEN, b.name);
                return Value();
            }
        }

        switch (b.id) {
            // Output / salida
            case B_PRINT: case B_WRITE:
                for (uint8_t i = 0; i < argc; ++i) {
                    if (i && b.id == B_PRINT) put(Heap::NONE, " ", 1);
                    put_value(Heap::NONE, args[i]);
                }
                if (b.id == B_PRINT) put(Heap::NONE, "\n", 1);
                break;

            // Numbers / números
            case B_ABS:
                if (a0.is_int()) return i0 < 0 ? wrap(0u - (uint32_t)i0) : Value::of(i0);
                return Value::of(fabsf(f0));
            case B_FLOOR: return a0.is_int() ? a0 : Value::of((int32_t)floorf(f0));
            case B_CEIL: return a0.is_int() ? a0 : Value::of((int32_t)ceilf(f0));
            case B_ROUND: {
                if (a0.is_int()) return a0;
                if (i1 <= 0) return Value::of((int32_t)floorf(f0 + 0.5f));
                float scale = powf(10, (float)i1);
                return Value::of(floorf(f0 * scale + 0.5f) / scale);
            }
            case B_SQRT:
                if (f0 < 0) { fail(ERR_BAD_ARGS, b.name); break; }
                return number(sqrtf(f0));
            case B_SIN: return Value::of(sinf(f0));
            case B_COS: return Value::of(cosf(f0));
            case B_TAN: return Value::of(tanf(f0));
            case B_ATAN2: return Value::of(atan2f(f0, a1.to_float()));
            case B_EXP: return Value::of(expf(f0));
            case B_LOG: return Value::of(logf(f0));
            case B_POW: return binary('^', a0, a1);
            case B_CLAMP:
                if (compare(a0, a1) < 0) return a1;
                return compare(a0, a2) > 0 ? a2 : a0;
            case B_MAP: { // map(v, in_min, in_max, out_min, out_max)
                float in = a2.to_float() - a1.to_float();
                if (in == 0) { fail(ERR_DIV_ZERO, b.name); break; }
                float lo = a3.to_float(), hi = args[4].to_float();
                float r = lo + (f0 - a1.to_float()) * (hi - lo) / in;
                return a3.is_int() && args[4].is_int() ? Value::of((int32_t)floorf(r + 0.5f)) : Value::of(r);
            }
            case B_MIN: return min_max(args, argc, false);
            case B_MAX: return min_max(args, argc, true);
            case B_RANDOM: {
                uint32_t r = next_random();
                if (argc == 0) return Value::of((float)(r >> 8) / 16777216.0f);
                int32_t lo = argc == 2 ? i0 : 0, hi = argc == 2 ? i1 : i0;
                if (hi < lo) { fail(ERR_BAD_ARGS, b.name); break; }
                uint32_t span = (uint32_t)hi - (uint32_t)lo + 1u;
                return wrap((uint32_t)lo + (span ? r % span : r));
            }
            case B_SEED: rng_ = i0 ? (uint32_t)i0 : 1; break;
            case B_INT: return to_number(a0, true);
            case B_FLOAT: return to_number(a0, false);
            case B_HEX: return digits((uint32_t)i0, 16);
            case B_BIN: return digits((uint32_t)i0, 2);

            // Text and lists / textos y listas
            case B_STR: {
                Value t = new_object(T_STR, 0);
                if (ok()) put_value(t.h(), a0);
                return t;
            }
            case B_TYPE: {
                static const char* const names[] = {"nil", "bool", "int", "float", "function", "pio", "string", "list"};
                return new_text(names[a0.type()], strlen(names[a0.type()]));
            }
            case B_LEN:
                if (!a0.is_list() && !a0.is_str()) { fail(ERR_TYPE, b.name); break; }
                return Value::of(length(a0));
            case B_CHR: {
                char c = (char)i0;
                return new_text(&c, 1);
            }
            case B_ORD:
                if (!length(a0)) break;
                return Value::of((int32_t)(uint8_t)g_heap.data(a0.h())[0]);
            case B_UPPER: return change_case(a0, true);
            case B_LOWER: return change_case(a0, false);
            case B_TRIM: return trim(a0);
            case B_SPLIT: return split(a0, a1);
            case B_REPLACE: return replace(a0, a1, a2);
            case B_STARTS_WITH:
                return Value::of(length(a1) <= length(a0) &&
                                 !memcmp(g_heap.data(a0.h()), g_heap.data(a1.h()), (size_t)length(a1)));
            case B_ENDS_WITH:
                return Value::of(length(a1) <= length(a0) &&
                                 !memcmp(g_heap.data(a0.h()) + length(a0) - length(a1),
                                         g_heap.data(a1.h()), (size_t)length(a1)));
            case B_CONTAINS: return Value::of(index_of(a0, a1) >= 0);
            case B_INDEX_OF: return Value::of(index_of(a0, a1));
            case B_SLICE: return slice(a0, i1, argc > 2 ? i2 : INT32_MAX);
            case B_JOIN: {
                Value t = new_object(T_STR, 0);
                for (int32_t i = 0; i < length(a0) && ok(); ++i) {
                    if (i && a1.is_str()) put_text(t.h(), a1.h());
                    if (ok()) put_value(t.h(), item(a0, i));
                }
                return t;
            }
            case B_LIST: case B_RANGE: {
                int32_t from = 0, to = i0, step = 1;
                if (b.id == B_RANGE && argc > 1) { from = i0; to = i1; }
                if (b.id == B_RANGE && argc > 2) step = i2;
                if (!step) { fail(ERR_BAD_ARGS, b.name); break; }
                Value r = new_object(T_LIST, 0);
                for (int64_t i = from; ok() && (step > 0 ? i < to : i > to); i += step) {
                    list_push(r, b.id == B_RANGE ? Value::of((int32_t)i) : argc > 1 ? a1 : Value::of((int32_t)0));
                }
                return r;
            }
            case B_BYTES: {
                Value r = new_object(T_LIST, byte_count(a0) * sizeof(Slot));
                for (uint32_t i = 0; i < byte_count(a0) && ok(); ++i) {
                    uint8_t c;
                    copy_bytes(a0, i, &c, 1);
                    push_bytes(r, &c, 1);
                }
                return r;
            }
            case B_PUSH: list_push(a0, a1); break;
            case B_POP: return remove_at(a0, -1);
            case B_REMOVE: return remove_at(a0, i1);
            case B_INSERT: insert_at(a0, i1, a2); break;
            case B_CLEAR: while (length(a0)) remove_at(a0, -1); break;
            case B_SORT: case B_REVERSE: { // new list, like Looping
                Value r = slice(a0, 0, INT32_MAX);
                if (!ok()) break;
                if (b.id == B_SORT) {
                    sort(r);
                    return r;
                }
                Slot* s = g_heap.slots(r.h());
                for (int32_t i = 0, j = length(r) - 1; i < j; ++i, --j) {
                    Slot t = s[i];
                    s[i] = s[j];
                    s[j] = t;
                }
                return r;
            }
            case B_SUM: case B_AVG: {
                Value total = Value::of((int32_t)0);
                for (int32_t i = 0; i < length(a0) && ok(); ++i) total = binary('+', total, item(a0, i));
                if (b.id == B_SUM || !ok()) return total;
                if (!length(a0)) break;
                return binary('/', total, Value::of(length(a0)));
            }

            // Time / tiempo
            case B_MILLIS: if (need(hal_.millis)) return wrap(hal_.millis()); break;
            case B_MICROS: if (need(hal_.micros)) return wrap(hal_.micros()); break;
            case B_SLEEP: do_sleep(i0); break;
            case B_SLEEP_US:
                if (i0 >= 10000) do_sleep(i0 / 1000);
                if (ok() && i0 > 0 && need(hal_.sleep_us)) hal_.sleep_us((uint32_t)(i0 >= 10000 ? i0 % 1000 : i0));
                break;
            case B_EVERY: return add_timer(args, false);
            case B_AFTER: return add_timer(args, true);
            case B_CANCEL:
                if (i0 < 1 || i0 > MLOOP_MAX_TIMERS) fail(ERR_BAD_ARGS, b.name);
                else timers_[i0 - 1].fn = NO_FN;
                break;

            // Pins / pines
            case B_LED:
                if (need(hal_.pin_write)) hal_.pin_write(LED_PIN, a0.truthy());
                break;
            case B_PIN_MODE:
                if (i1 < 0 || i1 > PIN_OPEN_DRAIN) fail(ERR_BAD_ARGS, b.name);
                else if (need(hal_.pin_mode)) hal_.pin_mode(u0, (uint8_t)i1);
                break;
            case B_PIN_WRITE: if (need(hal_.pin_write)) hal_.pin_write(u0, a1.truthy()); break;
            case B_PIN_READ: if (need(hal_.pin_read)) return Value::of((int32_t)hal_.pin_read(u0)); break;
            case B_PIN_TOGGLE:
                if (need(hal_.pin_read) && need(hal_.pin_write)) hal_.pin_write(u0, !hal_.pin_read(u0));
                break;
            case B_PIN_DRIVE:
                if (i1 != 2 && i1 != 4 && i1 != 8 && i1 != 12) fail(ERR_BAD_ARGS, b.name);
                else if (need(hal_.pin_drive)) hal_.pin_drive(u0, (uint8_t)i1);
                break;
            case B_PIN_ON:
                if (i1 < 1 || i1 > EDGE_CHANGE || i3 < 0 || i3 > 60000) { fail(ERR_BAD_ARGS, b.name); break; }
                if (!need(hal_.pin_irq) || (i3 && !need(hal_.millis))) break;
                if (pin_fn_[u0] == NO_FN) ++pin_events_;
                pin_fn_[u0] = (uint8_t)a2.i();
                pin_edges_[u0] = (uint8_t)i1;
                pin_quiet_[u0] = (uint16_t)i3;
                if (i3) pin_last_[u0] = hal_.millis() - (uint32_t)i3;
                hal_.pin_irq(u0, i3 ? EDGE_CHANGE : (uint8_t)i1); // debouncing needs both edges
                break;
            case B_PIN_OFF:
                if (pin_fn_[u0] == NO_FN || !need(hal_.pin_irq)) break;
                hal_.pin_irq(u0, 0);
                pin_fn_[u0] = NO_FN;
                --pin_events_;
                break;
            case B_PINS_READ: if (need(hal_.pins_read)) return wrap(hal_.pins_read()); break;
            case B_PINS_WRITE:
                if (need(hal_.pins_write)) hal_.pins_write((uint32_t)i0 & ((1u << MLOOP_PIN_COUNT) - 1), (uint32_t)i1);
                break;

            // PWM: pwm() takes 0..255, pwm.write() 0..65535
            case B_PWM: case B_PWM_WRITE: {
                int32_t top = b.id == B_PWM ? 255 : 65535;
                int32_t duty = i1 < 0 ? 0 : i1 > top ? top : i1;
                set_pwm(b, u0, argc > 2 ? i2 : 1000, (uint16_t)(b.id == B_PWM ? duty * 257 : duty));
                break;
            }
            case B_SERVO: { // 0..180 degrees = 500..2500 us at 50 Hz
                float deg = a1.to_float();
                deg = deg < 0 ? 0 : deg > 180 ? 180 : deg;
                set_pwm(b, u0, 50, (uint16_t)((500.0f + deg * 2000.0f / 180.0f) * 65535.0f / 20000.0f));
                break;
            }
            case B_TONE:
                if (i1 > 0) { set_pwm(b, u0, i1, 32768); break; }
                // fall through
            case B_PWM_STOP: if (need(hal_.pwm_off)) hal_.pwm_off(u0); break;

            // ADC
            case B_ADC_READ: case B_ADC_VOLTS:
                if (i0 < 26 || i0 > 29) { fail(ERR_BAD_PIN, b.name); break; }
                if (!need(hal_.adc)) break;
                if (b.id == B_ADC_READ) return Value::of((int32_t)hal_.adc((uint8_t)(i0 - 26)));
                return Value::of((float)hal_.adc((uint8_t)(i0 - 26)) * 3.3f / 4095.0f);
            case B_ADC_TEMP: // formula from the RP2040 datasheet
                if (need(hal_.adc)) return Value::of(27.0f - ((float)hal_.adc(4) * 3.3f / 4095.0f - 0.706f) / 0.001721f);
                break;

            // Buses: the pins must belong to that bus / los pines son de ese bus
            case B_I2C_OPEN: {
                int32_t hz = argc > 3 ? i3 : 100000;
                if (!bus_pin(i2c_pin(i0, i1, 0) && i2c_pin(i0, i2, 1))) break;
                if (hz < 1000 || hz > 1000000) fail(ERR_BAD_ARGS, b.name);
                else if (need(hal_.i2c_open)) { hal_.i2c_open(u0, (uint8_t)i1, (uint8_t)i2, (uint32_t)hz); open_ |= opening_; }
                break;
            }
            case B_I2C_SCAN: {
                if (!need(hal_.i2c_xfer)) break;
                Value r = new_object(T_LIST, 0);
                for (uint8_t addr = 8; addr < 120 && !stop_requested(); ++addr) {
                    if (hal_.i2c_xfer(u0, addr, nullptr, 0, io_, 1) >= 0) list_push(r, Value::of((int32_t)addr));
                }
                return r;
            }
            case B_I2C_WRITE: case B_I2C_WRITE_REG: {
                const Value& data = b.id == B_I2C_WRITE ? a2 : a3;
                uint32_t skip = b.id == B_I2C_WRITE ? 0 : 1, n = byte_count(data);
                if (n + skip > sizeof(io_) || n + skip == 0) { fail(ERR_BAD_ARGS, b.name); break; }
                io_[0] = (uint8_t)i2;
                copy_bytes(data, 0, io_ + skip, n);
                return i2c(i0, i1, n + skip, 0);
            }
            case B_I2C_READ: case B_I2C_READ_REG: {
                bool reg = b.id == B_I2C_READ_REG;
                int32_t n = reg ? i3 : i2;
                if (n < 1) { fail(ERR_BAD_ARGS, b.name); break; }
                io_[0] = (uint8_t)i2;
                return i2c(i0, i1, reg ? 1 : 0, n);
            }
            case B_SPI_OPEN: { // spi.open(bus, sck, mosi, miso, hz, mode); -1 = unused
                int32_t hz = argc > 4 ? args[4].to_int() : 1000000, mode = argc > 5 ? args[5].to_int() : 0;
                if (!bus_pin(spi_pin(i0, i1, 2) && (i2 == -1 || spi_pin(i0, i2, 3)) &&
                             (i3 == -1 || spi_pin(i0, i3, 0)))) break;
                if (hz < 1000 || hz > 62500000 || mode < 0 || mode > 3) fail(ERR_BAD_ARGS, b.name);
                else if (need(hal_.spi_open)) {
                    hal_.spi_open(u0, (uint8_t)i1, (int8_t)i2, (int8_t)i3, (uint32_t)hz, (uint8_t)mode);
                    open_ |= opening_;
                }
                break;
            }
            case B_SPI_WRITE: case B_SPI_READ: case B_SPI_TRANSFER: {
                if (!need(hal_.spi_xfer)) break;
                bool write = b.id != B_SPI_READ, read = b.id != B_SPI_WRITE;
                uint32_t n = write ? byte_count(a1) : (uint32_t)(i1 < 0 ? 0 : i1);
                Value r;
                if (read) r = new_object(T_LIST, 0);
                for (uint32_t i = 0; i < n && !stop_requested(); i += sizeof(io_)) {
                    uint32_t part = n - i < sizeof(io_) ? n - i : (uint32_t)sizeof(io_);
                    if (write) copy_bytes(a1, i, io_, part);
                    else memset(io_, 0, part);
                    hal_.spi_xfer(u0, io_, io_, part);
                    if (read) push_bytes(r, io_, part);
                }
                return r;
            }
            case B_UART_OPEN: {
                int32_t baud = argc > 3 ? i3 : 115200;
                if (!bus_pin(uart_pin(i0, i1, 0) && uart_pin(i0, i2, 1))) break;
                if (baud < 300 || baud > 7000000) fail(ERR_BAD_ARGS, b.name);
                else if (need(hal_.uart_open)) { hal_.uart_open(u0, (uint8_t)i1, (uint8_t)i2, (uint32_t)baud); open_ |= opening_; }
                break;
            }
            case B_UART_WRITE:
                if (!need(hal_.uart_write)) break;
                for (uint32_t i = 0, n = byte_count(a1); i < n && !stop_requested(); i += 32) {
                    uint32_t part = n - i < 32 ? n - i : 32;
                    copy_bytes(a1, i, io_, part);
                    hal_.uart_write(u0, io_, part);
                }
                break;
            case B_UART_READ: { // what has arrived, as text / lo que haya llegado
                if (!need(hal_.uart_read)) break;
                Value t = new_object(T_STR, 0);
                size_t n;
                while (ok() && (n = hal_.uart_read(u0, io_, sizeof(io_))) > 0) {
                    put(t.h(), reinterpret_cast<const char*>(io_), n);
                }
                return t;
            }
            case B_UART_READY:
                if (need(hal_.uart_ready)) return Value::of((int32_t)hal_.uart_ready(u0));
                break;

            case B_LINK_READ: { // next line from the computer, or "" / siguiente línea
                if (!need(hal_.link_read)) break;
                char text[96];
                return new_text(text, hal_.link_read(text, sizeof(text)));
            }

            // PIO
            case B_PIO_START: fail(ERR_BAD_ARGS, b.name); break; // only with ( )
            case B_PIO_STOP:
                if (!need(hal_.pio_stop)) break;
                hal_.pio_stop(u0);
                open_ &= (uint16_t)~(1u << (8 + i0));
                break;
            case B_PIO_PUT:
                if (!need(hal_.pio_put)) break;
                if (a1.is_num()) { pio_put(u0, (uint32_t)i1); break; }
                if (!a1.is_list() && !a1.is_str()) { fail(ERR_TYPE, b.name); break; }
                for (int32_t i = 0; i < length(a1); ++i) {
                    uint8_t c = 0;
                    if (a1.is_str()) copy_bytes(a1, (uint32_t)i, &c, 1);
                    if (!pio_put(u0, a1.is_str() ? c : (uint32_t)item(a1, i).to_int())) break;
                }
                break;
            case B_PIO_GET: {
                if (!need(hal_.pio_get)) break;
                uint32_t v;
                while (!hal_.pio_get(u0, &v)) {
                    if (stop_requested()) return Value();
                    if (hal_.sleep_us) hal_.sleep_us(1);
                }
                return wrap(v);
            }
            case B_PIO_READY: if (need(hal_.pio_ready)) return Value::of((int32_t)hal_.pio_ready(u0)); break;
            case B_PIO_EXEC: {
                char line[64];
                uint16_t code;
                if (length(a1) >= (int32_t)sizeof(line)) { fail(ERR_PIO, b.name); break; }
                memcpy(line, g_heap.data(a1.h()), (size_t)length(a1));
                PioAssembler as(line, 0, (size_t)length(a1), pio_lookup, this);
                if (!as.single(pios_[sm_program_[u0]].program, code)) fail(ERR_PIO, b.name);
                else if (need(hal_.pio_exec)) hal_.pio_exec(u0, code);
                break;
            }

            // Chip
            case B_WATCHDOG:
                if (i0 < 1 || i0 > 8300) fail(ERR_BAD_ARGS, b.name);
                else if (need(hal_.watchdog)) hal_.watchdog((uint32_t)i0);
                break;
            case B_WATCHDOG_FEED: if (need(hal_.watchdog_feed)) hal_.watchdog_feed(); break;
            case B_REBOOT: case B_BOOTSEL: if (need(hal_.reboot)) hal_.reboot(b.id == B_BOOTSEL); break;
            case B_CPU_HZ: if (need(hal_.clock_hz)) return wrap(hal_.clock_hz()); break;
            case B_CPU_CLOCK: // in kHz, within the official range
                if (i0 < 20000 || i0 > 200000) fail(ERR_BAD_ARGS, b.name);
                else if (need(hal_.set_clock_khz) && !hal_.set_clock_khz((uint32_t)i0)) fail(ERR_BAD_ARGS, b.name);
                break;
            case B_CPU_ID: {
                if (!need(hal_.chip_id)) break;
                char id[24];
                return new_text(id, hal_.chip_id(id, sizeof(id)));
            }
            case B_MEM_FREE: return wrap(MLOOP_HEAP_SIZE - g_heap.used());
            case B_REG_READ: case B_REG_WRITE:
                if (i0 & 3) { fail(ERR_BAD_ARGS, b.name); break; }
                if (b.id == B_REG_READ) { if (need(hal_.reg_read)) return wrap(hal_.reg_read((uint32_t)i0)); }
                else if (need(hal_.reg_write)) hal_.reg_write((uint32_t)i0, (uint32_t)i1);
                break;
        }
        return Value();
    }

    // Whole results print without decimals / 9 en vez de 9.0
    static Value number(float f) {
        int32_t i = (f > -1e9f && f < 1e9f) ? (int32_t)f : 0;
        return (float)i == f ? Value::of(i) : Value::of(f);
    }

    void set_pwm(const Builtin& b, uint8_t pin, int32_t hz, uint16_t duty) {
        if (!need(hal_.pwm)) return;
        if (hz < 1 || !hal_.pwm(pin, (uint32_t)hz, duty)) fail(ERR_BAD_ARGS, b.name);
    }
};

} // namespace mloop

#endif // MLOOP_HPP
