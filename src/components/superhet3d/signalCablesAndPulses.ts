import * as THREE from 'three';
import type { SuperhetParams, SuperhetSimulationResult } from '../../dsp/superheterodyne';
import type { BuiltEquipmentModule } from './labEquipmentBuilders';
import { computeSignalStats, type SuperhetNodeId } from './stageMetadata';

export type SignalDomain = 'rf' | 'dc' | 'lo' | 'if' | 'bb' | 'spur';

interface SignalLinkDef {
  id: string;
  domain: SignalDomain;
  curve: THREE.CatmullRomCurve3;
  colorHex: number;
  pulseCount: number;
  baseRadius: number;
  speed: number;
  fromNode: SuperhetNodeId | 'psu';
  toNode: SuperhetNodeId | 'sink';
}

export interface SignalFlowSystem {
  group: THREE.Group;
  links: SignalLinkDef[];
  pulseMesh: THREE.InstancedMesh;
  totalPulses: number;
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
  };
}

function buildCoaxCurve(start: THREE.Vector3, end: THREE.Vector3, sagY = -0.18, bendZ = 0): THREE.CatmullRomCurve3 {
  const mid1 = new THREE.Vector3().lerpVectors(start, end, 0.28);
  const mid2 = new THREE.Vector3().lerpVectors(start, end, 0.72);
  mid1.y += sagY;
  mid2.y += sagY;
  mid1.z += bendZ;
  mid2.z += bendZ;
  return new THREE.CatmullRomCurve3([start.clone(), mid1, mid2, end.clone()]);
}

export function createSignalFlowSystem(
  modules: Map<SuperhetNodeId | 'psu', BuiltEquipmentModule>
): SignalFlowSystem {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const m0 = modules.get(0)!;
  const m1 = modules.get(1)!;
  const m2 = modules.get(2)!;
  const mPsu = modules.get('psu')!;
  const m3 = modules.get(3)!;
  const m4 = modules.get(4)!;
  const m5 = modules.get(5)!;
  const m6 = modules.get(6)!;
  const m7 = modules.get(7)!;
  const m8 = modules.get(8)!;
  const m9 = modules.get(9)!;

  const links: SignalLinkDef[] = [];

  const addCableLink = (
    id: string,
    domain: SignalDomain,
    curve: THREE.CatmullRomCurve3,
    cableColor: number,
    pulseColor: number,
    radius: number,
    pulseCount: number,
    speed: number,
    fromNode: SuperhetNodeId | 'psu',
    toNode: SuperhetNodeId | 'sink',
    dashedReject = false
  ) => {
    const tubeGeo = new THREE.TubeGeometry(curve, 28, radius, 10, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: cableColor,
      roughness: 0.42,
      metalness: 0.25,
      transparent: dashedReject,
      opacity: dashedReject ? 0.42 : 0.96,
    });
    geometries.push(tubeGeo);
    materials.push(tubeMat);
    const mesh = new THREE.Mesh(tubeGeo, tubeMat);
    mesh.castShadow = true;
    group.add(mesh);

    links.push({
      id,
      domain,
      curve,
      colorHex: pulseColor,
      pulseCount,
      baseRadius: radius * 2.15,
      speed,
      fromNode,
      toNode,
    });
  };

  // Main RF / IF / Baseband coaxial interconnects
  addCableLink(
    'ant-rf1',
    'rf',
    buildCoaxCurve(m0.ports.rfOut!, m1.ports.rfIn!, -0.22, 0.08),
    0x1e3a5f,
    0x38bdf8,
    0.042,
    5,
    0.58,
    0,
    1
  );
  addCableLink(
    'rf1-lna',
    'rf',
    buildCoaxCurve(m1.ports.rfOut!, m2.ports.rfIn!, -0.22, 0.08),
    0x1e40af,
    0x60a5fa,
    0.042,
    5,
    0.58,
    1,
    2
  );

  // Separate DC Supply Rails from Bench PSU to Stage 2 (LNA)
  const dcPosEnd = m2.ports.dcIn!.clone().add(new THREE.Vector3(-0.08, 0, 0));
  const dcNegEnd = m2.ports.dcIn!.clone().add(new THREE.Vector3(0.08, 0, 0));
  addCableLink(
    'psu-lna-pos',
    'dc',
    buildCoaxCurve(mPsu.ports.dcPosOut!, dcPosEnd, -0.18, -0.08),
    0xb91c1c,
    0xf59e0b,
    0.036,
    4,
    0.45,
    'psu',
    2
  );
  // Static black ground return lead (no signal pulses on GND)
  const gndCurve = buildCoaxCurve(mPsu.ports.dcNegOut!, dcNegEnd, -0.2, 0.08);
  const gndGeo = new THREE.TubeGeometry(gndCurve, 24, 0.034, 8, false);
  const gndMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.65, metalness: 0.15 });
  geometries.push(gndGeo);
  materials.push(gndMat);
  group.add(new THREE.Mesh(gndGeo, gndMat));

  // Amplified RF from Stage 2 LNA -> Stage 4 Mixer RF Port
  addCableLink(
    'lna-mixer',
    'rf',
    buildCoaxCurve(m2.ports.rfOut!, m4.ports.rfIn!, -0.22, 0.14),
    0x1d4ed8,
    0x3b82f6,
    0.044,
    5,
    0.62,
    2,
    4
  );

  // Independent LO Coax from Stage 3 LO -> Stage 4 Mixer LO Port
  addCableLink(
    'lo-mixer',
    'lo',
    buildCoaxCurve(m3.ports.loOut!, m4.ports.loIn!, -0.18, 0),
    0x0f766e,
    0x14b8a6,
    0.042,
    5,
    0.66,
    3,
    4
  );

  // Stage 4 Mixer -> Stage 5 IF Filter
  addCableLink(
    'mixer-if',
    'if',
    buildCoaxCurve(m4.ports.rfOut!, m5.ports.rfIn!, -0.22, 0.08),
    0x3730a3,
    0x818cf8,
    0.044,
    5,
    0.6,
    4,
    5
  );

  // Stage 5 IF Filter -> Stage 6 IF Amp + AGC
  addCableLink(
    'if-ifamp',
    'if',
    buildCoaxCurve(m5.ports.rfOut!, m6.ports.rfIn!, -0.22, 0.08),
    0x0e7490,
    0x06b6d4,
    0.044,
    5,
    0.62,
    5,
    6
  );

  // Stage 6 IF Amp -> Stage 7 Detector
  addCableLink(
    'ifamp-det',
    'if',
    buildCoaxCurve(m6.ports.rfOut!, m7.ports.rfIn!, -0.22, 0.08),
    0x0f766e,
    0x22d3ee,
    0.044,
    5,
    0.62,
    6,
    7
  );

  // Stage 7 Detector -> Stage 8 Baseband LPF
  addCableLink(
    'det-lpf',
    'bb',
    buildCoaxCurve(m7.ports.rfOut!, m8.ports.rfIn!, -0.22, 0.08),
    0x047857,
    0x2dd4bf,
    0.042,
    5,
    0.55,
    7,
    8
  );

  // Stage 8 Baseband LPF -> Stage 9 Audio Amp / Speaker
  addCableLink(
    'lpf-audio',
    'bb',
    buildCoaxCurve(m8.ports.rfOut!, m9.ports.rfIn!, -0.22, 0.08),
    0x065f46,
    0x10b981,
    0.044,
    5,
    0.55,
    8,
    9
  );

  // Filter Rejection Termination Spurs (visually shows rejected out-of-band / sum components fading into 50-ohm sink)
  const addSpurDrain = (id: string, module: BuiltEquipmentModule, fromNode: SuperhetNodeId) => {
    const start = new THREE.Vector3(module.group.position.x, 0.55, module.group.position.z - 0.95);
    const end = new THREE.Vector3(module.group.position.x, 0.08, module.group.position.z - 2.05);
    const sinkGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.16, 12);
    const sinkMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.7 });
    geometries.push(sinkGeo);
    materials.push(sinkMat);
    const sink = new THREE.Mesh(sinkGeo, sinkMat);
    sink.position.copy(end);
    group.add(sink);

    addCableLink(
      id,
      'spur',
      buildCoaxCurve(start, end, -0.05, 0),
      0x92400e,
      0xf97316,
      0.025,
      3,
      0.52,
      fromNode,
      'sink',
      true
    );
  };

  addSpurDrain('spur-rf1', m1, 1);
  addSpurDrain('spur-if5', m5, 5);
  addSpurDrain('spur-lpf8', m8, 8);

  const totalPulses = links.reduce((acc, l) => acc + l.pulseCount, 0);
  const pulseGeo = new THREE.SphereGeometry(1, 14, 14);
  const pulseMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  geometries.push(pulseGeo);
  materials.push(pulseMat);

  const pulseMesh = new THREE.InstancedMesh(pulseGeo, pulseMat, totalPulses);
  pulseMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(pulseMesh);

  return {
    group,
    links,
    pulseMesh,
    totalPulses,
    disposables: { geometries, materials },
  };
}

// Pre-allocated scratch objects for zero-GC animation ticks
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _mat = new THREE.Matrix4();
const _color = new THREE.Color();

export function updateSignalFlowPulses(
  sys: SignalFlowSystem,
  params: SuperhetParams,
  result: SuperhetSimulationResult,
  elapsedSec: number
) {
  const rxRms = computeSignalStats(result.channelOutput).rmsV;
  const rfOutRms = computeSignalStats(result.rfPreselectorOut).rmsV;
  const lnaRms = computeSignalStats(result.lnaOut).rmsV;
  const loRms = computeSignalStats(result.loSignal).rmsV;
  const mixRms = computeSignalStats(result.mixerOut).rmsV;
  const ifFiltRms = computeSignalStats(result.ifFilterOut).rmsV;
  const ifAmpRms = computeSignalStats(result.ifAmpOut).rmsV;
  const detRms = computeSignalStats(result.detectorOut).rmsV;
  const lpfRms = computeSignalStats(result.lpfOut ?? result.recoveredOutput).rmsV;
  const outRms = computeSignalStats(result.recoveredOutput).rmsV;

  const normAmp = (rms: number) => THREE.MathUtils.clamp(0.6 + Math.sqrt(Math.max(0.01, rms)) * 0.55, 0.45, 1.85);

  let idx = 0;
  for (let l = 0; l < sys.links.length; l++) {
    const link = sys.links[l];

    let ampScale = 1.0;
    let active = true;
    switch (link.id) {
      case 'ant-rf1':
        ampScale = normAmp(rxRms);
        break;
      case 'rf1-lna':
        ampScale = normAmp(rfOutRms);
        break;
      case 'psu-lna-pos':
        ampScale = 0.88;
        break;
      case 'lna-mixer':
        ampScale = normAmp(lnaRms);
        break;
      case 'lo-mixer':
        ampScale = normAmp(loRms);
        break;
      case 'mixer-if':
        ampScale = normAmp(mixRms);
        break;
      case 'if-ifamp':
        ampScale = normAmp(ifFiltRms);
        break;
      case 'ifamp-det':
        ampScale = normAmp(ifAmpRms);
        break;
      case 'det-lpf':
        ampScale = normAmp(detRms);
        break;
      case 'lpf-audio':
        ampScale = normAmp(Math.max(lpfRms, outRms));
        break;
      case 'spur-rf1':
        active = !params.rfBypass && (params.imageInterfererEnabled || params.adjacentInterfererEnabled || params.noiseEnabled);
        ampScale = 0.85;
        break;
      case 'spur-if5':
        active = true;
        ampScale = 0.9;
        break;
      case 'spur-lpf8':
        active = true;
        ampScale = 0.8;
        break;
      default:
        break;
    }

    _color.setHex(link.colorHex);
    for (let p = 0; p < link.pulseCount; p++) {
      const t = (elapsedSec * link.speed + p / link.pulseCount) % 1;
      link.curve.getPointAt(t, _pos);

      let radius = link.baseRadius * ampScale;
      if (!active) {
        radius = 0.0001;
      } else if (link.domain === 'spur') {
        // Rejected spectral spurs shrink and fade out along the sink line
        radius *= Math.max(0.05, 1.0 - t * 0.9);
      }

      _scale.set(radius, radius, radius);
      _mat.compose(_pos, _quat, _scale);
      sys.pulseMesh.setMatrixAt(idx, _mat);
      sys.pulseMesh.setColorAt(idx, _color);
      idx++;
    }
  }

  sys.pulseMesh.instanceMatrix.needsUpdate = true;
  if (sys.pulseMesh.instanceColor) {
    sys.pulseMesh.instanceColor.needsUpdate = true;
  }
}
