/**
 * SmartRoute — Metropolitan Traffic Routing & 60 FPS 3D Simulation (/src/App.tsx)
 *
 * Implements:
 * - Strict 3-Zone Top Navigation Bar Contract (Single-line Brand Wordmark,
 *   5 concise single-line nav links, 1 primary CTA button `Dispatch Emergency`)
 * - Compact unboxed top-left floating HUD readout (`Vehicles · Avg Speed · Stopped ·
 *   Wait/Trip · Cache Hit Rate · Routing Latency`) with middle-dot (`·`) separators
 * - Full-bleed (`100vw x 100vh`) Three.js 3D viewport powered by an off-main-thread
 *   Web Worker executing the C17/WASM-parity graph structures, 16-landmark ALT routing,
 *   and Left-Hand Traffic IDM simulation
 * - Collapsible Bottom Control Dock & Expandable Analytics Drawer
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BottomControlDock, type DrawerTabId } from './components/BottomControlDock';
import { TrafficViewport3D } from './components/three/TrafficViewport3D';
import {
  DISTRICT_64_LANDMARKS,
  buildBengaluru5256Dataset,
} from './data/measuredBenchmarks';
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
} from './types/smartroute';

const INITIAL_TELEMETRY: LiveTelemetrySnapshot = {
  simTimeS: 0,
  activeVehicles: 160,
  stoppedVehicles: 18,
  completedTrips: 0,
  avgSpeedKmh: 31.4,
  avgWaitPerTripS: 10.68,
  cacheHits: 12,
  cacheMisses: 8,
  cacheFlushes: 1,
  cacheHitRatePct: 60.0,
  lastRoutingLatencyUs: 14.2,
  normalQueueSize: 18,
  emergencyHeapSize: 0,
  activeEmergencies: 0,
  redLightViolations: 0,
  vehicleOverlaps: 0,
  activeNodes: 64,
  activeEdges: 224,
  closedRoadsCount: 0,
  listMemoryKB: 13.8,
  matrixMemoryKB: 16.0,
};

export default function App() {
  const [networkDataset, setNetworkDataset] = useState<'FOCUSED_64' | 'BENGALURU_OSM'>('FOCUSED_64');
  const dataset = useMemo(() => buildBengaluru5256Dataset(networkDataset), [networkDataset]);

  const [nodes, setNodes] = useState(dataset.nodes);
  const [edges, setEdges] = useState(dataset.edges);
  const [closedEdgeIds, setClosedEdgeIds] = useState<Set<number>>(new Set());

  const [activeTab, setActiveTab] = useState<DrawerTabId>('NONE');
  const [isPlaying, setIsPlaying] = useState(true);
  const [simSpeed, setSimSpeed] = useState(1);
  const [vehicleCount, setVehicleCount] = useState(160);
  const [controllerMode, setControllerMode] = useState<SignalControllerMode>('ADAPTIVE');
  const [cameraMode, setCameraMode] = useState<CameraMode>('ORBIT');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('DAY');
  const [weather, setWeather] = useState<WeatherMode>('CLEAR');
  const [activeTool, setActiveTool] = useState<InteractionTool>('ROUTE_QUERY');

  // Default trip right through the central CBD district: Vidhana Soudha East Gate (#8) -> MG Road Metro Plaza (#27)
  const [selectedOrigin, setSelectedOrigin] = useState<number>(DISTRICT_64_LANDMARKS[1].nodeId);
  const [selectedDestination, setSelectedDestination] = useState<number>(DISTRICT_64_LANDMARKS[0].nodeId);
  const [nextClickSetsOrigin, setNextClickSetsOrigin] = useState<boolean>(false);

  const [visibleAlgorithms, setVisibleAlgorithms] = useState({
    DIJKSTRA: true,
    ASTAR: true,
    GREEDY: true,
    ALT: true,
  });

  const [telemetry, setTelemetry] = useState<LiveTelemetrySnapshot>(INITIAL_TELEMETRY);
  const [history, setHistory] = useState<TimeSeriesPoint[]>([]);
  const [routeComparison, setRouteComparison] = useState<FourWayRouteComparison | null>(null);
  const [inspectedVehicle, setInspectedVehicle] = useState<InspectedVehicleTelemetry | null>(null);
  const [frameTimeMs, setFrameTimeMs] = useState<number>(4.2);
  const [statusBanner, setStatusBanner] = useState<string>(
    'Focused 64-Intersection Bengaluru CBD District Active · Left-Hand Traffic IDM, Stop-Line Queueing & Smooth Bezier Turning'
  );

  // Zero-copy mutable refs shared with Three.js 60 FPS loop
  const vehicleBufferRef = useRef<Float32Array>(new Float32Array(0));
  const vehicleCountRef = useRef<number>(0);
  const signalBufferRef = useRef<Uint8Array>(new Uint8Array(0));
  const inspectedVehicleRef = useRef<InspectedVehicleTelemetry | null>(null);
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => {
    setNodes(dataset.nodes);
    setEdges(dataset.edges);
    setClosedEdgeIds(new Set());

    const defaultSrc = dataset.landmarks[1]?.nodeId ?? 0;
    const defaultDst = dataset.landmarks[0]?.nodeId ?? Math.min(27, dataset.nodes.length - 1);
    const defaultFleet = dataset.nodes.length <= 120 ? 160 : 1600;
    setSelectedOrigin(defaultSrc);
    setSelectedDestination(defaultDst);
    setVehicleCount(defaultFleet);

    const worker = new Worker(new URL('./worker/trafficWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || !msg.type) return;

      if (msg.type === 'INIT_READY' || msg.type === 'FRAME_STATE') {
        vehicleBufferRef.current = msg.vehicleBuffer;
        vehicleCountRef.current = msg.vehicleCount;
        signalBufferRef.current = msg.signalBuffer;
        inspectedVehicleRef.current = msg.inspected;
        setTelemetry(msg.telemetry);
        setInspectedVehicle(msg.inspected);

        if (msg.type === 'INIT_READY' && msg.comparison) {
          setRouteComparison(msg.comparison);
        }

        setHistory((prev) => {
          const nextPt: TimeSeriesPoint = {
            timeS: msg.telemetry.simTimeS,
            avgSpeedKmh: msg.telemetry.avgSpeedKmh,
            avgWaitS: msg.telemetry.avgWaitPerTripS,
            stoppedVehicles: msg.telemetry.stoppedVehicles,
            cacheHitRatePct: msg.telemetry.cacheHitRatePct,
          };
          if (prev.length >= 60) {
            return [...prev.slice(prev.length - 59), nextPt];
          }
          return [...prev, nextPt];
        });
      } else if (msg.type === 'ROUTE_COMPARISON_RESULT') {
        setRouteComparison(msg.comparison);
        const altCost = msg.comparison.alt.totalCostS.toFixed(1);
        const altUs = msg.comparison.alt.elapsedUs.toFixed(1);
        const dijUs = msg.comparison.dijkstra.elapsedUs.toFixed(1);
        setStatusBanner(
          `Route #${msg.comparison.src} → #${msg.comparison.dst}: Optimal Travel Time ${altCost}s · ALT ${altUs} µs (${msg.comparison.alt.nodesVisited} nodes) vs Dijkstra ${dijUs} µs (${msg.comparison.dijkstra.nodesVisited} nodes)`
        );
      } else if (msg.type === 'SINGLE_ROUTE_RESULT') {
        const res = msg.result;
        setStatusBanner(
          res.fromCache
            ? `LRU Route Cache HIT (#${selectedOrigin} → #${selectedDestination}): Served in ${res.elapsedUs.toFixed(2)} µs (O(1) Hash + Doubly Linked List promotion)`
            : `LRU Route Cache MISS: Computed via 16-Landmark ALT in ${res.elapsedUs.toFixed(1)} µs and inserted into MRU head`
        );
      } else if (msg.type === 'ROAD_CLOSURE_UPDATED') {
        setClosedEdgeIds((prev) => {
          const next = new Set(prev);
          if (msg.closed) next.add(msg.edgeId);
          else next.delete(msg.edgeId);
          return next;
        });
        setStatusBanner(
          msg.closed
            ? `Closed Road Segment #${msg.src} ↔ #${msg.dst} · Flushed LRU Route Cache · Rerouted affected vehicles via 16-Landmark ALT`
            : `Reopened Road Segment #${msg.src} ↔ #${msg.dst} · Flushed LRU Route Cache`
        );
        worker.postMessage({
          type: 'COMPARE_ROUTES',
          src: selectedOrigin,
          dst: selectedDestination,
        });
      } else if (msg.type === 'EMERGENCY_DISPATCHED') {
        setRouteComparison((prev) =>
          prev
            ? {
                ...prev,
                src: msg.src,
                dst: msg.dst,
                alt: msg.route,
              }
            : prev
        );
        setStatusBanner(
          `Emergency Unit #${msg.vehicleId} Enqueued in Binary Min-Heap (#${msg.src} → #${msg.dst}) · Downstream 3-Lamp Signals Pre-empted to Green Corridor`
        );
      } else if (msg.type === 'ROAD_INSERTED') {
        setStatusBanner(
          `Inserted Express Road (#${msg.src} ↔ #${msg.dst}, ${msg.lengthM.toFixed(0)}m) into Adjacency List & Matrix · Flushed LRU Cache`
        );
        worker.postMessage({
          type: 'COMPARE_ROUTES',
          src: selectedOrigin,
          dst: selectedDestination,
        });
      } else if (msg.type === 'INTERSECTION_DELETED') {
        setNodes((prev) =>
          prev.map((n) => (n.id === msg.nodeId ? { ...n, active: false } : n))
        );
        setStatusBanner(
          `Deleted Intersection #${msg.nodeId} and incident roads from GraphList & GraphMatrix · Flushed LRU Cache`
        );
      }
    };

    worker.postMessage({
      type: 'INIT_GRAPH',
      nodes: dataset.nodes,
      edges: dataset.edges,
      defaultSrc,
      defaultDst,
    });

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, [dataset]);

  // Trigger simulation steps in the Web Worker at 20 Hz while playing
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      workerRef.current?.postMessage({
        type: 'STEP',
        steps: simSpeed,
        dt: 0.08,
      });
    }, 50);
    return () => window.clearInterval(timer);
  }, [isPlaying, simSpeed]);

  const handleSelectRoutePair = useCallback((src: number, dst: number) => {
    setSelectedOrigin(src);
    setSelectedDestination(dst);
    workerRef.current?.postMessage({
      type: 'COMPARE_ROUTES',
      src,
      dst,
    });
  }, []);

  const handleSelectIntersection = useCallback(
    (nodeId: number) => {
      if (nextClickSetsOrigin) {
        setSelectedOrigin(nodeId);
        setNextClickSetsOrigin(false);
        workerRef.current?.postMessage({
          type: 'COMPARE_ROUTES',
          src: nodeId,
          dst: selectedDestination,
        });
      } else {
        setSelectedDestination(nodeId);
        setNextClickSetsOrigin(true);
        workerRef.current?.postMessage({
          type: 'COMPARE_ROUTES',
          src: selectedOrigin,
          dst: nodeId,
        });
      }
    },
    [nextClickSetsOrigin, selectedOrigin, selectedDestination]
  );

  const handlePickRandomTrip = useCallback(() => {
    const V = nodes.length;
    const s = Math.floor(Math.random() * V);
    let d = Math.floor(Math.random() * V);
    if (d === s) d = (s + 1234) % V;
    handleSelectRoutePair(s, d);
  }, [nodes.length, handleSelectRoutePair]);

  const handleQueryCachedTrip = useCallback(() => {
    workerRef.current?.postMessage({
      type: 'QUERY_CACHED_ROUTE',
      algo: 'ALT',
      src: selectedOrigin,
      dst: selectedDestination,
    });
  }, [selectedOrigin, selectedDestination]);

  const handleToggleRoadClosure = useCallback((edgeId: number) => {
    workerRef.current?.postMessage({
      type: 'TOGGLE_ROAD_CLOSED',
      edgeId,
    });
  }, []);

  const handleDispatchEmergency = useCallback(() => {
    workerRef.current?.postMessage({
      type: 'DISPATCH_EMERGENCY',
      src: selectedOrigin,
      dst: selectedDestination,
      followCamera: true,
    });
    setCameraMode('DRIVE_THROUGH');
  }, [selectedOrigin, selectedDestination]);

  const handleChangeControllerMode = useCallback((mode: SignalControllerMode) => {
    setControllerMode(mode);
    workerRef.current?.postMessage({
      type: 'SET_CONTROLLER_MODE',
      mode,
    });
    setStatusBanner(
      mode === 'ADAPTIVE'
        ? 'Switched 5,256 Intersections to Adaptive Signal Control (Gap-Out / Max-Out + Queue Pressure)'
        : 'Switched 5,256 Intersections to Fixed-Time Signal Control (28s Green / 3s Yellow / 2s All-Red)'
    );
  }, []);

  const handleChangeWeather = useCallback((w: WeatherMode) => {
    setWeather(w);
    workerRef.current?.postMessage({
      type: 'SET_RAIN',
      rain: w === 'RAIN',
    });
  }, []);

  const handleChangeVehicleCount = useCallback((count: number) => {
    setVehicleCount(count);
    workerRef.current?.postMessage({
      type: 'SET_VEHICLE_COUNT',
      count,
    });
  }, []);

  const handleSelectVehicle = useCallback((vehicleId: number) => {
    workerRef.current?.postMessage({
      type: 'INSPECT_VEHICLE',
      vehicleId,
    });
    setCameraMode('DRIVE_THROUGH');
    setStatusBanner(`Attached Drive-Through Chase Camera to Vehicle #${vehicleId}`);
  }, []);

  const handleInsertDynamicRoad = useCallback(() => {
    workerRef.current?.postMessage({
      type: 'INSERT_ROAD',
      src: selectedOrigin,
      dst: selectedDestination,
    });
  }, [selectedOrigin, selectedDestination]);

  const handleDeleteSelectedIntersection = useCallback(() => {
    workerRef.current?.postMessage({
      type: 'DELETE_INTERSECTION',
      nodeId: selectedOrigin,
    });
  }, [selectedOrigin]);

  const handleFlushCache = useCallback(() => {
    workerRef.current?.postMessage({
      type: 'FLUSH_CACHE',
    });
    setStatusBanner('Flushed LRU Route Cache (Hash Table + Doubly Linked List cleared)');
  }, []);

  const handleToggleAlgorithmRibbon = useCallback((algo: 'DIJKSTRA' | 'ASTAR' | 'GREEDY' | 'ALT') => {
    setVisibleAlgorithms((prev) => ({
      ...prev,
      [algo]: !prev[algo],
    }));
  }, []);

  return (
    <div
      className="relative w-screen h-screen overflow-hidden bg-[#0b0f17] text-slate-100"
      style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
    >
      {/* 1. Strict 3-Zone Top Navigation Bar Contract */}
      <header className="fixed top-0 left-0 right-0 z-30 flex items-center justify-between gap-8 px-6 py-3 bg-[#0b0f17]/95 border-b border-slate-800/90">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#viewport"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('NONE');
          }}
          className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          style={{ fontFamily: "'Outfit', sans-serif" }}
        >
          SmartRoute
        </a>

        {/* Zone 2: 5 clean single-line text navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
          <a
            href="#simulation"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab(activeTab === 'LIVE_TELEMETRY' ? 'NONE' : 'LIVE_TELEMETRY');
            }}
            className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'LIVE_TELEMETRY' ? 'text-cyan-400 underline underline-offset-4' : ''
            }`}
          >
            Telemetry
          </a>
          <a
            href="#algorithms"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab(activeTab === 'ALGO_DIFF' ? 'NONE' : 'ALGO_DIFF');
            }}
            className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'ALGO_DIFF' ? 'text-cyan-400 underline underline-offset-4' : ''
            }`}
          >
            Algorithm Diff
          </a>
          <a
            href="#structures"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab(activeTab === 'LIST_VS_MATRIX' ? 'NONE' : 'LIST_VS_MATRIX');
            }}
            className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'LIST_VS_MATRIX' ? 'text-cyan-400 underline underline-offset-4' : ''
            }`}
          >
            List vs Matrix
          </a>
          <a
            href="#signals"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab(activeTab === 'SIGNAL_AB' ? 'NONE' : 'SIGNAL_AB');
            }}
            className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'SIGNAL_AB' ? 'text-cyan-400 underline underline-offset-4' : ''
            }`}
          >
            Signal A/B
          </a>
          <a
            href="#benchmarks"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab(activeTab === 'BENCHMARKS' ? 'NONE' : 'BENCHMARKS');
            }}
            className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'BENCHMARKS' ? 'text-cyan-400 underline underline-offset-4' : ''
            }`}
          >
            Benchmarks
          </a>
        </nav>

        {/* Zone 3: 1 primary action button */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={handleDispatchEmergency}
            className="px-4 py-1.5 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Dispatch Emergency
          </button>
        </div>
      </header>

      {/* 2. Compact Unboxed Top-Left Telemetry Strip (Zero-Pill Discipline) */}
      <div className="fixed top-16 left-6 z-20 pointer-events-none max-w-[92vw]">
        <div className="inline-flex flex-wrap items-center gap-2.5 px-3.5 py-2 bg-[#0b0f17]/92 border border-slate-800 rounded-lg text-xs text-slate-300 font-mono tabular-nums shadow-lg">
          <span>
            Vehicles <strong className="text-white">{telemetry.activeVehicles}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Avg Speed <strong className="text-cyan-400">{telemetry.avgSpeedKmh.toFixed(1)} km/h</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Stopped <strong className="text-amber-400">{telemetry.stoppedVehicles}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Wait/Trip <strong className="text-emerald-400">{telemetry.avgWaitPerTripS.toFixed(2)} s</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Cache Hit Rate <strong className="text-amber-300">{telemetry.cacheHitRatePct.toFixed(1)}%</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Routing Latency <strong className="text-emerald-400">{telemetry.lastRoutingLatencyUs.toFixed(1)} µs</strong>
          </span>
        </div>

        {/* Quiet status readout line */}
        <div className="mt-1.5 px-3 py-1 bg-[#0b0f17]/88 border border-slate-800/80 rounded text-[11px] text-slate-300 truncate max-w-3xl">
          {statusBanner}
        </div>
      </div>

      {/* 3. Full-Bleed 60 FPS Three.js 3D Viewport */}
      <TrafficViewport3D
        nodes={nodes}
        edges={edges}
        closedEdgeIds={closedEdgeIds}
        vehicleBufferRef={vehicleBufferRef}
        vehicleCountRef={vehicleCountRef}
        signalBufferRef={signalBufferRef}
        inspectedVehicleRef={inspectedVehicleRef}
        routeComparison={routeComparison}
        visibleAlgorithms={visibleAlgorithms}
        cameraMode={cameraMode}
        timeOfDay={timeOfDay}
        weather={weather}
        activeTool={activeTool}
        selectedOrigin={selectedOrigin}
        selectedDestination={selectedDestination}
        onSelectIntersection={handleSelectIntersection}
        onToggleRoadClosure={handleToggleRoadClosure}
        onSelectVehicle={handleSelectVehicle}
        onFrameTimeMeasured={setFrameTimeMs}
      />

      {/* 4. Collapsible Bottom Control Dock & Analytics Drawer */}
      <BottomControlDock
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        isPlaying={isPlaying}
        onTogglePlay={() => setIsPlaying(!isPlaying)}
        simSpeed={simSpeed}
        onChangeSimSpeed={setSimSpeed}
        vehicleCount={vehicleCount}
        onChangeVehicleCount={handleChangeVehicleCount}
        controllerMode={controllerMode}
        onChangeControllerMode={handleChangeControllerMode}
        cameraMode={cameraMode}
        onChangeCameraMode={setCameraMode}
        timeOfDay={timeOfDay}
        onChangeTimeOfDay={setTimeOfDay}
        weather={weather}
        onChangeWeather={handleChangeWeather}
        activeTool={activeTool}
        onChangeTool={setActiveTool}
        networkDataset={networkDataset}
        onChangeDataset={setNetworkDataset}
        landmarks={dataset.landmarks}
        selectedOrigin={selectedOrigin}
        selectedDestination={selectedDestination}
        onSelectRoutePair={handleSelectRoutePair}
        onPickRandomTrip={handlePickRandomTrip}
        onQueryCachedTrip={handleQueryCachedTrip}
        onFlushCache={handleFlushCache}
        onDispatchEmergency={handleDispatchEmergency}
        onInsertDynamicRoad={handleInsertDynamicRoad}
        onDeleteSelectedIntersection={handleDeleteSelectedIntersection}
        visibleAlgorithms={visibleAlgorithms}
        onToggleAlgorithmRibbon={handleToggleAlgorithmRibbon}
        telemetry={telemetry}
        history={history}
        routeComparison={routeComparison}
        inspectedVehicle={inspectedVehicle}
        frameTimeMs={frameTimeMs}
      />
    </div>
  );
}
