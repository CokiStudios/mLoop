// CS SeriaLink for Looping: talk to a Pico running MicroLoop (games, tools).
// RP I/O: stop, restart, reboot and update the board.
// Habla con una Pico con MicroLoop. Protocol: MicroLoop/src/serialink/serialink.c
#pragma once

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iterator>
#include <string>
#include <vector>
#include <cctype>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#else
#include <atomic>
#include <chrono>
#include <deque>
#include <fstream>
#include <mutex>
#include <thread>
#if defined(_WIN32)
#include <windows.h>
#include <setupapi.h>
#include <winusb.h>
#elif defined(__APPLE__)
#include <CoreFoundation/CoreFoundation.h>
#include <IOKit/IOCFPlugIn.h>
#include <IOKit/IOKitLib.h>
#include <IOKit/usb/IOUSBLib.h>
#undef nil // MacTypes defines it, Value::nil() needs the name
#elif defined(__linux__)
#include <dirent.h>
#include <fcntl.h>
#include <cerrno>
#include <cstdlib>
#include <linux/usbdevice_fs.h>
#include <sys/ioctl.h>
#include <unistd.h>
#endif
#endif

namespace looping {
namespace serialink {

enum Order : uint8_t { OPEN = 0x01, CLOSE = 0x02, STOP = 0x10, RESTART = 0x11, REBOOT = 0x12, BOOTSEL = 0x13, INFO = 0x14, SELF_UPDATE = 0x15, ROLLBACK = 0x16 };

#ifdef __EMSCRIPTEN__
// In a browser the page does the USB part: assets/js/cs-serialink.js
EM_JS(int, sl_js_connected, (), { return globalThis.csSeriaLink?.connected ? 1 : 0; });
EM_JS(int, sl_js_open, (), { globalThis.csSeriaLink?.connect(); return globalThis.csSeriaLink?.connected ? 1 : 0; });
EM_JS(void, sl_js_read, (char* out, int max), { stringToUTF8(globalThis.csSeriaLink?.read() ?? "", out, max); });
EM_JS(int, sl_js_send, (const char* text), { if (!globalThis.csSeriaLink?.connected) return 0; globalThis.csSeriaLink.send(UTF8ToString(text)); return 1; });
EM_JS(int, sl_js_order, (const char* name), { if (!globalThis.csSeriaLink?.connected) return 0; globalThis.csSeriaLink.order(UTF8ToString(name)); return 1; });
EM_JS(void, sl_js_version, (char* out, int max), { stringToUTF8(globalThis.csSeriaLink?.version ?? "", out, max); });

inline bool open() { return sl_js_open(); }
inline bool connected() { return sl_js_connected(); }
inline std::string read() { char line[512]; sl_js_read(line, sizeof(line)); return line; }
inline bool send(const std::string& text) { return sl_js_send(text.c_str()); }
inline bool order(Order o) {
    return sl_js_order(o == STOP ? "stop" : o == RESTART ? "restart" : o == REBOOT ? "reboot" : "bootsel");
}
inline std::string version() { char v[16]; sl_js_version(v, sizeof(v)); return v; }
inline void close() {}
inline bool update(const std::string&) { return false; } // the page updates the board
inline std::string latest() { return ""; }
inline bool rollback() { return false; }
inline bool open(const std::string&) { return open(); } // the page picks the board
inline std::vector<std::string> serials() { return {}; }
inline std::string linked() { return ""; }
inline bool link(const std::string&) { return false; }
inline bool unlink() { return false; }
inline std::string problem() { return connected() ? "" : "conecta la placa desde la pagina"; }

#else

// ---- One small USB backend per system / un backend por sistema ----

struct Usb {
#if defined(_WIN32)
    HANDLE file = INVALID_HANDLE_VALUE;
    WINUSB_INTERFACE_HANDLE usb = nullptr;

    // With no serial, the first board. The serial is the chip id, cpu.id()
    bool open(const std::string& serial = "") {
        std::vector<Board> all = boards();
        std::string path;
        for (const Board& b : all)
            if (serial.empty() || b.serial == serial) { path = b.path; break; }
        if (path.empty()) return false;
        file = CreateFileA(path.c_str(), GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE,
                           nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL | FILE_FLAG_OVERLAPPED, nullptr);
        if (file == INVALID_HANDLE_VALUE) return false;
        if (!WinUsb_Initialize(file, &usb)) { close(); return false; }
        ULONG ms = 100;
        WinUsb_SetPipePolicy(usb, 0x81, PIPE_TRANSFER_TIMEOUT, sizeof(ms), &ms);
        return true;
    }
    struct Board { std::string serial, path; };
    static std::vector<Board> boards() {
        static const GUID guid = {0x7C531A9E, 0x4D2B, 0x4F68, {0x9B, 0x1C, 0x2E, 0x8A, 0x5D, 0x7F, 0x3C, 0x64}};
        std::vector<Board> found;
        HDEVINFO list = SetupDiGetClassDevsA(&guid, nullptr, nullptr, DIGCF_PRESENT | DIGCF_DEVICEINTERFACE);
        if (list == INVALID_HANDLE_VALUE) return found;
        SP_DEVICE_INTERFACE_DATA item = {};
        item.cbSize = sizeof(item);
        for (DWORD i = 0; SetupDiEnumDeviceInterfaces(list, nullptr, &guid, i, &item); ++i) {
            alignas(SP_DEVICE_INTERFACE_DETAIL_DATA_A) char room[1024];
            auto* detail = reinterpret_cast<SP_DEVICE_INTERFACE_DETAIL_DATA_A*>(room);
            detail->cbSize = sizeof(*detail);
            if (!SetupDiGetDeviceInterfaceDetailA(list, &item, detail, sizeof(room), nullptr, nullptr)) continue;
            const std::string path = detail->DevicePath; // \\?\usb#vid_2e8a&pid_4353#SERIAL#{guid}
            const size_t first = path.find('#'), second = path.find('#', first + 1), third = path.find('#', second + 1);
            if (third == std::string::npos) continue;
            std::string serial = path.substr(second + 1, third - second - 1);
            for (char& c : serial) c = static_cast<char>(std::toupper(static_cast<unsigned char>(c)));
            found.push_back({serial, path});
        }
        SetupDiDestroyDeviceInfoList(list);
        return found;
    }
    int control(bool in, uint8_t request, uint16_t value, void* data, uint16_t len) {
        WINUSB_SETUP_PACKET p = {static_cast<UCHAR>(in ? 0xC1 : 0x41), request, value, 0, len};
        ULONG done = 0;
        return WinUsb_ControlTransfer(usb, p, static_cast<PUCHAR>(data), len, &done, nullptr) ? static_cast<int>(done) : -1;
    }
    int read(char* out, int max) { // 0 = nothing yet, -1 = gone
        ULONG done = 0;
        if (WinUsb_ReadPipe(usb, 0x81, reinterpret_cast<PUCHAR>(out), max, &done, nullptr)) return static_cast<int>(done);
        return GetLastError() == ERROR_SEM_TIMEOUT ? 0 : -1;
    }
    bool write(const char* data, int len) {
        ULONG done = 0;
        return WinUsb_WritePipe(usb, 0x01, reinterpret_cast<PUCHAR>(const_cast<char*>(data)), len, &done, nullptr) &&
               done == static_cast<ULONG>(len);
    }
    void interrupt() {}
    void close() {
        if (usb) WinUsb_Free(usb);
        if (file != INVALID_HANDLE_VALUE) CloseHandle(file);
        usb = nullptr;
        file = INVALID_HANDLE_VALUE;
    }
#elif defined(__APPLE__)
    IOUSBInterfaceInterface** usb = nullptr;
    UInt8 in_pipe = 0, out_pipe = 0;

    static std::string serial_of(io_service_t service) {
        char text[64] = {};
        CFTypeRef value = IORegistryEntrySearchCFProperty(service, kIOServicePlane, CFSTR("USB Serial Number"), nullptr,
                                                          kIORegistryIterateRecursively | kIORegistryIterateParents);
        if (!value) return "";
        if (CFGetTypeID(value) == CFStringGetTypeID())
            CFStringGetCString(static_cast<CFStringRef>(value), text, sizeof(text), kCFStringEncodingUTF8);
        CFRelease(value);
        return text;
    }
    static io_iterator_t interfaces() {
        CFMutableDictionaryRef match = IOServiceMatching("IOUSBHostInterface");
        CFMutableDictionaryRef props = CFDictionaryCreateMutable(nullptr, 0, &kCFTypeDictionaryKeyCallBacks,
                                                                 &kCFTypeDictionaryValueCallBacks);
        auto set = [&](const char* key, int value) {
            CFStringRef k = CFStringCreateWithCString(nullptr, key, kCFStringEncodingUTF8);
            CFNumberRef v = CFNumberCreate(nullptr, kCFNumberIntType, &value);
            CFDictionarySetValue(props, k, v);
            CFRelease(k);
            CFRelease(v);
        };
        set("idVendor", 0x2e8a);
        set("idProduct", 0x4353);
        set("bInterfaceNumber", 0);
        CFDictionarySetValue(match, CFSTR("IOPropertyMatch"), props);
        CFRelease(props);
        io_iterator_t all = 0;
        IOServiceGetMatchingServices(0, match, &all); // releases match
        return all;
    }
    struct Board { std::string serial; };
    static std::vector<Board> boards() {
        std::vector<Board> found;
        const io_iterator_t all = interfaces();
        while (io_service_t service = IOIteratorNext(all)) {
            found.push_back({serial_of(service)});
            IOObjectRelease(service);
        }
        IOObjectRelease(all);
        return found;
    }
    // With no serial, the first board. The serial is the chip id, cpu.id()
    bool open(const std::string& serial = "") {
        const io_iterator_t all = interfaces();
        io_service_t service = IOIteratorNext(all);
        while (service && !serial.empty() && serial_of(service) != serial) {
            IOObjectRelease(service);
            service = IOIteratorNext(all);
        }
        IOObjectRelease(all);
        if (!service) return false;
        IOCFPlugInInterface** plugin = nullptr;
        SInt32 score = 0;
        IOCreatePlugInInterfaceForService(service, kIOUSBInterfaceUserClientTypeID, kIOCFPlugInInterfaceID, &plugin, &score);
        IOObjectRelease(service);
        if (!plugin) return false;
        (*plugin)->QueryInterface(plugin, CFUUIDGetUUIDBytes(kIOUSBInterfaceInterfaceID), reinterpret_cast<LPVOID*>(&usb));
        (*plugin)->Release(plugin);
        if (!usb) return false;
        if ((*usb)->USBInterfaceOpen(usb) != kIOReturnSuccess) { // another program has it
            (*usb)->Release(usb);
            usb = nullptr;
            return false;
        }
        UInt8 count = 0;
        (*usb)->GetNumEndpoints(usb, &count);
        for (UInt8 i = 1; i <= count; ++i) {
            UInt8 direction = 0, number = 0, type = 0, interval = 0;
            UInt16 size = 0;
            (*usb)->GetPipeProperties(usb, i, &direction, &number, &type, &size, &interval);
            if (type != kUSBBulk) continue;
            if (direction == kUSBIn) in_pipe = i;
            else out_pipe = i;
        }
        if (!in_pipe || !out_pipe) { close(); return false; }
        return true;
    }
    int control(bool in, uint8_t request, uint16_t value, void* data, uint16_t len) {
        IOUSBDevRequest r = {};
        r.bmRequestType = in ? 0xC1 : 0x41;
        r.bRequest = request;
        r.wValue = value;
        r.wLength = len;
        r.pData = data;
        return (*usb)->ControlRequest(usb, 0, &r) == kIOReturnSuccess ? static_cast<int>(r.wLenDone) : -1;
    }
    int read(char* out, int max) { // blocks until data, interrupt() ends it
        UInt32 done = static_cast<UInt32>(max);
        return (*usb)->ReadPipe(usb, in_pipe, out, &done) == kIOReturnSuccess ? static_cast<int>(done) : -1;
    }
    bool write(const char* data, int len) {
        return (*usb)->WritePipe(usb, out_pipe, const_cast<char*>(data), static_cast<UInt32>(len)) == kIOReturnSuccess;
    }
    void interrupt() { if (usb) (*usb)->AbortPipe(usb, in_pipe); }
    void close() {
        if (!usb) return;
        (*usb)->USBInterfaceClose(usb);
        (*usb)->Release(usb);
        usb = nullptr;
    }
#elif defined(__linux__)
    int fd = -1;

    struct Board { std::string serial, path; };
    static std::vector<Board> boards() {
        std::vector<Board> found;
        DIR* dir = opendir("/sys/bus/usb/devices");
        if (!dir) return found;
        while (dirent* e = readdir(dir)) {
            std::string base = std::string("/sys/bus/usb/devices/") + e->d_name + "/";
            auto value = [&](const char* name) { std::ifstream f(base + name); std::string v; f >> v; return v; };
            if (value("idVendor") != "2e8a" || value("idProduct") != "4353") continue;
            char path[64];
            std::snprintf(path, sizeof(path), "/dev/bus/usb/%03d/%03d", std::stoi(value("busnum")), std::stoi(value("devnum")));
            found.push_back({value("serial"), path});
        }
        closedir(dir);
        return found;
    }
    bool open(const std::string& serial = "") { // needs a udev rule for 2e8a:4353
        std::string node;
        for (const Board& b : boards())
            if (serial.empty() || b.serial == serial) { node = b.path; break; }
        if (node.empty()) return false;
        fd = ::open(node.c_str(), O_RDWR);
        unsigned int interface = 0;
        if (fd < 0 || ioctl(fd, USBDEVFS_CLAIMINTERFACE, &interface) < 0) { close(); return false; }
        return true;
    }
    int control(bool in, uint8_t request, uint16_t value, void* data, uint16_t len) {
        usbdevfs_ctrltransfer t = {static_cast<uint8_t>(in ? 0xC1 : 0x41), request, value, 0, len, 1000, data};
        return ioctl(fd, USBDEVFS_CONTROL, &t);
    }
    int read(char* out, int max) {
        usbdevfs_bulktransfer t = {0x81, static_cast<unsigned int>(max), 100, out};
        int n = ioctl(fd, USBDEVFS_BULK, &t);
        return n >= 0 ? n : errno == ETIMEDOUT ? 0 : -1;
    }
    bool write(const char* data, int len) {
        usbdevfs_bulktransfer t = {0x01, static_cast<unsigned int>(len), 1000, const_cast<char*>(data)};
        return ioctl(fd, USBDEVFS_BULK, &t) == len;
    }
    void interrupt() {}
    void close() {
        if (fd >= 0) ::close(fd);
        fd = -1;
    }
#else
    struct Board { std::string serial; };
    static std::vector<Board> boards() { return {}; }
    bool open(const std::string& = "") { return false; }
    int control(bool, uint8_t, uint16_t, void*, uint16_t) { return -1; }
    int read(char*, int) { return -1; }
    bool write(const char*, int) { return false; }
    void interrupt() {}
    void close() {}
#endif
};

// ---- The linked board / la placa vinculada ----

inline std::string link_file() {
    const char* home = std::getenv("HOME");
    if (!home) home = std::getenv("USERPROFILE");
    return std::string(home ? home : ".") + "/.looping-serialink";
}
inline std::string linked() {
    std::ifstream f(link_file());
    std::string serial;
    f >> serial;
    return serial;
}
inline bool link(const std::string& serial) {
    std::ofstream f(link_file(), std::ios::trunc);
    f << serial << "\n";
    return f.good();
}
inline bool unlink() { return std::remove(link_file().c_str()) == 0; }
inline std::vector<std::string> serials() {
    std::vector<std::string> found;
    for (const auto& board : Usb::boards()) found.push_back(board.serial);
    return found;
}

// A thread keeps reading, so a game loop never waits / el juego nunca espera
class Link {
public:
    static Link& get() {
        static Link link;
        return link;
    }
    ~Link() { close(); }

    // With no serial: the linked board, or the first one
    bool open(const std::string& wanted = "") {
        if (alive_ && (wanted.empty() || wanted == serial_)) return true;
        close();
        const std::string serial = wanted.empty() ? linked() : wanted;
        if (!usb_.open(serial)) return false;
        if (usb_.control(false, OPEN, 0x4353, nullptr, 0) < 0) { usb_.close(); return false; }
        serial_ = serial;
        opened_ = true;
        alive_ = true;
        reader_ = std::thread([this] {
            char chunk[64];
            std::string line;
            while (alive_) {
                int n = usb_.read(chunk, sizeof(chunk));
                if (n < 0) break; // unplugged
                for (int i = 0; i < n; ++i) {
                    if (chunk[i] == '\r') continue;
                    if (chunk[i] != '\n' && line.size() < 511) { line += chunk[i]; continue; }
                    std::lock_guard<std::mutex> hold(mutex_);
                    lines_.push_back(line);
                    if (lines_.size() > 256) lines_.pop_front(); // keep the newest
                    line.clear();
                }
            }
            alive_ = false;
        });
        return true;
    }
    bool connected() const { return alive_; }
    std::string read() {
        std::lock_guard<std::mutex> hold(mutex_);
        if (lines_.empty()) return "";
        std::string line = lines_.front();
        lines_.pop_front();
        return line;
    }
    bool send(const std::string& text) {
        std::string line = text + "\n";
        return alive_ && usb_.write(line.data(), static_cast<int>(line.size()));
    }
    bool write(const char* data, int len) { return alive_ && usb_.write(data, len); }
    bool order(Order o) { return alive_ && usb_.control(false, o, 0, nullptr, 0) >= 0; }
    std::string version() {
        char v[16] = {};
        int n = alive_ ? usb_.control(true, INFO, 0, v, sizeof(v) - 1) : -1;
        return n > 0 ? std::string(v, static_cast<size_t>(n)) : "";
    }
    void close() {
        if (!opened_) return;
        bool was = alive_.exchange(false);
        if (was) usb_.control(false, CLOSE, 0, nullptr, 0);
        usb_.interrupt();
        if (reader_.joinable()) reader_.join();
        usb_.close();
        opened_ = false;
        lines_.clear();
    }

private:
    Usb usb_;
    std::thread reader_;
    std::mutex mutex_;
    std::deque<std::string> lines_;
    std::string serial_;
    std::atomic<bool> alive_{false};
    bool opened_ = false;
};

inline bool open(const std::string& serial = "") { return Link::get().open(serial); }
inline bool connected() { return Link::get().connected(); }
inline std::string read() { return Link::get().read(); }
inline bool send(const std::string& text) { return Link::get().send(text); }
inline bool order(Order o) { return Link::get().order(o); }
inline std::string version() { return Link::get().version(); }
inline void close() { Link::get().close(); }

// Why open() failed, "" when connected / por qué no conecta
inline std::string problem() {
    if (connected()) return "";
    const std::vector<std::string> found = serials();
    if (found.empty()) return "no hay ninguna Pico con MicroLoop conectada (revisa que el cable sea de datos)";
    const std::string mine = linked();
    bool there = mine.empty();
    for (const std::string& serial : found) there = there || serial == mine;
    if (!there) return "la Pico vinculada (" + mine + ") no esta conectada; usa 'vincular' en looping";
#if defined(__linux__)
    return "no se pudo abrir: cierrala en Blocks o mLIDE, o falta la regla udev para 2e8a:4353";
#else
    return "la Pico esta ocupada: desconectala en Blocks, mLIDE u otro programa";
#endif
}

// The RPI-RP2 drive of a board in BOOTSEL, or "" / la unidad de la placa
inline std::string boot_drive() {
    auto has = [](const std::string& dir) { return std::ifstream(dir + "/INFO_UF2.TXT").good(); };
#if defined(_WIN32)
    for (char letter = 'D'; letter <= 'Z'; ++letter) {
        std::string root = std::string(1, letter) + ":";
        if (has(root)) return root;
    }
#else
    const char* user = std::getenv("USER");
    std::string name = user ? user : "";
    for (const std::string& dir : {std::string("/Volumes/RPI-RP2"), "/media/" + name + "/RPI-RP2", "/run/media/" + name + "/RPI-RP2"})
        if (has(dir)) return dir;
#endif
    return "";
}

// ---- Updates from the cloud / actualizaciones desde la nube ----

#define SL_CLOUD "https://edu.cokistudios.com/blocks/"

// Downloads with the system's curl (macOS, Windows 10+, Linux)
inline bool download(const std::string& file, const std::string& to) {
    const std::string command = "curl -fsSL --max-time 30 -o \"" + to + "\" " SL_CLOUD + file;
    return std::system(command.c_str()) == 0;
}
inline std::string temp_file(const char* name) {
#if defined(_WIN32)
    const char* dir = std::getenv("TEMP");
    return std::string(dir ? dir : ".") + "\\" + name;
#else
    const char* dir = std::getenv("TMPDIR");
    return std::string(dir ? dir : "/tmp") + "/" + name;
#endif
}
inline std::string manifest_value(const std::string& json, const std::string& key) {
    size_t at = json.find("\"" + key + "\"");
    if (at == std::string::npos) return "";
    at = json.find_first_not_of(" :\"", at + key.size() + 2);
    size_t end = json.find_first_of("\",}\n", at);
    return at == std::string::npos ? "" : json.substr(at, end - at);
}
inline std::string manifest() {
    const std::string path = temp_file("mloop.json");
    if (!download("mloop.json", path)) return "";
    std::ifstream f(path);
    return std::string(std::istreambuf_iterator<char>(f), std::istreambuf_iterator<char>());
}
// The newest MicroLoop published, "" without internet
inline std::string latest() { return manifest_value(manifest(), "version"); }

// MicroLoop 0.5 or newer takes mloop.bin over SeriaLink and installs it itself
inline bool self_update(const std::string& image) {
    Link& link = Link::get();
    auto answer = [&]() -> std::string { // the next "SLU ..." line
        for (int i = 0; i < 1000 && link.connected(); ++i) {
            const std::string line = link.read();
            const size_t at = line.find("SLU "); // may follow the "mloop> " prompt
            if (at != std::string::npos) return line.substr(at + 4);
            if (line.empty()) std::this_thread::sleep_for(std::chrono::milliseconds(10));
        }
        return "";
    };
    uint32_t crc = 0xffffffffu;
    for (unsigned char byte : image) {
        crc ^= byte;
        for (int k = 0; k < 8; ++k) crc = (crc >> 1) ^ (0xedb88320u & (0u - (crc & 1)));
    }
    const uint32_t header[2] = {static_cast<uint32_t>(image.size()), ~crc};
    while (!link.read().empty()) {}
    if (!link.order(SELF_UPDATE) || answer() != "ready") return false;
    if (!link.write(reinterpret_cast<const char*>(header), sizeof(header)) || answer() != "next") return false;
    for (size_t at = 0; at < image.size(); at += 4096) {
        const int n = static_cast<int>(image.size() - at < 4096 ? image.size() - at : 4096);
        if (!link.write(image.data() + at, n) || answer() != "next") return false;
    }
    if (answer() != "done") return false;
    std::this_thread::sleep_for(std::chrono::seconds(4)); // it installs and reboots
    close();
    for (int i = 0; i < 50; ++i) {
        if (open()) return true;
        std::this_thread::sleep_for(std::chrono::milliseconds(200));
    }
    return false;
}
// Back to the firmware before the last update. MicroLoop 0.6 or newer
inline bool rollback() {
    Link& link = Link::get();
    while (!link.read().empty()) {}
    if (!link.order(ROLLBACK)) return false;
    for (int i = 0; i < 2000 && link.connected(); ++i) {
        const std::string line = link.read();
        if (line.find("SLU ") != std::string::npos) {
            if (line.find("SLU done") == std::string::npos) return false;
            std::this_thread::sleep_for(std::chrono::seconds(4));
            close();
            for (int k = 0; k < 50 && !open(); ++k) std::this_thread::sleep_for(std::chrono::milliseconds(200));
            return connected();
        }
        if (line.empty()) std::this_thread::sleep_for(std::chrono::milliseconds(10));
    }
    return false;
}
inline std::string read_file(const std::string& path) {
    std::ifstream f(path, std::ios::binary);
    return std::string(std::istreambuf_iterator<char>(f), std::istreambuf_iterator<char>());
}

// Puts a new MicroLoop on the board. With no file, gets the newest one.
// .bin goes over SeriaLink; .uf2 goes to the BOOTSEL drive
inline bool update(const std::string& uf2) {
    std::string file = uf2;
    if (file.empty()) {
        const std::string cloud = manifest();
        const std::string version_out = manifest_value(cloud, "version");
        if (version_out.empty()) return false;          // no internet
        const std::string has = version();
        if (version_out == has) return true;            // already up to date
        if (!has.empty() && std::stod(has) >= 0.5) {    // updates itself
            const std::string bin = temp_file("mloop.bin");
            const size_t at = cloud.find("\"bin\"");
            if (at == std::string::npos || !download("mloop.bin", bin)) return false;
            const std::string image = read_file(bin);
            if (std::to_string(image.size()) != manifest_value(cloud.substr(at), "size")) return false;
            return self_update(image);
        }
        file = temp_file("mloop.uf2");
        if (!download("mloop.uf2", file)) return false;
        std::ifstream check(file, std::ios::binary | std::ios::ate);
        if (!check || std::to_string(static_cast<long long>(check.tellg())) != manifest_value(cloud, "size")) return false;
    }
    if (file.size() > 4 && file.compare(file.size() - 4, 4, ".bin") == 0) return self_update(read_file(file));
    std::ifstream from(file, std::ios::binary);
    char magic[4] = {};
    if (!from.read(magic, 4) || std::memcmp(magic, "UF2\n", 4) != 0) return false;
    from.seekg(0);
    if (connected()) order(BOOTSEL);
    std::string drive;
    for (int i = 0; i < 50 && (drive = boot_drive()).empty(); ++i) std::this_thread::sleep_for(std::chrono::milliseconds(200));
    close();
    if (drive.empty()) return false;
    std::ofstream to(drive + "/mloop.uf2", std::ios::binary);
    to << from.rdbuf();
    to.flush();
    return to.good();
}

#endif

} // namespace serialink
} // namespace looping
