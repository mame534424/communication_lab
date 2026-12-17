import * as THREE from 'three';
import { computeDsbLpfFrequencyResponse } from '../../dsp/dsbSc';
import type { SsbScParams, SsbScResult } from '../../dsp/ssbSc';
import {
  createSsbModuleScreen,
  renderSsbModuleScreen,
  type SsbModuleScreen,
} from './ssbModuleScreens';
import { computeSsbStats, type SsbNodeId } from './ssbStageMetadata';

export const SSB_NODE_POSITIONS: Record<SsbNodeId, { x: number; y: number; z: number }> = {
  1: { x: -10.8, y: 0, z: 0.45 },
  2: { x: -6.4, y: 0, z: 0.45 },
  3: { x: -2.0, y: 0, z: -3.85 },
  4: { x: -2.0, y: 0, z: 0.6 },
  5: { x: 2.5, y: 0, z: 0.45 },
  6: { x: 7.0, y: 0, z: 0.45 },
};

export interface SsbBuiltModule {
  id: SsbNodeId;
  group: THREE.Group;
  screen: SsbModuleScreen;
  selectionRing: THREE.Mesh;
  ports: {
    rfIn?: THREE.Vector3;
    rfOut?: THREE.Vector3;
    loIn?: THREE.Vector3;
    loOut?: THREE.Vector3;
  };
  knobMesh?: THREE.Object3D;
  phaseKnobMesh?: THREE.Object3D;
  agcNeedle?: THREE.Object3D;
  speakerCone?: THREE.Object3D;
  statusLedMat: THREE.MeshStandardMaterial;
  mixerRingMat?: THREE.MeshStandardMaterial;
  focusTarget: THREE.Vector3;
  focusCameraOffset: THREE.Vector3;
}

export interface SsbLabBenchAssets {
  benchGroup: THREE.Group;
  modules: Map<SsbNodeId, SsbBuiltModule>;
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

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(48, 325);
  ctx.lineTo(canvas.width - 48, 325);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(20, 184, 166, 0.22)';
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(360, 125);
  ctx.lineTo(520, 125);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = 'bold 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.36)';
  ctx.fillText('INDEPENDENT LOCAL OSCILLATOR REFERENCE BRANCH (NO RF INPUT)', 240, 102);
  ctx.fillText(
    'SSB-SC COHERENT RECEIVER CHAIN  (RX SSB  →  AGC  →  PRODUCT DETECTOR  →  BASEBAND LPF  →  RECOVERED OUTPUT)',
    46,
    468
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
  ctx.font = 'bold 30px sans-serif';
  ctx.fillStyle = '#f1f5f9';
  ctx.fillText(name, 26, 76);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildSsbLabBench(maxAnisotropy: number): SsbLabBenchAssets {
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

  // Bench Surface & ESD Mat
  const benchGroup = new THREE.Group();
  const benchDeckGeo = trackGeo(new THREE.BoxGeometry(24.8, 0.45, 11.4));
  const benchDeckMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e242d,
      roughness: 0.72,
      metalness: 0.28,
    })
  );
  const benchDeck = new THREE.Mesh(benchDeckGeo, benchDeckMat);
  benchDeck.position.set(-1.9, -0.23, -1.2);
  benchDeck.receiveShadow = true;
  benchGroup.add(benchDeck);

  const railGeo = trackGeo(new THREE.BoxGeometry(24.8, 0.12, 0.16));
  const frontRail = new THREE.Mesh(railGeo, aluminumFaceMat);
  frontRail.position.set(-1.9, -0.05, 4.5);
  benchGroup.add(frontRail);

  const matTex = trackTex(createBenchGridTexture(maxAnisotropy));
  const esdMatGeo = trackGeo(new THREE.PlaneGeometry(23.6, 10.4));
  const esdMatMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      map: matTex,
      roughness: 0.86,
      metalness: 0.08,
    })
  );
  const esdMat = new THREE.Mesh(esdMatGeo, esdMatMaterial);
  esdMat.rotation.x = -Math.PI / 2;
  esdMat.position.set(-1.9, 0.002, -1.2);
  esdMat.receiveShadow = true;
  benchGroup.add(esdMat);

  const modules = new Map<SsbNodeId, SsbBuiltModule>();

  const makeModuleFrame = (
    id: SsbNodeId,
    code: string,
    label: string,
    accentHexStr: string,
    accentHexNum: number,
    width = 2.68,
    height = 2.02,
    depth = 2.08
  ) => {
    const pos = SSB_NODE_POSITIONS[id];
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
    bezel.position.set(-0.14, height * 0.62 + 0.06, depth * 0.5 + 0.05);
    group.add(bezel);

    const screen = createSsbModuleScreen(id, maxAnisotropy);
    trackTex(screen.texture);
    const screenMat = trackMat(new THREE.MeshBasicMaterial({ map: screen.texture }));
    const screenMesh = new THREE.Mesh(screenGeo, screenMat);
    screenMesh.position.set(-0.14, height * 0.62 + 0.06, depth * 0.5 + 0.082);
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

    group.traverse((o) => {
      o.userData.nodeId = id;
    });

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
    port.userData.nodeId = group.userData.nodeId;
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
    holder.traverse((o) => (o.userData.nodeId = group.userData.nodeId));
    group.add(holder);
    return holder;
  };

  // Stage 1: Received SSB-SC Signal RF Input Front-End
  {
    const base = makeModuleFrame(1, 'STAGE 1', 'Rx SSB Input', '#38bdf8', 0x38bdf8);
    const insGeo = trackGeo(new THREE.CylinderGeometry(0.15, 0.19, 0.24, 16));
    const ins = new THREE.Mesh(insGeo, copperMat);
    ins.position.set(-0.55, base.height + 0.2, -0.2);
    const mastGeo = trackGeo(new THREE.CylinderGeometry(0.034, 0.055, 1.7, 12));
    const mast = new THREE.Mesh(mastGeo, aluminumFaceMat);
    mast.position.set(-0.55, base.height + 1.15, -0.2);
    const tipGeo = trackGeo(new THREE.SphereGeometry(0.088, 16, 16));
    const tip = new THREE.Mesh(tipGeo, goldConnectorMat);
    tip.position.set(-0.55, base.height + 2.02, -0.2);
    // Asymmetric single-sideband resonator fins
    const finGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 24));
    const fin = new THREE.Mesh(finGeo, copperMat);
    fin.rotation.z = Math.PI / 2;
    fin.position.set(0.42, base.height + 0.44, -0.15);
    base.group.add(ins, mast, tip, fin);

    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 1.0, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 1));
    modules.set(1, {
      id: 1,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      ports: { rfOut },
      focusTarget: new THREE.Vector3(SSB_NODE_POSITIONS[1].x, 1.3, SSB_NODE_POSITIONS[1].z),
      focusCameraOffset: new THREE.Vector3(0.4, 2.3, 5.4),
    });
  }

  // Stage 2: Receiver AGC with physical analog meter needle
  {
    const base = makeModuleFrame(2, 'STAGE 2', 'Receiver AGC', '#60a5fa', 0x60a5fa);
    const meterBoxGeo = trackGeo(new THREE.BoxGeometry(1.25, 0.56, 0.5));
    const meterBox = new THREE.Mesh(meterBoxGeo, darkTrimMat);
    meterBox.position.set(-0.2, base.height + 0.34, 0.15);
    const dialFaceGeo = trackGeo(new THREE.PlaneGeometry(1.06, 0.38));
    const dialFaceMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xe2e8f0 }));
    const dialFace = new THREE.Mesh(dialFaceGeo, dialFaceMat);
    dialFace.position.set(-0.2, base.height + 0.34, 0.41);
    const needleGeo = trackGeo(new THREE.BoxGeometry(0.032, 0.3, 0.03));
    const needleMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x2563eb }));
    const agcNeedle = new THREE.Group();
    agcNeedle.position.set(-0.2, base.height + 0.2, 0.43);
    const needleMesh = new THREE.Mesh(needleGeo, needleMat);
    needleMesh.position.y = 0.13;
    agcNeedle.add(needleMesh);
    base.group.add(meterBox, dialFace, agcNeedle);

    const knobMesh = addKnob(base.group, 1.03, 1.32, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 1.0, 0, 'x');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 1.0, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 2));
    modules.set(2, {
      id: 2,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      agcNeedle,
      ports: { rfIn, rfOut },
      focusTarget: new THREE.Vector3(SSB_NODE_POSITIONS[2].x, 1.2, SSB_NODE_POSITIONS[2].z),
      focusCameraOffset: new THREE.Vector3(0.2, 2.3, 5.2),
    });
  }

  // Stage 3: Independent Receiver Local Oscillator (NO received RF input port!)
  {
    const base = makeModuleFrame(3, 'STAGE 3', 'Local Oscillator', '#14b8a6', 0x14b8a6);
    const ovenGeo = trackGeo(new THREE.CylinderGeometry(0.48, 0.54, 0.44, 24));
    const oven = new THREE.Mesh(ovenGeo, aluminumFaceMat);
    oven.position.set(-0.4, base.height + 0.28, -0.1);
    const capGeo = trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 24));
    const cap = new THREE.Mesh(capGeo, copperMat);
    cap.position.set(-0.4, base.height + 0.52, -0.1);
    const synthModuleGeo = trackGeo(new THREE.BoxGeometry(0.85, 0.34, 0.96));
    const synthModule = new THREE.Mesh(synthModuleGeo, darkTrimMat);
    synthModule.position.set(0.55, base.height + 0.24, -0.1);
    base.group.add(oven, cap, synthModule);

    const knobMesh = addKnob(base.group, 1.03, 1.48, base.depth * 0.5 + 0.06);
    const phaseKnobMesh = addKnob(base.group, 1.03, 1.02, base.depth * 0.5 + 0.06);
    // Single forward output port feeding Stage 4 Product Detector Input B
    const loOut = addSmaPort(base.group, 0, 0.78, base.depth * 0.5 + 0.08, 'z');
    base.group.traverse((o) => (o.userData.nodeId = 3));
    modules.set(3, {
      id: 3,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      phaseKnobMesh,
      ports: { loOut },
      focusTarget: new THREE.Vector3(SSB_NODE_POSITIONS[3].x, 1.15, SSB_NODE_POSITIONS[3].z + 0.5),
      focusCameraOffset: new THREE.Vector3(2.2, 2.6, 5.4),
    });
  }

  // Stage 4: Coherent Product Detector / Mixer (Dual Input A + Input B)
  {
    const base = makeModuleFrame(4, 'STAGE 4', 'Product Detector', '#818cf8', 0x818cf8);
    const toroidGeo = trackGeo(new THREE.TorusGeometry(0.42, 0.12, 16, 32));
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
    toroid.position.set(0, base.height + 0.25, 0);
    const crossGeo = trackGeo(new THREE.BoxGeometry(0.5, 0.08, 0.08));
    const c1 = new THREE.Mesh(crossGeo, goldConnectorMat);
    c1.position.set(0, base.height + 0.25, 0);
    c1.rotation.y = Math.PI / 4;
    const c2 = new THREE.Mesh(crossGeo, goldConnectorMat);
    c2.position.set(0, base.height + 0.25, 0);
    c2.rotation.y = -Math.PI / 4;
    base.group.add(toroid, c1, c2);

    const knobMesh = addKnob(base.group, 1.03, 1.32, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 1.0, 0, 'x');
    const loIn = addSmaPort(base.group, 0, 0.78, -base.depth * 0.5 - 0.08, 'z');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 1.0, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 4));
    modules.set(4, {
      id: 4,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      mixerRingMat,
      ports: { rfIn, loIn, rfOut },
      focusTarget: new THREE.Vector3(SSB_NODE_POSITIONS[4].x, 1.15, SSB_NODE_POSITIONS[4].z - 0.4),
      focusCameraOffset: new THREE.Vector3(1.8, 2.7, 5.5),
    });
  }

  // Stage 5: Baseband Low-Pass Filter (Removes 2fc)
  {
    const base = makeModuleFrame(5, 'STAGE 5', 'Baseband LPF', '#2dd4bf', 0x2dd4bf);
    const indGeo = trackGeo(new THREE.TorusGeometry(0.2, 0.065, 12, 22));
    for (let i = -1; i <= 1; i++) {
      const ind = new THREE.Mesh(indGeo, copperMat);
      ind.position.set(i * 0.56, base.height + 0.25, -0.1);
      base.group.add(ind);
    }
    const knobMesh = addKnob(base.group, 1.03, 1.32, base.depth * 0.5 + 0.06);
    const rfIn = addSmaPort(base.group, -base.width * 0.5 - 0.08, 1.0, 0, 'x');
    const rfOut = addSmaPort(base.group, base.width * 0.5 + 0.08, 1.0, 0, 'x');
    base.group.traverse((o) => (o.userData.nodeId = 5));
    modules.set(5, {
      id: 5,
      group: base.group,
      screen: base.screen,
      selectionRing: base.selectionRing,
      statusLedMat: base.statusLedMat,
      knobMesh,
      ports: { rfIn, rfOut },
      focusTarget: new THREE.Vector3(SSB_NODE_POSITIONS[5].x, 1.15, SSB_NODE_POSITIONS[5].z),
      focusCameraOffset: new THREE.Vector3(0.2, 2.3, 5.2),
    });
  }

  // Stage 6: Recovered Message Scope & Acoustic Monitor Speaker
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
      focusTarget: new THREE.Vector3(SSB_NODE_POSITIONS[6].x, 1.35, SSB_NODE_POSITIONS[6].z),
      focusCameraOffset: new THREE.Vector3(-0.6, 2.3, 5.4),
    });
  }

  return {
    benchGroup,
    modules,
    disposables: { geometries, materials, textures },
  };
}

export function updateSsbLabEquipmentVisuals(
  assets: SsbLabBenchAssets,
  params: SsbScParams,
  result: SsbScResult,
  selectedNode: SsbNodeId,
  isInspecting: boolean,
  phaseNorm: number,
  elapsedSec: number,
  updateScreens: boolean
) {
  const m = result.metrics;
  const effGain = m.effectiveChannelGain ?? (params.channelMode === 'ideal' ? 1 : params.channelGain);
  const agcActive = params.agcEnabled !== false;
  const msgStats = computeSsbStats(result.message);
  const hasPhaseDist = Math.abs(params.loPhaseErrorDeg) > 5;

  const lpfResp = updateScreens
    ? computeDsbLpfFrequencyResponse(m.sampleRateHz, params.lpfCutoffHz, params.lpfOrder, params.lpfType)
    : undefined;

  assets.modules.forEach((mod, id) => {
    const isHighlighted = isInspecting && id === selectedNode;
    const isSoftSelected = !isInspecting && id === selectedNode;
    const ringMat = mod.selectionRing.material as THREE.MeshBasicMaterial;
    ringMat.opacity = isHighlighted ? 0.92 : isSoftSelected ? 0.45 : 0.0;

    if (id === 1) {
      mod.statusLedMat.color.setHex(params.sideband === 'USB' ? 0x38bdf8 : 0x2dd4bf);
      mod.statusLedMat.emissive.setHex(params.sideband === 'USB' ? 0x38bdf8 : 0x2dd4bf);
    } else if (id === 2) {
      if (mod.agcNeedle) {
        const gainComp = agcActive ? Math.log2(Math.max(0.25, 1 / Math.max(0.05, effGain))) : -1.2;
        const targetAng = THREE.MathUtils.clamp(gainComp * 0.28, -0.55, 0.55);
        mod.agcNeedle.rotation.z = THREE.MathUtils.lerp(mod.agcNeedle.rotation.z, targetAng, 0.16);
      }
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = agcActive ? 0.4 : -0.8;
      }
      mod.statusLedMat.color.setHex(agcActive ? 0x3b82f6 : 0xf59e0b);
      mod.statusLedMat.emissive.setHex(agcActive ? 0x3b82f6 : 0xf59e0b);
    } else if (id === 3) {
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = -(params.loFreqOffsetHz / 200) * Math.PI * 0.85;
      }
      if (mod.phaseKnobMesh) {
        mod.phaseKnobMesh.rotation.z = -(params.loPhaseErrorDeg / 180) * Math.PI;
      }
      mod.statusLedMat.color.setHex(hasPhaseDist ? 0xf59e0b : 0x14b8a6);
      mod.statusLedMat.emissive.setHex(hasPhaseDist ? 0xf59e0b : 0x14b8a6);
    } else if (id === 4 && mod.mixerRingMat) {
      mod.mixerRingMat.emissiveIntensity = 0.32 + 0.24 * Math.sin(elapsedSec * 4.2);
      mod.statusLedMat.color.setHex(hasPhaseDist ? 0xf59e0b : 0x818cf8);
      mod.statusLedMat.emissive.setHex(hasPhaseDist ? 0xf59e0b : 0x818cf8);
    } else if (id === 5 && mod.knobMesh) {
      mod.knobMesh.rotation.z = -(Math.min(1, params.lpfCutoffHz / 7500)) * Math.PI * 1.4;
    } else if (id === 6) {
      if (mod.knobMesh) {
        mod.knobMesh.rotation.z = -m.correlation * Math.PI * 0.9;
      }
      if (mod.speakerCone) {
        const samples = result.recoveredMessage;
        let excursion = 0;
        if (samples && samples.length > 0) {
          const idx = Math.floor((phaseNorm % 1) * (samples.length - 1));
          const refPeak = Math.max(0.25, msgStats.peakV);
          excursion = THREE.MathUtils.clamp(samples[idx] / refPeak, -1.2, 1.2) * 0.085;
        }
        mod.speakerCone.position.z = 0.47 + excursion;
      }
      mod.statusLedMat.color.setHex(hasPhaseDist ? 0xf59e0b : 0x10b981);
      mod.statusLedMat.emissive.setHex(hasPhaseDist ? 0xf59e0b : 0x10b981);
    }

    if (updateScreens) {
      renderSsbModuleScreen(mod.screen, params, result, id === selectedNode, phaseNorm, lpfResp);
    }
  });
}
