// MicroLoop (mLoop) PIO assembler: same instructions as pioasm, on the chip.
// Ensamblador PIO: las mismas instrucciones que pioasm, dentro del chip.
#ifndef MLOOP_PIO_HPP
#define MLOOP_PIO_HPP

#include "mloop_hal.hpp"
#include <string.h>

namespace mloop {

// Assembles src[begin, end). Instructions end at a new line or ';'.
class PioAssembler {
public:
    // Finds a Looping variable or constant; false = unknown name
    typedef bool (*Lookup)(void* ctx, const char* name, int32_t* out);

    PioAssembler(const char* src, size_t begin, size_t end, Lookup lookup, void* ctx)
        : src_(src), begin_(begin), end_(end), pos_(begin), lookup_(lookup), ctx_(ctx) {}

    size_t error_pos() const { return pos_; }

    bool assemble(PioProgram& out) {
        reset(out);
        int wrap = -1;
        // Pass 0 finds the labels, pass 1 writes the code
        for (pass_ = 0; pass_ < 2; ++pass_) {
            pos_ = begin_;
            pc_ = 0;
            while (next_line()) {
                if (peek() == '.') {
                    if (!directive(out, wrap)) return false;
                } else if (!label_or_instruction(out)) {
                    return false;
                }
                if (!end_of_line()) return false;
            }
        }
        if (pc_ == 0) return false;
        out.len = pc_;
        out.wrap = wrap >= 0 ? (uint8_t)wrap : (uint8_t)(pc_ - 1);
        return out.wrap_target < pc_;
    }

    // One instruction, for pio.exec(). No labels.
    bool single(const PioProgram& ctx_program, uint16_t& code) {
        PioProgram p = ctx_program;
        pass_ = 1;
        pc_ = 0;
        labels_ = 0;
        if (!next_line() || !label_or_instruction(p) || !end_of_line() || next_line()) return false;
        code = p.code[0];
        return pc_ == 1;
    }

private:
    struct Label {
        char name[16];
        uint8_t at;
    };
    const char* src_;
    size_t begin_, end_, pos_;
    Lookup lookup_;
    void* ctx_;
    uint8_t pass_ = 0, pc_ = 0, labels_ = 0;
    Label label_[32]; // one per instruction

    static void reset(PioProgram& p) {
        memset(&p, 0, sizeof(p));
        p.origin = -1;
    }

    char peek() const { return pos_ < end_ ? src_[pos_] : '\0'; }
    char peek2() const { return pos_ + 1 < end_ ? src_[pos_ + 1] : '\0'; }
    static bool alpha(char c) { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_'; }
    static bool digit(char c) { return c >= '0' && c <= '9'; }

    void spaces() {
        while (peek() == ' ' || peek() == '\t' || peek() == '\r') ++pos_;
        if (peek() == '#' || (peek() == '/' && peek2() == '/')) {
            while (peek() && peek() != '\n') ++pos_;
        }
    }
    bool end_of_line() {
        spaces();
        return !peek() || peek() == '\n' || peek() == ';';
    }
    bool next_line() {
        while (true) {
            spaces();
            if (peek() != '\n' && peek() != ';') return peek() != '\0';
            ++pos_;
        }
    }
    bool eat(char c) {
        spaces();
        if (peek() != c) return false;
        ++pos_;
        return true;
    }
    bool word(char* out, size_t max) {
        spaces();
        if (!alpha(peek())) return false;
        size_t n = 0;
        while (alpha(peek()) || digit(peek())) {
            if (n + 1 >= max) return false;
            out[n++] = src_[pos_++];
        }
        out[n] = '\0';
        return true;
    }
    bool eat_word(const char* w) {
        spaces();
        size_t n = strlen(w);
        if (pos_ + n > end_ || strncmp(src_ + pos_, w, n) != 0) return false;
        char c = pos_ + n < end_ ? src_[pos_ + n] : '\0';
        if (alpha(c) || digit(c)) return false;
        pos_ += n;
        return true;
    }
    // Index of the matching word, or -1 / posición de la palabra
    int choice(const char* const* words, int n) {
        for (int i = 0; i < n; ++i) {
            if (words[i] && eat_word(words[i])) return i;
        }
        return -1;
    }

    bool term(int32_t& v) {
        spaces();
        if (peek() == '(') {
            ++pos_;
            return number(v) && eat(')');
        }
        if (digit(peek())) {
            uint32_t base = 10, r = 0;
            if (peek() == '0' && (peek2() == 'x' || peek2() == 'b')) {
                base = peek2() == 'x' ? 16 : 2;
                pos_ += 2;
            }
            bool any = false;
            while (true) {
                char c = peek();
                uint32_t d = digit(c) ? (uint32_t)(c - '0')
                           : (c >= 'a' && c <= 'f') ? (uint32_t)(c - 'a' + 10)
                           : (c >= 'A' && c <= 'F') ? (uint32_t)(c - 'A' + 10) : 99;
                if (d >= base) break;
                r = r * base + d;
                any = true;
                ++pos_;
            }
            v = (int32_t)r;
            return any && !alpha(peek());
        }
        size_t start = pos_;
        char name[24];
        if (!word(name, sizeof(name))) return false;
        for (int i = 0; i < labels_; ++i) {
            if (!strcmp(label_[i].name, name)) {
                v = label_[i].at;
                return true;
            }
        }
        if (lookup_ && lookup_(ctx_, name, &v)) return true;
        v = 0;
        if (pass_ == 0) return true; // may be a label further down
        pos_ = start;
        return false;
    }
    bool number(int32_t& v) {
        if (!term(v)) return false;
        while (true) {
            spaces();
            char op = peek();
            if (op != '+' && op != '-' && op != '*') return true;
            ++pos_;
            int32_t r;
            if (!term(r)) return false;
            if (op == '+') v += r;
            else if (op == '-') v -= r;
            else v *= r;
        }
    }
    bool in_range(int32_t lo, int32_t hi, uint32_t& out) {
        size_t start = pos_;
        int32_t v;
        if (!number(v)) return false;
        if (pass_ == 1 && (v < lo || v > hi)) {
            pos_ = start;
            return false;
        }
        out = (uint32_t)v;
        return true;
    }

    bool directive(PioProgram& p, int& wrap) {
        ++pos_;
        if (eat_word("wrap_target")) {
            p.wrap_target = pc_;
            return true;
        }
        if (eat_word("wrap")) {
            if (pc_ == 0) return false;
            wrap = pc_ - 1;
            return true;
        }
        uint32_t v;
        if (eat_word("origin")) {
            if (!in_range(0, 31, v)) return false;
            p.origin = (int8_t)v;
            return true;
        }
        if (eat_word("side_set")) {
            if (pc_ != 0 || !in_range(1, 5, v)) return false;
            p.side_opt = p.side_pindirs = false;
            while (!end_of_line()) {
                if (eat_word("opt")) p.side_opt = true;
                else if (eat_word("pindirs")) p.side_pindirs = true;
                else return false;
            }
            p.side_bits = (uint8_t)(v + (p.side_opt ? 1 : 0));
            return p.side_bits <= 5;
        }
        return false;
    }

    bool label_or_instruction(PioProgram& p) {
        size_t start = pos_;
        char name[16];
        if (word(name, sizeof(name))) {
            spaces();
            if (peek() == ':' && peek2() != ':') {
                ++pos_;
                if (pass_ == 0) {
                    if (labels_ == 32) return false;
                    for (int i = 0; i < labels_; ++i) {
                        if (!strcmp(label_[i].name, name)) return false;
                    }
                    strcpy(label_[labels_].name, name);
                    label_[labels_++].at = pc_;
                }
                if (end_of_line()) return true;
                start = pos_;
            }
        }
        pos_ = start;
        if (pc_ >= 32) return false;
        uint32_t code;
        if (!instruction(code) || !suffix(p, code)) return false;
        p.code[pc_++] = (uint16_t)code;
        return true;
    }

    // Optional "side N" and "[delay]", in any order
    bool suffix(const PioProgram& p, uint32_t& code) {
        bool side = false, delay = false;
        uint32_t v;
        while (!end_of_line()) {
            if (!side && p.side_bits && (eat_word("side") || eat_word("sideset"))) {
                uint32_t bits = p.side_bits - (p.side_opt ? 1u : 0u);
                if (!in_range(0, (1 << bits) - 1, v)) return false;
                code |= (v << (5 - p.side_bits)) << 8;
                if (p.side_opt) code |= 0x1000;
                side = true;
            } else if (!delay && eat('[')) {
                if (!in_range(0, (1 << (5 - p.side_bits)) - 1, v) || !eat(']')) return false;
                code |= v << 8;
                delay = true;
            } else {
                return false;
            }
        }
        return side || !p.side_bits || p.side_opt;
    }

    bool bit_count(uint32_t& code) {
        uint32_t n;
        eat(',');
        if (!in_range(1, 32, n)) return false;
        code |= n & 31u;
        return true;
    }

    bool instruction(uint32_t& code) {
        uint32_t v = 0;
        if (eat_word("nop")) {
            code = 0xa042;
            return true;
        }
        if (eat_word("jmp")) {
            code = 0;
            spaces();
            uint32_t cond = 0;
            size_t start = pos_;
            if (eat('!')) {
                if (eat_word("x")) cond = 1;
                else if (eat_word("y")) cond = 3;
                else if (eat_word("osre")) cond = 7;
                else return false;
            } else if (eat_word("pin")) {
                cond = 6;
            } else if (eat_word("x")) {
                if (eat('-')) {
                    if (!eat('-')) return false;
                    cond = 2;
                } else if (eat('!')) {
                    if (!eat('=') || !eat_word("y")) return false;
                    cond = 5;
                } else {
                    return false;
                }
            } else if (eat_word("y")) {
                if (!eat('-') || !eat('-')) return false;
                cond = 4;
            } else {
                pos_ = start;
            }
            if (cond) eat(',');
            if (!in_range(0, 31, v)) return false;
            code |= cond << 5 | v;
            return true;
        }
        if (eat_word("wait")) {
            code = 0x2080; // polarity defaults to 1
            spaces();
            if (digit(peek())) {
                if (!in_range(0, 1, v)) return false;
                code = 0x2000 | v << 7;
            }
            static const char* const src[] = {"gpio", "pin", "irq"};
            int s = choice(src, 3);
            if (s < 0) return false;
            eat(',');
            if (!in_range(0, s == 2 ? 7 : 31, v)) return false;
            code |= (uint32_t)s << 5 | v;
            if (s == 2 && eat_word("rel")) code |= 0x10;
            return true;
        }
        if (eat_word("in")) {
            static const char* const src[] = {"pins", "x", "y", "null", nullptr, nullptr, "isr", "osr"};
            int s = choice(src, 8);
            if (s < 0) return false;
            code = 0x4000 | (uint32_t)s << 5;
            return bit_count(code);
        }
        if (eat_word("out")) {
            static const char* const dst[] = {"pins", "x", "y", "null", "pindirs", "pc", "isr", "exec"};
            int d = choice(dst, 8);
            if (d < 0) return false;
            code = 0x6000 | (uint32_t)d << 5;
            return bit_count(code);
        }
        bool push = eat_word("push");
        if (push || eat_word("pull")) {
            code = push ? 0x8020 : 0x80a0;
            if (eat_word(push ? "iffull" : "ifempty")) code |= 0x40;
            if (eat_word("noblock")) code &= ~0x20u;
            else eat_word("block");
            return true;
        }
        if (eat_word("mov")) {
            static const char* const dst[] = {"pins", "x", "y", nullptr, "exec", "pc", "isr", "osr"};
            static const char* const src[] = {"pins", "x", "y", "null", nullptr, "status", "isr", "osr"};
            int d = choice(dst, 8);
            if (d < 0) return false;
            eat(',');
            uint32_t op = 0;
            if (eat('!') || eat('~')) op = 1;
            else if (eat(':')) {
                if (!eat(':')) return false;
                op = 2;
            }
            int s = choice(src, 8);
            if (s < 0) return false;
            code = 0xa000 | (uint32_t)d << 5 | op << 3 | (uint32_t)s;
            return true;
        }
        if (eat_word("irq")) {
            code = 0xc000;
            if (eat_word("clear")) code |= 0x40;
            else if (eat_word("wait")) code |= 0x20;
            else if (!eat_word("nowait")) eat_word("set");
            if (!in_range(0, 7, v)) return false;
            code |= v;
            if (eat_word("rel")) code |= 0x10;
            return true;
        }
        if (eat_word("set")) {
            static const char* const dst[] = {"pins", "x", "y", nullptr, "pindirs"};
            int d = choice(dst, 5);
            if (d < 0) return false;
            eat(',');
            if (!in_range(0, 31, v)) return false;
            code = 0xe000 | (uint32_t)d << 5 | v;
            return true;
        }
        return false;
    }
};

} // namespace mloop

#endif // MLOOP_PIO_HPP
