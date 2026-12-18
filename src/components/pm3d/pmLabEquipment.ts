import * as THREE from 'three';
import type { PmParams, PmSimulationResult } from '../../dsp/pm';
import {
  createPmModuleScreen,
  renderPmModuleScreen,
  type PmModuleScreen,
} from './pmModuleScreens';
import { computePmStats, type PmNodeId } from './pmStageMetadata';

export const PM_NODE_POSITIONS: Record<PmNodeId, { x: number; y: number; z: number }> = {
  1: { x: -11.4, y: 0, z: 1.05 },
  2: { x: -6.8, y: 0, z: 1.05 },
  3: { x: -2.2, y: 0, z: 1.05 },
  4: { x: 2.4, y: 0, z: 1.05 },
  5: { x: 7.0, y: 0, z: 1.05 },
  6: { x: 11.6, y: 0, z: 1.05 },
  7: { x: 2.4, y: 0, z: -3.65 },
};

export interface PmBuiltModule {
  id: PmNodeId;
  group: THREE.Group;
  screen: PmModuleScreen;
  selectionRing: THREE.Mesh;
  ports: {
    rfIn?: THREE.Vector3;
    rfOut?: THREE.Vector3;
    bypassIn?: THREE.Vector3;
    bypassOut?: THREE.Vector3;
    fbIn?: THREE.Vector3;
    fbOut?: THREE.Vector3;
    altTap?: THREE.Vector3;
    altIn?: THREE.Vector3;
  };
  knobMesh?: THREE.Object3D;
  secondaryKnobMesh?: THREE.Object3D;
  limiterNeedle?: THREE.Object3D;
  speakerCone?: THREE.Object3D;
  pdRingMat?: THREE.MeshStandardMaterial;
  pllLockLedMat?: THREE.MeshStandardMaterial;
  statusLedMat: THREE.MeshStandardMaterial;
  focusTarget: THREE.Vector3;
  focusCameraOffset: THREE.Vector3;
}

export interface PmLabBenchAssets {
  benchGroup: THREE.Group;
  modules: Map<PmNodeId, PmBuiltModule>;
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

  // Primary PLL track
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(42, 345);
  ctx.lineTo(canvas.width - 42, 345);
  ctx.stroke();

  // Alt Freq Detector + Integrator branch markings
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.24)';
  ctx.setLineDash([8, 7]);
  ctx.beginPath();
  ctx.moveTo(230, 345);
  ctx.lineTo(270, 128);
  ctx.lineTo(540, 128);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = 'rgba(245, 158, 11, 0.48)';
  ctx.fillText('PARALLEL COMPARISON BRANCH: FREQ DETECTOR + INTEGRATOR (DC DRIFT DEMO)', 210, 96);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.36)';
  ctx.fillText(
    'PM COHERENT PLL RECEIVER  (RX PM → LIMITER → PHASE DET → LOOP FILTER → TRACKED CARRIER/PHASE ↔ FEEDBACK → RECOVERED m̂(t))',
    40,
    472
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
  ctx.font = 'bold 25px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = accentHex;
  ctx.fillText(code, 26, 38);
  ctx.font = 'bold 28px sans-serif';
  ctx.fillStyle = '#f1f5f9';
  ctx.fillText(name, 26, 76);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildPmLabBench(maxAnisotropy: number): PmLabBenchAssets {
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
  const screenGeo = trackGeo(new THREE.PlaneGeometry(1.94, 1.14));
  const nameplateGeo = trackGeo(new THREE.PlaneGeometry(2.04, 0.34));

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
  const benchDeckGeo = trackGeo(new THREE.BoxGeometry(28.0, 0.45, 11.4));
  const benchDeckMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e242d,
      roughness: 0.72,
      metalness: 0.28,
    })
  );
  const benchDeck = new THREE.Mesh(benchDeckGeo, benchDeckMat);
  benchDeck.position.set(0.1, -0.23, -1.05);
  benchDeck.receiveShadow = true;
  benchGroup.add(benchDeck);

  const railGeo = trackGeo(new THREE.BoxGeometry(28.0, 0.12, 0.16));
  const frontRail = new THREE.Mesh(railGeo, aluminumFaceMat);
  frontRail.position.set(0.1, -0.05, 4.65);
  benchGroup.add(frontRail);

  const matTex = trackTex(createBenchGridTexture(maxAnisotropy));
  const esdMatGeo = trackGeo(new THREE.PlaneGeometry(26.8, 10.4));
  const esdMatMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      map: matTex,
      roughness: 0.86,
      metalness: 0.08,
    })
  );
  const esdMat = new THREE.Mesh(esdMatGeo, esdMatMaterial);
  esdMat.rotation.x = -Math.PI / 2;
  esdMat.position.set(0.1, 0.002, -1.05);
  esdMat.receiveShadow = true;
  benchGroup.add(esdMat);

  const modules = new Map<PmNodeId, PmBuiltModule>();

  const makeModuleFrame = (
    id: PmNodeId,
    code: string,
    label: string,
    accentHexStr: string,
    accentHexNum: number,
    width = 2.72,
    height = 2.02,
    depth = 2.08
  ) => {
    const pos = PM_NODE_POSITIONS[id];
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

    const bezelGeo = trackGeo(new THREE.BoxGeometry(2.04, 1.24, 0.05));
    const bezel = new THREE.Mesh(bezelGeo, darkTrimMat);
    bezel.position.set(-0.16, height * 0.62 + 0.06, depth * 0.5 + 0.05);
    group.add(bezel);

    const screen = createPmModuleScreen(id, maxAnisotropy);
    trackTex(screen.texture);
    const screenMat = trackMat(new THREE.MeshBasicMaterial({ map: screen.texture }));
    const screenMesh = new THREE.Mesh(screenGeo, screenMat);
    screenMesh.position.set(-0.16, height * 0.62 + 0.06, depth * 0.5 + 0.082);
    group.add(screenMesh);

    const badgeTex = trackTex(createNameplateTexture(code, label, accentHexStr));
    const badgeMat = trackMat(new THREE.MeshBasicMaterial({ map: badgeTex }));
    const badgeMesh = new THREE.Mesh(nameplateGeo, badgeMat);
    badgeMesh.position.set(0, 0.36, depth * 0.5 + 0.07);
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

    const ledGeo = trackGeo(new THREE.SphereGeometry(0.052, 12, 12));
    const statusLedMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: accentHexNum,
        emissive: accentHexNum,
        emissiveIntensity: 0.78,
        roughness: 0.2,
      })
    );
    const led = new THREE.Mesh(ledGeo, statusLedMat);
    led.position.set(width * 0.4, height - 0.06, depth * 0.5 + 0.07);
    group.add(led);

    return { group, screen, selectionRing, statusLedMat, height, width, depth };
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

  // Stage 1: Received PM Input r(t)
  {
    const base = makeModuleFrame(1, 'STAGE 1', 'RX PM Input r(t)', '#38bdf8', 0x38bdf8);
    const insGeo = trackGeo(new THREE.CylinderGeometry(0.15, 0.19, 0.24, 16));
    const ins = new THREE.Mesh(insGeo, copperMat);
    ins.position.set(-0.55, base.height + 0.2, -0.2);
    const mastGeo = trackGeo(new THREE.CylinderGeometry(0.034, 0.055, 1.7, 12));
    const mast = new THREE.Mesh(mastGeo, aluminumFaceMat);
    mast.position.set(-0.55, base.height + 1.15, -0.2);
    const tipGeo = trackGeo(new THREE.SphereGeometry(0.088, 16, 16));
    const tip = new THREE.Mesh(tipGeo, goldConnectorMat);
    tip.position.set(-0.55, base.height + 2.02, -0.2);
    const phaseRingGeo = trackGeo(new THREE.TorusGeometry(0.28, 0.06, 12, 24));
    const phaseRing = new THREE.Mesh(phaseRingGeo, copperMat);
    phaseRing.position.set(0.42, base.height + 0.4, -0.15);
    base.group.add(ins, mast, tip, phaseRing);

    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 1.0, 0, 'x');
    const bypassOut = addSmaPort(base.group, 0.55, 1.0, base.depth * 0.5 + 0.08, 'z');
    base.group.traverse((o) => (o.userData.nodeId = 1));
    modules.set(1, {
      id: 1,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      ports: { rfOut, bypassOut },
      focusTarget: new THREE.Vector3(PM_NODE_POSITIONS[1].x, 1.3, PM_NODE_POSITIONS[1].z),
      focusCameraOffset: new THREE.Vector3(0.4, 2.3, 5.4),
    });
  }

  // Stage 2: Amplitude Limiter
  {
    const base = makeModuleFrame(2, 'STAGE 2', 'Amp Limiter', '#60a5fa', 0x60a5fa);
    const meterBoxGeo = trackGeo(new THREE.BoxGeometry(1.25, 0.56, 0.5));
    const meterBox = new THREE.Mesh(meterBoxGeo, darkTrimMat);
    meterBox.position.set(-0.2, base.height + 0.34, 0.15);
    const dialFaceGeo = trackGeo(new THREE.PlaneGeometry(1.06, 0.38));
    const dialFaceMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xe2e8f0 }));
    const dialFace = new THREE.Mesh(dialFaceGeo, dialFaceMat);
    dialFace.position.set(-0.2, base.height + 0.34, 0.41);
    const needleGeo = trackGeo(new THREE.BoxGeometry(0.032, 0.3, 0.03));
    const needleMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x2563eb }));
    const limiterNeedle = new THREE.Group();
    limiterNeedle.position.set(-0.2, base.height + 0.2, 0.43);
    const needleMesh = new THREE.Mesh(needleGeo, needleMat);
    needleMesh.position.y = 0.13;
    limiterNeedle.add(needleMesh);
    base.group.add(meterBox, dialFace, limiterNeedle);

    const knobMesh = addKnob(base.group, 1.03, 1.32, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 1.0, 0, 'x');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 1.0, 0, 'x');
    const altTap = addSmaPort(base.group, 0.4, 1.0, -base.depth * 0.5 - 0.08, 'z');
    base.group.traverse((o) => (o.userData.nodeId = 2));
    modules.set(2, {
      id: 2,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      limiterNeedle,
      ports: { rfIn, rfOut, altTap },
      focusTarget: new THREE.Vector3(PM_NODE_POSITIONS[2].x, 1.25, PM_NODE_POSITIONS[2].z),
      focusCameraOffset: new THREE.Vector3(0.2, 2.3, 5.2),
    });
  }

  // Stage 3: PLL Phase Detector (Inputs: Limited PM + Tracked VCO Feedback)
  {
    const base = makeModuleFrame(3, 'STAGE 3', 'PLL Phase Det.', '#818cf8', 0x818cf8);
    const toroidGeo = trackGeo(new THREE.TorusGeometry(0.4, 0.11, 16, 30));
    const pdRingMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x818cf8,
        emissive: 0x4f46e5,
        emissiveIntensity: 0.45,
        roughness: 0.28,
        metalness: 0.78,
      })
    );
    const toroid = new THREE.Mesh(toroidGeo, pdRingMat);
    toroid.rotation.x = Math.PI / 2;
    toroid.position.set(0, base.height + 0.24, 0);
    const crossGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.08, 0.08));
    const c1 = new THREE.Mesh(crossGeo, goldConnectorMat);
    c1.position.set(0, base.height + 0.24, 0);
    c1.rotation.y = Math.PI / 4;
    const c2 = new THREE.Mesh(crossGeo, goldConnectorMat);
    c2.position.set(0, base.height + 0.24, 0);
    c2.rotation.y = -Math.PI / 4;
    base.group.add(toroid, c1, c2);

    const knobMesh = addKnob(base.group, 1.03, 1.32, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 1.0, 0, 'x');
    const bypassIn = addSmaPort(base.group, -0.55, 1.0, base.depth * 0.5 + 0.08, 'z');
    const fbIn = addSmaPort(base.group, 0, 0.9, -base.depth * 0.5 - 0.08, 'z');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 1.0, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 3));
    modules.set(3, {
      id: 3,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      pdRingMat,
      ports: { rfIn, bypassIn, fbIn, rfOut },
      focusTarget: new THREE.Vector3(PM_NODE_POSITIONS[3].x, 1.2, PM_NODE_POSITIONS[3].z),
      focusCameraOffset: new THREE.Vector3(0.4, 2.3, 5.2),
    });
  }

  // Stage 4: PLL Loop Filter
  {
    const base = makeModuleFrame(4, 'STAGE 4', 'PLL Loop Filter', '#2dd4bf', 0x2dd4bf);
    const capGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.48, 18));
    for (let i = -1; i <= 1; i++) {
      const cap = new THREE.Mesh(capGeo, i === 0 ? copperMat : aluminumFaceMat);
      cap.position.set(i * 0.56, base.height + 0.3, -0.1);
      base.group.add(cap);
    }
    const knobMesh = addKnob(base.group, 1.03, 1.48, base.depth * 0.5 + 0.06);
    const secondaryKnobMesh = addKnob(base.group, 1.03, 1.02, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 1.0, 0, 'x');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 1.0, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 4));
    modules.set(4, {
      id: 4,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      secondaryKnobMesh,
      ports: { rfIn, rfOut },
      focusTarget: new THREE.Vector3(PM_NODE_POSITIONS[4].x, 1.2, PM_NODE_POSITIONS[4].z),
      focusCameraOffset: new THREE.Vector3(0.2, 2.3, 5.2),
    });
  }

  // Stage 5: PLL Tracked Carrier / Phase Recovery (with VCO oven + Feedback output + Lock LED)
  {
    const base = makeModuleFrame(5, 'STAGE 5', 'Phase Recovery', '#14b8a6', 0x14b8a6);
    const vcoOvenGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.5, 0.48, 24));
    const vcoOven = new THREE.Mesh(vcoOvenGeo, aluminumFaceMat);
    vcoOven.position.set(-0.36, base.height + 0.3, -0.1);
    const vcoCapGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.09, 24));
    const vcoCap = new THREE.Mesh(vcoCapGeo, copperMat);
    vcoCap.position.set(-0.36, base.height + 0.56, -0.1);

    const pllLockLedMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x10b981,
        emissiveIntensity: 0.95,
        roughness: 0.2,
      })
    );
    const lockLed = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.09, 14, 14)), pllLockLedMat);
    lockLed.position.set(0.56, base.height + 0.32, 0.28);
    base.group.add(vcoOven, vcoCap, lockLed);

    const knobMesh = addKnob(base.group, 1.03, 1.32, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 1.0, 0, 'x');
    const fbOut = addSmaPort(base.group, 0, 0.9, -base.depth * 0.5 - 0.08, 'z');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 1.0, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 5));
    modules.set(5, {
      id: 5,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      pllLockLedMat,
      ports: { rfIn, fbOut, rfOut },
      focusTarget: new THREE.Vector3(PM_NODE_POSITIONS[5].x, 1.25, PM_NODE_POSITIONS[5].z),
      focusCameraOffset: new THREE.Vector3(0.2, 2.3, 5.2),
    });
  }

  // Stage 6: Recovered PM Message Scope & Monitor
  {
    const base = makeModuleFrame(6, 'STAGE 6', 'Recovered Out', '#10b981', 0x10b981);
    const spkCabinetGeo = trackGeo(new THREE.BoxGeometry(1.65, 1.2, 1.08));
    const spkCabinet = new THREE.Mesh(spkCabinetGeo, darkTrimMat);
    spkCabinet.position.set(0, base.height + 0.68, -0.05);
    spkCabinet.castShadow = true;

    const rimGeo = trackGeo(new THREE.TorusGeometry(0.43, 0.056, 14, 32));
    const rim = new THREE.Mesh(rimGeo, aluminumFaceMat);
    rim.position.set(0, base.height + 0.7, 0.5);

    const coneGeo = trackGeo(new THREE.ConeGeometry(0.4, 0.22, 28, 1, true));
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
    speakerCone.position.set(0, base.height + 0.7, 0.47);
    const coneMesh = new THREE.Mesh(coneGeo, coneMat);
    const dustCapGeo = trackGeo(new THREE.SphereGeometry(0.135, 18, 12));
    const dustCap = new THREE.Mesh(dustCapGeo, copperMat);
    dustCap.position.z = 0.04;
    speakerCone.add(coneMesh, dustCap);
    base.group.add(spkCabinet, rim, speakerCone);

    const knobMesh = addKnob(base.group, 1.03, 1.32, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 1.0, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 6));
    modules.set(6, {
      id: 6,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      speakerCone,
      ports: { rfIn },
      focusTarget: new THREE.Vector3(PM_NODE_POSITIONS[6].x, 1.35, PM_NODE_POSITIONS[6].z),
      focusCameraOffset: new THREE.Vector3(-0.6, 2.3, 5.4),
    });
  }

  // Stage 7: Alternative Parallel Branch — Frequency Detector + Integrator (Comparison)
  {
    const base = makeModuleFrame(7, 'ALT PATH', 'Freq Det + Int.', '#f59e0b', 0xf59e0b, 3.0, 2.02, 2.1);
    const fTankGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.55, 20));
    const fTank = new THREE.Mesh(fTankGeo, copperMat);
    fTank.position.set(-0.65, base.height + 0.34, -0.05);
    const intBoxGeo = trackGeo(new THREE.BoxGeometry(0.95, 0.44, 0.68));
    const intBox = new THREE.Mesh(intBoxGeo, darkTrimMat);
    intBox.position.set(0.55, base.height + 0.28, -0.05);
    const bridgeGeo = trackGeo(new THREE.BoxGeometry(1.1, 0.07, 0.1));
    const bridge = new THREE.Mesh(bridgeGeo, goldConnectorMat);
    bridge.position.set(-0.05, base.height + 0.46, -0.05);
    base.group.add(fTank, intBox, bridge);

    const knobMesh = addKnob(base.group, 1.15, 1.32, base.depth * 0.5 + 0.06);
    const altIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 1.0, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 7));
    modules.set(7, {
      id: 7,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      ports: { altIn },
      focusTarget: new THREE.Vector3(PM_NODE_POSITIONS[7].x, 1.25, PM_NODE_POSITIONS[7].z),
      focusCameraOffset: new THREE.Vector3(0.4, 2.5, 5.5),
    });
  }

  return {
    benchGroup,
    modules,
    disposables: { geometries, materials, textures },
  };
}

export function updatePmLabEquipmentVisuals(
  assets: PmLabBenchAssets,
  params: PmParams,
  result: PmSimulationResult,
  selectedNode: PmNodeId,
  isInspecting: boolean,
  phaseNorm: number,
  elapsedSec: number,
  updateScreens: boolean
) {
  const m = result.metrics;
  const msgStats = computePmStats(result.message);

  assets.modules.forEach((mod, id) => {
    const isHighlighted = isInspecting && id === selectedNode;
    const isSoftSelected = !isInspecting && id === selectedNode;
    const ringMat = mod.selectionRing.material as THREE.MeshBasicMaterial;
    ringMat.opacity = isHighlighted ? 0.92 : isSoftSelected ? 0.45 : 0.0;

    if (id === 2) {
      if (mod.limiterNeedle) {
        const compRatio = params.limiterEnabled
          ? THREE.MathUtils.clamp((m.envelopeBeforeLimiterVarPct - m.envelopeAfterLimiterVarPct) / 25, -0.35, 0.55)
          : -0.52;
        mod.limiterNeedle.rotation.z = THREE.MathUtils.lerp(mod.limiterNeedle.rotation.z, compRatio, 0.16);
      }
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = params.limiterEnabled ? 0.55 : -0.85;
      }
      const hex = params.limiterEnabled ? 0x60a5fa : 0xf59e0b;
      mod.statusLedMat.color.setHex(hex);
      mod.statusLedMat.emissive.setHex(hex);
    } else if (id === 3 && mod.pdRingMat) {
      mod.pdRingMat.emissiveIntensity = 0.34 + 0.22 * Math.sin(elapsedSec * 4.5);
    } else if (id === 4) {
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = -(Math.min(1, params.pllBandwidthHz / 1500)) * Math.PI;
      }
      if (mod.secondaryKnobMesh) {
        mod.secondaryKnobMesh.rotation.z = -(params.pllLoopGain / 3.0) * Math.PI;
      }
    } else if (id === 5) {
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = -(Math.min(1, params.pllTrackingRangeHz / 1500)) * Math.PI;
      }
      if (mod.pllLockLedMat) {
        const lockHex = m.pllLocked ? 0x10b981 : 0xf43f5e;
        mod.pllLockLedMat.color.setHex(lockHex);
        mod.pllLockLedMat.emissive.setHex(lockHex);
        mod.pllLockLedMat.emissiveIntensity = m.pllLocked ? 0.95 : 0.4 + 0.6 * Math.abs(Math.sin(elapsedSec * 8));
      }
      const hex = m.pllLocked ? 0x14b8a6 : 0xf43f5e;
      mod.statusLedMat.color.setHex(hex);
      mod.statusLedMat.emissive.setHex(hex);
    } else if (id === 6) {
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = -m.correlation * Math.PI * 0.95;
      }
      if (mod.speakerCone) {
        const samples = result.recoveredMessagePll;
        let excursion = 0;
        if (samples && samples.length > 0) {
          const idx = Math.floor((phaseNorm % 1) * (samples.length - 1));
          const refPeak = Math.max(0.25, msgStats.peakV);
          excursion = THREE.MathUtils.clamp(samples[idx] / refPeak, -1.2, 1.2) * 0.085;
        }
        mod.speakerCone.position.z = 0.47 + excursion;
      }
      const hex = m.correlation < 0.8 ? 0xf59e0b : 0x10b981;
      mod.statusLedMat.color.setHex(hex);
      mod.statusLedMat.emissive.setHex(hex);
    }

    if (updateScreens) {
      renderPmModuleScreen(mod.screen, params, result, id === selectedNode, phaseNorm);
    }
  });
}
