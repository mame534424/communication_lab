import * as THREE from 'three';
import type { SsbScParams, SsbScResult } from '../../dsp/ssbSc';
import type { SsbBuiltModule } from './ssbLabEquipment';
import { computeSsbStats, type SsbNodeId } from './ssbStageMetadata';

export type SsbSignalDomain = 'rf' | 'agc' | 'lo' | 'product' | 'spur' | 'recovered';

interface SsbLinkDef {
  id: string;
  domain: SsbSignalDomain;
  curve: THREE.CatmullRomCurve3;
  colorHex: number;
  pulseCount: number;
  baseRadius: number;
  speed: number;
}

export interface SsbSignalFlowSystem {
  group: THREE.Group;
  links: SsbLinkDef[];
  pulseMesh: THREE.InstancedMesh;
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
  };
}

function buildCable(
  start: THREE.Vector3,
  end: THREE.Vector3,
  sagY = -0.2,
  bendZ = 0.08
): THREE.CatmullRomCurve3 {
  const m1 = new THREE.Vector3().lerpVectors(start, end, 0.28);
  const m2 = new THREE.Vector3().lerpVectors(start, end, 0.72);
  m1.y += sagY;
  m2.y += sagY;
  m1.z += bendZ;
  m2.z += bendZ;
  return new THREE.CatmullRomCurve3([start.clone(), m1, m2, end.clone()]);
}

export function createSsbSignalFlow(
  modules: Map<SsbNodeId, SsbBuiltModule>
): SsbSignalFlowSystem {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const links: SsbLinkDef[] = [];

  const m1 = modules.get(1)!;
  const m2 = modules.get(2)!;
  const m3 = modules.get(3)!;
  const m4 = modules.get(4)!;
  const m5 = modules.get(5)!;
  const m6 = modules.get(6)!;

  const addCable = (
    id: string,
    domain: SsbSignalDomain,
    curve: THREE.CatmullRomCurve3,
    cableHex: number,
    pulseHex: number,
    radius: number,
    pulseCount: number,
    speed: number,
    isSpur = false
  ) => {
    const geo = new THREE.TubeGeometry(curve, 28, radius, 10, false);
    const mat = new THREE.MeshStandardMaterial({
      color: cableHex,
      roughness: 0.42,
      metalness: 0.25,
      transparent: isSpur,
      opacity: isSpur ? 0.45 : 0.96,
    });
    geometries.push(geo);
    materials.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    group.add(mesh);

    links.push({
      id,
      domain,
      curve,
      colorHex: pulseHex,
      pulseCount,
      baseRadius: radius * 2.2,
      speed,
    });
  };

  // Stage 1 -> Stage 2 (Received SSB r(t))
  addCable('rx-agc', 'rf', buildCable(m1.ports.rfOut!, m2.ports.rfIn!, -0.22, 0.08), 0x1e3a5f, 0x38bdf8, 0.045, 5, 0.56);

  // Stage 2 -> Stage 4 Input A (AGC-leveled SSB RF path)
  addCable('agc-mixer', 'agc', buildCable(m2.ports.rfOut!, m4.ports.rfIn!, -0.22, 0.14), 0x1d4ed8, 0x60a5fa, 0.045, 5, 0.58);

  // Stage 3 -> Stage 4 Input B (Independent Local Oscillator path)
  addCable('lo-mixer', 'lo', buildCable(m3.ports.loOut!, m4.ports.loIn!, -0.2, 0), 0x0f766e, 0x14b8a6, 0.045, 5, 0.64);

  // Stage 4 -> Stage 5 (Product Detector output: Baseband + 2fc)
  addCable('mixer-lpf', 'product', buildCable(m4.ports.rfOut!, m5.ports.rfIn!, -0.22, 0.08), 0x3730a3, 0x818cf8, 0.046, 5, 0.6);

  // Stage 5 -> 50-ohm sink (Rejected 2fc sum component)
  const sinkStart = new THREE.Vector3(m5.group.position.x, 0.62, m5.group.position.z - 1.04);
  const sinkEnd = new THREE.Vector3(m5.group.position.x, 0.08, m5.group.position.z - 2.35);
  const sinkGeo = new THREE.CylinderGeometry(0.16, 0.18, 0.18, 12);
  const sinkMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.7 });
  geometries.push(sinkGeo);
  materials.push(sinkMat);
  const sink = new THREE.Mesh(sinkGeo, sinkMat);
  sink.position.copy(sinkEnd);
  group.add(sink);
  addCable('lpf-2fc-sink', 'spur', buildCable(sinkStart, sinkEnd, -0.04, 0), 0x9a3412, 0xf97316, 0.028, 4, 0.52, true);

  // Stage 5 -> Stage 6 (Recovered Baseband Message m_hat(t))
  addCable('lpf-out', 'recovered', buildCable(m5.ports.rfOut!, m6.ports.rfIn!, -0.22, 0.08), 0x065f46, 0x10b981, 0.046, 5, 0.55);

  const totalPulses = links.reduce((sum, l) => sum + l.pulseCount, 0);
  const pulseGeo = new THREE.SphereGeometry(1, 14, 14);
  const pulseMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  geometries.push(pulseGeo);
  materials.push(pulseMat);

  const pulseMesh = new THREE.InstancedMesh(pulseGeo, pulseMat, totalPulses);
  pulseMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pulseMesh.frustumCulled = false;
  group.add(pulseMesh);

  return {
    group,
    links,
    pulseMesh,
    disposables: { geometries, materials },
  };
}

const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _mat = new THREE.Matrix4();
const _color = new THREE.Color();

export function updateSsbSignalPulses(
  sys: SsbSignalFlowSystem,
  params: SsbScParams,
  result: SsbScResult,
  elapsedSec: number
) {
  const rxRms = computeSsbStats(result.received).rmsV;
  const agcRms = computeSsbStats(result.agcOutput ?? result.received).rmsV;
  const loRms = computeSsbStats(result.localOscillator).rmsV;
  const prodRms = computeSsbStats(result.productOutput).rmsV;
  const msgRms = Math.max(0.1, computeSsbStats(result.message).rmsV);
  const recRms = computeSsbStats(result.recoveredMessage).rmsV;
  const recRatio = recRms / msgRms;

  const hasPhaseDist = Math.abs(params.loPhaseErrorDeg) > 5;
  const normAmp = (rms: number) => THREE.MathUtils.clamp(0.55 + Math.sqrt(Math.max(0.005, rms)) * 0.58, 0.35, 1.8);

  let idx = 0;
  for (let l = 0; l < sys.links.length; l++) {
    const link = sys.links[l];
    let scale = 1.0;
    let tintHex = link.colorHex;

    if (link.id === 'rx-agc') {
      scale = normAmp(rxRms);
    } else if (link.id === 'agc-mixer') {
      scale = normAmp(agcRms);
    } else if (link.id === 'lo-mixer') {
      scale = normAmp(loRms);
    } else if (link.id === 'mixer-lpf') {
      scale = normAmp(prodRms);
    } else if (link.id === 'lpf-2fc-sink') {
      scale = 0.95;
    } else if (link.id === 'lpf-out') {
      // SSB maintains full amplitude even at 90 deg (Hilbert m_hat(t)), tinted amber when phase-distorted
      scale = THREE.MathUtils.clamp(recRatio * 1.1, 0.2, 1.65);
      if (hasPhaseDist) tintHex = 0xf59e0b;
    }

    _color.setHex(tintHex);
    for (let p = 0; p < link.pulseCount; p++) {
      const t = (elapsedSec * link.speed + p / link.pulseCount) % 1;
      link.curve.getPointAt(t, _pos);

      let radius = link.baseRadius * scale;
      if (link.domain === 'spur') {
        radius *= Math.max(0.06, 1.0 - t * 0.9);
      } else if (link.id === 'lpf-out' && Math.abs(params.loFreqOffsetHz) > 0.5) {
        // Subtle visual cadence shift proportional to LO frequency offset
        const shiftRate = Math.min(4, Math.max(0.2, Math.abs(params.loFreqOffsetHz) * 0.02));
        radius *= 0.8 + 0.25 * Math.sin(2 * Math.PI * shiftRate * elapsedSec + t * 2.1);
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
