/**
 * SmartRoute C17 Core — Graph Representations & Dynamic Operations (/core/src/graph.c)
 *
 * Implements both:
 * 1. Adjacency List (array of IntersectionNode headers with singly linked lists of EdgeNode)
 * 2. Adjacency Matrix (contiguous row-major V*V float weight matrix)
 * Plus dynamic insert/delete intersection, insert/delete road, update weight,
 * BFS, DFS, memory footprint calculation, and synthetic graph generator.
 */

#define _POSIX_C_SOURCE 200809L
#include "../include/smartroute.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

double sr_now_us(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (double)ts.tv_sec * 1e6 + (double)ts.tv_nsec * 1e-3;
}

/* ============================================================================
 * ADJACENCY LIST IMPLEMENTATION
 * ============================================================================ */

GraphList* graph_list_create(int32_t initial_capacity) {
    if (initial_capacity < 16) initial_capacity = 16;
    GraphList* g = (GraphList*)calloc(1, sizeof(GraphList));
    if (!g) return NULL;
    g->nodes = (IntersectionNode*)calloc((size_t)initial_capacity, sizeof(IntersectionNode));
    if (!g->nodes) {
        free(g);
        return NULL;
    }
    g->capacity = initial_capacity;
    g->num_nodes = 0;
    g->active_nodes = 0;
    g->num_edges = 0;
    g->next_edge_id = 0;
    g->max_speed_mps = 22.22; /* Default 80 km/h until updated by edges */
    g->attached_cache = NULL;
    return g;
}

void graph_list_destroy(GraphList* g) {
    if (!g) return;
    for (int32_t i = 0; i < g->num_nodes; i++) {
        EdgeNode* curr = g->nodes[i].head;
        while (curr) {
            EdgeNode* next = curr->next;
            free(curr);
            curr = next;
        }
    }
    free(g->nodes);
    free(g);
}

void graph_list_attach_cache(GraphList* g, LRUCache* cache) {
    if (g) g->attached_cache = cache;
}

int32_t graph_list_insert_intersection(GraphList* g, int64_t osm_id, double lat, double lon, double x, double z) {
    if (!g) return -1;
    if (g->num_nodes >= g->capacity) {
        int32_t new_cap = g->capacity * 2;
        IntersectionNode* resized = (IntersectionNode*)realloc(g->nodes, (size_t)new_cap * sizeof(IntersectionNode));
        if (!resized) return -1;
        memset(resized + g->capacity, 0, (size_t)(new_cap - g->capacity) * sizeof(IntersectionNode));
        g->nodes = resized;
        g->capacity = new_cap;
    }
    int32_t id = g->num_nodes++;
    IntersectionNode* node = &g->nodes[id];
    node->id = id;
    node->osm_id = osm_id;
    node->lat = lat;
    node->lon = lon;
    node->x = x;
    node->z = z;
    node->active = true;
    node->out_degree = 0;
    node->head = NULL;
    g->active_nodes++;
    if (g->attached_cache) lru_cache_flush(g->attached_cache);
    return id;
}

bool graph_list_delete_intersection(GraphList* g, int32_t node_id) {
    if (!g || node_id < 0 || node_id >= g->num_nodes || !g->nodes[node_id].active) {
        return false;
    }
    /* Remove all outgoing edges from node_id */
    EdgeNode* curr = g->nodes[node_id].head;
    while (curr) {
        EdgeNode* next = curr->next;
        free(curr);
        g->num_edges--;
        curr = next;
    }
    g->nodes[node_id].head = NULL;
    g->nodes[node_id].out_degree = 0;
    g->nodes[node_id].active = false;
    g->active_nodes--;

    /* Remove all incoming edges targeting node_id across the graph */
    for (int32_t u = 0; u < g->num_nodes; u++) {
        if (!g->nodes[u].active) continue;
        EdgeNode* prev = NULL;
        EdgeNode* e = g->nodes[u].head;
        while (e) {
            if (e->target == node_id) {
                EdgeNode* to_free = e;
                if (prev) {
                    prev->next = e->next;
                } else {
                    g->nodes[u].head = e->next;
                }
                e = e->next;
                free(to_free);
                g->nodes[u].out_degree--;
                g->num_edges--;
            } else {
                prev = e;
                e = e->next;
            }
        }
    }
    if (g->attached_cache) lru_cache_flush(g->attached_cache);
    return true;
}

int32_t graph_list_insert_road(GraphList* g, int32_t src, int32_t dst, double length_m, double speed_limit_mps, int32_t lanes) {
    if (!g || src < 0 || src >= g->num_nodes || dst < 0 || dst >= g->num_nodes) return -1;
    if (!g->nodes[src].active || !g->nodes[dst].active || src == dst) return -1;
    if (length_m <= 0.1) length_m = 1.0;
    if (speed_limit_mps <= 0.5) speed_limit_mps = 11.11;
    if (lanes < 1) lanes = 1;

    double travel_time = length_m / speed_limit_mps;

    /* Check if road already exists; if so, update in place */
    EdgeNode* curr = g->nodes[src].head;
    while (curr) {
        if (curr->target == dst) {
            curr->length_m = length_m;
            curr->speed_limit_mps = speed_limit_mps;
            curr->base_weight = travel_time;
            curr->live_weight = travel_time;
            curr->lanes = lanes;
            curr->closed = false;
            if (speed_limit_mps > g->max_speed_mps) g->max_speed_mps = speed_limit_mps;
            if (g->attached_cache) lru_cache_flush(g->attached_cache);
            return curr->id;
        }
        curr = curr->next;
    }

    EdgeNode* edge = (EdgeNode*)malloc(sizeof(EdgeNode));
    if (!edge) return -1;
    edge->id = g->next_edge_id++;
    edge->target = dst;
    edge->length_m = length_m;
    edge->speed_limit_mps = speed_limit_mps;
    edge->base_weight = travel_time;
    edge->live_weight = travel_time;
    edge->lanes = lanes;
    edge->closed = false;
    edge->next = g->nodes[src].head;
    g->nodes[src].head = edge;
    g->nodes[src].out_degree++;
    g->num_edges++;

    if (speed_limit_mps > g->max_speed_mps) {
        g->max_speed_mps = speed_limit_mps;
    }
    if (g->attached_cache) lru_cache_flush(g->attached_cache);
    return edge->id;
}

bool graph_list_delete_road(GraphList* g, int32_t src, int32_t dst) {
    if (!g || src < 0 || src >= g->num_nodes || !g->nodes[src].active) return false;
    EdgeNode* prev = NULL;
    EdgeNode* curr = g->nodes[src].head;
    while (curr) {
        if (curr->target == dst) {
            if (prev) {
                prev->next = curr->next;
            } else {
                g->nodes[src].head = curr->next;
            }
            free(curr);
            g->nodes[src].out_degree--;
            g->num_edges--;
            if (g->attached_cache) lru_cache_flush(g->attached_cache);
            return true;
        }
        prev = curr;
        curr = curr->next;
    }
    return false;
}

bool graph_list_update_weight(GraphList* g, int32_t src, int32_t dst, double new_live_weight, bool flush_cache) {
    if (!g || src < 0 || src >= g->num_nodes || !g->nodes[src].active) return false;
    EdgeNode* curr = g->nodes[src].head;
    while (curr) {
        if (curr->target == dst) {
            /* Keep live weight >= base_weight so ALT and A* remain strictly admissible */
            if (new_live_weight < curr->base_weight) {
                new_live_weight = curr->base_weight;
            }
            curr->live_weight = new_live_weight;
            if (flush_cache && g->attached_cache) {
                lru_cache_flush(g->attached_cache);
            }
            return true;
        }
        curr = curr->next;
    }
    return false;
}

bool graph_list_set_road_closed(GraphList* g, int32_t src, int32_t dst, bool closed) {
    if (!g || src < 0 || src >= g->num_nodes || !g->nodes[src].active) return false;
    EdgeNode* curr = g->nodes[src].head;
    while (curr) {
        if (curr->target == dst) {
            curr->closed = closed;
            if (g->attached_cache) lru_cache_flush(g->attached_cache);
            return true;
        }
        curr = curr->next;
    }
    return false;
}

double graph_list_get_weight(const GraphList* g, int32_t src, int32_t dst) {
    if (!g || src < 0 || src >= g->num_nodes || !g->nodes[src].active) return SR_INF;
    EdgeNode* curr = g->nodes[src].head;
    while (curr) {
        if (curr->target == dst) {
            return curr->closed ? SR_INF : curr->live_weight;
        }
        curr = curr->next;
    }
    return SR_INF;
}

size_t graph_list_memory_bytes(const GraphList* g) {
    if (!g) return 0;
    size_t header_bytes = sizeof(GraphList);
    size_t node_array_bytes = (size_t)g->capacity * sizeof(IntersectionNode);
    size_t edge_list_bytes = (size_t)g->num_edges * sizeof(EdgeNode);
    return header_bytes + node_array_bytes + edge_list_bytes;
}

/* ============================================================================
 * ADJACENCY MATRIX IMPLEMENTATION
 * ============================================================================ */

GraphMatrix* graph_matrix_create(int32_t capacity) {
    if (capacity < 4) capacity = 4;
    GraphMatrix* gm = (GraphMatrix*)calloc(1, sizeof(GraphMatrix));
    if (!gm) return NULL;
    gm->capacity = capacity;
    gm->num_nodes = 0;
    gm->active_nodes = 0;
    gm->num_edges = 0;
    gm->max_speed_mps = 22.22;
    gm->attached_cache = NULL;

    gm->active = (bool*)calloc((size_t)capacity, sizeof(bool));
    gm->x = (double*)calloc((size_t)capacity, sizeof(double));
    gm->z = (double*)calloc((size_t)capacity, sizeof(double));
    size_t total_cells = (size_t)capacity * (size_t)capacity;
    gm->weights = (float*)malloc(total_cells * sizeof(float));
    if (!gm->active || !gm->x || !gm->z || !gm->weights) {
        free(gm->active);
        free(gm->x);
        free(gm->z);
        free(gm->weights);
        free(gm);
        return NULL;
    }
    for (size_t i = 0; i < total_cells; i++) {
        gm->weights[i] = SR_MAT_INF;
    }
    return gm;
}

void graph_matrix_destroy(GraphMatrix* gm) {
    if (!gm) return;
    free(gm->active);
    free(gm->x);
    free(gm->z);
    free(gm->weights);
    free(gm);
}

void graph_matrix_attach_cache(GraphMatrix* gm, LRUCache* cache) {
    if (gm) gm->attached_cache = cache;
}

int32_t graph_matrix_insert_intersection(GraphMatrix* gm, double x, double z) {
    if (!gm || gm->num_nodes >= gm->capacity) return -1;
    int32_t id = gm->num_nodes++;
    gm->active[id] = true;
    gm->x[id] = x;
    gm->z[id] = z;
    gm->active_nodes++;
    if (gm->attached_cache) lru_cache_flush(gm->attached_cache);
    return id;
}

bool graph_matrix_delete_intersection(GraphMatrix* gm, int32_t node_id) {
    if (!gm || node_id < 0 || node_id >= gm->num_nodes || !gm->active[node_id]) return false;
    size_t cap = (size_t)gm->capacity;
    for (int32_t i = 0; i < gm->num_nodes; i++) {
        if (gm->weights[(size_t)node_id * cap + (size_t)i] < SR_MAT_INF * 0.5f) {
            gm->weights[(size_t)node_id * cap + (size_t)i] = SR_MAT_INF;
            gm->num_edges--;
        }
        if (gm->weights[(size_t)i * cap + (size_t)node_id] < SR_MAT_INF * 0.5f) {
            gm->weights[(size_t)i * cap + (size_t)node_id] = SR_MAT_INF;
            gm->num_edges--;
        }
    }
    gm->active[node_id] = false;
    gm->active_nodes--;
    if (gm->attached_cache) lru_cache_flush(gm->attached_cache);
    return true;
}

bool graph_matrix_insert_road(GraphMatrix* gm, int32_t src, int32_t dst, float weight) {
    if (!gm || src < 0 || src >= gm->num_nodes || dst < 0 || dst >= gm->num_nodes) return false;
    if (!gm->active[src] || !gm->active[dst] || src == dst) return false;
    size_t idx = (size_t)src * (size_t)gm->capacity + (size_t)dst;
    if (gm->weights[idx] >= SR_MAT_INF * 0.5f) {
        gm->num_edges++;
    }
    gm->weights[idx] = weight;
    if (gm->attached_cache) lru_cache_flush(gm->attached_cache);
    return true;
}

bool graph_matrix_delete_road(GraphMatrix* gm, int32_t src, int32_t dst) {
    if (!gm || src < 0 || src >= gm->num_nodes || dst < 0 || dst >= gm->num_nodes) return false;
    size_t idx = (size_t)src * (size_t)gm->capacity + (size_t)dst;
    if (gm->weights[idx] >= SR_MAT_INF * 0.5f) return false;
    gm->weights[idx] = SR_MAT_INF;
    gm->num_edges--;
    if (gm->attached_cache) lru_cache_flush(gm->attached_cache);
    return true;
}

bool graph_matrix_update_weight(GraphMatrix* gm, int32_t src, int32_t dst, float new_weight, bool flush_cache) {
    if (!gm || src < 0 || src >= gm->num_nodes || dst < 0 || dst >= gm->num_nodes) return false;
    size_t idx = (size_t)src * (size_t)gm->capacity + (size_t)dst;
    if (gm->weights[idx] >= SR_MAT_INF * 0.5f) return false;
    gm->weights[idx] = new_weight;
    if (flush_cache && gm->attached_cache) {
        lru_cache_flush(gm->attached_cache);
    }
    return true;
}

float graph_matrix_get_weight(const GraphMatrix* gm, int32_t src, int32_t dst) {
    if (!gm || src < 0 || src >= gm->num_nodes || dst < 0 || dst >= gm->num_nodes) return SR_MAT_INF;
    if (!gm->active[src] || !gm->active[dst]) return SR_MAT_INF;
    return gm->weights[(size_t)src * (size_t)gm->capacity + (size_t)dst];
}

size_t graph_matrix_memory_bytes(const GraphMatrix* gm) {
    if (!gm) return 0;
    size_t cap = (size_t)gm->capacity;
    return sizeof(GraphMatrix) + cap * sizeof(bool) + 2 * cap * sizeof(double) + cap * cap * sizeof(float);
}

void populate_matrix_from_list(GraphMatrix* gm, const GraphList* gl) {
    if (!gm || !gl) return;
    int32_t limit = gl->num_nodes < gm->capacity ? gl->num_nodes : gm->capacity;
    size_t cap = (size_t)gm->capacity;
    for (size_t i = 0; i < cap * cap; i++) {
        gm->weights[i] = SR_MAT_INF;
    }
    gm->num_nodes = limit;
    gm->active_nodes = 0;
    gm->num_edges = 0;
    for (int32_t u = 0; u < limit; u++) {
        gm->active[u] = gl->nodes[u].active;
        gm->x[u] = gl->nodes[u].x;
        gm->z[u] = gl->nodes[u].z;
        if (gm->active[u]) {
            gm->active_nodes++;
            EdgeNode* e = gl->nodes[u].head;
            while (e) {
                if (!e->closed && e->target < limit && gl->nodes[e->target].active) {
                    size_t idx = (size_t)u * cap + (size_t)e->target;
                    if (gm->weights[idx] >= SR_MAT_INF * 0.5f) {
                        gm->num_edges++;
                    }
                    gm->weights[idx] = (float)e->live_weight;
                }
                e = e->next;
            }
        }
    }
}

/* ============================================================================
 * BREADTH-FIRST SEARCH (BFS) & DEPTH-FIRST SEARCH (DFS)
 * ============================================================================ */

int32_t graph_list_bfs(const GraphList* g, int32_t start_node, int32_t* visit_order, int32_t max_out) {
    if (!g || start_node < 0 || start_node >= g->num_nodes || !g->nodes[start_node].active) return 0;
    bool* visited = (bool*)calloc((size_t)g->num_nodes, sizeof(bool));
    int32_t* queue = (int32_t*)malloc((size_t)g->num_nodes * sizeof(int32_t));
    if (!visited || !queue) {
        free(visited);
        free(queue);
        return 0;
    }
    int32_t q_head = 0, q_tail = 0, count = 0;
    visited[start_node] = true;
    queue[q_tail++] = start_node;

    while (q_head < q_tail) {
        int32_t u = queue[q_head++];
        if (visit_order && count < max_out) {
            visit_order[count] = u;
        }
        count++;

        EdgeNode* e = g->nodes[u].head;
        while (e) {
            int32_t v = e->target;
            if (!e->closed && v >= 0 && v < g->num_nodes && g->nodes[v].active && !visited[v]) {
                visited[v] = true;
                queue[q_tail++] = v;
            }
            e = e->next;
        }
    }
    free(visited);
    free(queue);
    return count;
}

int32_t graph_list_dfs(const GraphList* g, int32_t start_node, int32_t* visit_order, int32_t max_out) {
    if (!g || start_node < 0 || start_node >= g->num_nodes || !g->nodes[start_node].active) return 0;
    bool* visited = (bool*)calloc((size_t)g->num_nodes, sizeof(bool));
    size_t stack_cap = (size_t)(g->num_edges + g->num_nodes + 16);
    int32_t* stack = (int32_t*)malloc(stack_cap * sizeof(int32_t));
    if (!visited || !stack) {
        free(visited);
        free(stack);
        return 0;
    }
    int32_t top = 0, count = 0;
    stack[top++] = start_node;

    while (top > 0) {
        int32_t u = stack[--top];
        if (visited[u]) continue;
        visited[u] = true;
        if (visit_order && count < max_out) {
            visit_order[count] = u;
        }
        count++;

        EdgeNode* e = g->nodes[u].head;
        while (e) {
            int32_t v = e->target;
            if (!e->closed && v >= 0 && v < g->num_nodes && g->nodes[v].active && !visited[v]) {
                stack[top++] = v;
            }
            e = e->next;
        }
    }
    free(visited);
    free(stack);
    return count;
}

int32_t graph_matrix_bfs(const GraphMatrix* gm, int32_t start_node, int32_t* visit_order, int32_t max_out) {
    if (!gm || start_node < 0 || start_node >= gm->num_nodes || !gm->active[start_node]) return 0;
    bool* visited = (bool*)calloc((size_t)gm->num_nodes, sizeof(bool));
    int32_t* queue = (int32_t*)malloc((size_t)gm->num_nodes * sizeof(int32_t));
    if (!visited || !queue) {
        free(visited);
        free(queue);
        return 0;
    }
    int32_t q_head = 0, q_tail = 0, count = 0;
    size_t cap = (size_t)gm->capacity;
    visited[start_node] = true;
    queue[q_tail++] = start_node;

    while (q_head < q_tail) {
        int32_t u = queue[q_head++];
        if (visit_order && count < max_out) {
            visit_order[count] = u;
        }
        count++;

        const float* row = &gm->weights[(size_t)u * cap];
        for (int32_t v = 0; v < gm->num_nodes; v++) {
            if (row[v] < SR_MAT_INF * 0.5f && gm->active[v] && !visited[v]) {
                visited[v] = true;
                queue[q_tail++] = v;
            }
        }
    }
    free(visited);
    free(queue);
    return count;
}

int32_t graph_matrix_dfs(const GraphMatrix* gm, int32_t start_node, int32_t* visit_order, int32_t max_out) {
    if (!gm || start_node < 0 || start_node >= gm->num_nodes || !gm->active[start_node]) return 0;
    bool* visited = (bool*)calloc((size_t)gm->num_nodes, sizeof(bool));
    size_t stack_cap = (size_t)(gm->num_edges + gm->num_nodes + 16);
    int32_t* stack = (int32_t*)malloc(stack_cap * sizeof(int32_t));
    if (!visited || !stack) {
        free(visited);
        free(stack);
        return 0;
    }
    int32_t top = 0, count = 0;
    size_t cap = (size_t)gm->capacity;
    stack[top++] = start_node;

    while (top > 0) {
        int32_t u = stack[--top];
        if (visited[u]) continue;
        visited[u] = true;
        if (visit_order && count < max_out) {
            visit_order[count] = u;
        }
        count++;

        const float* row = &gm->weights[(size_t)u * cap];
        for (int32_t v = gm->num_nodes - 1; v >= 0; v--) {
            if (row[v] < SR_MAT_INF * 0.5f && gm->active[v] && !visited[v]) {
                stack[top++] = v;
            }
        }
    }
    free(visited);
    free(stack);
    return count;
}

/* ============================================================================
 * SYNTHETIC METROPOLITAN ROAD GRAPH GENERATOR
 * ============================================================================ */

static uint32_t xorshift32(uint32_t* state) {
    uint32_t x = *state;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    *state = x;
    return x;
}

GraphList* generate_synthetic_city_graph(int32_t target_nodes, double extra_edge_density, uint32_t seed) {
    if (target_nodes < 4) target_nodes = 4;
    if (seed == 0) seed = 0xB39A1026u;
    uint32_t rng = seed;

    int32_t cols = (int32_t)ceil(sqrt((double)target_nodes));
    int32_t rows = (target_nodes + cols - 1) / cols;
    GraphList* g = graph_list_create(target_nodes + 16);
    if (!g) return NULL;

    double base_lat = 12.9716;
    double base_lon = 77.5946;
    double block_spacing_m = 110.0;

    for (int32_t i = 0; i < target_nodes; i++) {
        int32_t r = i / cols;
        int32_t c = i % cols;
        double jitter_x = ((double)(xorshift32(&rng) % 1000) / 1000.0 - 0.5) * 18.0;
        double jitter_z = ((double)(xorshift32(&rng) % 1000) / 1000.0 - 0.5) * 18.0;
        double x = (c - cols * 0.5) * block_spacing_m + jitter_x;
        double z = (r - rows * 0.5) * block_spacing_m + jitter_z;
        double lat = base_lat - (z / 111320.0);
        double lon = base_lon + (x / (111320.0 * cos(base_lat * 3.141592653589793 / 180.0)));
        graph_list_insert_intersection(g, 100000000LL + i, lat, lon, x, z);
    }

    /* Connect planar road grid (arterials every 5th road have higher speed limits & 3 lanes) */
    for (int32_t i = 0; i < target_nodes; i++) {
        int32_t r = i / cols;
        int32_t c = i % cols;
        bool is_arterial_r = (r % 5 == 0);
        bool is_arterial_c = (c % 5 == 0);

        /* East neighbor */
        if (c + 1 < cols && i + 1 < target_nodes) {
            int32_t j = i + 1;
            double dx = g->nodes[j].x - g->nodes[i].x;
            double dz = g->nodes[j].z - g->nodes[i].z;
            double dist = sqrt(dx * dx + dz * dz);
            double speed = is_arterial_r ? 16.67 : 11.11; /* 60 km/h vs 40 km/h */
            int32_t lanes = is_arterial_r ? 3 : 2;
            graph_list_insert_road(g, i, j, dist, speed, lanes);
            graph_list_insert_road(g, j, i, dist, speed, lanes);
        }
        /* South neighbor */
        if (r + 1 < rows && i + cols < target_nodes) {
            int32_t j = i + cols;
            double dx = g->nodes[j].x - g->nodes[i].x;
            double dz = g->nodes[j].z - g->nodes[i].z;
            double dist = sqrt(dx * dx + dz * dz);
            double speed = is_arterial_c ? 16.67 : 11.11;
            int32_t lanes = is_arterial_c ? 3 : 2;
            graph_list_insert_road(g, i, j, dist, speed, lanes);
            graph_list_insert_road(g, j, i, dist, speed, lanes);
        }
        /* Occasional diagonal boulevard */
        if ((r + c) % 7 == 0 && c + 1 < cols && r + 1 < rows && i + cols + 1 < target_nodes) {
            int32_t j = i + cols + 1;
            double dx = g->nodes[j].x - g->nodes[i].x;
            double dz = g->nodes[j].z - g->nodes[i].z;
            double dist = sqrt(dx * dx + dz * dz);
            graph_list_insert_road(g, i, j, dist, 15.0, 2);
            graph_list_insert_road(g, j, i, dist, 15.0, 2);
        }
    }

    /* If extra_edge_density > 0, add synthetic edges up to requested density D = E / (V*(V-1)) */
    if (extra_edge_density > 0.0) {
        int64_t max_possible = (int64_t)target_nodes * (int64_t)(target_nodes - 1);
        int64_t target_edges = (int64_t)((double)max_possible * extra_edge_density);
        if (target_edges > max_possible) target_edges = max_possible;

        if (extra_edge_density >= 0.15) {
            /* Deterministic stride fill for dense benchmark graphs */
            for (int32_t u = 0; u < target_nodes && g->num_edges < target_edges; u++) {
                for (int32_t v = 0; v < target_nodes && g->num_edges < target_edges; v++) {
                    if (u == v) continue;
                    uint32_t pick = xorshift32(&rng) % 10000;
                    if ((double)pick / 10000.0 <= extra_edge_density * 1.05) {
                        double dx = g->nodes[v].x - g->nodes[u].x;
                        double dz = g->nodes[v].z - g->nodes[u].z;
                        double dist = sqrt(dx * dx + dz * dz) + 10.0;
                        graph_list_insert_road(g, u, v, dist, 15.0, 2);
                    }
                }
            }
        } else {
            while (g->num_edges < target_edges) {
                int32_t u = (int32_t)(xorshift32(&rng) % (uint32_t)target_nodes);
                int32_t v = (int32_t)(xorshift32(&rng) % (uint32_t)target_nodes);
                if (u == v) continue;
                double dx = g->nodes[v].x - g->nodes[u].x;
                double dz = g->nodes[v].z - g->nodes[u].z;
                double dist = sqrt(dx * dx + dz * dz) + 10.0;
                graph_list_insert_road(g, u, v, dist, 15.0, 2);
            }
        }
    }

    return g;
}
