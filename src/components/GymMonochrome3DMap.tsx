import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Aperture,
  Box,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Cpu,
  Eye,
  EyeOff,
  Layers,
  Map as MapIcon,
  MapPin,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { SceneLocation, SceneShot, SceneZone } from '../types/script';
import { FLOOR_TWO_ELEVATION, getZoneCenter3D } from '../utils/sceneDirectorUtils';
import { ObsidianSelect } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export type FloorViewMode = 'both' | 'floor1' | 'floor2';
export type CameraPresetMode = 'isometric' | 'top' | 'low';
export type MapRenderMode = '2d' | '3d' | 'off';

const MAP_MODE_STORAGE_KEY = 'cutline_scene_map_mode_v1';

function readSavedMapMode(): MapRenderMode {
  try {
    const raw = window.localStorage.getItem(MAP_MODE_STORAGE_KEY);
    if (raw === '2d' || raw === '3d' || raw === 'off') return raw;
  } catch {
    // Ignore storage access errors
  }
  return '2d';
}

interface GymMonochrome3DMapProps {
  location: SceneLocation;
  shots: SceneShot[];
  selectedZoneId: string | null;
  selectedShotId: string | null;
  onSelectZone: (zoneId: string | null) => void;
  onSelectShot: (shotId: string) => void;
  onToggleShotFilmed: (shotId: string) => void;
  onAddShotInZone: (zone: SceneZone) => void;
  fillContainer?: boolean;
}

const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _tmpUp = new THREE.Vector3(0, 1, 0);
const _tmpQuat = new THREE.Quaternion();
const _tmpMatrix = new THREE.Matrix4();
const _tmpScale = new THREE.Vector3(1, 1, 1);

function createPinBadgeTexture(
  label: string,
  isSelected: boolean,
  isFilmed: boolean,
  isImpossible: boolean
): THREE.CanvasTexture {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size / 2;
    const radius = 36;

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    if (isSelected) {
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = '#09090b';
      ctx.stroke();
    } else if (isFilmed) {
      ctx.fillStyle = '#27272a';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#a1a1aa';
      ctx.stroke();
    } else {
      ctx.fillStyle = '#09090b';
      ctx.fill();
      ctx.lineWidth = isImpossible ? 4.5 : 3;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }

    if (isImpossible && !isSelected) {
      ctx.beginPath();
      ctx.setLineDash([5, 4]);
      ctx.arc(cx, cy, radius + 5.5, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.fillStyle = isSelected ? '#09090b' : isFilmed ? '#d4d4d8' : '#ffffff';
    ctx.font = '700 34px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isFilmed ? '✓' : label.slice(0, 2), cx, cy + 1.5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createZoneLabelTexture(name: string, floor: 1 | 2): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(9, 9, 11, 0.9)';
    ctx.fillRect(8, 10, 368, 52);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(8, 10, 368, 52);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 20px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const shortName = name.split('&')[0].trim().toUpperCase();
    const text = `F${floor} · ${shortName}`;
    ctx.fillText(text, 192, 37, 344);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function addWireframeEdges(
  mesh: THREE.Mesh,
  lineMat: THREE.LineBasicMaterial,
  thresholdAngle = 25
): THREE.LineSegments {
  const edges = new THREE.EdgesGeometry(mesh.geometry, thresholdAngle);
  const segs = new THREE.LineSegments(edges, lineMat);
  mesh.add(segs);
  return segs;
}

// Ultra-lightweight matte monochrome 3D equipment using shared geometries & instancing
function buildLightweightEquipmentForZone(
  zone: SceneZone,
  mats: {
    darkMetal: THREE.MeshLambertMaterial;
    midGray: THREE.MeshLambertMaterial;
    lightArch: THREE.MeshLambertMaterial;
    glassMat: THREE.MeshBasicMaterial;
    turfMat: THREE.MeshLambertMaterial;
    wireLight: THREE.LineBasicMaterial;
    wireDim: THREE.LineBasicMaterial;
    emissiveStrip: THREE.MeshBasicMaterial;
  }
): THREE.Group {
  const group = new THREE.Group();
  const { x, z, width, depth } = zone.bounds;
  group.position.set(x, 0, z);

  const wHalf = width / 2;
  const dHalf = depth / 2;

  if (zone.zoneType === 'exterior') {
    const stepGeo = new THREE.BoxGeometry(width * 0.62, 0.16, 0.48);
    const steps = new THREE.InstancedMesh(stepGeo, mats.lightArch, 4);
    for (let s = 0; s < 4; s++) {
      _tmpVecA.set(0, 0.08 + s * 0.16, dHalf * 0.55 - s * 0.44);
      _tmpQuat.identity();
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      steps.setMatrixAt(s, _tmpMatrix);
    }
    steps.instanceMatrix.needsUpdate = true;
    steps.computeBoundingSphere();
    group.add(steps);

    const wallFrame = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.96, 3.4, 0.24),
      mats.lightArch
    );
    wallFrame.position.set(0, 1.7, -dHalf + 0.2);
    addWireframeEdges(wallFrame, mats.wireDim);
    group.add(wallFrame);

    const glassDoor = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.46, 2.55, 0.28),
      mats.glassMat
    );
    glassDoor.position.set(0, 1.32, -dHalf + 0.2);
    addWireframeEdges(glassDoor, mats.wireLight);
    group.add(glassDoor);
  } else if (zone.zoneType === 'entrance') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.35, 8), mats.lightArch);
    shaft.position.set(0, 1.18, 0);
    group.add(shaft);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.04, 6, 16), mats.lightArch);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 2.32, 0);
    group.add(ring);

    const barGeo = new THREE.CylinderGeometry(0.025, 0.025, 2.3, 5);
    const bars = new THREE.InstancedMesh(barGeo, mats.lightArch, 8);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      _tmpVecA.set(Math.cos(a) * 1.05, 1.15, Math.sin(a) * 1.05);
      _tmpQuat.identity();
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      bars.setMatrixAt(i, _tmpMatrix);
    }
    bars.instanceMatrix.needsUpdate = true;
    bars.computeBoundingSphere();
    group.add(bars);

    const kiosk = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.35, 0.4), mats.darkMetal);
    kiosk.position.set(-wHalf * 0.58, 0.68, dHalf * 0.35);
    addWireframeEdges(kiosk, mats.wireLight);
    group.add(kiosk);

    const led = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, 0.06, 0.14), mats.emissiveStrip);
    led.position.set(0, 3.1, 0);
    group.add(led);
  } else if (zone.zoneType === 'lounge') {
    // West side (-X): vending & locker bank; East side (+X): bar counter & stools; North (-Z): panoramic glass wall
    const lockers = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.05, 0.72), mats.darkMetal);
    lockers.position.set(-wHalf + 1.8, 1.025, 0.55);
    addWireframeEdges(lockers, mats.wireLight);
    group.add(lockers);

    const vending = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.95, 0.72), mats.midGray);
    vending.position.set(-wHalf + 3.85, 0.975, 0.55);
    addWireframeEdges(vending, mats.wireLight);
    group.add(vending);

    const counter = new THREE.Mesh(new THREE.BoxGeometry(width * 0.34, 1.05, 0.72), mats.lightArch);
    counter.position.set(wHalf - width * 0.22, 0.525, 0.55);
    addWireframeEdges(counter, mats.wireDim);
    group.add(counter);

    const stoolGeo = new THREE.CylinderGeometry(0.22, 0.18, 0.76, 8);
    const stools = new THREE.InstancedMesh(stoolGeo, mats.midGray, 4);
    for (let i = 0; i < 4; i++) {
      _tmpVecA.set(wHalf - width * 0.36 + i * (width * 0.095), 0.38, 1.25);
      _tmpQuat.identity();
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      stools.setMatrixAt(i, _tmpMatrix);
    }
    stools.instanceMatrix.needsUpdate = true;
    stools.computeBoundingSphere();
    group.add(stools);

    // North panoramic glass wall overlooking main cardio corridor
    const glassWall = new THREE.Mesh(new THREE.BoxGeometry(width * 0.96, 2.65, 0.07), mats.glassMat);
    glassWall.position.set(0, 1.35, -dHalf + 0.14);
    addWireframeEdges(glassWall, mats.wireLight);
    group.add(glassWall);
  } else if (zone.zoneType === 'cardio') {
    // Wood-plank corridor floor overlay + East-West dual facing treadmill rows + bikes on East end
    const woodDeck = new THREE.Mesh(new THREE.BoxGeometry(width * 0.97, 0.03, depth * 0.92), mats.midGray);
    woodDeck.position.set(0, 0.14, 0);
    addWireframeEdges(woodDeck, mats.wireDim);
    group.add(woodDeck);

    const perRow = 6;
    const totalTreads = perRow * 2;
    const decks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.84, 0.18, 1.82), mats.darkMetal, totalTreads);
    const consoles = new THREE.InstancedMesh(new THREE.BoxGeometry(0.78, 1.22, 0.18), mats.lightArch, totalTreads);
    let idx = 0;
    for (let row = 0; row < 2; row++) {
      const pz = row === 0 ? -dHalf * 0.52 : dHalf * 0.52;
      const consoleZOffset = row === 0 ? -0.78 : 0.78;
      for (let c = 0; c < perRow; c++) {
        const px = -wHalf * 0.84 + c * ((width * 0.66) / (perRow - 1));
        _tmpVecA.set(px, 0.24, pz);
        _tmpQuat.identity();
        _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
        decks.setMatrixAt(idx, _tmpMatrix);

        _tmpVecA.set(px, 0.8, pz + consoleZOffset);
        _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
        consoles.setMatrixAt(idx, _tmpMatrix);
        idx++;
      }
    }
    decks.instanceMatrix.needsUpdate = true;
    consoles.instanceMatrix.needsUpdate = true;
    decks.computeBoundingSphere();
    consoles.computeBoundingSphere();
    group.add(decks, consoles);

    // Bikes / ellipticals on East side of cardio alley
    const bikes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 1.1, 1.1), mats.darkMetal, 4);
    for (let b = 0; b < 4; b++) {
      const bx = wHalf * 0.55 + (b % 2) * 1.65;
      const bz = b < 2 ? -dHalf * 0.45 : dHalf * 0.45;
      _tmpVecA.set(bx, 0.65, bz);
      _tmpQuat.identity();
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      bikes.setMatrixAt(b, _tmpMatrix);
    }
    bikes.instanceMatrix.needsUpdate = true;
    bikes.computeBoundingSphere();
    group.add(bikes);

    // Overhead linear LED strips running East-West along central walkway
    const stripGeo = new THREE.BoxGeometry(width * 0.88, 0.07, 0.14);
    const strips = new THREE.InstancedMesh(stripGeo, mats.emissiveStrip, 2);
    for (let t = 0; t < 2; t++) {
      _tmpVecA.set(0, 3.65, (t === 0 ? -1 : 1) * (dHalf * 0.48));
      _tmpQuat.identity();
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      strips.setMatrixAt(t, _tmpMatrix);
    }
    strips.instanceMatrix.needsUpdate = true;
    strips.computeBoundingSphere();
    group.add(strips);
  } else if (zone.zoneType === 'free-weights') {
    // 1:1 East perimeter wall (+X): floor-to-ceiling mirror + high clerestory window strip + N-S dumbbell rack + 6 parallel benches
    const mirrorWall = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.35, depth * 0.94), mats.glassMat);
    mirrorWall.position.set(wHalf - 0.16, 1.2, 0);
    addWireframeEdges(mirrorWall, mats.wireLight);
    group.add(mirrorWall);

    const clerestory = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.65, depth * 0.92), mats.emissiveStrip);
    clerestory.position.set(wHalf - 0.16, 3.0, 0);
    group.add(clerestory);

    const rack = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.84, depth * 0.86), mats.darkMetal);
    rack.position.set(wHalf - 0.72, 0.42, 0);
    addWireframeEdges(rack, mats.wireLight);
    group.add(rack);

    const dbCount = 14;
    const dbs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.34, 6), mats.lightArch, dbCount);
    for (let i = 0; i < dbCount; i++) {
      const dz = -depth * 0.4 + (i / (dbCount - 1)) * (depth * 0.8);
      _tmpVecA.set(wHalf - 0.72, 0.9, dz);
      _tmpQuat.setFromAxisAngle(_tmpUp, Math.PI / 2);
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      dbs.setMatrixAt(i, _tmpMatrix);
    }
    dbs.instanceMatrix.needsUpdate = true;
    dbs.computeBoundingSphere();
    group.add(dbs);

    // 6 parallel adjustable benches to the West of the East dumbbell wall
    const benches = new THREE.InstancedMesh(new THREE.BoxGeometry(1.38, 0.5, 0.46), mats.midGray, 6);
    for (let b = 0; b < 6; b++) {
      const bz = -depth * 0.38 + (b / 5) * (depth * 0.76);
      _tmpVecA.set(wHalf - 2.95, 0.25, bz);
      _tmpQuat.identity();
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      benches.setMatrixAt(b, _tmpMatrix);
    }
    benches.instanceMatrix.needsUpdate = true;
    benches.computeBoundingSphere();
    group.add(benches);
  } else if (zone.zoneType === 'turf') {
    // North-East turf strip (N-S) + suspended circular ring LED lights + cable rig
    const turfSlab = new THREE.Mesh(new THREE.BoxGeometry(width * 0.44, 0.05, depth * 0.88), mats.turfMat);
    turfSlab.position.set(-width * 0.14, 0.09, 0);
    addWireframeEdges(turfSlab, mats.wireLight);
    group.add(turfSlab);

    const stripeGeo = new THREE.BoxGeometry(width * 0.4, 0.015, 0.06);
    const stripes = new THREE.InstancedMesh(stripeGeo, mats.emissiveStrip, 7);
    for (let i = 0; i < 7; i++) {
      _tmpVecA.set(-width * 0.14, 0.13, (i - 3) * (depth * 0.12));
      _tmpQuat.identity();
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      stripes.setMatrixAt(i, _tmpMatrix);
    }
    stripes.instanceMatrix.needsUpdate = true;
    stripes.computeBoundingSphere();
    group.add(stripes);

    // Functional cable crossover rig along East side of turf
    for (const side of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.46, 2.55, 0.48), mats.darkMetal);
      tower.position.set(wHalf - 1.15, 1.28, side * 1.75);
      addWireframeEdges(tower, mats.wireLight);
      group.add(tower);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 3.6), mats.lightArch);
    bridge.position.set(wHalf - 1.15, 2.52, 0);
    group.add(bridge);

    // Suspended circular ring LED lights overhead
    for (const rz of [-2.2, 2.0]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.05, 6, 20), mats.emissiveStrip);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(-width * 0.08, 3.65, rz);
      group.add(ring);
    }
  } else if (zone.zoneType === 'machines') {
    // Distinct lighter gray/white floor slab + 3x3 selectorized pin-loaded machine circuit
    const lightFloor = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.96, 0.04, depth * 0.94),
      mats.midGray
    );
    lightFloor.position.set(0, 0.13, 0);
    addWireframeEdges(lightFloor, mats.wireLight);
    group.add(lightFloor);

    const cols = 3;
    const rows = 3;
    const count = cols * rows;
    const stacks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.46, 1.82, 0.64), mats.darkMetal, count);
    const seats = new THREE.InstancedMesh(new THREE.BoxGeometry(0.56, 0.72, 0.72), mats.lightArch, count);
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const mx = -wHalf * 0.62 + c * (width * 0.31);
        const mz = -dHalf * 0.62 + r * (depth * 0.31);
        _tmpVecA.set(mx, 1.05, mz - 0.5);
        _tmpQuat.identity();
        _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
        stacks.setMatrixAt(idx, _tmpMatrix);

        _tmpVecA.set(mx, 0.52, mz + 0.44);
        _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
        seats.setMatrixAt(idx, _tmpMatrix);
        idx++;
      }
    }
    stacks.instanceMatrix.needsUpdate = true;
    seats.instanceMatrix.needsUpdate = true;
    stacks.computeBoundingSphere();
    seats.computeBoundingSphere();
    group.add(stacks, seats);
  } else if (zone.zoneType === 'plate-loaded') {
    // West perimeter: heavy plate-loaded presses, Smith racks with chrome rails, leg press & West structural columns
    const cols = new THREE.InstancedMesh(new THREE.BoxGeometry(0.44, 3.4, 0.44), mats.lightArch, 3);
    [-dHalf * 0.68, 0, dHalf * 0.68].forEach((cz, i) => {
      _tmpVecA.set(-wHalf + 0.45, 1.7, cz);
      _tmpQuat.identity();
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      cols.setMatrixAt(i, _tmpMatrix);
    });
    cols.instanceMatrix.needsUpdate = true;
    cols.computeBoundingSphere();
    group.add(cols);

    // 4 heavy plate-loaded / Smith station frames running N-S along West bay
    const bases = new THREE.InstancedMesh(new THREE.BoxGeometry(1.75, 0.32, 1.9), mats.darkMetal, 4);
    const uprights = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 2.3, 0.09), mats.lightArch, 8);
    const bars = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.025, 1.85, 6), mats.emissiveStrip, 4);
    for (let i = 0; i < 4; i++) {
      const sz = -dHalf * 0.66 + (i / 3) * (depth * 0.66);
      const sx = -wHalf * 0.25 + (i % 2 === 0 ? -0.45 : 0.75);
      _tmpVecA.set(sx, 0.26, sz);
      _tmpQuat.identity();
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      bases.setMatrixAt(i, _tmpMatrix);

      _tmpVecA.set(sx - 0.7, 1.25, sz);
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      uprights.setMatrixAt(i * 2, _tmpMatrix);

      _tmpVecA.set(sx + 0.7, 1.25, sz);
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      uprights.setMatrixAt(i * 2 + 1, _tmpMatrix);

      _tmpVecA.set(sx, 1.45, sz);
      _tmpQuat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      bars.setMatrixAt(i, _tmpMatrix);
    }
    bases.instanceMatrix.needsUpdate = true;
    uprights.instanceMatrix.needsUpdate = true;
    bars.instanceMatrix.needsUpdate = true;
    bases.computeBoundingSphere();
    uprights.computeBoundingSphere();
    bars.computeBoundingSphere();
    group.add(bases, uprights, bars);
  } else if (zone.zoneType === 'recovery') {
    // Floor 2 Enclosed Recovery & Starry-Ceiling Booths + Upper Cables
    // 3 half-height wooden privacy recovery booths (monochrome architectural slats)
    const boothCount = 3;
    for (let b = 0; b < boothCount; b++) {
      const bx = -wHalf * 0.56 + b * (width * 0.28);
      const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.65, 2.3), mats.midGray);
      wallL.position.set(bx - 1.15, 0.88, -dHalf * 0.18);
      addWireframeEdges(wallL, mats.wireLight);
      group.add(wallL);

      const wallBack = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.65, 0.1), mats.midGray);
      wallBack.position.set(bx, 0.88, -dHalf * 0.18 - 1.15);
      addWireframeEdges(wallBack, mats.wireLight);
      group.add(wallBack);

      const chair = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.72, 1.55), mats.darkMetal);
      chair.position.set(bx, 0.42, -dHalf * 0.18 + 0.15);
      addWireframeEdges(chair, mats.wireLight);
      group.add(chair);
    }

    // Recessed dark starry-sky ceiling canopy studded with white pinpoint stars
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, 0.08, depth * 0.58), mats.darkMetal);
    canopy.position.set(-width * 0.08, 3.25, -dHalf * 0.12);
    addWireframeEdges(canopy, mats.wireLight);
    group.add(canopy);

    const starCount = 24;
    const stars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 0.04, 0.09), mats.emissiveStrip, starCount);
    for (let s = 0; s < starCount; s++) {
      const col = s % 6;
      const row = Math.floor(s / 6);
      const sx = -width * 0.36 + col * (width * 0.115) + ((row % 2) * 0.25);
      const sz = -dHalf * 0.36 + row * (depth * 0.14);
      _tmpVecA.set(sx, 3.19, sz);
      _tmpQuat.identity();
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      stars.setMatrixAt(s, _tmpMatrix);
    }
    stars.instanceMatrix.needsUpdate = true;
    stars.computeBoundingSphere();
    group.add(stars);

    // Adjacent upper cable station on East side of Floor 2 recovery room
    const cableStation = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.35, 2.6), mats.darkMetal);
    cableStation.position.set(wHalf - 1.45, 1.2, 0.6);
    addWireframeEdges(cableStation, mats.wireLight);
    group.add(cableStation);
  } else if (zone.zoneType === 'mezzanine') {
    // Floor 2 Enclosed Upper Strength & Olympic Platform Hall (NO open balcony railing!)
    // Perimeter multi-pane window frames along North (-Z) and West (-X) walls
    const northWindowWall = new THREE.Mesh(new THREE.BoxGeometry(width * 0.94, 2.45, 0.1), mats.glassMat);
    northWindowWall.position.set(0, 1.45, -dHalf + 0.15);
    addWireframeEdges(northWindowWall, mats.wireLight);
    group.add(northWindowWall);

    const westWindowWall = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.45, depth * 0.9), mats.glassMat);
    westWindowWall.position.set(-wHalf + 0.15, 1.45, 0);
    addWireframeEdges(westWindowWall, mats.wireLight);
    group.add(westWindowWall);

    // Signature tall square white structural columns running down the center of Floor 2
    const cols = new THREE.InstancedMesh(new THREE.BoxGeometry(0.56, 3.35, 0.56), mats.lightArch, 4);
    [-wHalf * 0.66, -wHalf * 0.22, wHalf * 0.22, wHalf * 0.66].forEach((cx, i) => {
      _tmpVecA.set(cx, 1.7, dHalf * 0.18);
      _tmpQuat.identity();
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      cols.setMatrixAt(i, _tmpMatrix);
    });
    cols.instanceMatrix.needsUpdate = true;
    cols.computeBoundingSphere();
    group.add(cols);

    // 3 Wood-inlay Olympic lifting platforms + power squat racks
    const platforms = new THREE.InstancedMesh(new THREE.BoxGeometry(2.8, 0.09, 2.4), mats.turfMat, 3);
    const woodInlays = new THREE.InstancedMesh(new THREE.BoxGeometry(1.15, 0.1, 2.2), mats.midGray, 3);
    const uprights = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 2.38, 0.1), mats.lightArch, 12);
    const barbells = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.026, 0.026, 2.3, 6), mats.emissiveStrip, 3);
    let uIdx = 0;
    for (let r = 0; r < 3; r++) {
      const rx = -width * 0.3 + r * (width * 0.3);
      const rz = -dHalf * 0.36;
      _tmpVecA.set(rx, 0.08, rz);
      _tmpQuat.identity();
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      platforms.setMatrixAt(r, _tmpMatrix);
      woodInlays.setMatrixAt(r, _tmpMatrix);

      for (const px of [-0.68, 0.68]) {
        for (const pz of [-0.55, 0.55]) {
          _tmpVecA.set(rx + px, 1.24, rz + pz);
          _tmpQuat.identity();
          _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
          uprights.setMatrixAt(uIdx++, _tmpMatrix);
        }
      }

      _tmpVecA.set(rx, 1.5, rz + 0.24);
      _tmpQuat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
      _tmpMatrix.compose(_tmpVecA, _tmpQuat, _tmpScale);
      barbells.setMatrixAt(r, _tmpMatrix);
    }
    platforms.instanceMatrix.needsUpdate = true;
    woodInlays.instanceMatrix.needsUpdate = true;
    uprights.instanceMatrix.needsUpdate = true;
    barbells.instanceMatrix.needsUpdate = true;
    platforms.computeBoundingSphere();
    woodInlays.computeBoundingSphere();
    uprights.computeBoundingSphere();
    barbells.computeBoundingSphere();
    group.add(platforms, woodInlays, uprights, barbells);
  } else {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.4, 1.3, depth * 0.35), mats.darkMetal);
    pillar.position.set(0, 0.65, 0);
    addWireframeEdges(pillar, mats.wireLight);
    group.add(pillar);
  }

  return group;
}

// Render crisp minimalist architectural equipment schematics inside 2D monochrome blueprint
function renderZone2DSchematic(zone: SceneZone) {
  const { x, z, width, depth } = zone.bounds;
  const left = x - width / 2;
  const top = z - depth / 2;
  const right = x + width / 2;
  const bottom = z + depth / 2;

  if (zone.zoneType === 'exterior') {
    return (
      <g opacity="0.58" pointerEvents="none">
        {[0, 1, 2, 3].map((s) => (
          <line
            key={s}
            x1={x - width * 0.3}
            y1={bottom - 0.7 - s * 0.45}
            x2={x + width * 0.3}
            y2={bottom - 0.7 - s * 0.45}
            stroke="#d4d4d8"
            strokeWidth="0.1"
          />
        ))}
        <rect
          x={x - width * 0.22}
          y={top + 0.25}
          width={width * 0.44}
          height={0.32}
          fill="#ffffff"
          opacity="0.7"
        />
      </g>
    );
  }
  if (zone.zoneType === 'entrance') {
    return (
      <g opacity="0.72" pointerEvents="none">
        <circle cx={x} cy={z} r={1.12} fill="none" stroke="#e4e4e7" strokeWidth="0.12" />
        <line x1={x - 1.12} y1={z} x2={x + 1.12} y2={z} stroke="#a1a1aa" strokeWidth="0.1" />
        <line x1={x} y1={z - 1.12} x2={x} y2={z + 1.12} stroke="#a1a1aa" strokeWidth="0.1" />
        <rect x={left + 0.65} y={bottom - 1.25} width={0.75} height={0.5} fill="#52525b" />
      </g>
    );
  }
  if (zone.zoneType === 'lounge') {
    return (
      <g opacity="0.65" pointerEvents="none">
        {/* West lockers & vending */}
        <rect
          x={left + 0.55}
          y={z - 0.35}
          width={width * 0.24}
          height={0.85}
          fill="#18181b"
          stroke="#a1a1aa"
          strokeWidth="0.1"
        />
        {/* East bar counter & stools */}
        <rect
          x={right - width * 0.36}
          y={z - 0.35}
          width={width * 0.3}
          height={0.72}
          fill="none"
          stroke="#e4e4e7"
          strokeWidth="0.12"
        />
        {[0, 1, 2, 3].map((i) => (
          <circle
            key={i}
            cx={right - width * 0.32 + i * (width * 0.08)}
            cy={z + 0.85}
            r={0.22}
            fill="#a1a1aa"
          />
        ))}
        {/* North panoramic glass wall */}
        <line
          x1={left + 0.35}
          y1={top + 0.25}
          x2={right - 0.35}
          y2={top + 0.25}
          stroke="#ffffff"
          strokeWidth="0.15"
          strokeDasharray="0.45 0.25"
        />
      </g>
    );
  }
  if (zone.zoneType === 'cardio') {
    const items: React.ReactNode[] = [];
    // Horizontal East-West dual facing treadmill rows + central walkway
    const perRow = 6;
    for (let r = 0; r < 2; r++) {
      const pz = r === 0 ? top + depth * 0.22 : bottom - depth * 0.28;
      for (let c = 0; c < perRow; c++) {
        const px = left + width * 0.08 + c * ((width * 0.62) / (perRow - 1));
        items.push(
          <rect
            key={`${r}-${c}`}
            x={px - 0.46}
            y={pz - 0.78}
            width={0.92}
            height={1.56}
            fill="#18181b"
            stroke="#71717a"
            strokeWidth="0.09"
          />
        );
      }
    }
    // Bikes on East end
    for (let b = 0; b < 4; b++) {
      const bx = right - width * 0.18 + (b % 2) * 1.55;
      const bz = b < 2 ? top + depth * 0.24 : bottom - depth * 0.3;
      items.push(
        <circle
          key={`bike-${b}`}
          cx={bx}
          cy={bz}
          r={0.44}
          fill="#18181b"
          stroke="#a1a1aa"
          strokeWidth="0.09"
        />
      );
    }
    return (
      <g opacity="0.72" pointerEvents="none">
        {/* Central East-West walkway cue */}
        <line
          x1={left + 0.5}
          y1={z}
          x2={right - 0.5}
          y2={z}
          stroke="#52525b"
          strokeWidth="0.08"
          strokeDasharray="0.4 0.3"
        />
        {items}
      </g>
    );
  }
  if (zone.zoneType === 'free-weights') {
    return (
      <g opacity="0.74" pointerEvents="none">
        {/* East perimeter mirror wall */}
        <line
          x1={right - 0.28}
          y1={top + 0.35}
          x2={right - 0.28}
          y2={bottom - 0.35}
          stroke="#ffffff"
          strokeWidth="0.24"
        />
        {/* Continuous North-South dumbbell rack along East wall */}
        <rect
          x={right - 1.12}
          y={top + depth * 0.08}
          width={0.58}
          height={depth * 0.82}
          fill="#27272a"
          stroke="#a1a1aa"
          strokeWidth="0.09"
        />
        {/* 6 parallel benches facing East mirror */}
        {[0, 1, 2, 3, 4, 5].map((b) => (
          <rect
            key={b}
            x={right - 3.6}
            y={top + depth * 0.12 + b * ((depth * 0.72) / 5) - 0.26}
            width={1.45}
            height={0.52}
            fill="#18181b"
            stroke="#a1a1aa"
            strokeWidth="0.09"
          />
        ))}
      </g>
    );
  }
  if (zone.zoneType === 'turf') {
    return (
      <g opacity="0.68" pointerEvents="none">
        <rect
          x={left + width * 0.12}
          y={top + 0.6}
          width={width * 0.44}
          height={depth - 1.2}
          fill="#09090b"
          stroke="#a1a1aa"
          strokeWidth="0.12"
        />
        {[-3, -2, -1, 0, 1, 2, 3].map((i) => (
          <line
            key={i}
            x1={left + width * 0.16}
            y1={z + i * (depth * 0.11)}
            x2={left + width * 0.52}
            y2={z + i * (depth * 0.11)}
            stroke="#52525b"
            strokeWidth="0.08"
          />
        ))}
        {/* Suspended circular ring LED lights */}
        <circle cx={left + width * 0.34} cy={z - 2.1} r={1.0} fill="none" stroke="#ffffff" strokeWidth="0.1" strokeDasharray="0.3 0.2" />
        <circle cx={left + width * 0.34} cy={z + 1.9} r={1.0} fill="none" stroke="#ffffff" strokeWidth="0.1" strokeDasharray="0.3 0.2" />
        {/* East cable rig */}
        <rect x={right - 1.5} y={z - 1.8} width={0.75} height={3.6} fill="#18181b" stroke="#d4d4d8" strokeWidth="0.1" />
      </g>
    );
  }
  if (zone.zoneType === 'machines') {
    const items: React.ReactNode[] = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const px = left + width * 0.2 + c * (width * 0.3);
        const pz = top + depth * 0.2 + r * (depth * 0.28);
        items.push(
          <rect
            key={`${r}-${c}`}
            x={px - 0.62}
            y={pz - 0.72}
            width={1.24}
            height={1.44}
            fill="#141418"
            stroke="#a1a1aa"
            strokeWidth="0.1"
          />
        );
      }
    }
    return (
      <g opacity="0.74" pointerEvents="none">
        {items}
      </g>
    );
  }
  if (zone.zoneType === 'plate-loaded') {
    return (
      <g opacity="0.74" pointerEvents="none">
        {/* West perimeter columns */}
        {[-0.65, 0, 0.65].map((f, idx) => (
          <rect
            key={`col-${idx}`}
            x={left + 0.35}
            y={z + f * (depth * 0.45) - 0.28}
            width={0.56}
            height={0.56}
            fill="#e4e4e7"
          />
        ))}
        {/* 4 plate-loaded / Smith frames */}
        {[0, 1, 2, 3].map((i) => {
          const sy = top + depth * 0.16 + i * ((depth * 0.66) / 3);
          return (
            <g key={`pl-${i}`}>
              <rect
                x={x - 1.05 + (i % 2 === 0 ? -0.35 : 0.45)}
                y={sy - 0.85}
                width={1.9}
                height={1.7}
                fill="#141418"
                stroke="#d4d4d8"
                strokeWidth="0.11"
              />
              <line
                x1={x - 0.9 + (i % 2 === 0 ? -0.35 : 0.45)}
                y1={sy}
                x2={x + 0.7 + (i % 2 === 0 ? -0.35 : 0.45)}
                y2={sy}
                stroke="#ffffff"
                strokeWidth="0.11"
              />
            </g>
          );
        })}
      </g>
    );
  }
  if (zone.zoneType === 'recovery') {
    // Floor 2 enclosed recovery booths + starry ceiling dots + upper cables
    return (
      <g opacity="0.78" pointerEvents="none">
        {[0, 1, 2].map((b) => {
          const bx = left + width * 0.12 + b * (width * 0.25);
          return (
            <rect
              key={`booth-${b}`}
              x={bx}
              y={top + 0.75}
              width={width * 0.2}
              height={depth * 0.48}
              fill="#141418"
              stroke="#d4d4d8"
              strokeWidth="0.12"
            />
          );
        })}
        {/* Starry ceiling pinpoint dots */}
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((s) => (
          <circle
            key={`star-${s}`}
            cx={left + width * 0.14 + (s % 6) * (width * 0.115)}
            cy={top + 1.3 + Math.floor(s / 6) * 1.45}
            r={0.11}
            fill="#ffffff"
          />
        ))}
        {/* Upper cables */}
        <rect
          x={right - 1.85}
          y={top + 1.1}
          width={1.2}
          height={depth * 0.56}
          fill="#18181b"
          stroke="#a1a1aa"
          strokeWidth="0.1"
        />
      </g>
    );
  }
  if (zone.zoneType === 'mezzanine') {
    // Floor 2 enclosed Olympic lifting platforms + tall square white columns down center (NO open balcony rail)
    return (
      <g opacity="0.78" pointerEvents="none">
        {[-1, 0, 1].map((r) => (
          <g key={r}>
            <rect
              x={x + r * (width * 0.3) - 1.5}
              y={top + 0.95}
              width={3.0}
              height={2.6}
              fill="#111114"
              stroke="#d4d4d8"
              strokeWidth="0.12"
            />
            <rect
              x={x + r * (width * 0.3) - 0.6}
              y={top + 1.05}
              width={1.2}
              height={2.4}
              fill="#27272a"
              stroke="#a1a1aa"
              strokeWidth="0.08"
            />
          </g>
        ))}
        {/* Tall square white structural columns across center of Floor 2 */}
        {[-0.66, -0.22, 0.22, 0.66].map((f, idx) => (
          <rect
            key={`f2col-${idx}`}
            x={x + f * (width * 0.5) - 0.32}
            y={z + depth * 0.12}
            width={0.64}
            height={0.64}
            fill="#ffffff"
          />
        ))}
      </g>
    );
  }
  return null;
}

export const GymMonochrome3DMap: React.FC<GymMonochrome3DMapProps> = ({
  location,
  shots,
  selectedZoneId,
  selectedShotId,
  onSelectZone,
  onSelectShot,
  onToggleShotFilmed,
  onAddShotInZone,
  fillContainer = false,
}) => {
  useRequireNamespace('visual');
  const { t: tVis } = useLanguage();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [mapMode, setMapMode] = useState<MapRenderMode>(readSavedMapMode);
  const [floorView, setFloorView] = useState<FloorViewMode>('both');
  const [cameraPreset, setCameraPreset] = useState<CameraPresetMode>('isometric');
  const [showFovCones, setShowFovCones] = useState(true);
  const [hudCollapsed, setHudCollapsed] = useState<boolean>(() =>
    fillContainer && typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [webglFailed, setWebglFailed] = useState(false);
  const [hoveredZoneName, setHoveredZoneName] = useState<string | null>(null);
  const [showViewfinder, setShowViewfinder] = useState(true);
  const [focalMm, setFocalMm] = useState<16 | 24 | 35 | 50 | 85>(35);
  const [vfAspect, setVfAspect] = useState<'9:16' | '16:9' | '2.39:1'>('9:16');
  const [sunHour, setSunHour] = useState<number>(17.5); // 6..22 (17.5 = Golden Hour)
  const [keyKelvin, setKeyKelvin] = useState<'2700K' | '5600K' | '7500K'>('5600K');
  const [isPlayingAnimatic, setIsPlayingAnimatic] = useState(false);
  const [animaticShotIdx, setAnimaticShotIdx] = useState(0);

  const handleSetMapMode = (next: MapRenderMode) => {
    setMapMode(next);
    setHoveredZoneName(null);
    if (next !== '3d') setIsPlayingAnimatic(false);
    if (next === '3d') setWebglFailed(false);
    try {
      window.localStorage.setItem(MAP_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures
    }
  };

  // Refs for callbacks so Three.js scene stays cleanly decoupled from React re-renders
  const onSelectZoneRef = useRef(onSelectZone);
  const onSelectShotRef = useRef(onSelectShot);
  onSelectZoneRef.current = onSelectZone;
  onSelectShotRef.current = onSelectShot;

  // Imperative scene control ref
  const controllerRef = useRef<{
    setFloorView: (mode: FloorViewMode) => void;
    setCameraPreset: (preset: CameraPresetMode) => void;
    focusOnPoint: (target: { x: number; y: number; z: number }, offset?: { x: number; y: number; z: number }) => void;
    setShowFovCones: (show: boolean) => void;
    syncPins: (shotsList: SceneShot[], activeShotId: string | null, activeZoneId: string | null) => void;
    updateLighting: (hour: number, kelvin: '2700K' | '5600K' | '7500K') => void;
    updateViewfinder: (
      enabled: boolean,
      focal: number,
      aspect: '9:16' | '16:9' | '2.39:1',
      activeShot: SceneShot | null
    ) => void;
    flyToShotPose: (
      pos: { x: number; y: number; z: number },
      target: { x: number; y: number; z: number },
      focal: number
    ) => void;
  } | null>(null);

  // Stable key so WebGL only rebuilds if zone geometry actually changes
  const zoneLayoutKey = useMemo(
    () =>
      location.zones
        .map(
          (z) =>
            `${z.id}:${z.floor}:${z.zoneType}:${z.bounds.x},${z.bounds.z},${z.bounds.width},${z.bounds.depth}`
        )
        .join('|'),
    [location.zones]
  );

  const selectedZone = useMemo(
    () => location.zones.find((z) => z.id === selectedZoneId) || null,
    [location.zones, selectedZoneId]
  );

  const shotsInSelectedZone = useMemo(() => {
    if (!selectedZone) return [];
    return shots.filter((s) => s.zoneId === selectedZone.id);
  }, [shots, selectedZone]);

  const shotCountByZone = useMemo(() => {
    const map = new Map<string, { total: number; filmed: number }>();
    for (const z of location.zones) {
      map.set(z.id, { total: 0, filmed: 0 });
    }
    for (const s of shots) {
      const entry = map.get(s.zoneId) || { total: 0, filmed: 0 };
      entry.total += 1;
      if (s.filmed) entry.filmed += 1;
      map.set(s.zoneId, entry);
    }
    return map;
  }, [location.zones, shots]);

  // Compute dynamic 2D blueprint bounding box so custom scanned locations fit cleanly too
  const svgViewBox = useMemo(() => {
    if (location.zones.length === 0) return '-22 -18 44 36';
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const z of location.zones) {
      minX = Math.min(minX, z.bounds.x - z.bounds.width / 2);
      maxX = Math.max(maxX, z.bounds.x + z.bounds.width / 2);
      minZ = Math.min(minZ, z.bounds.z - z.bounds.depth / 2);
      maxZ = Math.max(maxZ, z.bounds.z + z.bounds.depth / 2);
    }
    const padX = 3.5;
    const padZ = 3.5;
    const vx = minX - padX;
    const vz = minZ - padZ;
    const vw = Math.max(24, maxX - minX + padX * 2);
    const vh = Math.max(18, maxZ - minZ + padZ * 2);
    return `${vx.toFixed(1)} ${vz.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}`;
  }, [location.zones]);

  // Optimized On-Demand Three.js Monochrome Engine — ONLY mounted when mapMode === '3d'
  useEffect(() => {
    if (mapMode !== '3d' || webglFailed) return;
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    let isSoftwareGl = false;

    try {
      const probeCanvas = document.createElement('canvas');
      const gl2 = probeCanvas.getContext('webgl2');
      const gl = gl2 || probeCanvas.getContext('webgl');
      if (!gl) {
        setWebglFailed(true);
        return;
      }
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const rendererStr = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
      isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render|Mesa/i.test(rendererStr);
      // Immediately release the probe WebGL context so we never leak contexts
      gl.getExtension('WEBGL_lose_context')?.loseContext();

      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'low-power',
        alpha: false,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    // Cap pixel ratio aggressively (1.0 on software GL, 1.25 max on GPUs) for ultra-low GPU power
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.25));
    renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070709);

    const camera = new THREE.PerspectiveCamera(
      42,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.5,
      140
    );
    camera.position.set(25, 22, 27);

    const controls = new OrbitControls(camera, renderer.domElement);
    // Disable damping tail so GPU drops to 0% the exact instant the user releases the mouse
    controls.enableDamping = false;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 8;
    controls.maxDistance = 64;
    controls.target.set(0, 1.5, 0);

    // Dynamic Director Sun + Practical Key Light rig (GPU shadows enabled, software-GL safe)
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.85);
    scene.add(hemiLight);
    const dirKey = new THREE.DirectionalLight(0xfff1dc, 1.35);
    dirKey.position.set(18, 22, 16);
    if (!isSoftwareGl) {
      dirKey.castShadow = true;
      dirKey.shadow.mapSize.width = 1024;
      dirKey.shadow.mapSize.height = 1024;
      dirKey.shadow.camera.left = -26;
      dirKey.shadow.camera.right = 26;
      dirKey.shadow.camera.top = 26;
      dirKey.shadow.camera.bottom = -26;
      dirKey.shadow.camera.near = 2;
      dirKey.shadow.camera.far = 85;
      dirKey.shadow.bias = -0.0005;
      dirKey.shadow.normalBias = 0.03;
    }
    scene.add(dirKey);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
    rimLight.position.set(-16, 14, -18);
    scene.add(rimLight);

    // Secondary Optical Viewfinder Camera (renders inside bottom-left scissor viewport — 0 extra contexts)
    const vfCamera = new THREE.PerspectiveCamera(38, 9 / 16, 0.25, 110);
    let vfEnabled = showViewfinder;
    let vfFocalMm: number = focalMm;
    let vfAspectMode: '9:16' | '16:9' | '2.39:1' = vfAspect;
    let vfActiveShot: SceneShot | null =
      shots.find((s) => s.id === selectedShotId) || shots[0] || null;

    const applyLightingState = (hour: number, kelvin: '2700K' | '5600K' | '7500K') => {
      // Map hour (6..22) to sun azimuth & elevation arc
      const clampedHour = Math.max(6, Math.min(22, hour));
      const dayNorm = (clampedHour - 6) / 14; // 0 = 6am, 0.5 = 1pm, 1 = 8pm
      const angle = dayNorm * Math.PI;
      const isNight = clampedHour >= 20;
      const radius = 32;
      const elev = isNight ? 11 : Math.max(4.5, Math.sin(angle) * 28);
      const sx = Math.cos(angle) * radius;
      const sz = Math.sin(angle * 0.7 + 0.4) * radius * 0.75;
      dirKey.position.set(sx, elev, sz);

      const kelvinHex =
        kelvin === '2700K' ? 0xffb36b : kelvin === '7500K' ? 0x93c5fd : 0xf8fafc;
      const sunTint = isNight
        ? 0x60a5fa
        : clampedHour <= 8.5 || clampedHour >= 17
          ? 0xffb067
          : kelvinHex;
      dirKey.color.setHex(sunTint);
      dirKey.intensity = isNight ? 0.65 : clampedHour <= 8 || clampedHour >= 18 ? 1.15 : 1.45;
      hemiLight.intensity = isNight ? 0.48 : 0.92;
      hemiLight.color.setHex(isNight ? 0x3b82f6 : kelvin === '2700K' ? 0xfde68a : 0xe0f2fe);
      rimLight.intensity = isNight ? 0.85 : 0.4;
      scene.background = new THREE.Color(isNight ? 0x05070b : 0x08090c);
    };
    applyLightingState(sunHour, keyKelvin);

    const grid = new THREE.GridHelper(60, 24, 0x3f3f46, 0x1b1b1f);
    grid.position.y = -0.04;
    scene.add(grid);

    // Lightweight Lambert + Basic materials (5x cheaper shader math than Standard/Physical PBR)
    const mats = {
      darkMetal: new THREE.MeshLambertMaterial({ color: 0x1e1e24 }),
      midGray: new THREE.MeshLambertMaterial({ color: 0x5c5c66 }),
      lightArch: new THREE.MeshLambertMaterial({ color: 0xe4e4e7 }),
      glassMat: new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
      }),
      turfMat: new THREE.MeshLambertMaterial({ color: 0x121216 }),
      wireLight: new THREE.LineBasicMaterial({ color: 0xf4f4f5, transparent: true, opacity: 0.65 }),
      wireDim: new THREE.LineBasicMaterial({ color: 0x71717a, transparent: true, opacity: 0.38 }),
      emissiveStrip: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    };

    const floor1Group = new THREE.Group();
    const floor2Group = new THREE.Group();
    floor2Group.position.y = FLOOR_TWO_ELEVATION + 2.4;
    scene.add(floor1Group, floor2Group);

    const floor1Zones = location.zones.filter((z) => z.floor === 1);
    let minX = -18;
    let maxX = 18;
    let minZ = -18;
    let maxZ = 19;
    if (floor1Zones.length > 0) {
      minX = Math.min(...floor1Zones.map((z) => z.bounds.x - z.bounds.width / 2)) - 1.2;
      maxX = Math.max(...floor1Zones.map((z) => z.bounds.x + z.bounds.width / 2)) + 1.2;
      minZ = Math.min(...floor1Zones.map((z) => z.bounds.z - z.bounds.depth / 2)) - 1.2;
      maxZ = Math.max(...floor1Zones.map((z) => z.bounds.z + z.bounds.depth / 2)) + 1.2;
    }
    const baseSlab = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(24, maxX - minX), 0.12, Math.max(24, maxZ - minZ)),
      new THREE.MeshLambertMaterial({ color: 0x0d0d10 })
    );
    baseSlab.position.set((minX + maxX) / 2, -0.06, (minZ + maxZ) / 2);
    addWireframeEdges(baseSlab, mats.wireDim);
    floor1Group.add(baseSlab);

    // Raycast ONLY against the ~8 lightweight floor slabs (never hundreds of equipment triangles!)
    const zoneFloorSlabs: THREE.Object3D[] = [];
    const zoneFloorMats = new Map<string, { mat: THREE.MeshLambertMaterial; borderMat: THREE.LineBasicMaterial }>();

    for (const zone of location.zones) {
      const parentFloor = zone.floor === 2 ? floor2Group : floor1Group;
      const zoneSlabMat = new THREE.MeshLambertMaterial({
        color: zone.floor === 2 ? 0x1f1f25 : 0x16161b,
      });
      const borderMat = new THREE.LineBasicMaterial({
        color: 0xa1a1aa,
        transparent: true,
        opacity: 0.6,
      });
      zoneFloorMats.set(zone.id, { mat: zoneSlabMat, borderMat });

      const zoneSlab = new THREE.Mesh(
        new THREE.BoxGeometry(zone.bounds.width, 0.16, zone.bounds.depth),
        zoneSlabMat
      );
      zoneSlab.position.set(zone.bounds.x, 0.04, zone.bounds.z);
      zoneSlab.userData = { kind: 'zone', zoneId: zone.id, zoneName: zone.name };
      const edges = new THREE.EdgesGeometry(zoneSlab.geometry);
      zoneSlab.add(new THREE.LineSegments(edges, borderMat));
      parentFloor.add(zoneSlab);
      zoneFloorSlabs.push(zoneSlab);

      const equipGroup = buildLightweightEquipmentForZone(zone, mats);
      parentFloor.add(equipGroup);

      const labelTex = createZoneLabelTexture(zone.name, zone.floor);
      const labelSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthTest: false })
      );
      labelSprite.position.set(zone.bounds.x, 0.35, zone.bounds.z + zone.bounds.depth * 0.42);
      labelSprite.scale.set(5.2, 0.96, 1);
      parentFloor.add(labelSprite);
    }

    const pinsFloor1 = new THREE.Group();
    const pinsFloor2 = new THREE.Group();
    floor1Group.add(pinsFloor1);
    floor2Group.add(pinsFloor2);

    const pinClickableSprites: THREE.Object3D[] = [];
    const coneObjects: THREE.Object3D[] = [];
    let currentShowCones = true;

    const clearGroupChildren = (grp: THREE.Group) => {
      while (grp.children.length > 0) {
        const child = grp.children[0];
        grp.remove(child);
        child.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.geometry) mesh.geometry.dispose();
          const m = (obj as THREE.Sprite).material || mesh.material;
          if (Array.isArray(m)) {
            m.forEach((matItem) => {
              if ('map' in matItem && matItem.map) (matItem.map as THREE.Texture).dispose();
              matItem.dispose();
            });
          } else if (m) {
            if ('map' in m && m.map) (m.map as THREE.Texture).dispose();
            m.dispose();
          }
        });
      }
    };

    // Strict zero-idle coalesced on-demand renderer with software-GL afterDraw pacing
    let activeFloorMode: FloorViewMode = floorView;
    let isVisibleOnScreen = true;
    let isDisposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let frameHandle = 0;
    let timeoutHandle = 0;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        timeoutHandle = window.setTimeout(cb, 60);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (isDisposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          timeoutHandle = window.setTimeout(poll, 8);
        } else {
          if (sync) gl.deleteSync(sync);
          timeoutHandle = window.setTimeout(cb, 50);
        }
      };
      timeoutHandle = window.setTimeout(poll, 8);
    };

    const requestRender = () => {
      if (isDisposed || document.hidden || !isVisibleOnScreen) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameHandle = requestAnimationFrame(() => {
        frameHandle = 0;
        if (isDisposed) return;
        renderDirty = false;
        controls.update();

        const fullW = Math.max(1, container.clientWidth);
        const fullH = Math.max(1, container.clientHeight);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, fullW, fullH);
        renderer.render(scene, camera);

        // Render Optical Viewfinder Picture-in-Picture inside bottom-left corner (same WebGL context)
        if (vfEnabled && vfActiveShot && fullW >= 320 && fullH >= 240) {
          const aspectVal =
            vfAspectMode === '9:16' ? 9 / 16 : vfAspectMode === '2.39:1' ? 2.39 : 16 / 9;
          const boxW =
            vfAspectMode === '9:16'
              ? Math.min(132, Math.round(fullW * 0.24))
              : Math.min(206, Math.round(fullW * 0.34));
          const boxH = Math.min(Math.round(fullH * 0.44), Math.round(boxW / aspectVal));
          const padX = 14;
          const padBottom = 86;

          const yOff =
            activeFloorMode === 'both' && vfActiveShot.floor === 2
              ? FLOOR_TWO_ELEVATION + 2.4
              : vfActiveShot.floor === 2
                ? FLOOR_TWO_ELEVATION
                : 0;
          const camY = (vfActiveShot.cameraPos.y || 1.4) + (vfActiveShot.floor === 2 && activeFloorMode === 'both' ? 2.4 : 0);
          const tgtY = (vfActiveShot.targetPos.y || 1.3) + (vfActiveShot.floor === 2 && activeFloorMode === 'both' ? 2.4 : 0);

          // True 35mm full-frame vertical FOV calculation (24mm sensor height for landscape, 36mm for 9:16 vertical)
          const sensorH = vfAspectMode === '9:16' ? 36 : vfAspectMode === '2.39:1' ? 15.1 : 24;
          vfCamera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(sensorH / (2 * Math.max(12, vfFocalMm))));
          vfCamera.aspect = boxW / Math.max(1, boxH);
          vfCamera.updateProjectionMatrix();
          vfCamera.position.set(
            vfActiveShot.cameraPos.x,
            Math.max(0.6, camY || yOff + 1.4),
            vfActiveShot.cameraPos.z
          );
          vfCamera.lookAt(
            vfActiveShot.targetPos.x,
            Math.max(0.4, tgtY || yOff + 1.2),
            vfActiveShot.targetPos.z
          );

          renderer.setScissorTest(true);
          renderer.setViewport(padX, padBottom, boxW, boxH);
          renderer.setScissor(padX, padBottom, boxW, boxH);
          renderer.clearDepth();
          renderer.render(scene, vfCamera);
          renderer.setScissorTest(false);
        }

        const done = () => {
          renderBusy = false;
          if (renderDirty && !isDisposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    controls.addEventListener('change', requestRender);

    // Pause rendering whenever scrolled off-screen or browser tab is backgrounded
    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        isVisibleOnScreen = entries[0]?.isIntersecting ?? true;
        if (isVisibleOnScreen) requestRender();
      },
      { threshold: 0.05 }
    );
    intersectionObserver.observe(container);

    const onVisibilityChange = () => {
      if (!document.hidden && isVisibleOnScreen) requestRender();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const syncPins = (shotsList: SceneShot[], activeShotId: string | null, activeZoneId: string | null) => {
      clearGroupChildren(pinsFloor1);
      clearGroupChildren(pinsFloor2);
      pinClickableSprites.length = 0;
      coneObjects.length = 0;

      for (const [zId, refs] of zoneFloorMats.entries()) {
        const isSelected = zId === activeZoneId;
        refs.mat.color.setHex(isSelected ? 0x31313a : 0x16161b);
        refs.borderMat.color.setHex(isSelected ? 0xffffff : 0x71717a);
        refs.borderMat.opacity = isSelected ? 1.0 : 0.55;
      }

      for (const shot of shotsList) {
        const isSelected = shot.id === activeShotId;
        const parentPins = shot.floor === 2 ? pinsFloor2 : pinsFloor1;
        const baseY = shot.floor === 2 ? FLOOR_TWO_ELEVATION : 0;
        const localCamY = Math.max(0.45, shot.cameraPos.y - baseY);
        const localTargetY = Math.max(0.25, shot.targetPos.y - baseY);

        const pinGroup = new THREE.Group();
        pinGroup.position.set(shot.cameraPos.x, 0, shot.cameraPos.z);

        const stemHeight = localCamY + 1.1;
        const stemGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 0.1, 0),
          new THREE.Vector3(0, stemHeight, 0),
        ]);
        pinGroup.add(
          new THREE.Line(
            stemGeo,
            new THREE.LineBasicMaterial({
              color: isSelected ? 0xffffff : 0xa1a1aa,
              transparent: true,
              opacity: isSelected ? 1 : 0.65,
            })
          )
        );

        const badgeTex = createPinBadgeTexture(
          shot.shotCode,
          isSelected,
          shot.filmed,
          shot.isImpossibleAngle
        );
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: badgeTex, transparent: true, depthTest: false })
        );
        sprite.position.set(0, stemHeight + 0.55, 0);
        const sSize = isSelected ? 1.7 : 1.3;
        sprite.scale.set(sSize, sSize, 1);
        sprite.userData = { kind: 'shot', shotId: shot.id, zoneId: shot.zoneId };
        pinGroup.add(sprite);
        pinClickableSprites.push(sprite);

        _tmpVecA.set(shot.cameraPos.x, localCamY, shot.cameraPos.z);
        _tmpVecB.set(shot.targetPos.x, localTargetY, shot.targetPos.z);
        _tmpDir.subVectors(_tmpVecB, _tmpVecA);
        const dist = Math.max(1.8, Math.min(4.8, _tmpDir.length()));
        if (_tmpDir.lengthSq() < 0.001) _tmpDir.set(0, 0, -1);
        _tmpDir.normalize();

        const coneGeo = new THREE.ConeGeometry(dist * 0.3, dist, 4, 1, true);
        coneGeo.translate(0, -dist / 2, 0);
        coneGeo.rotateX(Math.PI / 2);
        const coneEdges = new THREE.EdgesGeometry(coneGeo);
        coneGeo.dispose();
        const coneLines = new THREE.LineSegments(
          coneEdges,
          new THREE.LineBasicMaterial({
            color: isSelected ? 0xffffff : 0x9ca3af,
            transparent: true,
            opacity: isSelected ? 0.9 : 0.35,
          })
        );
        coneLines.position.set(0, localCamY, 0);
        coneLines.lookAt(_tmpVecB.x - shot.cameraPos.x, localTargetY, _tmpVecB.z - shot.cameraPos.z);
        coneLines.visible = currentShowCones;
        pinGroup.add(coneLines);
        coneObjects.push(coneLines);

        parentPins.add(pinGroup);
      }
      requestRender();
    };

    // High-performance raycasting: 8 floor slabs only, throttled to 80ms, skipped while dragging
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pointerDownX = 0;
    let pointerDownY = 0;
    let isPointerDown = false;
    let lastHoverTs = 0;
    let lastHoveredLabel: string | null = null;

    const getNdc = (evt: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((evt.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((evt.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const isObjVisible = (o: THREE.Object3D) => {
      let cur: THREE.Object3D | null = o;
      while (cur) {
        if (!cur.visible) return false;
        cur = cur.parent;
      }
      return true;
    };

    const onPointerDown = (evt: PointerEvent) => {
      isPointerDown = true;
      pointerDownX = evt.clientX;
      pointerDownY = evt.clientY;
    };

    const onPointerMove = (evt: PointerEvent) => {
      if (isPointerDown) return;
      const now = performance.now();
      if (now - lastHoverTs < 80) return;
      lastHoverTs = now;

      getNdc(evt);
      raycaster.setFromCamera(pointerNdc, camera);

      const pinHits = raycaster.intersectObjects(pinClickableSprites.filter(isObjVisible), false);
      if (pinHits.length > 0) {
        renderer.domElement.style.cursor = 'pointer';
        return;
      }

      const zoneHits = raycaster.intersectObjects(zoneFloorSlabs.filter(isObjVisible), false);
      const nextName =
        zoneHits.length > 0 ? ((zoneHits[0].object.userData?.zoneName as string) || null) : null;
      renderer.domElement.style.cursor = nextName ? 'pointer' : 'grab';
      if (nextName !== lastHoveredLabel) {
        lastHoveredLabel = nextName;
        setHoveredZoneName(nextName);
      }
    };

    const onPointerUp = (evt: PointerEvent) => {
      isPointerDown = false;
      const moved = Math.hypot(evt.clientX - pointerDownX, evt.clientY - pointerDownY);
      if (moved > 6) return;

      getNdc(evt);
      raycaster.setFromCamera(pointerNdc, camera);

      const pinHits = raycaster.intersectObjects(pinClickableSprites.filter(isObjVisible), false);
      if (pinHits.length > 0) {
        const { shotId, zoneId } = pinHits[0].object.userData as { shotId?: string; zoneId?: string };
        if (zoneId) onSelectZoneRef.current(zoneId);
        if (shotId) onSelectShotRef.current(shotId);
        return;
      }

      const zoneHits = raycaster.intersectObjects(zoneFloorSlabs.filter(isObjVisible), false);
      if (zoneHits.length > 0) {
        const { zoneId } = zoneHits[0].object.userData as { zoneId?: string };
        if (zoneId) onSelectZoneRef.current(zoneId);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove, { passive: true });
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    let resizeRafId = 0;
    const resizeObserver = new ResizeObserver(() => {
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        if (isDisposed) return;
        const w = Math.max(1, container.clientWidth);
        const h = Math.max(1, container.clientHeight);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      });
    });
    resizeObserver.observe(container);

    const applyFloorMode = (mode: FloorViewMode) => {
      activeFloorMode = mode;
      floor1Group.visible = mode === 'both' || mode === 'floor1';
      floor2Group.visible = mode === 'both' || mode === 'floor2';
      floor2Group.position.y = mode === 'both' ? FLOOR_TWO_ELEVATION + 2.4 : FLOOR_TWO_ELEVATION;
      if (mode === 'floor2') {
        controls.target.set(1, FLOOR_TWO_ELEVATION + 1.0, -4.5);
        camera.position.set(18, FLOOR_TWO_ELEVATION + 14, 16);
      } else if (mode === 'floor1') {
        controls.target.set(0, 1.0, 0.5);
        camera.position.set(24, 20, 24);
      } else {
        controls.target.set(0, 3.0, 0);
        camera.position.set(27, 24, 29);
      }
      requestRender();
    };

    const applyCameraPreset = (preset: CameraPresetMode) => {
      const yBase = activeFloorMode === 'floor2' ? FLOOR_TWO_ELEVATION : 0;
      if (preset === 'top') {
        controls.target.set(0, yBase, 0.5);
        camera.position.set(0.01, yBase + 42, 0.51);
      } else if (preset === 'low') {
        controls.target.set(0, yBase + 2.2, -2);
        camera.position.set(24, yBase + 7.5, 22);
      } else {
        controls.target.set(0, yBase + (activeFloorMode === 'both' ? 2.8 : 1.0), 0);
        camera.position.set(26, yBase + 23, 28);
      }
      requestRender();
    };

    controllerRef.current = {
      setFloorView: applyFloorMode,
      setCameraPreset: applyCameraPreset,
      focusOnPoint: (target, offset) => {
        const yAdjust =
          activeFloorMode === 'both' && target.y >= FLOOR_TWO_ELEVATION
            ? target.y + 2.4
            : target.y;
        controls.target.set(target.x, yAdjust, target.z);
        camera.position.set(
          target.x + (offset?.x ?? 12),
          yAdjust + (offset?.y ?? 10.5),
          target.z + (offset?.z ?? 13.5)
        );
        requestRender();
      },
      setShowFovCones: (show) => {
        currentShowCones = show;
        coneObjects.forEach((c) => {
          c.visible = show;
        });
        requestRender();
      },
      syncPins,
      updateLighting: (hour, kelvin) => {
        applyLightingState(hour, kelvin);
        requestRender();
      },
      updateViewfinder: (enabled, focal, aspect, activeShot) => {
        vfEnabled = enabled;
        vfFocalMm = focal;
        vfAspectMode = aspect;
        vfActiveShot = activeShot;
        requestRender();
      },
      flyToShotPose: (pos, target, focal) => {
        const yAdj = activeFloorMode === 'both' && pos.y >= FLOOR_TWO_ELEVATION ? 2.4 : 0;
        camera.fov = THREE.MathUtils.clamp(
          THREE.MathUtils.radToDeg(2 * Math.atan(24 / (2 * Math.max(16, focal)))),
          22,
          68
        );
        camera.updateProjectionMatrix();
        camera.position.set(pos.x, Math.max(0.9, pos.y + yAdj), pos.z);
        controls.target.set(target.x, Math.max(0.6, target.y + yAdj), target.z);
        requestRender();
      },
    };

    applyFloorMode(floorView);
    syncPins(shots, selectedShotId, selectedZoneId);
    requestRender();

    return () => {
      isDisposed = true;
      if (frameHandle) cancelAnimationFrame(frameHandle);
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      if (timeoutHandle) clearTimeout(timeoutHandle);
      intersectionObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      resizeObserver.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);

      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = (obj as THREE.Sprite).material || mesh.material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => {
            if ('map' in m && m.map) (m.map as THREE.Texture).dispose();
            m.dispose();
          });
        } else if (mat) {
          if ('map' in mat && mat.map) (mat.map as THREE.Texture).dispose();
          mat.dispose();
        }
      });
      renderer.forceContextLoss();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      controllerRef.current = null;
    };
    // Rebuild WebGL ONLY when switching into 3D mode or changing location layout
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapMode, webglFailed, location.id, zoneLayoutKey]);

  // Keep camera pins & highlights synced without tearing down WebGL context
  useEffect(() => {
    if (mapMode === '3d') {
      controllerRef.current?.syncPins(shots, selectedShotId, selectedZoneId);
    }
  }, [mapMode, shots, selectedShotId, selectedZoneId]);

  useEffect(() => {
    if (mapMode === '3d') {
      controllerRef.current?.setShowFovCones(showFovCones);
    }
  }, [mapMode, showFovCones]);

  useEffect(() => {
    if (mapMode === '3d') {
      controllerRef.current?.updateLighting(sunHour, keyKelvin);
    }
  }, [mapMode, sunHour, keyKelvin]);

  const activeViewfinderShot = useMemo(
    () => shots.find((s) => s.id === selectedShotId) || shots[0] || null,
    [shots, selectedShotId]
  );

  useEffect(() => {
    if (mapMode === '3d') {
      controllerRef.current?.updateViewfinder(showViewfinder, focalMm, vfAspect, activeViewfinderShot);
    }
  }, [mapMode, showViewfinder, focalMm, vfAspect, activeViewfinderShot]);

  // Smooth Pre-Vis Animatic Player: flies through shots 1 -> N in real time
  useEffect(() => {
    if (!isPlayingAnimatic || mapMode !== '3d' || shots.length === 0) return;
    let cancelled = false;
    const stepDurationMs = 2400;
    const tickMs = 90;
    let currentIdx = Math.min(animaticShotIdx, shots.length - 1);
    let elapsedInShot = 0;

    onSelectShotRef.current(shots[currentIdx].id);

    const timer = window.setInterval(() => {
      if (cancelled) return;
      elapsedInShot += tickMs;
      const fromShot = shots[currentIdx];
      const nextIdx = (currentIdx + 1) % shots.length;
      const toShot = shots[nextIdx];
      const t = Math.min(1, elapsedInShot / stepDurationMs);
      const ease = t * t * (3 - 2 * t);

      const lerp = (a: number, b: number) => a + (b - a) * ease;
      controllerRef.current?.flyToShotPose(
        {
          x: lerp(fromShot.cameraPos.x, toShot.cameraPos.x),
          y: lerp(fromShot.cameraPos.y || 1.5, toShot.cameraPos.y || 1.5),
          z: lerp(fromShot.cameraPos.z, toShot.cameraPos.z),
        },
        {
          x: lerp(fromShot.targetPos.x, toShot.targetPos.x),
          y: lerp(fromShot.targetPos.y || 1.3, toShot.targetPos.y || 1.3),
          z: lerp(fromShot.targetPos.z, toShot.targetPos.z),
        },
        focalMm
      );

      if (elapsedInShot >= stepDurationMs) {
        elapsedInShot = 0;
        currentIdx = nextIdx;
        setAnimaticShotIdx(currentIdx);
        onSelectShotRef.current(shots[currentIdx].id);
      }
    }, tickMs);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isPlayingAnimatic, mapMode, shots, focalMm]);

  const handleFloorChange = (mode: FloorViewMode) => {
    setFloorView(mode);
    if (mapMode === '3d') controllerRef.current?.setFloorView(mode);
  };

  const handlePresetChange = (preset: CameraPresetMode) => {
    setCameraPreset(preset);
    if (mapMode === '3d') controllerRef.current?.setCameraPreset(preset);
  };

  const handleFocusZone = (zone: SceneZone) => {
    onSelectZone(zone.id);
    if (floorView === 'floor1' && zone.floor === 2) {
      setFloorView('both');
      if (mapMode === '3d') controllerRef.current?.setFloorView('both');
    } else if (floorView === 'floor2' && zone.floor === 1) {
      setFloorView('both');
      if (mapMode === '3d') controllerRef.current?.setFloorView('both');
    }
    if (mapMode === '3d') {
      controllerRef.current?.focusOnPoint(getZoneCenter3D(zone));
    }
  };

  useEffect(() => {
    if (mapMode !== '3d' || !selectedZoneId) return;
    const z = location.zones.find((item) => item.id === selectedZoneId);
    if (z) {
      controllerRef.current?.focusOnPoint(getZoneCenter3D(z));
    }
  }, [mapMode, selectedZoneId, location.zones]);

  // Shared monochrome Location Action Popover / Panel content
  const renderLocationActionPopover = (inlineMode = false) => {
    if (!selectedZone) return null;
    return (
      <div
        data-testid="zone-action-popover"
        className={
          inlineMode
            ? 'mt-3 rounded-xl border border-zinc-700 bg-[#09090b] text-zinc-100 overflow-hidden'
            : 'absolute top-3 right-3 z-20 w-[340px] max-w-[calc(100%-24px)] max-h-[calc(100%-116px)] flex flex-col rounded-xl border border-zinc-600 bg-[#09090b] text-zinc-100 shadow-2xl overflow-hidden'
        }
      >
        <div className="flex items-start justify-between gap-2 px-4 py-3 border-b border-zinc-800 bg-[#111114]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.16em] text-zinc-400">
              <span>{tVis('visual:gymMap3d.floor')}{' '}{selectedZone.floor}</span>
              <span>·</span>
              <span className="tabular-nums">{shotsInSelectedZone.length}{' '}{tVis('visual:gymMap3d.shotsHere')}</span>
            </div>
            <h3 className="text-sm font-semibold text-white mt-0.5 leading-snug">
              {selectedZone.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onSelectZone(null)}
            aria-label={tVis('visual:gymMap3d.closeLocationPopover')}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className={inlineMode ? 'p-4 space-y-3.5' : 'p-4 space-y-3.5 overflow-y-auto'}>
          <p className="text-xs text-zinc-300 leading-relaxed">{selectedZone.description}</p>

          <div className="rounded-lg border border-zinc-800 bg-[#111114] px-3 py-2">
            <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">{tVis('visual:gymMap3d.lightingProfile')}</p>
            <p className="text-[11px] text-zinc-200 mt-0.5 leading-snug">
              {selectedZone.lightingProfile}
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white">{tVis('visual:gymMap3d.whatToFilmHere')}</p>
              <button
                type="button"
                onClick={() => onAddShotInZone(selectedZone)}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-white hover:text-black transition-colors cursor-pointer"
              >
                <Plus className="w-3 h-3" />{tVis('visual:gymMap3d.addShot')}</button>
            </div>

            {shotsInSelectedZone.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-800 p-3 text-center">
                <p className="text-xs text-zinc-400">{tVis('visual:gymMap3d.noShotsPinnedInThis')}</p>
                <button
                  type="button"
                  onClick={() => onAddShotInZone(selectedZone)}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-zinc-200 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />{tVis('visual:gymMap3d.pinShotHere')}</button>
              </div>
            ) : (
              <div className={inlineMode ? 'grid grid-cols-1 md:grid-cols-2 gap-2' : 'space-y-2'}>
                {shotsInSelectedZone.map((shot) => {
                  const isCurrentShot = shot.id === selectedShotId;
                  return (
                    <div
                      key={shot.id}
                      className={`rounded-lg border p-2.5 transition-colors ${
                        isCurrentShot
                          ? 'border-white bg-zinc-900'
                          : 'border-zinc-800 bg-[#101013] hover:border-zinc-600'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => onToggleShotFilmed(shot.id)}
                          aria-pressed={shot.filmed}
                          aria-label={
                            shot.filmed
                              ? tVis('visual:auto.unmarkShotFilmed', { v1: shot.shotCode })
                              : tVis('visual:auto.markShotFilmed', { v1: shot.shotCode })
                          }
                          className={`mt-0.5 w-5 h-5 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                            shot.filmed
                              ? 'bg-white border-white text-black'
                              : 'border-zinc-600 text-transparent hover:border-white'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onSelectShot(shot.id)}
                              className="text-left group cursor-pointer"
                            >
                              <span className="font-mono text-[11px] font-bold text-white mr-1.5">
                                [{shot.shotCode}]
                              </span>
                              <span
                                className={`text-xs font-semibold group-hover:underline ${
                                  shot.filmed ? 'line-through text-zinc-500' : 'text-white'
                                }`}
                              >
                                {shot.title}
                              </span>
                            </button>
                            <span className="text-[10px] font-mono text-zinc-400 shrink-0 tabular-nums">
                              {shot.timecode}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-400 mt-0.5">
                            {shot.exerciseOrBeat}
                            {shot.isImpossibleAngle ? tVis('visual:auto.impossibleAngle') : ''}
                          </p>
                          <p className="text-[11px] text-zinc-200 mt-1.5 leading-snug">
                            {shot.cameraPlacement}
                          </p>
                          <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                            <span className="truncate">{shot.lensAndSettings}</span>
                            <button
                              type="button"
                              onClick={() => onSelectShot(shot.id)}
                              className="shrink-0 font-medium text-white underline underline-offset-2 hover:text-zinc-300 cursor-pointer"
                            >{tVis('visual:gymMap3d.inspect')}</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {selectedZone.signatureAngles.length > 0 && (
            <div className="pt-2 border-t border-zinc-800">
              <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 mb-1.5 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-zinc-400" />{tVis('visual:gymMap3d.signatureAnglesInThisSpot')}</p>
              <ul className="space-y-1">
                {selectedZone.signatureAngles.map((angle, i) => (
                  <li key={i} className="text-[11px] text-zinc-300 leading-snug">
                    — {angle}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    );
  };

  // Mode Switcher Bar (2D Fast | 3D Lite | AI Only)
  const renderModeSwitcher = () => (
    <div
      role="group"
      aria-label={tVis('visual:gymMap3d.gymMapVisualizationMode')}
      className="pointer-events-auto inline-flex items-center gap-0.5 rounded-lg border border-zinc-800 bg-[#09090b] p-0.5"
    >
      <button
        type="button"
        onClick={() => handleSetMapMode('2d')}
        aria-pressed={mapMode === '2d'}
        data-testid="map-mode-2d-btn"
        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
          mapMode === '2d' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
        }`}
      >
        <MapIcon className="w-3 h-3" />{tVis('visual:gymMap3d.k2dBlueprint')}</button>
      <button
        type="button"
        onClick={() => handleSetMapMode('3d')}
        aria-pressed={mapMode === '3d'}
        data-testid="map-mode-3d-btn"
        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
          mapMode === '3d' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
        }`}
      >
        <Box className="w-3 h-3" />{tVis('visual:gymMap3d.k3dLite')}</button>
      <button
        type="button"
        onClick={() => handleSetMapMode('off')}
        aria-pressed={mapMode === 'off'}
        data-testid="map-mode-off-btn"
        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
          mapMode === 'off' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
        }`}
      >
        <Cpu className="w-3 h-3" />{tVis('visual:gymMap3d.aiContextOnly')}</button>
    </div>
  );

  // Compact AI-Context-Only Mode (0% GPU / 0% Map Rendering — AI still knows every room & angle)
  if (mapMode === 'off') {
    return (
      <div
        key="map-mode-off"
        data-testid="gym-ai-only-bar"
        className={
          fillContainer
            ? 'w-full h-full overflow-y-auto bg-[#0a0a0d] p-4'
            : 'w-full rounded-2xl border border-zinc-800 bg-[#0a0a0d] p-4'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg border border-zinc-700 bg-zinc-900 flex items-center justify-center shrink-0">
              <Cpu className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white truncate">
                {location.name}{tVis('visual:gymMap3d.aiSpatialMemoryActive')}</p>
              <p className="text-[11px] text-zinc-400">
                {location.zones.length}{' '}{tVis('visual:gymMap3d.mappedZonesAcross')}{' '}{location.floors}{tVis('visual:gymMap3d.floor2')}{location.floors > 1 ? 's' : ''}{tVis('visual:gymMap3d.loadedCompactMode')}</p>
            </div>
          </div>
          {renderModeSwitcher()}
        </div>

        {/* Clickable Room Directory so user can still inspect any room's shot checklist */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {location.zones.map((z) => {
            const stats = shotCountByZone.get(z.id) || { total: 0, filmed: 0 };
            const isSel = z.id === selectedZoneId;
            return (
              <button
                key={z.id}
                type="button"
                onClick={() => onSelectZone(isSel ? null : z.id)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  isSel
                    ? 'bg-white text-black border-white'
                    : 'bg-[#0f0f13] text-zinc-300 border-zinc-800 hover:border-zinc-500 hover:text-white'
                }`}
              >
                <span className="font-mono text-[10px] opacity-70">F{z.floor}</span>
                <span>{z.name.split('&')[0].trim()}</span>
                <span className="font-mono text-[10px] tabular-nums opacity-75">
                  ({stats.total})
                </span>
              </button>
            );
          })}
        </div>

        {renderLocationActionPopover(true)}
      </div>
    );
  }

  const show2D = mapMode === '2d' || webglFailed;
  const floor1Zones = location.zones.filter((z) => z.floor === 1);
  const floor2Zones = location.zones.filter((z) => z.floor === 2);
  const hasFloor2 = floor2Zones.length > 0;

  const computeZonesViewBox = (zonesSubset: SceneZone[]) => {
    if (zonesSubset.length === 0) return svgViewBox;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const z of zonesSubset) {
      minX = Math.min(minX, z.bounds.x - z.bounds.width / 2);
      maxX = Math.max(maxX, z.bounds.x + z.bounds.width / 2);
      minZ = Math.min(minZ, z.bounds.z - z.bounds.depth / 2);
      maxZ = Math.max(maxZ, z.bounds.z + z.bounds.depth / 2);
    }
    const padX = 2.0;
    const padZ = 2.0;
    return `${(minX - padX).toFixed(1)} ${(minZ - padZ).toFixed(1)} ${(maxX - minX + padX * 2).toFixed(1)} ${(maxZ - minZ + padZ * 2).toFixed(1)}`;
  };

  const formatCompactZoneLabel = (name: string, zoneWidth: number) => {
    const clean = name
      .replace(/^Floor\s*2\s*/i, '')
      .split('&')[0]
      .replace(/White-Floor\s+Selectorized\s+/i, '')
      .replace(/Wood-Plank\s+/i, '')
      .trim()
      .toUpperCase();
    const maxChars = Math.max(10, Math.floor(zoneWidth * 2.15));
    return clean.length > maxChars ? `${clean.slice(0, maxChars - 1)}…` : clean;
  };

  const render2DFloorSheet = (
    zonesSubset: SceneZone[],
    shotsSubset: SceneShot[],
    floorHeading: string,
    patternId: string
  ) => {
    const viewBox = computeZonesViewBox(zonesSubset);
    return (
      <div className="relative flex-1 min-w-0 h-full flex flex-col rounded-xl border border-zinc-800/80 bg-[#08080b] overflow-hidden">
        <div className="px-3 py-1.5 border-b border-zinc-800/80 bg-[#0c0c10] flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.14em] text-zinc-400">
          <span className="text-zinc-200 font-semibold">{floorHeading}</span>
          <span>
            {zonesSubset.length}{' '}{tVis('visual:gymMap3d.zones')}{' '}{shotsSubset.length}{tVis('visual:gymMap3d.pins')}</span>
        </div>
        <div className="flex-1 min-h-0 flex items-center justify-center p-1.5">
          <svg
            viewBox={viewBox}
            className="w-full h-full"
            role="img"
            aria-label={tVis('visual:auto.architecturalFloorplan', { v1: location.name, v2: floorHeading })}
          >
            <defs>
              <pattern id={patternId} width="2" height="2" patternUnits="userSpaceOnUse">
                <path d="M 2 0 L 0 0 0 2" fill="none" stroke="#18181b" strokeWidth="0.06" />
              </pattern>
            </defs>

            <rect x="-60" y="-60" width="120" height="120" fill={`url(#${patternId})`} />

            {zonesSubset.map((z) => {
              const isSel = z.id === selectedZoneId;
              const count = shotCountByZone.get(z.id)?.total || 0;
              const shortLabel = formatCompactZoneLabel(z.name, z.bounds.width);
              const badgeWidth = Math.min(z.bounds.width - 0.4, Math.max(4.4, shortLabel.length * 0.43 + 1.8));
              return (
                <g
                  key={z.id}
                  onClick={() => handleFocusZone(z)}
                  onMouseEnter={() => setHoveredZoneName(z.name)}
                  onMouseLeave={() => setHoveredZoneName(null)}
                  className="cursor-pointer"
                >
                  <rect
                    x={z.bounds.x - z.bounds.width / 2}
                    y={z.bounds.z - z.bounds.depth / 2}
                    width={z.bounds.width}
                    height={z.bounds.depth}
                    rx="0.25"
                    fill={
                      isSel
                        ? '#26262e'
                        : z.floor === 2
                          ? '#191920'
                          : z.zoneType === 'machines'
                            ? '#1d1d24'
                            : z.zoneType === 'cardio'
                              ? '#17171d'
                              : '#111115'
                    }
                    stroke={isSel ? '#ffffff' : z.floor === 2 ? '#e4e4e7' : '#71717a'}
                    strokeWidth={isSel ? 0.24 : 0.12}
                  />
                  {renderZone2DSchematic(z)}
                  <rect
                    x={z.bounds.x - badgeWidth / 2}
                    y={z.bounds.z + z.bounds.depth / 2 - 1.5}
                    width={badgeWidth}
                    height={1.22}
                    rx="0.18"
                    fill="rgba(9,9,11,0.92)"
                    stroke={isSel ? '#ffffff' : 'rgba(255,255,255,0.26)'}
                    strokeWidth="0.06"
                    pointerEvents="none"
                  />
                  <text
                    x={z.bounds.x}
                    y={z.bounds.z + z.bounds.depth / 2 - 0.68}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize={z.bounds.width < 6.5 ? '0.52' : '0.62'}
                    fontWeight="700"
                    letterSpacing="0.02em"
                    pointerEvents="none"
                  >
                    {shortLabel} ({count})
                  </text>
                </g>
              );
            })}

            {showFovCones &&
              shotsSubset.map((s) => {
                const dx = s.targetPos.x - s.cameraPos.x;
                const dz = s.targetPos.z - s.cameraPos.z;
                const len = Math.hypot(dx, dz) || 1;
                const ux = dx / len;
                const uz = dz / len;
                const coneLen = Math.min(4.0, Math.max(1.8, len));
                const halfSpread = coneLen * 0.34;
                const tipX = s.cameraPos.x + ux * coneLen;
                const tipZ = s.cameraPos.z + uz * coneLen;
                const leftX = tipX - uz * halfSpread;
                const leftZ = tipZ + ux * halfSpread;
                const rightX = tipX + uz * halfSpread;
                const rightZ = tipZ - ux * halfSpread;
                const isSel = s.id === selectedShotId;
                return (
                  <polygon
                    key={`cone-${s.id}`}
                    points={`${s.cameraPos.x},${s.cameraPos.z} ${leftX},${leftZ} ${rightX},${rightZ}`}
                    fill={isSel ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)'}
                    stroke={isSel ? '#ffffff' : '#71717a'}
                    strokeWidth={isSel ? 0.1 : 0.06}
                    strokeDasharray={isSel ? undefined : '0.28 0.2'}
                    pointerEvents="none"
                  />
                );
              })}

            {shotsSubset.map((s) => {
              const isSel = s.id === selectedShotId;
              return (
                <g
                  key={s.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectZone(s.zoneId);
                    onSelectShot(s.id);
                  }}
                  className="cursor-pointer"
                >
                  {s.isImpossibleAngle && !isSel && (
                    <circle
                      cx={s.cameraPos.x}
                      cy={s.cameraPos.z}
                      r={1.08}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth="0.09"
                      strokeDasharray="0.24 0.18"
                    />
                  )}
                  <circle
                    cx={s.cameraPos.x}
                    cy={s.cameraPos.z}
                    r={isSel ? 0.96 : 0.78}
                    fill={isSel ? '#ffffff' : s.filmed ? '#27272a' : '#09090b'}
                    stroke={s.filmed && !isSel ? '#a1a1aa' : '#ffffff'}
                    strokeWidth={isSel ? 0.16 : 0.13}
                  />
                  <text
                    x={s.cameraPos.x}
                    y={s.cameraPos.z + 0.3}
                    textAnchor="middle"
                    fill={isSel ? '#09090b' : s.filmed ? '#d4d4d8' : '#ffffff'}
                    fontSize="0.86"
                    fontWeight="700"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {s.filmed ? '✓' : s.shotCode}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    );
  };

  return (
    <div
      key="map-mode-viewport"
      ref={containerRef}
      className={
        fillContainer
          ? 'relative w-full h-full bg-[#070709] overflow-hidden select-none'
          : 'relative w-full h-[520px] lg:h-[580px] rounded-2xl border border-zinc-800 bg-[#070709] overflow-hidden select-none'
      }
    >
      {/* Pure Monochrome Interactive 2D Architectural Blueprint (Zero GPU) OR Optimized 3D Lite */}
      {show2D ? (
        <div
          data-testid="gym-2d-blueprint"
          className={`w-full h-full flex flex-col lg:flex-row items-stretch justify-center gap-2 bg-[#070709] ${
            fillContainer
              ? hudCollapsed
                ? 'px-2 sm:px-3 pt-[86px] sm:pt-14 pb-12'
                : 'px-2 sm:px-3 pt-[86px] sm:pt-14 pb-20 sm:pb-24'
              : 'px-3 pt-[92px] sm:pt-16 pb-24'
          }`}
        >
          {floorView === 'both' && hasFloor2 ? (
            <>
              <div className="flex-[1.55] min-w-0 min-h-0 flex">
                {render2DFloorSheet(
                  floor1Zones,
                  shots.filter((s) => s.floor === 1),
                  'FLOOR 1 · MAIN HALL',
                  'mono-blueprint-grid-f1'
                )}
              </div>
              <div className="flex-1 min-w-0 min-h-0 flex">
                {render2DFloorSheet(
                  floor2Zones,
                  shots.filter((s) => s.floor === 2),
                  'FLOOR 2 · UPPER LEVEL',
                  'mono-blueprint-grid-f2'
                )}
              </div>
            </>
          ) : (
            render2DFloorSheet(
              floorView === 'floor2' && hasFloor2 ? floor2Zones : floor1Zones,
              shots.filter((s) =>
                floorView === 'floor2' && hasFloor2 ? s.floor === 2 : s.floor === 1
              ),
              floorView === 'floor2' && hasFloor2
                ? 'FLOOR 2 · UPPER LEVEL'
                : 'FLOOR 1 · MAIN HALL',
              'mono-blueprint-grid-single'
            )
          )}
        </div>
      ) : (
        <div key="webgl-mount" ref={mountRef} className="w-full h-full" data-testid="gym-3d-canvas-host" />
      )}

      {/* Top-Left Monochrome Architectural Legend + Instant Mode Switcher */}
      <div className="absolute top-2.5 sm:top-3 left-2.5 sm:left-3 z-10 flex flex-col gap-1.5 sm:gap-2 max-w-[calc(100%-20px)] pointer-events-none">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 sm:px-3 py-1 sm:py-1.5">
            <Compass className="w-3.5 h-3.5 text-white shrink-0" />
            <div className="min-w-0">
              <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.14em] text-white truncate">
                {location.name}
                <span className="sm:hidden font-mono text-zinc-400 ml-1.5">({shots.length})</span>
              </p>
              <p className="hidden sm:block text-[10px] text-zinc-400">
                {show2D ? tVis('visual:gymMap3d.k2dBlueprint') : tVis('visual:auto.k3dSpaceView')}{' '}{tVis('visual:gymMap3d.clickAnyRoomOrPin')}{shots.length})
              </p>
            </div>
          </div>

          {renderModeSwitcher()}
        </div>

        {hoveredZoneName && !selectedZone && (
          <div className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-[#09090b] px-2.5 py-1 text-[11px] text-zinc-200 w-fit">
            <MapPin className="w-3 h-3 text-white" />
            <span>{hoveredZoneName}</span>
          </div>
        )}
      </div>

      {/* Location Action Popover — Opens on clicking any room or camera pin */}
      {renderLocationActionPopover(false)}

      {/* Optical Viewfinder PiP Telemetry Frame (aligns over bottom-left WebGL scissor inset) */}
      {!show2D && showViewfinder && activeViewfinderShot && (
        <div
          data-testid="optical-viewfinder-pip-overlay"
          className="pointer-events-none absolute left-[14px] bottom-[86px] z-10 hidden sm:flex flex-col justify-between rounded border border-[#2BB3C0]/80 shadow-2xl overflow-hidden"
          style={{
            width: vfAspect === '9:16' ? '132px' : '206px',
            height:
              vfAspect === '9:16'
                ? '224px'
                : vfAspect === '2.39:1'
                  ? '86px'
                  : '116px',
          }}
        >
          {/* Rule of Thirds Hairlines */}
          <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-25">
            <div className="border-r border-b border-white/60" />
            <div className="border-r border-b border-white/60" />
            <div className="border-b border-white/60" />
            <div className="border-r border-b border-white/60" />
            <div className="border-r border-b border-white/60" />
            <div className="border-b border-white/60" />
            <div className="border-r border-white/60" />
            <div className="border-r border-white/60" />
            <div />
          </div>
          <div className="relative z-10 flex items-center justify-between px-1.5 py-0.5 bg-black/75 text-[9px] font-mono text-[#7DE3ED]">
            <span>{activeViewfinderShot.shotCode}</span>
            <span>{focalMm}{tVis('visual:gymMap3d.mm')}{' '}{vfAspect}</span>
          </div>
          <div className="relative z-10 px-1.5 py-0.5 bg-black/75 text-[8px] font-mono text-zinc-200 truncate">
            {isPlayingAnimatic ? `ANIMATIC · ${activeViewfinderShot.title}` : activeViewfinderShot.title}
          </div>
        </div>
      )}

      {/* Live Pre-Vis Animatic Subtitle Banner */}
      {!show2D && isPlayingAnimatic && activeViewfinderShot && (
        <div
          data-testid="previs-animatic-banner"
          className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-lg bg-[#09090b]/95 border border-[#38bdf8]/70 text-center max-w-[90%] shadow-xl"
        >
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#38bdf8]">{tVis('visual:gymMap3d.preVisAnimaticShot')}{activeViewfinderShot.shotCode} · {focalMm}{tVis('visual:gymMap3d.mm2')}{vfAspect})
          </div>
          <div className="text-xs font-medium text-white truncate">
            {activeViewfinderShot.title} — {activeViewfinderShot.movementAndAction}
          </div>
        </div>
      )}

      {/* Collapsible Monochrome Bottom HUD Dock */}
      <div className="absolute bottom-3 left-3 right-3 z-10 flex flex-col gap-2 pointer-events-none">
        {!hudCollapsed && (
          <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            {location.zones.map((z) => {
              const stats = shotCountByZone.get(z.id) || { total: 0, filmed: 0 };
              const isSel = z.id === selectedZoneId;
              return (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => handleFocusZone(z)}
                  className={`shrink-0 inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    isSel
                      ? 'bg-white text-black border-white'
                      : 'bg-[#09090b] text-zinc-300 border-zinc-800 hover:border-zinc-500 hover:text-white'
                  }`}
                >
                  <span className="font-mono text-[10px] opacity-70">F{z.floor}</span>
                  <span>{z.name.split('&')[0].trim()}</span>
                  <span className="font-mono text-[10px] tabular-nums opacity-75">
                    ({stats.total})
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-[#09090b] px-3 py-2">
          {!hudCollapsed ? (
            <>
              {/* Floor Toggles */}
              <div className="flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-zinc-400 mr-1" />
                {(
                  [
                    { id: 'both', label: 'Both Floors' },
                    { id: 'floor1', label: 'Floor 1' },
                    ...(location.floors > 1 ? [{ id: 'floor2', label: 'Floor 2' }] : []),
                  ] as Array<{ id: FloorViewMode; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleFloorChange(item.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      floorView === item.id
                        ? 'bg-white text-black'
                        : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* Camera Presets (3D only) + FOV Toggle */}
              <div className="flex items-center gap-1">
                {!show2D && (
                  <>
                    <Camera className="w-3.5 h-3.5 text-zinc-400 mr-1" />
                    {(
                      [
                        { id: 'isometric', label: 'Isometric' },
                        { id: 'top', label: 'Top-Down' },
                        { id: 'low', label: 'Low Angle' },
                      ] as Array<{ id: CameraPresetMode; label: string }>
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handlePresetChange(p.id)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                          cameraPreset === p.id
                            ? 'bg-zinc-800 text-white border border-zinc-600'
                            : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setShowFovCones((v) => !v)}
                  className="ml-1 inline-flex items-center gap-1 rounded-md border border-zinc-800 px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-600 hover:text-white transition-colors cursor-pointer"
                  title={tVis('visual:gymMap3d.toggleCameraFovSightlineCones')}
                >
                  {showFovCones ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  <span className="hidden sm:inline">{tVis('visual:gymMap3d.fov')}</span>
                </button>

                {!show2D && (
                  <>
                    {/* Optical Lens Focal Length + Aspect Selector */}
                    <div className="hidden md:inline-flex items-center gap-0.5 rounded-md border border-zinc-800 bg-[#050608] p-0.5 ml-1">
                      <button
                        type="button"
                        data-testid="toggle-viewfinder-pip-btn"
                        onClick={() => setShowViewfinder((v) => !v)}
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono cursor-pointer ${
                          showViewfinder ? 'bg-[#2BB3C0] text-[#05080A] font-semibold' : 'text-zinc-400 hover:text-white'
                        }`}
                        title={tVis('visual:gymMap3d.toggleOpticalViewfinderPictureIn')}
                      >
                        <Aperture className="w-3 h-3" />{tVis('visual:gymMap3d.vf')}</button>
                      {([16, 24, 35, 50, 85] as const).map((mm) => (
                        <button
                          key={mm}
                          type="button"
                          onClick={() => setFocalMm(mm)}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-mono cursor-pointer ${
                            focalMm === mm ? 'bg-zinc-700 text-white font-semibold' : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {mm}
                        </button>
                      ))}
                      <div className="w-20 shrink-0">
                        <ObsidianSelect
                          size="sm"
                          ariaLabel={tVis('visual:ariaLabels.viewfinderAspectRatio')}
                          value={vfAspect}
                          onChange={(val) => setVfAspect(val as '9:16' | '16:9' | '2.39:1')}
                          options={[
                            { value: '9:16', label: '9:16' },
                            { value: '16:9', label: '16:9' },
                            { value: '2.39:1', label: '2.39' },
                          ]}
                        />
                      </div>
                    </div>

                    {/* Sun Time-of-Day & Kelvin Rig */}
                    <div className="hidden lg:inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-[#050608] px-2 py-0.5 ml-1">
                      <Sun className="w-3 h-3 text-[#38bdf8]" />
                      <input
                        type="range"
                        aria-label={tVis('visual:gymMap3d.sunTimeOfDay')}
                        min={6}
                        max={22}
                        step={0.5}
                        value={sunHour}
                        onChange={(e) => setSunHour(Number(e.target.value))}
                        className="w-16 accent-[#38bdf8] cursor-pointer"
                      />
                      <span className="text-[10px] font-mono text-zinc-300 tabular-nums w-9">
                        {String(Math.floor(sunHour)).padStart(2, '0')}:{sunHour % 1 >= 0.5 ? '30' : '00'}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setKeyKelvin((prev) =>
                            prev === '2700K' ? '5600K' : prev === '5600K' ? '7500K' : '2700K'
                          )
                        }
                        className="px-1.5 py-0.5 text-[9px] font-mono rounded bg-zinc-800 text-zinc-200 hover:bg-zinc-700 cursor-pointer"
                        title={tVis('visual:gymMap3d.cyclePracticalKeyLightKelvin')}
                      >
                        {keyKelvin}
                      </button>
                    </div>

                    {/* Play Pre-Vis Animatic */}
                    {shots.length > 0 && (
                      <button
                        type="button"
                        data-testid="play-previs-animatic-btn"
                        onClick={() => setIsPlayingAnimatic((p) => !p)}
                        className={`ml-1 inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                          isPlayingAnimatic
                            ? 'bg-[#38bdf8] text-[#05080A]'
                            : 'bg-[#12222B] text-[#7DE3ED] border border-[#2BB3C0]/60 hover:bg-[#19303C]'
                        }`}
                      >
                        {isPlayingAnimatic ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                        <span>{isPlayingAnimatic ? tVis('visual:auto.stopAnimatic') : tVis('visual:auto.animatic')}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setIsPlayingAnimatic(false);
                        onSelectZone(null);
                        handlePresetChange('isometric');
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 hover:border-zinc-600 hover:text-white transition-colors cursor-pointer"
                      title={tVis('visual:gymMap3d.reset3dView')}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </>
          ) : (
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
              {show2D ? tVis('visual:auto.k2dMonochromeBlueprint') : tVis('visual:auto.k3dSpaceMapDragTo')}
            </span>
          )}

          <button
            type="button"
            onClick={() => setHudCollapsed((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            {hudCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />{tVis('visual:gymMap3d.controls')}</>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />{tVis('visual:gymMap3d.hide')}</>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
