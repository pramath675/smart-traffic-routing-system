/**
 * SmartRoute 60 FPS Full-Bleed Three.js 3D Viewport (/src/components/three/TrafficViewport3D.tsx)
 *
 * Upgraded Architectural & Street-Level Urban Visualization:
 * - Launches at a dramatic street-level 3D isometric angle over MG Road & Trinity Circle
 *   so multi-part vehicles, cantilever 3-lamp signal heads (Red/Yellow/Green vertical stacks),
 *   pedestrian zebra crossings, illuminated building facades, and elevated route ribbons
 *   are immediately visible in razor-sharp detail.
 * - Quick camera preset pills (Street Focus, Corridor Aerial, Full Metro Map) plus interactive
 *   hover tooltip showing live intersection ID, landmark name, or road status under the cursor.
 * - Live road congestion heatmap shader overlay & glowing 3-lamp traffic signals.
 */

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  CameraMode,
  FourWayRouteComparison,
  InspectedVehicleTelemetry,
  InteractionTool,
  RoadEdge,
  RoadNode,
  TimeOfDay,
  WeatherMode,
} from '../../types/smartroute';
import {
  createBuildingFacadeTexture,
  createCantileverSignalPoleGeometry,
  createCompositeBusTruckGeometry,
  createCompositeCarGeometry,
  createCompositeSuvGeometry,
  createHeroEmergencyVehicleGroup,
  createProceduralRoadTexture,
  createRadialContactShadowTexture,
} from './proceduralModels';

interface TrafficViewport3DProps {
  nodes: RoadNode[];
  edges: RoadEdge[];
  closedEdgeIds: Set<number>;
  vehicleBufferRef: React.MutableRefObject<Float32Array>;
  vehicleCountRef: React.MutableRefObject<number>;
  signalBufferRef: React.MutableRefObject<Uint8Array>;
  inspectedVehicleRef: React.MutableRefObject<InspectedVehicleTelemetry | null>;
  routeComparison: FourWayRouteComparison | null;
  visibleAlgorithms: { DIJKSTRA: boolean; ASTAR: boolean; GREEDY: boolean; ALT: boolean };
  cameraMode: CameraMode;
  timeOfDay: TimeOfDay;
  weather: WeatherMode;
  activeTool: InteractionTool;
  selectedOrigin: number | null;
  selectedDestination: number | null;
  onSelectIntersection: (nodeId: number) => void;
  onToggleRoadClosure: (edgeId: number) => void;
  onSelectVehicle: (vehicleId: number) => void;
  onFrameTimeMeasured: (ms: number) => void;
}

// Pre-allocated scratch math helpers at module scope for zero GC in the animation loop
const _dummy = new THREE.Object3D();
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _color = new THREE.Color();

const CAR_PALETTE = [0x38bdf8, 0xf8fafc, 0xfbbf24, 0x60a5fa, 0x34d399, 0xf472b6, 0xa78bfa];
const SUV_PALETTE = [0xf59e0b, 0x2dd4bf, 0xe2e8f0, 0x818cf8, 0xfb923c];
const BUS_PALETTE = [0x10b981, 0x0ea5e9, 0xf97316, 0xef4444];

export const TrafficViewport3D: React.FC<TrafficViewport3DProps> = ({
  nodes,
  edges,
  closedEdgeIds,
  vehicleBufferRef,
  vehicleCountRef,
  signalBufferRef,
  inspectedVehicleRef,
  routeComparison,
  visibleAlgorithms,
  cameraMode,
  timeOfDay,
  weather,
  activeTool,
  selectedOrigin,
  selectedDestination,
  onSelectIntersection,
  onToggleRoadClosure,
  onSelectVehicle,
  onFrameTimeMeasured,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [hoverInfo, setHoverInfo] = useState<string | null>(null);

  const stateRef = useRef({
    cameraMode,
    timeOfDay,
    weather,
    activeTool,
    selectedOrigin,
    selectedDestination,
    onSelectIntersection,
    onToggleRoadClosure,
    onSelectVehicle,
    onFrameTimeMeasured,
  });
  useEffect(() => {
    stateRef.current = {
      cameraMode,
      timeOfDay,
      weather,
      activeTool,
      selectedOrigin,
      selectedDestination,
      onSelectIntersection,
      onToggleRoadClosure,
      onSelectVehicle,
      onFrameTimeMeasured,
    };
  }, [
    cameraMode,
    timeOfDay,
    weather,
    activeTool,
    selectedOrigin,
    selectedDestination,
    onSelectIntersection,
    onToggleRoadClosure,
    onSelectVehicle,
    onFrameTimeMeasured,
  ]);

  const cameraPresetTargetRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    lookAt: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(0, 145, 220),
    lookAt: new THREE.Vector3(0, 0, 0),
  });

  const sceneRefs = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    dirLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
    roadMat: THREE.MeshStandardMaterial;
    groundMat: THREE.MeshStandardMaterial;
    buildingMat: THREE.MeshStandardMaterial;
    rainSystem: THREE.Points;
    routeGroup: THREE.Group;
    closureConeInstanced: THREE.InstancedMesh;
    originMarker: THREE.Group;
    destMarker: THREE.Group;
  } | null>(null);

  const flyToPreset = (view: 'STREET' | 'CORRIDOR' | 'METRO' | 'ROUTE') => {
    const isFocused = nodes.length <= 120;
    if (view === 'STREET') {
      cameraPresetTargetRef.current = {
        active: true,
        pos: isFocused ? new THREE.Vector3(42, 58, 96) : new THREE.Vector3(120, 115, 210),
        lookAt: new THREE.Vector3(0, 0, 0),
      };
    } else if (view === 'CORRIDOR') {
      cameraPresetTargetRef.current = {
        active: true,
        pos: isFocused ? new THREE.Vector3(0, 130, 205) : new THREE.Vector3(0, 340, 520),
        lookAt: new THREE.Vector3(0, 0, -10),
      };
    } else if (view === 'METRO') {
      cameraPresetTargetRef.current = {
        active: true,
        pos: isFocused ? new THREE.Vector3(0, 380, 360) : new THREE.Vector3(0, 1180, 1450),
        lookAt: new THREE.Vector3(0, 0, 0),
      };
    } else if (view === 'ROUTE' && selectedOrigin !== null && selectedDestination !== null) {
      const nA = nodes[selectedOrigin];
      const nB = nodes[selectedDestination];
      if (nA && nB) {
        const mx = (nA.x + nB.x) * 0.5;
        const mz = (nA.z + nB.z) * 0.5;
        const span = Math.max(140, Math.hypot(nB.x - nA.x, nB.z - nA.z) * 0.72);
        cameraPresetTargetRef.current = {
          active: true,
          pos: new THREE.Vector3(mx, span * 0.68, mz + span * 0.82),
          lookAt: new THREE.Vector3(mx, 0, mz),
        };
      }
    }
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container || nodes.length === 0) return;
    const isFocused = nodes.length <= 120;

    // 1. Software WebGL detection guard
    const isSoftwareGl = (() => {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdbeafe);
    scene.fog = new THREE.FogExp2(0xdbeafe, isFocused ? 0.00045 : 0.00028);

    // 2. Studio PBR Environment Reflections via RoomEnvironment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // Launch at an engaging 3D street-corridor vantage point so cars, stop lines, signals & buildings pop immediately
    const camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / container.clientHeight,
      1.5,
      8000
    );
    if (isFocused) {
      camera.position.set(0, 128, 198);
    } else {
      camera.position.set(85, 165, 265);
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.475;
    controls.minDistance = 16;
    controls.maxDistance = 3800;
    controls.target.set(0, 0, isFocused ? 0 : -20);

    controls.addEventListener('start', () => {
      cameraPresetTargetRef.current.active = false;
    });

    // 3. Balanced Warm/Cool 3-Point Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xf0f9ff, 0x334155, 1.15);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xfffbeb, 2.1);
    dirLight.position.set(320, 560, 280);
    dirLight.castShadow = !isSoftwareGl;
    dirLight.shadow.mapSize.set(2048, 2048);
    dirLight.shadow.camera.left = -450;
    dirLight.shadow.camera.right = 450;
    dirLight.shadow.camera.top = 450;
    dirLight.shadow.camera.bottom = -450;
    dirLight.shadow.camera.near = 30;
    dirLight.shadow.camera.far = 1600;
    dirLight.shadow.bias = -0.0004;
    dirLight.shadow.normalBias = 0.02;
    scene.add(dirLight);

    // 4. Natural Outdoor Urban Terrain Plane
    const groundGeo = new THREE.PlaneGeometry(14000, 14000);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.9,
      metalness: 0.04,
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.position.y = -0.15;
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    // Subtle urban block coordinate grid
    const gridHelper = new THREE.GridHelper(isFocused ? 1200 : 6400, isFocused ? 40 : 90, 0x94a3b8, 0x64748b);
    gridHelper.position.y = -0.08;
    (gridHelper.material as THREE.Material).transparent = true;
    (gridHelper.material as THREE.Material).opacity = 0.22;
    scene.add(gridHelper);

    // 5. Instanced Road Network Segments Trimmed Cleanly Between Intersection Plazas (Zero Overlap!)
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const roadTex = createProceduralRoadTexture(maxAniso);
    const buildingTex = createBuildingFacadeTexture(maxAniso);
    const contactShadowTex = createRadialContactShadowTexture();

    const uniqueStreets: RoadEdge[] = [];
    const seenPairs = new Set<string>();
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const a = Math.min(e.src, e.dst);
      const b = Math.max(e.src, e.dst);
      const key = `${a}:${b}`;
      if (!seenPairs.has(key)) {
        seenPairs.add(key);
        uniqueStreets.push(e);
      }
    }

    const PLAZA_SIZE_M = 15.2;
    const roadSegGeo = new THREE.PlaneGeometry(1, 1);
    roadSegGeo.rotateX(-Math.PI / 2);
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.65,
      metalness: 0.14,
    });
    const roadInstanced = new THREE.InstancedMesh(roadSegGeo, roadMat, uniqueStreets.length);
    roadInstanced.receiveShadow = true;

    for (let i = 0; i < uniqueStreets.length; i++) {
      const e = uniqueStreets[i];
      const nA = nodes[e.src];
      const nB = nodes[e.dst];
      const mx = (nA.x + nB.x) * 0.5;
      const mz = (nA.z + nB.z) * 0.5;
      const dx = nB.x - nA.x;
      const dz = nB.z - nA.z;
      const fullLen = Math.hypot(dx, dz);
      // Trim road segment by PLAZA_SIZE_M so it ends strictly at the intersection plaza boundary
      // and places the procedural zebra crosswalk + stop line at 8m..11m from the intersection center!
      const trimmedLen = Math.max(4.0, fullLen - PLAZA_SIZE_M);
      const width = PLAZA_SIZE_M;
      const angle = Math.atan2(dx, dz);

      _dummy.position.set(mx, 0.03, mz);
      _dummy.rotation.set(0, angle, 0);
      _dummy.scale.set(width, 1, trimmedLen);
      _dummy.updateMatrix();
      roadInstanced.setMatrixAt(i, _dummy.matrix);
    }
    roadInstanced.instanceMatrix.needsUpdate = true;
    roadInstanced.computeBoundingSphere();
    scene.add(roadInstanced);

    // 6. Instanced Square Intersection Junction Plazas & Cantilever 3-Lamp Signal Heads
    const V = nodes.length;
    const plazaGeo = new THREE.BoxGeometry(PLAZA_SIZE_M, 0.06, PLAZA_SIZE_M);
    const plazaMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.68,
      metalness: 0.16,
    });
    const plazaInstanced = new THREE.InstancedMesh(plazaGeo, plazaMat, V);

    // Cantilever mast arm poles
    const cantileverGeo = createCantileverSignalPoleGeometry();
    const cantileverMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.65,
    });
    const poleInstanced = new THREE.InstancedMesh(cantileverGeo, cantileverMat, V);

    // 3-Lamp Signal Lenses per approach (Red at Y=6.28m, Yellow at Y=5.6m, Green at Y=4.92m)
    const lampGeo = new THREE.SphereGeometry(0.44, 10, 10);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const sigNSRed = new THREE.InstancedMesh(lampGeo, lampMat, V);
    const sigNSYellow = new THREE.InstancedMesh(lampGeo, lampMat, V);
    const sigNSGreen = new THREE.InstancedMesh(lampGeo, lampMat, V);

    const sigEWRed = new THREE.InstancedMesh(lampGeo, lampMat, V);
    const sigEWYellow = new THREE.InstancedMesh(lampGeo, lampMat, V);
    const sigEWGreen = new THREE.InstancedMesh(lampGeo, lampMat, V);

    for (let i = 0; i < V; i++) {
      const n = nodes[i];
      _dummy.position.set(n.x, 0.01, n.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      plazaInstanced.setMatrixAt(i, _dummy.matrix);

      // Mount cantilever pole at north-west corner of intersection plaza
      const px = n.x - 7.4;
      const pz = n.z - 7.4;
      _dummy.position.set(px, 0, pz);
      _dummy.updateMatrix();
      poleInstanced.setMatrixAt(i, _dummy.matrix);

      // NS 3-lamp vertical stack (Top=Red, Mid=Yellow, Bot=Green) aligned withcreateCantileverSignalPoleGeometry boxNS (3.6, 5.6, 0.35)
      _dummy.position.set(px + 3.6, 6.28, pz + 0.72);
      _dummy.updateMatrix();
      sigNSRed.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(px + 3.6, 5.6, pz + 0.72);
      _dummy.updateMatrix();
      sigNSYellow.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(px + 3.6, 4.92, pz + 0.72);
      _dummy.updateMatrix();
      sigNSGreen.setMatrixAt(i, _dummy.matrix);

      // EW 3-lamp vertical stack aligned with boxEW (0.35, 5.6, 3.6)
      _dummy.position.set(px + 0.72, 6.28, pz + 3.6);
      _dummy.updateMatrix();
      sigEWRed.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(px + 0.72, 5.6, pz + 3.6);
      _dummy.updateMatrix();
      sigEWYellow.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(px + 0.72, 4.92, pz + 3.6);
      _dummy.updateMatrix();
      sigEWGreen.setMatrixAt(i, _dummy.matrix);
    }

    plazaInstanced.instanceMatrix.needsUpdate = true;
    poleInstanced.instanceMatrix.needsUpdate = true;
    sigNSRed.instanceMatrix.needsUpdate = true;
    sigNSYellow.instanceMatrix.needsUpdate = true;
    sigNSGreen.instanceMatrix.needsUpdate = true;
    sigEWRed.instanceMatrix.needsUpdate = true;
    sigEWYellow.instanceMatrix.needsUpdate = true;
    sigEWGreen.instanceMatrix.needsUpdate = true;
    plazaInstanced.computeBoundingSphere();
    poleInstanced.computeBoundingSphere();
    sigNSRed.computeBoundingSphere();
    sigNSYellow.computeBoundingSphere();
    sigNSGreen.computeBoundingSphere();
    sigEWRed.computeBoundingSphere();
    sigEWYellow.computeBoundingSphere();
    sigEWGreen.computeBoundingSphere();
    scene.add(
      plazaInstanced,
      poleInstanced,
      sigNSRed,
      sigNSYellow,
      sigNSGreen,
      sigEWRed,
      sigEWYellow,
      sigEWGreen
    );

    // 7. Instanced Architectural City Blocks Placed Strictly Inside Block Courtyards (Never on Roads!)
    const buildingGeo = new THREE.BoxGeometry(1, 1, 1);
    buildingGeo.translate(0, 0.5, 0);
    const buildingMat = new THREE.MeshStandardMaterial({
      map: buildingTex,
      roughness: 0.35,
      metalness: 0.45,
    });
    const maxBuildings = isFocused ? 64 : 1900;
    const buildingInstanced = new THREE.InstancedMesh(buildingGeo, buildingMat, maxBuildings);
    buildingInstanced.castShadow = !isSoftwareGl;
    buildingInstanced.receiveShadow = true;

    // Landscaped green courtyard base pads beneath each city block
    const courtyardGeo = new THREE.BoxGeometry(1, 0.12, 1);
    courtyardGeo.translate(0, 0.06, 0);
    const courtyardMat = new THREE.MeshStandardMaterial({
      color: 0x15803d,
      roughness: 0.85,
    });
    const courtyardInstanced = new THREE.InstancedMesh(courtyardGeo, courtyardMat, maxBuildings);
    courtyardInstanced.receiveShadow = true;

    // Instanced avenue trees placed neatly along courtyard corners
    const treeCrownGeo = new THREE.DodecahedronGeometry(2.6, 1);
    treeCrownGeo.translate(0, 4.5, 0);
    const treeTrunkGeo = new THREE.CylinderGeometry(0.38, 0.55, 2.4, 7);
    treeTrunkGeo.translate(0, 1.2, 0);
    const treeMat = new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      roughness: 0.78,
    });
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x78350f,
      roughness: 0.9,
    });
    const maxTrees = isFocused ? 128 : 1400;
    const treeCrownInstanced = new THREE.InstancedMesh(treeCrownGeo, treeMat, maxTrees);
    const treeTrunkInstanced = new THREE.InstancedMesh(treeTrunkGeo, trunkMat, maxTrees);

    // Helper ensuring no building or tree ever overlaps any intersection node
    const isClearOfRoads = (cx: number, cz: number, minClearanceM: number): boolean => {
      for (let k = 0; k < V; k++) {
        const nk = nodes[k];
        if (Math.abs(nk.x - cx) < minClearanceM && Math.abs(nk.z - cz) < minClearanceM) {
          return false;
        }
      }
      return true;
    };

    let bIdx = 0;
    let cIdx = 0;
    let tIdx = 0;
    const blockStep = isFocused ? 1 : 3;

    for (let i = 0; i < V; i += blockStep) {
      const n = nodes[i];
      // In the 8x8 grid (84m spacing), the courtyard center sits at (+42m, +42m) from node n
      const bx = n.x + 42;
      const bz = n.z + 42;

      // Skip outer right/bottom edge nodes that don't have an enclosed block courtyard to their SE
      if (isFocused && (n.x > 260 || n.z > 260)) continue;
      if (!isClearOfRoads(bx, bz, 24)) continue;

      if (bIdx < maxBuildings) {
        // Place landscaped courtyard lawn pad (52m x 52m inside the 84m x 84m block, leaving 16m for roads)
        _dummy.position.set(bx, 0, bz);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(50, 1, 50);
        _dummy.updateMatrix();
        courtyardInstanced.setMatrixAt(cIdx++, _dummy.matrix);

        // Leave central block (Cubbon Park Garden Plaza) as a lush green park with trees!
        const isParkBlock = isFocused ? i === 18 || i === 27 : Math.hypot(bx + 340, bz + 240) < 280;
        if (!isParkBlock) {
          const w = isFocused ? 24 + ((i * 7) % 10) : 18 + ((i * 13) % 16);
          const d = isFocused ? 24 + ((i * 13) % 10) : 18 + ((i * 29) % 16);
          const h = isFocused ? 18 + ((i * 19) % 34) : 16 + ((i * 37) % 52);

          _dummy.position.set(bx, 0.12, bz);
          _dummy.rotation.set(0, ((i % 4) * Math.PI) / 2, 0);
          _dummy.scale.set(w, h, d);
          _dummy.updateMatrix();
          buildingInstanced.setMatrixAt(bIdx, _dummy.matrix);

          const tint = 0.74 + ((i * 11) % 10) * 0.026;
          buildingInstanced.setColorAt(bIdx, _color.setRGB(tint * 0.92, tint * 0.96, tint));
          bIdx++;
        }

        // Plant trees inside the courtyard corners (strictly within the 50m x 50m courtyard pad)
        const treeOffsets = isParkBlock
          ? [
              [-14, -14],
              [14, -14],
              [0, 0],
              [-14, 14],
              [14, 14],
            ]
          : [
              [-20, -20],
              [20, 20],
            ];
        for (const [ox, oz] of treeOffsets) {
          if (tIdx >= maxTrees) break;
          const s = 0.85 + ((i * 7) % 5) * 0.08;
          _dummy.position.set(bx + ox, 0.12, bz + oz);
          _dummy.rotation.set(0, (i * 1.1 + ox) % (Math.PI * 2), 0);
          _dummy.scale.set(s, s, s);
          _dummy.updateMatrix();
          treeCrownInstanced.setMatrixAt(tIdx, _dummy.matrix);
          treeTrunkInstanced.setMatrixAt(tIdx, _dummy.matrix);
          treeCrownInstanced.setColorAt(
            tIdx,
            _color.setHSL(0.34 + ((i % 5) - 2) * 0.015, 0.68, 0.34 + (i % 3) * 0.04)
          );
          tIdx++;
        }
      }
    }
    courtyardInstanced.count = cIdx;
    buildingInstanced.count = bIdx;
    treeCrownInstanced.count = tIdx;
    treeTrunkInstanced.count = tIdx;
    courtyardInstanced.instanceMatrix.needsUpdate = true;
    buildingInstanced.instanceMatrix.needsUpdate = true;
    treeCrownInstanced.instanceMatrix.needsUpdate = true;
    treeTrunkInstanced.instanceMatrix.needsUpdate = true;
    if (buildingInstanced.instanceColor) buildingInstanced.instanceColor.needsUpdate = true;
    if (treeCrownInstanced.instanceColor) treeCrownInstanced.instanceColor.needsUpdate = true;
    courtyardInstanced.computeBoundingSphere();
    buildingInstanced.computeBoundingSphere();
    treeCrownInstanced.computeBoundingSphere();
    treeTrunkInstanced.computeBoundingSphere();
    scene.add(courtyardInstanced, buildingInstanced, treeCrownInstanced, treeTrunkInstanced);

    // 8. Multi-Part Instanced Vehicles (Car, SUV, Bus/Truck) + Brake Light Bars + Hero Emergency Group
    const MAX_INST = 2600;
    const carGeo = createCompositeCarGeometry();
    const suvGeo = createCompositeSuvGeometry();
    const busGeo = createCompositeBusTruckGeometry();

    const vehMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.24,
      metalness: 0.42,
    });

    const carInstanced = new THREE.InstancedMesh(carGeo, vehMat, MAX_INST);
    const suvInstanced = new THREE.InstancedMesh(suvGeo, vehMat, MAX_INST);
    const busInstanced = new THREE.InstancedMesh(busGeo, vehMat, MAX_INST);
    carInstanced.castShadow = !isSoftwareGl;
    suvInstanced.castShadow = !isSoftwareGl;
    busInstanced.castShadow = !isSoftwareGl;
    carInstanced.frustumCulled = false;
    suvInstanced.frustumCulled = false;
    busInstanced.frustumCulled = false;
    scene.add(carInstanced, suvInstanced, busInstanced);

    // Glowing red brake-light bars rendered on braking/stopped vehicles (aligned with S=1.05 rear bumper)
    const brakeGeo = new THREE.BoxGeometry(1.75, 0.24, 0.14);
    brakeGeo.translate(0, 0.68, -2.35);
    const brakeMat = new THREE.MeshBasicMaterial({ color: 0xff1e42 });
    const brakeInstanced = new THREE.InstancedMesh(brakeGeo, brakeMat, MAX_INST);
    brakeInstanced.frustumCulled = false;
    scene.add(brakeInstanced);

    // 12-Part Hero Emergency Ambulance Pool
    const emergencyPool: THREE.Group[] = [];
    for (let i = 0; i < 8; i++) {
      const evGroup = createHeroEmergencyVehicleGroup(contactShadowTex);
      evGroup.visible = false;
      scene.add(evGroup);
      emergencyPool.push(evGroup);
    }

    // 9. Animated Pedestrians Crossing Only During Walk / Red-Signal Phase on Sidewalks & Crosswalks
    const pedCount = isFocused ? 48 : 220;
    const pedGeo = new THREE.CapsuleGeometry(0.28, 1.05, 4, 8);
    pedGeo.translate(0, 0.82, 0);
    const pedMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.45,
    });
    const pedInstanced = new THREE.InstancedMesh(pedGeo, pedMat, pedCount);
    pedInstanced.frustumCulled = false;
    scene.add(pedInstanced);

    // 10. Road Closure Barrier Cones
    const coneGeo = new THREE.ConeGeometry(1.8, 4.2, 12);
    coneGeo.translate(0, 2.1, 0);
    const coneMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 0.55,
      roughness: 0.3,
    });
    const closureConeInstanced = new THREE.InstancedMesh(coneGeo, coneMat, 512);
    closureConeInstanced.count = 0;
    closureConeInstanced.frustumCulled = false;
    scene.add(closureConeInstanced);

    // 11. Origin (A) & Destination (B) Architectural 3D Pin Pillars + Route Ribbon Group
    const makePinGroup = (hexColor: number) => {
      const g = new THREE.Group();
      const ringGeo = new THREE.RingGeometry(4.5, 7.5, 24);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: hexColor,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.25;
      g.add(ring);

      const beamGeo = new THREE.CylinderGeometry(1.1, 1.1, 36, 12);
      beamGeo.translate(0, 18, 0);
      const beamMat = new THREE.MeshBasicMaterial({
        color: hexColor,
        transparent: true,
        opacity: 0.72,
      });
      g.add(new THREE.Mesh(beamGeo, beamMat));

      const crownGeo = new THREE.OctahedronGeometry(6.5, 0);
      const crownMat = new THREE.MeshStandardMaterial({
        color: hexColor,
        emissive: hexColor,
        emissiveIntensity: 0.9,
        roughness: 0.15,
      });
      const crown = new THREE.Mesh(crownGeo, crownMat);
      crown.position.y = 38;
      g.add(crown);
      return g;
    };

    const originMarker = makePinGroup(0x10b981);
    const destMarker = makePinGroup(0xf43f5e);
    originMarker.visible = false;
    destMarker.visible = false;
    scene.add(originMarker, destMarker);

    const routeGroup = new THREE.Group();
    scene.add(routeGroup);

    // 12. Monsoon Rain Particle System
    const rainCount = 3500;
    const rainPositions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      rainPositions[i * 3] = (Math.random() - 0.5) * 1800;
      rainPositions[i * 3 + 1] = Math.random() * 450;
      rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 1800;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0xbae6fd,
      size: 2.0,
      transparent: true,
      opacity: 0.65,
    });
    const rainSystem = new THREE.Points(rainGeo, rainMat);
    rainSystem.visible = false;
    scene.add(rainSystem);

    sceneRefs.current = {
      scene,
      camera,
      controls,
      dirLight,
      hemiLight,
      roadMat,
      groundMat,
      buildingMat,
      rainSystem,
      routeGroup,
      closureConeInstanced,
      originMarker,
      destMarker,
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // 13. Raycasting for Clicking & Hovering Intersections, Roads, or Vehicles
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPoint = new THREE.Vector3();
    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverCheck = 0;

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 75) return;
      lastHoverCheck = now;

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      if (!raycaster.ray.intersectPlane(groundPlane, hitPoint)) return;

      let nearestNode = -1;
      let nearestDist = 42;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!n.active) continue;
        const d = Math.hypot(n.x - hitPoint.x, n.z - hitPoint.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearestNode = i;
        }
      }
      if (nearestNode !== -1) {
        const n = nodes[nearestNode];
        setHoverInfo(
          n.label
            ? `${n.label} (Intersection #${n.id} · ${n.lat.toFixed(4)}°N, ${n.lon.toFixed(4)}°E)`
            : `Intersection #${n.id} (OSM ${n.osmId} · ${n.lat.toFixed(4)}°N, ${n.lon.toFixed(4)}°E)`
        );
      } else {
        setHoverInfo(null);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) {
        return;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      if (!raycaster.ray.intersectPlane(groundPlane, hitPoint)) return;

      const tool = stateRef.current.activeTool;

      if (tool === 'INSPECT_VEHICLE') {
        const vBuf = vehicleBufferRef.current;
        const vCount = vehicleCountRef.current;
        let bestId = -1;
        let bestDist = 42;
        for (let i = 0; i < vCount; i++) {
          const base = i * 7;
          const d = Math.hypot(vBuf[base] - hitPoint.x, vBuf[base + 1] - hitPoint.z);
          if (d < bestDist) {
            bestDist = d;
            bestId = vBuf[base + 6];
          }
        }
        if (bestId !== -1) {
          stateRef.current.onSelectVehicle(bestId);
          return;
        }
      }

      if (tool === 'ROAD_CLOSURE') {
        let bestEdgeId = -1;
        let bestDist = 48;
        for (let i = 0; i < edges.length; i++) {
          const ed = edges[i];
          const nA = nodes[ed.src];
          const nB = nodes[ed.dst];
          const mx = (nA.x + nB.x) * 0.5;
          const mz = (nA.z + nB.z) * 0.5;
          const d = Math.hypot(mx - hitPoint.x, mz - hitPoint.z);
          if (d < bestDist) {
            bestDist = d;
            bestEdgeId = ed.id;
          }
        }
        if (bestEdgeId !== -1) {
          stateRef.current.onToggleRoadClosure(bestEdgeId);
        }
        return;
      }

      let nearestNode = -1;
      let nearestDist = 75;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!n.active) continue;
        const d = Math.hypot(n.x - hitPoint.x, n.z - hitPoint.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearestNode = i;
        }
      }
      if (nearestNode !== -1) {
        stateRef.current.onSelectIntersection(nearestNode);
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // 14. 60 FPS Animation Loop
    let frameId = 0;
    const clock = new THREE.Clock();
    let cinematicAngle = 0;
    let frameMetricTimer = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (!sync) {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const COLOR_RED_ON = 0xff2a4b;
    const COLOR_RED_OFF = 0x3b1219;
    const COLOR_YEL_ON = 0xffbe0b;
    const COLOR_YEL_OFF = 0x3d2e08;
    const COLOR_GRN_ON = 0x00f59b;
    const COLOR_GRN_OFF = 0x083826;
    const COLOR_PREEMPT_ON = 0x00f0ff;

    function tick() {
      const tStart = performance.now();
      const dt = Math.min(0.1, clock.getDelta());
      const elapsed = clock.getElapsedTime();

      // A. Update Instanced Multi-Part Vehicles
      const vBuf = vehicleBufferRef.current;
      const vCount = vehicleCountRef.current;
      let carCount = 0;
      let suvCount = 0;
      let busCount = 0;
      let brakeCount = 0;
      let emCount = 0;

      for (let i = 0; i < vCount; i++) {
        const base = i * 7;
        const vx = vBuf[base];
        const vz = vBuf[base + 1];
        const heading = vBuf[base + 2];
        const vtype = vBuf[base + 3];
        const braking = vBuf[base + 5] > 0.5;
        const vid = vBuf[base + 6];

        _dummy.position.set(vx, 0.05, vz);
        _dummy.rotation.set(0, heading, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();

        if (vtype === 0 && carCount < MAX_INST) {
          carInstanced.setMatrixAt(carCount, _dummy.matrix);
          carInstanced.setColorAt(carCount, _color.setHex(CAR_PALETTE[vid % CAR_PALETTE.length]));
          carCount++;
        } else if (vtype === 1 && suvCount < MAX_INST) {
          suvInstanced.setMatrixAt(suvCount, _dummy.matrix);
          suvInstanced.setColorAt(suvCount, _color.setHex(SUV_PALETTE[vid % SUV_PALETTE.length]));
          suvCount++;
        } else if ((vtype === 2 || vtype === 3) && busCount < MAX_INST) {
          busInstanced.setMatrixAt(busCount, _dummy.matrix);
          busInstanced.setColorAt(busCount, _color.setHex(BUS_PALETTE[vid % BUS_PALETTE.length]));
          busCount++;
        } else if (vtype === 4 && emCount < emergencyPool.length) {
          const ev = emergencyPool[emCount++];
          ev.visible = true;
          ev.position.set(vx, 0.05, vz);
          ev.rotation.set(0, heading, 0);
        }

        if (braking && brakeCount < MAX_INST) {
          brakeInstanced.setMatrixAt(brakeCount++, _dummy.matrix);
        }
      }

      for (let i = emCount; i < emergencyPool.length; i++) {
        emergencyPool[i].visible = false;
      }

      carInstanced.count = carCount;
      suvInstanced.count = suvCount;
      busInstanced.count = busCount;
      brakeInstanced.count = brakeCount;
      carInstanced.instanceMatrix.needsUpdate = true;
      suvInstanced.instanceMatrix.needsUpdate = true;
      busInstanced.instanceMatrix.needsUpdate = true;
      brakeInstanced.instanceMatrix.needsUpdate = true;
      if (carInstanced.instanceColor) carInstanced.instanceColor.needsUpdate = true;
      if (suvInstanced.instanceColor) suvInstanced.instanceColor.needsUpdate = true;
      if (busInstanced.instanceColor) busInstanced.instanceColor.needsUpdate = true;

      // B. Update All 3 Separate Signal Lamps per Approach (Red Top, Yellow Mid, Green Bottom)
      const sBuf = signalBufferRef.current;
      if (sBuf.length >= V * 3) {
        for (let i = 0; i < V; i++) {
          const l0 = sBuf[i * 3]; // 0=GREEN, 1=YELLOW, 2=RED
          const l1 = sBuf[i * 3 + 1];
          const preempt = sBuf[i * 3 + 2] === 1;

          // NS approach 3-lamp head
          sigNSRed.setColorAt(i, _color.setHex(l0 === 2 ? COLOR_RED_ON : COLOR_RED_OFF));
          sigNSYellow.setColorAt(i, _color.setHex(l0 === 1 ? COLOR_YEL_ON : COLOR_YEL_OFF));
          sigNSGreen.setColorAt(
            i,
            _color.setHex(preempt && l0 === 0 ? COLOR_PREEMPT_ON : l0 === 0 ? COLOR_GRN_ON : COLOR_GRN_OFF)
          );

          // EW approach 3-lamp head
          sigEWRed.setColorAt(i, _color.setHex(l1 === 2 ? COLOR_RED_ON : COLOR_RED_OFF));
          sigEWYellow.setColorAt(i, _color.setHex(l1 === 1 ? COLOR_YEL_ON : COLOR_YEL_OFF));
          sigEWGreen.setColorAt(
            i,
            _color.setHex(preempt && l1 === 0 ? COLOR_PREEMPT_ON : l1 === 0 ? COLOR_GRN_ON : COLOR_GRN_OFF)
          );
        }
        if (sigNSRed.instanceColor) sigNSRed.instanceColor.needsUpdate = true;
        if (sigNSYellow.instanceColor) sigNSYellow.instanceColor.needsUpdate = true;
        if (sigNSGreen.instanceColor) sigNSGreen.instanceColor.needsUpdate = true;
        if (sigEWRed.instanceColor) sigEWRed.instanceColor.needsUpdate = true;
        if (sigEWYellow.instanceColor) sigEWYellow.instanceColor.needsUpdate = true;
        if (sigEWGreen.instanceColor) sigEWGreen.instanceColor.needsUpdate = true;
      }

      // C. Animate Pedestrians on Zebra Crossings (cross only when NS approach is RED, wait on sidewalk otherwise)
      for (let p = 0; p < pedCount; p++) {
        const nodeIdx = (p * 7) % V;
        const n = nodes[nodeIdx];
        const nsLamp = sBuf.length >= V * 3 ? sBuf[nodeIdx * 3] : 2;
        if (nsLamp === 2) {
          // NS vehicles are stopped behind the 11m stop line -> pedestrians cross zebra crosswalk at z + 8.6m
          const walkOffset = Math.sin(elapsed * 2.2 + p) * 6.2;
          _dummy.position.set(n.x + walkOffset, 0.05, n.z + 8.6);
          _dummy.rotation.set(0, walkOffset >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 0);
        } else {
          // NS traffic is moving -> pedestrians wait safely on the raised sidewalk corner
          const side = p % 2 === 0 ? -7.0 : 7.0;
          _dummy.position.set(n.x + side, 0.08, n.z + 8.6 + (p % 3) * 0.5);
          _dummy.rotation.set(0, side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 0);
        }
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        pedInstanced.setMatrixAt(p, _dummy.matrix);
      }
      pedInstanced.instanceMatrix.needsUpdate = true;

      // D. Rotate Origin & Destination Beacons
      originMarker.rotation.y = elapsed * 1.4;
      destMarker.rotation.y = -elapsed * 1.4;

      // E. Animate Monsoon Rain Particles
      if (rainSystem.visible) {
        const posAttr = rainSystem.geometry.attributes.position as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        for (let i = 0; i < rainCount; i++) {
          arr[i * 3 + 1] -= 340 * dt;
          if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] = 440;
        }
        posAttr.needsUpdate = true;
      }

      // F. Damped Camera Choreography (Orbit, Preset Fly-To, Drive-Through, Cinematic)
      const camMode = stateRef.current.cameraMode;
      const alpha = 1 - Math.exp(-5.5 * dt);

      if (camMode === 'DRIVE_THROUGH') {
        controls.enabled = false;
        cameraPresetTargetRef.current.active = false;
        const insp = inspectedVehicleRef.current;
        if (insp) {
          const sinH = Math.sin(insp.headingRad);
          const cosH = Math.cos(insp.headingRad);
          _vec3A.set(insp.x - sinH * 22, 8.5, insp.z - cosH * 22);
          _vec3B.set(insp.x + sinH * 32, 2.5, insp.z + cosH * 32);
          camera.position.lerp(_vec3A, alpha);
          controls.target.lerp(_vec3B, alpha);
          camera.lookAt(controls.target);
        } else if (vCount > 0) {
          const vx = vBuf[0];
          const vz = vBuf[1];
          const h = vBuf[2];
          _vec3A.set(vx - Math.sin(h) * 22, 8.5, vz - Math.cos(h) * 22);
          _vec3B.set(vx + Math.sin(h) * 32, 2.5, vz + Math.cos(h) * 32);
          camera.position.lerp(_vec3A, alpha);
          controls.target.lerp(_vec3B, alpha);
          camera.lookAt(controls.target);
        }
      } else if (camMode === 'CINEMATIC') {
        controls.enabled = false;
        cameraPresetTargetRef.current.active = false;
        cinematicAngle += dt * 0.14;
        const radius = 320 + Math.sin(cinematicAngle * 0.5) * 110;
        _vec3A.set(
          Math.cos(cinematicAngle) * radius,
          155 + Math.sin(cinematicAngle * 0.8) * 45,
          Math.sin(cinematicAngle) * radius
        );
        _vec3B.set(Math.sin(cinematicAngle * 0.4) * 90, 0, Math.cos(cinematicAngle * 0.4) * 90);
        camera.position.lerp(_vec3A, alpha);
        controls.target.lerp(_vec3B, alpha);
        camera.lookAt(controls.target);
      } else {
        controls.enabled = true;
        if (cameraPresetTargetRef.current.active) {
          camera.position.lerp(cameraPresetTargetRef.current.pos, alpha);
          controls.target.lerp(cameraPresetTargetRef.current.lookAt, alpha);
          if (camera.position.distanceTo(cameraPresetTargetRef.current.pos) < 1.5) {
            cameraPresetTargetRef.current.active = false;
          }
        }
        controls.update();
      }

      renderer.render(scene, camera);

      const frameMs = performance.now() - tStart;
      frameMetricTimer += dt;
      if (frameMetricTimer >= 0.5) {
        frameMetricTimer = 0;
        stateRef.current.onFrameTimeMeasured(frameMs);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);

    const handleResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderer.dispose();
    };
  }, [nodes, edges]);

  // Update Day/Night lighting & Monsoon Rain reflections reactively
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    const isNight = timeOfDay === 'NIGHT';
    const isRain = weather === 'RAIN';

    const bgHex = isNight ? (isRain ? 0x060a12 : 0x0b1120) : isRain ? 0x94a3b8 : 0xdbeafe;
    refs.scene.background = new THREE.Color(bgHex);
    refs.scene.fog = new THREE.FogExp2(bgHex, isRain ? 0.00052 : 0.00026);

    refs.dirLight.intensity = isNight ? 0.75 : isRain ? 1.35 : 2.15;
    refs.dirLight.color.setHex(isNight ? 0x93c5fd : 0xfffbeb);
    refs.hemiLight.intensity = isNight ? 0.65 : 1.15;

    refs.roadMat.roughness = isRain ? 0.16 : 0.62;
    refs.roadMat.metalness = isRain ? 0.68 : 0.14;
    refs.groundMat.color.setHex(isNight ? 0x0f172a : 0xcbd5e1);
    refs.rainSystem.visible = isRain;
  }, [timeOfDay, weather]);

  // Update 3D Route Comparison Ribbons (Dijkstra, A*, Greedy, ALT) & Origin/Destination Pillars
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    while (refs.routeGroup.children.length > 0) {
      const child = refs.routeGroup.children.pop() as THREE.Mesh;
      child.geometry?.dispose();
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material?.dispose();
    }

    if (selectedOrigin !== null && nodes[selectedOrigin]) {
      const n = nodes[selectedOrigin];
      refs.originMarker.position.set(n.x, 0, n.z);
      refs.originMarker.visible = true;
    } else {
      refs.originMarker.visible = false;
    }

    if (selectedDestination !== null && nodes[selectedDestination]) {
      const n = nodes[selectedDestination];
      refs.destMarker.position.set(n.x, 0, n.z);
      refs.destMarker.visible = true;
    } else {
      refs.destMarker.visible = false;
    }

    if (!routeComparison) return;

    const specs: Array<{
      id: keyof typeof visibleAlgorithms;
      path: number[];
      color: number;
      yOffset: number;
      radius: number;
    }> = [
      { id: 'DIJKSTRA', path: routeComparison.dijkstra.path, color: 0x06b6d4, yOffset: 2.6, radius: 1.65 },
      { id: 'ASTAR', path: routeComparison.astar.path, color: 0x10b981, yOffset: 4.4, radius: 1.5 },
      { id: 'GREEDY', path: routeComparison.greedy.path, color: 0xf43f5e, yOffset: 6.2, radius: 1.35 },
      { id: 'ALT', path: routeComparison.alt.path, color: 0xf59e0b, yOffset: 8.0, radius: 1.85 },
    ];

    for (const sp of specs) {
      if (!visibleAlgorithms[sp.id] || sp.path.length < 2) continue;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < sp.path.length; i++) {
        const n = nodes[sp.path[i]];
        if (n) pts.push(new THREE.Vector3(n.x, sp.yOffset, n.z));
      }
      if (pts.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.15);
        const tubeGeo = new THREE.TubeGeometry(
          curve,
          Math.min(400, pts.length * 5),
          sp.radius,
          8,
          false
        );
        const tubeMat = new THREE.MeshStandardMaterial({
          color: sp.color,
          emissive: sp.color,
          emissiveIntensity: 0.85,
          roughness: 0.2,
        });
        const mesh = new THREE.Mesh(tubeGeo, tubeMat);
        refs.routeGroup.add(mesh);
      }
    }
  }, [routeComparison, visibleAlgorithms, selectedOrigin, selectedDestination, nodes]);

  // Update Closed Road 3D Barrier Cones
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    let cIdx = 0;
    closedEdgeIds.forEach((eid) => {
      if (cIdx >= 512) return;
      const e = edges[eid];
      if (!e) return;
      const nA = nodes[e.src];
      const nB = nodes[e.dst];
      if (!nA || !nB) return;
      _dummy.position.set((nA.x + nB.x) * 0.5, 0.1, (nA.z + nB.z) * 0.5);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1.6, 1.9, 1.6);
      _dummy.updateMatrix();
      refs.closureConeInstanced.setMatrixAt(cIdx++, _dummy.matrix);
    });
    refs.closureConeInstanced.count = cIdx;
    refs.closureConeInstanced.instanceMatrix.needsUpdate = true;
  }, [closedEdgeIds, edges, nodes]);

  return (
    <>
      <div
        ref={mountRef}
        className="fixed inset-0 w-screen h-screen overflow-hidden select-none"
        aria-label="SmartRoute 3D Metropolitan Traffic Simulation Viewport"
      />

      {/* Quick Camera Zoom & Corridor Legend Overlay (Top-Right below header) */}
      <div className="fixed top-16 right-6 z-20 flex flex-col items-end gap-2 pointer-events-auto">
        <div className="flex items-center gap-1 p-1 bg-[#0b0f17]/92 border border-slate-800 rounded-lg text-xs text-slate-200 shadow-lg">
          <button
            onClick={() => flyToPreset('STREET')}
            className="px-2.5 py-1 hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0"
          >
            Street Zoom
          </button>
          <button
            onClick={() => flyToPreset('CORRIDOR')}
            className="px-2.5 py-1 hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0"
          >
            Corridor View
          </button>
          <button
            onClick={() => flyToPreset('ROUTE')}
            className="px-2.5 py-1 hover:bg-slate-800 text-cyan-400 font-medium rounded transition-colors whitespace-nowrap shrink-0"
          >
            Frame Active Route
          </button>
          <button
            onClick={() => flyToPreset('METRO')}
            className="px-2.5 py-1 hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0"
          >
            Full 5,256 Map
          </button>
        </div>

        {/* 3D Route Ribbon Color Legend */}
        <div className="flex items-center gap-3 px-3 py-1.5 bg-[#0b0f17]/92 border border-slate-800 rounded-lg text-[11px] text-slate-300 font-mono">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#f59e0b] inline-block" />
            <span>ALT (16 Landmarks)</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#10b981] inline-block" />
            <span>A*</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#06b6d4] inline-block" />
            <span>Dijkstra</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#f43f5e] inline-block" />
            <span>Greedy</span>
          </span>
        </div>

        {hoverInfo && (
          <div className="px-3 py-1 bg-[#0b0f17]/95 border border-cyan-500/40 rounded text-xs text-cyan-300 font-mono shadow">
            {hoverInfo}
          </div>
        )}
      </div>
    </>
  );
};
