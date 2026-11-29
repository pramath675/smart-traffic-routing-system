/**
 * ============================================================================
 * SMART TRAFFIC ROUTING SYSTEM — C CODE MATCHED TO YOUR 25-SLIDE PPT
 * ============================================================================
 * Compile & Run:
 *   gcc -O2 core/smart_traffic_dsa_viva.c -o smart_traffic_ppt && ./smart_traffic_ppt
 * ============================================================================
 */

#include <stdio.h>
#include <stdlib.h>
#include <stdbool.h>
#include <float.h>

#define INF 1e9f

/* ============================================================================
 * SLIDE 8: MODELING THE CITY AS A WEIGHTED GRAPH (TRAVEL-TIME FORMULA)
 * Travel time = (length / speed) / (1 - 0.8 * congestion) + signal_delay
 * Example: 500m, 50 km/h (13.889 m/s), congestion 0.5, 20s signal => 80.0 s
 * ============================================================================ */
float compute_road_weight(float length_m, float speed_kmh, float congestion, float signal_delay_s) {
    float speed_mps = speed_kmh * (1000.0f / 3600.0f);
    float base_time = length_m / speed_mps;
    return (base_time / (1.0f - 0.8f * congestion)) + signal_delay_s;
}

/* ============================================================================
 * SLIDES 11 & 12: ADJACENCY LIST VS. ADJACENCY MATRIX
 * ============================================================================ */

/* Adjacency List Node (Singly Linked List — "A Notebook of Real Roads") */
typedef struct EdgeNode {
    int dest;               /* Connected intersection ID */
    float weight;           /* Travel-time cost in seconds */
    struct EdgeNode* next;  /* Next road from this intersection */
} EdgeNode;

typedef struct {
    int V;                  /* Number of intersections (vertices) */
    int E;                  /* Number of roads (edges) */
    EdgeNode** head;        /* Array of V linked-list heads */
} AdjacencyList;

/* Adjacency Matrix ("A V x V Checkerboard Grid") */
typedef struct {
    int V;
    float* cell;            /* V * V grid: cell[u * V + v] */
} AdjacencyMatrix;

AdjacencyList* create_list_graph(int V) {
    AdjacencyList* g = (AdjacencyList*)malloc(sizeof(AdjacencyList));
    g->V = V;
    g->E = 0;
    g->head = (EdgeNode**)calloc(V, sizeof(EdgeNode*));
    return g;
}

AdjacencyMatrix* create_matrix_graph(int V) {
    AdjacencyMatrix* m = (AdjacencyMatrix*)malloc(sizeof(AdjacencyMatrix));
    m->V = V;
    m->cell = (float*)malloc((size_t)V * V * sizeof(float));
    for (size_t i = 0; i < (size_t)V * V; i++) m->cell[i] = INF;
    return m;
}

/* ============================================================================
 * SLIDES 9, 10 & 15: DYNAMIC OPERATIONS (OPENING & CLOSING ROADS)
 * ============================================================================ */

/* Opening a New Road: O(1) Head Insertion in Adjacency List */
void open_road_list(AdjacencyList* g, int u, int v, float weight) {
    EdgeNode* e = (EdgeNode*)malloc(sizeof(EdgeNode));
    e->dest = v;
    e->weight = weight;
    e->next = g->head[u];   /* O(1) link at head */
    g->head[u] = e;
    g->E++;
}

/* Closing a Road: O(deg) in Adjacency List */
void close_road_list(AdjacencyList* g, int u, int v) {
    EdgeNode *cur = g->head[u], *prev = NULL;
    while (cur != NULL) {
        if (cur->dest == v) {
            if (prev) prev->next = cur->next;
            else g->head[u] = cur->next;
            free(cur);
            g->E--;
            return;
        }
        prev = cur;
        cur = cur->next;
    }
}

/* Opening & Closing a Road in Adjacency Matrix: O(1) */
void open_road_matrix(AdjacencyMatrix* m, int u, int v, float weight) {
    m->cell[(size_t)u * m->V + v] = weight;
}
void close_road_matrix(AdjacencyMatrix* m, int u, int v) {
    m->cell[(size_t)u * m->V + v] = INF;
}

/* ============================================================================
 * SLIDES 13 & 14: SUPPORTING DATA STRUCTURES (QUEUE, MIN-HEAP, LRU CACHE)
 * ============================================================================ */

/* 1. FIFO Queue (Ticket Line: First In, First Served — O(1)) */
typedef struct QNode {
    int req_id, src, dst;
    struct QNode* next;
} QNode;

typedef struct {
    QNode *front, *rear;
} FIFOQueue;

void enqueue_request(FIFOQueue* q, int id, int src, int dst) {
    QNode* n = (QNode*)malloc(sizeof(QNode));
    n->req_id = id; n->src = src; n->dst = dst; n->next = NULL;
    if (q->rear) q->rear->next = n; else q->front = n;
    q->rear = n;
}

/* 2. Priority Queue (Binary Min-Heap — Emergency Room / Cheapest Option Next: O(log V)) */
typedef struct {
    int vertex;
    float cost;
} HeapNode;

typedef struct {
    HeapNode* arr;
    int size;
} MinHeap;

void min_heap_push(MinHeap* h, int vertex, float cost) {
    int i = h->size++;
    h->arr[i] = (HeapNode){vertex, cost};
    while (i > 0 && h->arr[i].cost < h->arr[(i - 1) / 2].cost) {
        HeapNode tmp = h->arr[i];
        h->arr[i] = h->arr[(i - 1) / 2];
        h->arr[(i - 1) / 2] = tmp;
        i = (i - 1) / 2;
    }
}

HeapNode min_heap_pop(MinHeap* h) {
    HeapNode top = h->arr[0];
    h->arr[0] = h->arr[--h->size];
    int i = 0;
    while (2 * i + 1 < h->size) {
        int left = 2 * i + 1, right = left + 1, best = left;
        if (right < h->size && h->arr[right].cost < h->arr[left].cost) best = right;
        if (h->arr[i].cost <= h->arr[best].cost) break;
        HeapNode tmp = h->arr[i]; h->arr[i] = h->arr[best]; h->arr[best] = tmp;
        i = best;
    }
    return top;
}

/* 3. LRU Cache Node (Doubly Linked List — Drops Route Unused Longest) */
typedef struct LRUNode {
    int src, dst;
    float cached_time;
    struct LRUNode *prev, *next;
} LRUNode;

/* ============================================================================
 * SLIDES 18, 19 & 20: BFS (FEWEST TURNS), DFS (CONNECTED?), DIJKSTRA (FASTEST)
 * ============================================================================ */

/* 1. BFS — Fewest Turns (Explores outward ring-by-ring using a Queue): O(V + E) */
int bfs_fewest_turns(const AdjacencyList* g, int start, int target) {
    int* hops = (int*)malloc(g->V * sizeof(int));
    int* queue = (int*)malloc(g->V * sizeof(int));
    for (int i = 0; i < g->V; i++) hops[i] = -1;

    int front = 0, rear = 0;
    hops[start] = 0;
    queue[rear++] = start;

    while (front < rear) {
        int u = queue[front++];
        if (u == target) break;
        for (EdgeNode* e = g->head[u]; e != NULL; e = e->next) {
            if (hops[e->dest] == -1) {
                hops[e->dest] = hops[u] + 1;
                queue[rear++] = e->dest;
            }
        }
    }
    int ans = hops[target];
    free(queue); free(hops);
    return ans;
}

/* 2. DFS — Is It Connected? (Goes deep first using recursion/stack): O(V + E) */
void dfs_visit(const AdjacencyList* g, int u, bool* visited) {
    visited[u] = true;
    for (EdgeNode* e = g->head[u]; e != NULL; e = e->next) {
        if (!visited[e->dest]) dfs_visit(g, e->dest, visited);
    }
}

/* 3. Dijkstra — Fastest Route (Expands lowest travel time via Min-Heap): O((V + E) log V) */
float dijkstra_fastest_route(const AdjacencyList* g, int start, int goal) {
    float* dist = (float*)malloc(g->V * sizeof(float));
    for (int i = 0; i < g->V; i++) dist[i] = INF;

    MinHeap pq = { (HeapNode*)malloc((g->E + g->V) * sizeof(HeapNode)), 0 };
    dist[start] = 0.0f;
    min_heap_push(&pq, start, 0.0f);

    while (pq.size > 0) {
        HeapNode cur = min_heap_pop(&pq);
        int u = cur.vertex;
        if (cur.cost > dist[u]) continue;
        if (u == goal) break;

        for (EdgeNode* e = g->head[u]; e != NULL; e = e->next) {
            if (dist[u] + e->weight < dist[e->dest]) {
                dist[e->dest] = dist[u] + e->weight;
                min_heap_push(&pq, e->dest, dist[e->dest]);
            }
        }
    }
    float best = dist[goal];
    free(pq.arr); free(dist);
    return best;
}

/* ============================================================================
 * SLIDES 23 & 24: MEMORY SCALING AT 5,000+ INTERSECTIONS (484 to 8,100 NODES)
 * ============================================================================ */
int main(void) {
    printf("1. SLIDE 8 FORMULA VERIFICATION:\n");
    printf("   500m, 50 km/h, congestion 0.5, 20s signal -> Travel Time = %.1f s\n\n",
           compute_road_weight(500.0f, 50.0f, 0.5f, 20.0f));

    printf("2. SLIDE 23 & 24 MEMORY SCALING TABLE (5 roads/intersection):\n");
    int sizes[] = {484, 1000, 2000, 5184, 8100};
    for (int i = 0; i < 5; i++) {
        size_t V = (size_t)sizes[i];
        size_t E = V * 5;
        /* List: V head pointers (8B) + E EdgeNodes (24B) */
        double list_mb = (double)(V * 8 + E * 24) / (1024.0 * 1024.0);
        /* Matrix: V * V float cells (4B) */
        double mat_mb  = (double)(V * V * 4) / (1024.0 * 1024.0);
        printf("   V = %4zu intersections -> List: %5.2f MB | Matrix: %6.2f MB (%.0fx smaller)\n",
               V, list_mb, mat_mb, mat_mb / list_mb);
    }
    return 0;
}
