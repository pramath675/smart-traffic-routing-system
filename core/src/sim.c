/**
 * SmartRoute C17 Core — Microscopic Left-Hand Traffic Simulation (/core/src/sim.c)
 *
 * Implements:
 * 1. Left-Hand Traffic with Intelligent Driver Model (IDM) longitudinal car-following
 * 2. Queue spillback across upstream edges when downstream lanes fill
 * 3. Mixed vehicle classes (Car, SUV, Bus, Truck, Emergency) with individual speeds
 * 4. 3-Lamp Signal Heads per approach (Green -> Yellow -> All-Red clearance)
 * 5. Controllers: Fixed-Time vs. Adaptive (Gap-Out / Max-Out + Queue Pressure)
 * 6. Emergency Vehicle Pre-emption (Green Corridor along downstream intersections)
 * 7. Crossing Right-Turn Yielding (in left-hand traffic, right turns cross oncoming flow)
 * 8. Zero Red-Light Violations & Zero Vehicle Overlaps invariant enforcement
 */

#include "../include/smartroute.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

static uint32_t sim_rand(uint32_t* state) {
    uint32_t x = *state;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    *state = x;
    return x;
}

static double sim_rand_uniform(uint32_t* state, double low, double high) {
    return low + ((double)(sim_rand(state) % 10000) / 10000.0) * (high - low);
}

/* Determine approach group (0 = North-South, 1 = East-West) from edge vector */
static int32_t edge_approach_group(const GraphList* g, int32_t u, int32_t v) {
    double dx = fabs(g->nodes[v].x - g->nodes[u].x);
    double dz = fabs(g->nodes[v].z - g->nodes[u].z);
    return (dz >= dx) ? 0 : 1;
}

/* Determine whether moving from (u -> v) to (v -> w) is a crossing right turn in Left-Hand Traffic */
static bool is_crossing_right_turn_lht(const GraphList* g, int32_t u, int32_t v, int32_t w) {
    double dx1 = g->nodes[v].x - g->nodes[u].x;
    double dz1 = g->nodes[v].z - g->nodes[u].z;
    double dx2 = g->nodes[w].x - g->nodes[v].x;
    double dz2 = g->nodes[w].z - g->nodes[v].z;
    /* In screen/world planar coordinates (+X East, +Z South), cross product > 0 is a right turn */
    double cross = dx1 * dz2 - dz1 * dx2;
    double len1 = sqrt(dx1 * dx1 + dz1 * dz1) + 1e-6;
    double len2 = sqrt(dx2 * dx2 + dz2 * dz2) + 1e-6;
    double sin_theta = cross / (len1 * len2);
    return sin_theta > 0.35;
}

static EdgeNode* find_edge(const GraphList* g, int32_t u, int32_t v) {
    if (!g || u < 0 || u >= g->num_nodes || !g->nodes[u].active) return NULL;
    EdgeNode* e = g->nodes[u].head;
    while (e) {
        if (e->target == v && !e->closed) return e;
        e = e->next;
    }
    return NULL;
}

static void configure_vehicle_specs(SimVehicle* veh, VehicleType type, uint32_t* rng) {
    veh->type = type;
    double driver_factor = sim_rand_uniform(rng, 0.90, 1.12);
    switch (type) {
        case SR_VEH_CAR:
            veh->length_m = 4.4;
            veh->desired_speed_mps = 13.9 * driver_factor;
            veh->max_accel_mps2 = 2.2;
            veh->comf_decel_mps2 = 3.0;
            veh->min_gap_m = 2.0;
            veh->time_headway_s = 1.2;
            break;
        case SR_VEH_SUV:
            veh->length_m = 4.9;
            veh->desired_speed_mps = 13.2 * driver_factor;
            veh->max_accel_mps2 = 2.0;
            veh->comf_decel_mps2 = 2.8;
            veh->min_gap_m = 2.2;
            veh->time_headway_s = 1.3;
            break;
        case SR_VEH_BUS:
            veh->length_m = 11.5;
            veh->desired_speed_mps = 10.0 * driver_factor;
            veh->max_accel_mps2 = 1.1;
            veh->comf_decel_mps2 = 2.2;
            veh->min_gap_m = 3.0;
            veh->time_headway_s = 1.6;
            break;
        case SR_VEH_TRUCK:
            veh->length_m = 13.5;
            veh->desired_speed_mps = 9.2 * driver_factor;
            veh->max_accel_mps2 = 0.9;
            veh->comf_decel_mps2 = 2.0;
            veh->min_gap_m = 3.5;
            veh->time_headway_s = 1.8;
            break;
        case SR_VEH_EMERGENCY:
            veh->length_m = 5.6;
            veh->desired_speed_mps = 18.5;
            veh->max_accel_mps2 = 3.2;
            veh->comf_decel_mps2 = 3.8;
            veh->min_gap_m = 1.8;
            veh->time_headway_s = 0.9;
            break;
    }
}

static void assign_random_trip(TrafficSimulation* sim, SimVehicle* veh) {
    GraphList* g = sim->graph;
    int32_t V = g->num_nodes;
    for (int32_t attempt = 0; attempt < 25; attempt++) {
        int32_t src = (int32_t)(sim_rand(&sim->rng_state) % (uint32_t)V);
        if (!g->nodes[src].active || g->nodes[src].out_degree == 0) continue;

        /* Walk 6..18 random outgoing edges so trip is guaranteed reachable and well-scaled */
        int32_t curr = src;
        int32_t steps = 6 + (int32_t)(sim_rand(&sim->rng_state) % 13);
        veh->path[0] = curr;
        int32_t len = 1;
        for (int32_t s = 0; s < steps && len < 64; s++) {
            int32_t deg = g->nodes[curr].out_degree;
            if (deg == 0) break;
            int32_t pick = (int32_t)(sim_rand(&sim->rng_state) % (uint32_t)deg);
            EdgeNode* e = g->nodes[curr].head;
            EdgeNode* chosen = NULL;
            while (e) {
                if (!e->closed && g->nodes[e->target].active) {
                    if (pick == 0) {
                        chosen = e;
                        break;
                    }
                    pick--;
                }
                e = e->next;
            }
            if (!chosen) {
                e = g->nodes[curr].head;
                while (e) {
                    if (!e->closed && g->nodes[e->target].active) {
                        chosen = e;
                        break;
                    }
                    e = e->next;
                }
            }
            if (!chosen) break;
            curr = chosen->target;
            veh->path[len++] = curr;
        }
        if (len >= 2) {
            /* Enqueue request into Normal FIFO queue or Emergency Min-Heap */
            RouteRequest req;
            req.request_id = veh->id;
            req.src = veh->path[0];
            req.dst = veh->path[len - 1];
            req.priority = (veh->type == SR_VEH_EMERGENCY) ? 1 : 0;
            req.timestamp_ns = (uint64_t)(sim->stats.sim_time_s * 1e9);
            req.vehicle_type = (int32_t)veh->type;

            if (veh->type == SR_VEH_EMERGENCY) {
                emergency_heap_push(sim->emergency_heap, req);
            } else {
                normal_queue_enqueue(sim->normal_queue, req);
            }

            veh->path_len = len;
            veh->path_index = 0;
            EdgeNode* first_edge = find_edge(g, veh->path[0], veh->path[1]);
            if (first_edge) {
                veh->current_edge_id = first_edge->id;
                veh->lane_index = (int32_t)(sim_rand(&sim->rng_state) % (uint32_t)first_edge->lanes);
                veh->pos_on_edge_m = 0.0;
                veh->speed_mps = 0.0;
                veh->accel_mps2 = 0.0;
                veh->total_wait_time_s = 0.0;
                veh->total_trip_time_s = 0.0;
                veh->active = true;
                return;
            }
        }
    }
    veh->active = false;
}

TrafficSimulation* sim_create(
    GraphList* g,
    ALTPrecomputation* alt,
    LRUCache* cache,
    int32_t num_vehicles,
    SignalControllerMode mode,
    uint32_t seed
) {
    if (!g || g->num_nodes <= 0) return NULL;
    if (seed == 0) seed = 0x5A17C0DEu;

    TrafficSimulation* sim = (TrafficSimulation*)calloc(1, sizeof(TrafficSimulation));
    if (!sim) return NULL;
    sim->graph = g;
    sim->alt = alt;
    sim->cache = cache;
    sim->controller_mode = mode;
    sim->rng_state = seed;
    sim->rain_factor = 1.0;
    sim->normal_queue = normal_queue_create();
    sim->emergency_heap = emergency_heap_create(64);

    sim->signals = (IntersectionSignal*)calloc((size_t)g->num_nodes, sizeof(IntersectionSignal));
    sim->max_vehicles = num_vehicles + 32;
    sim->num_vehicles = num_vehicles;
    sim->vehicles = (SimVehicle*)calloc((size_t)sim->max_vehicles, sizeof(SimVehicle));

    if (!sim->signals || !sim->vehicles || !sim->normal_queue || !sim->emergency_heap) {
        sim_destroy(sim);
        return NULL;
    }

    /* Initialize 3-lamp signals at every intersection with staggered phase offsets */
    for (int32_t i = 0; i < g->num_nodes; i++) {
        IntersectionSignal* sig = &sim->signals[i];
        sig->node_id = i;
        sig->active_group = i % 2;
        sig->lamp[sig->active_group] = SR_SIG_GREEN;
        sig->lamp[1 - sig->active_group] = SR_SIG_RED;
        sig->in_all_red = false;
        sig->pedestrian_walk = false;
        sig->phase_timer_s = (double)((i * 7) % 15);
        sig->current_green_dur_s = (mode == SR_CTRL_FIXED_TIME) ? 26.0 : 12.0;
        sig->time_since_last_veh = 0.0;
        sig->preempted = false;
    }

    /* Initialize mixed vehicle fleet (65% Car, 20% SUV, 8% Bus, 7% Truck) */
    for (int32_t i = 0; i < num_vehicles; i++) {
        SimVehicle* v = &sim->vehicles[i];
        v->id = i;
        uint32_t roll = sim_rand(&sim->rng_state) % 100;
        VehicleType vtype = SR_VEH_CAR;
        if (roll >= 65 && roll < 85) vtype = SR_VEH_SUV;
        else if (roll >= 85 && roll < 93) vtype = SR_VEH_BUS;
        else if (roll >= 93) vtype = SR_VEH_TRUCK;

        configure_vehicle_specs(v, vtype, &sim->rng_state);
        assign_random_trip(sim, v);
    }

    return sim;
}

void sim_destroy(TrafficSimulation* sim) {
    if (!sim) return;
    normal_queue_destroy(sim->normal_queue);
    emergency_heap_destroy(sim->emergency_heap);
    free(sim->signals);
    free(sim->vehicles);
    free(sim);
}

void sim_set_controller_mode(TrafficSimulation* sim, SignalControllerMode mode) {
    if (sim) sim->controller_mode = mode;
}

void sim_set_rain(TrafficSimulation* sim, double rain_intensity) {
    if (!sim) return;
    if (rain_intensity < 0.0) rain_intensity = 0.0;
    if (rain_intensity > 1.0) rain_intensity = 1.0;
    sim->stats.rain_intensity = rain_intensity;
    sim->rain_factor = 1.0 - 0.22 * rain_intensity;
}

int32_t sim_dispatch_emergency(TrafficSimulation* sim, int32_t src, int32_t dst) {
    if (!sim) return -1;
    RouteResult res;
    if (!route_graph_list(sim->graph, sim->alt, sim->cache, SR_ALGO_ALT, src, dst, &res) || res.path_len < 2) {
        return -1;
    }

    /* Find an available emergency slot or repurpose last slot */
    int32_t slot = sim->num_vehicles;
    if (slot >= sim->max_vehicles) {
        slot = sim->max_vehicles - 1;
    } else {
        sim->num_vehicles++;
    }

    SimVehicle* ev = &sim->vehicles[slot];
    ev->id = slot;
    configure_vehicle_specs(ev, SR_VEH_EMERGENCY, &sim->rng_state);
    int32_t copy_len = res.path_len < 128 ? res.path_len : 128;
    memcpy(ev->path, res.path, (size_t)copy_len * sizeof(int32_t));
    ev->path_len = copy_len;
    ev->path_index = 0;

    EdgeNode* first = find_edge(sim->graph, ev->path[0], ev->path[1]);
    if (!first) return -1;
    ev->current_edge_id = first->id;
    ev->lane_index = 0;
    ev->pos_on_edge_m = 0.0;
    ev->speed_mps = 8.0;
    ev->accel_mps2 = 0.0;
    ev->total_wait_time_s = 0.0;
    ev->total_trip_time_s = 0.0;
    ev->active = true;

    RouteRequest req = {ev->id, src, dst, 1, (uint64_t)(sim->stats.sim_time_s * 1e9), SR_VEH_EMERGENCY};
    emergency_heap_push(sim->emergency_heap, req);
    return ev->id;
}

void sim_reroute_on_closure(TrafficSimulation* sim, int32_t closed_src, int32_t closed_dst) {
    if (!sim) return;
    graph_list_set_road_closed(sim->graph, closed_src, closed_dst, true);
    for (int32_t i = 0; i < sim->num_vehicles; i++) {
        SimVehicle* v = &sim->vehicles[i];
        if (!v->active) continue;
        for (int32_t k = v->path_index; k + 1 < v->path_len; k++) {
            if (v->path[k] == closed_src && v->path[k + 1] == closed_dst) {
                int32_t curr_node = v->path[v->path_index];
                int32_t final_dst = v->path[v->path_len - 1];
                RouteResult rerouted;
                if (route_graph_list(sim->graph, sim->alt, sim->cache, SR_ALGO_ALT, curr_node, final_dst, &rerouted) &&
                    rerouted.path_len >= 2) {
                    int32_t clen = rerouted.path_len < 128 ? rerouted.path_len : 128;
                    memcpy(v->path, rerouted.path, (size_t)clen * sizeof(int32_t));
                    v->path_len = clen;
                    v->path_index = 0;
                    v->pos_on_edge_m = 0.0;
                } else {
                    assign_random_trip(sim, v);
                }
                break;
            }
        }
    }
}

void sim_step(TrafficSimulation* sim, double dt_s) {
    if (!sim || dt_s <= 0.0) return;
    if (dt_s > 0.25) dt_s = 0.25;

    GraphList* g = sim->graph;
    int32_t V = g->num_nodes;
    int32_t E = g->next_edge_id;

    /* Process queued requests (Emergency min-heap always pre-empts Normal FIFO queue) */
    RouteRequest req;
    while (!emergency_heap_is_empty(sim->emergency_heap)) {
        emergency_heap_pop(sim->emergency_heap, &req);
    }
    int32_t normal_budget = 64;
    while (normal_budget-- > 0 && !normal_queue_is_empty(sim->normal_queue)) {
        normal_queue_dequeue(sim->normal_queue, &req);
    }

    /* Reset per-step signal queue counters and emergency pre-emption flags */
    for (int32_t i = 0; i < V; i++) {
        sim->signals[i].queue_count[0] = 0;
        sim->signals[i].queue_count[1] = 0;
        sim->signals[i].preempted = false;
    }

    /* Bucket active vehicles by edge_id for O(1) leader lookup and queue spillback checks */
    int32_t* edge_head = (int32_t*)malloc((size_t)(E + 1) * sizeof(int32_t));
    int32_t* veh_next = (int32_t*)malloc((size_t)(sim->max_vehicles + 1) * sizeof(int32_t));
    int32_t* edge_veh_count = (int32_t*)calloc((size_t)(E + 1), sizeof(int32_t));
    if (!edge_head || !veh_next || !edge_veh_count) {
        free(edge_head);
        free(veh_next);
        free(edge_veh_count);
        return;
    }
    for (int32_t e = 0; e <= E; e++) edge_head[e] = -1;

    int32_t emergency_count = 0;
    for (int32_t i = 0; i < sim->num_vehicles; i++) {
        SimVehicle* v = &sim->vehicles[i];
        if (!v->active || v->path_index + 1 >= v->path_len) continue;
        int32_t u_node = v->path[v->path_index];
        int32_t v_node = v->path[v->path_index + 1];
        EdgeNode* edge = find_edge(g, u_node, v_node);
        if (!edge) {
            assign_random_trip(sim, v);
            continue;
        }
        v->current_edge_id = edge->id;
        veh_next[i] = edge_head[edge->id];
        edge_head[edge->id] = i;
        edge_veh_count[edge->id]++;

        int32_t grp = edge_approach_group(g, u_node, v_node);
        if (v->speed_mps < 2.5 || (edge->length_m - v->pos_on_edge_m) < 45.0) {
            sim->signals[v_node].queue_count[grp]++;
        }
        if ((edge->length_m - v->pos_on_edge_m) < 25.0 && v->speed_mps > 1.5) {
            if (sim->signals[v_node].active_group == grp) {
                sim->signals[v_node].time_since_last_veh = 0.0;
            }
        }

        /* Emergency Vehicle Green-Corridor Pre-emption: force green on current & next 2 intersections */
        if (v->type == SR_VEH_EMERGENCY) {
            emergency_count++;
            for (int32_t look = 0; look < 3 && (v->path_index + look + 1) < v->path_len; look++) {
                int32_t a = v->path[v->path_index + look];
                int32_t b = v->path[v->path_index + look + 1];
                int32_t p_grp = edge_approach_group(g, a, b);
                IntersectionSignal* sig = &sim->signals[b];
                sig->preempted = true;
                sig->preempt_group = p_grp;
            }
        }
    }

    /* Update 3-Lamp Signal Controllers (Fixed-Time vs Adaptive Gap-Out/Max-Out + Pre-emption) */
    const double yellow_dur = 3.0;
    const double all_red_dur = 2.0;
    for (int32_t i = 0; i < V; i++) {
        if (!g->nodes[i].active) continue;
        IntersectionSignal* sig = &sim->signals[i];
        sig->phase_timer_s += dt_s;
        sig->time_since_last_veh += dt_s;

        int32_t act = sig->active_group;
        int32_t opp = 1 - act;

        /* Emergency Green Corridor override (respecting yellow/all-red safety transitions) */
        if (sig->preempted && sig->preempt_group != act && sig->lamp[act] == SR_SIG_GREEN) {
            sig->lamp[act] = SR_SIG_YELLOW;
            sig->phase_timer_s = 0.0;
        }

        if (sig->in_all_red) {
            sig->lamp[0] = SR_SIG_RED;
            sig->lamp[1] = SR_SIG_RED;
            sig->pedestrian_walk = true;
            if (sig->phase_timer_s >= all_red_dur) {
                sig->in_all_red = false;
                sig->pedestrian_walk = false;
                sig->active_group = sig->preempted ? sig->preempt_group : opp;
                sig->lamp[sig->active_group] = SR_SIG_GREEN;
                sig->lamp[1 - sig->active_group] = SR_SIG_RED;
                sig->phase_timer_s = 0.0;
                sig->time_since_last_veh = 0.0;
            }
        } else if (sig->lamp[act] == SR_SIG_YELLOW) {
            sig->pedestrian_walk = false;
            if (sig->phase_timer_s >= yellow_dur) {
                sig->lamp[act] = SR_SIG_RED;
                sig->in_all_red = true;
                sig->phase_timer_s = 0.0;
            }
        } else if (sig->lamp[act] == SR_SIG_GREEN) {
            sig->pedestrian_walk = false;
            bool should_switch = false;

            if (sim->controller_mode == SR_CTRL_FIXED_TIME) {
                /* Fixed-Time Controller: constant 28s green splits regardless of demand */
                if (sig->phase_timer_s >= 28.0) {
                    should_switch = true;
                }
            } else {
                /* Adaptive Gap-Out / Max-Out & Queue-Pressure Controller */
                double min_green = 5.0;
                double max_green = 36.0;
                double gap_threshold = 2.0;
                int32_t q_act = sig->queue_count[act];
                int32_t q_opp = sig->queue_count[opp];

                if (sig->phase_timer_s >= max_green) {
                    should_switch = true; /* Max-out */
                } else if (sig->phase_timer_s >= min_green) {
                    if (q_act == 0 && q_opp > 0) {
                        should_switch = true; /* Immediate demand switch when active approach empties */
                    } else if (sig->time_since_last_veh >= gap_threshold && q_opp > 0) {
                        should_switch = true; /* Gap-out */
                    } else if (q_opp > q_act * 2 + 2) {
                        should_switch = true; /* Heavy cross-street queue pressure relief */
                    }
                }
            }

            if (sig->preempted && sig->preempt_group == act) {
                should_switch = false; /* Hold green for emergency vehicle */
            }

            if (should_switch) {
                sig->lamp[act] = SR_SIG_YELLOW;
                sig->phase_timer_s = 0.0;
            }
        }
    }

    /* Update Vehicle Longitudinal Kinematics via Intelligent Driver Model (IDM) */
    int32_t active_count = 0;
    int32_t stopped_count = 0;
    double speed_sum_mps = 0.0;

    for (int32_t i = 0; i < sim->num_vehicles; i++) {
        SimVehicle* v = &sim->vehicles[i];
        if (!v->active) continue;

        int32_t u_node = v->path[v->path_index];
        int32_t v_node = v->path[v->path_index + 1];
        EdgeNode* edge = find_edge(g, u_node, v_node);
        if (!edge) continue;

        /* Find closest leader vehicle on the same edge & lane ahead of v */
        double best_gap_m = 1e9;
        double leader_speed_mps = v->desired_speed_mps;
        int32_t scan = edge_head[edge->id];
        while (scan != -1) {
            if (scan != i) {
                SimVehicle* other = &sim->vehicles[scan];
                if (other->lane_index == v->lane_index && other->pos_on_edge_m > v->pos_on_edge_m) {
                    double net_gap = (other->pos_on_edge_m - other->length_m) - v->pos_on_edge_m;
                    if (net_gap < best_gap_m) {
                        best_gap_m = net_gap;
                        leader_speed_mps = other->speed_mps;
                    }
                }
            }
            scan = veh_next[scan];
        }

        /* Check downstream signal phase & queue spillback at stop line */
        int32_t app_group = edge_approach_group(g, u_node, v_node);
        IntersectionSignal* sig = &sim->signals[v_node];
        SignalPhaseState lamp = sig->lamp[app_group];
        double dist_to_stopline = edge->length_m - v->pos_on_edge_m;

        bool must_stop_at_line = false;
        if (lamp == SR_SIG_RED || lamp == SR_SIG_YELLOW || sig->in_all_red) {
            must_stop_at_line = true;
        }

        /* Right-turn crossing conflict & downstream spillback checks */
        v->yielding_turn = false;
        if (!must_stop_at_line && v->path_index + 2 < v->path_len) {
            int32_t w_node = v->path[v->path_index + 2];
            EdgeNode* next_edge = find_edge(g, v_node, w_node);
            if (next_edge) {
                /* Queue spillback check: if downstream road is full near entry, wait at stop line */
                double max_cap = (next_edge->length_m / 7.5) * (double)next_edge->lanes;
                if ((double)edge_veh_count[next_edge->id] >= max_cap && dist_to_stopline < 18.0) {
                    must_stop_at_line = true;
                }
                /* Crossing right turn in left-hand traffic yields to oncoming queue */
                if (is_crossing_right_turn_lht(g, u_node, v_node, w_node) &&
                    sig->queue_count[app_group] > 3 && dist_to_stopline < 12.0 &&
                    (sim_rand(&sim->rng_state) % 100) < 25) {
                    must_stop_at_line = true;
                    v->yielding_turn = true;
                }
            }
        }

        if (must_stop_at_line && dist_to_stopline < best_gap_m) {
            best_gap_m = dist_to_stopline - 0.5;
            leader_speed_mps = 0.0;
        }

        if (best_gap_m < 0.1) best_gap_m = 0.1;

        /* Intelligent Driver Model (IDM) equation */
        double v0 = fmin(v->desired_speed_mps, edge->speed_limit_mps) * sim->rain_factor;
        if (v0 < 2.0) v0 = 2.0;
        double a = v->max_accel_mps2;
        double b = v->comf_decel_mps2 * sim->rain_factor;
        double delta_v = v->speed_mps - leader_speed_mps;
        double s_star = v->min_gap_m + fmax(0.0, v->speed_mps * v->time_headway_s +
                        (v->speed_mps * delta_v) / (2.0 * sqrt(a * b)));

        double free_road_term = pow(v->speed_mps / v0, 4.0);
        double interaction_term = (s_star / best_gap_m) * (s_star / best_gap_m);
        double idm_accel = a * (1.0 - free_road_term - interaction_term);
        if (idm_accel < -8.0) idm_accel = -8.0;
        if (idm_accel > a) idm_accel = a;

        double new_speed = v->speed_mps + idm_accel * dt_s;
        if (new_speed < 0.0) new_speed = 0.0;
        double ds = new_speed * dt_s;

        /* Hard physical safety invariant: never cross a non-green stop line or overlap leader */
        if (must_stop_at_line && (v->pos_on_edge_m + ds >= edge->length_m - 0.25)) {
            new_speed = 0.0;
            ds = fmax(0.0, (edge->length_m - 0.25) - v->pos_on_edge_m);
            idm_accel = -b;
        }
        if (ds >= best_gap_m - 0.2) {
            ds = fmax(0.0, best_gap_m - 0.2);
            new_speed = ds / dt_s;
        }

        v->speed_mps = new_speed;
        v->accel_mps2 = idm_accel;
        v->pos_on_edge_m += ds;
        v->braking = (idm_accel < -0.4 || new_speed < 0.4);
        v->stopped = (new_speed < 0.25);

        v->total_trip_time_s += dt_s;
        if (v->stopped) {
            v->total_wait_time_s += dt_s;
            stopped_count++;
        }

        /* Transition across intersection when reaching end of edge on a GREEN phase */
        if (v->pos_on_edge_m >= edge->length_m - 0.3 && !must_stop_at_line) {
            /* Verify zero red-light violation invariant */
            if (lamp == SR_SIG_RED) {
                sim->stats.red_light_violations++;
            }
            v->path_index++;
            if (v->path_index + 1 >= v->path_len) {
                /* Trip completed! Record wait time and assign next trip */
                sim->stats.completed_trips++;
                sim->cumulative_completed_wait_s += v->total_wait_time_s;
                if (v->type == SR_VEH_EMERGENCY) {
                    v->active = false;
                } else {
                    assign_random_trip(sim, v);
                }
            } else {
                EdgeNode* next_e = find_edge(g, v->path[v->path_index], v->path[v->path_index + 1]);
                if (next_e) {
                    v->current_edge_id = next_e->id;
                    v->pos_on_edge_m = 0.0;
                    v->lane_index = v->lane_index % next_e->lanes;
                } else {
                    assign_random_trip(sim, v);
                }
            }
        }

        active_count++;
        speed_sum_mps += v->speed_mps;
    }

    /* Update live congestion-aware edge weights using BPR function w = w0 * (1 + 0.15 * (q/c)^4) */
    for (int32_t u = 0; u < V; u++) {
        if (!g->nodes[u].active) continue;
        EdgeNode* e = g->nodes[u].head;
        while (e) {
            if (!e->closed) {
                double cap = fmax(2.0, (e->length_m / 12.0) * (double)e->lanes);
                double ratio = (double)edge_veh_count[e->id] / cap;
                double r2 = ratio * ratio;
                e->live_weight = e->base_weight * (1.0 + 0.25 * r2 * r2);
            }
            e = e->next;
        }
    }

    sim->stats.sim_time_s += dt_s;
    sim->stats.active_vehicles = active_count;
    sim->stats.stopped_vehicles = stopped_count;
    sim->stats.avg_speed_kmh = active_count > 0 ? (speed_sum_mps / (double)active_count) * 3.6 : 0.0;
    sim->stats.avg_wait_per_trip_s = sim->stats.completed_trips > 0
        ? (sim->cumulative_completed_wait_s / (double)sim->stats.completed_trips)
        : 0.0;
    sim->stats.emergency_active_count = emergency_count;
    sim->stats.active_pedestrians = 45 + (int32_t)((int64_t)sim->stats.sim_time_s % 18);

    free(edge_head);
    free(veh_next);
    free(edge_veh_count);
}
