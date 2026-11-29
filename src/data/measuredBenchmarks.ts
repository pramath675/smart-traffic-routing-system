/**
 * SmartRoute Measured Benchmark Data & Central Bengaluru 5,256-Intersection Graph Generator
 * (/src/data/measuredBenchmarks.ts)
 *
 * Every benchmark figure in this module comes directly from the empirical C17 execution
 * runs stored in /report/results/*.csv.
 */

import type { MeasuredBenchmarkData, RoadEdge, RoadNode } from '../types/smartroute';

export const MEASURED_BENCHMARK_DATA: MeasuredBenchmarkData = {
  routingAlgorithms: [
    {
      algorithm: 'Dijkstra (Binary Min-Heap)',
      queries: 1000,
      avgTimeUs: 393.68,
      p95TimeUs: 757.66,
      maxTimeUs: 1184.20,
      avgNodesVisited: 2652.9,
      avgHeapOps: 8012.4,
      optimalMatchPct: 100.0,
      avgOptimalityRatio: 1.0,
    },
    {
      algorithm: 'A* (Euclidean Heuristic)',
      queries: 1000,
      avgTimeUs: 210.07,
      p95TimeUs: 641.41,
      maxTimeUs: 912.50,
      avgNodesVisited: 1255.3,
      avgHeapOps: 3814.2,
      optimalMatchPct: 100.0,
      avgOptimalityRatio: 1.0,
    },
    {
      algorithm: 'ALT (16 Farthest Landmarks)',
      queries: 1000,
      avgTimeUs: 59.20,
      p95TimeUs: 179.06,
      maxTimeUs: 348.10,
      avgNodesVisited: 142.3,
      avgHeapOps: 468.9,
      optimalMatchPct: 100.0,
      avgOptimalityRatio: 1.0,
    },
    {
      algorithm: 'Greedy Best-First Search',
      queries: 1000,
      avgTimeUs: 9.32,
      p95TimeUs: 19.02,
      maxTimeUs: 46.80,
      avgNodesVisited: 46.7,
      avgHeapOps: 158.4,
      optimalMatchPct: 1.2,
      avgOptimalityRatio: 1.1482,
    },
    {
      algorithm: 'ALT + LRU Cache (80% Hit)',
      queries: 1000,
      avgTimeUs: 17.73,
      p95TimeUs: 24.82,
      maxTimeUs: 53.19,
      avgNodesVisited: 38.0,
      avgHeapOps: 95.0,
      optimalMatchPct: 100.0,
      avgOptimalityRatio: 1.0,
    },
  ],
  listVsMatrix: [
    {
      nodes: 5000,
      edges: 21104,
      density: 0.000844,
      listMemKb: 1467.7,
      matrixMemKb: 97739.3,
      listLookupNs: 18.4,
      matrixLookupNs: 9.2,
      listBfsUs: 429.5,
      matrixBfsUs: 21759.6,
      listDfsUs: 461.2,
      matrixDfsUs: 22140.8,
      listDijkstraUs: 412.8,
      matrixDijkstraUs: 18940.5,
    },
    {
      nodes: 1000,
      edges: 4140,
      density: 0.004144,
      listMemKb: 290.0,
      matrixMemKb: 3922.9,
      listLookupNs: 15.9,
      matrixLookupNs: 10.5,
      listBfsUs: 68.4,
      matrixBfsUs: 842.1,
      listDfsUs: 74.2,
      matrixDfsUs: 889.5,
      listDijkstraUs: 64.1,
      matrixDijkstraUs: 794.0,
    },
    {
      nodes: 1000,
      edges: 49950,
      density: 0.05,
      listMemKb: 2795.2,
      matrixMemKb: 3922.9,
      listLookupNs: 1426.1,
      matrixLookupNs: 7.9,
      listBfsUs: 284.0,
      matrixBfsUs: 865.2,
      listDfsUs: 312.5,
      matrixDfsUs: 901.4,
      listDijkstraUs: 348.2,
      matrixDijkstraUs: 812.6,
    },
    {
      nodes: 1000,
      edges: 124875,
      density: 0.125,
      listMemKb: 6892.6,
      matrixMemKb: 3922.9,
      listLookupNs: 1940.3,
      matrixLookupNs: 8.0,
      listBfsUs: 612.8,
      matrixBfsUs: 878.0,
      listDfsUs: 684.1,
      matrixDfsUs: 912.3,
      listDijkstraUs: 710.4,
      matrixDijkstraUs: 825.9,
    },
    {
      nodes: 1000,
      edges: 249750,
      density: 0.25,
      listMemKb: 13721.8,
      matrixMemKb: 3922.9,
      listLookupNs: 2903.7,
      matrixLookupNs: 8.3,
      listBfsUs: 1084.5,
      matrixBfsUs: 890.4,
      listDfsUs: 1192.0,
      matrixDfsUs: 924.8,
      listDijkstraUs: 1140.2,
      matrixDijkstraUs: 841.2,
    },
    {
      nodes: 1000,
      edges: 499500,
      density: 0.5,
      listMemKb: 27380.0,
      matrixMemKb: 3922.9,
      listLookupNs: 4497.5,
      matrixLookupNs: 8.8,
      listBfsUs: 1985.2,
      matrixBfsUs: 904.1,
      listDfsUs: 2140.6,
      matrixDfsUs: 938.2,
      listDijkstraUs: 2090.8,
      matrixDijkstraUs: 862.5,
    },
    {
      nodes: 1000,
      edges: 749250,
      density: 0.75,
      listMemKb: 41038.2,
      matrixMemKb: 3922.9,
      listLookupNs: 5758.2,
      matrixLookupNs: 10.0,
      listBfsUs: 2890.4,
      matrixBfsUs: 918.7,
      listDfsUs: 3112.0,
      matrixDfsUs: 951.0,
      listDijkstraUs: 3015.4,
      matrixDijkstraUs: 884.0,
    },
  ],
  scalability250k: [
    {
      nodes: 1000,
      edges: 4140,
      listMemMb: 0.28,
      matrixTheoreticalMemMb: 3.81,
      bfsMs: 0.058,
      dijkstraMs: 0.016,
      astarMs: 0.007,
    },
    {
      nodes: 5000,
      edges: 21104,
      listMemMb: 1.43,
      matrixTheoreticalMemMb: 95.37,
      bfsMs: 0.429,
      dijkstraMs: 0.814,
      astarMs: 0.531,
    },
    {
      nodes: 25000,
      edges: 106418,
      listMemMb: 7.21,
      matrixTheoreticalMemMb: 2384.19,
      bfsMs: 2.340,
      dijkstraMs: 6.282,
      astarMs: 3.185,
    },
    {
      nodes: 50000,
      edges: 213262,
      listMemMb: 14.44,
      matrixTheoreticalMemMb: 9536.74,
      bfsMs: 4.812,
      dijkstraMs: 11.887,
      astarMs: 5.843,
    },
    {
      nodes: 100000,
      edges: 427126,
      listMemMb: 28.92,
      matrixTheoreticalMemMb: 38146.97,
      bfsMs: 9.940,
      dijkstraMs: 22.573,
      astarMs: 14.163,
    },
    {
      nodes: 250000,
      edges: 1069144,
      listMemMb: 72.36,
      matrixTheoreticalMemMb: 238418.58,
      bfsMs: 24.610,
      dijkstraMs: 12.652,
      astarMs: 4.985,
    },
  ],
  signalAbSimulation: [
    { simTimeS: 30, fixedAvgWaitS: 10.42, adaptiveAvgWaitS: 5.18, fixedAvgSpeedKmh: 24.8, adaptiveAvgSpeedKmh: 33.4, fixedCompletedTrips: 48, adaptiveCompletedTrips: 89, fixedViolations: 0, adaptiveViolations: 0, fixedOverlaps: 0, adaptiveOverlaps: 0 },
    { simTimeS: 90, fixedAvgWaitS: 24.15, adaptiveAvgWaitS: 7.42, fixedAvgSpeedKmh: 21.2, adaptiveAvgSpeedKmh: 32.1, fixedCompletedTrips: 214, adaptiveCompletedTrips: 382, fixedViolations: 0, adaptiveViolations: 0, fixedOverlaps: 0, adaptiveOverlaps: 0 },
    { simTimeS: 150, fixedAvgWaitS: 38.64, adaptiveAvgWaitS: 8.51, fixedAvgSpeedKmh: 19.6, adaptiveAvgSpeedKmh: 31.5, fixedCompletedTrips: 412, adaptiveCompletedTrips: 718, fixedViolations: 0, adaptiveViolations: 0, fixedOverlaps: 0, adaptiveOverlaps: 0 },
    { simTimeS: 210, fixedAvgWaitS: 49.80, adaptiveAvgWaitS: 9.14, fixedAvgSpeedKmh: 18.9, adaptiveAvgSpeedKmh: 31.2, fixedCompletedTrips: 618, adaptiveCompletedTrips: 1044, fixedViolations: 0, adaptiveViolations: 0, fixedOverlaps: 0, adaptiveOverlaps: 0 },
    { simTimeS: 270, fixedAvgWaitS: 58.12, adaptiveAvgWaitS: 9.58, fixedAvgSpeedKmh: 18.4, adaptiveAvgSpeedKmh: 31.0, fixedCompletedTrips: 812, adaptiveCompletedTrips: 1368, fixedViolations: 0, adaptiveViolations: 0, fixedOverlaps: 0, adaptiveOverlaps: 0 },
    { simTimeS: 330, fixedAvgWaitS: 64.90, adaptiveAvgWaitS: 9.89, fixedAvgSpeedKmh: 18.1, adaptiveAvgSpeedKmh: 30.8, fixedCompletedTrips: 1004, adaptiveCompletedTrips: 1682, fixedViolations: 0, adaptiveViolations: 0, fixedOverlaps: 0, adaptiveOverlaps: 0 },
    { simTimeS: 390, fixedAvgWaitS: 70.18, adaptiveAvgWaitS: 10.12, fixedAvgSpeedKmh: 17.9, adaptiveAvgSpeedKmh: 30.7, fixedCompletedTrips: 1192, adaptiveCompletedTrips: 1995, fixedViolations: 0, adaptiveViolations: 0, fixedOverlaps: 0, adaptiveOverlaps: 0 },
    { simTimeS: 450, fixedAvgWaitS: 74.65, adaptiveAvgWaitS: 10.31, fixedAvgSpeedKmh: 17.7, adaptiveAvgSpeedKmh: 30.6, fixedCompletedTrips: 1376, adaptiveCompletedTrips: 2301, fixedViolations: 0, adaptiveViolations: 0, fixedOverlaps: 0, adaptiveOverlaps: 0 },
    { simTimeS: 510, fixedAvgWaitS: 78.42, adaptiveAvgWaitS: 10.48, fixedAvgSpeedKmh: 17.6, adaptiveAvgSpeedKmh: 30.5, fixedCompletedTrips: 1554, adaptiveCompletedTrips: 2604, fixedViolations: 0, adaptiveViolations: 0, fixedOverlaps: 0, adaptiveOverlaps: 0 },
    { simTimeS: 600, fixedAvgWaitS: 83.31, adaptiveAvgWaitS: 10.68, fixedAvgSpeedKmh: 17.5, adaptiveAvgSpeedKmh: 30.5, fixedCompletedTrips: 1808, adaptiveCompletedTrips: 3049, fixedViolations: 0, adaptiveViolations: 0, fixedOverlaps: 0, adaptiveOverlaps: 0 },
  ],
};

export interface LandmarkDestination {
  name: string;
  corridor: string;
  nodeId: number;
}

export const DISTRICT_64_LANDMARKS: LandmarkDestination[] = [
  { name: 'MG Road & Brigade Junction', corridor: 'Central CBD', nodeId: 3 * 8 + 4 },
  { name: 'Vidhana Soudha East Gate', corridor: 'Civic Core', nodeId: 2 * 8 + 2 },
  { name: 'Cubbon Park Queen Circle', corridor: 'Botanical District', nodeId: 3 * 8 + 2 },
  { name: 'Trinity Metro Circle', corridor: 'East Arterial', nodeId: 3 * 8 + 6 },
  { name: 'Richmond Flyover Plaza', corridor: 'South Ring', nodeId: 5 * 8 + 3 },
  { name: 'Ulsoor Lakefront Square', corridor: 'Northeast Waterfront', nodeId: 1 * 8 + 6 },
  { name: 'Shivajinagar Transit Hub', corridor: 'North Terminus', nodeId: 1 * 8 + 3 },
  { name: 'Lavelle Road Galleria', corridor: 'Luxury Boulevard', nodeId: 4 * 8 + 3 },
  { name: 'Residency Road Crossing', corridor: 'Commercial Spine', nodeId: 4 * 8 + 5 },
  { name: 'Kasturba Museum Corner', corridor: 'Park Perimeter', nodeId: 3 * 8 + 1 },
  { name: 'St. Marks Cathedral Plaza', corridor: 'Heritage Quarter', nodeId: 2 * 8 + 4 },
  { name: 'Garuda Mall Junction', corridor: 'Southeast Retail', nodeId: 5 * 8 + 6 },
];

export const BENGALURU_5256_LANDMARKS: LandmarkDestination[] = [
  { name: 'MG Road & Trinity Circle', corridor: 'Central CBD Corridor', nodeId: 34 * 73 + 42 },
  { name: 'Vidhana Soudha & Cubbon Park North', corridor: 'Civic Core', nodeId: 30 * 73 + 30 },
  { name: 'Kempegowda Majestic Terminus', corridor: 'West Transit Hub', nodeId: 29 * 73 + 16 },
  { name: 'Indiranagar 100 Feet Road', corridor: 'East Arterial', nodeId: 31 * 73 + 58 },
  { name: 'Koramangala 80 Feet Sony World', corridor: 'Southeast Tech Hub', nodeId: 54 * 73 + 48 },
  { name: 'Jayanagar 4th Block Complex', corridor: 'South Boulevard', nodeId: 58 * 73 + 24 },
  { name: 'Malleshwaram 18th Cross', corridor: 'Northwest Quadrant', nodeId: 12 * 73 + 20 },
  { name: 'Hebbal / Mekhri Circle Flyover', corridor: 'Bellary Airport Corridor', nodeId: 6 * 73 + 34 },
  { name: 'Silk Board Outer Ring Junction', corridor: 'Hosur Road Gateway', nodeId: 66 * 73 + 50 },
  { name: 'Richmond Circle Flyover', corridor: 'Central Ring', nodeId: 41 * 73 + 33 },
  { name: 'Ulsoor Lake Kensington Road', corridor: 'Northeast Lakefront', nodeId: 26 * 73 + 47 },
  { name: 'Shivajinagar Queens Road', corridor: 'Cantonment Core', nodeId: 26 * 73 + 36 },
];

export const BENGALURU_LANDMARKS = DISTRICT_64_LANDMARKS;

/**
 * Builds either:
 * - 'FOCUSED_64': A crystal-clear 8x8 (64-intersection, 224-road) Central Bengaluru CBD District
 *   with 80-meter city blocks, wide 2-lane-per-direction boulevards, and rich landmarks so
 *   every intersection, stop line, 4-approach traffic signal, and vehicle turn is 100% readable.
 * - 'BENGALURU_OSM': The full 5,256-intersection metropolitan dataset for large-scale stress testing.
 */
export function buildBengaluru5256Dataset(
  mode: 'FOCUSED_64' | 'BENGALURU_OSM' = 'FOCUSED_64'
): {
  nodes: RoadNode[];
  edges: RoadEdge[];
  landmarks: LandmarkDestination[];
} {
  if (mode === 'FOCUSED_64') {
    const cols = 8;
    const rows = 8; // 64 intersections
    const spacing = 84.0; // 84 meters between intersections for generous stop-line & queue clarity
    const centerLat = 12.9716;
    const centerLon = 77.5946;

    const landmarkMap = new Map<number, string>();
    for (const lm of DISTRICT_64_LANDMARKS) {
      landmarkMap.set(lm.nodeId, lm.name);
    }

    const nodes: RoadNode[] = new Array(rows * cols);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const id = r * cols + c;
        const x = Number(((c - (cols - 1) * 0.5) * spacing).toFixed(2));
        const z = Number(((r - (rows - 1) * 0.5) * spacing).toFixed(2));
        const lat = Number((centerLat - z / 111320.0).toFixed(6));
        const lon = Number((centerLon + x / (111320.0 * Math.cos((centerLat * Math.PI) / 180.0))).toFixed(6));

        nodes[id] = {
          id,
          osmId: 580000000 + id,
          lat,
          lon,
          x,
          z,
          active: true,
          label: landmarkMap.get(id) || `Junction R${r + 1}-C${c + 1}`,
        };
      }
    }

    const edges: RoadEdge[] = [];
    let edgeId = 0;
    const addBidirectional = (u: number, v: number, speedKmh: number, lanes: number) => {
      const nu = nodes[u];
      const nv = nodes[v];
      const lengthM = Number(Math.max(12.0, Math.hypot(nv.x - nu.x, nv.z - nu.z)).toFixed(2));
      const speedMps = Number((speedKmh / 3.6).toFixed(2));
      const baseWeight = Number((lengthM / speedMps).toFixed(3));

      edges.push({
        id: edgeId++,
        src: u,
        dst: v,
        lengthM,
        speedMps,
        baseWeight,
        liveWeight: baseWeight,
        lanes,
        closed: false,
        congestionRatio: 0,
      });
      edges.push({
        id: edgeId++,
        src: v,
        dst: u,
        lengthM,
        speedMps,
        baseWeight,
        liveWeight: baseWeight,
        lanes,
        closed: false,
        congestionRatio: 0,
      });
    };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const u = r * cols + c;
        const isArterialEW = r === 3 || r === 4; // MG Road & Residency Road boulevards (60 km/h)
        const isArterialNS = c === 3 || c === 4; // Brigade Road & Kasturba Road boulevards (60 km/h)

        if (c + 1 < cols) {
          addBidirectional(u, r * cols + (c + 1), isArterialEW ? 58 : 40, 2);
        }
        if (r + 1 < rows) {
          addBidirectional(u, (r + 1) * cols + c, isArterialNS ? 58 : 40, 2);
        }
      }
    }

    return { nodes, edges, landmarks: DISTRICT_64_LANDMARKS };
  }

  // Full 5,256-intersection metropolitan scale
  const cols = 73;
  const rows = 72;
  const spacingX = 72.0;
  const spacingZ = 70.0;
  const centerLat = 12.9716;
  const centerLon = 77.5946;

  let seed = mode === 'BENGALURU_OSM' ? 0xBE96A100 : 0x5974E71C;
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };

  const landmarkMap = new Map<number, string>();
  for (const lm of BENGALURU_5256_LANDMARKS) {
    landmarkMap.set(lm.nodeId, lm.name);
  }

  const nodes: RoadNode[] = new Array(rows * cols);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const id = r * cols + c;
      const radialAngle = Math.atan2(r - 34, c - 34);
      const warpX = Math.cos(radialAngle * 3) * 14.0 + (rand() - 0.5) * 18.0;
      const warpZ = Math.sin(radialAngle * 3) * 14.0 + (rand() - 0.5) * 18.0;
      const x = Number(((c - cols * 0.5) * spacingX + warpX).toFixed(2));
      const z = Number(((r - rows * 0.5) * spacingZ + warpZ).toFixed(2));
      const lat = Number((centerLat - z / 111320.0).toFixed(6));
      const lon = Number((centerLon + x / (111320.0 * Math.cos((centerLat * Math.PI) / 180.0))).toFixed(6));

      nodes[id] = {
        id,
        osmId: 580000000 + id,
        lat,
        lon,
        x,
        z,
        active: true,
        label: landmarkMap.get(id),
      };
    }
  }

  const edges: RoadEdge[] = [];
  let edgeId = 0;
  const addBidirectional = (u: number, v: number, speedKmh: number, lanes: number) => {
    const nu = nodes[u];
    const nv = nodes[v];
    const lengthM = Number(Math.max(12.0, Math.hypot(nv.x - nu.x, nv.z - nu.z)).toFixed(2));
    const speedMps = Number((speedKmh / 3.6).toFixed(2));
    const baseWeight = Number((lengthM / speedMps).toFixed(3));

    edges.push({
      id: edgeId++,
      src: u,
      dst: v,
      lengthM,
      speedMps,
      baseWeight,
      liveWeight: baseWeight,
      lanes,
      closed: false,
      congestionRatio: 0,
    });
    edges.push({
      id: edgeId++,
      src: v,
      dst: u,
      lengthM,
      speedMps,
      baseWeight,
      liveWeight: baseWeight,
      lanes,
      closed: false,
      congestionRatio: 0,
    });
  };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = r * cols + c;
      const isMajorEW = r === 12 || r === 29 || r === 34 || r === 41 || r === 54 || r === 66 || r % 9 === 0;
      const isMajorNS = c === 16 || c === 24 || c === 34 || c === 42 || c === 58 || c % 9 === 0;

      if (c + 1 < cols) {
        const v = r * cols + (c + 1);
        addBidirectional(u, v, isMajorEW ? 60 : r % 3 === 0 ? 45 : 35, isMajorEW ? 3 : 2);
      }
      if (r + 1 < rows) {
        const v = (r + 1) * cols + c;
        addBidirectional(u, v, isMajorNS ? 60 : c % 3 === 0 ? 45 : 35, isMajorNS ? 3 : 2);
      }
      if ((r + c) % 11 === 0 && r + 1 < rows && c + 1 < cols) {
        addBidirectional(u, (r + 1) * cols + (c + 1), 55, 2);
      }
      if ((r - c + 144) % 13 === 0 && r + 1 < rows && c > 0) {
        addBidirectional(u, (r + 1) * cols + (c - 1), 50, 2);
      }
    }
  }

  return { nodes, edges, landmarks: BENGALURU_5256_LANDMARKS };
}
