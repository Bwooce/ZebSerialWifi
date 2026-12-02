# Host unit tests for the pure parsers in main/. No ESP-IDF needed.
# Apple clang 21 with the MacOSX27 SDK fails to link these tests (libSystem.tbd), so prefer Homebrew LLVM when present.
# Elsewhere set the compiler on the command line, for example make CC=clang (CI on Linux). It needs ASan and UBSan.
ifeq ($(origin CC),default)
LLVM_CLANG := $(wildcard /opt/homebrew/opt/llvm/bin/clang)
ifneq ($(LLVM_CLANG),)
CC = $(LLVM_CLANG)
endif
endif
CFLAGS = -std=c11 -Wall -Wextra -Werror -g -fsanitize=address,undefined -I../main -DFIXTURE_DIR='"$(CURDIR)/fixtures"'
# glibc declares strlcpy only outside strict ISO C (Ubuntu 24.04 and later)
ifeq ($(shell uname -s),Linux)
CFLAGS += -D_DEFAULT_SOURCE
endif
SRCS = test_main.c ../main/zpl_status.c ../main/urlcodec.c ../main/netcfg.c ../main/log_line.c ../main/test_label.c ../main/temp_alarm.c ../main/store_name.c ../main/label_last.c ../main/store_boot.c

all: build/test_main
	./build/test_main

build/test_main: $(SRCS) ../main/zpl_status.h ../main/urlcodec.h ../main/netcfg.h ../main/log_line.h ../main/test_label.h ../main/temp_alarm.h ../main/store_name.h ../main/label_last.h ../main/store_boot.h ../main/zpl_units.h fixtures/gx430t_hh.bin
	mkdir -p build
	$(CC) $(CFLAGS) -o $@ $(SRCS)

clean:
	rm -rf build

.PHONY: all clean
