import * as THREE from 'three';
import type { SuperhetParams, SuperhetSimulationResult } from '../../dsp/superheterodyne';
import {
  computeSignalStats,
  type SuperhetNodeId,
} from './stageMetadata';
import {
  createModuleScreenSurface,
  renderModuleScreen,
  type ModuleScreenSurface,
} from './moduleScreens';

export interface NodeBenchPosition {
  x: number;
  y: number;
  z: number;
}

export const NODE_POSITIONS: Record<SuperhetNodeId | 'psu', NodeBenchPosition> = {
  0: { x: -13.2, y: 0, z: 0.3 },
  1: { x: -9.8, y: 0, z: 0.3 },
  2: { x: -6.3, y: 0, z: 0.3 },
  psu: { x: -6.3, y: 0, z: -3.7 },
  3: { x: -2.7, y: 0, z: -3.7 },
  4: { x: -2.7, y: 0, z: 0.45 },
  5: { x: 0.8, y: 0, z: 0.3 },
  6: { x: 4.3, y: 0, z: 0.3 },
  7: { x: 7.8, y: 0, z: 0.3 },
  8: { x: 11.2, y: 0, z: 0.3 },
  9: { x: 14.6, y: 0, z: 0.3 },
};

export interface EquipmentPortRefs {
  rfIn?: THREE.Vector3;
  rfOut?: THREE.Vector3;
  loIn?: THREE.Vector3;
  loOut?: THREE.Vector3;
  dcIn?: THREE.Vector3;
  dcPosOut?: THREE.Vector3;
  dcNegOut?: THREE.Vector3;
}

export interface BuiltEquipmentModule {
  id: SuperhetNodeId | 'psu';
  group: THREE.Group;
  screenSurface: ModuleScreenSurface;
  selectionRing: THREE.Mesh;
  ports: EquipmentPortRefs;
  // Animated / parameter-driven sub-parts
  knobMesh?: THREE.Object3D;
  agcNeedle?: THREE.Object3D;
  speakerCone?: THREE.Object3D;
  statusLedMat?: THREE.MeshStandardMaterial;
  bypassBridge?: THREE.Mesh;
  mixerRingMat?: THREE.MeshStandardMaterial;
  detectorSwitch?: THREE.Object3D;
  focusTarget: THREE.Vector3;
  focusCameraOffset: THREE.Vector3;
}

export interface LabBenchSceneAssets {
  benchGroup: THREE.Group;
  modules: Map<SuperhetNodeId | 'psu', BuiltEquipmentModule>;
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
    textures: THREE.Texture[];
  };
}

function createBenchGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#141a22';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle calibrated ESD mat grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= canvas.width; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y <= canvas.height; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  // Major RF bench rail guide lines
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(32, 315);
  ctx.lineTo(canvas.width - 32, 315);
  ctx.stroke();

  // Rear support bus guide (DC PSU & LO)
  ctx.strokeStyle = 'rgba(20, 184, 166, 0.16)';
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(220, 130);
  ctx.lineTo(540, 130);
  ctx.stroke();
  ctx.setLineDash([]);

  // Silkscreen zone labels directly on ESD mat surface
  ctx.font = 'bold 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.34)';
  ctx.fillText('AUXILIARY SUPPLY & LO SYNTHESIS ZONE', 240, 108);
  ctx.fillText('PRIMARY SUPERHETERODYNE SIGNAL FLOW  (ANTENNA  →  RF  →  IF  →  BASEBAND  →  AUDIO)', 58, 466);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createStageBadgeTexture(code: string, name: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 12, 96);
  ctx.font = 'bold 26px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = accentHex;
  ctx.fillText(code, 26, 38);
  ctx.font = 'bold 30px sans-serif';
  ctx.fillStyle = '#f1f5f9';
  ctx.fillText(name, 26, 76);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildLabBenchScene(maxAnisotropy: number): LabBenchSceneAssets {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  // Shared PBR Materials
  const chassisDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.48,
      metalness: 0.55,
      envMapIntensity: 0.85,
    })
  );
  const aluminumFaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.34,
      metalness: 0.82,
      envMapIntensity: 0.9,
    })
  );
  const darkTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.6,
      metalness: 0.35,
    })
  );
  const goldConnectorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.22,
      metalness: 0.94,
      envMapIntensity: 1.0,
    })
  );
  const copperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.28,
      metalness: 0.88,
      envMapIntensity: 0.95,
    })
  );
  const rubberFootMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x090d14,
      roughness: 0.92,
      metalness: 0.05,
    })
  );
  const redTermMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.3 })
  );
  const blackTermMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.4, metalness: 0.3 })
  );

  // Shared Geometries
  const footGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.08, 14));
  const smaPortGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.085, 0.2, 16));
  const screenGeo = trackGeo(new THREE.PlaneGeometry(1.72, 1.02));
  const nameplateGeo = trackGeo(new THREE.PlaneGeometry(1.8, 0.32));

  // Knurled rotary dial via LatheGeometry
  const knobProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.16, 0),
    new THREE.Vector2(0.16, 0.1),
    new THREE.Vector2(0.14, 0.14),
    new THREE.Vector2(0, 0.14),
  ];
  const knobGeo = trackGeo(new THREE.LatheGeometry(knobProfile, 24));
  const knobPointerGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.03, 0.14));

  // 1. Lab Bench Base & Calibrated ESD Mat
  const benchGroup = new THREE.Group();
  const benchDeckGeo = trackGeo(new THREE.BoxGeometry(33.5, 0.45, 11.4));
  const benchDeckMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e242d,
      roughness: 0.72,
      metalness: 0.28,
    })
  );
  const benchDeck = new THREE.Mesh(benchDeckGeo, benchDeckMat);
  benchDeck.position.set(0.6, -0.23, -1.2);
  benchDeck.receiveShadow = true;
  benchGroup.add(benchDeck);

  // Aluminum front edge rail on bench
  const railGeo = trackGeo(new THREE.BoxGeometry(33.5, 0.12, 0.16));
  const frontRail = new THREE.Mesh(railGeo, aluminumFaceMat);
  frontRail.position.set(0.6, -0.05, 4.5);
  benchGroup.add(frontRail);

  const matTex = trackTex(createBenchGridTexture(maxAnisotropy));
  const esdMatGeo = trackGeo(new THREE.PlaneGeometry(32.2, 10.4));
  const esdMatMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      map: matTex,
      roughness: 0.86,
      metalness: 0.08,
    })
  );
  const esdMat = new THREE.Mesh(esdMatGeo, esdMatMaterial);
  esdMat.rotation.x = -Math.PI / 2;
  esdMat.position.set(0.6, 0.002, -1.2);
  esdMat.receiveShadow = true;
  benchGroup.add(esdMat);

  const modules = new Map<SuperhetNodeId | 'psu', BuiltEquipmentModule>();

  const makeModuleFrame = (
    id: SuperhetNodeId | 'psu',
    code: string,
    label: string,
    accentHexStr: string,
    accentHexNum: number,
    width = 2.35,
    height = 1.85,
    depth = 1.95
  ) => {
    const pos = NODE_POSITIONS[id];
    const group = new THREE.Group();
    group.position.set(pos.x, pos.y, pos.z);
    group.userData = { nodeId: id };

    // 4 rubber feet
    const fx = width * 0.38;
    const fz = depth * 0.38;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const foot = new THREE.Mesh(footGeo, rubberFootMat);
        foot.position.set(sx * fx, 0.04, sz * fz);
        group.add(foot);
      }
    }

    // Main anodized metal enclosure
    const bodyGeo = trackGeo(new THREE.BoxGeometry(width, height, depth));
    const body = new THREE.Mesh(bodyGeo, chassisDarkMat);
    body.position.set(0, height * 0.5 + 0.08, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Brushed aluminum front bezel
    const faceGeo = trackGeo(new THREE.BoxGeometry(width - 0.14, height - 0.16, 0.07));
    const face = new THREE.Mesh(faceGeo, aluminumFaceMat);
    face.position.set(0, height * 0.5 + 0.08, depth * 0.5 + 0.02);
    group.add(face);

    // Recessed dark display surround
    const bezelGeo = trackGeo(new THREE.BoxGeometry(1.82, 1.12, 0.05));
    const bezel = new THREE.Mesh(bezelGeo, darkTrimMat);
    bezel.position.set(-0.1, height * 0.62 + 0.06, depth * 0.5 + 0.05);
    group.add(bezel);

    // Live OLED CanvasTexture screen
    const screenSurface = createModuleScreenSurface(id, maxAnisotropy);
    trackTex(screenSurface.texture);
    const screenMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: screenSurface.texture,
      })
    );
    const screenMesh = new THREE.Mesh(screenGeo, screenMat);
    screenMesh.position.set(-0.1, height * 0.62 + 0.06, depth * 0.5 + 0.082);
    group.add(screenMesh);

    // Crisp silkscreened nameplate above/below screen
    const badgeTex = trackTex(createStageBadgeTexture(code, label, accentHexStr));
    const badgeMat = trackMat(new THREE.MeshBasicMaterial({ map: badgeTex }));
    const badgeMesh = new THREE.Mesh(nameplateGeo, badgeMat);
    badgeMesh.position.set(0, 0.34, depth * 0.5 + 0.07);
    group.add(badgeMesh);

    // Selection glow outline pad under the chassis
    const ringGeo = trackGeo(new THREE.RingGeometry(Math.max(width, depth) * 0.62, Math.max(width, depth) * 0.69, 4));
    ringGeo.rotateZ(Math.PI / 4);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: accentHexNum,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
      })
    );
    const selectionRing = new THREE.Mesh(ringGeo, ringMat);
    selectionRing.position.set(0, 0.015, 0);
    group.add(selectionRing);

    // Status LED on front bezel top-right
    const ledGeo = trackGeo(new THREE.SphereGeometry(0.048, 12, 12));
    const statusLedMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: accentHexNum,
        emissive: accentHexNum,
        emissiveIntensity: 0.75,
        roughness: 0.2,
      })
    );
    const led = new THREE.Mesh(ledGeo, statusLedMat);
    led.position.set(width * 0.39, height - 0.06, depth * 0.5 + 0.07);
    group.add(led);

    // Attach nodeId recursively so clicking ANY sub-part picks this module
    group.traverse((obj) => {
      obj.userData.nodeId = id;
    });

    return { group, screenSurface, selectionRing, statusLedMat, height, width, depth };
  };

  // Helper to add SMA connector aligned on Z or X
  const addSmaPort = (group: THREE.Group, x: number, y: number, z: number, axis: 'x' | 'z'): THREE.Vector3 => {
    const port = new THREE.Mesh(smaPortGeo, goldConnectorMat);
    port.position.set(x, y, z);
    if (axis === 'x') port.rotation.z = Math.PI / 2;
    else port.rotation.x = Math.PI / 2;
    port.userData.nodeId = group.userData.nodeId;
    group.add(port);
    return new THREE.Vector3(
      group.position.x + x,
      group.position.y + y,
      group.position.z + z
    );
  };

  // Helper to build a rotary knob
  const addRotaryKnob = (group: THREE.Group, x: number, y: number, z: number): THREE.Group => {
    const knobHolder = new THREE.Group();
    knobHolder.position.set(x, y, z);
    const knob = new THREE.Mesh(knobGeo, darkTrimMat);
    knob.rotation.x = Math.PI / 2;
    const ptr = new THREE.Mesh(knobPointerGeo, goldConnectorMat);
    ptr.position.set(0, 0.08, 0.13);
    knobHolder.add(knob, ptr);
    knobHolder.traverse((o) => {
      o.userData.nodeId = group.userData.nodeId;
    });
    group.add(knobHolder);
    return knobHolder;
  };

  // =========================================================================
  // NODE 0: Input Source & Receiving Antenna Terminal
  // =========================================================================
  {
    const base = makeModuleFrame(0, 'INPUT SOURCE', 'Antenna & Feed', '#38bdf8', 0x38bdf8, 2.25, 1.75, 1.9);
    // Ceramic insulator & telescopic RF whip antenna mounted on top
    const insGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 0.24, 16));
    const ins = new THREE.Mesh(insGeo, copperMat);
    ins.position.set(-0.55, base.height + 0.2, -0.2);
    const mastGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.055, 1.7, 12));
    const mast = new THREE.Mesh(mastGeo, aluminumFaceMat);
    mast.position.set(-0.55, base.height + 1.15, -0.2);
    const tipGeo = trackGeo(new THREE.SphereGeometry(0.085, 16, 16));
    const tip = new THREE.Mesh(tipGeo, goldConnectorMat);
    tip.position.set(-0.55, base.height + 2.02, -0.2);
    // Loop dipole element beside whip
    const loopGeo = trackGeo(new THREE.TorusGeometry(0.42, 0.035, 12, 32));
    const loop = new THREE.Mesh(loopGeo, copperMat);
    loop.position.set(0.45, base.height + 0.52, -0.2);
    base.group.add(ins, mast, tip, loop);

    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 0.95, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 0));
    modules.set(0, {
      id: 0,
      group: base.group,
      screenSurface: base.screenSurface,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      ports: { rfOut },
      focusTarget: new THREE.Vector3(NODE_POSITIONS[0].x, 1.35, NODE_POSITIONS[0].z),
      focusCameraOffset: new THREE.Vector3(0.4, 2.3, 5.2),
    });
  }

  // =========================================================================
  // STAGE 1: RF Preselector Bandpass Filter
  // =========================================================================
  {
    const base = makeModuleFrame(1, 'STAGE 1', 'RF Preselector', '#60a5fa', 0x60a5fa);
    // 5 resonant filter cavity barrels + brass tuning slugs on top
    const cavGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.36, 16));
    const slugGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 12));
    for (let i = -2; i <= 2; i++) {
      const cav = new THREE.Mesh(cavGeo, aluminumFaceMat);
      cav.position.set(i * 0.36, base.height + 0.24, -0.15);
      const slug = new THREE.Mesh(slugGeo, goldConnectorMat);
      slug.position.set(i * 0.36, base.height + 0.44, -0.15);
      base.group.add(cav, slug);
    }
    // Bypass bridge bar (glows amber when rfBypass is active)
    const bridgeGeo = trackGeo(new THREE.BoxGeometry(1.5, 0.08, 0.14));
    const bridgeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0,
        roughness: 0.35,
      })
    );
    const bypassBridge = new THREE.Mesh(bridgeGeo, bridgeMat);
    bypassBridge.position.set(0, base.height + 0.12, 0.55);
    base.group.add(bypassBridge);

    const knobMesh = addRotaryKnob(base.group, 0.88, 1.18, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 0.95, 0, 'x');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 0.95, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 1));
    modules.set(1, {
      id: 1,
      group: base.group,
      screenSurface: base.screenSurface,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      bypassBridge,
      ports: { rfIn, rfOut },
      focusTarget: new THREE.Vector3(NODE_POSITIONS[1].x, 1.1, NODE_POSITIONS[1].z),
      focusCameraOffset: new THREE.Vector3(0.2, 2.2, 5.0),
    });
  }

  // =========================================================================
  // STAGE 2: Low-Noise RF Amplifier (LNA) + External DC Power Supply Unit
  // =========================================================================
  {
    const base = makeModuleFrame(2, 'STAGE 2', 'RF Amp (LNA)', '#3b82f6', 0x3b82f6);
    // Anodized extruded cooling fins on top
    const finGeo = trackGeo(new THREE.BoxGeometry(0.07, 0.34, 1.45));
    for (let i = -4; i <= 4; i++) {
      const fin = new THREE.Mesh(finGeo, darkTrimMat);
      fin.position.set(i * 0.21, base.height + 0.24, -0.08);
      base.group.add(fin);
    }
    const knobMesh = addRotaryKnob(base.group, 0.88, 1.18, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 0.95, 0, 'x');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 0.95, 0, 'x');
    // Rear DC Power Input Barrel / Binding Jack
    const dcIn = addSmaPort(base.group, 0, 0.72, -base.depth * 0.5 - 0.08, 'z');
    base.group.traverse((o) => (o.userData.nodeId = 2));
    modules.set(2, {
      id: 2,
      group: base.group,
      screenSurface: base.screenSurface,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      ports: { rfIn, rfOut, dcIn },
      focusTarget: new THREE.Vector3(NODE_POSITIONS[2].x, 1.05, NODE_POSITIONS[2].z - 0.55),
      focusCameraOffset: new THREE.Vector3(1.5, 2.5, 5.4),
    });
  }

  // Separate Bench DC Power Supply Unit (wired to Stage 2 LNA only)
  {
    const base = makeModuleFrame('psu', 'DC BIAS', 'LNA +12V PSU', '#f59e0b', 0xf59e0b, 2.2, 1.55, 1.65);
    const ventGeo = trackGeo(new THREE.BoxGeometry(1.6, 0.08, 1.0));
    const vent = new THREE.Mesh(ventGeo, darkTrimMat);
    vent.position.set(0, base.height + 0.1, 0);
    base.group.add(vent);

    // Red (+VCC) and Black (GND) binding posts on front/bottom pointing toward Stage 2
    const postGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.22, 14));
    const posPost = new THREE.Mesh(postGeo, redTermMat);
    posPost.rotation.x = Math.PI / 2;
    posPost.position.set(-0.22, 0.35, base.depth * 0.5 + 0.1);
    const negPost = new THREE.Mesh(postGeo, blackTermMat);
    negPost.rotation.x = Math.PI / 2;
    negPost.position.set(0.22, 0.35, base.depth * 0.5 + 0.1);
    base.group.add(posPost, negPost);

    const dcPosOut = new THREE.Vector3(
      NODE_POSITIONS.psu.x - 0.22,
      0.35,
      NODE_POSITIONS.psu.z + base.depth * 0.5 + 0.12
    );
    const dcNegOut = new THREE.Vector3(
      NODE_POSITIONS.psu.x + 0.22,
      0.35,
      NODE_POSITIONS.psu.z + base.depth * 0.5 + 0.12
    );

    // Clicking the DC PSU focuses Stage 2 (LNA) so users see both PSU + LNA clearly
    base.group.traverse((o) => (o.userData.nodeId = 2));
    modules.set('psu', {
      id: 'psu',
      group: base.group,
      screenSurface: base.screenSurface,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      ports: { dcPosOut, dcNegOut },
      focusTarget: new THREE.Vector3(NODE_POSITIONS[2].x, 1.0, NODE_POSITIONS[2].z - 1.2),
      focusCameraOffset: new THREE.Vector3(2.2, 2.8, 5.8),
    });
  }

  // =========================================================================
  // STAGE 3: Independent Local Oscillator (LO) — No RF Input!
  // =========================================================================
  {
    const base = makeModuleFrame(3, 'STAGE 3', 'Local Oscillator', '#14b8a6', 0x14b8a6, 2.35, 1.8, 1.85);
    // Precision OCXO crystal oven dome on top
    const ovenGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.5, 0.42, 24));
    const oven = new THREE.Mesh(ovenGeo, aluminumFaceMat);
    oven.position.set(-0.35, base.height + 0.28, -0.1);
    const capGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 24));
    const cap = new THREE.Mesh(capGeo, copperMat);
    cap.position.set(-0.35, base.height + 0.52, -0.1);
    // Shielded synthesizer shield block
    const shieldGeo = trackGeo(new THREE.BoxGeometry(0.75, 0.3, 0.9));
    const shield = new THREE.Mesh(shieldGeo, darkTrimMat);
    shield.position.set(0.5, base.height + 0.22, -0.1);
    base.group.add(oven, cap, shield);

    const knobMesh = addRotaryKnob(base.group, 0.88, 1.18, base.depth * 0.5 + 0.06);
    // ONLY ONE PORT: LO Output pointing forward toward Stage 4 Mixer
    const loOut = addSmaPort(base.group, 0, 0.72, base.depth * 0.5 + 0.08, 'z');
    base.group.traverse((o) => (o.userData.nodeId = 3));
    modules.set(3, {
      id: 3,
      group: base.group,
      screenSurface: base.screenSurface,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      ports: { loOut },
      focusTarget: new THREE.Vector3(NODE_POSITIONS[3].x, 1.0, NODE_POSITIONS[3].z + 0.5),
      focusCameraOffset: new THREE.Vector3(2.0, 2.5, 5.2),
    });
  }

  // =========================================================================
  // STAGE 4: Frequency Mixer (RF × LO) — Two Distinct Converging Inputs
  // =========================================================================
  {
    const base = makeModuleFrame(4, 'STAGE 4', 'Mixer (RF × LO)', '#818cf8', 0x818cf8);
    // Copper double-balanced ferrite toroid ring + quad diode housing on top
    const toroidGeo = trackGeo(new THREE.TorusGeometry(0.38, 0.11, 16, 32));
    const mixerRingMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x818cf8,
        emissive: 0x4f46e5,
        emissiveIntensity: 0.45,
        roughness: 0.28,
        metalness: 0.78,
      })
    );
    const toroid = new THREE.Mesh(toroidGeo, mixerRingMat);
    toroid.rotation.x = Math.PI / 2;
    toroid.position.set(0, base.height + 0.24, 0);
    // Multiplication "X" crossbar emblem inside toroid
    const crossGeo = trackGeo(new THREE.BoxGeometry(0.45, 0.08, 0.08));
    const c1 = new THREE.Mesh(crossGeo, goldConnectorMat);
    c1.position.set(0, base.height + 0.24, 0);
    c1.rotation.y = Math.PI / 4;
    const c2 = new THREE.Mesh(crossGeo, goldConnectorMat);
    c2.position.set(0, base.height + 0.24, 0);
    c2.rotation.y = -Math.PI / 4;
    base.group.add(toroid, c1, c2);

    const knobMesh = addRotaryKnob(base.group, 0.88, 1.18, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 0.95, 0, 'x');
    const loIn = addSmaPort(base.group, 0, 0.72, -base.depth * 0.5 - 0.08, 'z');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 0.95, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 4));
    modules.set(4, {
      id: 4,
      group: base.group,
      screenSurface: base.screenSurface,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      mixerRingMat,
      ports: { rfIn, loIn, rfOut },
      focusTarget: new THREE.Vector3(NODE_POSITIONS[4].x, 1.1, NODE_POSITIONS[4].z - 0.35),
      focusCameraOffset: new THREE.Vector3(1.6, 2.6, 5.2),
    });
  }

  // =========================================================================
  // STAGE 5: Fixed Intermediate Frequency (IF) Filter
  // =========================================================================
  {
    const base = makeModuleFrame(5, 'STAGE 5', 'IF Filter', '#06b6d4', 0x06b6d4);
    // High-Q Quartz Crystal Ladder Cans on top
    const canGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.38, 0.52));
    for (let i = -2; i <= 2; i++) {
      const can = new THREE.Mesh(canGeo, aluminumFaceMat);
      can.position.set(i * 0.36, base.height + 0.26, -0.1);
      base.group.add(can);
    }
    const knobMesh = addRotaryKnob(base.group, 0.88, 1.18, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 0.95, 0, 'x');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 0.95, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 5));
    modules.set(5, {
      id: 5,
      group: base.group,
      screenSurface: base.screenSurface,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      ports: { rfIn, rfOut },
      focusTarget: new THREE.Vector3(NODE_POSITIONS[5].x, 1.05, NODE_POSITIONS[5].z),
      focusCameraOffset: new THREE.Vector3(0.2, 2.2, 5.0),
    });
  }

  // =========================================================================
  // STAGE 6: IF Amplifier & Automatic Gain Control (AGC)
  // =========================================================================
  {
    const base = makeModuleFrame(6, 'STAGE 6', 'IF Amp + AGC', '#22d3ee', 0x22d3ee);
    // Analog AGC Gain-Compensation Meter Box perched cleanly on top
    const meterBoxGeo = trackGeo(new THREE.BoxGeometry(1.1, 0.52, 0.48));
    const meterBox = new THREE.Mesh(meterBoxGeo, darkTrimMat);
    meterBox.position.set(-0.25, base.height + 0.32, 0.15);
    const dialFaceGeo = trackGeo(new THREE.PlaneGeometry(0.92, 0.36));
    const dialFaceMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xe2e8f0 }));
    const dialFace = new THREE.Mesh(dialFaceGeo, dialFaceMat);
    dialFace.position.set(-0.25, base.height + 0.32, 0.4);
    const needleGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.28, 0.03));
    const needleMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xef4444 }));
    const agcNeedle = new THREE.Group();
    agcNeedle.position.set(-0.25, base.height + 0.19, 0.42);
    const needleMesh = new THREE.Mesh(needleGeo, needleMat);
    needleMesh.position.y = 0.12;
    agcNeedle.add(needleMesh);
    base.group.add(meterBox, dialFace, agcNeedle);

    const knobMesh = addRotaryKnob(base.group, 0.88, 1.18, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 0.95, 0, 'x');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 0.95, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 6));
    modules.set(6, {
      id: 6,
      group: base.group,
      screenSurface: base.screenSurface,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      agcNeedle,
      ports: { rfIn, rfOut },
      focusTarget: new THREE.Vector3(NODE_POSITIONS[6].x, 1.15, NODE_POSITIONS[6].z),
      focusCameraOffset: new THREE.Vector3(0.2, 2.2, 5.0),
    });
  }

  // =========================================================================
  // STAGE 7: AM Envelope / Coherent Product Detector
  // =========================================================================
  {
    const base = makeModuleFrame(7, 'STAGE 7', 'AM Detector', '#2dd4bf', 0x2dd4bf);
    // Diode bridge / synchronous switch indicator housing on top
    const capGeo = trackGeo(new THREE.BoxGeometry(1.3, 0.24, 0.85));
    const cap = new THREE.Mesh(capGeo, aluminumFaceMat);
    cap.position.set(0, base.height + 0.18, 0);
    // Toggle lever reflecting Envelope vs Coherent mode
    const leverBaseGeo = trackGeo(new THREE.CylinderGeometry(0.1, 0.12, 0.14, 14));
    const leverBase = new THREE.Mesh(leverBaseGeo, goldConnectorMat);
    leverBase.position.set(0.88, 1.18, base.depth * 0.5 + 0.08);
    leverBase.rotation.x = Math.PI / 2;
    const detectorSwitch = new THREE.Group();
    detectorSwitch.position.set(0.88, 1.18, base.depth * 0.5 + 0.12);
    const stalkGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.24, 10));
    const stalk = new THREE.Mesh(stalkGeo, aluminumFaceMat);
    stalk.rotation.x = Math.PI / 2;
    stalk.position.z = 0.1;
    detectorSwitch.add(stalk);
    base.group.add(cap, leverBase, detectorSwitch);

    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 0.95, 0, 'x');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 0.95, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 7));
    modules.set(7, {
      id: 7,
      group: base.group,
      screenSurface: base.screenSurface,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      detectorSwitch,
      ports: { rfIn, rfOut },
      focusTarget: new THREE.Vector3(NODE_POSITIONS[7].x, 1.05, NODE_POSITIONS[7].z),
      focusCameraOffset: new THREE.Vector3(0.2, 2.2, 5.0),
    });
  }

  // =========================================================================
  // STAGE 8: Baseband Low-Pass Reconstruction Filter
  // =========================================================================
  {
    const base = makeModuleFrame(8, 'STAGE 8', 'Baseband LPF', '#34d399', 0x34d399);
    // Precision toroid inductors + film capacitors on top board
    const indGeo = trackGeo(new THREE.TorusGeometry(0.18, 0.06, 12, 22));
    for (let i = -1; i <= 1; i++) {
      const ind = new THREE.Mesh(indGeo, copperMat);
      ind.position.set(i * 0.52, base.height + 0.24, -0.12);
      base.group.add(ind);
    }
    const knobMesh = addRotaryKnob(base.group, 0.88, 1.18, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 0.95, 0, 'x');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 0.95, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 8));
    modules.set(8, {
      id: 8,
      group: base.group,
      screenSurface: base.screenSurface,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      ports: { rfIn, rfOut },
      focusTarget: new THREE.Vector3(NODE_POSITIONS[8].x, 1.05, NODE_POSITIONS[8].z),
      focusCameraOffset: new THREE.Vector3(0.2, 2.2, 5.0),
    });
  }

  // =========================================================================
  // STAGE 9: Audio Power Amplifier & Acoustic Monitor Speaker
  // =========================================================================
  {
    const base = makeModuleFrame(9, 'STAGE 9', 'Audio Amp + Out', '#10b981', 0x10b981, 2.45, 1.85, 1.95);
    const knobMesh = addRotaryKnob(base.group, 0.92, 1.18, base.depth * 0.5 + 0.06);

    // Acoustic Monitor Speaker Cabinet perched on top / angled toward user
    const spkCabinetGeo = trackGeo(new THREE.BoxGeometry(1.55, 1.18, 1.05));
    const spkCabinet = new THREE.Mesh(spkCabinetGeo, darkTrimMat);
    spkCabinet.position.set(0, base.height + 0.65, -0.05);
    spkCabinet.castShadow = true;

    const rimGeo = trackGeo(new THREE.TorusGeometry(0.42, 0.055, 14, 32));
    const rim = new THREE.Mesh(rimGeo, aluminumFaceMat);
    rim.position.set(0, base.height + 0.68, 0.49);

    const coneGeo = trackGeo(new THREE.ConeGeometry(0.39, 0.22, 28, 1, true));
    coneGeo.rotateX(-Math.PI / 2);
    const coneMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.7,
        metalness: 0.25,
        side: THREE.DoubleSide,
      })
    );
    const speakerCone = new THREE.Group();
    speakerCone.position.set(0, base.height + 0.68, 0.46);
    const coneMesh = new THREE.Mesh(coneGeo, coneMat);
    const dustCapGeo = trackGeo(new THREE.SphereGeometry(0.13, 18, 12));
    const dustCap = new THREE.Mesh(dustCapGeo, copperMat);
    dustCap.position.z = 0.04;
    speakerCone.add(coneMesh, dustCap);

    base.group.add(spkCabinet, rim, speakerCone);

    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 0.95, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 9));
    modules.set(9, {
      id: 9,
      group: base.group,
      screenSurface: base.screenSurface,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      speakerCone,
      ports: { rfIn },
      focusTarget: new THREE.Vector3(NODE_POSITIONS[9].x, 1.35, NODE_POSITIONS[9].z),
      focusCameraOffset: new THREE.Vector3(-0.6, 2.3, 5.2),
    });
  }

  return {
    benchGroup,
    modules,
    disposables: { geometries, materials, textures },
  };
}

/**
 * Sync physical hardware states (knob angles, AGC needle, bypass bridge, LEDs, screens)
 * directly from live DSP parameters and simulation results.
 */
export function updateLabEquipmentVisuals(
  assets: LabBenchSceneAssets,
  params: SuperhetParams,
  result: SuperhetSimulationResult,
  inputSource: 'math' | 'audio' | 'video',
  selectedNode: SuperhetNodeId,
  isInspecting: boolean,
  phaseNorm: number,
  elapsedSec: number,
  updateScreens: boolean
) {
  const m = result.metrics;
  const audioStats = computeSignalStats(result.recoveredOutput);
  const lnaStats = computeSignalStats(result.lnaOut);

  assets.modules.forEach((mod, id) => {
    const isHighlighted = isInspecting && id === selectedNode;
    const isSoftSelected = !isInspecting && id === selectedNode;

    // Update selection ring visibility
    const ringMat = mod.selectionRing.material as THREE.MeshBasicMaterial;
    ringMat.opacity = isHighlighted ? 0.92 : isSoftSelected ? 0.45 : 0.0;

    // Hardware control kinematics synced to DSP parameters
    if (id === 1) {
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = -((params.rfCenterFreqHz % 1200) / 1200) * Math.PI * 1.4;
      }
      if (mod.bypassBridge) {
        const bMat = mod.bypassBridge.material as THREE.MeshStandardMaterial;
        bMat.emissiveIntensity = params.rfBypass ? 0.95 : 0.0;
        mod.bypassBridge.position.y = params.rfBypass ? 1.98 : 1.93;
      }
    } else if (id === 2) {
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = -(params.lnaGainDb / 30) * Math.PI * 1.5;
      }
      if (mod.statusLedMat) {
        const clipping = params.lnaCompressionEnabled && lnaStats.peakV > params.lnaP1dBV;
        mod.statusLedMat.color.setHex(clipping ? 0xf59e0b : 0x3b82f6);
        mod.statusLedMat.emissive.setHex(clipping ? 0xf59e0b : 0x3b82f6);
      }
    } else if (id === 3 && mod.knobMesh) {
      mod.knobMesh.rotation.z = -((m.loActualFreqHz % 2000) / 2000) * Math.PI * 1.6;
    } else if (id === 4 && mod.mixerRingMat) {
      mod.mixerRingMat.emissiveIntensity = 0.35 + 0.25 * Math.sin(elapsedSec * 4.0);
    } else if (id === 5 && mod.knobMesh) {
      mod.knobMesh.rotation.z = -(params.ifBandwidthHz / 1000) * Math.PI * 1.2;
    } else if (id === 6) {
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = -(params.ifAmpGainDb / 36) * Math.PI * 1.5;
      }
      if (mod.agcNeedle) {
        // Needle deflects based on AGC gain compensation or IF output RMS
        const targetAngle = params.agcEnabled
          ? THREE.MathUtils.clamp((m.channelAttenuationDb / 24) * 0.55, -0.55, 0.55)
          : -0.45;
        mod.agcNeedle.rotation.z = THREE.MathUtils.lerp(mod.agcNeedle.rotation.z, targetAngle, 0.15);
      }
    } else if (id === 7 && mod.detectorSwitch) {
      mod.detectorSwitch.rotation.z = params.amDetectorType === 'envelope' ? 0.35 : -0.35;
    } else if (id === 8 && mod.knobMesh) {
      mod.knobMesh.rotation.z = -(params.basebandLpfCutoffHz / 500) * Math.PI * 1.2;
    } else if (id === 9) {
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = -(((params.audioAmpGainDb ?? 0) + 20) / 40) * Math.PI * 1.5;
      }
      if (mod.speakerCone) {
        // Real recovered audio excursion on the physical 3D speaker cone
        const samples = result.recoveredOutput;
        let sampleNorm = 0;
        if (samples && samples.length > 0) {
          const idx = Math.floor((phaseNorm % 1) * (samples.length - 1));
          const maxRef = Math.max(0.15, audioStats.peakV);
          sampleNorm = THREE.MathUtils.clamp(samples[idx] / maxRef, -1, 1);
        }
        const gainScale = THREE.MathUtils.clamp(
          Math.pow(10, (params.audioAmpGainDb ?? 0) / 20) * 0.04,
          0.015,
          0.11
        );
        mod.speakerCone.position.z = 0.46 + sampleNorm * gainScale;
      }
    }

    if (updateScreens) {
      renderModuleScreen(
        mod.screenSurface,
        params,
        result,
        inputSource,
        id === selectedNode,
        phaseNorm
      );
    }
  });
}
