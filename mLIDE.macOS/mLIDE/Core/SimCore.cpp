// The same simulated Pico as the web (MicroLoop/src/mloop_hal_web.cpp), native.
#define MLOOP_MAX_LOOP_ITERS 0
#define MLOOP_HEAP_SIZE 65536
#define MLOOP_MAX_OBJECTS 250
#include "../../../MicroLoop/src/mloop_hal_web.cpp"

#include <atomic>
#include <cstring>
#include <chrono>
#include <mutex>
#include <string>
#include <thread>
#include "Core.h"

namespace {
std::mutex g_lock;
std::thread& g_thread = *new std::thread; // never destroyed: quitting must not wait
std::atomic<bool> g_running{false}, g_asked{false};
std::string g_output, g_message;
int32_t g_level[PINS], g_mode[PINS], g_outside[PINS], g_adc[5];
int g_error = 0, g_line = 0;
bool g_ended = false;
std::chrono::steady_clock::time_point g_start;
}

extern "C" void js_print(const char* text, size_t n) {
    std::lock_guard<std::mutex> hold(g_lock);
    g_output.append(text, n);
    if (g_output.size() > 65536) g_output.erase(0, g_output.size() - 32768);
}
// Shows the pins, waits for the real clock and reads the inputs; 1 = stop
extern "C" int js_sync(double us) {
    {
        std::lock_guard<std::mutex> hold(g_lock);
        memcpy(g_level, s.level, sizeof(g_level));
        memcpy(g_mode, s.mode, sizeof(g_mode));
        memcpy(s.outside, g_outside, sizeof(g_outside));
        memcpy(s.adc, g_adc, sizeof(g_adc));
    }
    const auto due = g_start + std::chrono::microseconds((long long)us);
    const auto now = std::chrono::steady_clock::now();
    if (now - due > std::chrono::milliseconds(250)) g_start += now - due; // no hurry to catch up
    else if (due > now) std::this_thread::sleep_for(due - now);
    return g_asked;
}
extern "C" int js_step(uint32_t) { return g_asked; }

extern "C" void sim_stop(void) {
    g_asked = true;
    if (g_thread.joinable()) g_thread.join();
}
extern "C" bool sim_running(void) { return g_running; }

extern "C" void sim_start(const char* code) {
    static bool ready = false;
    sim_stop();
    if (!ready) {
        sim_init();
        for (int32_t& v : g_outside) v = OPEN;
        g_adc[0] = g_adc[1] = g_adc[2] = 2048;
        g_adc[4] = 876;
        ready = true;
    }
    std::strncpy(sim_source(), code, 16 * 1024);
    sim_source()[16 * 1024] = 0;
    g_output.clear();
    g_ended = false;
    g_asked = false;
    g_running = true;
    g_thread = std::thread([] {
        g_start = std::chrono::steady_clock::now();
        const int error = sim_run();
        std::lock_guard<std::mutex> hold(g_lock);
        g_error = error;
        g_line = (int)sim_error_line();
        g_message = std::string(sim_error_name(error));
        if (*sim_error_detail()) g_message += std::string(": ") + sim_error_detail();
        g_ended = true;
        g_running = false;
    });
}

extern "C" int sim_take_output(char* out, int max) {
    std::lock_guard<std::mutex> hold(g_lock);
    const int n = (int)g_output.size() < max ? (int)g_output.size() : max;
    std::memcpy(out, g_output.data(), n);
    g_output.erase(0, n);
    return n;
}
extern "C" void sim_pins(int32_t level[30], int32_t mode[30]) {
    std::lock_guard<std::mutex> hold(g_lock);
    memcpy(level, g_level, sizeof(g_level));
    memcpy(mode, g_mode, sizeof(g_mode));
}
extern "C" void sim_set_pin(int pin, int level) {
    std::lock_guard<std::mutex> hold(g_lock);
    if (pin >= 0 && pin < PINS) g_outside[pin] = level;
}
extern "C" void sim_set_adc(int channel, int value) {
    std::lock_guard<std::mutex> hold(g_lock);
    if (channel >= 0 && channel < 4) g_adc[channel] = value;
}
extern "C" bool sim_take_end(int* error, int* line, char* message, int max) {
    std::lock_guard<std::mutex> hold(g_lock);
    if (!g_ended) return false;
    g_ended = false;
    *error = g_error;
    *line = g_line;
    std::strncpy(message, g_message.c_str(), max - 1);
    message[max - 1] = 0;
    return true;
}
