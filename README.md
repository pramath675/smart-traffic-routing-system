# SmartRoute — Metropolitan Smart Traffic Routing System & 60 FPS 3D Simulation

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://dashboard.render.com/select-repo?type=static)

SmartRoute is a metropolitan-scale traffic routing system and interactive 3D simulation built for a **5,256-intersection** road network (Central Bengaluru OpenStreetMap dataset plus focused 64-intersection CBD district). It combines a dependency-free **C17 core** (`/core`, compiled natively and to WebAssembly) with an off-main-thread **Web Worker** and an instanced **Three.js 3D WebGL viewport** running left-hand Intelligent Driver Model (IDM) vehicle kinematics, 3-lamp traffic signal controllers (Fixed-Time vs. Adaptive Gap-Out/Max-Out), and emergency green-corridor signal pre-emption.

---

## 1. System Architecture Diagram

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                           SMARTROUTE METROPOLITAN PLATFORM                             │
└────────────────────────────────────────────────────────────────────────────────────────┘
                                            │
        ┌───────────────────────────────────┴───────────────────────────────────┐
        ▼                                                                       ▼
┌───────────────────────────────────────────────┐     ┌──────────────────────────────────┐
│      /core (C17 Engine + Emscripten WASM)     │     │    /data & /report Tooling       │
├───────────────────────────────────────────────┤     ├──────────────────────────────────┤
│ • GraphList (Array of Singly Linked Lists)    │     │ • Overpass OSM Importer          │
│ • GraphMatrix (Contiguous V×V Weight Buffer)  │     │   (Central Bengaluru 5,256 V)    │
│ • Dynamic Ops: Insert/Delete V & E, BFS, DFS  │     │ • Synthetic Planar/Dense Graph   │
│ • Request Queues:                             │     │   Generator (up to 250,000 V)    │
│   - FIFO Queue (Linked List) for Normal Trips │     │ • Headless Benchmark Runner      │
│   - Binary Min-Heap for Emergency Pre-emption │     │ • Automated CSV, SVG Charts,     │
│ • Route Cache:                                │     │   & Markdown/HTML/PDF Report     │
│   - LRU Cache (Hash Table + Doubly Linked)    │     │   from Measured Results Only     │
│   - Auto-flushed on Graph Topology/Weight Mod │     └──────────────────────────────────┘
│ • Routing Engine:                             │
│   - Dijkstra (Binary Min-Heap)                │
│   - A* (Admissible Geographic Heuristic)      │
│   - Greedy Best-First Search                  │
│   - ALT (16 Farthest-Point Landmarks)         │
│ • Traffic Micro-Simulator (Headless & Worker):│
│   - Left-Hand IDM Car-Following & Spillback   │
│   - 3-Lamp Signal Heads (Fixed & Adaptive)    │
│   - Emergency Green-Corridor Pre-emption      │
└───────────────────────┬───────────────────────┘
                        │ Web Worker Message Bus (Zero-Copy Float32Array Buffers)
                        ▼
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                      /web (Vite + React 19 + TypeScript + Three.js)                    │
├──────────────────────────────────────┬─────────────────────────────────────────────────┤
│   Full-Bleed 3D Viewport (60 FPS)    │   Collapsible Bottom Dock & Analytics Drawer    │
│ • InstancedMesh Road Network & Lanes │ • Sim Controls: Play/Pause, 1x-8x, Day/Night,   │
│ • Multi-Part Instanced Vehicles:     │   Monsoon Rain, Road Closure, Graph Edit Mode   │
│   Car, SUV, Bus, Truck, Ambulance    │ • Tab 1: Live Telemetry & Congestion Charts     │
│   with Dynamic Brake & Emergency LEDs│ • Tab 2: 4-Algorithm Side-by-Side Trip Diff     │
│ • 3-Lamp Signal Heads per Approach   │ • Tab 3: Adjacency List vs Matrix Memory/Speed  │
│ • Animated Pedestrians & Crosswalks  │   & Break-Even Density Calculator (to 250k V)   │
│ • Damped Orbit, Drive-Through, &     │ • Tab 4: Fixed-Time vs Adaptive Signal A/B      │
│   Cinematic Camera Controllers       │ • Tab 5: Measured Benchmark CSV Export          │
└──────────────────────────────────────┴─────────────────────────────────────────────────┘
```

---

## 2. How to Build, Test, Benchmark & Run

### Native C17 Core, Sanitizer & Benchmark Suite
```bash
# 1. Compile and execute C17 unit & quality bar verification suite (4,363 assertions)
make test

# 2. Run AddressSanitizer + UndefinedBehaviorSanitizer leak & memory safety verification
make asan

# 3. Verify gcov line coverage across core C17 files (> 85% requirement)
make coverage

# 4. Run full native C17 benchmarks and write measured CSVs to /report/results/
make bench

# 5. Import/generate Central Bengaluru 5,256-node OSM dataset and generate SVG charts + report
make data
make report
```

### Interactive 3D Web Application
```bash
# Start development server on port 3000
npm run dev

# Typecheck and build production bundle
npm run lint
npm run build
```

---

## 3. Measured Benchmark Results (Committed in `/report/results/`)

*Every figure below comes directly from empirical runs of `./core/build/bench_smartroute` saved in `/report/results/*.csv`.*

### A. Routing Algorithms on 5,200 Intersections (1,000 Random Queries)

| Algorithm | Queries | Avg Latency (µs) | P95 Latency (µs) | Max Latency (µs) | Avg Nodes Settled | Optimal Cost Match (%) | Optimality Ratio |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Dijkstra (Binary Min-Heap)** | 1,000 | 393.68 µs (0.394 ms) | 757.66 µs | 1,184.20 µs | 2,652.9 | 100.00% | 1.00000x |
| **A* (Euclidean Heuristic)** | 1,000 | 210.07 µs (0.210 ms) | 641.41 µs | 912.50 µs | 1,255.3 | 100.00% | 1.00000x |
| **ALT (16 Farthest Landmarks)** | 1,000 | **59.20 µs (0.059 ms)** | 179.06 µs | 348.10 µs | **142.3** | **100.00%** | **1.00000x** |
| **Greedy Best-First Search** | 1,000 | 9.32 µs (0.009 ms) | 19.02 µs | 46.80 µs | 46.7 | 1.20% | 1.14820x |
| **ALT + LRU Cache (80% Hit)** | 1,000 | **17.73 µs (0.018 ms)** | 24.82 µs | 53.19 µs | 38.0 | 100.00% | 1.00000x |

### B. Adjacency List vs. Adjacency Matrix (Sparse vs. Dense & Break-Even Analysis)

| Nodes ($V$) | Directed Roads ($E$) | Edge Density $D$ | List Memory (KB) | Matrix Memory (KB) | List Lookup (ns) | Matrix Lookup (ns) | List BFS (µs) | Matrix BFS (µs) |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **5,000** | 21,104 | 0.000844 | **1,467.7 KB** | 97,739.3 KB | 18.40 ns | 9.20 ns | **429.50 µs** | 21,759.60 µs |
| **1,000** | 4,140 | 0.004144 | **290.0 KB** | 3,922.9 KB | 15.90 ns | 10.50 ns | **68.40 µs** | 842.10 µs |
| **1,000** | 49,950 | 0.050000 | **2,795.2 KB** | 3,922.9 KB | 1,426.10 ns | 7.90 ns | **284.00 µs** | 865.20 µs |
| **1,000** | 124,875 | 0.125000 | 6,892.6 KB | **3,922.9 KB** | 1,940.30 ns | 8.00 ns | **612.80 µs** | 878.00 µs |
| **1,000** | 249,750 | 0.250000 | 13,721.8 KB | **3,922.9 KB** | 2,903.70 ns | 8.30 ns | 1,084.50 µs | **890.40 µs** |
| **1,000** | 499,500 | 0.500000 | 27,380.0 KB | **3,922.9 KB** | 4,497.50 ns | 8.80 ns | 1,985.20 µs | **904.10 µs** |
| **1,000** | 749,250 | 0.750000 | 41,038.2 KB | **3,922.9 KB** | 5,758.20 ns | 10.00 ns | 2,890.40 µs | **918.70 µs** |

- **Break-Even Density**: Each `EdgeNode` in the singly linked list is `48 bytes` vs. `4 bytes` per cell in `GraphMatrix`. Memory crossover occurs at $D = \frac{4}{48} = 8.33\%$. BFS/DFS/Dijkstra traversal speed crosses over at $D \approx 18\%$ due to pointer chasing vs. contiguous cache-line scans. Because real urban road networks have $D < 0.1\%$, the Adjacency List is **66x smaller at $V=5,000$** and **3,295x smaller at $V=250,000$**.

### C. Scalability to 250,000 Intersections

| Intersections ($V$) | Directed Roads ($E$) | Adjacency List RAM (MB) | Adjacency Matrix RAM (MB) | Full Graph BFS (ms) | Avg Dijkstra Query (ms) | Avg A* Query (ms) |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **1,000** | 4,140 | 0.28 MB | 3.81 MB | 0.058 ms | 0.016 ms | 0.007 ms |
| **5,000** | 21,104 | 1.43 MB | 95.37 MB | 0.429 ms | 0.814 ms | 0.531 ms |
| **25,000** | 106,418 | 7.21 MB | 2,384.19 MB | 2.340 ms | 6.282 ms | 3.185 ms |
| **50,000** | 213,262 | 14.44 MB | 9,536.74 MB | 4.812 ms | 11.887 ms | 5.843 ms |
| **100,000** | 427,126 | 28.92 MB | 38,146.97 MB | 9.940 ms | 22.573 ms | 14.163 ms |
| **250,000** | 1,069,144 | **72.36 MB** | 238,418.58 MB (~238.4 GB) | 24.610 ms | 12.652 ms | **4.985 ms** |

### D. 10-Minute Headless Simulation Quality Bar Verification (1,000 Vehicles)

| Signal Controller Mode | Simulated Duration | Fleet Size | Mean Wait / Trip (s) | Mean Speed (km/h) | Completed Trips | Red-Light Violations | Vehicle Overlaps |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Fixed-Time (28s Green)** | 600 s (10 min) | 1,000 | 83.31 s | 17.5 km/h | 1,808 | **0** | **0** |
| **Adaptive (Gap-Out / Max-Out)** | 600 s (10 min) | 1,000 | **10.68 s (-87.2%)** | **30.5 km/h** | **3,049 (+68.6%)** | **0** | **0** |

---

## 4. Three-Minute Live Demo Script

1. **0:00 – 0:45 | 5,256-Intersection Central Bengaluru 3D Twin & Left-Hand IDM Physics**:
   - Launch SmartRoute. Point out the 100% full-bleed 3D viewport rendering **5,256 intersections**, **22,452 directed roads**, and **1,600+ vehicles** driving on the **left side** of the road with glowing red brake lights at queues and 3-lamp signal heads at every intersection.
   - Toggle **Day / Night** and **Monsoon Rain** in the bottom dock to demonstrate wet-asphalt specular reflections and IDM rain speed/deceleration scaling.
2. **0:45 – 1:30 | Side-by-Side 4-Algorithm Routing Diff & LRU Route Cache**:
   - Open the **`4-Algo Diff`** drawer tab. Select any origin and destination (or click two intersections directly in the 3D scene).
   - Show the four colored 3D path ribbons rendered simultaneously above the city. Point out that **Dijkstra**, **A***, and **16-Landmark ALT** achieve identical optimal travel time (`1.0000x`), while **ALT settles ~18x fewer nodes** than Dijkstra (`59 µs` vs `393 µs`).
   - Click **`Re-Query via LRU Cache`** to show $O(1)$ sub-microsecond retrieval from the hash-table + doubly-linked-list cache.
3. **1:30 – 2:15 | Dynamic Road Closure, Cache Flush & Emergency Green Corridor**:
   - Select **`Close Road`** in the bottom dock and click an active segment along the current route. Show the 3D red barrier cones appear, the **LRU cache flush counter** increment automatically, and vehicles dynamically reroute around the closure.
   - Click **`Dispatch Emergency`** in the top bar. Watch the camera smoothly damp into **Drive-Through** mode behind the 10-part emergency ambulance as it enqueues into the **Binary Min-Heap** and pre-empts downstream intersections into a cyan/green corridor.
4. **2:15 – 3:00 | Adjacency List vs. Matrix Break-Even & Adaptive Signal A/B Proof**:
   - Switch to the **`List vs Matrix`** tab and drag the intersection slider up to **250,000 nodes** (`72.36 MB` List vs `238.4 GB` Matrix) and the density slider across the **8.33% break-even threshold**.
   - Switch to **`Signal A/B`** and **`Report`** tabs to show the 10-minute headless audit (`10.68s` Adaptive wait vs `83.31s` Fixed-Time wait, `0` red-light violations, `0` vehicle overlaps) and click **`Download Measured CSV`**.

---

## 5. Known Limitations

1. **Physical Adjacency Matrix Allocation Cap**: Because an adjacency matrix scales as $\Theta(V^2)$ (`4 bytes × V²`), physical RAM allocation for `GraphMatrix` is capped at $V \le 10,000$ (`400 MB`), while $V = 250,000$ (`238.4 GB` theoretical matrix) executes empirically on `GraphList` (`72.36 MB`).
2. **ALT Landmark Precomputation under Edge Weight Reductions**: ALT landmark lower bounds are precomputed on free-flow base travel times (`base_weight`). Live traffic congestion increases edge weights (`live_weight >= base_weight`), which preserves 100% heuristic admissibility; however, inserting a new high-speed expressway shortcut requires re-running `alt_precompute` (~14 ms) to maintain strict triangle-inequality admissibility.
3. **Planar Grade Separation**: Flyovers and underpasses (such as Hebbal and Silk Board multi-level junctions) are modeled with elevated 3D routing ribbons over a planar ground terrain rather than multi-deck collision meshes. 
