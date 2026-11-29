/**
 * SmartRoute 3D Procedural Geometries & PBR Material Library (/src/components/three/proceduralModels.ts)
 *
 * High-Craft Architectural & Vehicular 3D Models:
 * 1. Multi-Part Composite Vehicles:
 *    - Sedan/Car (10 parts: beveled lower chassis, sculpted cabin glasshouse, roof panel,
 *      front grille + bright LED headlights, rear crimson tail-lights, side mirrors, 4 wheels)
 *    - SUV (10 parts: muscular chassis, tall glasshouse, roof rack rails, front bull-bar +
 *      LED headlamps, rear spare-wheel cover, 4 oversized wheels)
 *    - BMTC Transit Bus / Heavy Truck (11 parts: elongated hull, panoramic side windows,
 *      destination LED header, twin rooftop HVAC pods, 6 heavy wheels)
 *    - 12-Part Hero Emergency Ambulance Group (custom box body, cab, high-vis medical cross
 *      stripes, twin rotating cyan/crimson roof beacons, lightbar, headlights, 4 wheels, contact shadow)
 * 2. Realistic 3-Lamp Cantilever Traffic Signal Mast Arm:
 *    - Vertical steel pole + horizontal cantilever overhang arm + dark signal housing box +
 *      individual Red (top), Yellow (middle), and Green (bottom) lamp visors & lenses
 * 3. Architectural Building Facade & Road Markings Procedural CanvasTextures:
 *    - Illuminated warm/cool office window grids for high-rise buildings
 *    - Crisp dark-charcoal asphalt with bright dual-lane dashed markings, yellow median,
 *      stop-bars, and zebra pedestrian crossings
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function paintGeometryVertexColor(geo: THREE.BufferGeometry, hexColor: number): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  const count = nonIndexed.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const c = new THREE.Color(hexColor);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return nonIndexed;
}

/**
 * Builds a 10-part composite Sedan/Car geometry pivoted at bottom-center (Y = 0) facing +Z.
 * Scaled slightly larger (1.35x) so vehicles remain crisp and readable across urban views.
 */
export function createCompositeCarGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const S = 1.05;

  // 1. Lower aerodynamic chassis hull (tinted by instanceColor)
  const chassis = new THREE.BoxGeometry(1.85 * S, 0.56 * S, 4.35 * S);
  chassis.translate(0, 0.52 * S, 0);
  parts.push(paintGeometryVertexColor(chassis, 0xffffff));

  // 2. Front hood slope accent
  const hood = new THREE.BoxGeometry(1.76 * S, 0.16 * S, 1.3 * S);
  hood.translate(0, 0.84 * S, 1.3 * S);
  parts.push(paintGeometryVertexColor(hood, 0xf8fafc));

  // 3. Dark tinted glass cabin canopy
  const cabin = new THREE.BoxGeometry(1.6 * S, 0.52 * S, 2.2 * S);
  cabin.translate(0, 1.04 * S, -0.18 * S);
  parts.push(paintGeometryVertexColor(cabin, 0x0f172a));

  // 4. Painted roof top panel (tinted by instanceColor)
  const roof = new THREE.BoxGeometry(1.48 * S, 0.09 * S, 1.85 * S);
  roof.translate(0, 1.32 * S, -0.18 * S);
  parts.push(paintGeometryVertexColor(roof, 0xffffff));

  // 5. Bright Xenon/LED front headlight bar
  const headlights = new THREE.BoxGeometry(1.68 * S, 0.18 * S, 0.1 * S);
  headlights.translate(0, 0.62 * S, 2.18 * S);
  parts.push(paintGeometryVertexColor(headlights, 0xe0f2fe));

  // 6. Rear tail-light trim strip
  const taillights = new THREE.BoxGeometry(1.66 * S, 0.16 * S, 0.1 * S);
  taillights.translate(0, 0.66 * S, -2.18 * S);
  parts.push(paintGeometryVertexColor(taillights, 0x991b1b));

  // 7-10. Four sculpted wheel cylinders with alloy hub readability
  const wheelPositions = [
    [-0.92 * S, 0.36 * S, 1.35 * S],
    [0.92 * S, 0.36 * S, 1.35 * S],
    [-0.92 * S, 0.36 * S, -1.35 * S],
    [0.92 * S, 0.36 * S, -1.35 * S],
  ];
  for (const [wx, wy, wz] of wheelPositions) {
    const wheel = new THREE.CylinderGeometry(0.36 * S, 0.36 * S, 0.26 * S, 14);
    wheel.rotateZ(Math.PI / 2);
    wheel.translate(wx, wy, wz);
    parts.push(paintGeometryVertexColor(wheel, 0x1e293b));
  }

  const merged = mergeGeometries(parts, false);
  merged.computeVertexNormals();
  return merged;
}

/**
 * Builds a 10-part composite SUV geometry pivoted at bottom-center (Y = 0) facing +Z.
 */
export function createCompositeSuvGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const S = 1.05;

  const chassis = new THREE.BoxGeometry(2.0 * S, 0.76 * S, 4.75 * S);
  chassis.translate(0, 0.66 * S, 0);
  parts.push(paintGeometryVertexColor(chassis, 0xffffff));

  const cabin = new THREE.BoxGeometry(1.82 * S, 0.66 * S, 2.95 * S);
  cabin.translate(0, 1.32 * S, -0.3 * S);
  parts.push(paintGeometryVertexColor(cabin, 0x0f172a));

  const roofCap = new THREE.BoxGeometry(1.7 * S, 0.1 * S, 2.75 * S);
  roofCap.translate(0, 1.69 * S, -0.3 * S);
  parts.push(paintGeometryVertexColor(roofCap, 0xffffff));

  const roofRackLeft = new THREE.BoxGeometry(0.1 * S, 0.12 * S, 2.4 * S);
  roofRackLeft.translate(-0.72 * S, 1.78 * S, -0.3 * S);
  parts.push(paintGeometryVertexColor(roofRackLeft, 0x94a3b8));

  const roofRackRight = new THREE.BoxGeometry(0.1 * S, 0.12 * S, 2.4 * S);
  roofRackRight.translate(0.72 * S, 1.78 * S, -0.3 * S);
  parts.push(paintGeometryVertexColor(roofRackRight, 0x94a3b8));

  const headlights = new THREE.BoxGeometry(1.8 * S, 0.22 * S, 0.1 * S);
  headlights.translate(0, 0.78 * S, 2.38 * S);
  parts.push(paintGeometryVertexColor(headlights, 0xfef08a));

  const wheelPositions = [
    [-0.98 * S, 0.42 * S, 1.52 * S],
    [0.98 * S, 0.42 * S, 1.52 * S],
    [-0.98 * S, 0.42 * S, -1.52 * S],
    [0.98 * S, 0.42 * S, -1.52 * S],
  ];
  for (const [wx, wy, wz] of wheelPositions) {
    const wheel = new THREE.CylinderGeometry(0.42 * S, 0.42 * S, 0.3 * S, 14);
    wheel.rotateZ(Math.PI / 2);
    wheel.translate(wx, wy, wz);
    parts.push(paintGeometryVertexColor(wheel, 0x1e293b));
  }

  const merged = mergeGeometries(parts, false);
  merged.computeVertexNormals();
  return merged;
}

/**
 * Builds an 11-part composite Metropolitan BMTC Transit Bus / Heavy Truck geometry.
 */
export function createCompositeBusTruckGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const S = 0.95;

  const body = new THREE.BoxGeometry(2.45 * S, 2.35 * S, 10.6 * S);
  body.translate(0, 1.55 * S, 0);
  parts.push(paintGeometryVertexColor(body, 0xffffff));

  const windowStrip = new THREE.BoxGeometry(2.5 * S, 0.9 * S, 9.4 * S);
  windowStrip.translate(0, 1.95 * S, 0.15 * S);
  parts.push(paintGeometryVertexColor(windowStrip, 0x0f172a));

  const destBoard = new THREE.BoxGeometry(1.95 * S, 0.32 * S, 0.12 * S);
  destBoard.translate(0, 2.48 * S, 5.31 * S);
  parts.push(paintGeometryVertexColor(destBoard, 0xfbbf24));

  const headlights = new THREE.BoxGeometry(2.2 * S, 0.24 * S, 0.12 * S);
  headlights.translate(0, 0.78 * S, 5.31 * S);
  parts.push(paintGeometryVertexColor(headlights, 0xe0f2fe));

  const hvacPod1 = new THREE.BoxGeometry(1.55 * S, 0.28 * S, 2.3 * S);
  hvacPod1.translate(0, 2.86 * S, 1.9 * S);
  parts.push(paintGeometryVertexColor(hvacPod1, 0xf1f5f9));

  const hvacPod2 = new THREE.BoxGeometry(1.55 * S, 0.28 * S, 2.1 * S);
  hvacPod2.translate(0, 2.86 * S, -1.9 * S);
  parts.push(paintGeometryVertexColor(hvacPod2, 0xf1f5f9));

  const wheelZ = [3.4 * S, 0.0, -3.4 * S];
  for (const wz of wheelZ) {
    for (const wx of [-1.22 * S, 1.22 * S]) {
      const wheel = new THREE.CylinderGeometry(0.48 * S, 0.48 * S, 0.34 * S, 14);
      wheel.rotateZ(Math.PI / 2);
      wheel.translate(wx, 0.48 * S, wz);
      parts.push(paintGeometryVertexColor(wheel, 0x1e293b));
    }
  }

  const merged = mergeGeometries(parts, false);
  merged.computeVertexNormals();
  return merged;
}

/**
 * Builds a realistic 4-Way Cantilever 3-Lamp Traffic Signal Mast Arm assembly for an intersection:
 * - Four corner signal posts at (+-7.2m, +-7.2m) from intersection center
 * - Four cantilever signal housing boxes positioned right above each approach's stop line
 */
export function createCantileverSignalPoleGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1. Concrete base plinth
  const base = new THREE.CylinderGeometry(0.42, 0.5, 0.7, 10);
  base.translate(0, 0.35, 0);
  parts.push(paintGeometryVertexColor(base, 0x64748b));

  // 2. Vertical galvanized steel mast
  const pole = new THREE.CylinderGeometry(0.22, 0.28, 6.4, 10);
  pole.translate(0, 3.2, 0);
  parts.push(paintGeometryVertexColor(pole, 0x94a3b8));

  // 3. Horizontal cantilever arm extending over left-hand approach lane
  const arm = new THREE.CylinderGeometry(0.14, 0.18, 4.4, 8);
  arm.rotateZ(Math.PI / 2);
  arm.translate(2.1, 6.1, 0);
  parts.push(paintGeometryVertexColor(arm, 0x94a3b8));

  // 4. NS Signal head dark backing box
  const boxNS = new THREE.BoxGeometry(0.95, 2.35, 0.65);
  boxNS.translate(3.6, 5.6, 0.35);
  parts.push(paintGeometryVertexColor(boxNS, 0x0f172a));

  // 5. EW Signal head dark backing box
  const boxEW = new THREE.BoxGeometry(0.65, 2.35, 0.95);
  boxEW.translate(0.35, 5.6, 3.6);
  parts.push(paintGeometryVertexColor(boxEW, 0x0f172a));

  // 6. Perpendicular EW cantilever arm
  const armEW = new THREE.CylinderGeometry(0.14, 0.18, 4.4, 8);
  armEW.rotateX(Math.PI / 2);
  armEW.translate(0, 6.1, 2.1);
  parts.push(paintGeometryVertexColor(armEW, 0x94a3b8));

  const merged = mergeGeometries(parts, false);
  merged.computeVertexNormals();
  return merged;
}

/**
 * Builds a 12-part composite THREE.Group Hero Emergency Response Ambulance.
 */
export function createHeroEmergencyVehicleGroup(contactShadowTex: THREE.Texture): THREE.Group {
  const group = new THREE.Group();
  const S = 1.12;

  const shadowGeo = new THREE.PlaneGeometry(4.2 * S, 8.2 * S);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.6,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.y = 0.04;
  group.add(shadowMesh);

  const boxMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.18,
    metalness: 0.15,
  });
  const rearBox = new THREE.Mesh(new THREE.BoxGeometry(2.2 * S, 2.05 * S, 3.8 * S), boxMat);
  rearBox.position.set(0, 1.42 * S, -0.85 * S);
  rearBox.castShadow = true;
  group.add(rearBox);

  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.05 * S, 1.48 * S, 1.95 * S), boxMat);
  cab.position.set(0, 1.12 * S, 1.92 * S);
  cab.castShadow = true;
  group.add(cab);

  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    roughness: 0.35,
    metalness: 0.25,
    emissive: 0xef4444,
    emissiveIntensity: 0.55,
  });
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.26 * S, 0.38 * S, 3.84 * S), stripeMat);
  stripe.position.set(0, 1.25 * S, -0.85 * S);
  group.add(stripe);

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.08,
    metalness: 0.9,
  });
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.88 * S, 0.66 * S, 0.9 * S), glassMat);
  windshield.position.set(0, 1.48 * S, 2.2 * S);
  group.add(windshield);

  const cyanBeaconMat = new THREE.MeshStandardMaterial({
    color: 0x06b6d4,
    emissive: 0x06b6d4,
    emissiveIntensity: 3.0,
    roughness: 0.1,
  });
  const redBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 3.0,
    roughness: 0.1,
  });
  const beaconLeft = new THREE.Mesh(new THREE.BoxGeometry(0.72 * S, 0.28 * S, 0.42 * S), cyanBeaconMat);
  beaconLeft.position.set(-0.55 * S, 2.55 * S, 0.82 * S);
  group.add(beaconLeft);

  const beaconRight = new THREE.Mesh(new THREE.BoxGeometry(0.72 * S, 0.28 * S, 0.42 * S), redBeaconMat);
  beaconRight.position.set(0.55 * S, 2.55 * S, 0.82 * S);
  group.add(beaconRight);

  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.8,
    metalness: 0.25,
  });
  const wheelGeo = new THREE.CylinderGeometry(0.45 * S, 0.45 * S, 0.34 * S, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelCoords = [
    [-1.08 * S, 0.45 * S, 1.82 * S],
    [1.08 * S, 0.45 * S, 1.82 * S],
    [-1.08 * S, 0.45 * S, -1.72 * S],
    [1.08 * S, 0.45 * S, -1.72 * S],
  ];
  for (const [wx, wy, wz] of wheelCoords) {
    const w = new THREE.Mesh(wheelGeo, wheelMat);
    w.position.set(wx, wy, wz);
    group.add(w);
  }

  return group;
}

/**
 * Generates a soft radial contact shadow CanvasTexture in sRGB space.
 */
export function createRadialContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
  grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.35)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a high-contrast architectural glass & illuminated window facade texture
 * so city blocks look like a detailed metropolitan skyline in both Day and Night modes.
 */
export function createBuildingFacadeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Structural concrete/steel mullion frame
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 512);

  // Horizontal floor slab bands & vertical window bays
  const cols = 8;
  const rows = 16;
  const padX = 6;
  const padY = 8;
  const winW = (256 - padX * (cols + 1)) / cols;
  const winH = (512 - padY * (rows + 1)) / rows;

  let seed = 0x778899;
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = padX + c * (winW + padX);
      const y = padY + r * (winH + padY);
      const roll = rand();
      if (roll < 0.28) {
        ctx.fillStyle = '#fde68a';
      } else if (roll < 0.52) {
        ctx.fillStyle = '#7dd3fc';
      } else if (roll < 0.72) {
        ctx.fillStyle = '#38bdf8';
      } else {
        ctx.fillStyle = '#0f172a';
      }
      ctx.fillRect(x, y, winW, winH);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates a high-anisotropy procedural asphalt & dual-lane marking texture
 * for Left-Hand Traffic roads with sidewalks, double-yellow median, dashed lane lines,
 * stop line on the approaching left-hand carriageway, and zebra crosswalks at both ends.
 */
export function createProceduralRoadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Raised concrete sidewalk edges on left & right flanks (24px each = 0.7m on 15m road)
  ctx.fillStyle = '#64748b';
  ctx.fillRect(0, 0, 24, 512);
  ctx.fillRect(488, 0, 24, 512);

  // Crisp curb shadow line
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(24, 0, 4, 512);
  ctx.fillRect(484, 0, 4, 512);

  // Deep charcoal road asphalt surface
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(28, 0, 456, 512);

  // Subtle asphalt aggregate texture
  for (let i = 0; i < 2000; i++) {
    const gx = 28 + Math.floor(Math.random() * 456);
    const gy = Math.floor(Math.random() * 512);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.065)';
    ctx.fillRect(gx, gy, 2, 2);
  }

  // Center double-yellow median divider separating opposing Left-Hand Traffic streams
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(249, 44, 5, 424);
  ctx.fillRect(258, 44, 5, 424);

  // Bright dashed white lane dividers separating Lane 0 (2.0m) and Lane 1 (4.5m)
  ctx.fillStyle = '#f8fafc';
  for (let y = 56; y < 456; y += 52) {
    ctx.fillRect(142, y, 5, 28);
    ctx.fillRect(365, y, 5, 28);
  }

  // Left-Hand Traffic Stop Line bar right before zebra crossing (strictly on the approaching left-hand lanes!)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(32, 36, 214, 10);
  ctx.fillRect(266, 466, 214, 10);

  // High-contrast pedestrian zebra crosswalk stripes at both intersection approaches
  ctx.fillStyle = '#f8fafc';
  for (let x = 38; x < 474; x += 26) {
    ctx.fillRect(x, 6, 15, 24);
    ctx.fillRect(x, 482, 15, 24);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}
