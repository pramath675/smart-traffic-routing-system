# SmartRoute Build, Verification, WASM & Benchmark Makefile

CC      ?= gcc
EMCC    ?= emcc
CFLAGS  := -std=c17 -O3 -Wall -Wextra -Werror
SANFLAGS := -std=c17 -O2 -g -fsanitize=address,undefined -Wall -Wextra -Werror
COVFLAGS := -std=c17 -O0 -g --coverage -Wall -Wextra

CORE_SRCS := core/src/graph.c core/src/queues_cache.c core/src/routing.c core/src/sim.c
TEST_SRC  := core/tests/test_smartroute.c
BENCH_SRC := core/src/bench_main.c
WASM_SRC  := core/src/wasm_bridge.c

.PHONY: all test asan coverage bench data report wasm web-build clean

all: test bench data report web-build

core/build:
	mkdir -p core/build report/results

test: core/build
	$(CC) $(CFLAGS) $(CORE_SRCS) $(TEST_SRC) -lm -o core/build/test_smartroute
	./core/build/test_smartroute

asan: core/build
	$(CC) $(SANFLAGS) $(CORE_SRCS) $(TEST_SRC) -lm -o core/build/test_smartroute_asan
	./core/build/test_smartroute_asan

coverage: core/build
	$(CC) $(COVFLAGS) $(CORE_SRCS) $(TEST_SRC) -lm -o core/build/test_smartroute_cov
	./core/build/test_smartroute_cov
	gcov -n core/build/test_smartroute_cov-graph.gcno core/build/test_smartroute_cov-queues_cache.gcno core/build/test_smartroute_cov-routing.gcno core/build/test_smartroute_cov-sim.gcno

bench: core/build
	$(CC) $(CFLAGS) $(CORE_SRCS) $(BENCH_SRC) -lm -o core/build/bench_smartroute
	./core/build/bench_smartroute

data:
	node data/import_osm_bengaluru.mjs

report: bench
	node report/generate_report.mjs

wasm: core/build
	$(EMCC) -std=c17 -O3 $(CORE_SRCS) $(WASM_SRC) \
		-s WASM=1 \
		-s EXPORTED_FUNCTIONS='["_sr_wasm_init_synthetic","_sr_wasm_route","_sr_wasm_last_visited","_sr_wasm_last_elapsed_us","_sr_wasm_step_sim"]' \
		-s ALLOW_MEMORY_GROWTH=1 \
		-o core/build/smartroute.js

web-build:
	npm run build

clean:
	rm -rf core/build dist
