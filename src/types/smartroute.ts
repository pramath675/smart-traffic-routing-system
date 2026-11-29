/**
 * SmartRoute Web Worker Engine & Data Types (/src/types/smartroute.ts)
 */

export type RoutingAlgorithmId = 'DIJKSTRA' | 'ASTAR' | 'GREEDY' | 'ALT';
export type SignalControllerMode = 'ADAPTIVE' | 'FIXED_TIME';
export type CameraMode = 'ORBIT' | 'DRIVE_THROUGH' | 'CINEMATIC';
export type TimeOfDay = 'DAY' | 'NIGHT';
export type WeatherMode = 'CLEAR' | 'RAIN';
export type InteractionTool = 'ROUTE_QUERY' | 'ROAD_CLOSURE' | 'ADD_ROAD' | 'DELETE_INTERSECTION' | 'INSPECT_VEHICLE';

export interface RoadNode {
  id: number;
  osmId: number;
  lat: number;
  lon: number;
  x: number;
  z: number;
  active: boolean;
  label?: string;
}

export interface RoadEdge {
  id: number;
  src: number;
  dst: number;
  lengthM: number;
  speedMps: number;
  baseWeight: number;
  liveWeight: number;
  lanes: number;
  closed: boolean;
  congestionRatio: number;
}

export interface SingleAlgorithmRouteResult {
  algorithm: RoutingAlgorithmId;
  found: boolean;
  totalCostS: number;
  totalDistanceM: number;
  path: number[];
  nodesVisited: number;
  heapOps: number;
  elapsedUs: number;
  fromCache: boolean;
  optimalityRatio: number;
}

export interface FourWayRouteComparison {
  src: number;
  dst: number;
  srcLabel: string;
  dstLabel: string;
  dijkstra: SingleAlgorithmRouteResult;
  astar: SingleAlgorithmRouteResult;
  greedy: SingleAlgorithmRouteResult;
  alt: SingleAlgorithmRouteResult;
  bfsReachableCount: number;
  dfsReachableCount: number;
  bfsTimeUs: number;
  dfsTimeUs: number;
  matrixDijkstraTimeUs: number;
}

export interface LiveTelemetrySnapshot {
  simTimeS: number;
  activeVehicles: number;
  stoppedVehicles: number;
  completedTrips: number;
  avgSpeedKmh: number;
  avgWaitPerTripS: number;
  cacheHits: number;
  cacheMisses: number;
  cacheFlushes: number;
  cacheHitRatePct: number;
  lastRoutingLatencyUs: number;
  normalQueueSize: number;
  emergencyHeapSize: number;
  activeEmergencies: number;
  redLightViolations: number;
  vehicleOverlaps: number;
  activeNodes: number;
  activeEdges: number;
  closedRoadsCount: number;
  listMemoryKB: number;
  matrixMemoryKB: number;
}

export interface TimeSeriesPoint {
  timeS: number;
  avgSpeedKmh: number;
  avgWaitS: number;
  stoppedVehicles: number;
  cacheHitRatePct: number;
}

export interface InspectedVehicleTelemetry {
  id: number;
  type: number; // 0=CAR, 1=SUV, 2=BUS, 3=TRUCK, 4=EMERGENCY
  speedKmh: number;
  accelMps2: number;
  headwayGapM: number;
  waitTimeS: number;
  braking: boolean;
  yieldingTurn: boolean;
  currentNode: number;
  nextNode: number;
  destinationNode: number;
  x: number;
  z: number;
  headingRad: number;
  remainingPathNodes: number[];
}

export interface MeasuredBenchmarkData {
  routingAlgorithms: Array<{
    algorithm: string;
    queries: number;
    avgTimeUs: number;
    p95TimeUs: number;
    maxTimeUs: number;
    avgNodesVisited: number;
    avgHeapOps: number;
    optimalMatchPct: number;
    avgOptimalityRatio: number;
  }>;
  listVsMatrix: Array<{
    nodes: number;
    edges: number;
    density: number;
    listMemKb: number;
    matrixMemKb: number;
    listLookupNs: number;
    matrixLookupNs: number;
    listBfsUs: number;
    matrixBfsUs: number;
    listDfsUs: number;
    matrixDfsUs: number;
    listDijkstraUs: number;
    matrixDijkstraUs: number;
  }>;
  scalability250k: Array<{
    nodes: number;
    edges: number;
    listMemMb: number;
    matrixTheoreticalMemMb: number;
    bfsMs: number;
    dijkstraMs: number;
    astarMs: number;
  }>;
  signalAbSimulation: Array<{
    simTimeS: number;
    fixedAvgWaitS: number;
    adaptiveAvgWaitS: number;
    fixedAvgSpeedKmh: number;
    adaptiveAvgSpeedKmh: number;
    fixedCompletedTrips: number;
    adaptiveCompletedTrips: number;
    fixedViolations: number;
    adaptiveViolations: number;
    fixedOverlaps: number;
    adaptiveOverlaps: number;
  }>;
}
