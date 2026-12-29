// MicroLoop (mLoop) values: numbers, booleans, text and lists.
// Text and lists live in one fixed arena with reference counting. No malloc.
// Textos y listas viven en una arena fija con conteo de referencias.
#ifndef MLOOP_VALUE_HPP
#define MLOOP_VALUE_HPP

#include <stddef.h>
#include <stdint.h>
#include <string.h>

#ifndef MLOOP_HEAP_SIZE
#define MLOOP_HEAP_SIZE 32768 // bytes for text and lists
#endif

#ifndef MLOOP_MAX_OBJECTS
#define MLOOP_MAX_OBJECTS 128 // up to 255
#endif

namespace mloop {

enum Type : uint8_t { T_NIL = 0, T_BOOL, T_INT, T_FLOAT, T_FN, T_PIO, T_STR, T_LIST };

struct Slot {
    uint8_t type;
    union {
        int32_t i;
        float f;
        uint8_t h;
    };
};

class Heap {
public:
    static constexpr uint8_t NONE = 255;

    // cap in bytes; NONE when memory is full
    uint8_t alloc(uint8_t kind, uint32_t cap) {
        cap = align(cap);
        uint8_t h = 0;
        while (h < MLOOP_MAX_OBJECTS && objs_[h].refs) ++h;
        if (h == MLOOP_MAX_OBJECTS || !make_room(cap)) return NONE;
        objs_[h] = {top_, 0, cap, 1, kind};
        top_ += cap;
        return h;
    }

    // Grow in place when possible; data may move / los datos pueden moverse
    bool reserve(uint8_t h, uint32_t cap) {
        if (cap <= objs_[h].cap) return true;
        uint32_t want = align(cap + cap / 2);
        if (grow(h, want)) return true;
        return grow(h, align(cap));
    }

    void ref(uint8_t h) { ++objs_[h].refs; }
    void unref(uint8_t h) {
        if (--objs_[h].refs) return;
        if (objs_[h].kind == T_LIST) {
            for (uint32_t i = 0; i < count(h); ++i) {
                Slot& s = slots(h)[i];
                if (s.type == T_STR) unref(s.h);
            }
        }
        if (objs_[h].off + objs_[h].cap == top_) top_ = objs_[h].off;
    }

    char* data(uint8_t h) { return mem_ + objs_[h].off; }
    Slot* slots(uint8_t h) { return reinterpret_cast<Slot*>(mem_ + objs_[h].off); }
    uint32_t len(uint8_t h) const { return objs_[h].len; }
    void set_len(uint8_t h, uint32_t n) { objs_[h].len = n; }
    uint32_t count(uint8_t h) const { return objs_[h].len / sizeof(Slot); }

    uint32_t used() const {
        uint32_t n = 0;
        for (const Obj& o : objs_) if (o.refs) n += o.cap;
        return n;
    }

private:
    struct Obj {
        uint32_t off, len, cap;
        uint16_t refs;
        uint8_t kind;
    };
    alignas(8) char mem_[MLOOP_HEAP_SIZE];
    Obj objs_[MLOOP_MAX_OBJECTS] = {};
    uint32_t top_ = 0;

    static uint32_t align(uint32_t n) { return (n + 7u) & ~7u; }

    bool make_room(uint32_t cap) {
        if (cap > MLOOP_HEAP_SIZE) return false;
        if (top_ + cap > MLOOP_HEAP_SIZE) compact();
        return top_ + cap <= MLOOP_HEAP_SIZE;
    }

    bool grow(uint8_t h, uint32_t cap) {
        if (cap > MLOOP_HEAP_SIZE) return false;
        for (int pass = 0; pass < 2; ++pass) {
            Obj& o = objs_[h];
            if (o.off + o.cap == top_ && o.off + cap <= MLOOP_HEAP_SIZE) {
                top_ = o.off + cap;
                o.cap = cap;
                return true;
            }
            if (top_ + cap <= MLOOP_HEAP_SIZE) {
                memcpy(mem_ + top_, mem_ + o.off, o.len);
                o.off = top_;
                o.cap = cap;
                top_ += cap;
                return true;
            }
            compact();
        }
        return false;
    }

    // Slide live objects down, in address order / junta lo que sigue vivo
    void compact() {
        uint32_t next = 0, from = 0;
        while (true) {
            int best = -1;
            for (int i = 0; i < MLOOP_MAX_OBJECTS; ++i) {
                const Obj& o = objs_[i];
                if (o.refs && o.cap && o.off >= from && (best < 0 || o.off < objs_[best].off)) best = i;
            }
            if (best < 0) break;
            Obj& o = objs_[best];
            from = o.off + o.cap;
            if (o.off != next) memmove(mem_ + next, mem_ + o.off, o.len);
            o.off = next;
            next += o.cap;
        }
        top_ = next;
    }
};

inline Heap g_heap;

// Counted reference to a slot / valor con conteo de referencias
class Value {
public:
    Value() { s_.type = T_NIL; s_.i = 0; }
    Value(const Value& o) : s_(o.s_) { hold(); }
    Value(Value&& o) : s_(o.s_) { o.s_.type = T_NIL; }
    explicit Value(const Slot& s) : s_(s) { hold(); }
    ~Value() { drop(); }

    Value& operator=(const Value& o) {
        if (this != &o) {
            Value tmp(o);
            swap(tmp);
        }
        return *this;
    }
    Value& operator=(Value&& o) {
        swap(o);
        return *this;
    }
    void swap(Value& o) {
        Slot t = s_;
        s_ = o.s_;
        o.s_ = t;
    }

    static Value of(int32_t v) { return raw(T_INT, v); }
    static Value of(bool v) { return raw(T_BOOL, v ? 1 : 0); }
    static Value of(float v) {
        Value r;
        r.s_.type = T_FLOAT;
        r.s_.f = v;
        return r;
    }
    static Value raw(uint8_t type, int32_t v) {
        Value r;
        r.s_.type = type;
        r.s_.i = v;
        return r;
    }
    // Takes the reference that alloc() returned
    static Value own(uint8_t type, uint8_t h) {
        Value r;
        r.s_.type = type;
        r.s_.h = h;
        return r;
    }

    uint8_t type() const { return s_.type; }
    bool is_nil() const { return s_.type == T_NIL; }
    bool is_num() const { return s_.type >= T_BOOL && s_.type <= T_FLOAT; }
    bool is_int() const { return s_.type == T_BOOL || s_.type == T_INT; }
    bool is_str() const { return s_.type == T_STR; }
    bool is_list() const { return s_.type == T_LIST; }

    int32_t i() const { return s_.i; }
    uint8_t h() const { return s_.h; }
    const Slot& slot() const { return s_; }
    // Keep the reference inside a list / la lista se queda la referencia
    Slot release() {
        Slot s = s_;
        s_.type = T_NIL;
        return s;
    }

    float to_float() const { return s_.type == T_FLOAT ? s_.f : (is_int() ? (float)s_.i : 0.0f); }
    int32_t to_int() const {
        if (s_.type != T_FLOAT) return is_int() ? s_.i : 0;
        float f = s_.f;
        if (f != f) return 0;
        if (f >= 2147483648.0f) return f < 4294967296.0f ? (int32_t)(uint32_t)f : INT32_MAX;
        if (f < -2147483648.0f) return INT32_MIN;
        return (int32_t)f;
    }
    bool truthy() const {
        switch (s_.type) {
            case T_NIL: return false;
            case T_BOOL: case T_INT: return s_.i != 0;
            case T_FLOAT: return s_.f != 0.0f;
            case T_STR: return g_heap.len(s_.h) > 0;
            default: return true;
        }
    }

private:
    Slot s_;
    void hold() { if (s_.type >= T_STR) g_heap.ref(s_.h); }
    void drop() { if (s_.type >= T_STR) g_heap.unref(s_.h); }
};

} // namespace mloop

#endif // MLOOP_VALUE_HPP
