import * as THREE from 'three';
import type { FmParams, FmSimulationResult } from '../../dsp/fm';
import type { FmBuiltModule } from './fmLabEquipment';
import { computeFmStats, type FmNodeId } from './fmStageMetadata';

export interface FmCablePath {
  id: 'rxToLimiter' | 'limiterToDet' | 'bypassRoute' | 'detToOut';
  curve: THREE.CatmullRomCurve3;
  color: number;
  cableMat: THREE.MeshStandardMaterial;
  pulses: THREE.InstancedMesh;
  pulseCount: number;
}

export interface FmSignalFlowSystem {
  group: THREE.Group;
  paths: FmCablePath[];
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
  };
}

export function createFmSignalFlow(modules: Map<FmNodeId, FmBuiltModule>): FmSignalFlowSystem {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const pulseGeo = new THREE.SphereGeometry(0.084, 12, 10);
  geometries.push(pulseGeo);

  const m1 = modules.get(1)!;
  const m2 = modules.get(2)!;
  const m3 = modules.get(3)!;
  const m4 = modules.get(4)!;

  const defs: Array<{
    id: FmCablePath['id'];
    pts: THREE.Vector3[];
    color: number;
    pulseCount: number;
    dashedRadius?: number;
  }> = [
    {
      id: 'rxToLimiter',
      pts: [
        m1.ports.rfOut!.clone(),
        m1.ports.rfOut!.clone().lerp(m2.ports.rfIn!, 0.5).add(new THREE.Vector3(0, -0.18, 0.2)),
        m2.ports.rfIn!.clone(),
      ],
      color: 0x38bdf8,
      pulseCount: 7,
    },
    {
      id: 'limiterToDet',
      pts: [
        m2.ports.rfOut!.clone(),
        m2.ports.rfOut!.clone().lerp(m3.ports.rfIn!, 0.5).add(new THREE.Vector3(0, -0.18, 0.2)),
        m3.ports.rfIn!.clone(),
      ],
      color: 0x60a5fa,
      pulseCount: 7,
    },
    {
      id: 'bypassRoute',
      pts: [
        m1.ports.bypassOut!.clone(),
        new THREE.Vector3(m1.ports.bypassOut!.x + 1.2, 0.34, -2.15),
        new THREE.Vector3(m3.ports.bypassIn!.x - 1.2, 0.34, -2.15),
        m3.ports.bypassIn!.clone(),
      ],
      color: 0xf59e0b,
      pulseCount: 8,
      dashedRadius: 0.042,
    },
    {
      id: 'detToOut',
      pts: [
        m3.ports.rfOut!.clone(),
        m3.ports.rfOut!.clone().lerp(m4.ports.rfIn!, 0.5).add(new THREE.Vector3(0, -0.18, 0.2)),
        m4.ports.rfIn!.clone(),
      ],
      color: 0x10b981,
      pulseCount: 8,
    },
  ];

  const paths: FmCablePath[] = defs.map((d) => {
    const curve = new THREE.CatmullRomCurve3(d.pts);
    const tubeGeo = new THREE.TubeGeometry(curve, 36, d.dashedRadius ?? 0.052, 10, false);
    geometries.push(tubeGeo);

    const cableMat = new THREE.MeshStandardMaterial({
      color: d.color,
      emissive: d.color,
      emissiveIntensity: 0.28,
      roughness: 0.36,
      metalness: 0.58,
      transparent: d.id === 'bypassRoute' || d.id === 'limiterToDet',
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

export function updateFmSignalPulses(
  system: FmSignalFlowSystem,
  params: FmParams,
  result: FmSimulationResult,
  elapsedSec: number
) {
  const m = result.metrics;
  const rxRms = computeFmStats(result.received).rmsV;
  const limRms = computeFmStats(result.limitedSignal).rmsV;
  const recRms = computeFmStats(result.recoveredMessage).rmsV;
  const limOn = params.limiterEnabled;

  const detColorHex =
    params.activeDetector === 'slope'
      ? 0xf59e0b
      : params.activeDetector === 'balanced'
        ? 0xa855f7
        : params.activeDetector === 'quadrature'
          ? 0x14b8a6
          : m.pllLocked
            ? 0x10b981
            : 0xf43f5e;

  for (const path of system.paths) {
    let active = true;
    let rms = rxRms;
    let speed = 0.34;
    let col = path.color;

    if (path.id === 'rxToLimiter') {
      active = limOn;
      rms = rxRms;
      speed = 0.38;
    } else if (path.id === 'limiterToDet') {
      active = limOn;
      rms = limRms;
      speed = 0.38;
    } else if (path.id === 'bypassRoute') {
      active = !limOn;
      rms = rxRms;
      speed = 0.42;
    } else if (path.id === 'detToOut') {
      active = true;
      rms = recRms;
      speed = 0.36;
      col = m.correlation < 0.8 ? 0xf59e0b : detColorHex;
    }

    path.cableMat.color.setHex(col);
    path.cableMat.emissive.setHex(col);
    path.cableMat.emissiveIntensity = active ? 0.42 : 0.08;
    path.cableMat.opacity = active ? 1.0 : 0.22;
    (path.pulses.material as THREE.MeshBasicMaterial).color.setHex(col);

    const scaleBase = active
      ? THREE.MathUtils.clamp(0.7 + rms * 0.45, 0.72, 1.35)
      : 0.001;

    for (let i = 0; i < path.pulseCount; i++) {
      const u = ((elapsedSec * speed + i / path.pulseCount) % 1 + 1) % 1;
      path.curve.getPointAt(u, _pos);
      const s = scaleBase * (0.9 + 0.15 * Math.sin(elapsedSec * 5 + i));
      _scl.set(s, s, s);
      _mat.compose(_pos, _quat, _scl);
      path.pulses.setMatrixAt(i, _mat);
    }
    path.pulses.instanceMatrix.needsUpdate = true;
  }
}
