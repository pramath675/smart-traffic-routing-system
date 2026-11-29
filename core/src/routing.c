/**
 * SmartRoute C17 Core — Shortest-Path Routing Engine (/core/src/routing.c)
 *
 * Implements:
 * 1. Dijkstra's Algorithm (Binary Min-Heap on Adjacency List + O(V^2) on Adjacency Matrix)
 * 2. A* Search (Admissible Planar Euclidean lower bound travel-time heuristic)
 * 3. Greedy Best-First Search (Heuristic-driven exploration)
 * 4. ALT (A*, Landmarks, Triangle Inequality with 16 Farthest-Point Landmarks)
 */

#include "../include/smartroute.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

/* ============================================================================
 * ADMISSIBLE HEURISTIC FUNCTIONS (A* & ALT)
 * ============================================================================ */

static inline double planar_time_heuristic(const GraphList* g, int32_t u, int32_t dst) {
    double dx = g->nodes[dst].x - g->nodes[u].x;
    double dz = g->nodes[dst].z - g->nodes[u].z;
    double dist_m = sqrt(dx * dx + dz * dz);
    /* Admissible lower bound: straight-line distance divided by global max road speed */
    return dist_m / (g->max_speed_mps * 1.0001);
}

static inline double alt_time_heuristic(
    const GraphList* g,
    const ALTPrecomputation* alt,
    int32_t u,
    int32_t dst
) {
    double best = planar_time_heuristic(g, u, dst);
    if (!alt || !alt->valid || u >= alt->num_nodes || dst >= alt->num_nodes) {
        return best;
    }
    int32_t V = alt->num_nodes;
    for (int32_t k = 0; k < alt->num_landmarks; k++) {
        const double* from_L = &alt->dist_from_landmark[(size_t)k * (size_t)V];
        const double* to_L = &alt->dist_to_landmark[(size_t)k * (size_t)V];

        /* Triangle inequality 1: d(L, dst) <= d(L, u) + d(u, dst) => d(u, dst) >= d(L, dst) - d(L, u) */
        if (from_L[dst] < SR_INF * 0.5 && from_L[u] < SR_INF * 0.5) {
            double b1 = from_L[dst] - from_L[u];
            if (b1 > best) best = b1;
        }
        /* Triangle inequality 2: d(u, L) <= d(u, dst) + d(dst, L) => d(u, dst) >= d(u, L) - d(dst, L) */
        if (to_L[u] < SR_INF * 0.5 && to_L[dst] < SR_INF * 0.5) {
            double b2 = to_L[u] - to_L[dst];
            if (b2 > best) best = b2;
        }
    }
    return best;
}

/* ============================================================================
 * ALT LANDMARK PRECOMPUTATION (16 FARTHEST-POINT LANDMARKS)
 * ============================================================================ */

typedef struct ReverseEdge {
    int32_t src;
    double weight;
    struct ReverseEdge* next;
} ReverseEdge;

static void dijkstra_single_source_all(
    const GraphList* g,
    int32_t source,
    double* dist_out,
    SearchMinHeap* heap
) {
    int32_t V = g->num_nodes;
    for (int32_t i = 0; i < V; i++) {
        dist_out[i] = SR_INF;
    }
    if (source < 0 || source >= V || !g->nodes[source].active) return;

    search_heap_clear(heap);
    dist_out[source] = 0.0;
    search_heap_push_or_decrease(heap, source, 0.0);

    int32_t u = -1;
    double f = 0.0;
    while (search_heap_pop(heap, &u, &f)) {
        if (f > dist_out[u] + 1e-12) continue;
        EdgeNode* e = g->nodes[u].head;
        while (e) {
            /* Precompute landmarks on base free-flow weights so lower bounds remain
             * 100% admissible even when live congestion increases edge weights! */
            if (!e->closed && g->nodes[e->target].active) {
                double nd = dist_out[u] + e->base_weight;
                if (nd < dist_out[e->target]) {
                    dist_out[e->target] = nd;
                    search_heap_push_or_decrease(heap, e->target, nd);
                }
            }
            e = e->next;
        }
    }
}

static void dijkstra_reverse_all(
    const GraphList* g,
    ReverseEdge** rev_heads,
    int32_t target_landmark,
    double* dist_to_out,
    SearchMinHeap* heap
) {
    int32_t V = g->num_nodes;
    for (int32_t i = 0; i < V; i++) {
        dist_to_out[i] = SR_INF;
    }
    if (target_landmark < 0 || target_landmark >= V || !g->nodes[target_landmark].active) return;

    search_heap_clear(heap);
    dist_to_out[target_landmark] = 0.0;
    search_heap_push_or_decrease(heap, target_landmark, 0.0);

    int32_t u = -1;
    double f = 0.0;
    while (search_heap_pop(heap, &u, &f)) {
        if (f > dist_to_out[u] + 1e-12) continue;
        ReverseEdge* re = rev_heads[u];
        while (re) {
            int32_t prev = re->src;
            if (g->nodes[prev].active) {
                double nd = dist_to_out[u] + re->weight;
                if (nd < dist_to_out[prev]) {
                    dist_to_out[prev] = nd;
                    search_heap_push_or_decrease(heap, prev, nd);
                }
            }
            re = re->next;
        }
    }
}

ALTPrecomputation* alt_precompute(const GraphList* g, int32_t num_landmarks) {
    if (!g || g->num_nodes <= 0) return NULL;
    if (num_landmarks < 1) num_landmarks = 1;
    if (num_landmarks > SR_ALT_LANDMARKS) num_landmarks = SR_ALT_LANDMARKS;

    double t0 = sr_now_us();
    int32_t V = g->num_nodes;

    ALTPrecomputation* alt = (ALTPrecomputation*)calloc(1, sizeof(ALTPrecomputation));
    if (!alt) return NULL;
    alt->num_landmarks = num_landmarks;
    alt->num_nodes = V;
    alt->dist_from_landmark = (double*)malloc((size_t)num_landmarks * (size_t)V * sizeof(double));
    alt->dist_to_landmark = (double*)malloc((size_t)num_landmarks * (size_t)V * sizeof(double));
    double* min_dist_to_any = (double*)malloc((size_t)V * sizeof(double));
    SearchMinHeap* heap = search_heap_create(V);

    /* Build temporary reverse adjacency list for exact directed d(u, L) */
    ReverseEdge** rev_heads = (ReverseEdge**)calloc((size_t)V, sizeof(ReverseEdge*));
    ReverseEdge* rev_pool = (ReverseEdge*)malloc((size_t)(g->num_edges + 1) * sizeof(ReverseEdge));
    int32_t rev_idx = 0;

    if (!alt->dist_from_landmark || !alt->dist_to_landmark || !min_dist_to_any || !heap || !rev_heads || !rev_pool) {
        free(alt->dist_from_landmark);
        free(alt->dist_to_landmark);
        free(min_dist_to_any);
        search_heap_destroy(heap);
        free(rev_heads);
        free(rev_pool);
        free(alt);
        return NULL;
    }

    for (int32_t u = 0; u < V; u++) {
        min_dist_to_any[u] = SR_INF;
        if (!g->nodes[u].active) continue;
        EdgeNode* e = g->nodes[u].head;
        while (e) {
            if (!e->closed && g->nodes[e->target].active && rev_idx < g->num_edges) {
                ReverseEdge* re = &rev_pool[rev_idx++];
                re->src = u;
                re->weight = e->base_weight;
                re->next = rev_heads[e->target];
                rev_heads[e->target] = re;
            }
            e = e->next;
        }
    }

    /* Pick first seed landmark as the first active node near the center */
    int32_t current_landmark = 0;
    for (int32_t i = 0; i < V; i++) {
        if (g->nodes[i].active) {
            current_landmark = i;
            break;
        }
    }

    /* Greedy Farthest-Point Landmark Selection */
    for (int32_t k = 0; k < num_landmarks; k++) {
        alt->landmarks[k] = current_landmark;
        double* from_L = &alt->dist_from_landmark[(size_t)k * (size_t)V];
        double* to_L = &alt->dist_to_landmark[(size_t)k * (size_t)V];

        dijkstra_single_source_all(g, current_landmark, from_L, heap);
        dijkstra_reverse_all(g, rev_heads, current_landmark, to_L, heap);

        double farthest_val = -1.0;
        int32_t next_landmark = current_landmark;
        for (int32_t u = 0; u < V; u++) {
            if (!g->nodes[u].active) continue;
            if (from_L[u] < min_dist_to_any[u]) {
                min_dist_to_any[u] = from_L[u];
            }
            if (min_dist_to_any[u] < SR_INF * 0.5 && min_dist_to_any[u] > farthest_val) {
                farthest_val = min_dist_to_any[u];
                next_landmark = u;
            }
        }
        current_landmark = next_landmark;
    }

    alt->valid = true;
    alt->precompute_ms = (sr_now_us() - t0) / 1000.0;

    free(min_dist_to_any);
    search_heap_destroy(heap);
    free(rev_heads);
    free(rev_pool);
    return alt;
}

void alt_destroy(ALTPrecomputation* alt) {
    if (!alt) return;
    free(alt->dist_from_landmark);
    free(alt->dist_to_landmark);
    free(alt);
}

/* ============================================================================
 * REUSABLE THREAD-LOCAL / STATIC WORKSPACE FOR SUB-MILLISECOND QUERIES
 * ============================================================================ */

typedef struct RoutingWorkspace {
    int32_t capacity;
    double* g_score;
    int32_t* parent;
    uint32_t* visited_gen;
    uint32_t* closed_gen;
    uint32_t current_gen;
    SearchMinHeap* heap;
} RoutingWorkspace;

static RoutingWorkspace g_ws = {0, NULL, NULL, NULL, NULL, 0, NULL};

static bool ensure_workspace(int32_t num_nodes) {
    if (g_ws.capacity >= num_nodes && g_ws.heap) {
        return true;
    }
    int32_t new_cap = num_nodes + 1024;
    free(g_ws.g_score);
    free(g_ws.parent);
    free(g_ws.visited_gen);
    free(g_ws.closed_gen);
    search_heap_destroy(g_ws.heap);

    g_ws.g_score = (double*)malloc((size_t)new_cap * sizeof(double));
    g_ws.parent = (int32_t*)malloc((size_t)new_cap * sizeof(int32_t));
    g_ws.visited_gen = (uint32_t*)calloc((size_t)new_cap, sizeof(uint32_t));
    g_ws.closed_gen = (uint32_t*)calloc((size_t)new_cap, sizeof(uint32_t));
    g_ws.heap = search_heap_create(new_cap);
    if (!g_ws.g_score || !g_ws.parent || !g_ws.visited_gen || !g_ws.closed_gen || !g_ws.heap) {
        g_ws.capacity = 0;
        return false;
    }
    g_ws.capacity = new_cap;
    g_ws.current_gen = 1;
    return true;
}

bool route_graph_list(
    const GraphList* g,
    const ALTPrecomputation* alt,
    LRUCache* cache,
    RoutingAlgo algo,
    int32_t src,
    int32_t dst,
    RouteResult* out_res
) {
    if (!out_res) return false;
    memset(out_res, 0, sizeof(RouteResult));
    if (!g || src < 0 || src >= g->num_nodes || dst < 0 || dst >= g->num_nodes) return false;
    if (!g->nodes[src].active || !g->nodes[dst].active) return false;

    double t0 = sr_now_us();

    /* Check LRU Route Cache first (except when running algorithm diff benchmarks with cache == NULL) */
    if (cache) {
        double cached_cost = 0.0;
        int32_t cached_len = 0;
        if (lru_cache_get(cache, src, dst, &cached_cost, out_res->path, &cached_len, SR_MAX_PATH_LEN)) {
            out_res->found = true;
            out_res->total_cost = cached_cost;
            out_res->path_len = cached_len;
            out_res->from_cache = true;
            out_res->elapsed_us = sr_now_us() - t0;
            return true;
        }
    }

    if (src == dst) {
        out_res->found = true;
        out_res->total_cost = 0.0;
        out_res->total_distance_m = 0.0;
        out_res->path_len = 1;
        out_res->path[0] = src;
        out_res->nodes_visited = 1;
        out_res->elapsed_us = sr_now_us() - t0;
        return true;
    }

    if (!ensure_workspace(g->num_nodes)) return false;
    g_ws.current_gen++;
    if (g_ws.current_gen == 0) {
        memset(g_ws.visited_gen, 0, (size_t)g_ws.capacity * sizeof(uint32_t));
        memset(g_ws.closed_gen, 0, (size_t)g_ws.capacity * sizeof(uint32_t));
        g_ws.current_gen = 1;
    }
    uint32_t gen = g_ws.current_gen;
    SearchMinHeap* heap = g_ws.heap;
    search_heap_clear(heap);

    g_ws.g_score[src] = 0.0;
    g_ws.parent[src] = -1;
    g_ws.visited_gen[src] = gen;

    double h_start = 0.0;
    if (algo == SR_ALGO_ASTAR || algo == SR_ALGO_GREEDY) {
        h_start = planar_time_heuristic(g, src, dst);
    } else if (algo == SR_ALGO_ALT) {
        h_start = alt_time_heuristic(g, alt, src, dst);
    }
    search_heap_push_or_decrease(heap, src, h_start);

    int32_t settled = 0;
    bool reached = false;
    int32_t u = -1;
    double f_u = 0.0;

    while (search_heap_pop(heap, &u, &f_u)) {
        if (g_ws.closed_gen[u] == gen) continue;
        g_ws.closed_gen[u] = gen;
        settled++;

        if (u == dst) {
            reached = true;
            break;
        }

        double g_u = g_ws.g_score[u];
        EdgeNode* e = g->nodes[u].head;
        while (e) {
            int32_t v = e->target;
            if (!e->closed && g->nodes[v].active && g_ws.closed_gen[v] != gen) {
                double tentative_g = g_u + e->live_weight;
                bool first_visit = (g_ws.visited_gen[v] != gen);
                if (first_visit || tentative_g < g_ws.g_score[v]) {
                    g_ws.visited_gen[v] = gen;
                    g_ws.g_score[v] = tentative_g;
                    g_ws.parent[v] = u;

                    double priority = tentative_g;
                    if (algo == SR_ALGO_ASTAR) {
                        priority = tentative_g + planar_time_heuristic(g, v, dst);
                    } else if (algo == SR_ALGO_ALT) {
                        priority = tentative_g + alt_time_heuristic(g, alt, v, dst);
                    } else if (algo == SR_ALGO_GREEDY) {
                        priority = planar_time_heuristic(g, v, dst);
                    }
                    search_heap_push_or_decrease(heap, v, priority);
                }
            }
            e = e->next;
        }
    }

    out_res->nodes_visited = settled;
    out_res->heap_ops = heap->push_ops + heap->pop_ops + heap->decrease_key_ops;

    if (!reached) {
        out_res->found = false;
        out_res->elapsed_us = sr_now_us() - t0;
        return false;
    }

    /* Reconstruct shortest path from dst back to src */
    int32_t temp_path[SR_MAX_PATH_LEN];
    int32_t len = 0;
    int32_t curr = dst;
    while (curr != -1 && len < SR_MAX_PATH_LEN) {
        temp_path[len++] = curr;
        if (curr == src) break;
        curr = g_ws.parent[curr];
    }

    for (int32_t i = 0; i < len; i++) {
        out_res->path[i] = temp_path[len - 1 - i];
    }
    out_res->path_len = len;
    out_res->total_cost = g_ws.g_score[dst];
    out_res->found = true;

    /* Compute physical distance along reconstructed path */
    double total_dist_m = 0.0;
    for (int32_t i = 0; i + 1 < len; i++) {
        int32_t a = out_res->path[i];
        int32_t b = out_res->path[i + 1];
        EdgeNode* e = g->nodes[a].head;
        while (e) {
            if (e->target == b) {
                total_dist_m += e->length_m;
                break;
            }
            e = e->next;
        }
    }
    out_res->total_distance_m = total_dist_m;
    out_res->elapsed_us = sr_now_us() - t0;

    if (cache) {
        lru_cache_put(cache, src, dst, out_res->total_cost, out_res->path, out_res->path_len);
    }
    return true;
}

/* ============================================================================
 * ADJACENCY MATRIX DIJKSTRA (FOR LIST VS MATRIX BENCHMARKING)
 * ============================================================================ */

bool route_graph_matrix_dijkstra(
    const GraphMatrix* gm,
    int32_t src,
    int32_t dst,
    RouteResult* out_res
) {
    if (!out_res) return false;
    memset(out_res, 0, sizeof(RouteResult));
    if (!gm || src < 0 || src >= gm->num_nodes || dst < 0 || dst >= gm->num_nodes) return false;
    if (!gm->active[src] || !gm->active[dst]) return false;

    double t0 = sr_now_us();
    int32_t V = gm->num_nodes;
    size_t cap = (size_t)gm->capacity;

    if (!ensure_workspace(V)) return false;
    g_ws.current_gen++;
    uint32_t gen = g_ws.current_gen;
    SearchMinHeap* heap = g_ws.heap;
    search_heap_clear(heap);

    g_ws.g_score[src] = 0.0;
    g_ws.parent[src] = -1;
    g_ws.visited_gen[src] = gen;
    search_heap_push_or_decrease(heap, src, 0.0);

    int32_t settled = 0;
    bool reached = false;
    int32_t u = -1;
    double f_u = 0.0;

    while (search_heap_pop(heap, &u, &f_u)) {
        if (g_ws.closed_gen[u] == gen) continue;
        g_ws.closed_gen[u] = gen;
        settled++;

        if (u == dst) {
            reached = true;
            break;
        }

        double g_u = g_ws.g_score[u];
        const float* row = &gm->weights[(size_t)u * cap];
        for (int32_t v = 0; v < V; v++) {
            float w = row[v];
            if (w < SR_MAT_INF * 0.5f && gm->active[v] && g_ws.closed_gen[v] != gen) {
                double tentative_g = g_u + (double)w;
                bool first_visit = (g_ws.visited_gen[v] != gen);
                if (first_visit || tentative_g < g_ws.g_score[v]) {
                    g_ws.visited_gen[v] = gen;
                    g_ws.g_score[v] = tentative_g;
                    g_ws.parent[v] = u;
                    search_heap_push_or_decrease(heap, v, tentative_g);
                }
            }
        }
    }

    out_res->nodes_visited = settled;
    out_res->heap_ops = heap->push_ops + heap->pop_ops + heap->decrease_key_ops;
    if (!reached) {
        out_res->elapsed_us = sr_now_us() - t0;
        return false;
    }

    int32_t temp_path[SR_MAX_PATH_LEN];
    int32_t len = 0;
    int32_t curr = dst;
    while (curr != -1 && len < SR_MAX_PATH_LEN) {
        temp_path[len++] = curr;
        if (curr == src) break;
        curr = g_ws.parent[curr];
    }
    for (int32_t i = 0; i < len; i++) {
        out_res->path[i] = temp_path[len - 1 - i];
    }
    out_res->path_len = len;
    out_res->total_cost = g_ws.g_score[dst];
    out_res->found = true;
    out_res->elapsed_us = sr_now_us() - t0;
    return true;
}
