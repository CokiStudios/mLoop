// MicroLoop (mLoop) PIO emulator for the simulators: 2 blocks of 4 machines,
// cycle by cycle, with delays, side-set, FIFOs, autopull/autopush and IRQ flags.
// Emulador PIO para los simuladores: ejecuta los programas ciclo a ciclo.
#ifndef MLOOP_PIO_SIM_HPP
#define MLOOP_PIO_SIM_HPP

#include "mloop_hal.hpp"
#include <string.h>

namespace mloop {

class PioSim {
public:
    // A block changed what it does on a pin: see drives() and high()
    typedef void (*Output)(uint8_t block, uint8_t pin, uint64_t cycle);
    static constexpr int MACHINES = 8;

    void reset(Output out) {
        for (Machine& m : sm_) m = Machine();
        output_ = out;
        now_ = 0;
        pads_ = level_[0] = level_[1] = dirs_[0] = dirs_[1] = 0;
        irq_[0] = irq_[1] = 0;
        changes_ = 0;
    }

    // Returns the machine, or -1 when there is no room / -1 = no hay espacio
    int start(const PioProgram& p, const PioConfig& c, uint32_t clock_hz) {
        for (int block = 0; block < 2; ++block) {
            int used = p.len, slot = -1;
            for (int i = 3; i >= 0; --i) {
                const Machine& m = sm_[block * 4 + i];
                if (m.on) used += m.p.len;
                else slot = block * 4 + i;
            }
            if (slot < 0 || used > 32) continue;
            Machine& m = sm_[slot];
            m = Machine();
            m.on = true;
            m.p = p;
            m.c = c;
            m.osr_n = 32; // empty: the first out/pull asks for data
            m.tx_max = c.join == 1 ? 8 : c.join == 2 ? 0 : 4;
            m.rx_max = c.join == 2 ? 8 : c.join == 1 ? 0 : 4;
            double div = c.freq > 0 ? (double)clock_hz / (double)c.freq : 1.0;
            m.div = div < 1 ? 256 : div > 65536 ? 65536u * 256 : (uint32_t)(div * 256);
            m.next = now_;
            uint32_t sides = side_pins(m);
            direction(m, c.out, c.out_count, ~0u);
            direction(m, c.set, c.set_count, ~0u);
            if (sides) direction(m, c.side, (uint8_t)sides, p.side_pindirs ? 0 : ~0u);
            return slot;
        }
        return -1;
    }
    void stop(uint8_t id) { sm_[id].on = false; } // its pins keep the last level

    bool put(uint8_t id, uint32_t v) {
        Machine& m = sm_[id];
        if (m.tx_n >= m.tx_max) return false;
        m.tx[(m.tx_at + m.tx_n++) & 7] = v;
        wake(m);
        return true;
    }
    bool get(uint8_t id, uint32_t* v) {
        Machine& m = sm_[id];
        if (!m.rx_n) return false;
        *v = m.rx[m.rx_at];
        m.rx_at = (m.rx_at + 1) & 7;
        --m.rx_n;
        wake(m);
        return true;
    }
    uint8_t ready(uint8_t id) const { return sm_[id].rx_n; }

    void exec(uint8_t id, uint16_t code) {
        Machine& m = sm_[id];
        m.exec = code;
        m.pending = true;
        m.forced = true;
        m.waiting = m.pushing = false;
        wake(m);
    }

    // What each block puts on a pin / lo que cada bloque pone en un pin
    bool drives(uint8_t block, uint8_t pin) const { return dirs_[block] >> pin & 1; }
    bool high(uint8_t block, uint8_t pin) const { return level_[block] >> pin & 1; }

    // Levels of all the pins, as the machines read them
    void pads(uint32_t v) {
        if (v == pads_) return;
        pads_ = v;
        ++changes_;
    }

    bool busy() const {
        for (const Machine& m : sm_) if (m.on) return true;
        return false;
    }

    // Runs every machine until that cycle. Free-running programs may need more
    // steps than we want to spend: past the budget, time just jumps ahead.
    void run(uint64_t cycle, uint32_t budget) {
        uint64_t until = cycle << 8;
        if (until <= now_) return;
        while (budget--) {
            Machine* best = nullptr;
            for (Machine& m : sm_) {
                if (!m.on || m.stall == FIFO || (m.stall == EVENT && m.seen == changes_)) continue;
                if (m.next < until && (!best || m.next < best->next)) best = &m;
            }
            if (!best) break;
            if (best->next < now_) best->next = now_;
            else now_ = best->next;
            step(*best);
        }
        now_ = until;
        for (Machine& m : sm_) if (m.next < until) m.next = until;
    }

private:
    enum Stall : uint8_t { NONE, RETRY, FIFO, EVENT };

    struct Machine { // all zeros when unused / todo en cero sin usar
        PioProgram p{};
        PioConfig c{};
        uint32_t x = 0, y = 0, isr = 0, osr = 0;
        uint32_t tx[8] = {}, rx[8] = {};
        uint8_t tx_at = 0, tx_n = 0, tx_max = 0, rx_at = 0, rx_n = 0, rx_max = 0;
        uint8_t isr_n = 0, osr_n = 0, pc = 0;
        bool on = false, jumped = false;
        bool pending = false, forced = false; // an instruction from exec
        bool waiting = false, pushing = false; // halfway through irq wait / in
        Stall stall = NONE;
        uint16_t exec = 0;
        uint32_t div = 256, seen = 0; // clock cycles × 256
        uint64_t next = 0;
    };

    Machine sm_[MACHINES];
    Output output_ = nullptr;
    uint64_t now_ = 0;
    uint32_t pads_ = 0, level_[2] = {}, dirs_[2] = {};
    uint32_t changes_ = 0;
    uint8_t irq_[2] = {};

    static uint32_t mask(uint32_t bits) { return bits >= 32 ? ~0u : (1u << bits) - 1; }
    static uint32_t side_pins(const Machine& m) { return m.p.side_bits - (m.p.side_opt ? 1u : 0u); }
    static uint8_t pull_at(const Machine& m) { return m.c.autopull ? m.c.autopull : 32; }
    static uint8_t push_at(const Machine& m) { return m.c.autopush ? m.c.autopush : 32; }
    int block(const Machine& m) const { return (int)(&m - sm_) / 4; }
    int index(const Machine& m) const { return (int)(&m - sm_) % 4; }

    void wake(Machine& m) {
        if (m.next < now_) m.next = now_;
        m.stall = NONE;
    }

    void change(Machine& m, int8_t base, uint8_t count, uint32_t v, uint32_t* reg) {
        if (base < 0) return;
        int b = block(m);
        for (uint8_t i = 0; i < count; ++i, v >>= 1) {
            uint8_t pin = (uint8_t)((base + i) & 31);
            uint32_t bit = 1u << pin;
            bool on = v & 1;
            if (((reg[b] & bit) != 0) == on) continue;
            reg[b] = on ? reg[b] | bit : reg[b] & ~bit;
            if (output_ && pin < MLOOP_PIN_COUNT) output_((uint8_t)b, pin, now_ >> 8);
        }
    }
    void write(Machine& m, int8_t base, uint8_t count, uint32_t v) { change(m, base, count, v, level_); }
    void direction(Machine& m, int8_t base, uint8_t count, uint32_t v) { change(m, base, count, v, dirs_); }

    uint32_t pop(Machine& m) {
        uint32_t v = m.tx[m.tx_at];
        m.tx_at = (m.tx_at + 1) & 7;
        --m.tx_n;
        return v;
    }
    bool push(Machine& m) {
        if (m.rx_n >= m.rx_max) return false;
        m.rx[(m.rx_at + m.rx_n++) & 7] = m.isr;
        m.isr = 0;
        m.isr_n = 0;
        return true;
    }
    void refill(Machine& m) {
        if (!m.c.autopull || m.osr_n < pull_at(m) || !m.tx_n) return;
        m.osr = pop(m);
        m.osr_n = 0;
    }

    void step(Machine& m) {
        bool injected = m.pending, forced = m.forced;
        uint16_t op = injected ? m.exec : m.p.code[m.pc];
        uint32_t field = op >> 8 & 31, room = 5u - m.p.side_bits, side = field >> room;
        if (m.p.side_bits && (!m.p.side_opt || (field & 16))) {
            uint8_t n = (uint8_t)side_pins(m);
            if (m.p.side_pindirs) direction(m, m.c.side, n, side & mask(n));
            else write(m, m.c.side, n, side & mask(n));
        }
        m.jumped = m.pending = m.forced = false;
        m.stall = NONE;
        execute(m, op);
        if (m.stall != NONE) { // the same instruction again
            if (!m.pending && injected) {
                m.exec = op;
                m.pending = true;
                m.forced = forced;
            }
            m.seen = changes_;
            m.next += m.div;
            return;
        }
        if (!injected && !m.jumped) m.pc = m.pc == m.p.wrap ? m.p.wrap_target : (uint8_t)((m.pc + 1) & 31);
        // pio.exec() and "out exec" skip their own delay
        uint32_t delay = forced || (m.pending && !injected) ? 0 : field & mask(room);
        m.next += (uint64_t)m.div * (1 + delay);
    }

    static uint32_t reverse(uint32_t v) {
        uint32_t r = 0;
        for (int i = 0; i < 32; ++i, v >>= 1) r = r << 1 | (v & 1);
        return r;
    }

    uint32_t read(const Machine& m, uint32_t from) const {
        switch (from) {
            case 0: {
                uint32_t base = m.c.in < 0 ? 0 : (uint32_t)m.c.in;
                return base ? pads_ >> base | pads_ << (32 - base) : pads_;
            }
            case 1: return m.x;
            case 2: return m.y;
            case 6: return m.isr;
            case 7: return m.osr;
        }
        return 0; // null, status
    }

    void jump(Machine& m, uint32_t to) {
        m.pc = (uint8_t)(to & 31);
        m.jumped = true;
    }

    void execute(Machine& m, uint16_t op) {
        uint32_t kind = op >> 13, a = op >> 5 & 7, n = op & 31;
        if (kind != 3) refill(m);
        switch (kind) {
            case 0: { // jmp
                bool go = true;
                if (a == 1) go = !m.x;
                else if (a == 2) go = m.x-- != 0;
                else if (a == 3) go = !m.y;
                else if (a == 4) go = m.y-- != 0;
                else if (a == 5) go = m.x != m.y;
                else if (a == 6) go = pads_ >> (m.c.jmp < 0 ? 0 : m.c.jmp) & 1;
                else if (a == 7) go = m.osr_n < pull_at(m);
                if (go) jump(m, n);
                break;
            }
            case 1: { // wait
                bool want = a & 4;
                uint32_t from = a & 3;
                if (from == 2) {
                    uint8_t bit = flag(m, n);
                    bool set = irq_[block(m)] & bit;
                    if (set != want) m.stall = EVENT;
                    else if (want) signal(m, bit, false);
                    break;
                }
                uint32_t pin = from == 1 ? (n + (m.c.in < 0 ? 0u : (uint32_t)m.c.in)) & 31 : n;
                if ((pads_ >> pin & 1) != want) m.stall = EVENT;
                break;
            }
            case 2: { // in
                uint32_t bits = n ? n : 32;
                if (!m.pushing) {
                    uint32_t v = read(m, a) & mask(bits);
                    if (bits == 32) m.isr = v;
                    else if (m.c.in_left) m.isr = m.isr << bits | v;
                    else m.isr = m.isr >> bits | v << (32 - bits);
                    m.isr_n = (uint8_t)(m.isr_n + bits > 32 ? 32 : m.isr_n + bits);
                }
                m.pushing = m.c.autopush && m.isr_n >= push_at(m) && !push(m);
                if (m.pushing) m.stall = FIFO;
                break;
            }
            case 3: { // out
                uint32_t bits = n ? n : 32;
                if (m.c.autopull && m.osr_n >= pull_at(m)) {
                    m.stall = m.tx_n ? RETRY : FIFO;
                    refill(m);
                    break;
                }
                uint32_t v;
                if (bits == 32) {
                    v = m.osr;
                    m.osr = 0;
                } else if (m.c.out_left) {
                    v = m.osr >> (32 - bits);
                    m.osr <<= bits;
                } else {
                    v = m.osr & mask(bits);
                    m.osr >>= bits;
                }
                m.osr_n = (uint8_t)(m.osr_n + bits > 32 ? 32 : m.osr_n + bits);
                refill(m);
                if (a == 0) write(m, m.c.out, m.c.out_count, v);
                else if (a == 1) m.x = v;
                else if (a == 2) m.y = v;
                else if (a == 4) direction(m, m.c.out, m.c.out_count, v);
                else if (a == 5) jump(m, v);
                else if (a == 6) { m.isr = v; m.isr_n = (uint8_t)bits; }
                else if (a == 7) { m.exec = (uint16_t)v; m.pending = true; }
                break;
            }
            case 4: { // push, pull
                bool block = op & 0x20, only = op & 0x40;
                if (!(op & 0x80)) {
                    if (only && m.isr_n < push_at(m)) break;
                    if (push(m)) break;
                    if (block) m.stall = FIFO;
                    else m.isr = m.isr_n = 0;
                    break;
                }
                if ((only || m.c.autopull) && m.osr_n < pull_at(m)) break;
                if (!m.tx_n && block) {
                    m.stall = FIFO;
                    break;
                }
                m.osr = m.tx_n ? pop(m) : m.x;
                m.osr_n = 0;
                break;
            }
            case 5: { // mov
                uint32_t v = read(m, op & 7), how = op >> 3 & 3;
                if (how == 1) v = ~v;
                else if (how == 2) v = reverse(v);
                if (a == 0) write(m, m.c.out, m.c.out_count, v);
                else if (a == 1) m.x = v;
                else if (a == 2) m.y = v;
                else if (a == 4) { m.exec = (uint16_t)v; m.pending = true; }
                else if (a == 5) jump(m, v);
                else if (a == 6) { m.isr = v; m.isr_n = 0; }
                else if (a == 7) { m.osr = v; m.osr_n = 0; }
                break;
            }
            case 6: { // irq
                uint8_t bit = flag(m, n);
                if (op & 0x40) {
                    signal(m, bit, false);
                    break;
                }
                if (!m.waiting) signal(m, bit, true);
                m.waiting = (op & 0x20) && (irq_[block(m)] & bit);
                if (m.waiting) m.stall = EVENT;
                break;
            }
            default: // set
                if (a == 0) write(m, m.c.set, m.c.set_count, n);
                else if (a == 1) m.x = n;
                else if (a == 2) m.y = n;
                else if (a == 4) direction(m, m.c.set, m.c.set_count, n);
        }
    }

    // "rel" adds the machine number / rel suma el número de máquina
    uint8_t flag(const Machine& m, uint32_t n) const {
        uint32_t i = n & 16 ? (n & 4) | ((n + (uint32_t)index(m)) & 3) : n & 7;
        return (uint8_t)(1u << i);
    }
    void signal(Machine& m, uint8_t bit, bool on) {
        uint8_t& r = irq_[block(m)];
        r = on ? r | bit : r & (uint8_t)~bit;
        ++changes_;
    }
};

} // namespace mloop

#endif // MLOOP_PIO_SIM_HPP
