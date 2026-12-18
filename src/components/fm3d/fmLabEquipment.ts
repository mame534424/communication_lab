import * as THREE from 'three';
import type { FmDetectorType, FmParams, FmSimulationResult } from '../../dsp/fm';
import {
  createFmModuleScreen,
  renderFmModuleScreen,
  type FmModuleScreen,
} from './fmModuleScreens';
import { computeFmStats, type FmNodeId } from './fmStageMetadata';

export const FM_NODE_POSITIONS: Record<FmNodeId, { x: number; y: number; z: number }> = {
  1: { x: -7.6, y: 0, z: 0.45 },
  2: { x: -2.6, y: 0, z: 0.45 },
  3: { x: 2.7, y: 0, z: 0.45 },
  4: { x: 7.9, y: 0, z: 0.45 },
};

export interface FmBuiltModule {
  id: FmNodeId;
  group: THREE.Group;
  screen: FmModuleScreen;
  selectionRing: THREE.Mesh;
  ports: {
    rfIn?: THREE.Vector3;
    rfOut?: THREE.Vector3;
    bypassIn?: THREE.Vector3;
    bypassOut?: THREE.Vector3;
  };
  knobMesh?: THREE.Object3D;
  secondaryKnobMesh?: THREE.Object3D;
  limiterNeedle?: THREE.Object3D;
  speakerCone?: THREE.Object3D;
  detectorAssemblies?: Record<FmDetectorType, THREE.Group>;
  detectorRingMat?: THREE.MeshStandardMaterial;
  detectorNameplates?: Record<FmDetectorType, THREE.Mesh>;
  pllLockLedMat?: THREE.MeshStandardMaterial;
  statusLedMat: THREE.MeshStandardMaterial;
  focusTarget: THREE.Vector3;
  focusCameraOffset: THREE.Vector3;
}

export interface FmLabBenchAssets {
  benchGroup: THREE.Group;
  modules: Map<FmNodeId, FmBuiltModule>;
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

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(68, 292);
  ctx.lineTo(canvas.width - 68, 292);
  ctx.stroke();

  // Limiter bypass path markings
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.22)';
  ctx.setLineDash([7, 7]);
  ctx.beginPath();
  ctx.moveTo(210, 292);
  ctx.lineTo(250, 175);
  ctx.lineTo(490, 175);
  ctx.lineTo(530, 292);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = 'bold 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = 'rgba(245, 158, 11, 0.42)';
  ctx.fillText('LIMITER BYPASS PATH (WHEN LIMITER OFF)', 235, 160);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.38)';
  ctx.fillText(
    'FM RECEIVER LAB BENCH  (RECEIVED FM  →  AMPLITUDE LIMITER  →  SELECTABLE FM DETECTOR  →  RECOVERED m̂(t))',
    76,
    458
  );

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createNameplateTexture(code: string, name: string, accentHex: string): THREE.CanvasTexture {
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
  ctx.font = 'bold 28px sans-serif';
  ctx.fillStyle = '#f1f5f9';
  ctx.fillText(name, 26, 76);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildFmLabBench(maxAnisotropy: number): FmLabBenchAssets {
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

  const chassisDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.48,
      metalness: 0.56,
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

  const footGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.08, 14));
  const smaPortGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.22, 16));
  const screenGeo = trackGeo(new THREE.PlaneGeometry(2.14, 1.24));
  const nameplateGeo = trackGeo(new THREE.PlaneGeometry(2.26, 0.36));

  const knobProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.16, 0),
    new THREE.Vector2(0.16, 0.1),
    new THREE.Vector2(0.14, 0.14),
    new THREE.Vector2(0, 0.14),
  ];
  const knobGeo = trackGeo(new THREE.LatheGeometry(knobProfile, 24));
  const knobPointerGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.03, 0.14));

  const benchGroup = new THREE.Group();
  const benchDeckGeo = trackGeo(new THREE.BoxGeometry(22.4, 0.45, 9.8));
  const benchDeckMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e242d,
      roughness: 0.72,
      metalness: 0.28,
    })
  );
  const benchDeck = new THREE.Mesh(benchDeckGeo, benchDeckMat);
  benchDeck.position.set(0.15, -0.23, -0.35);
  benchDeck.receiveShadow = true;
  benchGroup.add(benchDeck);

  const railGeo = trackGeo(new THREE.BoxGeometry(22.4, 0.12, 0.16));
  const frontRail = new THREE.Mesh(railGeo, aluminumFaceMat);
  frontRail.position.set(0.15, -0.05, 4.55);
  benchGroup.add(frontRail);

  const matTex = trackTex(createBenchGridTexture(maxAnisotropy));
  const esdMatGeo = trackGeo(new THREE.PlaneGeometry(21.4, 8.9));
  const esdMatMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      map: matTex,
      roughness: 0.86,
      metalness: 0.08,
    })
  );
  const esdMat = new THREE.Mesh(esdMatGeo, esdMatMaterial);
  esdMat.rotation.x = -Math.PI / 2;
  esdMat.position.set(0.15, 0.002, -0.35);
  esdMat.receiveShadow = true;
  benchGroup.add(esdMat);

  const modules = new Map<FmNodeId, FmBuiltModule>();

  const makeModuleFrame = (
    id: FmNodeId,
    code: string,
    label: string,
    accentHexStr: string,
    accentHexNum: number,
    width = 3.04,
    height = 2.16,
    depth = 2.26
  ) => {
    const pos = FM_NODE_POSITIONS[id];
    const group = new THREE.Group();
    group.position.set(pos.x, pos.y, pos.z);
    group.userData = { nodeId: id };

    const fx = width * 0.38;
    const fz = depth * 0.38;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const foot = new THREE.Mesh(footGeo, rubberFootMat);
        foot.position.set(sx * fx, 0.04, sz * fz);
        group.add(foot);
      }
    }

    const bodyGeo = trackGeo(new THREE.BoxGeometry(width, height, depth));
    const body = new THREE.Mesh(bodyGeo, chassisDarkMat);
    body.position.set(0, height * 0.5 + 0.08, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const faceGeo = trackGeo(new THREE.BoxGeometry(width - 0.14, height - 0.16, 0.07));
    const face = new THREE.Mesh(faceGeo, aluminumFaceMat);
    face.position.set(0, height * 0.5 + 0.08, depth * 0.5 + 0.02);
    group.add(face);

    const bezelGeo = trackGeo(new THREE.BoxGeometry(2.26, 1.36, 0.05));
    const bezel = new THREE.Mesh(bezelGeo, darkTrimMat);
    bezel.position.set(-0.22, height * 0.62 + 0.06, depth * 0.5 + 0.05);
    group.add(bezel);

    const screen = createFmModuleScreen(id, maxAnisotropy);
    trackTex(screen.texture);
    const screenMat = trackMat(new THREE.MeshBasicMaterial({ map: screen.texture }));
    const screenMesh = new THREE.Mesh(screenGeo, screenMat);
    screenMesh.position.set(-0.22, height * 0.62 + 0.06, depth * 0.5 + 0.082);
    group.add(screenMesh);

    const badgeTex = trackTex(createNameplateTexture(code, label, accentHexStr));
    const badgeMat = trackMat(new THREE.MeshBasicMaterial({ map: badgeTex }));
    const badgeMesh = new THREE.Mesh(nameplateGeo, badgeMat);
    badgeMesh.position.set(0, 0.36, depth * 0.5 + 0.072);
    group.add(badgeMesh);

    const ringGeo = trackGeo(
      new THREE.RingGeometry(Math.max(width, depth) * 0.62, Math.max(width, depth) * 0.69, 4)
    );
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

    const ledGeo = trackGeo(new THREE.SphereGeometry(0.055, 12, 12));
    const statusLedMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: accentHexNum,
        emissive: accentHexNum,
        emissiveIntensity: 0.8,
        roughness: 0.2,
      })
    );
    const led = new THREE.Mesh(ledGeo, statusLedMat);
    led.position.set(width * 0.41, height - 0.06, depth * 0.5 + 0.07);
    group.add(led);

    return { group, screen, selectionRing, statusLedMat, badgeMesh, height, width, depth };
  };

  const addSmaPort = (
    group: THREE.Group,
    x: number,
    y: number,
    z: number,
    axis: 'x' | 'z'
  ): THREE.Vector3 => {
    const port = new THREE.Mesh(smaPortGeo, goldConnectorMat);
    port.position.set(x, y, z);
    if (axis === 'x') port.rotation.z = Math.PI / 2;
    else port.rotation.x = Math.PI / 2;
    group.add(port);
    return new THREE.Vector3(group.position.x + x, group.position.y + y, group.position.z + z);
  };

  const addKnob = (group: THREE.Group, x: number, y: number, z: number): THREE.Group => {
    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    const knob = new THREE.Mesh(knobGeo, darkTrimMat);
    knob.rotation.x = Math.PI / 2;
    const ptr = new THREE.Mesh(knobPointerGeo, goldConnectorMat);
    ptr.position.set(0, 0.08, 0.13);
    holder.add(knob, ptr);
    group.add(holder);
    return holder;
  };

  // Stage 1: Received FM Input & Deviation Analyzer
  {
    const base = makeModuleFrame(1, 'STAGE 1', 'RX FM Input r(t)', '#38bdf8', 0x38bdf8);
    const insGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.2, 0.25, 16));
    const ins = new THREE.Mesh(insGeo, copperMat);
    ins.position.set(-0.62, base.height + 0.2, -0.2);
    const mastGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.056, 1.8, 12));
    const mast = new THREE.Mesh(mastGeo, aluminumFaceMat);
    mast.position.set(-0.62, base.height + 1.2, -0.2);
    const tipGeo = trackGeo(new THREE.SphereGeometry(0.092, 16, 16));
    const tip = new THREE.Mesh(tipGeo, goldConnectorMat);
    tip.position.set(-0.62, base.height + 2.12, -0.2);

    // Wideband helical RF coil on roof
    const coilGeo = trackGeo(new THREE.TorusKnotGeometry(0.28, 0.05, 48, 8, 2, 3));
    const coil = new THREE.Mesh(coilGeo, copperMat);
    coil.position.set(0.45, base.height + 0.48, -0.15);
    base.group.add(ins, mast, tip, coil);

    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 1.05, 0, 'x');
    const bypassOut = addSmaPort(base.group, 0.6, 1.05, -base.depth * 0.5 - 0.08, 'z');
    base.group.traverse((o) => (o.userData.nodeId = 1));
    modules.set(1, {
      id: 1,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      ports: { rfOut, bypassOut },
      focusTarget: new THREE.Vector3(FM_NODE_POSITIONS[1].x, 1.35, FM_NODE_POSITIONS[1].z),
      focusCameraOffset: new THREE.Vector3(0.4, 2.4, 5.6),
    });
  }

  // Stage 2: Hard Amplitude Limiter (with physical Envelope Meter & Bypass indicator)
  {
    const base = makeModuleFrame(2, 'STAGE 2', 'Amp Limiter', '#60a5fa', 0x60a5fa);
    const meterBoxGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.62, 0.56));
    const meterBox = new THREE.Mesh(meterBoxGeo, darkTrimMat);
    meterBox.position.set(-0.18, base.height + 0.38, 0.15);
    const dialFaceGeo = trackGeo(new THREE.PlaneGeometry(1.22, 0.42));
    const dialFaceMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xe2e8f0 }));
    const dialFace = new THREE.Mesh(dialFaceGeo, dialFaceMat);
    dialFace.position.set(-0.18, base.height + 0.38, 0.44);
    const needleGeo = trackGeo(new THREE.BoxGeometry(0.034, 0.32, 0.03));
    const needleMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x2563eb }));
    const limiterNeedle = new THREE.Group();
    limiterNeedle.position.set(-0.18, base.height + 0.22, 0.46);
    const needleMesh = new THREE.Mesh(needleGeo, needleMat);
    needleMesh.position.y = 0.14;
    limiterNeedle.add(needleMesh);

    // Dual hard-clipping diode limiter cylinders
    const diodeGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.42, 16));
    const d1 = new THREE.Mesh(diodeGeo, copperMat);
    d1.position.set(0.86, base.height + 0.3, 0.05);
    const d2 = new THREE.Mesh(diodeGeo, goldConnectorMat);
    d2.position.set(1.16, base.height + 0.3, 0.05);
    base.group.add(meterBox, dialFace, limiterNeedle, d1, d2);

    const knobMesh = addKnob(base.group, 1.18, 1.38, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 1.05, 0, 'x');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 1.05, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 2));
    modules.set(2, {
      id: 2,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      limiterNeedle,
      ports: { rfIn, rfOut },
      focusTarget: new THREE.Vector3(FM_NODE_POSITIONS[2].x, 1.25, FM_NODE_POSITIONS[2].z),
      focusCameraOffset: new THREE.Vector3(0.2, 2.4, 5.5),
    });
  }

  // Stage 3: Selectable FM Detector (4 Distinct Hardware Assemblies toggled via .visible)
  {
    const base = makeModuleFrame(3, 'STAGE 3', 'FM Detector', '#10b981', 0x10b981, 3.36, 2.16, 2.34);

    // 4 Dynamic Nameplates for Slope / Balanced / Quadrature / PLL
    base.badgeMesh.visible = false;
    const plateSpecs: Record<FmDetectorType, { code: string; name: string; hex: string }> = {
      slope: { code: 'STAGE 3 · SLOPE', name: 'Off-Tuned LC Slope', hex: '#f59e0b' },
      balanced: { code: 'STAGE 3 · BALANCED', name: 'Dual-Tank Discriminator', hex: '#a855f7' },
      quadrature: { code: 'STAGE 3 · QUAD', name: '90° Quadrature Det.', hex: '#14b8a6' },
      pll: { code: 'STAGE 3 · PLL', name: 'PLL FM (PD → LF → VCO)', hex: '#10b981' },
    };
    const detectorNameplates = {} as Record<FmDetectorType, THREE.Mesh>;
    (Object.keys(plateSpecs) as FmDetectorType[]).forEach((detKey) => {
      const spec = plateSpecs[detKey];
      const tex = trackTex(createNameplateTexture(spec.code, spec.name, spec.hex));
      const mat = trackMat(new THREE.MeshBasicMaterial({ map: tex }));
      const mesh = new THREE.Mesh(nameplateGeo, mat);
      mesh.position.set(0, 0.36, base.depth * 0.5 + 0.072);
      mesh.visible = detKey === 'pll';
      base.group.add(mesh);
      detectorNameplates[detKey] = mesh;
    });

    const detectorRingMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x059669,
        emissiveIntensity: 0.45,
        roughness: 0.28,
        metalness: 0.78,
      })
    );

    // 3A. Slope Detector Hardware (Single Off-Tuned LC Tank + Diode Skirt Can)
    const slopeGroup = new THREE.Group();
    const sTankGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.68, 22));
    const sTank = new THREE.Mesh(sTankGeo, copperMat);
    sTank.position.set(-0.45, base.height + 0.4, -0.1);
    const sCoilGeo = trackGeo(new THREE.TorusGeometry(0.24, 0.07, 14, 24));
    const sCoil = new THREE.Mesh(sCoilGeo, goldConnectorMat);
    sCoil.position.set(0.45, base.height + 0.34, -0.1);
    slopeGroup.add(sTank, sCoil);

    // 3B. Balanced Discriminator Hardware (Twin Symmetrical Opposed LC Tanks + Center Combiner)
    const balancedGroup = new THREE.Group();
    const bTankGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.64, 20));
    const upperTank = new THREE.Mesh(bTankGeo, copperMat);
    upperTank.position.set(-0.85, base.height + 0.38, -0.05);
    const lowerTank = new THREE.Mesh(bTankGeo, aluminumFaceMat);
    lowerTank.position.set(0.85, base.height + 0.38, -0.05);
    const diffCombGeo = trackGeo(new THREE.BoxGeometry(0.86, 0.34, 0.48));
    const diffComb = new THREE.Mesh(diffCombGeo, darkTrimMat);
    diffComb.position.set(0, base.height + 0.25, -0.05);
    const bridgeGeo = trackGeo(new THREE.BoxGeometry(1.72, 0.08, 0.1));
    const bridge = new THREE.Mesh(bridgeGeo, goldConnectorMat);
    bridge.position.set(0, base.height + 0.44, -0.05);
    balancedGroup.add(upperTank, lowerTank, diffComb, bridge);

    // 3C. Quadrature Detector Hardware (90° Tank Coil + Coincidence Multiplier Toroid + LPF)
    const quadGroup = new THREE.Group();
    const qTankGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.54, 20));
    const qTank = new THREE.Mesh(qTankGeo, copperMat);
    qTank.position.set(-0.85, base.height + 0.34, -0.08);
    const qToroidGeo = trackGeo(new THREE.TorusGeometry(0.3, 0.09, 14, 28));
    const qToroid = new THREE.Mesh(qToroidGeo, detectorRingMat);
    qToroid.rotation.x = Math.PI / 2;
    qToroid.position.set(0, base.height + 0.24, -0.08);
    const qLpfGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.34, 0.54));
    const qLpf = new THREE.Mesh(qLpfGeo, aluminumFaceMat);
    qLpf.position.set(0.88, base.height + 0.25, -0.08);
    quadGroup.add(qTank, qToroid, qLpf);

    // 3D. PLL FM Detector Hardware (Phase Detector -> Loop Filter -> VCO + Feedback Loop + Lock LED)
    const pllGroup = new THREE.Group();
    const pdToroidGeo = trackGeo(new THREE.TorusGeometry(0.27, 0.085, 14, 28));
    const pdToroid = new THREE.Mesh(pdToroidGeo, detectorRingMat);
    pdToroid.rotation.x = Math.PI / 2;
    pdToroid.position.set(-0.96, base.height + 0.24, 0.06);

    const lfBoxGeo = trackGeo(new THREE.BoxGeometry(0.76, 0.44, 0.64));
    const lfBox = new THREE.Mesh(lfBoxGeo, darkTrimMat);
    lfBox.position.set(0, base.height + 0.3, 0.06);
    const lfCapGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.26, 14));
    const lfCap = new THREE.Mesh(lfCapGeo, aluminumFaceMat);
    lfCap.position.set(0, base.height + 0.62, 0.06);

    const vcoCanGeo = trackGeo(new THREE.CylinderGeometry(0.33, 0.36, 0.54, 22));
    const vcoCan = new THREE.Mesh(vcoCanGeo, copperMat);
    vcoCan.position.set(0.98, base.height + 0.34, 0.06);

    // Physical feedback loop connecting VCO back to Phase Detector
    const fbCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.98, base.height + 0.42, -0.25),
      new THREE.Vector3(0.5, base.height + 0.62, -0.68),
      new THREE.Vector3(-0.5, base.height + 0.62, -0.68),
      new THREE.Vector3(-0.96, base.height + 0.38, -0.25),
    ]);
    const fbGeo = trackGeo(new THREE.TubeGeometry(fbCurve, 28, 0.048, 10, false));
    const fbMesh = new THREE.Mesh(fbGeo, goldConnectorMat);

    const pllLockLedMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x10b981,
        emissiveIntensity: 1.0,
        roughness: 0.2,
      })
    );
    const pllLockLed = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.085, 14, 14)), pllLockLedMat);
    pllLockLed.position.set(0, base.height + 0.55, 0.39);
    pllGroup.add(pdToroid, lfBox, lfCap, vcoCan, fbMesh, pllLockLed);

    base.group.add(slopeGroup, balancedGroup, quadGroup, pllGroup);

    const knobMesh = addKnob(base.group, 1.24, 1.56, base.depth * 0.5 + 0.06);
    const secondaryKnobMesh = addKnob(base.group, 1.24, 1.06, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 1.05, 0, 'x');
    const bypassIn = addSmaPort(base.group, -0.7, 1.05, -base.depth * 0.5 - 0.08, 'z');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 1.05, 0, 'x');

    base.group.traverse((o) => (o.userData.nodeId = 3));
    modules.set(3, {
      id: 3,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      secondaryKnobMesh,
      detectorAssemblies: {
        slope: slopeGroup,
        balanced: balancedGroup,
        quadrature: quadGroup,
        pll: pllGroup,
      },
      detectorRingMat,
      detectorNameplates,
      pllLockLedMat,
      ports: { rfIn, bypassIn, rfOut },
      focusTarget: new THREE.Vector3(FM_NODE_POSITIONS[3].x, 1.35, FM_NODE_POSITIONS[3].z),
      focusCameraOffset: new THREE.Vector3(0.4, 2.5, 5.8),
    });
  }

  // Stage 4: Recovered FM Message Oscilloscope & Acoustic Monitor
  {
    const base = makeModuleFrame(4, 'STAGE 4', 'Recovered m̂(t)', '#10b981', 0x10b981);
    const spkCabinetGeo = trackGeo(new THREE.BoxGeometry(1.75, 1.26, 1.12));
    const spkCabinet = new THREE.Mesh(spkCabinetGeo, darkTrimMat);
    spkCabinet.position.set(0, base.height + 0.72, -0.05);
    spkCabinet.castShadow = true;

    const rimGeo = trackGeo(new THREE.TorusGeometry(0.45, 0.058, 14, 32));
    const rim = new THREE.Mesh(rimGeo, aluminumFaceMat);
    rim.position.set(0, base.height + 0.74, 0.52);

    const coneGeo = trackGeo(new THREE.ConeGeometry(0.42, 0.22, 28, 1, true));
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
    speakerCone.position.set(0, base.height + 0.74, 0.49);
    const coneMesh = new THREE.Mesh(coneGeo, coneMat);
    const dustCapGeo = trackGeo(new THREE.SphereGeometry(0.14, 18, 12));
    const dustCap = new THREE.Mesh(dustCapGeo, copperMat);
    dustCap.position.z = 0.04;
    speakerCone.add(coneMesh, dustCap);
    base.group.add(spkCabinet, rim, speakerCone);

    const knobMesh = addKnob(base.group, 1.18, 1.38, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 1.05, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 4));
    modules.set(4, {
      id: 4,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      speakerCone,
      ports: { rfIn },
      focusTarget: new THREE.Vector3(FM_NODE_POSITIONS[4].x, 1.4, FM_NODE_POSITIONS[4].z),
      focusCameraOffset: new THREE.Vector3(-0.6, 2.4, 5.6),
    });
  }

  return {
    benchGroup,
    modules,
    disposables: { geometries, materials, textures },
  };
}

export function updateFmLabEquipmentVisuals(
  assets: FmLabBenchAssets,
  params: FmParams,
  result: FmSimulationResult,
  selectedNode: FmNodeId,
  isInspecting: boolean,
  phaseNorm: number,
  elapsedSec: number,
  updateScreens: boolean
) {
  const m = result.metrics;
  const det = params.activeDetector;
  const msgStats = computeFmStats(result.message);

  const detHex =
    det === 'slope'
      ? 0xf59e0b
      : det === 'balanced'
        ? 0xa855f7
        : det === 'quadrature'
          ? 0x14b8a6
          : m.pllLocked
            ? 0x10b981
            : 0xf43f5e;

  assets.modules.forEach((mod, id) => {
    const isHighlighted = isInspecting && id === selectedNode;
    const isSoftSelected = !isInspecting && id === selectedNode;
    const ringMat = mod.selectionRing.material as THREE.MeshBasicMaterial;
    ringMat.opacity = isHighlighted ? 0.92 : isSoftSelected ? 0.45 : 0.0;

    if (id === 1) {
      mod.statusLedMat.color.setHex(0x38bdf8);
      mod.statusLedMat.emissive.setHex(0x38bdf8);
    } else if (id === 2) {
      if (mod.limiterNeedle) {
        const compRatio = params.limiterEnabled
          ? THREE.MathUtils.clamp((m.envelopeBeforeLimiterVarPct - m.envelopeAfterLimiterVarPct) / 25, -0.35, 0.55)
          : -0.52;
        mod.limiterNeedle.rotation.z = THREE.MathUtils.lerp(mod.limiterNeedle.rotation.z, compRatio, 0.16);
      }
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = params.limiterEnabled ? 0.55 : -0.85;
      }
      const limHex = params.limiterEnabled ? 0x60a5fa : 0xf59e0b;
      mod.statusLedMat.color.setHex(limHex);
      mod.statusLedMat.emissive.setHex(limHex);
    } else if (id === 3) {
      if (mod.detectorAssemblies) {
        (Object.keys(mod.detectorAssemblies) as FmDetectorType[]).forEach((k) => {
          mod.detectorAssemblies![k].visible = k === det;
        });
      }
      if (mod.detectorNameplates) {
        (Object.keys(mod.detectorNameplates) as FmDetectorType[]).forEach((k) => {
          mod.detectorNameplates![k].visible = k === det;
        });
      }
      if (mod.detectorRingMat) {
        mod.detectorRingMat.color.setHex(detHex);
        mod.detectorRingMat.emissive.setHex(detHex);
        mod.detectorRingMat.emissiveIntensity = 0.34 + 0.24 * Math.sin(elapsedSec * 4.4);
      }
      if (mod.pllLockLedMat) {
        const lockHex = m.pllLocked ? 0x10b981 : 0xf43f5e;
        mod.pllLockLedMat.color.setHex(lockHex);
        mod.pllLockLedMat.emissive.setHex(lockHex);
        mod.pllLockLedMat.emissiveIntensity = m.pllLocked ? 0.95 : 0.4 + 0.6 * Math.abs(Math.sin(elapsedSec * 8));
      }
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = -(Math.min(1, params.pllBandwidthHz / 1500)) * Math.PI * 1.1;
      }
      if (mod.secondaryKnobMesh) {
        mod.secondaryKnobMesh.rotation.z = -(Math.min(1, params.lpfCutoffHz / 1500)) * Math.PI * 1.1;
      }
      ringMat.color.setHex(detHex);
      mod.statusLedMat.color.setHex(detHex);
      mod.statusLedMat.emissive.setHex(detHex);
    } else if (id === 4) {
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = -m.correlation * Math.PI * 0.95;
      }
      if (mod.speakerCone) {
        const samples = result.recoveredMessage;
        let excursion = 0;
        if (samples && samples.length > 0) {
          const idx = Math.floor((phaseNorm % 1) * (samples.length - 1));
          const refPeak = Math.max(0.25, msgStats.peakV);
          excursion = THREE.MathUtils.clamp(samples[idx] / refPeak, -1.2, 1.2) * 0.088;
        }
        mod.speakerCone.position.z = 0.49 + excursion;
      }
      const outHex = m.correlation < 0.8 ? 0xf59e0b : 0x10b981;
      mod.statusLedMat.color.setHex(outHex);
      mod.statusLedMat.emissive.setHex(outHex);
    }

    if (updateScreens) {
      renderFmModuleScreen(mod.screen, params, result, id === selectedNode, phaseNorm);
    }
  });
}
