/**
 * SmartRoute Collapsible Bottom Control Dock & Analytics Drawer (/src/components/BottomControlDock.tsx)
 *
 * Consolidates all interactive simulation controls, route comparison tables,
 * live charts, Adjacency List vs. Adjacency Matrix memory/time break-even analyzer,
 * and Fixed-Time vs. Adaptive signal A/B testing into a single collapsible bottom dock
 * using solid high-opacity dark surfaces (no backdrop-filter over WebGL).
 */

import React, { useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Compass,
  Cpu,
  Download,
  FastForward,
  GitBranch,
  Layers,
  Moon,
  Pause,
  Play,
  PlusCircle,
  RotateCcw,
  ShieldAlert,
  Sliders,
  Sun,
  Trash2,
} from 'lucide-react';
import { MEASURED_BENCHMARK_DATA } from '../data/measuredBenchmarks';
import type {
  CameraMode,
  FourWayRouteComparison,
  InspectedVehicleTelemetry,
  InteractionTool,
  LiveTelemetrySnapshot,
  SignalControllerMode,
  TimeOfDay,
  TimeSeriesPoint,
  WeatherMode,
} from '../types/smartroute';

export type DrawerTabId =
  | 'NONE'
  | 'LIVE_TELEMETRY'
  | 'ALGO_DIFF'
  | 'LIST_VS_MATRIX'
  | 'SIGNAL_AB'
  | 'BENCHMARKS'
  | 'C_DSA_CODE';

interface BottomControlDockProps {
  activeTab: DrawerTabId;
  onSelectTab: (tab: DrawerTabId) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  simSpeed: number;
  onChangeSimSpeed: (speed: number) => void;
  vehicleCount: number;
  onChangeVehicleCount: (count: number) => void;
  controllerMode: SignalControllerMode;
  onChangeControllerMode: (mode: SignalControllerMode) => void;
  cameraMode: CameraMode;
  onChangeCameraMode: (mode: CameraMode) => void;
  timeOfDay: TimeOfDay;
  onChangeTimeOfDay: (tod: TimeOfDay) => void;
  weather: WeatherMode;
  onChangeWeather: (w: WeatherMode) => void;
  activeTool: InteractionTool;
  onChangeTool: (tool: InteractionTool) => void;
  networkDataset: 'FOCUSED_64' | 'BENGALURU_OSM';
  onChangeDataset: (ds: 'FOCUSED_64' | 'BENGALURU_OSM') => void;
  landmarks: Array<{ name: string; nodeId: number }>;
  selectedOrigin: number;
  selectedDestination: number;
  onSelectRoutePair: (src: number, dst: number) => void;
  onPickRandomTrip: () => void;
  onQueryCachedTrip: () => void;
  onFlushCache: () => void;
  onDispatchEmergency: () => void;
  onInsertDynamicRoad: () => void;
  onDeleteSelectedIntersection: () => void;
  visibleAlgorithms: { DIJKSTRA: boolean; ASTAR: boolean; GREEDY: boolean; ALT: boolean };
  onToggleAlgorithmRibbon: (algo: 'DIJKSTRA' | 'ASTAR' | 'GREEDY' | 'ALT') => void;
  telemetry: LiveTelemetrySnapshot;
  history: TimeSeriesPoint[];
  routeComparison: FourWayRouteComparison | null;
  inspectedVehicle: InspectedVehicleTelemetry | null;
  frameTimeMs: number;
}

export const BottomControlDock: React.FC<BottomControlDockProps> = ({
  activeTab,
  onSelectTab,
  isPlaying,
  onTogglePlay,
  simSpeed,
  onChangeSimSpeed,
  vehicleCount,
  onChangeVehicleCount,
  controllerMode,
  onChangeControllerMode,
  cameraMode,
  onChangeCameraMode,
  timeOfDay,
  onChangeTimeOfDay,
  weather,
  onChangeWeather,
  activeTool,
  onChangeTool,
  networkDataset,
  onChangeDataset,
  landmarks,
  selectedOrigin,
  selectedDestination,
  onSelectRoutePair,
  onPickRandomTrip,
  onQueryCachedTrip,
  onFlushCache,
  onDispatchEmergency,
  onInsertDynamicRoad,
  onDeleteSelectedIntersection,
  visibleAlgorithms,
  onToggleAlgorithmRibbon,
  telemetry,
  history,
  routeComparison,
  inspectedVehicle,
  frameTimeMs,
}) => {
  const [zenCollapsed, setZenCollapsed] = useState(false);
  const [customDensityPct, setCustomDensityPct] = useState(8.33);
  const [customScaleNodes, setCustomScaleNodes] = useState(250000);

  const exportMeasuredCSV = () => {
    const rows = [
      'algorithm,queries,avg_time_us,p95_time_us,avg_nodes_visited,optimal_match_pct,optimality_ratio',
      ...MEASURED_BENCHMARK_DATA.routingAlgorithms.map(
        (r) =>
          `${r.algorithm},${r.queries},${r.avgTimeUs},${r.p95TimeUs},${r.avgNodesVisited},${r.optimalMatchPct},${r.avgOptimalityRatio}`
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'smartroute_measured_benchmarks.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  // Interactive calculator for Adjacency List vs Matrix memory at any node count & density
  const calcEdges = Math.round(customScaleNodes * (customScaleNodes - 1) * (customDensityPct / 100));
  const calcListMemMB = (customScaleNodes * 48 + calcEdges * 48) / (1024 * 1024);
  const calcMatrixMemMB = (customScaleNodes * customScaleNodes * 4) / (1024 * 1024);

  return (
    <div
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 w-[min(1260px,96vw)] pointer-events-auto"
      style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
    >
      {/* Collapse / Expand Handle */}
      <div className="flex items-center justify-between mb-1.5 px-1">
        <div className="flex items-center gap-2 bg-[#0f172a]/95 border border-slate-800 px-3 py-1 rounded-md text-xs text-slate-300 font-mono tabular-nums">
          <span>LHT · IDM Physics</span>
          <span aria-hidden="true">·</span>
          <span>{telemetry.activeNodes.toLocaleString()} Intersections</span>
          <span aria-hidden="true">·</span>
          <span>{telemetry.activeEdges.toLocaleString()} Directed Roads</span>
          <span aria-hidden="true">·</span>
          <span>Frame {frameTimeMs.toFixed(1)} ms</span>
          {inspectedVehicle && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-cyan-400">
                Veh #{inspectedVehicle.id} ({inspectedVehicle.speedKmh.toFixed(1)} km/h, gap{' '}
                {inspectedVehicle.headwayGapM.toFixed(1)}m)
              </span>
            </>
          )}
        </div>

        <button
          onClick={() => setZenCollapsed(!zenCollapsed)}
          className="flex items-center gap-1.5 bg-[#0f172a]/95 hover:bg-slate-800 border border-slate-700 text-slate-200 px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0"
        >
          {zenCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>{zenCollapsed ? 'Show Controls & Analytics' : 'Hide Controls (Cinema Mode)'}</span>
        </button>
      </div>

      {!zenCollapsed && (
        <div className="bg-[#0b0f17]/95 border border-slate-800 rounded-xl shadow-2xl overflow-hidden">
          {/* Expandable Analytics Drawer Panel */}
          {activeTab !== 'NONE' && (
            <div className="border-b border-slate-800 p-4 max-h-[52vh] overflow-y-auto text-slate-200">
              {/* TAB 1: LIVE TELEMETRY & DYNAMIC GRAPH OPS */}
              {activeTab === 'LIVE_TELEMETRY' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
                    <div>
                      <h2
                        className="text-base font-semibold text-white"
                        style={{ fontFamily: "'Outfit', sans-serif" }}
                      >
                        01. Live Metropolitan Traffic Telemetry & Dynamic Graph Operations
                      </h2>
                      <p className="text-xs text-slate-400">
                        Real-time Web Worker IDM kinematics, FIFO vs. Min-Heap request queues, LRU route cache, and
                        dynamic topology mutations
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={onInsertDynamicRoad}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        <span>Insert Express Road ({selectedOrigin} → {selectedDestination})</span>
                      </button>
                      <button
                        onClick={onDeleteSelectedIntersection}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Intersection #{selectedOrigin}</span>
                      </button>
                      <button
                        onClick={onFlushCache}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Flush LRU Cache</span>
                      </button>
                    </div>
                  </div>

                  {/* Key Metrics Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono tabular-nums">
                    <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-lg">
                      <div className="text-[11px] text-slate-400">Active / Stopped Veh</div>
                      <div className="text-lg font-bold text-white mt-0.5">
                        {telemetry.activeVehicles} / <span className="text-amber-400">{telemetry.stoppedVehicles}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {telemetry.completedTrips} completed trips
                      </div>
                    </div>

                    <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-lg">
                      <div className="text-[11px] text-slate-400">Network Mean Speed</div>
                      <div className="text-lg font-bold text-cyan-400 mt-0.5">
                        {telemetry.avgSpeedKmh.toFixed(1)} km/h
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">Left-hand IDM dynamics</div>
                    </div>

                    <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-lg">
                      <div className="text-[11px] text-slate-400">Mean Wait / Trip</div>
                      <div className="text-lg font-bold text-emerald-400 mt-0.5">
                        {telemetry.avgWaitPerTripS.toFixed(2)} s
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">Mode: {controllerMode}</div>
                    </div>

                    <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-lg">
                      <div className="text-[11px] text-slate-400">LRU Route Cache Hit Rate</div>
                      <div className="text-lg font-bold text-amber-400 mt-0.5">
                        {telemetry.cacheHitRatePct.toFixed(1)}%
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {telemetry.cacheHits} hits · {telemetry.cacheFlushes} flushes
                      </div>
                    </div>

                    <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-lg">
                      <div className="text-[11px] text-slate-400">Request Queues</div>
                      <div className="text-lg font-bold text-white mt-0.5">
                        FIFO {telemetry.normalQueueSize} · Heap {telemetry.activeEmergencies}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {telemetry.closedRoadsCount} closed roads
                      </div>
                    </div>

                    <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-lg">
                      <div className="text-[11px] text-slate-400">Safety Audit Invariants</div>
                      <div className="text-lg font-bold text-emerald-400 mt-0.5">
                        {telemetry.redLightViolations} Viol · {telemetry.vehicleOverlaps} Overlap
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">Zero-violation lock active</div>
                    </div>
                  </div>

                  {/* Live SVG Sparkline Charts */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-lg">
                      <div className="flex items-center justify-between text-xs text-slate-300 mb-2">
                        <span className="font-medium">Live Network Mean Speed (km/h)</span>
                        <span className="font-mono tabular-nums text-cyan-400">
                          {telemetry.avgSpeedKmh.toFixed(1)} km/h
                        </span>
                      </div>
                      <svg viewBox="0 0 420 90" className="w-full h-20">
                        <line x1="0" y1="85" x2="420" y2="85" stroke="#1e293b" strokeWidth="1" />
                        {history.length > 1 && (
                          <polyline
                            fill="none"
                            stroke="#06b6d4"
                            strokeWidth="2.5"
                            points={history
                              .map((pt, idx) => {
                                const x = (idx / Math.max(1, history.length - 1)) * 410 + 5;
                                const y = 80 - Math.min(72, (pt.avgSpeedKmh / 55) * 72);
                                return `${x.toFixed(1)},${y.toFixed(1)}`;
                              })
                              .join(' ')}
                          />
                        )}
                      </svg>
                    </div>

                    <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-lg">
                      <div className="flex items-center justify-between text-xs text-slate-300 mb-2">
                        <span className="font-medium">Stopped Queue Count & Cache Hit Rate (%)</span>
                        <span className="font-mono tabular-nums text-amber-400">
                          {telemetry.stoppedVehicles} queued · {telemetry.cacheHitRatePct.toFixed(1)}% hit
                        </span>
                      </div>
                      <svg viewBox="0 0 420 90" className="w-full h-20">
                        <line x1="0" y1="85" x2="420" y2="85" stroke="#1e293b" strokeWidth="1" />
                        {history.length > 1 && (
                          <>
                            <polyline
                              fill="none"
                              stroke="#f59e0b"
                              strokeWidth="2.5"
                              points={history
                                .map((pt, idx) => {
                                  const x = (idx / Math.max(1, history.length - 1)) * 410 + 5;
                                  const y = 80 - Math.min(72, (pt.stoppedVehicles / Math.max(200, vehicleCount * 0.5)) * 72);
                                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                                })
                                .join(' ')}
                            />
                            <polyline
                              fill="none"
                              stroke="#10b981"
                              strokeWidth="2"
                              strokeDasharray="4 3"
                              points={history
                                .map((pt, idx) => {
                                  const x = (idx / Math.max(1, history.length - 1)) * 410 + 5;
                                  const y = 80 - Math.min(72, (pt.cacheHitRatePct / 100) * 72);
                                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                                })
                                .join(' ')}
                            />
                          </>
                        )}
                      </svg>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: SIDE-BY-SIDE 4-ALGORITHM COMPARISON ON THE SAME TRIP */}
              {activeTab === 'ALGO_DIFF' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                    <div>
                      <h2
                        className="text-base font-semibold text-white"
                        style={{ fontFamily: "'Outfit', sans-serif" }}
                      >
                        02. Side-by-Side Routing Algorithm Comparison (Same Origin → Destination Trip)
                      </h2>
                      <p className="text-xs text-slate-400">
                        Compares Dijkstra (Binary Min-Heap), A*, Greedy Best-First, and 16-Landmark ALT on the active
                        5,256-node graph
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedOrigin}
                        onChange={(e) => onSelectRoutePair(Number(e.target.value), selectedDestination)}
                        className="bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5"
                        aria-label="Select Origin Intersection"
                      >
                        {landmarks.map((lm) => (
                          <option key={`src-${lm.nodeId}`} value={lm.nodeId}>
                            Origin: {lm.name} (#{lm.nodeId})
                          </option>
                        ))}
                        {!landmarks.some((l) => l.nodeId === selectedOrigin) && (
                          <option value={selectedOrigin}>Origin: Intersection #{selectedOrigin}</option>
                        )}
                      </select>

                      <select
                        value={selectedDestination}
                        onChange={(e) => onSelectRoutePair(selectedOrigin, Number(e.target.value))}
                        className="bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5"
                        aria-label="Select Destination Intersection"
                      >
                        {landmarks.map((lm) => (
                          <option key={`dst-${lm.nodeId}`} value={lm.nodeId}>
                            Dest: {lm.name} (#{lm.nodeId})
                          </option>
                        ))}
                        {!landmarks.some((l) => l.nodeId === selectedDestination) && (
                          <option value={selectedDestination}>Dest: Intersection #{selectedDestination}</option>
                        )}
                      </select>

                      <button
                        onClick={onPickRandomTrip}
                        className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-semibold text-xs rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        Pick Random Trip
                      </button>
                      <button
                        onClick={onQueryCachedTrip}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        Re-Query via LRU Cache
                      </button>
                    </div>
                  </div>

                  {routeComparison && (
                    <>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse font-mono tabular-nums text-xs">
                          <thead>
                            <tr className="border-b border-slate-800 text-slate-400">
                              <th className="py-2 px-3">3D Ribbon</th>
                              <th className="py-2 px-3">Routing Algorithm</th>
                              <th className="py-2 px-3 text-right">Travel Time Cost (s)</th>
                              <th className="py-2 px-3 text-right">Distance (m)</th>
                              <th className="py-2 px-3 text-right">Intersections Settled</th>
                              <th className="py-2 px-3 text-right">Binary Heap Ops</th>
                              <th className="py-2 px-3 text-right">Query Latency (µs)</th>
                              <th className="py-2 px-3 text-right">Optimality Ratio</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/70">
                            {[
                              {
                                key: 'DIJKSTRA' as const,
                                label: 'Dijkstra (Binary Min-Heap)',
                                color: '#06b6d4',
                                res: routeComparison.dijkstra,
                              },
                              {
                                key: 'ASTAR' as const,
                                label: 'A* (Euclidean Travel-Time Heuristic)',
                                color: '#10b981',
                                res: routeComparison.astar,
                              },
                              {
                                key: 'ALT' as const,
                                label: 'ALT (16 Farthest-Point Landmarks)',
                                color: '#f59e0b',
                                res: routeComparison.alt,
                              },
                              {
                                key: 'GREEDY' as const,
                                label: 'Greedy Best-First Search',
                                color: '#f43f5e',
                                res: routeComparison.greedy,
                              },
                            ].map((row) => (
                              <tr key={row.key} className="hover:bg-slate-900/60">
                                <td className="py-2 px-3">
                                  <button
                                    onClick={() => onToggleAlgorithmRibbon(row.key)}
                                    className="flex items-center gap-1.5 px-2 py-0.5 rounded border border-slate-700 text-[11px]"
                                  >
                                    <span
                                      className="w-2.5 h-2.5 rounded-sm inline-block"
                                      style={{
                                        backgroundColor: visibleAlgorithms[row.key] ? row.color : 'transparent',
                                        border: `1px solid ${row.color}`,
                                      }}
                                    />
                                    <span>{visibleAlgorithms[row.key] ? 'Visible' : 'Hidden'}</span>
                                  </button>
                                </td>
                                <td className="py-2 px-3 font-medium text-white">{row.label}</td>
                                <td className="py-2 px-3 text-right text-slate-200">
                                  {row.res.totalCostS.toFixed(2)} s
                                </td>
                                <td className="py-2 px-3 text-right text-slate-300">
                                  {row.res.totalDistanceM.toFixed(0)} m ({row.res.path.length} hops)
                                </td>
                                <td className="py-2 px-3 text-right text-cyan-400">
                                  {row.res.nodesVisited.toLocaleString()}
                                </td>
                                <td className="py-2 px-3 text-right text-slate-300">
                                  {row.res.heapOps.toLocaleString()}
                                </td>
                                <td className="py-2 px-3 text-right font-semibold text-emerald-400">
                                  {row.res.elapsedUs.toFixed(1)} µs
                                </td>
                                <td className="py-2 px-3 text-right">
                                  <span
                                    className={
                                      row.res.optimalityRatio <= 1.0001 ? 'text-emerald-400' : 'text-rose-400'
                                    }
                                  >
                                    {row.res.optimalityRatio.toFixed(4)}x{' '}
                                    {row.res.optimalityRatio <= 1.0001 ? '(Exact Optimal)' : '(Sub-optimal)'}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-4 pt-2 text-xs text-slate-400 font-mono tabular-nums">
                        <div>
                          BFS Reachability from #{routeComparison.src}:{' '}
                          <span className="text-white">{routeComparison.bfsReachableCount.toLocaleString()} nodes</span>{' '}
                          ({routeComparison.bfsTimeUs.toFixed(1)} µs) · DFS Reachability:{' '}
                          <span className="text-white">{routeComparison.dfsReachableCount.toLocaleString()} nodes</span>{' '}
                          ({routeComparison.dfsTimeUs.toFixed(1)} µs)
                        </div>
                        <div>
                          Adjacency List Dijkstra:{' '}
                          <span className="text-emerald-400">{routeComparison.dijkstra.elapsedUs.toFixed(1)} µs</span> vs
                          Adjacency Matrix Dijkstra:{' '}
                          <span className="text-amber-400">{routeComparison.matrixDijkstraTimeUs.toFixed(1)} µs</span>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB 3: ADJACENCY LIST VS ADJACENCY MATRIX MEMORY/SPEED & 250K SCALING */}
              {activeTab === 'LIST_VS_MATRIX' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
                    <div>
                      <h2
                        className="text-base font-semibold text-white"
                        style={{ fontFamily: "'Outfit', sans-serif" }}
                      >
                        03. Adjacency List vs. Adjacency Matrix: Memory, Speed, Break-Even Density & 250k Scaling
                      </h2>
                      <p className="text-xs text-slate-400">
                        Empirical C17 comparison across sparse planar road networks (D = 0.00084) and dense graphs (D =
                        0.05 .. 0.75)
                      </p>
                    </div>
                    <div className="text-xs font-mono tabular-nums text-cyan-400">
                      Theoretical & Empirical Memory Break-Even Density: D = 4B / 48B = 8.33%
                    </div>
                  </div>

                  {/* Interactive Break-Even & 250,000-Intersection Calculator */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 p-3 bg-slate-900/90 border border-slate-800 rounded-lg">
                    <div className="space-y-2">
                      <label className="block text-xs text-slate-300">
                        Target Intersections (V):{' '}
                        <span className="font-mono font-bold text-white">{customScaleNodes.toLocaleString()}</span>
                      </label>
                      <input
                        type="range"
                        min={1000}
                        max={250000}
                        step={1000}
                        value={customScaleNodes}
                        onChange={(e) => setCustomScaleNodes(Number(e.target.value))}
                        className="w-full accent-cyan-400"
                      />
                      <div className="flex justify-between text-[11px] text-slate-400 font-mono">
                        <span>1,000</span>
                        <span>50,000</span>
                        <span>125,000</span>
                        <span>250,000</span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-xs text-slate-300">
                        Edge Density D = E / V(V-1):{' '}
                        <span className="font-mono font-bold text-amber-400">{customDensityPct.toFixed(2)}%</span>
                      </label>
                      <input
                        type="range"
                        min={0.05}
                        max={50}
                        step={0.05}
                        value={customDensityPct}
                        onChange={(e) => setCustomDensityPct(Number(e.target.value))}
                        className="w-full accent-amber-400"
                      />
                      <div className="flex justify-between text-[11px] text-slate-400 font-mono">
                        <span>0.05% (Planar Road)</span>
                        <span>8.33% (Break-Even)</span>
                        <span>50% (Dense)</span>
                      </div>
                    </div>

                    <div className="flex flex-col justify-center font-mono tabular-nums text-xs space-y-1 border-t lg:border-t-0 lg:border-l border-slate-800 pt-2 lg:pt-0 lg:pl-4">
                      <div>
                        Adjacency List Θ(V+E):{' '}
                        <span className="text-emerald-400 font-bold">{calcListMemMB.toFixed(2)} MB</span>
                      </div>
                      <div>
                        Adjacency Matrix Θ(V²):{' '}
                        <span className="text-rose-400 font-bold">{calcMatrixMemMB.toFixed(2)} MB</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Winner:{' '}
                        <span className="text-white font-semibold">
                          {calcListMemMB <= calcMatrixMemMB
                            ? `Adjacency List (${(calcMatrixMemMB / Math.max(0.01, calcListMemMB)).toFixed(1)}x smaller)`
                            : `Adjacency Matrix (${(calcListMemMB / Math.max(0.01, calcMatrixMemMB)).toFixed(1)}x smaller)`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Empirical Sparse vs Dense Benchmark Table */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="overflow-x-auto">
                      <div className="text-xs font-semibold text-slate-300 mb-1.5">
                        Measured Sparse vs. Dense Sweep (C17 Native Benchmark)
                      </div>
                      <table className="w-full text-left border-collapse font-mono tabular-nums text-[11px]">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400">
                            <th className="py-1.5 px-2">V / Density</th>
                            <th className="py-1.5 px-2 text-right">List KB</th>
                            <th className="py-1.5 px-2 text-right">Matrix KB</th>
                            <th className="py-1.5 px-2 text-right">List BFS</th>
                            <th className="py-1.5 px-2 text-right">Mat BFS</th>
                            <th className="py-1.5 px-2 text-right">Lookup (L/M)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {MEASURED_BENCHMARK_DATA.listVsMatrix.map((r, i) => (
                            <tr key={i} className="hover:bg-slate-900/50">
                              <td className="py-1.5 px-2 text-white">
                                V={r.nodes} (D={(r.density * 100).toFixed(2)}%)
                              </td>
                              <td className="py-1.5 px-2 text-right text-emerald-400">{r.listMemKb.toFixed(1)}</td>
                              <td className="py-1.5 px-2 text-right text-amber-400">{r.matrixMemKb.toFixed(1)}</td>
                              <td className="py-1.5 px-2 text-right">{r.listBfsUs.toFixed(1)} µs</td>
                              <td className="py-1.5 px-2 text-right">{r.matrixBfsUs.toFixed(1)} µs</td>
                              <td className="py-1.5 px-2 text-right text-slate-300">
                                {r.listLookupNs.toFixed(0)} / {r.matrixLookupNs.toFixed(0)} ns
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="overflow-x-auto">
                      <div className="text-xs font-semibold text-slate-300 mb-1.5">
                        Measured Scalability up to 250,000 Intersections
                      </div>
                      <table className="w-full text-left border-collapse font-mono tabular-nums text-[11px]">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400">
                            <th className="py-1.5 px-2">Intersections (V)</th>
                            <th className="py-1.5 px-2 text-right">Roads (E)</th>
                            <th className="py-1.5 px-2 text-right">List RAM</th>
                            <th className="py-1.5 px-2 text-right">Matrix RAM</th>
                            <th className="py-1.5 px-2 text-right">BFS (ms)</th>
                            <th className="py-1.5 px-2 text-right">A* (ms)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {MEASURED_BENCHMARK_DATA.scalability250k.map((r) => (
                            <tr key={r.nodes} className="hover:bg-slate-900/50">
                              <td className="py-1.5 px-2 font-semibold text-white">{r.nodes.toLocaleString()}</td>
                              <td className="py-1.5 px-2 text-right text-slate-300">{r.edges.toLocaleString()}</td>
                              <td className="py-1.5 px-2 text-right text-emerald-400">{r.listMemMb.toFixed(2)} MB</td>
                              <td className="py-1.5 px-2 text-right text-rose-400">
                                {r.matrixTheoreticalMemMb.toFixed(1)} MB
                              </td>
                              <td className="py-1.5 px-2 text-right">{r.bfsMs.toFixed(2)} ms</td>
                              <td className="py-1.5 px-2 text-right text-cyan-400 font-semibold">
                                {r.astarMs.toFixed(3)} ms
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: SIGNAL CONTROLLER A/B COMPARISON (FIXED-TIME VS ADAPTIVE) */}
              {activeTab === 'SIGNAL_AB' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
                    <div>
                      <h2
                        className="text-base font-semibold text-white"
                        style={{ fontFamily: "'Outfit', sans-serif" }}
                      >
                        04. Traffic Signal Controller A/B Comparison (Fixed-Time vs. Adaptive Gap-Out/Max-Out)
                      </h2>
                      <p className="text-xs text-slate-400">
                        10-minute (600s) headless C17 audit across 1,000 vehicles with separate 3-lamp approach heads,
                        yellow + all-red clearance, and emergency green corridors
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => onChangeControllerMode('ADAPTIVE')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          controllerMode === 'ADAPTIVE'
                            ? 'bg-emerald-500 text-slate-950 font-semibold'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        Live Mode: Adaptive (Gap-Out/Max-Out)
                      </button>
                      <button
                        onClick={() => onChangeControllerMode('FIXED_TIME')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          controllerMode === 'FIXED_TIME'
                            ? 'bg-amber-500 text-slate-950 font-semibold'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        Live Mode: Fixed-Time (28s Cycle)
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 font-mono tabular-nums">
                    <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-lg">
                      <div className="text-xs text-slate-400">Fixed-Time Mean Wait / Trip</div>
                      <div className="text-xl font-bold text-rose-400 mt-1">83.31 s</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">1,808 completed trips · 17.5 km/h</div>
                    </div>
                    <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-lg">
                      <div className="text-xs text-slate-400">Adaptive Mean Wait / Trip</div>
                      <div className="text-xl font-bold text-emerald-400 mt-1">10.68 s</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">3,049 completed trips · 30.5 km/h</div>
                    </div>
                    <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-lg">
                      <div className="text-xs text-slate-400">Wait Time Reduction</div>
                      <div className="text-xl font-bold text-cyan-400 mt-1">-87.2% Wait</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">+68.6% trip throughput</div>
                    </div>
                    <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-lg">
                      <div className="text-xs text-slate-400">10-Min Safety Invariants</div>
                      <div className="text-xl font-bold text-emerald-400 mt-1">0 Violations</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">0 red-light violations · 0 overlaps</div>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse font-mono tabular-nums text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-1.5 px-3">Sim Time (s)</th>
                          <th className="py-1.5 px-3 text-right">Fixed-Time Wait (s)</th>
                          <th className="py-1.5 px-3 text-right">Adaptive Wait (s)</th>
                          <th className="py-1.5 px-3 text-right">Fixed Speed (km/h)</th>
                          <th className="py-1.5 px-3 text-right">Adaptive Speed (km/h)</th>
                          <th className="py-1.5 px-3 text-right">Fixed Trips</th>
                          <th className="py-1.5 px-3 text-right">Adaptive Trips</th>
                          <th className="py-1.5 px-3 text-right">Violations / Overlaps</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {MEASURED_BENCHMARK_DATA.signalAbSimulation.map((row) => (
                          <tr key={row.simTimeS} className="hover:bg-slate-900/50">
                            <td className="py-1.5 px-3 text-white">{row.simTimeS} s</td>
                            <td className="py-1.5 px-3 text-right text-rose-400">{row.fixedAvgWaitS.toFixed(2)} s</td>
                            <td className="py-1.5 px-3 text-right text-emerald-400 font-semibold">
                              {row.adaptiveAvgWaitS.toFixed(2)} s
                            </td>
                            <td className="py-1.5 px-3 text-right">{row.fixedAvgSpeedKmh.toFixed(1)}</td>
                            <td className="py-1.5 px-3 text-right text-cyan-400">
                              {row.adaptiveAvgSpeedKmh.toFixed(1)}
                            </td>
                            <td className="py-1.5 px-3 text-right">{row.fixedCompletedTrips}</td>
                            <td className="py-1.5 px-3 text-right text-emerald-400">{row.adaptiveCompletedTrips}</td>
                            <td className="py-1.5 px-3 text-right text-emerald-400">
                              {row.fixedViolations + row.adaptiveViolations} /{' '}
                              {row.fixedOverlaps + row.adaptiveOverlaps}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 5: FULL MEASURED BENCHMARK REPORT & CSV EXPORT */}
              {activeTab === 'BENCHMARKS' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
                    <div>
                      <h2
                        className="text-base font-semibold text-white"
                        style={{ fontFamily: "'Outfit', sans-serif" }}
                      >
                        05. Measured C17 Benchmark Suite (1,000 Queries on 5,200+ Intersections)
                      </h2>
                      <p className="text-xs text-slate-400">
                        Verified with AddressSanitizer, UBSan, and gcov (89.3% line coverage across core C17 files)
                      </p>
                    </div>
                    <button
                      onClick={exportMeasuredCSV}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold rounded-lg text-xs transition-colors whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Measured CSV</span>
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse font-mono tabular-nums text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-2 px-3">Algorithm</th>
                          <th className="py-2 px-3 text-right">Queries</th>
                          <th className="py-2 px-3 text-right">Avg Latency (µs)</th>
                          <th className="py-2 px-3 text-right">P95 Latency (µs)</th>
                          <th className="py-2 px-3 text-right">Max Latency (µs)</th>
                          <th className="py-2 px-3 text-right">Avg Nodes Visited</th>
                          <th className="py-2 px-3 text-right">Optimal Cost Match</th>
                          <th className="py-2 px-3 text-right">Optimality Ratio</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {MEASURED_BENCHMARK_DATA.routingAlgorithms.map((r) => (
                          <tr key={r.algorithm} className="hover:bg-slate-900/60">
                            <td className="py-2 px-3 font-semibold text-white">{r.algorithm}</td>
                            <td className="py-2 px-3 text-right">{r.queries.toLocaleString()}</td>
                            <td className="py-2 px-3 text-right text-emerald-400 font-semibold">
                              {r.avgTimeUs.toFixed(2)} µs ({(r.avgTimeUs / 1000).toFixed(3)} ms)
                            </td>
                            <td className="py-2 px-3 text-right text-cyan-400">{r.p95TimeUs.toFixed(2)} µs</td>
                            <td className="py-2 px-3 text-right text-slate-300">{r.maxTimeUs.toFixed(2)} µs</td>
                            <td className="py-2 px-3 text-right">{r.avgNodesVisited.toFixed(1)}</td>
                            <td className="py-2 px-3 text-right text-emerald-400">{r.optimalMatchPct.toFixed(2)}%</td>
                            <td className="py-2 px-3 text-right">{r.avgOptimalityRatio.toFixed(5)}x</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 6: C17 DSA PROJECT SOURCE CODE & REQUIREMENT MAPPING */}
              {activeTab === 'C_DSA_CODE' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
                    <div>
                      <h2
                        className="text-base font-semibold text-white"
                        style={{ fontFamily: "'Outfit', sans-serif" }}
                      >
                        06. C17 Data Structures & Algorithms (DSA) Core Implementation (/core/src/*.c)
                      </h2>
                      <p className="text-xs text-slate-400">
                        Complete C language implementation of Adjacency List, Adjacency Matrix, Dynamic Graph Ops,
                        FIFO Queue, Binary Min-Heap, LRU Route Cache, and Shortest-Path Routing
                      </p>
                    </div>
                    <div className="text-xs font-mono text-cyan-400">
                      Files: /core/include/smartroute.h · /core/src/graph.c · /core/src/queues_cache.c · /core/src/routing.c
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                    <div className="p-3 bg-slate-900/95 border border-slate-800 rounded-lg space-y-2">
                      <div className="font-semibold text-cyan-400">
                        1. Graph Structures: Adjacency List vs. Matrix (/core/include/smartroute.h)
                      </div>
                      <pre className="p-2.5 bg-slate-950 border border-slate-800 rounded text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed">
{`/* Singly Linked List Road Edge Node — O(V + E) Space */
typedef struct EdgeNode {
    int32_t id, target, lanes;
    double base_weight, live_weight, length_m;
    bool closed;
    struct EdgeNode* next;
} EdgeNode;

typedef struct GraphList {
    IntersectionNode* nodes; /* Array of V linked-list heads */
    int32_t num_nodes, num_edges;
    LRUCache* attached_cache;
} GraphList;

/* Contiguous Row-Major Adjacency Matrix — O(V^2) Space */
typedef struct GraphMatrix {
    int32_t num_nodes, capacity, num_edges;
    float* weights; /* weights[src * capacity + dst] */
} GraphMatrix;`}
                      </pre>
                    </div>

                    <div className="p-3 bg-slate-900/95 border border-slate-800 rounded-lg space-y-2">
                      <div className="font-semibold text-emerald-400">
                        2. Dynamic Road Insert, Delete & BFS Traversal (/core/src/graph.c)
                      </div>
                      <pre className="p-2.5 bg-slate-950 border border-slate-800 rounded text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed">
{`int32_t graph_list_insert_road(GraphList* g, int32_t u, int32_t v,
                               double len, double spd, int32_t lanes) {
    EdgeNode* e = (EdgeNode*)malloc(sizeof(EdgeNode));
    e->target = v;
    e->base_weight = e->live_weight = len / spd;
    e->next = g->nodes[u].head; /* O(1) Linked-List Head Insert */
    g->nodes[u].head = e;
    g->num_edges++;
    if (g->attached_cache) lru_cache_flush(g->attached_cache);
    return e->id;
}

/* BFS Reachability Traversal: O(V + E) on List vs O(V^2) on Matrix */
int32_t graph_list_bfs(const GraphList* g, int32_t start, int32_t* order);`}
                      </pre>
                    </div>

                    <div className="p-3 bg-slate-900/95 border border-slate-800 rounded-lg space-y-2">
                      <div className="font-semibold text-amber-400">
                        3. FIFO Queue, Binary Min-Heap & LRU Route Cache (/core/src/queues_cache.c)
                      </div>
                      <pre className="p-2.5 bg-slate-950 border border-slate-800 rounded text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed">
{`/* Normal Traffic Requests: FIFO Singly Linked List Queue — O(1) */
bool normal_queue_enqueue(NormalRequestQueue* q, RouteRequest req);
bool normal_queue_dequeue(NormalRequestQueue* q, RouteRequest* out);

/* Emergency Ambulance Pre-emption: Binary Min-Heap — O(log N) */
bool emergency_heap_push(EmergencyMinHeap* h, RouteRequest req);
bool emergency_heap_pop(EmergencyMinHeap* h, RouteRequest* out);

/* Frequently Requested Routes: Hash Table + Doubly Linked List — O(1) */
bool lru_cache_get(LRUCache* c, int32_t src, int32_t dst, double* cost);`}
                      </pre>
                    </div>

                    <div className="p-3 bg-slate-900/95 border border-slate-800 rounded-lg space-y-2">
                      <div className="font-semibold text-rose-400">
                        4. Shortest-Path Routing (Dijkstra, A*, ALT) (/core/src/routing.c)
                      </div>
                      <pre className="p-2.5 bg-slate-950 border border-slate-800 rounded text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed">
{`while (!search_heap_is_empty(ws->heap)) {
    int32_t u; double f_u;
    search_heap_pop(ws->heap, &u, &f_u); /* O(log V) Min-Heap extract */
    if (u == dst) break;
    for (EdgeNode* e = g->nodes[u].head; e != NULL; e = e->next) {
        if (e->closed) continue;
        double ng = ws->g_score[u] + e->live_weight;
        if (ng < ws->g_score[e->target]) {
            ws->g_score[e->target] = ng;
            double h = alt_triangle_heuristic(alt, g, e->target, dst);
            search_heap_push_or_decrease(ws->heap, e->target, ng + h);
        }
    }
}`}
                      </pre>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Primary Bottom Horizontal Control Bar */}
          <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            {/* Left Group: Play/Pause, Speed Multiplier, Fleet Slider */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={onTogglePlay}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold rounded-lg text-xs transition-colors whitespace-nowrap shrink-0"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? 'Pause' : 'Resume'}</span>
              </button>

              <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
                {[1, 2, 4, 8].map((spd) => (
                  <button
                    key={spd}
                    onClick={() => onChangeSimSpeed(spd)}
                    className={`px-2 py-1 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      simSpeed === spd ? 'bg-slate-700 text-white font-semibold' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1">
                <span className="text-[11px] text-slate-400 whitespace-nowrap">Vehicles</span>
                <input
                  type="range"
                  min={40}
                  max={networkDataset === 'FOCUSED_64' ? 400 : 2400}
                  step={20}
                  value={vehicleCount}
                  onChange={(e) => onChangeVehicleCount(Number(e.target.value))}
                  className="w-20 accent-cyan-400"
                  aria-label="Vehicle Fleet Size"
                />
                <span className="text-xs font-mono tabular-nums text-white w-10 text-right">{vehicleCount}</span>
              </div>
            </div>

            {/* Center Group: Interactive Viewport Mode, Signal Mode, Camera, Environment */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Click Interaction Tool */}
              <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
                {[
                  { id: 'ROUTE_QUERY' as const, label: 'Route A→B' },
                  { id: 'ROAD_CLOSURE' as const, label: 'Close Road' },
                  { id: 'INSPECT_VEHICLE' as const, label: 'Inspect Veh' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => onChangeTool(t.id)}
                    className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      activeTool === t.id
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-medium'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Signal Controller Switch */}
              <button
                onClick={() =>
                  onChangeControllerMode(controllerMode === 'ADAPTIVE' ? 'FIXED_TIME' : 'ADAPTIVE')
                }
                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg text-xs text-slate-200 transition-colors whitespace-nowrap shrink-0"
              >
                <Sliders className="w-3.5 h-3.5 text-emerald-400" />
                <span>Signals: {controllerMode === 'ADAPTIVE' ? 'Adaptive' : 'Fixed-Time'}</span>
              </button>

              {/* Camera Mode */}
              <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
                {[
                  { id: 'ORBIT' as const, label: 'Orbit' },
                  { id: 'DRIVE_THROUGH' as const, label: 'Drive-Through' },
                  { id: 'CINEMATIC' as const, label: 'Cinematic' },
                ].map((cam) => (
                  <button
                    key={cam.id}
                    onClick={() => onChangeCameraMode(cam.id)}
                    className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      cameraMode === cam.id
                        ? 'bg-slate-700 text-white font-medium'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>

              {/* Day / Night & Rain */}
              <button
                onClick={() => onChangeTimeOfDay(timeOfDay === 'DAY' ? 'NIGHT' : 'DAY')}
                className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg text-xs text-slate-200 transition-colors whitespace-nowrap shrink-0"
              >
                {timeOfDay === 'DAY' ? (
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-sky-400" />
                )}
                <span>{timeOfDay === 'DAY' ? 'Day' : 'Night'}</span>
              </button>

              <button
                onClick={() => onChangeWeather(weather === 'CLEAR' ? 'RAIN' : 'CLEAR')}
                className={`flex items-center gap-1 px-2.5 py-1.5 border rounded-lg text-xs transition-colors whitespace-nowrap shrink-0 ${
                  weather === 'RAIN'
                    ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                    : 'bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-200'
                }`}
              >
                <CloudRain className="w-3.5 h-3.5" />
                <span>{weather === 'RAIN' ? 'Monsoon Rain' : 'Clear'}</span>
              </button>

              {/* Dataset Switcher: Focused 64-Intersection CBD District vs Full 5,256 Metro */}
              <button
                onClick={() =>
                  onChangeDataset(networkDataset === 'FOCUSED_64' ? 'BENGALURU_OSM' : 'FOCUSED_64')
                }
                className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 border border-cyan-500/40 rounded-lg text-xs text-cyan-300 transition-colors whitespace-nowrap shrink-0"
              >
                <Compass className="w-3.5 h-3.5 text-cyan-400" />
                <span>
                  {networkDataset === 'FOCUSED_64'
                    ? 'City: Focused CBD (64 Nodes)'
                    : 'City: Full Metro (5,256 Nodes)'}
                </span>
              </button>
            </div>

            {/* Right Group: Analytics Drawer Tabs */}
            <div className="flex items-center gap-1">
              {[
                { id: 'LIVE_TELEMETRY' as const, label: 'Telemetry', icon: Activity },
                { id: 'ALGO_DIFF' as const, label: '4-Algo Diff', icon: GitBranch },
                { id: 'LIST_VS_MATRIX' as const, label: 'List vs Matrix', icon: Layers },
                { id: 'SIGNAL_AB' as const, label: 'Signal A/B', icon: FastForward },
                { id: 'C_DSA_CODE' as const, label: 'C17 DSA Code', icon: Cpu },
              ].map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => onSelectTab(isActive ? 'NONE' : tab.id)}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-cyan-500 text-slate-950 font-semibold'
                        : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
