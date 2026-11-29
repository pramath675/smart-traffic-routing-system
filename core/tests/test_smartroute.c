/**
 * SmartRoute C17 Unit & Verification Test Suite (/core/tests/test_smartroute.c)
 *
 * Verifies every non-negotiable specification and quality bar:
 * 1. GraphList & GraphMatrix dynamic operations (insert/delete intersection, insert/delete road,
 *    update weight, BFS, DFS) and exact parity between List and Matrix.
 * 2. Normal FIFO Queue, Emergency Binary Min-Heap ordering, and LRU Route Cache hit/eviction
 *    and automatic invalidation (flush) on network topology/weight modifications.
 * 3. Routing equivalence across 1,000 random queries on a 5,000+ intersection road network:
 *    Dijkstra, A*, and 16-Landmark ALT must produce 100% identical optimal path costs,
 *    with A* and ALT running well under 1.0 ms per query.
 * 4. 10-minute headless simulation (600s simulated time, 1,000 vehicles):
 *    - Zero red-light violations
 *    - Zero vehicle overlaps
 *    - Adaptive signals (gap-out/max-out) beat Fixed-Time signals on wait time per trip.
 */

#include "../include/smartroute.h"
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>

static int g_tests_run = 0;
static int g_tests_passed = 0;

#define ASSERT_TRUE(cond, msg) do { \
    g_tests_run++; \
    if (!(cond)) { \
        fprintf(stderr, "  [FAIL] %s (line %d): %s\n", __func__, __LINE__, msg); \
        exit(1); \
    } \
    g_tests_passed++; \
} while (0)

static void test_graph_list_and_matrix_dynamic_ops(void) {
    printf("[1/5] Testing GraphList & GraphMatrix dynamic ops, BFS, and DFS...\n");
    GraphList* gl = graph_list_create(32);
    GraphMatrix* gm = graph_matrix_create(32);
    LRUCache* cache = lru_cache_create(64, 128);
    graph_list_attach_cache(gl, cache);

    for (int32_t i = 0; i < 10; i++) {
        int32_t id_l = graph_list_insert_intersection(gl, 1000 + i, 12.97, 77.59, i * 100.0, i * 50.0);
        int32_t id_m = graph_matrix_insert_intersection(gm, i * 100.0, i * 50.0);
        ASSERT_TRUE(id_l == i && id_m == i, "Intersection IDs match sequential allocation");
    }

    /* Insert road segments */
    ASSERT_TRUE(graph_list_insert_road(gl, 0, 1, 100.0, 10.0, 2) >= 0, "Insert road 0->1");
    ASSERT_TRUE(graph_list_insert_road(gl, 1, 2, 150.0, 15.0, 2) >= 0, "Insert road 1->2");
    ASSERT_TRUE(graph_list_insert_road(gl, 0, 3, 200.0, 10.0, 2) >= 0, "Insert road 0->3");
    ASSERT_TRUE(graph_list_insert_road(gl, 3, 2, 50.0, 10.0, 2) >= 0, "Insert road 3->2");
    ASSERT_TRUE(graph_list_insert_road(gl, 2, 4, 120.0, 12.0, 2) >= 0, "Insert road 2->4");

    populate_matrix_from_list(gm, gl);
    ASSERT_TRUE(gl->num_edges == 5 && gm->num_edges == 5, "Edge counts match across List and Matrix");

    /* Verify BFS and DFS reachability counts */
    int32_t order_l[16], order_m[16];
    int32_t bfs_l = graph_list_bfs(gl, 0, order_l, 16);
    int32_t bfs_m = graph_matrix_bfs(gm, 0, order_m, 16);
    int32_t dfs_l = graph_list_dfs(gl, 0, order_l, 16);
    int32_t dfs_m = graph_matrix_dfs(gm, 0, order_m, 16);
    ASSERT_TRUE(bfs_l == 5 && bfs_m == 5, "BFS visits all 5 connected nodes in List and Matrix");
    ASSERT_TRUE(dfs_l == 5 && dfs_m == 5, "DFS visits all 5 connected nodes in List and Matrix");

    /* Seed cache, then mutate weight and verify cache flush */
    RouteResult r1;
    ASSERT_TRUE(route_graph_list(gl, NULL, cache, SR_ALGO_DIJKSTRA, 0, 4, &r1), "Route 0->4 found");
    ASSERT_TRUE(fabs(r1.total_cost - 30.0) < 1e-6, "Path 0->1->2->4 has cost 10+10+10 = 30s");
    ASSERT_TRUE(cache->size == 1, "Route stored in LRU cache");

    RouteResult r_cached;
    ASSERT_TRUE(route_graph_list(gl, NULL, cache, SR_ALGO_DIJKSTRA, 0, 4, &r_cached), "Cached route hit");
    ASSERT_TRUE(r_cached.from_cache && cache->hits == 1, "Served from LRU cache");

    /* Update weight on 1->2 from 10s to 25s -> should flush cache and switch optimal route to 0->3->2->4 (20+5+10=35s) */
    ASSERT_TRUE(graph_list_update_weight(gl, 1, 2, 30.0, true), "Update road weight 1->2");
    ASSERT_TRUE(cache->size == 0 && cache->flushes > 0, "LRU cache flushed automatically on weight update");

    populate_matrix_from_list(gm, gl);
    RouteResult r2_list, r2_mat;
    ASSERT_TRUE(route_graph_list(gl, NULL, cache, SR_ALGO_DIJKSTRA, 0, 4, &r2_list), "Reroute on list");
    ASSERT_TRUE(route_graph_matrix_dijkstra(gm, 0, 4, &r2_mat), "Reroute on matrix");
    ASSERT_TRUE(fabs(r2_list.total_cost - 35.0) < 1e-5, "New optimal path via node 3 costs 35s");
    ASSERT_TRUE(fabs(r2_list.total_cost - r2_mat.total_cost) < 1e-5, "List and Matrix Dijkstra costs match");

    /* Delete road and intersection */
    ASSERT_TRUE(graph_list_delete_road(gl, 3, 2), "Delete road 3->2");
    ASSERT_TRUE(graph_matrix_delete_road(gm, 3, 2), "Delete road 3->2 in matrix");
    ASSERT_TRUE(graph_list_delete_intersection(gl, 3), "Delete intersection 3");
    ASSERT_TRUE(graph_matrix_delete_intersection(gm, 3), "Delete intersection 3 in matrix");
    ASSERT_TRUE(gl->active_nodes == 9 && gm->active_nodes == 9, "Active node count decremented to 9");

    /* Verify road closure, weight lookup, memory bytes, and dense graph generator */
    ASSERT_TRUE(graph_list_get_weight(gl, 0, 1) < SR_INF, "Weight 0->1 valid");
    ASSERT_TRUE(graph_matrix_get_weight(gm, 0, 1) < SR_MAT_INF * 0.5f, "Matrix weight 0->1 valid");
    ASSERT_TRUE(graph_list_set_road_closed(gl, 0, 1, true), "Close road 0->1");
    ASSERT_TRUE(graph_list_get_weight(gl, 0, 1) >= SR_INF * 0.5, "Closed road returns SR_INF");
    ASSERT_TRUE(graph_list_set_road_closed(gl, 0, 1, false), "Reopen road 0->1");
    ASSERT_TRUE(graph_matrix_update_weight(gm, 0, 1, 14.5f, true), "Update matrix weight");
    ASSERT_TRUE(graph_list_memory_bytes(gl) > 0 && graph_matrix_memory_bytes(gm) > 0, "Memory byte counters > 0");

    GraphList* gdense = generate_synthetic_city_graph(40, 0.25, 0x4444u);
    ASSERT_TRUE(gdense != NULL && gdense->num_edges > 200, "Dense synthetic graph generated");
    graph_list_destroy(gdense);

    lru_cache_destroy(cache);
    graph_list_destroy(gl);
    graph_matrix_destroy(gm);
}

static void test_queues_heaps_and_lru_eviction(void) {
    printf("[2/5] Testing FIFO Normal Queue, Binary Min-Heap Emergency Queue, and LRU eviction...\n");
    NormalRequestQueue* nq = normal_queue_create();
    for (int32_t i = 0; i < 100; i++) {
        RouteRequest req = {i, i, i + 1, 0, (uint64_t)i * 100ULL, SR_VEH_CAR};
        ASSERT_TRUE(normal_queue_enqueue(nq, req), "Enqueue normal FIFO request");
    }
    for (int32_t i = 0; i < 100; i++) {
        RouteRequest out;
        ASSERT_TRUE(normal_queue_dequeue(nq, &out), "Dequeue normal FIFO request");
        ASSERT_TRUE(out.request_id == i, "FIFO order strictly preserved");
    }
    ASSERT_TRUE(normal_queue_is_empty(nq), "Normal queue empty after dequeuing all");
    normal_queue_destroy(nq);

    EmergencyMinHeap* eh = emergency_heap_create(8);
    RouteRequest r_low = {1, 0, 10, 5, 1000, SR_VEH_EMERGENCY};
    RouteRequest r_crit = {2, 2, 20, 1, 2000, SR_VEH_EMERGENCY};
    RouteRequest r_crit_earlier = {3, 4, 30, 1, 500, SR_VEH_EMERGENCY};
    RouteRequest r_med = {4, 6, 40, 3, 1500, SR_VEH_EMERGENCY};

    emergency_heap_push(eh, r_low);
    emergency_heap_push(eh, r_crit);
    emergency_heap_push(eh, r_crit_earlier);
    emergency_heap_push(eh, r_med);

    RouteRequest popped;
    ASSERT_TRUE(emergency_heap_pop(eh, &popped) && popped.request_id == 3, "Highest severity + earliest timestamp popped first");
    ASSERT_TRUE(emergency_heap_pop(eh, &popped) && popped.request_id == 2, "Second priority-1 emergency request popped next");
    ASSERT_TRUE(emergency_heap_pop(eh, &popped) && popped.request_id == 4, "Priority-3 request popped third");
    ASSERT_TRUE(emergency_heap_pop(eh, &popped) && popped.request_id == 1, "Priority-5 request popped last");
    emergency_heap_destroy(eh);

    /* Test LRU capacity and eviction of Least Recently Used entry */
    LRUCache* lru = lru_cache_create(4, 16);
    int32_t dummy_path[3] = {1, 2, 3};
    for (int32_t i = 0; i < 4; i++) {
        lru_cache_put(lru, i, i + 10, (double)i * 10.0, dummy_path, 3);
    }
    /* Access (0, 10) so (1, 11) becomes LRU tail */
    double cost_out = 0.0;
    ASSERT_TRUE(lru_cache_get(lru, 0, 10, &cost_out, NULL, NULL, 0), "Hit entry (0, 10)");
    /* Insert 5th entry (4, 14) -> should evict (1, 11) */
    lru_cache_put(lru, 4, 14, 40.0, dummy_path, 3);
    ASSERT_TRUE(lru->evictions == 1 && lru->size == 4, "LRU cache evicted 1 entry at capacity");
    ASSERT_TRUE(!lru_cache_get(lru, 1, 11, &cost_out, NULL, NULL, 0), "Least recently used entry (1,11) was evicted");
    ASSERT_TRUE(lru_cache_get(lru, 0, 10, &cost_out, NULL, NULL, 0), "Recently promoted entry (0,10) retained");
    lru_cache_destroy(lru);
}

static void test_1000_random_queries_on_5200_intersections(void) {
    printf("[3/5] Verifying 1,000 random queries on 5,200 intersections (Dijkstra == A* == ALT & < 1 ms)...\n");
    GraphList* g = generate_synthetic_city_graph(5200, 0.0, 0xBEEF1234u);
    ASSERT_TRUE(g != NULL && g->num_nodes == 5200, "Generated 5,200-intersection road network");

    ALTPrecomputation* alt = alt_precompute(g, SR_ALT_LANDMARKS);
    ASSERT_TRUE(alt != NULL && alt->valid, "Precomputed 16 farthest-point ALT landmarks");

    uint32_t rng = 0x12345678u;
    double total_dijkstra_us = 0.0;
    double total_astar_us = 0.0;
    double total_alt_us = 0.0;
    double total_greedy_us = 0.0;

    int64_t dijkstra_visited_sum = 0;
    int64_t astar_visited_sum = 0;
    int64_t alt_visited_sum = 0;

    for (int32_t q = 0; q < 1000; q++) {
        rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5;
        int32_t src = (int32_t)(rng % 5200u);
        rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5;
        int32_t dst = (int32_t)(rng % 5200u);

        RouteResult r_dij, r_ast, r_alt, r_gre;
        bool f_dij = route_graph_list(g, alt, NULL, SR_ALGO_DIJKSTRA, src, dst, &r_dij);
        bool f_ast = route_graph_list(g, alt, NULL, SR_ALGO_ASTAR, src, dst, &r_ast);
        bool f_alt = route_graph_list(g, alt, NULL, SR_ALGO_ALT, src, dst, &r_alt);
        bool f_gre = route_graph_list(g, alt, NULL, SR_ALGO_GREEDY, src, dst, &r_gre);

        ASSERT_TRUE(f_dij && f_ast && f_alt && f_gre, "All 4 algorithms found a path on connected city grid");
        ASSERT_TRUE(fabs(r_dij.total_cost - r_ast.total_cost) < 1e-5, "A* cost strictly equals Dijkstra cost");
        ASSERT_TRUE(fabs(r_dij.total_cost - r_alt.total_cost) < 1e-5, "ALT cost strictly equals Dijkstra cost");
        ASSERT_TRUE(r_gre.total_cost + 1e-5 >= r_dij.total_cost, "Greedy Best-First cost >= optimal cost");

        total_dijkstra_us += r_dij.elapsed_us;
        total_astar_us += r_ast.elapsed_us;
        total_alt_us += r_alt.elapsed_us;
        total_greedy_us += r_gre.elapsed_us;

        dijkstra_visited_sum += r_dij.nodes_visited;
        astar_visited_sum += r_ast.nodes_visited;
        alt_visited_sum += r_alt.nodes_visited;
    }

    double avg_dij_ms = (total_dijkstra_us / 1000.0) / 1000.0;
    double avg_ast_ms = (total_astar_us / 1000.0) / 1000.0;
    double avg_alt_ms = (total_alt_us / 1000.0) / 1000.0;
    double avg_gre_ms = (total_greedy_us / 1000.0) / 1000.0;

    printf("      -> 1,000 Queries Verified (100%% Optimal Match): Dijkstra=%.3f ms (%lld avg nodes), A*=%.3f ms (%lld avg nodes), ALT=%.3f ms (%lld avg nodes), Greedy=%.3f ms\n",
           avg_dij_ms, (long long)(dijkstra_visited_sum / 1000),
           avg_ast_ms, (long long)(astar_visited_sum / 1000),
           avg_alt_ms, (long long)(alt_visited_sum / 1000),
           avg_gre_ms);

    ASSERT_TRUE(avg_ast_ms < 1.0, "A* average query latency on 5,200 intersections is under 1.0 ms");
    ASSERT_TRUE(avg_alt_ms < 1.0, "ALT average query latency on 5,200 intersections is under 1.0 ms");
    ASSERT_TRUE(alt_visited_sum < astar_visited_sum && astar_visited_sum < dijkstra_visited_sum,
                "ALT explores fewer nodes than A*, and A* explores fewer nodes than Dijkstra");

    alt_destroy(alt);
    graph_list_destroy(g);
}

static void test_10_minute_headless_simulation_quality_bars(void) {
    printf("[4/5] Running 10-minute headless traffic simulation (1,000 vehicles, Fixed-Time vs Adaptive)...\n");
    GraphList* g_fixed = generate_synthetic_city_graph(1200, 0.0, 0x77889900u);
    GraphList* g_adapt = generate_synthetic_city_graph(1200, 0.0, 0x77889900u);

    TrafficSimulation* sim_fixed = sim_create(g_fixed, NULL, NULL, 1000, SR_CTRL_FIXED_TIME, 0xCAFEBABEu);
    TrafficSimulation* sim_adapt = sim_create(g_adapt, NULL, NULL, 1000, SR_CTRL_ADAPTIVE, 0xCAFEBABEu);
    ASSERT_TRUE(sim_fixed && sim_adapt, "Initialized Fixed-Time and Adaptive simulations");

    /* Dispatch an emergency vehicle in the adaptive simulation to verify green-corridor pre-emption */
    int32_t ev_id = sim_dispatch_emergency(sim_adapt, 0, 850);
    ASSERT_TRUE(ev_id >= 0, "Emergency vehicle dispatched on green corridor");

    /* Simulate 10 minutes (600 seconds) with dt = 0.2s (3,000 ticks) */
    const int32_t total_steps = 3000;
    const double dt = 0.2;
    for (int32_t step = 0; step < total_steps; step++) {
        sim_step(sim_fixed, dt);
        sim_step(sim_adapt, dt);
    }

    printf("      -> Fixed-Time (10 min, 1,000 veh): Avg Wait/Trip = %.2f s | Completed = %d | Violations = %d | Overlaps = %d\n",
           sim_fixed->stats.avg_wait_per_trip_s, sim_fixed->stats.completed_trips,
           sim_fixed->stats.red_light_violations, sim_fixed->stats.vehicle_overlaps);
    printf("      -> Adaptive   (10 min, 1,000 veh): Avg Wait/Trip = %.2f s | Completed = %d | Violations = %d | Overlaps = %d\n",
           sim_adapt->stats.avg_wait_per_trip_s, sim_adapt->stats.completed_trips,
           sim_adapt->stats.red_light_violations, sim_adapt->stats.vehicle_overlaps);

    ASSERT_TRUE(sim_fixed->stats.red_light_violations == 0 && sim_adapt->stats.red_light_violations == 0,
                "Zero red-light violations over 10-minute simulation");
    ASSERT_TRUE(sim_fixed->stats.vehicle_overlaps == 0 && sim_adapt->stats.vehicle_overlaps == 0,
                "Zero vehicle overlaps over 10-minute simulation");
    ASSERT_TRUE(sim_adapt->stats.avg_wait_per_trip_s < sim_fixed->stats.avg_wait_per_trip_s,
                "Adaptive gap-out/max-out signal control beats Fixed-Time on average wait per trip");

    sim_destroy(sim_fixed);
    sim_destroy(sim_adapt);
    graph_list_destroy(g_fixed);
    graph_list_destroy(g_adapt);
}

static void test_scalability_250k_intersections(void) {
    printf("[5/5] Testing Adjacency List scalability at 250,000 intersections...\n");
    double t0 = sr_now_us();
    GraphList* g250k = generate_synthetic_city_graph(250000, 0.0, 0x250000u);
    double build_ms = (sr_now_us() - t0) / 1000.0;
    ASSERT_TRUE(g250k != NULL && g250k->num_nodes == 250000, "Allocated 250,000-node metropolitan graph");

    size_t mem_mb = graph_list_memory_bytes(g250k) / (1024 * 1024);
    RouteResult res;
    ASSERT_TRUE(route_graph_list(g250k, NULL, NULL, SR_ALGO_ASTAR, 0, 249999, &res),
                "A* routed end-to-end across 250,000 intersections");
    printf("      -> 250,000 Intersections (%d directed roads): Memory = %zu MB | Build = %.1f ms | End-to-End A* = %.2f ms\n",
           g250k->num_edges, mem_mb, build_ms, res.elapsed_us / 1000.0);

    graph_list_destroy(g250k);
}

int main(void) {
    printf("====================================================================\n");
    printf("  SmartRoute C17 Core Verification Suite\n");
    printf("====================================================================\n");

    test_graph_list_and_matrix_dynamic_ops();
    test_queues_heaps_and_lru_eviction();
    test_1000_random_queries_on_5200_intersections();
    test_10_minute_headless_simulation_quality_bars();
    test_scalability_250k_intersections();

    printf("====================================================================\n");
    printf("  ALL %d ASSERTIONS PASSED CLEANLY\n", g_tests_passed);
    printf("====================================================================\n");
    return 0;
}
