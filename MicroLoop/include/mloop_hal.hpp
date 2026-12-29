// MicroLoop (mLoop) hardware layer: what each board must provide.
// Capa de hardware: lo que cada placa debe implementar.
#ifndef MLOOP_HAL_HPP
#define MLOOP_HAL_HPP

#include <stddef.h>
#include <stdint.h>

#ifndef MLOOP_PIN_COUNT
#define MLOOP_PIN_COUNT 30 // RP2040: GP0..GP29
#endif

namespace mloop {

enum PinMode : uint8_t { PIN_IN = 0, PIN_OUT, PIN_IN_PULLUP, PIN_IN_PULLDOWN, PIN_OPEN_DRAIN };
enum Edge : uint8_t { EDGE_RISE = 1, EDGE_FALL = 2, EDGE_CHANGE = 3 };

// Assembled PIO program / programa PIO ya ensamblado
struct PioProgram {
    uint16_t code[32];
    uint8_t len;
    uint8_t wrap_target;
    uint8_t wrap;
    uint8_t side_bits; // includes the opt bit / incluye el bit opt
    bool side_opt;
    bool side_pindirs;
    int8_t origin; // -1 = anywhere / donde quepa
};

// State machine setup; pins are -1 when unused / -1 = sin usar
struct PioConfig {
    int8_t out = -1, set = -1, side = -1, in = -1, jmp = -1;
    uint8_t out_count = 1, set_count = 1;
    uint8_t autopull = 0, autopush = 0; // bits, 0 = off
    bool out_left = false, in_left = true;
    uint8_t join = 0; // 1 = TX, 2 = RX
    float freq = 0;   // Hz, 0 = system clock
};

// Every function is optional: a missing one reports "not available".
// Todo es opcional: lo que falte responde "no disponible".
struct Hal {
    void (*print)(const char* s, size_t n) = nullptr;
    bool (*should_stop)() = nullptr;
    void (*trace)(uint32_t line) = nullptr; // line about to run, for simulators
    size_t (*link_read)(char* out, size_t max) = nullptr; // a line from CS SeriaLink, 0 = none

    uint32_t (*millis)() = nullptr;
    uint32_t (*micros)() = nullptr;
    void (*sleep_ms)(uint32_t ms) = nullptr;
    void (*sleep_us)(uint32_t us) = nullptr;

    void (*pin_mode)(uint8_t pin, uint8_t mode) = nullptr;
    void (*pin_write)(uint8_t pin, bool high) = nullptr;
    bool (*pin_read)(uint8_t pin) = nullptr;
    void (*pin_drive)(uint8_t pin, uint8_t ma) = nullptr; // 2, 4, 8, 12
    uint32_t (*pins_read)() = nullptr;
    void (*pins_write)(uint32_t mask, uint32_t value) = nullptr;
    void (*pin_irq)(uint8_t pin, uint8_t edges) = nullptr; // 0 = off
    bool (*next_edge)(uint8_t* pin, uint8_t* edges) = nullptr;

    // duty 0..65535; false = frequency out of range
    bool (*pwm)(uint8_t pin, uint32_t hz, uint16_t duty) = nullptr;
    void (*pwm_off)(uint8_t pin) = nullptr;

    uint16_t (*adc)(uint8_t channel) = nullptr; // 0..4095, channel 4 = chip temperature

    // Pins arrive already checked; negative result = error
    void (*i2c_open)(uint8_t bus, uint8_t sda, uint8_t scl, uint32_t hz) = nullptr;
    int (*i2c_xfer)(uint8_t bus, uint8_t addr, const uint8_t* tx, size_t ntx, uint8_t* rx, size_t nrx) = nullptr;
    void (*spi_open)(uint8_t bus, uint8_t sck, int8_t mosi, int8_t miso, uint32_t hz, uint8_t mode) = nullptr;
    void (*spi_xfer)(uint8_t bus, const uint8_t* tx, uint8_t* rx, size_t n) = nullptr;
    void (*uart_open)(uint8_t bus, uint8_t tx, uint8_t rx, uint32_t baud) = nullptr;
    void (*uart_write)(uint8_t bus, const uint8_t* p, size_t n) = nullptr;
    size_t (*uart_read)(uint8_t bus, uint8_t* p, size_t max) = nullptr;
    size_t (*uart_ready)(uint8_t bus) = nullptr;

    int (*pio_start)(const PioProgram& p, const PioConfig& c) = nullptr; // 0..7, or -1 if full
    void (*pio_stop)(uint8_t sm) = nullptr;
    bool (*pio_put)(uint8_t sm, uint32_t v) = nullptr; // false = FIFO full
    bool (*pio_get)(uint8_t sm, uint32_t* v) = nullptr; // false = FIFO empty
    uint8_t (*pio_ready)(uint8_t sm) = nullptr;
    void (*pio_exec)(uint8_t sm, uint16_t instr) = nullptr;

    void (*watchdog)(uint32_t ms) = nullptr;
    void (*watchdog_feed)() = nullptr;
    void (*reboot)(bool bootsel) = nullptr;
    uint32_t (*clock_hz)() = nullptr;
    bool (*set_clock_khz)(uint32_t khz) = nullptr;
    size_t (*chip_id)(char* out, size_t max) = nullptr;
    uint32_t (*reg_read)(uint32_t addr) = nullptr;
    void (*reg_write)(uint32_t addr, uint32_t v) = nullptr;
};

} // namespace mloop

#endif // MLOOP_HAL_HPP
