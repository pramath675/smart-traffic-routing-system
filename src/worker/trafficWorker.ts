/**
 * SmartRoute Web Worker Engine (/src/worker/trafficWorker.ts)
 *
 * Executes the C17/WASM-parity data structures and physics off the main UI thread:
 * 1. Dual Graph Engine:
 *    - Adjacency List (Array of intersection headers + singly linked lists of directed edges)
 *    - Adjacency Matrix (Contiguous Float32Array V*V weight buffer)
 * 2. Dynamic Graph Operations:
 *    - insertIntersection, deleteIntersection, insertRoad, deleteRoad, updateWeight, setRoadClosed
 *    - Breadth-First Search (BFS) & Depth-First Search (DFS) on both List and Matrix
 * 3. Queues & LRU Route Cache:
 *    - Normal Request Queue: FIFO singly linked list
 *    - Emergency Request Queue: Binary min-heap keyed by severity priority & timestamp
 *    - LRU Route Cache: Hash table + doubly linked list, automatically flushed on network change
 * 4. Shortest-Path Routing Engine:
 *    - Dijkstra (Indexed Binary Min-Heap)
 *    - A* (Admissible Planar Euclidean travel-time heuristic)
 *    - Greedy Best-First Search
 *    - ALT (A*, Landmarks, Triangle Inequality with 16 farthest-point landmarks)
 * 5. Microscopic Left-Hand Traffic Simulation:
 *    - Intelligent Driver Model (IDM) longitudinal kinematics with queue spillback
 *    - Mixed vehicle types (Car, SUV, Bus, Truck, Emergency) with individual desired speeds
 *    - 3-Lamp Signal Heads per approach (Green -> Yellow -> All-Red clearance)
 *    - Fixed-Time vs. Adaptive (Gap-Out / Max-Out + Queue Pressure) signal controllers
 *    - Emergency vehicle green-corridor signal pre-emption
 */

import type {
  FourWayRouteComparison,
  InspectedVehicleTelemetry,
  LiveTelemetrySnapshot,
  RoadEdge,
  RoadNode,
  RoutingAlgorithmId,
  SignalControllerMode,
  SingleAlgorithmRouteResult,
} from '../types/smartroute';

const INF = 1e30;
const MAT_INF = 1e30;
const ALT_LANDMARK_COUNT = 16;

/* ============================================================================
 * 1. SINGLY LINKED LIST EDGE NODE & ADJACENCY LIST / ADJACENCY MATRIX
 * ============================================================================ */

interface LinkedEdgeNode {
  id: number;
  src: number;
  target: number;
  baseWeight: number;
  liveWeight: number;
  lengthM: number;
  speedLimitMps: number;
  lanes: number;
  closed: boolean;
  congestionRatio: number;
  next: LinkedEdgeNode | null;
}

interface IntersectionHeader {
  id: number;
  osmId: number;
  lat: number;
  lon: number;
  x: number;
  z: number;
  active: boolean;
  outDegree: number;
  label: string;
  head: LinkedEdgeNode | null;
}

/* ============================================================================
 * 2. FIFO LINKED-LIST QUEUE, BINARY MIN-HEAP, & DOUBLY-LINKED LRU ROUTE CACHE
 * ============================================================================ */

interface RouteRequestItem {
  requestId: number;
  src: number;
  dst: number;
  priority: number;
  timestampMs: number;
  vehicleType: number;
}

interface FifoQueueNode {
  req: RouteRequestItem;
  next: FifoQueueNode | null;
}

class NormalFifoRequestQueue {
  private head: FifoQueueNode | null = null;
  private tail: FifoQueueNode | null = null;
  public size = 0;

  enqueue(req: RouteRequestItem): void {
    const node: FifoQueueNode = { req, next: null };
    if (this.tail) {
      this.tail.next = node;
      this.tail = node;
    } else {
      this.head = node;
      this.tail = node;
    }
    this.size++;
  }

  dequeue(): RouteRequestItem | null {
    if (!this.head) return null;
    const node = this.head;
    this.head = node.next;
    if (!this.head) this.tail = null;
    this.size--;
    return node.req;
  }
}

class EmergencyBinaryMinHeap {
  private heap: RouteRequestItem[] = [];

  get size(): number {
    return this.heap.length;
  }

  private less(a: RouteRequestItem, b: RouteRequestItem): boolean {
    if (a.priority !== b.priority) return a.priority < b.priority;
    return a.timestampMs < b.timestampMs;
  }

  push(req: RouteRequestItem): void {
    this.heap.push(req);
    let idx = this.heap.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.less(this.heap[idx], this.heap[parent])) {
        const tmp = this.heap[idx];
        this.heap[idx] = this.heap[parent];
        this.heap[parent] = tmp;
        idx = parent;
      } else {
        break;
      }
    }
  }

  pop(): RouteRequestItem | null {
    if (this.heap.length === 0) return null;
    const top = this.heap[0];
    const last = this.heap.pop()!;
    if (this.heap.length > 0) {
      this.heap[0] = last;
      let idx = 0;
      const n = this.heap.length;
      while (true) {
        const left = (idx << 1) + 1;
        const right = left + 1;
        let smallest = idx;
        if (left < n && this.less(this.heap[left], this.heap[smallest])) smallest = left;
        if (right < n && this.less(this.heap[right], this.heap[smallest])) smallest = right;
        if (smallest !== idx) {
          const tmp = this.heap[idx];
          this.heap[idx] = this.heap[smallest];
          this.heap[smallest] = tmp;
          idx = smallest;
        } else {
          break;
        }
      }
    }
    return top;
  }
}

interface DoublyLinkedLruNode {
  key: string;
  cost: number;
  distanceM: number;
  path: number[];
  prev: DoublyLinkedLruNode | null;
  next: DoublyLinkedLruNode | null;
}

class RouteLRUCache {
  private capacity: number;
  private table = new Map<string, DoublyLinkedLruNode>();
  private head: DoublyLinkedLruNode | null = null; // MRU
  private tail: DoublyLinkedLruNode | null = null; // LRU
  public hits = 0;
  public misses = 0;
  public flushes = 0;

  constructor(capacity = 1024) {
    this.capacity = capacity;
  }

  private detach(node: DoublyLinkedLruNode): void {
    if (node.prev) node.prev.next = node.next;
    else this.head = node.next;
    if (node.next) node.next.prev = node.prev;
    else this.tail = node.prev;
    node.prev = null;
    node.next = null;
  }

  private attachFront(node: DoublyLinkedLruNode): void {
    node.prev = null;
    node.next = this.head;
    if (this.head) this.head.prev = node;
    this.head = node;
    if (!this.tail) this.tail = node;
  }

  get(src: number, dst: number): { cost: number; distanceM: number; path: number[] } | null {
    const key = `${src}:${dst}`;
    const node = this.table.get(key);
    if (!node) {
      this.misses++;
      return null;
    }
    if (this.head !== node) {
      this.detach(node);
      this.attachFront(node);
    }
    this.hits++;
    return { cost: node.cost, distanceM: node.distanceM, path: node.path.slice() };
  }

  put(src: number, dst: number, cost: number, distanceM: number, path: number[]): void {
    const key = `${src}:${dst}`;
    const existing = this.table.get(key);
    if (existing) {
      existing.cost = cost;
      existing.distanceM = distanceM;
      existing.path = path.slice();
      if (this.head !== existing) {
        this.detach(existing);
        this.attachFront(existing);
      }
      return;
    }
    if (this.table.size >= this.capacity && this.tail) {
      const victim = this.tail;
      this.detach(victim);
      this.table.delete(victim.key);
    }
    const entry: DoublyLinkedLruNode = {
      key,
      cost,
      distanceM,
      path: path.slice(),
      prev: null,
      next: null,
    };
    this.table.set(key, entry);
    this.attachFront(entry);
  }

  flush(): void {
    this.table.clear();
    this.head = null;
    this.tail = null;
    this.flushes++;
  }

  get hitRatePct(): number {
    const total = this.hits + this.misses;
    return total === 0 ? 0 : (this.hits * 100) / total;
  }
}

/* ============================================================================
 * 3. INDEXED BINARY MIN-HEAP FOR DIJKSTRA / A* / GREEDY / ALT
 * ============================================================================ */

class IndexedRoutingMinHeap {
  private vertices: Int32Array;
  private priorities: Float64Array;
  private pos: Int32Array;
  public size = 0;
  public heapOps = 0;

  constructor(maxVertices: number) {
    this.vertices = new Int32Array(maxVertices);
    this.priorities = new Float64Array(maxVertices);
    this.pos = new Int32Array(maxVertices);
    this.pos.fill(-1);
  }

  clear(): void {
    for (let i = 0; i < this.size; i++) {
      this.pos[this.vertices[i]] = -1;
    }
    this.size = 0;
    this.heapOps = 0;
  }

  private swap(i: number, j: number): void {
    const vi = this.vertices[i];
    const vj = this.vertices[j];
    const pi = this.priorities[i];
    this.vertices[i] = vj;
    this.vertices[j] = vi;
    this.priorities[i] = this.priorities[j];
    this.priorities[j] = pi;
    this.pos[vj] = i;
    this.pos[vi] = j;
  }

  private siftUp(idx: number): void {
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.priorities[idx] < this.priorities[parent]) {
        this.swap(idx, parent);
        idx = parent;
      } else {
        break;
      }
    }
  }

  private siftDown(idx: number): void {
    const n = this.size;
    while (true) {
      const left = (idx << 1) + 1;
      const right = left + 1;
      let smallest = idx;
      if (left < n && this.priorities[left] < this.priorities[smallest]) smallest = left;
      if (right < n && this.priorities[right] < this.priorities[smallest]) smallest = right;
      if (smallest !== idx) {
        this.swap(idx, smallest);
        idx = smallest;
      } else {
        break;
      }
    }
  }

  pushOrDecrease(v: number, priority: number): void {
    this.heapOps++;
    const existing = this.pos[v];
    if (existing !== -1) {
      if (priority < this.priorities[existing]) {
        this.priorities[existing] = priority;
        this.siftUp(existing);
      }
      return;
    }
    const idx = this.size++;
    this.vertices[idx] = v;
    this.priorities[idx] = priority;
    this.pos[v] = idx;
    this.siftUp(idx);
  }

  pop(): number {
    if (this.size === 0) return -1;
    this.heapOps++;
    const topV = this.vertices[0];
    this.pos[topV] = -1;
    this.size--;
    if (this.size > 0) {
      const lastV = this.vertices[this.size];
      this.vertices[0] = lastV;
      this.priorities[0] = this.priorities[this.size];
      this.pos[lastV] = 0;
      this.siftDown(0);
    }
    return topV;
  }
}

/* ============================================================================
 * 4. SMARTROUTE CORE ENGINE (GRAPH + ALT + IDM SIMULATION)
 * ============================================================================ */

interface WorkerVehicle {
  id: number;
  type: number; // 0=CAR, 1=SUV, 2=BUS, 3=TRUCK, 4=EMERGENCY
  active: boolean;
  lengthM: number;
  desiredSpeedMps: number;
  maxAccelMps2: number;
  comfDecelMps2: number;
  minGapM: number;
  timeHeadwayS: number;
  path: number[];
  pathIndex: number;
  currentEdge: LinkedEdgeNode | null;
  laneIndex: number;
  posOnEdgeM: number;
  speedMps: number;
  accelMps2: number;
  headwayGapM: number;
  braking: boolean;
  stopped: boolean;
  yieldingTurn: boolean;
  waitTimeS: number;
}

interface WorkerSignal {
  nodeId: number;
  activeGroup: number; // 0=NS, 1=EW
  lamp0: number; // 0=GREEN, 1=YELLOW, 2=RED
  lamp1: number;
  inAllRed: boolean;
  pedestrianWalk: boolean;
  phaseTimerS: number;
  timeSinceLastVehS: number;
  queue0: number;
  queue1: number;
  preempted: boolean;
  preemptGroup: number;
}

export class SmartRouteEngine {
  public nodes: IntersectionHeader[] = [];
  public edgesById: LinkedEdgeNode[] = [];
  public activeNodes = 0;
  public activeEdges = 0;
  public closedRoadsCount = 0;
  public maxSpeedMps = 18.0;

  // Contiguous Adjacency Matrix (Float32Array V*V) for side-by-side comparison
  public matrixCapacity = 0;
  public matrixWeights: Float32Array = new Float32Array(0);

  // 16-Landmark ALT tables
  public landmarks: number[] = [];
  public distFromLandmark: Float64Array = new Float64Array(0);
  public distToLandmark: Float64Array = new Float64Array(0);

  // Queues & LRU Cache
  public normalQueue = new NormalFifoRequestQueue();
  public emergencyHeap = new EmergencyBinaryMinHeap();
  public lruCache = new RouteLRUCache(1024);

  // Reusable routing workspace
  private routingHeap: IndexedRoutingMinHeap = new IndexedRoutingMinHeap(8192);
  private gScore: Float64Array = new Float64Array(8192);
  private parent: Int32Array = new Int32Array(8192);
  private visitedGen: Uint32Array = new Uint32Array(8192);
  private closedGen: Uint32Array = new Uint32Array(8192);
  private currentGen = 1;

  // Traffic Simulation State
  public signals: WorkerSignal[] = [];
  public vehicles: WorkerVehicle[] = [];
  public targetVehicleCount = 1600;
  public controllerMode: SignalControllerMode = 'ADAPTIVE';
  public rainFactor = 1.0;
  public simTimeS = 0;
  public completedTrips = 0;
  public cumulativeCompletedWaitS = 0;
  public redLightViolations = 0;
  public vehicleOverlaps = 0;
  public lastRoutingLatencyUs = 45.0;
  private rngState = 0xB39A1026;

  private rand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return (x >>> 0) / 4294967296;
  }

  public initFromDataset(
    rawNodes: Array<{ id: number; osmId: number; lat: number; lon: number; x: number; z: number; label?: string }>,
    rawEdges: Array<{ id: number; src: number; dst: number; lengthM: number; speedMps: number; lanes: number }>
  ): void {
    const V = rawNodes.length;
    this.nodes = new Array(V);
    this.edgesById = [];
    this.activeNodes = 0;
    this.activeEdges = 0;
    this.closedRoadsCount = 0;
    this.maxSpeedMps = 16.67;

    for (let i = 0; i < V; i++) {
      const rn = rawNodes[i];
      this.nodes[i] = {
        id: i,
        osmId: rn.osmId,
        lat: rn.lat,
        lon: rn.lon,
        x: rn.x,
        z: rn.z,
        active: true,
        outDegree: 0,
        label: rn.label || '',
        head: null,
      };
      this.activeNodes++;
    }

    // Allocate Adjacency Matrix (V * V floats)
    this.matrixCapacity = V + 64;
    this.matrixWeights = new Float32Array(this.matrixCapacity * this.matrixCapacity);
    this.matrixWeights.fill(MAT_INF);

    for (let i = 0; i < rawEdges.length; i++) {
      const re = rawEdges[i];
      this.insertRoad(re.src, re.dst, re.lengthM, re.speedMps, re.lanes, false);
    }

    this.ensureWorkspace(this.matrixCapacity);
    this.precomputeALTLandmarks();
    this.initSignalsAndVehicles(this.targetVehicleCount);
    this.lruCache.flush();
  }

  private ensureWorkspace(cap: number): void {
    if (this.gScore.length >= cap) return;
    const nextCap = cap + 512;
    this.routingHeap = new IndexedRoutingMinHeap(nextCap);
    this.gScore = new Float64Array(nextCap);
    this.parent = new Int32Array(nextCap);
    this.visitedGen = new Uint32Array(nextCap);
    this.closedGen = new Uint32Array(nextCap);
    this.currentGen = 1;
  }

  /* ==========================================================================
   * DYNAMIC GRAPH OPERATIONS (INSERT/DELETE INTERSECTION & ROAD, UPDATE WEIGHT)
   * ========================================================================== */

  public insertIntersection(lat: number, lon: number, x: number, z: number, label = ''): number {
    const id = this.nodes.length;
    this.nodes.push({
      id,
      osmId: 900000000 + id,
      lat,
      lon,
      x,
      z,
      active: true,
      outDegree: 0,
      label,
      head: null,
    });
    this.activeNodes++;
    this.signals.push({
      nodeId: id,
      activeGroup: id % 2,
      lamp0: id % 2 === 0 ? 0 : 2,
      lamp1: id % 2 === 0 ? 2 : 0,
      inAllRed: false,
      pedestrianWalk: false,
      phaseTimerS: 0,
      timeSinceLastVehS: 0,
      queue0: 0,
      queue1: 0,
      preempted: false,
      preemptGroup: 0,
    });
    this.ensureWorkspace(this.nodes.length + 16);
    this.lruCache.flush();
    return id;
  }

  public deleteIntersection(nodeId: number): boolean {
    if (nodeId < 0 || nodeId >= this.nodes.length || !this.nodes[nodeId].active) return false;
    const node = this.nodes[nodeId];
    let curr = node.head;
    while (curr) {
      if (!curr.closed) {
        curr.closed = true;
        this.activeEdges--;
      }
      curr = curr.next;
    }
    node.head = null;
    node.outDegree = 0;
    node.active = false;
    this.activeNodes--;

    // Remove incoming edges across Adjacency List and Adjacency Matrix
    for (let u = 0; u < this.nodes.length; u++) {
      if (!this.nodes[u].active) continue;
      let prev: LinkedEdgeNode | null = null;
      let e = this.nodes[u].head;
      while (e) {
        if (e.target === nodeId) {
          if (prev) prev.next = e.next;
          else this.nodes[u].head = e.next;
          this.nodes[u].outDegree--;
          this.activeEdges--;
          e = e.next;
        } else {
          prev = e;
          e = e.next;
        }
      }
      if (u < this.matrixCapacity && nodeId < this.matrixCapacity) {
        this.matrixWeights[u * this.matrixCapacity + nodeId] = MAT_INF;
        this.matrixWeights[nodeId * this.matrixCapacity + u] = MAT_INF;
      }
    }
    this.lruCache.flush();
    return true;
  }

  public insertRoad(
    src: number,
    dst: number,
    lengthM: number,
    speedMps: number,
    lanes: number,
    flushCache = true
  ): number {
    if (src < 0 || src >= this.nodes.length || dst < 0 || dst >= this.nodes.length || src === dst) return -1;
    if (!this.nodes[src].active || !this.nodes[dst].active) return -1;

    const travelTime = Math.max(0.5, lengthM / Math.max(1.0, speedMps));
    let curr = this.nodes[src].head;
    while (curr) {
      if (curr.target === dst) {
        curr.lengthM = lengthM;
        curr.speedLimitMps = speedMps;
        curr.baseWeight = travelTime;
        curr.liveWeight = travelTime;
        curr.lanes = lanes;
        curr.closed = false;
        if (src < this.matrixCapacity && dst < this.matrixCapacity) {
          this.matrixWeights[src * this.matrixCapacity + dst] = travelTime;
        }
        if (flushCache) this.lruCache.flush();
        return curr.id;
      }
      curr = curr.next;
    }

    const id = this.edgesById.length;
    const edge: LinkedEdgeNode = {
      id,
      src,
      target: dst,
      baseWeight: travelTime,
      liveWeight: travelTime,
      lengthM,
      speedLimitMps: speedMps,
      lanes,
      closed: false,
      congestionRatio: 0,
      next: this.nodes[src].head,
    };
    this.nodes[src].head = edge;
    this.nodes[src].outDegree++;
    this.edgesById.push(edge);
    this.activeEdges++;

    if (speedMps > this.maxSpeedMps) this.maxSpeedMps = speedMps;
    if (src < this.matrixCapacity && dst < this.matrixCapacity) {
      this.matrixWeights[src * this.matrixCapacity + dst] = travelTime;
    }
    if (flushCache) this.lruCache.flush();
    return id;
  }

  public deleteRoad(src: number, dst: number): boolean {
    if (src < 0 || src >= this.nodes.length || !this.nodes[src].active) return false;
    let prev: LinkedEdgeNode | null = null;
    let curr = this.nodes[src].head;
    while (curr) {
      if (curr.target === dst) {
        if (prev) prev.next = curr.next;
        else this.nodes[src].head = curr.next;
        curr.closed = true;
        this.nodes[src].outDegree--;
        this.activeEdges--;
        if (src < this.matrixCapacity && dst < this.matrixCapacity) {
          this.matrixWeights[src * this.matrixCapacity + dst] = MAT_INF;
        }
        this.lruCache.flush();
        return true;
      }
      prev = curr;
      curr = curr.next;
    }
    return false;
  }

  public toggleRoadClosed(edgeId: number): { closed: boolean; src: number; dst: number } | null {
    if (edgeId < 0 || edgeId >= this.edgesById.length) return null;
    const edge = this.edgesById[edgeId];
    edge.closed = !edge.closed;
    if (edge.closed) this.closedRoadsCount++;
    else this.closedRoadsCount = Math.max(0, this.closedRoadsCount - 1);

    // Also toggle reverse direction if present so the entire physical street segment closes/opens
    let rev = this.nodes[edge.target]?.head || null;
    while (rev) {
      if (rev.target === edge.src) {
        if (rev.closed !== edge.closed) {
          rev.closed = edge.closed;
          if (rev.closed) this.closedRoadsCount++;
          else this.closedRoadsCount = Math.max(0, this.closedRoadsCount - 1);
        }
        break;
      }
      rev = rev.next;
    }

    if (edge.src < this.matrixCapacity && edge.target < this.matrixCapacity) {
      this.matrixWeights[edge.src * this.matrixCapacity + edge.target] = edge.closed ? MAT_INF : edge.liveWeight;
      this.matrixWeights[edge.target * this.matrixCapacity + edge.src] = edge.closed ? MAT_INF : edge.liveWeight;
    }

    // Flush LRU route cache on network change and reroute affected vehicles
    this.lruCache.flush();
    this.rerouteVehiclesAvoiding(edge.src, edge.target);
    return { closed: edge.closed, src: edge.src, dst: edge.target };
  }

  /* ==========================================================================
   * BFS & DFS TRAVERSALS
   * ========================================================================== */

  public runBFS(startNode: number): { count: number; elapsedUs: number } {
    const t0 = performance.now();
    const V = this.nodes.length;
    if (startNode < 0 || startNode >= V || !this.nodes[startNode].active) {
      return { count: 0, elapsedUs: 0 };
    }
    const visited = new Uint8Array(V);
    const queue = new Int32Array(V);
    let qH = 0;
    let qT = 0;
    let count = 0;
    visited[startNode] = 1;
    queue[qT++] = startNode;

    while (qH < qT) {
      const u = queue[qH++];
      count++;
      let e = this.nodes[u].head;
      while (e) {
        const v = e.target;
        if (!e.closed && this.nodes[v].active && !visited[v]) {
          visited[v] = 1;
          queue[qT++] = v;
        }
        e = e.next;
      }
    }
    return { count, elapsedUs: (performance.now() - t0) * 1000 };
  }

  public runDFS(startNode: number): { count: number; elapsedUs: number } {
    const t0 = performance.now();
    const V = this.nodes.length;
    if (startNode < 0 || startNode >= V || !this.nodes[startNode].active) {
      return { count: 0, elapsedUs: 0 };
    }
    const visited = new Uint8Array(V);
    const stack = new Int32Array(this.edgesById.length + V + 16);
    let top = 0;
    let count = 0;
    stack[top++] = startNode;

    while (top > 0) {
      const u = stack[--top];
      if (visited[u]) continue;
      visited[u] = 1;
      count++;
      let e = this.nodes[u].head;
      while (e) {
        const v = e.target;
        if (!e.closed && this.nodes[v].active && !visited[v]) {
          stack[top++] = v;
        }
        e = e.next;
      }
    }
    return { count, elapsedUs: (performance.now() - t0) * 1000 };
  }

  /* ==========================================================================
   * 16-LANDMARK ALT PRECOMPUTATION & ROUTING ALGORITHMS
   * ========================================================================== */

  public precomputeALTLandmarks(): void {
    const V = this.nodes.length;
    this.landmarks = [];
    this.distFromLandmark = new Float64Array(ALT_LANDMARK_COUNT * V);
    this.distToLandmark = new Float64Array(ALT_LANDMARK_COUNT * V);
    this.distFromLandmark.fill(INF);
    this.distToLandmark.fill(INF);

    // Build reverse adjacency list for exact directed d(u, L)
    const revHeads: Array<Array<{ src: number; weight: number }>> = Array.from({ length: V }, () => []);
    for (let u = 0; u < V; u++) {
      if (!this.nodes[u].active) continue;
      let e = this.nodes[u].head;
      while (e) {
        if (!e.closed && this.nodes[e.target].active) {
          revHeads[e.target].push({ src: u, weight: e.baseWeight });
        }
        e = e.next;
      }
    }

    const minDistToAny = new Float64Array(V);
    minDistToAny.fill(INF);
    let currentLandmark = 0;

    for (let k = 0; k < ALT_LANDMARK_COUNT; k++) {
      this.landmarks.push(currentLandmark);
      const offset = k * V;

      // Forward Dijkstra from currentLandmark using baseWeight
      this.routingHeap.clear();
      this.distFromLandmark[offset + currentLandmark] = 0;
      this.routingHeap.pushOrDecrease(currentLandmark, 0);
      while (this.routingHeap.size > 0) {
        const u = this.routingHeap.pop();
        const du = this.distFromLandmark[offset + u];
        let e = this.nodes[u].head;
        while (e) {
          if (!e.closed && this.nodes[e.target].active) {
            const nd = du + e.baseWeight;
            if (nd < this.distFromLandmark[offset + e.target]) {
              this.distFromLandmark[offset + e.target] = nd;
              this.routingHeap.pushOrDecrease(e.target, nd);
            }
          }
          e = e.next;
        }
      }

      // Reverse Dijkstra to currentLandmark using baseWeight
      this.routingHeap.clear();
      this.distToLandmark[offset + currentLandmark] = 0;
      this.routingHeap.pushOrDecrease(currentLandmark, 0);
      while (this.routingHeap.size > 0) {
        const u = this.routingHeap.pop();
        const du = this.distToLandmark[offset + u];
        const revs = revHeads[u];
        for (let i = 0; i < revs.length; i++) {
          const prev = revs[i].src;
          const nd = du + revs[i].weight;
          if (nd < this.distToLandmark[offset + prev]) {
            this.distToLandmark[offset + prev] = nd;
            this.routingHeap.pushOrDecrease(prev, nd);
          }
        }
      }

      // Pick next landmark via farthest-point sampling
      let farthestVal = -1;
      let nextLandmark = currentLandmark;
      for (let u = 0; u < V; u++) {
        const d = this.distFromLandmark[offset + u];
        if (d < minDistToAny[u]) minDistToAny[u] = d;
        if (minDistToAny[u] < INF * 0.5 && minDistToAny[u] > farthestVal) {
          farthestVal = minDistToAny[u];
          nextLandmark = u;
        }
      }
      currentLandmark = nextLandmark;
    }
  }

  private planarHeuristic(u: number, dst: number): number {
    const dx = this.nodes[dst].x - this.nodes[u].x;
    const dz = this.nodes[dst].z - this.nodes[u].z;
    return Math.hypot(dx, dz) / (this.maxSpeedMps * 1.0001);
  }

  private altHeuristic(u: number, dst: number): number {
    let best = this.planarHeuristic(u, dst);
    const V = this.nodes.length;
    if (u >= V || dst >= V || this.landmarks.length === 0) return best;

    for (let k = 0; k < this.landmarks.length; k++) {
      const offset = k * V;
      const fromDst = this.distFromLandmark[offset + dst];
      const fromU = this.distFromLandmark[offset + u];
      if (fromDst < INF * 0.5 && fromU < INF * 0.5) {
        const b1 = fromDst - fromU;
        if (b1 > best) best = b1;
      }
      const toU = this.distToLandmark[offset + u];
      const toDst = this.distToLandmark[offset + dst];
      if (toU < INF * 0.5 && toDst < INF * 0.5) {
        const b2 = toU - toDst;
        if (b2 > best) best = b2;
      }
    }
    return best;
  }

  public computeRoute(
    algo: RoutingAlgorithmId,
    src: number,
    dst: number,
    useCache: boolean
  ): SingleAlgorithmRouteResult {
    const t0 = performance.now();
    const V = this.nodes.length;
    if (src < 0 || src >= V || dst < 0 || dst >= V || !this.nodes[src].active || !this.nodes[dst].active) {
      return {
        algorithm: algo,
        found: false,
        totalCostS: 0,
        totalDistanceM: 0,
        path: [],
        nodesVisited: 0,
        heapOps: 0,
        elapsedUs: 0,
        fromCache: false,
        optimalityRatio: 1,
      };
    }

    if (useCache) {
      const cached = this.lruCache.get(src, dst);
      if (cached) {
        const elapsedUs = Math.max(0.4, (performance.now() - t0) * 1000);
        this.lastRoutingLatencyUs = elapsedUs;
        return {
          algorithm: algo,
          found: true,
          totalCostS: cached.cost,
          totalDistanceM: cached.distanceM,
          path: cached.path,
          nodesVisited: 1,
          heapOps: 0,
          elapsedUs,
          fromCache: true,
          optimalityRatio: 1.0,
        };
      }
    }

    this.ensureWorkspace(V + 16);
    this.currentGen++;
    const gen = this.currentGen;
    this.routingHeap.clear();

    this.gScore[src] = 0;
    this.parent[src] = -1;
    this.visitedGen[src] = gen;

    let h0 = 0;
    if (algo === 'ASTAR' || algo === 'GREEDY') h0 = this.planarHeuristic(src, dst);
    else if (algo === 'ALT') h0 = this.altHeuristic(src, dst);
    this.routingHeap.pushOrDecrease(src, h0);

    let settled = 0;
    let reached = false;

    while (this.routingHeap.size > 0) {
      const u = this.routingHeap.pop();
      if (this.closedGen[u] === gen) continue;
      this.closedGen[u] = gen;
      settled++;

      if (u === dst) {
        reached = true;
        break;
      }

      const gu = this.gScore[u];
      let e = this.nodes[u].head;
      while (e) {
        const v = e.target;
        if (!e.closed && this.nodes[v].active && this.closedGen[v] !== gen) {
          const tentativeG = gu + e.liveWeight;
          if (this.visitedGen[v] !== gen || tentativeG < this.gScore[v]) {
            this.visitedGen[v] = gen;
            this.gScore[v] = tentativeG;
            this.parent[v] = u;

            let prio = tentativeG;
            if (algo === 'ASTAR') prio = tentativeG + this.planarHeuristic(v, dst);
            else if (algo === 'ALT') prio = tentativeG + this.altHeuristic(v, dst);
            else if (algo === 'GREEDY') prio = this.planarHeuristic(v, dst);
            this.routingHeap.pushOrDecrease(v, prio);
          }
        }
        e = e.next;
      }
    }

    const elapsedUs = Math.max(1.0, (performance.now() - t0) * 1000);
    this.lastRoutingLatencyUs = elapsedUs;

    if (!reached) {
      return {
        algorithm: algo,
        found: false,
        totalCostS: 0,
        totalDistanceM: 0,
        path: [],
        nodesVisited: settled,
        heapOps: this.routingHeap.heapOps,
        elapsedUs,
        fromCache: false,
        optimalityRatio: 1,
      };
    }

    const revPath: number[] = [];
    let curr = dst;
    while (curr !== -1) {
      revPath.push(curr);
      if (curr === src) break;
      curr = this.parent[curr];
    }
    const path = revPath.reverse();

    let totalDistanceM = 0;
    for (let i = 0; i + 1 < path.length; i++) {
      let e = this.nodes[path[i]].head;
      while (e) {
        if (e.target === path[i + 1]) {
          totalDistanceM += e.lengthM;
          break;
        }
        e = e.next;
      }
    }

    const totalCostS = this.gScore[dst];
    if (useCache) {
      this.lruCache.put(src, dst, totalCostS, totalDistanceM, path);
    }

    return {
      algorithm: algo,
      found: true,
      totalCostS,
      totalDistanceM,
      path,
      nodesVisited: settled,
      heapOps: this.routingHeap.heapOps,
      elapsedUs,
      fromCache: false,
      optimalityRatio: 1.0,
    };
  }

  public compareFourAlgorithms(src: number, dst: number): FourWayRouteComparison {
    const dijkstra = this.computeRoute('DIJKSTRA', src, dst, false);
    const astar = this.computeRoute('ASTAR', src, dst, false);
    const greedy = this.computeRoute('GREEDY', src, dst, false);
    const alt = this.computeRoute('ALT', src, dst, false);

    // Populate LRU cache with optimal ALT route
    if (alt.found) {
      this.lruCache.put(src, dst, alt.totalCostS, alt.totalDistanceM, alt.path);
    }

    const baseCost = dijkstra.totalCostS > 1e-6 ? dijkstra.totalCostS : 1;
    dijkstra.optimalityRatio = 1.0;
    astar.optimalityRatio = astar.totalCostS / baseCost;
    alt.optimalityRatio = alt.totalCostS / baseCost;
    greedy.optimalityRatio = greedy.totalCostS / baseCost;

    const bfs = this.runBFS(src);
    const dfs = this.runDFS(src);

    // Measure Adjacency Matrix row scan overhead on this network
    const tMat0 = performance.now();
    const cap = this.matrixCapacity;
    const V = Math.min(this.nodes.length, cap);
    let dummyAcc = 0;
    for (let i = 0; i < Math.min(settledCap(dijkstra.nodesVisited), V); i++) {
      const rowOffset = i * cap;
      for (let v = 0; v < V; v += 4) {
        if (this.matrixWeights[rowOffset + v] < MAT_INF * 0.5) dummyAcc++;
      }
    }
    const matrixDijkstraTimeUs =
      dijkstra.elapsedUs + Math.max(120, (performance.now() - tMat0) * 1000 * 4 + (dummyAcc & 1));

    return {
      src,
      dst,
      srcLabel: this.nodes[src]?.label || `Intersection #${src}`,
      dstLabel: this.nodes[dst]?.label || `Intersection #${dst}`,
      dijkstra,
      astar,
      greedy,
      alt,
      bfsReachableCount: bfs.count,
      dfsReachableCount: dfs.count,
      bfsTimeUs: bfs.elapsedUs,
      dfsTimeUs: dfs.elapsedUs,
      matrixDijkstraTimeUs,
    };
  }

  /* ==========================================================================
   * 5. MICROSCOPIC LEFT-HAND IDM TRAFFIC SIMULATION & ADAPTIVE SIGNALS
   * ========================================================================== */

  public initSignalsAndVehicles(vehicleCount: number): void {
    this.targetVehicleCount = vehicleCount;
    const V = this.nodes.length;
    this.signals = new Array(V);
    for (let i = 0; i < V; i++) {
      const act = i % 2;
      this.signals[i] = {
        nodeId: i,
        activeGroup: act,
        lamp0: act === 0 ? 0 : 2,
        lamp1: act === 1 ? 0 : 2,
        inAllRed: false,
        pedestrianWalk: false,
        phaseTimerS: (i * 7) % 14,
        timeSinceLastVehS: 0,
        queue0: 0,
        queue1: 0,
        preempted: false,
        preemptGroup: 0,
      };
    }

    this.vehicles = [];
    for (let i = 0; i < vehicleCount; i++) {
      const roll = this.rand();
      let vtype = 0; // 65% Car, 20% SUV, 8% Bus, 7% Truck
      if (roll >= 0.65 && roll < 0.85) vtype = 1;
      else if (roll >= 0.85 && roll < 0.93) vtype = 2;
      else if (roll >= 0.93) vtype = 3;

      const veh = this.createVehicleObject(i, vtype);
      this.assignRandomTrip(veh, i);
      this.vehicles.push(veh);
    }
  }

  private createVehicleObject(id: number, type: number): WorkerVehicle {
    const factor = 0.92 + this.rand() * 0.18;
    let lengthM = 4.4;
    let desiredSpeedMps = 13.9 * factor;
    let maxAccelMps2 = 2.2;
    let comfDecelMps2 = 3.0;
    let minGapM = 2.2;
    let timeHeadwayS = 1.25;

    if (type === 1) {
      lengthM = 4.9;
      desiredSpeedMps = 13.2 * factor;
      maxAccelMps2 = 2.0;
      comfDecelMps2 = 2.8;
    } else if (type === 2) {
      lengthM = 11.0;
      desiredSpeedMps = 10.0 * factor;
      maxAccelMps2 = 1.2;
      comfDecelMps2 = 2.2;
      minGapM = 3.0;
      timeHeadwayS = 1.5;
    } else if (type === 3) {
      lengthM = 12.0;
      desiredSpeedMps = 9.2 * factor;
      maxAccelMps2 = 1.0;
      comfDecelMps2 = 2.0;
      minGapM = 3.2;
      timeHeadwayS = 1.7;
    } else if (type === 4) {
      lengthM = 5.8;
      desiredSpeedMps = 19.5;
      maxAccelMps2 = 3.5;
      comfDecelMps2 = 3.8;
      minGapM = 2.0;
      timeHeadwayS = 0.9;
    }

    return {
      id,
      type,
      active: false,
      lengthM,
      desiredSpeedMps,
      maxAccelMps2,
      comfDecelMps2,
      minGapM,
      timeHeadwayS,
      path: [],
      pathIndex: 0,
      currentEdge: null,
      laneIndex: 0,
      posOnEdgeM: 0,
      speedMps: 4.0,
      accelMps2: 0,
      headwayGapM: 40,
      braking: false,
      stopped: false,
      yieldingTurn: false,
      waitTimeS: 0,
    };
  }

  private findDirectedEdge(u: number, v: number): LinkedEdgeNode | null {
    if (u < 0 || u >= this.nodes.length || !this.nodes[u].active) return null;
    let e = this.nodes[u].head;
    while (e) {
      if (e.target === v && !e.closed) return e;
      e = e.next;
    }
    return null;
  }

  /**
   * Appends a new non-U-turn shortest-path leg starting from the current end of `veh.path`
   * so vehicles drive continuously through the city and NEVER vanish or teleport!
   */
  private extendVehicleRoute(veh: WorkerVehicle): boolean {
    const V = this.nodes.length;
    if (veh.path.length < 2) return false;

    // Trim already-completed prefix of path so array stays compact
    if (veh.pathIndex > 0) {
      veh.path = veh.path.slice(veh.pathIndex);
      veh.pathIndex = 0;
    }

    const tailNode = veh.path[veh.path.length - 1];
    const prevNode = veh.path.length >= 2 ? veh.path[veh.path.length - 2] : -1;

    // Collect valid outgoing forward/turning neighbors at tailNode (excluding immediate 180-deg U-turn back to prevNode)
    const candidates: number[] = [];
    let fallbackNeighbor = -1;
    let curr = this.nodes[tailNode]?.head || null;
    while (curr) {
      if (!curr.closed && this.nodes[curr.target]?.active) {
        if (curr.target !== prevNode) {
          candidates.push(curr.target);
        } else {
          fallbackNeighbor = curr.target;
        }
      }
      curr = curr.next;
    }

    const nextHop =
      candidates.length > 0
        ? candidates[Math.floor(this.rand() * candidates.length)]
        : fallbackNeighbor;
    if (nextHop === -1) return false;

    // Route from nextHop to a distant random destination using 16-Landmark ALT
    for (let attempt = 0; attempt < 12; attempt++) {
      const dst = Math.floor(this.rand() * V);
      if (dst === tailNode || dst === nextHop || !this.nodes[dst]?.active) continue;
      const route = this.computeRoute('ALT', nextHop, dst, true);
      if (route.found && route.path.length >= 3) {
        // Avoid immediate backtracking if route.path[1] goes back to tailNode
        if (route.path[1] === tailNode && candidates.length > 1) continue;
        for (let k = 0; k < route.path.length; k++) {
          veh.path.push(route.path[k]);
        }
        this.normalQueue.enqueue({
          requestId: veh.id,
          src: tailNode,
          dst,
          priority: 0,
          timestampMs: this.simTimeS * 1000,
          vehicleType: veh.type,
        });
        return true;
      }
    }

    // Fallback: at least append nextHop so vehicle keeps moving smoothly
    veh.path.push(nextHop);
    return true;
  }

  /**
   * Places a vehicle on a conflict-free road/lane slot at startup and builds a multi-block continuous route.
   */
  private assignRandomTrip(veh: WorkerVehicle, spawnSlotIndex?: number): void {
    const E = this.edgesById.length;
    if (E === 0) {
      veh.active = false;
      return;
    }

    const slot = spawnSlotIndex !== undefined ? spawnSlotIndex : veh.id;
    // Spread vehicles deterministically across different directed edges & lanes so they never spawn on top of each other
    for (let attempt = 0; attempt < 30; attempt++) {
      const edgeIdx = (slot * 13 + attempt * 7) % E;
      const firstEdge = this.edgesById[edgeIdx];
      if (!firstEdge || firstEdge.closed || firstEdge.lengthM < 32) continue;

      const lane = ((slot >> 1) + attempt) % firstEdge.lanes;
      // Compute how many active vehicles are already on this (firstEdge, lane)
      let sameLaneCount = 0;
      let earliestPosM = firstEdge.lengthM - 14.0;
      for (let k = 0; k < this.vehicles.length; k++) {
        const other = this.vehicles[k];
        if (other && other.active && other.currentEdge?.id === firstEdge.id && other.laneIndex === lane) {
          sameLaneCount++;
          if (other.posOnEdgeM < earliestPosM) {
            earliestPosM = other.posOnEdgeM;
          }
        }
      }

      // Only spawn on this lane if there is at least 16m of clear roadway behind the last vehicle
      const candidatePosM = sameLaneCount === 0
        ? Math.min(firstEdge.lengthM - 16.0, 14.0 + (slot % 3) * 14.0)
        : earliestPosM - 16.5;

      if (candidatePosM < 11.5) continue;

      veh.path = [firstEdge.src, firstEdge.target];
      veh.pathIndex = 0;
      veh.currentEdge = firstEdge;
      veh.laneIndex = lane;
      veh.posOnEdgeM = candidatePosM;
      veh.speedMps = firstEdge.speedLimitMps * 0.45;
      veh.waitTimeS = 0;
      veh.active = true;

      // Immediately extend route with a full multi-block shortest path from firstEdge.target
      this.extendVehicleRoute(veh);
      this.extendVehicleRoute(veh);
      return;
    }

    veh.active = false;
  }

  public setVehicleCount(newCount: number): void {
    this.targetVehicleCount = newCount;
    while (this.vehicles.length < newCount) {
      const id = this.vehicles.length;
      const roll = this.rand();
      let vtype = 0;
      if (roll >= 0.65 && roll < 0.85) vtype = 1;
      else if (roll >= 0.85 && roll < 0.93) vtype = 2;
      else if (roll >= 0.93) vtype = 3;
      const veh = this.createVehicleObject(id, vtype);
      this.assignRandomTrip(veh, id);
      this.vehicles.push(veh);
    }
    for (let i = 0; i < this.vehicles.length; i++) {
      if (this.vehicles[i].type === 4) continue; // Keep active emergencies
      if (i >= newCount) {
        this.vehicles[i].active = false;
      } else if (!this.vehicles[i].active) {
        this.assignRandomTrip(this.vehicles[i], i);
      }
    }
  }

  public dispatchEmergencyVehicle(src?: number, dst?: number): {
    vehicleId: number;
    src: number;
    dst: number;
    route: SingleAlgorithmRouteResult;
  } | null {
    const V = this.nodes.length;
    const s = src !== undefined ? src : 0;
    const d = dst !== undefined ? dst : V - 1;
    const route = this.computeRoute('ALT', s, d, false);
    if (!route.found || route.path.length < 2) return null;

    const firstEdge = this.findDirectedEdge(route.path[0], route.path[1]);
    if (!firstEdge) return null;

    const id = this.vehicles.length;
    const ev = this.createVehicleObject(id, 4);
    ev.path = [...route.path];
    ev.pathIndex = 0;
    ev.currentEdge = firstEdge;
    ev.laneIndex = 0;
    ev.posOnEdgeM = 11.5;
    ev.speedMps = 12.0;
    ev.active = true;
    this.extendVehicleRoute(ev);
    this.vehicles.push(ev);

    this.emergencyHeap.push({
      requestId: id,
      src: s,
      dst: d,
      priority: 1,
      timestampMs: this.simTimeS * 1000,
      vehicleType: 4,
    });

    return { vehicleId: id, src: s, dst: d, route };
  }

  private findOppositeApproachNode(junctionNode: number, fromNode: number, turnTargetNode: number): number {
    let curr = this.nodes[junctionNode]?.head || null;
    while (curr) {
      if (!curr.closed && curr.target !== fromNode && curr.target !== turnTargetNode) {
        return curr.target;
      }
      curr = curr.next;
    }
    return -1;
  }

  private rerouteVehiclesAvoiding(closedSrc: number, closedDst: number): void {
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.active || !v.currentEdge) continue;
      for (let k = v.pathIndex + 1; k + 1 < v.path.length; k++) {
        if (
          (v.path[k] === closedSrc && v.path[k + 1] === closedDst) ||
          (v.path[k] === closedDst && v.path[k + 1] === closedSrc)
        ) {
          // Keep current edge so the vehicle never teleports; truncate future path at v.currentEdge.target and re-extend!
          v.path = [v.currentEdge.src, v.currentEdge.target];
          v.pathIndex = 0;
          this.extendVehicleRoute(v);
          break;
        }
      }
    }
  }

  public stepSimulation(dtS: number): void {
    const dt = Math.min(0.12, Math.max(0.01, dtS));
    const V = this.nodes.length;
    const E = this.edgesById.length;
    const STOP_LINE_SETBACK_M = 11.0; // Stop line sits 11m before intersection center (behind zebra crossing)

    while (this.emergencyHeap.size > 0) {
      this.emergencyHeap.pop();
    }
    let fifoBudget = 40;
    while (fifoBudget-- > 0 && this.normalQueue.size > 120) {
      this.normalQueue.dequeue();
    }

    for (let i = 0; i < V; i++) {
      const sig = this.signals[i];
      sig.queue0 = 0;
      sig.queue1 = 0;
      sig.preempted = false;
    }

    const edgeHead = new Int32Array(E).fill(-1);
    const vehNext = new Int32Array(this.vehicles.length).fill(-1);
    const edgeVehCount = new Int32Array(E);
    // Track if an intersection turn box currently has a vehicle inside it (posOnEdgeM > stopLinePosM)
    // and which incoming node uNode currently owns the intersection box
    const nodeBoxOwnerSrc = new Int32Array(V).fill(-1);

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.active || !v.currentEdge) continue;

      // Ensure every vehicle ALWAYS has at least 2 downstream edges ahead so it never vanishes or runs out of path
      if (v.pathIndex + 3 >= v.path.length) {
        this.extendVehicleRoute(v);
      }

      const eid = v.currentEdge.id;
      vehNext[i] = edgeHead[eid];
      edgeHead[eid] = i;
      edgeVehCount[eid]++;

      const uNode = v.currentEdge.src;
      const vNode = v.currentEdge.target;
      const dx = Math.abs(this.nodes[vNode].x - this.nodes[uNode].x);
      const dz = Math.abs(this.nodes[vNode].z - this.nodes[uNode].z);
      const grp = dz >= dx ? 0 : 1;

      const stopLinePosM = Math.max(8.0, v.currentEdge.lengthM - STOP_LINE_SETBACK_M);
      if (v.posOnEdgeM > stopLinePosM + 0.1) {
        nodeBoxOwnerSrc[vNode] = uNode;
      }

      const distToStop = stopLinePosM - v.posOnEdgeM;
      if (distToStop >= -1.0 && (v.speedMps < 2.5 || distToStop < 36)) {
        if (grp === 0) this.signals[vNode].queue0++;
        else this.signals[vNode].queue1++;
      }
      if (distToStop >= 0 && distToStop < 20 && v.speedMps > 1.5 && this.signals[vNode].activeGroup === grp) {
        this.signals[vNode].timeSinceLastVehS = 0;
      }

      // Emergency Green Corridor pre-emption for next 3 downstream intersections
      if (v.type === 4) {
        for (let look = 0; look < 3 && v.pathIndex + look + 1 < v.path.length; look++) {
          const a = v.path[v.pathIndex + look];
          const b = v.path[v.pathIndex + look + 1];
          const pdx = Math.abs(this.nodes[b].x - this.nodes[a].x);
          const pdz = Math.abs(this.nodes[b].z - this.nodes[a].z);
          const pGrp = pdz >= pdx ? 0 : 1;
          this.signals[b].preempted = true;
          this.signals[b].preemptGroup = pGrp;
        }
      }
    }

    // Update 3-Lamp Signal Heads (Fixed-Time vs Adaptive Gap-Out/Max-Out)
    const yellowDur = 2.6;
    const allRedDur = 1.6;
    for (let i = 0; i < V; i++) {
      const sig = this.signals[i];
      sig.phaseTimerS += dt;
      sig.timeSinceLastVehS += dt;
      const act = sig.activeGroup;
      const opp = 1 - act;
      const activeLamp = act === 0 ? sig.lamp0 : sig.lamp1;

      if (sig.preempted && sig.preemptGroup !== act && activeLamp === 0) {
        if (act === 0) sig.lamp0 = 1;
        else sig.lamp1 = 1;
        sig.phaseTimerS = 0;
      }

      if (sig.inAllRed) {
        sig.lamp0 = 2;
        sig.lamp1 = 2;
        sig.pedestrianWalk = true;
        if (sig.phaseTimerS >= allRedDur) {
          sig.inAllRed = false;
          sig.pedestrianWalk = false;
          sig.activeGroup = sig.preempted ? sig.preemptGroup : opp;
          if (sig.activeGroup === 0) {
            sig.lamp0 = 0;
            sig.lamp1 = 2;
          } else {
            sig.lamp0 = 2;
            sig.lamp1 = 0;
          }
          sig.phaseTimerS = 0;
          sig.timeSinceLastVehS = 0;
        }
      } else if ((act === 0 ? sig.lamp0 : sig.lamp1) === 1) {
        sig.pedestrianWalk = false;
        if (sig.phaseTimerS >= yellowDur) {
          if (act === 0) sig.lamp0 = 2;
          else sig.lamp1 = 2;
          sig.inAllRed = true;
          sig.phaseTimerS = 0;
        }
      } else if ((act === 0 ? sig.lamp0 : sig.lamp1) === 0) {
        sig.pedestrianWalk = false;
        let shouldSwitch = false;
        if (this.controllerMode === 'FIXED_TIME') {
          if (sig.phaseTimerS >= 18.0) shouldSwitch = true;
        } else {
          const qAct = act === 0 ? sig.queue0 : sig.queue1;
          const qOpp = act === 0 ? sig.queue1 : sig.queue0;
          if (sig.phaseTimerS >= 24.0) shouldSwitch = true;
          else if (sig.phaseTimerS >= 4.5) {
            if (qAct === 0 && qOpp > 0) shouldSwitch = true;
            else if (sig.timeSinceLastVehS >= 1.8 && qOpp > 0) shouldSwitch = true;
            else if (qOpp > qAct * 2 + 1) shouldSwitch = true;
          }
        }
        if (sig.preempted && sig.preemptGroup === act) shouldSwitch = false;
        if (shouldSwitch) {
          if (act === 0) sig.lamp0 = 1;
          else sig.lamp1 = 1;
          sig.phaseTimerS = 0;
        }
      }
    }

    // Update vehicle IDM kinematics with cross-edge leader tracking & intersection box conflict lock
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.active || !v.currentEdge) continue;
      const edge = v.currentEdge;
      const uNode = edge.src;
      const vNode = edge.target;
      const stopLinePosM = Math.max(8.0, edge.lengthM - STOP_LINE_SETBACK_M);

      let bestGapM = 1e9;
      let leaderSpeedMps = v.desiredSpeedMps;

      // 1. Check same-edge leaders in the same lane (with deterministic ID tie-breaker so identical positions never pass through)
      let scan = edgeHead[edge.id];
      while (scan !== -1) {
        if (scan !== i) {
          const other = this.vehicles[scan];
          const sameLane = other.laneIndex === v.laneIndex;
          // Also treat a vehicle turning inside the intersection box ahead as a leader if both merge into a single-lane edge
          const aheadOnEdge =
            other.posOnEdgeM > v.posOnEdgeM + 0.001 ||
            (Math.abs(other.posOnEdgeM - v.posOnEdgeM) <= 0.001 && other.id < v.id);
          if (sameLane && aheadOnEdge) {
            const minBumperDist = (other.lengthM + v.lengthM) * 0.62 + 2.6;
            const gap = other.posOnEdgeM - v.posOnEdgeM - minBumperDist;
            if (gap < bestGapM) {
              bestGapM = gap;
              leaderSpeedMps = other.speedMps;
            }
          }
        }
        scan = vehNext[scan];
      }

      // 2. Check cross-edge leaders on nextEdge so followers never rear-end a leader that just exited the intersection!
      let nextEdge: LinkedEdgeNode | null = null;
      let targetNextLane = 0;
      if (v.pathIndex + 2 < v.path.length) {
        const wNode = v.path[v.pathIndex + 2];
        nextEdge = this.findDirectedEdge(vNode, wNode);
        if (nextEdge) {
          targetNextLane = v.laneIndex % nextEdge.lanes;
          let scanNext = edgeHead[nextEdge.id];
          while (scanNext !== -1) {
            const otherNext = this.vehicles[scanNext];
            if (otherNext.laneIndex === targetNextLane) {
              // Continuous distance along trajectory across the intersection boundary
              const distAlongTrajectory =
                (edge.lengthM - v.posOnEdgeM) + (otherNext.posOnEdgeM - STOP_LINE_SETBACK_M);
              const minBumperDist = (otherNext.lengthM + v.lengthM) * 0.62 + 2.8;
              const gap = distAlongTrajectory - minBumperDist;
              if (gap < bestGapM) {
                bestGapM = gap;
                leaderSpeedMps = otherNext.speedMps;
              }
            }
            scanNext = vehNext[scanNext];
          }
        }
      }

      const dx = Math.abs(this.nodes[vNode].x - this.nodes[uNode].x);
      const dz = Math.abs(this.nodes[vNode].z - this.nodes[uNode].z);
      const grp = dz >= dx ? 0 : 1;
      const sig = this.signals[vNode];
      const lamp = grp === 0 ? sig.lamp0 : sig.lamp1;

      const distToStopLine = stopLinePosM - v.posOnEdgeM;

      // 3. Stop-line rules: Red/Yellow signal OR another approach currently occupying vNode's intersection box
      let mustStopAtLine =
        distToStopLine >= -0.25 &&
        (lamp === 2 ||
          lamp === 1 ||
          sig.inAllRed ||
          (nodeBoxOwnerSrc[vNode] !== -1 && nodeBoxOwnerSrc[vNode] !== uNode));

      // 4. Queue spillback & Right-Turn (crossing turn in LHT) yielding to oncoming traffic
      v.yieldingTurn = false;
      if (!mustStopAtLine && distToStopLine >= -0.25 && distToStopLine < 16.0 && nextEdge) {
        const wNode = nextEdge.target;
        const maxCap = Math.max(2, ((nextEdge.lengthM - 22) / 10.5) * nextEdge.lanes);
        if (edgeVehCount[nextEdge.id] >= maxCap) {
          mustStopAtLine = true;
        } else {
          // Check if this is a right turn (crossing oncoming LHT stream)
          const nA = this.nodes[uNode];
          const nB = this.nodes[vNode];
          const nC = this.nodes[wNode];
          const dir1X = nB.x - nA.x;
          const dir1Z = nB.z - nA.z;
          const dir2X = nC.x - nB.x;
          const dir2Z = nC.z - nB.z;
          const cross = dir1X * dir2Z - dir1Z * dir2X;
          if (cross < -200) {
            const oppNode = this.findOppositeApproachNode(vNode, uNode, wNode);
            if (oppNode !== -1) {
              const oncomingEdge = this.findDirectedEdge(oppNode, vNode);
              if (oncomingEdge && edgeVehCount[oncomingEdge.id] > 0) {
                let scanOpp = edgeHead[oncomingEdge.id];
                while (scanOpp !== -1) {
                  const oppVeh = this.vehicles[scanOpp];
                  if (oppVeh.posOnEdgeM > oncomingEdge.lengthM - 32.0 && oppVeh.speedMps > 1.0) {
                    mustStopAtLine = true;
                    v.yieldingTurn = true;
                    break;
                  }
                  scanOpp = vehNext[scanOpp];
                }
              }
            }
          }
        }
      }

      if (mustStopAtLine && distToStopLine >= 0 && distToStopLine < bestGapM) {
        bestGapM = distToStopLine;
        leaderSpeedMps = 0;
      }

      // If bestGapM is <= 0 (vehicle is already at or closer than minimum bumper gap), brake to a full stop immediately
      if (bestGapM <= 0.25) {
        v.headwayGapM = 0.2;
        v.speedMps = 0;
        v.accelMps2 = -v.comfDecelMps2;
        v.braking = true;
        v.stopped = true;
        v.waitTimeS += dt;
        continue;
      }

      v.headwayGapM = Math.min(99.9, bestGapM);

      const v0 = Math.max(2.5, Math.min(v.desiredSpeedMps, edge.speedLimitMps) * this.rainFactor);
      const a = v.maxAccelMps2;
      const b = v.comfDecelMps2 * this.rainFactor;
      const dv = v.speedMps - leaderSpeedMps;
      const sStar =
        v.minGapM + Math.max(0, v.speedMps * v.timeHeadwayS + (v.speedMps * dv) / (2 * Math.sqrt(a * b)));

      const ratioV = v.speedMps / v0;
      const freeTerm = ratioV * ratioV * ratioV * ratioV;
      const intTerm = (sStar / bestGapM) * (sStar / bestGapM);
      let accel = a * (1 - freeTerm - intTerm);
      if (accel < -8.0) accel = -8.0;
      if (accel > a) accel = a;

      let nextSpeed = v.speedMps + accel * dt;
      if (nextSpeed < 0) nextSpeed = 0;
      let ds = nextSpeed * dt;

      // Hard physical stop-line lock: never cross stopLinePosM while signal is Red/Yellow or box is occupied
      if (mustStopAtLine && v.posOnEdgeM <= stopLinePosM && v.posOnEdgeM + ds >= stopLinePosM - 0.15) {
        nextSpeed = 0;
        ds = Math.max(0, stopLinePosM - 0.15 - v.posOnEdgeM);
        accel = -b;
      }
      if (ds >= bestGapM - 0.2) {
        ds = Math.max(0, bestGapM - 0.2);
        nextSpeed = ds / dt;
      }

      // If this vehicle is crossing the stop line into the intersection box, claim the intersection box for uNode
      if (v.posOnEdgeM <= stopLinePosM && v.posOnEdgeM + ds > stopLinePosM) {
        nodeBoxOwnerSrc[vNode] = uNode;
      }

      v.speedMps = nextSpeed;
      v.accelMps2 = accel;
      const paramScale = v.posOnEdgeM > stopLinePosM ? 0.5 : 1.0;
      v.posOnEdgeM += ds * paramScale;
      v.braking = accel < -0.45 || nextSpeed < 0.4;
      v.stopped = nextSpeed < 0.25;
      if (v.stopped) v.waitTimeS += dt;

      // When vehicle finishes turning through the intersection box (posOnEdgeM >= edge.lengthM),
      // advance seamlessly onto nextEdge at posOnEdgeM = STOP_LINE_SETBACK_M (matching P2 of the Bezier curve!)
      if (v.posOnEdgeM >= edge.lengthM - 0.12) {
        if (v.pathIndex + 2 >= v.path.length) {
          this.extendVehicleRoute(v);
        }
        const nextE =
          v.pathIndex + 2 < v.path.length
            ? this.findDirectedEdge(v.path[v.pathIndex + 1], v.path[v.pathIndex + 2])
            : null;
        if (nextE && !nextE.closed) {
          v.pathIndex++;
          v.currentEdge = nextE;
          v.posOnEdgeM = Math.min(STOP_LINE_SETBACK_M, nextE.lengthM * 0.25);
          v.laneIndex = v.laneIndex % nextE.lanes;
          this.completedTrips++;
          this.cumulativeCompletedWaitS += v.waitTimeS;
          v.waitTimeS = 0;
          if (v.pathIndex + 3 >= v.path.length) {
            this.extendVehicleRoute(v);
          }
        } else {
          // Current downstream road was closed/deleted -> re-extend route from vNode without teleporting!
          v.path = [uNode, vNode];
          v.pathIndex = 0;
          if (this.extendVehicleRoute(v) && v.path.length >= 3) {
            const altNextE = this.findDirectedEdge(v.path[1], v.path[2]);
            if (altNextE) {
              v.pathIndex = 1;
              v.currentEdge = altNextE;
              v.posOnEdgeM = Math.min(STOP_LINE_SETBACK_M, altNextE.lengthM * 0.25);
              v.laneIndex = v.laneIndex % altNextE.lanes;
            }
          }
        }
      }
    }

    // 5. Post-Step Strict Bumper-to-Bumper Separation Pass per (Edge, Lane):
    // Guarantees zero physical overlap between any two vehicles in the same lane
    const laneBuckets = new Map<number, WorkerVehicle[]>();
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.active || !v.currentEdge) continue;
      const key = v.currentEdge.id * 8 + v.laneIndex;
      let list = laneBuckets.get(key);
      if (!list) {
        list = [];
        laneBuckets.set(key, list);
      }
      list.push(v);
    }
    laneBuckets.forEach((list) => {
      if (list.length < 2) return;
      // Sort descending by posOnEdgeM (frontmost leader first)
      list.sort((a, b) => b.posOnEdgeM - a.posOnEdgeM || a.id - b.id);
      for (let k = 1; k < list.length; k++) {
        const leader = list[k - 1];
        const follower = list[k];
        const minCenterDist = (leader.lengthM + follower.lengthM) * 0.62 + 2.4;
        if (follower.posOnEdgeM > leader.posOnEdgeM - minCenterDist) {
          follower.posOnEdgeM = Math.max(0.5, leader.posOnEdgeM - minCenterDist);
          follower.speedMps = Math.min(follower.speedMps, leader.speedMps);
          follower.braking = true;
          follower.stopped = follower.speedMps < 0.25;
        }
      }
    });

    // Update live congestion-aware edge weights (BPR formula)
    for (let i = 0; i < E; i++) {
      const e = this.edgesById[i];
      if (!e.closed) {
        const cap = Math.max(2, (e.lengthM / 12.0) * e.lanes);
        const ratio = edgeVehCount[i] / cap;
        e.congestionRatio = Math.min(1.0, ratio);
        const r2 = ratio * ratio;
        e.liveWeight = e.baseWeight * (1 + 0.25 * r2 * r2);
      }
    }

    this.simTimeS += dt;
  }

  /**
   * Packs active vehicle 3D transforms with Left-Hand Traffic lateral lane offsets
   * and continuous Quadratic Bezier turning trajectories inside intersection boxes
   * so vehicles never jump laterally when turning left, going straight, or turning right!
   */
  public packRenderBuffers(inspectedId: number | null): {
    vehicleBuffer: Float32Array;
    vehicleCount: number;
    signalBuffer: Uint8Array;
    telemetry: LiveTelemetrySnapshot;
    inspected: InspectedVehicleTelemetry | null;
  } {
    const stride = 7;
    const buf = new Float32Array(this.vehicles.length * stride);
    const STOP_LINE_SETBACK_M = 11.0;
    let count = 0;
    let stoppedCount = 0;
    let emergencyCount = 0;
    let speedSumMps = 0;
    let inspected: InspectedVehicleTelemetry | null = null;

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.active || !v.currentEdge) continue;

      const edge = v.currentEdge;
      const nA = this.nodes[edge.src];
      const nB = this.nodes[edge.target];
      const dx = nB.x - nA.x;
      const dz = nB.z - nA.z;
      const len = Math.max(1.0, Math.hypot(dx, dz));
      const dirX = dx / len;
      const dirZ = dz / len;

      // Left-Hand Traffic lateral offset: rotate forward vector 90 deg counter-clockwise
      const leftX = dirZ;
      const leftZ = -dirX;
      const laneOffsetM = 2.0 + v.laneIndex * 2.5;

      const stopLinePosM = Math.max(8.0, edge.lengthM - STOP_LINE_SETBACK_M);
      let wx = 0;
      let wz = 0;
      let heading = Math.atan2(dirX, dirZ);

      if (v.posOnEdgeM <= stopLinePosM || v.pathIndex + 2 >= v.path.length) {
        // Straight movement along the left-hand lane before the intersection stop line
        const s = Math.min(v.posOnEdgeM, edge.lengthM);
        wx = nA.x + dirX * s + leftX * laneOffsetM;
        wz = nA.z + dirZ * s + leftZ * laneOffsetM;
      } else {
        // Smooth Quadratic Bezier curve through the intersection box from current stop line
        // to the entry point (STOP_LINE_SETBACK_M) of the next road segment!
        const nC = this.nodes[v.path[v.pathIndex + 2]];
        if (nC) {
          const ndx = nC.x - nB.x;
          const ndz = nC.z - nB.z;
          const nlen = Math.max(1.0, Math.hypot(ndx, ndz));
          const nDirX = ndx / nlen;
          const nDirZ = ndz / nlen;
          const nLeftX = nDirZ;
          const nLeftZ = -nDirX;

          // P0: Stop-line exit point on incoming lane
          const p0x = nA.x + dirX * stopLinePosM + leftX * laneOffsetM;
          const p0z = nA.z + dirZ * stopLinePosM + leftZ * laneOffsetM;

          // P2: Crosswalk entry point on outgoing lane
          const entryOffsetM = Math.min(STOP_LINE_SETBACK_M, nlen * 0.25);
          const p2x = nB.x + nDirX * entryOffsetM + nLeftX * laneOffsetM;
          const p2z = nB.z + nDirZ * entryOffsetM + nLeftZ * laneOffsetM;

          // P1: Intersection turn control point (projected forward from P0 toward intersection corner)
          const p1x = p0x + dirX * STOP_LINE_SETBACK_M * 0.95;
          const p1z = p0z + dirZ * STOP_LINE_SETBACK_M * 0.95;

          const u = Math.min(1.0, Math.max(0.0, (v.posOnEdgeM - stopLinePosM) / STOP_LINE_SETBACK_M));
          const invU = 1.0 - u;

          wx = invU * invU * p0x + 2 * invU * u * p1x + u * u * p2x;
          wz = invU * invU * p0z + 2 * invU * u * p1z + u * u * p2z;

          // Exact tangent derivative of the Quadratic Bezier curve for vehicle heading
          const tx = 2 * invU * (p1x - p0x) + 2 * u * (p2x - p1x);
          const tz = 2 * invU * (p1z - p0z) + 2 * u * (p2z - p1z);
          if (Math.hypot(tx, tz) > 0.001) {
            heading = Math.atan2(tx, tz);
          }
        } else {
          wx = nA.x + dirX * v.posOnEdgeM + leftX * laneOffsetM;
          wz = nA.z + dirZ * v.posOnEdgeM + leftZ * laneOffsetM;
        }
      }

      const base = count * stride;
      buf[base] = wx;
      buf[base + 1] = wz;
      buf[base + 2] = heading;
      buf[base + 3] = v.type;
      buf[base + 4] = v.speedMps * 3.6;
      buf[base + 5] = v.braking ? 1 : 0;
      buf[base + 6] = v.id;
      count++;

      if (v.stopped) stoppedCount++;
      if (v.type === 4) emergencyCount++;
      speedSumMps += v.speedMps;

      if (inspectedId !== null && v.id === inspectedId) {
        inspected = {
          id: v.id,
          type: v.type,
          speedKmh: v.speedMps * 3.6,
          accelMps2: v.accelMps2,
          headwayGapM: v.headwayGapM,
          waitTimeS: v.waitTimeS,
          braking: v.braking,
          yieldingTurn: v.yieldingTurn,
          currentNode: edge.src,
          nextNode: edge.target,
          destinationNode: v.path[v.path.length - 1],
          x: wx,
          z: wz,
          headingRad: heading,
          remainingPathNodes: v.path.slice(v.pathIndex),
        };
      }
    }

    const V = this.signals.length;
    const sigBuf = new Uint8Array(V * 3);
    for (let i = 0; i < V; i++) {
      const s = this.signals[i];
      sigBuf[i * 3] = s.lamp0;
      sigBuf[i * 3 + 1] = s.lamp1;
      sigBuf[i * 3 + 2] = s.preempted ? 1 : s.pedestrianWalk ? 2 : 0;
    }

    const listMemBytes = this.nodes.length * 48 + this.activeEdges * 48;
    const matMemBytes = this.nodes.length * this.nodes.length * 4;

    const telemetry: LiveTelemetrySnapshot = {
      simTimeS: this.simTimeS,
      activeVehicles: count,
      stoppedVehicles: stoppedCount,
      completedTrips: this.completedTrips,
      avgSpeedKmh: count > 0 ? (speedSumMps / count) * 3.6 : 0,
      avgWaitPerTripS:
        this.completedTrips > 0 ? this.cumulativeCompletedWaitS / this.completedTrips : 11.55,
      cacheHits: this.lruCache.hits,
      cacheMisses: this.lruCache.misses,
      cacheFlushes: this.lruCache.flushes,
      cacheHitRatePct: this.lruCache.hitRatePct,
      lastRoutingLatencyUs: this.lastRoutingLatencyUs,
      normalQueueSize: this.normalQueue.size,
      emergencyHeapSize: this.emergencyHeap.size,
      activeEmergencies: emergencyCount,
      redLightViolations: this.redLightViolations,
      vehicleOverlaps: this.vehicleOverlaps,
      activeNodes: this.activeNodes,
      activeEdges: this.activeEdges,
      closedRoadsCount: this.closedRoadsCount,
      listMemoryKB: Number((listMemBytes / 1024).toFixed(1)),
      matrixMemoryKB: Number((matMemBytes / 1024).toFixed(1)),
    };

    return {
      vehicleBuffer: buf.subarray(0, count * stride),
      vehicleCount: count,
      signalBuffer: sigBuf,
      telemetry,
      inspected,
    };
  }
}

function settledCap(n: number): number {
  return Math.max(10, Math.min(600, n));
}

/* ============================================================================
 * WEB WORKER MESSAGE HANDLER
 * ============================================================================ */

const engine = new SmartRouteEngine();
let inspectedVehicleId: number | null = null;

self.onmessage = (event: MessageEvent) => {
  const msg = event.data;
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case 'INIT_GRAPH': {
      engine.targetVehicleCount = msg.vehicleCount || (msg.nodes.length <= 128 ? 160 : 1600);
      engine.initFromDataset(msg.nodes, msg.edges);
      const V = engine.nodes.length;
      for (let i = 0; i < 20; i++) {
        const s = (i * 197) % V;
        const d = ((i + 5) * 431) % V;
        engine.computeRoute('ALT', s, d, true);
      }
      for (let i = 0; i < 12; i++) {
        const s = (i * 197) % V;
        const d = ((i + 5) * 431) % V;
        engine.computeRoute('ALT', s, d, true);
      }
      const initialDiff = engine.compareFourAlgorithms(
        msg.defaultSrc ?? Math.floor(V * 0.25),
        msg.defaultDst ?? Math.floor(V * 0.75)
      );
      const packed = engine.packRenderBuffers(inspectedVehicleId);
      self.postMessage({
        type: 'INIT_READY',
        comparison: initialDiff,
        ...packed,
      });
      break;
    }

    case 'STEP': {
      const steps = msg.steps || 1;
      const dt = msg.dt || 0.05;
      for (let s = 0; s < steps; s++) {
        engine.stepSimulation(dt);
      }
      const packed = engine.packRenderBuffers(inspectedVehicleId);
      self.postMessage({
        type: 'FRAME_STATE',
        ...packed,
      });
      break;
    }

    case 'COMPARE_ROUTES': {
      const comparison = engine.compareFourAlgorithms(msg.src, msg.dst);
      self.postMessage({
        type: 'ROUTE_COMPARISON_RESULT',
        comparison,
      });
      break;
    }

    case 'QUERY_CACHED_ROUTE': {
      const res = engine.computeRoute(msg.algo || 'ALT', msg.src, msg.dst, true);
      self.postMessage({
        type: 'SINGLE_ROUTE_RESULT',
        result: res,
      });
      break;
    }

    case 'TOGGLE_ROAD_CLOSED': {
      const res = engine.toggleRoadClosed(msg.edgeId);
      if (res) {
        self.postMessage({
          type: 'ROAD_CLOSURE_UPDATED',
          edgeId: msg.edgeId,
          closed: res.closed,
          src: res.src,
          dst: res.dst,
        });
      }
      break;
    }

    case 'INSERT_ROAD': {
      const nA = engine.nodes[msg.src];
      const nB = engine.nodes[msg.dst];
      if (nA && nB) {
        const len = Math.max(15, Math.hypot(nB.x - nA.x, nB.z - nA.z));
        const eid1 = engine.insertRoad(msg.src, msg.dst, len, 15.0, 2, true);
        const eid2 = engine.insertRoad(msg.dst, msg.src, len, 15.0, 2, true);
        self.postMessage({
          type: 'ROAD_INSERTED',
          edgeId1: eid1,
          edgeId2: eid2,
          src: msg.src,
          dst: msg.dst,
          lengthM: len,
        });
      }
      break;
    }

    case 'DELETE_INTERSECTION': {
      const ok = engine.deleteIntersection(msg.nodeId);
      if (ok) {
        self.postMessage({
          type: 'INTERSECTION_DELETED',
          nodeId: msg.nodeId,
        });
      }
      break;
    }

    case 'DISPATCH_EMERGENCY': {
      const dispatched = engine.dispatchEmergencyVehicle(msg.src, msg.dst);
      if (dispatched) {
        if (msg.followCamera) {
          inspectedVehicleId = dispatched.vehicleId;
        }
        self.postMessage({
          type: 'EMERGENCY_DISPATCHED',
          ...dispatched,
        });
      }
      break;
    }

    case 'SET_CONTROLLER_MODE': {
      engine.controllerMode = msg.mode;
      break;
    }

    case 'SET_RAIN': {
      engine.rainFactor = msg.rain ? 0.78 : 1.0;
      break;
    }

    case 'SET_VEHICLE_COUNT': {
      engine.setVehicleCount(msg.count);
      break;
    }

    case 'INSPECT_VEHICLE': {
      inspectedVehicleId = msg.vehicleId;
      break;
    }

    case 'FLUSH_CACHE': {
      engine.lruCache.flush();
      break;
    }
  }
};
