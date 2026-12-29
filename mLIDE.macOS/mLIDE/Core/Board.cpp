// The board over CS SeriaLink. It reuses the USB backend of Looping.
#include "../../../LoopingEngine/cpp/LoopingSeriaLink.hpp"
#include "Core.h"

using looping::serialink::Usb;

namespace {
Usb g_usb;
std::thread& g_reader = *new std::thread; // never destroyed: quitting must not wait
std::mutex g_lock;
std::string g_heard;
std::atomic<bool> g_alive{false};
bool g_opened = false;
}

extern "C" void board_close(void) {
    if (!g_opened) return;
    if (g_alive.exchange(false)) g_usb.control(false, looping::serialink::CLOSE, 0, nullptr, 0);
    g_usb.interrupt();
    if (g_reader.joinable()) g_reader.join();
    g_usb.close();
    g_opened = false;
}
// The chip ids of the connected boards, one per line
extern "C" void board_list(char* out, int max) {
    std::string all;
    for (const auto& b : Usb::boards()) all += b.serial + "\n";
    std::strncpy(out, all.c_str(), max - 1);
    out[max - 1] = 0;
}
// serial "" = the first one
extern "C" bool board_open(const char* serial) {
    board_close();
    if (!g_usb.open(serial)) return false;
    if (g_usb.control(false, looping::serialink::OPEN, 0x4353, nullptr, 0) < 0) { g_usb.close(); return false; }
    g_heard.clear();
    g_opened = true;
    g_alive = true;
    g_reader = std::thread([] {
        char chunk[64];
        while (g_alive) {
            const int n = g_usb.read(chunk, sizeof(chunk));
            if (n < 0) break; // unplugged
            std::lock_guard<std::mutex> hold(g_lock);
            g_heard.append(chunk, n);
            if (g_heard.size() > 65536) g_heard.erase(0, g_heard.size() - 32768);
        }
        g_alive = false;
    });
    return true;
}
extern "C" bool board_connected(void) { return g_alive; }
extern "C" int board_take(char* out, int max) {
    std::lock_guard<std::mutex> hold(g_lock);
    const int n = (int)g_heard.size() < max ? (int)g_heard.size() : max;
    std::memcpy(out, g_heard.data(), n);
    g_heard.erase(0, n);
    return n;
}
extern "C" bool board_write(const void* data, int length) {
    return g_alive && g_usb.write(static_cast<const char*>(data), length);
}
extern "C" bool board_order(uint8_t order) { return g_alive && g_usb.control(false, order, 0, nullptr, 0) >= 0; }
extern "C" bool board_version(char* out, int max) {
    const int n = g_alive ? g_usb.control(true, looping::serialink::INFO, 0, out, (uint16_t)(max - 1)) : -1;
    out[n > 0 ? n : 0] = 0;
    return n > 0;
}
