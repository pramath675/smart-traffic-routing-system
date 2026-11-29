/**
 * SmartRoute Metropolitan Traffic Routing & Microscopic 3D Simulation Engine
 * C17 Core Header (/core/include/smartroute.h)
 *
 * Implements:
 * 1. Dual Weighted Road Graph:
 *    - Adjacency List (array of Intersection headers + singly linked lists of EdgeNode)
 *    - Adjacency Matrix (contiguous row-major V*V float weight table)
 * 2. Dynamic Operations:
 *    - insert_intersection, delete_intersection, insert_road, delete_road, update_weight
 *    - Breadth-First Search (BFS) and Depth-First Search (DFS) on both representations
 * 3. Traffic Request & Route Cache Structures:
 *    - Normal Request Queue: FIFO singly linked list
 *    - Emergency Request Queue: Array-backed binary min-heap
 *    - LRU Route Cache: Open-chained hash table + doubly linked list, flushed on network change
 * 4. Shortest-Path Routing Engine:
 *    - Dijkstra (Binary Min-Heap)
 *    - A* (Admissible Euclidean/Planar travel-time heuristic)
 *    - Greedy Best-First Search
 *    - ALT (A*, Landmarks, Triangle Inequality with 16 farthest-point landmarks)
 * 5. Microscopic Left-Hand Traffic Simulation:
 *    - Intelligent Driver Model (IDM) car-following with queue spillback
 *    - Mixed vehicles (Car, SUV, Bus, Truck, Emergency)
 *    - 3-lamp traffic signals per approach (Fixed-Time vs. Adaptive Gap-Out/Max-Out)
 *    - Emergency vehicle green-corridor signal pre-emption
 */

#ifndef SMARTROUTE_H
#define SMARTROUTE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define SR_INF 1e30
#define SR_MAT_INF 1e30f
#define SR_ALT_LANDMARKS 16
#define SR_MAX_PATH_LEN 8192

/* ============================================================================
 * 1. GRAPH DATA STRUCTURES (ADJACENCY LIST & ADJACENCY MATRIX)
 * ============================================================================ */

typedef struct EdgeNode {
    int32_t id;             /* Unique directed edge ID */
    int32_t target;         /* Destination intersection index */
    double base_weight;     /* Free-flow travel time (seconds) */
    double live_weight;     /* Congestion-adjusted travel time (seconds) */
    double length_m;        /* Physical road length (meters) */
    double speed_limit_mps; /* Free-flow speed limit (m/s) */
    int32_t lanes;          /* Number of lanes in this direction */
    bool closed;            /* Road closure state */
    struct EdgeNode* next;  /* Next edge in singly linked list */
} EdgeNode;

typedef struct IntersectionNode {
    int32_t id;             /* Intersection ID (0 .. V-1) */
    int64_t osm_id;         /* Original OpenStreetMap node ID (or synthetic ID) */
    double lat;             /* Latitude (degrees) */
    double lon;             /* Longitude (degrees) */
    double x;               /* Local planar East-West meter offset */
    double z;               /* Local planar North-South meter offset */
    bool active;            /* True if intersection is active (not deleted) */
    int32_t out_degree;     /* Number of outgoing road segments */
    EdgeNode* head;         /* Head of singly linked list of outgoing roads */
} IntersectionNode;

typedef struct LRUCache LRUCache;

typedef struct GraphList {
    IntersectionNode* nodes;
    int32_t num_nodes;      /* Highest allocated node slot + 1 */
    int32_t active_nodes;   /* Count of active (non-deleted) intersections */
    int32_t capacity;       /* Allocated capacity of nodes array */
    int32_t num_edges;      /* Active directed roads */
    int32_t next_edge_id;   /* Monotonic edge ID counter */
    double max_speed_mps;   /* Maximum speed across network (for admissible heuristic) */
    LRUCache* attached_cache; /* Automatically flushed on topology/weight mutation */
} GraphList;

typedef struct GraphMatrix {
    int32_t num_nodes;      /* Active slot high-water mark */
    int32_t active_nodes;   /* Count of active intersections */
    int32_t capacity;       /* Row/column dimension of contiguous matrix */
    int32_t num_edges;      /* Count of non-INF directed roads */
    bool* active;           /* Active flag per intersection */
    double* x;              /* Planar X coordinate per intersection */
    double* z;              /* Planar Z coordinate per intersection */
    float* weights;         /* Contiguous capacity * capacity row-major float weights */
    double max_speed_mps;
    LRUCache* attached_cache;
} GraphMatrix;

/* Graph List Lifecycle & Dynamic Operations */
GraphList* graph_list_create(int32_t initial_capacity);
void graph_list_destroy(GraphList* g);
void graph_list_attach_cache(GraphList* g, LRUCache* cache);
int32_t graph_list_insert_intersection(GraphList* g, int64_t osm_id, double lat, double lon, double x, double z);
bool graph_list_delete_intersection(GraphList* g, int32_t node_id);
int32_t graph_list_insert_road(GraphList* g, int32_t src, int32_t dst, double length_m, double speed_limit_mps, int32_t lanes);
bool graph_list_delete_road(GraphList* g, int32_t src, int32_t dst);
bool graph_list_update_weight(GraphList* g, int32_t src, int32_t dst, double new_live_weight, bool flush_cache);
bool graph_list_set_road_closed(GraphList* g, int32_t src, int32_t dst, bool closed);
double graph_list_get_weight(const GraphList* g, int32_t src, int32_t dst);
size_t graph_list_memory_bytes(const GraphList* g);

/* Graph Matrix Lifecycle & Dynamic Operations */
GraphMatrix* graph_matrix_create(int32_t capacity);
void graph_matrix_destroy(GraphMatrix* gm);
void graph_matrix_attach_cache(GraphMatrix* gm, LRUCache* cache);
int32_t graph_matrix_insert_intersection(GraphMatrix* gm, double x, double z);
bool graph_matrix_delete_intersection(GraphMatrix* gm, int32_t node_id);
bool graph_matrix_insert_road(GraphMatrix* gm, int32_t src, int32_t dst, float weight);
bool graph_matrix_delete_road(GraphMatrix* gm, int32_t src, int32_t dst);
bool graph_matrix_update_weight(GraphMatrix* gm, int32_t src, int32_t dst, float new_weight, bool flush_cache);
float graph_matrix_get_weight(const GraphMatrix* gm, int32_t src, int32_t dst);
size_t graph_matrix_memory_bytes(const GraphMatrix* gm);

/* Graph Traversals (BFS & DFS) on both List and Matrix */
int32_t graph_list_bfs(const GraphList* g, int32_t start_node, int32_t* visit_order, int32_t max_out);
int32_t graph_list_dfs(const GraphList* g, int32_t start_node, int32_t* visit_order, int32_t max_out);
int32_t graph_matrix_bfs(const GraphMatrix* gm, int32_t start_node, int32_t* visit_order, int32_t max_out);
int32_t graph_matrix_dfs(const GraphMatrix* gm, int32_t start_node, int32_t* visit_order, int32_t max_out);

/* ============================================================================
 * 2. QUEUES, PRIORITY QUEUES (BINARY MIN-HEAP), AND LRU CACHE
 * ============================================================================ */

typedef struct RouteRequest {
    int32_t request_id;
    int32_t src;
    int32_t dst;
    int32_t priority;       /* 0 = normal, 1..10 = emergency severity (lower = more urgent) */
    uint64_t timestamp_ns;  /* Tie-breaker for FIFO ordering within same priority */
    int32_t vehicle_type;
} RouteRequest;

/* FIFO Queue implemented via Singly Linked List for Normal Requests */
typedef struct RequestQueueNode {
    RouteRequest req;
    struct RequestQueueNode* next;
} RequestQueueNode;

typedef struct NormalRequestQueue {
    RequestQueueNode* head;
    RequestQueueNode* tail;
    int32_t size;
    uint64_t total_enqueued;
    uint64_t total_dequeued;
} NormalRequestQueue;

NormalRequestQueue* normal_queue_create(void);
void normal_queue_destroy(NormalRequestQueue* q);
bool normal_queue_enqueue(NormalRequestQueue* q, RouteRequest req);
bool normal_queue_dequeue(NormalRequestQueue* q, RouteRequest* out_req);
bool normal_queue_is_empty(const NormalRequestQueue* q);

/* Priority Queue implemented via Binary Min-Heap for Emergency Requests */
typedef struct EmergencyMinHeap {
    RouteRequest* heap;
    int32_t size;
    int32_t capacity;
    uint64_t total_pushed;
    uint64_t total_popped;
} EmergencyMinHeap;

EmergencyMinHeap* emergency_heap_create(int32_t initial_capacity);
void emergency_heap_destroy(EmergencyMinHeap* h);
bool emergency_heap_push(EmergencyMinHeap* h, RouteRequest req);
bool emergency_heap_pop(EmergencyMinHeap* h, RouteRequest* out_req);
bool emergency_heap_is_empty(const EmergencyMinHeap* h);

/* Binary Min-Heap for Shortest-Path Graph Search (Dijkstra, A*, Greedy, ALT) */
typedef struct SearchHeapNode {
    int32_t vertex;
    double f_score;
} SearchHeapNode;

typedef struct SearchMinHeap {
    SearchHeapNode* data;
    int32_t* pos;           /* Vertex -> current heap index (-1 if not in heap) */
    int32_t size;
    int32_t capacity;
    int32_t max_nodes;
    uint64_t push_ops;
    uint64_t pop_ops;
    uint64_t decrease_key_ops;
} SearchMinHeap;

SearchMinHeap* search_heap_create(int32_t max_nodes);
void search_heap_destroy(SearchMinHeap* h);
void search_heap_clear(SearchMinHeap* h);
void search_heap_push_or_decrease(SearchMinHeap* h, int32_t vertex, double f_score);
bool search_heap_pop(SearchMinHeap* h, int32_t* out_vertex, double* out_f_score);
bool search_heap_is_empty(const SearchMinHeap* h);

/* LRU Route Cache (Hash Table + Doubly Linked List) */
typedef struct LRUCacheEntry {
    uint64_t key;           /* ((uint64_t)src << 32) | (uint32_t)dst */
    double total_cost;      /* Cached path travel time */
    int32_t path_len;       /* Number of vertices in cached path */
    int32_t* path_nodes;    /* Dynamically allocated array of vertex IDs */
    struct LRUCacheEntry* prev;       /* Doubly linked list prev (towards MRU) */
    struct LRUCacheEntry* next;       /* Doubly linked list next (towards LRU) */
    struct LRUCacheEntry* hash_next;  /* Separate chaining bucket pointer */
} LRUCacheEntry;

struct LRUCache {
    LRUCacheEntry** buckets;
    int32_t num_buckets;
    int32_t capacity;
    int32_t size;
    LRUCacheEntry* head;    /* Most Recently Used (MRU) */
    LRUCacheEntry* tail;    /* Least Recently Used (LRU) */
    uint64_t hits;
    uint64_t misses;
    uint64_t flushes;
    uint64_t evictions;
};

LRUCache* lru_cache_create(int32_t capacity, int32_t num_buckets);
void lru_cache_destroy(LRUCache* cache);
bool lru_cache_get(LRUCache* cache, int32_t src, int32_t dst, double* out_cost, int32_t* out_path, int32_t* out_len, int32_t max_path_cap);
void lru_cache_put(LRUCache* cache, int32_t src, int32_t dst, double cost, const int32_t* path, int32_t path_len);
void lru_cache_flush(LRUCache* cache);
double lru_cache_hit_rate(const LRUCache* cache);

/* ============================================================================
 * 3. ROUTING ALGORITHMS (DIJKSTRA, A*, GREEDY BEST-FIRST, ALT LANDMARKS)
 * ============================================================================ */

typedef enum RoutingAlgo {
    SR_ALGO_DIJKSTRA = 0,
    SR_ALGO_ASTAR = 1,
    SR_ALGO_GREEDY = 2,
    SR_ALGO_ALT = 3
} RoutingAlgo;

typedef struct RouteResult {
    bool found;
    double total_cost;          /* Sum of live edge travel times (seconds) */
    double total_distance_m;    /* Sum of physical road lengths (meters) */
    int32_t path_len;           /* Number of intersections in path */
    int32_t path[SR_MAX_PATH_LEN];
    int32_t nodes_visited;      /* Number of vertices settled/popped */
    uint64_t heap_ops;          /* Total heap push + pop + decrease-key operations */
    double elapsed_us;          /* Measured query execution time in microseconds */
    bool from_cache;            /* True if served from LRU cache */
} RouteResult;

typedef struct ALTPrecomputation {
    int32_t num_landmarks;
    int32_t num_nodes;
    int32_t landmarks[SR_ALT_LANDMARKS];
    double* dist_from_landmark; /* [SR_ALT_LANDMARKS * num_nodes] */
    double* dist_to_landmark;   /* [SR_ALT_LANDMARKS * num_nodes] */
    double precompute_ms;
    bool valid;
} ALTPrecomputation;

ALTPrecomputation* alt_precompute(const GraphList* g, int32_t num_landmarks);
void alt_destroy(ALTPrecomputation* alt);

bool route_graph_list(
    const GraphList* g,
    const ALTPrecomputation* alt,
    LRUCache* cache,
    RoutingAlgo algo,
    int32_t src,
    int32_t dst,
    RouteResult* out_res
);

bool route_graph_matrix_dijkstra(
    const GraphMatrix* gm,
    int32_t src,
    int32_t dst,
    RouteResult* out_res
);

/* ============================================================================
 * 4. MICROSCOPIC TRAFFIC SIMULATION (IDM, SIGNALS, EMERGENCY GREEN CORRIDOR)
 * ============================================================================ */

typedef enum VehicleType {
    SR_VEH_CAR = 0,
    SR_VEH_SUV = 1,
    SR_VEH_BUS = 2,
    SR_VEH_TRUCK = 3,
    SR_VEH_EMERGENCY = 4
} VehicleType;

typedef enum SignalPhaseState {
    SR_SIG_GREEN = 0,
    SR_SIG_YELLOW = 1,
    SR_SIG_RED = 2
} SignalPhaseState;

typedef enum SignalControllerMode {
    SR_CTRL_FIXED_TIME = 0,
    SR_CTRL_ADAPTIVE = 1
} SignalControllerMode;

/* Each intersection controls two primary orthogonal approach groups (Phase 0: NS, Phase 1: EW)
 * with explicit 3-lamp states (Green -> Yellow -> All-Red clearance) and pedestrian zebra phase */
typedef struct IntersectionSignal {
    int32_t node_id;
    int32_t active_group;       /* 0 = NS approaches, 1 = EW approaches */
    SignalPhaseState lamp[2];   /* Current lamp for group 0 (NS) and group 1 (EW) */
    bool in_all_red;            /* True during all-red clearance interval */
    bool pedestrian_walk;       /* True when pedestrian zebra crossings are active */
    double phase_timer_s;       /* Elapsed time in current phase state */
    double current_green_dur_s; /* Planned green duration */
    double time_since_last_veh; /* Gap-out detector timer on active green approaches */
    int32_t queue_count[2];     /* Live queued vehicles on NS vs EW approaches */
    bool preempted;             /* True when an emergency vehicle forces a Green Corridor */
    int32_t preempt_group;      /* Approach group forced green by emergency vehicle */
} IntersectionSignal;

typedef struct SimVehicle {
    int32_t id;
    VehicleType type;
    bool active;
    double length_m;
    double desired_speed_mps;
    double max_accel_mps2;
    double comf_decel_mps2;
    double min_gap_m;
    double time_headway_s;

    int32_t path[128];
    int32_t path_len;
    int32_t path_index;         /* Current index in path (moving from path[idx] -> path[idx+1]) */
    int32_t current_edge_id;
    int32_t lane_index;

    double pos_on_edge_m;       /* Longitudinal distance along current directed road (0 .. length_m) */
    double speed_mps;           /* Current longitudinal velocity (m/s) */
    double accel_mps2;          /* Current longitudinal acceleration (m/s^2) */
    bool braking;               /* True if decelerating or stopped at signal/queue */
    bool stopped;               /* True if speed_mps < 0.2 m/s */
    bool yielding_turn;         /* True if yielding on a crossing right-turn or merge */

    double total_wait_time_s;   /* Cumulative stopped/queued wait time during current trip */
    double total_trip_time_s;   /* Total elapsed trip time */
} SimVehicle;

typedef struct SimulationStats {
    double sim_time_s;
    int32_t active_vehicles;
    int32_t stopped_vehicles;
    int32_t completed_trips;
    double avg_speed_kmh;
    double avg_wait_per_trip_s;
    int32_t red_light_violations;
    int32_t vehicle_overlaps;
    int32_t emergency_active_count;
    int32_t active_pedestrians;
    double rain_intensity;      /* 0.0 = clear, 1.0 = heavy monsoon rain */
} SimulationStats;

typedef struct TrafficSimulation {
    GraphList* graph;
    ALTPrecomputation* alt;
    LRUCache* cache;
    NormalRequestQueue* normal_queue;
    EmergencyMinHeap* emergency_heap;

    IntersectionSignal* signals;
    SignalControllerMode controller_mode;

    SimVehicle* vehicles;
    int32_t num_vehicles;
    int32_t max_vehicles;

    uint32_t rng_state;
    double rain_factor;         /* 1.0 clear, 0.78 rain speed reduction */
    SimulationStats stats;
    double cumulative_completed_wait_s;
} TrafficSimulation;

TrafficSimulation* sim_create(
    GraphList* g,
    ALTPrecomputation* alt,
    LRUCache* cache,
    int32_t num_vehicles,
    SignalControllerMode mode,
    uint32_t seed
);
void sim_destroy(TrafficSimulation* sim);
void sim_set_controller_mode(TrafficSimulation* sim, SignalControllerMode mode);
void sim_set_rain(TrafficSimulation* sim, double rain_intensity);
int32_t sim_dispatch_emergency(TrafficSimulation* sim, int32_t src, int32_t dst);
void sim_reroute_on_closure(TrafficSimulation* sim, int32_t closed_src, int32_t closed_dst);
void sim_step(TrafficSimulation* sim, double dt_s);

/* Synthetic Graph Generator for Testing & Scaling Benchmarks (100 .. 250,000 nodes) */
GraphList* generate_synthetic_city_graph(int32_t target_nodes, double extra_edge_density, uint32_t seed);
void populate_matrix_from_list(GraphMatrix* gm, const GraphList* gl);

/* High-Resolution Monotonic Timer (Microseconds) */
double sr_now_us(void);

#ifdef __cplusplus
}
#endif

#endif /* SMARTROUTE_H */
