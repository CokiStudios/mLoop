// C face of the simulator and of CS SeriaLink, for Swift.
#pragma once
#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

// Simulator: one Pico at a time, on its own thread
void sim_start(const char* code);
void sim_stop(void);
bool sim_running(void);
int  sim_take_output(char* out, int max);
void sim_pins(int32_t level[30], int32_t mode[30]);
void sim_set_pin(int pin, int level); // 0, or 2 = not connected
void sim_set_adc(int channel, int value);
bool sim_take_end(int* error, int* line, char* message, int max);

// Board over CS SeriaLink
void board_list(char* out, int max);
bool board_open(const char* serial);
void board_close(void);
bool board_connected(void);
int  board_take(char* out, int max);
bool board_write(const void* data, int length);
bool board_order(uint8_t order);
bool board_version(char* out, int max);

#ifdef __cplusplus
}
#endif
