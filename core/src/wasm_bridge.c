/**
 * SmartRoute Emscripten WebAssembly Export Wrapper (/core/src/wasm_bridge.c)
 *
 * Exposes flat C ABI entry points for compiling the C17 engine to WebAssembly
 * via `emcc` (see `make wasm` in Makefile).
 */

#include "../include/smartroute.h"
#include <stdlib.h>

static GraphList* g_wasm_graph = NULL;
static ALTPrecomputation* g_wasm_alt = NULL;
static LRUCache* g_wasm_cache = NULL;
static TrafficSimulation* g_wasm_sim = NULL;
static RouteResult g_last_result;

int32_t sr_wasm_init_synthetic(int32_t num_nodes, int32_t num_vehicles) {
    if (g_wasm_sim) sim_destroy(g_wasm_sim);
    if (g_wasm_alt) alt_destroy(g_wasm_alt);
    if (g_wasm_cache) lru_cache_destroy(g_wasm_cache);
    if (g_wasm_graph) graph_list_destroy(g_wasm_graph);

    g_wasm_graph = generate_synthetic_city_graph(num_nodes, 0.0, 0xB39A5200u);
    if (!g_wasm_graph) return -1;
    g_wasm_cache = lru_cache_create(1024, 2048);
    graph_list_attach_cache(g_wasm_graph, g_wasm_cache);
    g_wasm_alt = alt_precompute(g_wasm_graph, SR_ALT_LANDMARKS);
    g_wasm_sim = sim_create(g_wasm_graph, g_wasm_alt, g_wasm_cache, num_vehicles, SR_CTRL_ADAPTIVE, 0xCAFE1234u);
    return g_wasm_graph->num_nodes;
}

double sr_wasm_route(int32_t algo, int32_t src, int32_t dst, int32_t use_cache) {
    if (!g_wasm_graph) return -1.0;
    bool ok = route_graph_list(
        g_wasm_graph,
        g_wasm_alt,
        use_cache ? g_wasm_cache : NULL,
        (RoutingAlgo)algo,
        src,
        dst,
        &g_last_result
    );
    return ok ? g_last_result.total_cost : -1.0;
}

int32_t sr_wasm_last_visited(void) {
    return g_last_result.nodes_visited;
}

double sr_wasm_last_elapsed_us(void) {
    return g_last_result.elapsed_us;
}

void sr_wasm_step_sim(double dt_s) {
    if (g_wasm_sim) {
        sim_step(g_wasm_sim, dt_s);
    }
}
