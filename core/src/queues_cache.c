/**
 * SmartRoute C17 Core — Queues, Binary Min-Heaps, and LRU Route Cache (/core/src/queues_cache.c)
 *
 * Implements:
 * 1. NormalRequestQueue: FIFO queue backed by a singly linked list
 * 2. EmergencyMinHeap: Priority queue backed by an array binary min-heap
 * 3. SearchMinHeap: Indexed binary min-heap with O(log V) decrease-key for routing
 * 4. LRUCache: Open-chained hash table + doubly linked list with automatic network-change flushing
 */

#include "../include/smartroute.h"
#include <stdlib.h>
#include <string.h>

/* ============================================================================
 * 1. FIFO LINKED-LIST QUEUE FOR NORMAL REQUESTS
 * ============================================================================ */

NormalRequestQueue* normal_queue_create(void) {
    NormalRequestQueue* q = (NormalRequestQueue*)calloc(1, sizeof(NormalRequestQueue));
    return q;
}

void normal_queue_destroy(NormalRequestQueue* q) {
    if (!q) return;
    RequestQueueNode* curr = q->head;
    while (curr) {
        RequestQueueNode* next = curr->next;
        free(curr);
        curr = next;
    }
    free(q);
}

bool normal_queue_enqueue(NormalRequestQueue* q, RouteRequest req) {
    if (!q) return false;
    RequestQueueNode* node = (RequestQueueNode*)malloc(sizeof(RequestQueueNode));
    if (!node) return false;
    node->req = req;
    node->next = NULL;
    if (q->tail) {
        q->tail->next = node;
        q->tail = node;
    } else {
        q->head = node;
        q->tail = node;
    }
    q->size++;
    q->total_enqueued++;
    return true;
}

bool normal_queue_dequeue(NormalRequestQueue* q, RouteRequest* out_req) {
    if (!q || !q->head) return false;
    RequestQueueNode* node = q->head;
    if (out_req) *out_req = node->req;
    q->head = node->next;
    if (!q->head) q->tail = NULL;
    free(node);
    q->size--;
    q->total_dequeued++;
    return true;
}

bool normal_queue_is_empty(const NormalRequestQueue* q) {
    return !q || q->size == 0;
}

/* ============================================================================
 * 2. BINARY MIN-HEAP FOR EMERGENCY REQUESTS
 * ============================================================================ */

static bool emergency_less(const RouteRequest* a, const RouteRequest* b) {
    if (a->priority != b->priority) {
        return a->priority < b->priority;
    }
    return a->timestamp_ns < b->timestamp_ns;
}

EmergencyMinHeap* emergency_heap_create(int32_t initial_capacity) {
    if (initial_capacity < 16) initial_capacity = 16;
    EmergencyMinHeap* h = (EmergencyMinHeap*)calloc(1, sizeof(EmergencyMinHeap));
    if (!h) return NULL;
    h->heap = (RouteRequest*)malloc((size_t)initial_capacity * sizeof(RouteRequest));
    if (!h->heap) {
        free(h);
        return NULL;
    }
    h->capacity = initial_capacity;
    h->size = 0;
    return h;
}

void emergency_heap_destroy(EmergencyMinHeap* h) {
    if (!h) return;
    free(h->heap);
    free(h);
}

bool emergency_heap_push(EmergencyMinHeap* h, RouteRequest req) {
    if (!h) return false;
    if (h->size >= h->capacity) {
        int32_t new_cap = h->capacity * 2;
        RouteRequest* resized = (RouteRequest*)realloc(h->heap, (size_t)new_cap * sizeof(RouteRequest));
        if (!resized) return false;
        h->heap = resized;
        h->capacity = new_cap;
    }
    int32_t idx = h->size++;
    h->heap[idx] = req;
    while (idx > 0) {
        int32_t parent = (idx - 1) / 2;
        if (emergency_less(&h->heap[idx], &h->heap[parent])) {
            RouteRequest tmp = h->heap[idx];
            h->heap[idx] = h->heap[parent];
            h->heap[parent] = tmp;
            idx = parent;
        } else {
            break;
        }
    }
    h->total_pushed++;
    return true;
}

bool emergency_heap_pop(EmergencyMinHeap* h, RouteRequest* out_req) {
    if (!h || h->size == 0) return false;
    if (out_req) *out_req = h->heap[0];
    h->size--;
    if (h->size > 0) {
        h->heap[0] = h->heap[h->size];
        int32_t idx = 0;
        while (true) {
            int32_t left = 2 * idx + 1;
            int32_t right = 2 * idx + 2;
            int32_t smallest = idx;
            if (left < h->size && emergency_less(&h->heap[left], &h->heap[smallest])) {
                smallest = left;
            }
            if (right < h->size && emergency_less(&h->heap[right], &h->heap[smallest])) {
                smallest = right;
            }
            if (smallest != idx) {
                RouteRequest tmp = h->heap[idx];
                h->heap[idx] = h->heap[smallest];
                h->heap[smallest] = tmp;
                idx = smallest;
            } else {
                break;
            }
        }
    }
    h->total_popped++;
    return true;
}

bool emergency_heap_is_empty(const EmergencyMinHeap* h) {
    return !h || h->size == 0;
}

/* ============================================================================
 * 3. INDEXED BINARY MIN-HEAP FOR GRAPH ROUTING
 * ============================================================================ */

SearchMinHeap* search_heap_create(int32_t max_nodes) {
    if (max_nodes < 16) max_nodes = 16;
    SearchMinHeap* h = (SearchMinHeap*)calloc(1, sizeof(SearchMinHeap));
    if (!h) return NULL;
    h->data = (SearchHeapNode*)malloc((size_t)max_nodes * sizeof(SearchHeapNode));
    h->pos = (int32_t*)malloc((size_t)max_nodes * sizeof(int32_t));
    if (!h->data || !h->pos) {
        free(h->data);
        free(h->pos);
        free(h);
        return NULL;
    }
    for (int32_t i = 0; i < max_nodes; i++) {
        h->pos[i] = -1;
    }
    h->capacity = max_nodes;
    h->max_nodes = max_nodes;
    h->size = 0;
    return h;
}

void search_heap_destroy(SearchMinHeap* h) {
    if (!h) return;
    free(h->data);
    free(h->pos);
    free(h);
}

void search_heap_clear(SearchMinHeap* h) {
    if (!h) return;
    for (int32_t i = 0; i < h->size; i++) {
        h->pos[h->data[i].vertex] = -1;
    }
    h->size = 0;
    h->push_ops = 0;
    h->pop_ops = 0;
    h->decrease_key_ops = 0;
}

static void search_heap_swap(SearchMinHeap* h, int32_t i, int32_t j) {
    SearchHeapNode tmp = h->data[i];
    h->data[i] = h->data[j];
    h->data[j] = tmp;
    h->pos[h->data[i].vertex] = i;
    h->pos[h->data[j].vertex] = j;
}

static void search_heap_sift_up(SearchMinHeap* h, int32_t idx) {
    while (idx > 0) {
        int32_t parent = (idx - 1) >> 1;
        if (h->data[idx].f_score < h->data[parent].f_score) {
            search_heap_swap(h, idx, parent);
            idx = parent;
        } else {
            break;
        }
    }
}

static void search_heap_sift_down(SearchMinHeap* h, int32_t idx) {
    while (true) {
        int32_t left = (idx << 1) + 1;
        int32_t right = left + 1;
        int32_t smallest = idx;
        if (left < h->size && h->data[left].f_score < h->data[smallest].f_score) {
            smallest = left;
        }
        if (right < h->size && h->data[right].f_score < h->data[smallest].f_score) {
            smallest = right;
        }
        if (smallest != idx) {
            search_heap_swap(h, idx, smallest);
            idx = smallest;
        } else {
            break;
        }
    }
}

void search_heap_push_or_decrease(SearchMinHeap* h, int32_t vertex, double f_score) {
    if (!h || vertex < 0 || vertex >= h->max_nodes) return;
    int32_t existing_idx = h->pos[vertex];
    if (existing_idx != -1) {
        if (f_score < h->data[existing_idx].f_score) {
            h->data[existing_idx].f_score = f_score;
            search_heap_sift_up(h, existing_idx);
            h->decrease_key_ops++;
        }
        return;
    }
    int32_t idx = h->size++;
    h->data[idx].vertex = vertex;
    h->data[idx].f_score = f_score;
    h->pos[vertex] = idx;
    search_heap_sift_up(h, idx);
    h->push_ops++;
}

bool search_heap_pop(SearchMinHeap* h, int32_t* out_vertex, double* out_f_score) {
    if (!h || h->size == 0) return false;
    int32_t top_v = h->data[0].vertex;
    double top_f = h->data[0].f_score;
    h->pos[top_v] = -1;
    h->size--;
    if (h->size > 0) {
        h->data[0] = h->data[h->size];
        h->pos[h->data[0].vertex] = 0;
        search_heap_sift_down(h, 0);
    }
    if (out_vertex) *out_vertex = top_v;
    if (out_f_score) *out_f_score = top_f;
    h->pop_ops++;
    return true;
}

bool search_heap_is_empty(const SearchMinHeap* h) {
    return !h || h->size == 0;
}

/* ============================================================================
 * 4. LRU ROUTE CACHE (HASH TABLE + DOUBLY LINKED LIST)
 * ============================================================================ */

static uint64_t make_route_key(int32_t src, int32_t dst) {
    return ((uint64_t)(uint32_t)src << 32) | (uint64_t)(uint32_t)dst;
}

static uint32_t hash_route_key(uint64_t key, int32_t num_buckets) {
    /* MurmurHash3 64-bit finalizer mix */
    key ^= key >> 33;
    key *= 0xff51afd7ed558ccdULL;
    key ^= key >> 33;
    key *= 0xc4ceb9fe1a85ec53ULL;
    key ^= key >> 33;
    return (uint32_t)(key % (uint64_t)num_buckets);
}

LRUCache* lru_cache_create(int32_t capacity, int32_t num_buckets) {
    if (capacity < 4) capacity = 4;
    if (num_buckets < 16) num_buckets = 16;
    LRUCache* cache = (LRUCache*)calloc(1, sizeof(LRUCache));
    if (!cache) return NULL;
    cache->buckets = (LRUCacheEntry**)calloc((size_t)num_buckets, sizeof(LRUCacheEntry*));
    if (!cache->buckets) {
        free(cache);
        return NULL;
    }
    cache->capacity = capacity;
    cache->num_buckets = num_buckets;
    return cache;
}

static void lru_detach_node(LRUCache* cache, LRUCacheEntry* entry) {
    if (entry->prev) {
        entry->prev->next = entry->next;
    } else {
        cache->head = entry->next;
    }
    if (entry->next) {
        entry->next->prev = entry->prev;
    } else {
        cache->tail = entry->prev;
    }
    entry->prev = NULL;
    entry->next = NULL;
}

static void lru_attach_front(LRUCache* cache, LRUCacheEntry* entry) {
    entry->prev = NULL;
    entry->next = cache->head;
    if (cache->head) {
        cache->head->prev = entry;
    }
    cache->head = entry;
    if (!cache->tail) {
        cache->tail = entry;
    }
}

void lru_cache_flush(LRUCache* cache) {
    if (!cache) return;
    LRUCacheEntry* curr = cache->head;
    while (curr) {
        LRUCacheEntry* next = curr->next;
        free(curr->path_nodes);
        free(curr);
        curr = next;
    }
    memset(cache->buckets, 0, (size_t)cache->num_buckets * sizeof(LRUCacheEntry*));
    cache->head = NULL;
    cache->tail = NULL;
    cache->size = 0;
    cache->flushes++;
}

void lru_cache_destroy(LRUCache* cache) {
    if (!cache) return;
    lru_cache_flush(cache);
    free(cache->buckets);
    free(cache);
}

bool lru_cache_get(
    LRUCache* cache,
    int32_t src,
    int32_t dst,
    double* out_cost,
    int32_t* out_path,
    int32_t* out_len,
    int32_t max_path_cap
) {
    if (!cache) return false;
    uint64_t key = make_route_key(src, dst);
    uint32_t b = hash_route_key(key, cache->num_buckets);
    LRUCacheEntry* curr = cache->buckets[b];
    while (curr) {
        if (curr->key == key) {
            /* Promote to MRU head */
            if (cache->head != curr) {
                lru_detach_node(cache, curr);
                lru_attach_front(cache, curr);
            }
            if (out_cost) *out_cost = curr->total_cost;
            if (out_len) *out_len = curr->path_len;
            if (out_path && max_path_cap > 0) {
                int32_t copy_n = curr->path_len < max_path_cap ? curr->path_len : max_path_cap;
                memcpy(out_path, curr->path_nodes, (size_t)copy_n * sizeof(int32_t));
            }
            cache->hits++;
            return true;
        }
        curr = curr->hash_next;
    }
    cache->misses++;
    return false;
}

void lru_cache_put(LRUCache* cache, int32_t src, int32_t dst, double cost, const int32_t* path, int32_t path_len) {
    if (!cache || !path || path_len <= 0) return;
    uint64_t key = make_route_key(src, dst);
    uint32_t b = hash_route_key(key, cache->num_buckets);

    /* Check if entry already exists */
    LRUCacheEntry* curr = cache->buckets[b];
    while (curr) {
        if (curr->key == key) {
            int32_t* new_nodes = (int32_t*)malloc((size_t)path_len * sizeof(int32_t));
            if (!new_nodes) return;
            memcpy(new_nodes, path, (size_t)path_len * sizeof(int32_t));
            free(curr->path_nodes);
            curr->path_nodes = new_nodes;
            curr->path_len = path_len;
            curr->total_cost = cost;
            if (cache->head != curr) {
                lru_detach_node(cache, curr);
                lru_attach_front(cache, curr);
            }
            return;
        }
        curr = curr->hash_next;
    }

    /* Evict LRU tail if at capacity */
    if (cache->size >= cache->capacity && cache->tail) {
        LRUCacheEntry* victim = cache->tail;
        lru_detach_node(cache, victim);

        uint32_t vb = hash_route_key(victim->key, cache->num_buckets);
        LRUCacheEntry* prev = NULL;
        LRUCacheEntry* scan = cache->buckets[vb];
        while (scan) {
            if (scan == victim) {
                if (prev) prev->hash_next = scan->hash_next;
                else cache->buckets[vb] = scan->hash_next;
                break;
            }
            prev = scan;
            scan = scan->hash_next;
        }
        free(victim->path_nodes);
        free(victim);
        cache->size--;
        cache->evictions++;
    }

    LRUCacheEntry* entry = (LRUCacheEntry*)calloc(1, sizeof(LRUCacheEntry));
    if (!entry) return;
    entry->path_nodes = (int32_t*)malloc((size_t)path_len * sizeof(int32_t));
    if (!entry->path_nodes) {
        free(entry);
        return;
    }
    memcpy(entry->path_nodes, path, (size_t)path_len * sizeof(int32_t));
    entry->key = key;
    entry->total_cost = cost;
    entry->path_len = path_len;

    entry->hash_next = cache->buckets[b];
    cache->buckets[b] = entry;
    lru_attach_front(cache, entry);
    cache->size++;
}

double lru_cache_hit_rate(const LRUCache* cache) {
    if (!cache) return 0.0;
    uint64_t total = cache->hits + cache->misses;
    return total == 0 ? 0.0 : ((double)cache->hits * 100.0) / (double)total;
}
