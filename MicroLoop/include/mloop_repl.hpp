// MicroLoop (mLoop) REPL buffer: joins lines until every block is closed.
// Junta líneas hasta que se cierren todos los bloques.
#ifndef MLOOP_REPL_HPP
#define MLOOP_REPL_HPP

#include <stddef.h>
#include <string.h>

#ifndef MLOOP_REPL_BUF
#define MLOOP_REPL_BUF 2048
#endif

namespace mloop {

class Repl {
public:
    // Returns the code to run, or nullptr while a block is still open.
    const char* feed(const char* line) {
        size_t n = strlen(line);
        if (len_ + n + 2 > sizeof(buf_)) {
            clear(); // too long: drop it / demasiado largo
            return nullptr;
        }
        memcpy(buf_ + len_, line, n);
        len_ += n;
        buf_[len_++] = '\n';
        buf_[len_] = '\0';
        return open_brackets() > 0 ? nullptr : buf_;
    }

    bool pending() const { return len_ > 0; }
    void clear() { len_ = 0; buf_[0] = '\0'; }

private:
    char buf_[MLOOP_REPL_BUF] = {};
    size_t len_ = 0;

    // Brackets inside strings and comments do not count
    int open_brackets() const {
        int depth = 0;
        char str = 0; // open quote
        bool comment = false;
        for (size_t i = 0; i < len_; ++i) {
            char c = buf_[i];
            if (c == '\n') { comment = false; str = 0; }
            else if (comment) continue;
            else if (str) {
                if (c == '\\') ++i;
                else if (c == str) str = 0;
            }
            else if (c == '"' || c == '\'') str = c;
            else if (c == '#' || (c == '/' && buf_[i + 1] == '/')) comment = true;
            else if (c == '{' || c == '(' || c == '[') ++depth;
            else if (c == '}' || c == ')' || c == ']') --depth;
        }
        return depth;
    }
};

} // namespace mloop

#endif // MLOOP_REPL_HPP
