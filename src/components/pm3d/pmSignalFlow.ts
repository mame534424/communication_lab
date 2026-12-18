import * as THREE from 'three';
import type { PmParams, PmSimulationResult } from '../../dsp/pm';
import type { PmBuiltModule } from './pmLabEquipment';
import { computePmStats, type PmNodeId } from './pmStageMetadata';

export interface PmCablePath {
  id:
    | 'rxToLimiter'
    | 'limiterToPd'
    | 'bypassToPd'
    | 'pdToLf'
    | 'lfToTrack'
    | 'vcoFeedback'
    | 'trackToOut'
    | 'altBranch';
  curve: THREE.CatmullRomCurve3;
  color: number;
  cableMat: THREE.MeshStandardMaterial;
  pulses: THREE.InstancedMesh;
  pulseCount: number;
}

export interface PmSignalFlowSystem {
  group: THREE.Group;
  paths: PmCablePath[];
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
  };
}

export function createPmSignalFlow(modules: Map<PmNodeId, PmBuiltModule>): PmSignalFlowSystem {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const pulseGeo = new THREE.SphereGeometry(0.08, 12, 10);
  geometries.push(pulseGeo);

  const m1 = modules.get(1)!;
  const m2 = modules.get(2)!;
  const m3 = modules.get(3)!;
  const m4 = modules.get(4)!;
  const m5 = modules.get(5)!;
  const m6 = modules.get(6)!;
  const m7 = modules.get(7)!;

  const defs: Array<{
    id: PmCablePath['id'];
    pts: THREE.Vector3[];
    color: number;
    pulseCount: number;
    radius?: number;
  }> = [
    {
      id: 'rxToLimiter',
      pts: [
        m1.ports.rfOut!.clone(),
        m1.ports.rfOut!.clone().lerp(m2.ports.rfIn!, 0.5).add(new THREE.Vector3(0, -0.16, 0.16)),
        m2.ports.rfIn!.clone(),
      ],
      color: 0x38bdf8,
      pulseCount: 6,
    },
    {
      id: 'limiterToPd',
      pts: [
        m2.ports.rfOut!.clone(),
        m2.ports.rfOut!.clone().lerp(m3.ports.rfIn!, 0.5).add(new THREE.Vector3(0, -0.16, 0.16)),
        m3.ports.rfIn!.clone(),
      ],
      color: 0x60a5fa,
      pulseCount: 6,
    },
    {
      id: 'bypassToPd',
      pts: [
        m1.ports.bypassOut!.clone(),
        new THREE.Vector3(m1.ports.bypassOut!.x + 1.2, 0.32, 2.75),
        new THREE.Vector3(m3.ports.bypassIn!.x - 1.2, 0.32, 2.75),
        m3.ports.bypassIn!.clone(),
      ],
      color: 0xf59e0b,
      pulseCount: 8,
      radius: 0.042,
    },
    {
      id: 'pdToLf',
      pts: [
        m3.ports.rfOut!.clone(),
        m3.ports.rfOut!.clone().lerp(m4.ports.rfIn!, 0.5).add(new THREE.Vector3(0, -0.16, 0.16)),
        m4.ports.rfIn!.clone(),
      ],
      color: 0x818cf8,
      pulseCount: 6,
    },
    {
      id: 'lfToTrack',
      pts: [
        m4.ports.rfOut!.clone(),
        m4.ports.rfOut!.clone().lerp(m5.ports.rfIn!, 0.5).add(new THREE.Vector3(0, -0.16, 0.16)),
        m5.ports.rfIn!.clone(),
      ],
      color: 0x2dd4bf,
      pulseCount: 6,
    },
    {
      id: 'vcoFeedback',
      pts: [
        m5.ports.fbOut!.clone(),
        new THREE.Vector3(m5.ports.fbOut!.x - 1.2, 0.58, -1.05),
        new THREE.Vector3(m3.ports.fbIn!.x + 1.2, 0.58, -1.05),
        m3.ports.fbIn!.clone(),
      ],
      color: 0xfbbf24,
      pulseCount: 9,
      radius: 0.044,
    },
    {
      id: 'trackToOut',
      pts: [
        m5.ports.rfOut!.clone(),
        m5.ports.rfOut!.clone().lerp(m6.ports.rfIn!, 0.5).add(new THREE.Vector3(0, -0.16, 0.16)),
        m6.ports.rfIn!.clone(),
      ],
      color: 0x10b981,
      pulseCount: 6,
    },
    {
      id: 'altBranch',
      pts: [
        m2.ports.altTap!.clone(),
        new THREE.Vector3(m2.ports.altTap!.x + 0.6, 0.44, -2.55),
        new THREE.Vector3(m7.ports.altIn!.x - 1.2, 0.44, -3.55),
        m7.ports.altIn!.clone(),
      ],
      color: 0xf59e0b,
      pulseCount: 8,
      radius: 0.042,
    },
  ];

  const paths: PmCablePath[] = defs.map((d) => {
    const curve = new THREE.CatmullRomCurve3(d.pts);
    const tubeGeo = new THREE.TubeGeometry(curve, 36, d.radius ?? 0.05, 10, false);
    geometries.push(tubeGeo);

    const cableMat = new THREE.MeshStandardMaterial({
      color: d.color,
      emissive: d.color,
      emissiveIntensity: 0.28,
      roughness: 0.36,
      metalness: 0.58,
      transparent: d.id === 'bypassToPd' || d.id === 'rxToLimiter' || d.id === 'limiterToPd',
      opacity: 1,
    });
    materials.push(cableMat);
    const cable = new THREE.Mesh(tubeGeo, cableMat);
    group.add(cable);

    const pulseMat = new THREE.MeshBasicMaterial({
      color: d.color,
      transparent: true,
      opacity: 0.94,
    });
    materials.push(pulseMat);
    const pulses = new THREE.InstancedMesh(pulseGeo, pulseMat, d.pulseCount);
    pulses.frustumCulled = false;
    pulses.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(pulses);

    return {
      id: d.id,
      curve,
      color: d.color,
      cableMat,
      pulses,
      pulseCount: d.pulseCount,
    };
  });

  return {
    group,
    paths,
    disposables: { geometries, materials },
  };
}

const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _mat = new THREE.Matrix4();

export function updatePmSignalPulses(
  system: PmSignalFlowSystem,
  params: PmParams,
  result: PmSimulationResult,
  elapsedSec: number
) {
  const m = result.metrics;
  const rxRms = computePmStats(result.received).rmsV;
  const limRms = computePmStats(result.limitedSignal).rmsV;
  const pdRms = computePmStats(result.pllPhaseDetectorOut).rmsV;
  const lfRms = computePmStats(result.pllLoopFilterOut).rmsV;
  const recRms = computePmStats(result.recoveredMessagePll).rmsV;
  const altRms = computePmStats(result.recoveredMessageFreqInt).rmsV;
  const limOn = params.limiterEnabled;

  for (const path of system.paths) {
    let active = true;
    let rms = rxRms;
    let speed = 0.36;
    let col = path.color;

    if (path.id === 'rxToLimiter') {
      active = limOn;
      rms = rxRms;
    } else if (path.id === 'limiterToPd') {
      active = limOn;
      rms = limRms;
    } else if (path.id === 'bypassToPd') {
      active = !limOn;
      rms = rxRms;
    } else if (path.id === 'pdToLf') {
      rms = pdRms;
    } else if (path.id === 'lfToTrack') {
      rms = lfRms;
    } else if (path.id === 'vcoFeedback') {
      rms = 0.7;
      speed = 0.45;
      col = m.pllLocked ? 0xfbbf24 : 0xf43f5e;
    } else if (path.id === 'trackToOut') {
      rms = recRms;
      col = m.pllLocked ? 0x10b981 : 0xf59e0b;
    } else if (path.id === 'altBranch') {
      rms = altRms;
      speed = 0.32;
    }

    path.cableMat.color.setHex(col);
    path.cableMat.emissive.setHex(col);
    path.cableMat.emissiveIntensity = active ? 0.42 : 0.08;
    path.cableMat.opacity = active ? 1.0 : 0.22;
    (path.pulses.material as THREE.MeshBasicMaterial).color.setHex(col);

    const scaleBase = active
      ? THREE.MathUtils.clamp(0.68 + rms * 0.42, 0.7, 1.32)
      : 0.001;

    for (let i = 0; i < path.pulseCount; i++) {
      const u = ((elapsedSec * speed + i / path.pulseCount) % 1 + 1) % 1;
      path.curve.getPointAt(u, _pos);
      const s = scaleBase * (0.9 + 0.14 * Math.sin(elapsedSec * 5 + i));
      _scl.set(s, s, s);
      _mat.compose(_pos, _quat, _scl);
      path.pulses.setMatrixAt(i, _mat);
    }
    path.pulses.instanceMatrix.needsUpdate = true;
  }
}
