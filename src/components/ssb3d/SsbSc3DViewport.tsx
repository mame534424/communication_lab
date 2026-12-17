import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  Expand,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { SsbScParams, SsbScResult } from '../../dsp/ssbSc';
import {
  buildSsbLabBench,
  updateSsbLabEquipmentVisuals,
  type SsbLabBenchAssets,
} from './ssbLabEquipment';
import {
  createSsbSignalFlow,
  updateSsbSignalPulses,
  type SsbSignalFlowSystem,
} from './ssbSignalFlow';
import { getSsbStageInfo, type SsbNodeId } from './ssbStageMetadata';

export interface SsbSc3DViewportProps {
  params: SsbScParams;
  result: SsbScResult;
  inputSource: 'math' | 'audio' | 'video';
  selectedNode: SsbNodeId;
  isInspecting: boolean;
  onSelectNode: (nodeId: SsbNodeId, inspect: boolean) => void;
}

const OVERVIEW_POS = new THREE.Vector3(-1.9, 10.2, 20.0);
const OVERVIEW_TARGET = new THREE.Vector3(-1.9, 0.9, -0.75);

export function SsbSc3DViewport({
  params,
  result,
  inputSource,
  selectedNode,
  isInspecting,
  onSelectNode,
}: SsbSc3DViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [flowSpeed, setFlowSpeed] = useState<0.5 | 1 | 2>(1);
  const [isExpanded, setIsExpanded] = useState(false);
  const [hoveredNode, setHoveredNode] = useState<SsbNodeId | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const liveRef = useRef({
    params,
    result,
    inputSource,
    selectedNode,
    isInspecting,
    isPlaying,
    flowSpeed,
    onSelectNode,
  });
  liveRef.current = {
    params,
    result,
    inputSource,
    selectedNode,
    isInspecting,
    isPlaying,
    flowSpeed,
    onSelectNode,
  };

  const dirtyScreensRef = useRef(true);
  useEffect(() => {
    dirtyScreensRef.current = true;
  }, [params, result, inputSource, selectedNode, isInspecting]);

  const cameraApiRef = useRef<{
    focusNode: (nodeId: SsbNodeId, inspect: boolean) => void;
    zoomBy: (factor: number) => void;
    resetView: () => void;
  } | null>(null);

  useEffect(() => {
    if (cameraApiRef.current) {
      cameraApiRef.current.focusNode(selectedNode, isInspecting);
    }
  }, [selectedNode, isInspecting]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param) || '');
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render|mesa/i.test(gpu);
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      setWebglError(
        err instanceof Error ? err.message : 'WebGL initialization is unavailable in this browser.'
      );
      return;
    }

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 960, container.clientHeight || 430);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
      dirtyScreensRef.current = true;
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1018);
    scene.fog = new THREE.FogExp2(0x0b1018, 0.011);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;

    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.8);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff3e4, 2.15);
    keyLight.position.set(6, 17, 14);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(isSoftwareGl ? 1024 : 2048, isSoftwareGl ? 1024 : 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.camera.left = -16;
    keyLight.shadow.camera.right = 16;
    keyLight.shadow.camera.top = 11;
    keyLight.shadow.camera.bottom = -11;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.88);
    rimLight.position.set(-14, 9, -12);
    scene.add(rimLight);

    const camera = new THREE.PerspectiveCamera(
      38,
      (container.clientWidth || 960) / Math.max(1, container.clientHeight || 430),
      0.2,
      110
    );
    camera.position.copy(OVERVIEW_POS);

    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(OVERVIEW_TARGET);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 3.2;
    controls.maxDistance = 36;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.minPolarAngle = 0.14;
    controls.update();

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const assets: SsbLabBenchAssets = buildSsbLabBench(maxAniso);
    scene.add(assets.benchGroup);

    const clickableRoots: THREE.Object3D[] = [];
    assets.modules.forEach((mod) => {
      scene.add(mod.group);
      clickableRoots.push(mod.group);
    });

    const signalFlow: SsbSignalFlowSystem = createSsbSignalFlow(assets.modules);
    scene.add(signalFlow.group);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const camGoal = {
      active: false,
      pos: OVERVIEW_POS.clone(),
      target: OVERVIEW_TARGET.clone(),
    };

    const setCameraGoal = (nodeId: SsbNodeId, inspect: boolean) => {
      if (inspect) {
        const mod = assets.modules.get(nodeId);
        if (mod) {
          camGoal.target.copy(mod.focusTarget);
          camGoal.pos.copy(mod.focusTarget).add(mod.focusCameraOffset);
          camGoal.active = true;
          return;
        }
      }
      camGoal.target.copy(OVERVIEW_TARGET);
      camGoal.pos.copy(OVERVIEW_POS);
      camGoal.active = true;
    };

    if (liveRef.current.isInspecting) {
      setCameraGoal(liveRef.current.selectedNode, true);
      camera.position.copy(camGoal.pos);
      controls.target.copy(camGoal.target);
      camGoal.active = false;
    }

    cameraApiRef.current = {
      focusNode: (nodeId, inspect) => setCameraGoal(nodeId, inspect),
      zoomBy: (factor) => {
        camGoal.active = false;
        const offset = camera.position.clone().sub(controls.target);
        const len = THREE.MathUtils.clamp(
          offset.length() * factor,
          controls.minDistance,
          controls.maxDistance
        );
        offset.setLength(len);
        camera.position.copy(controls.target).add(offset);
        controls.update();
      },
      resetView: () => {
        setCameraGoal(liveRef.current.selectedNode, liveRef.current.isInspecting);
      },
    };

    const stopGoalOnUserInput = () => {
      camGoal.active = false;
    };
    controls.addEventListener('start', stopGoalOnUserInput);

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const pickNodeAt = (clientX: number, clientY: number): SsbNodeId | null => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(clickableRoots, true);
      for (let i = 0; i < hits.length; i++) {
        let obj: THREE.Object3D | null = hits[i].object;
        while (obj) {
          if (typeof obj.userData?.nodeId === 'number') {
            return obj.userData.nodeId as SsbNodeId;
          }
          obj = obj.parent;
        }
      }
      return null;
    };

    const handlePointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };

    const handlePointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      if (dist > 6) return;
      const picked = pickNodeAt(e.clientX, e.clientY);
      if (picked !== null) {
        liveRef.current.onSelectNode(picked, true);
      }
    };

    let lastHoverCheck = 0;
    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 50) return;
      lastHoverCheck = now;
      const picked = pickNodeAt(e.clientX, e.clientY);
      setHoveredNode((prev) => (prev === picked ? prev : picked));
    };

    const handlePointerLeave = () => setHoveredNode(null);

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerleave', handlePointerLeave);

    const handleResize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(container);

    let rafId = 0;
    let timerId = 0;
    let disposed = false;
    let lastTimeMs = performance.now();
    let simClockSec = 0;
    let lastScreenUpdateMs = -1000;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl2 = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl2.fenceSync === 'function') {
        const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl2.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl2.deleteSync(sync);
            return;
          }
          const state = sync ? gl2.getSyncParameter(sync, gl2.SYNC_STATUS) : gl2.SIGNALED;
          if (state === gl2.UNSIGNALED) {
            timerId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl2.deleteSync(sync);
            timerId = window.setTimeout(cb, 80);
          }
        };
        timerId = window.setTimeout(poll, 5);
      } else {
        timerId = window.setTimeout(cb, 80);
      }
    }

    const tick = () => {
      if (disposed) return;
      const nowMs = performance.now();
      const rawDt = Math.min(0.1, Math.max(0.001, (nowMs - lastTimeMs) / 1000));
      lastTimeMs = nowMs;

      const cur = liveRef.current;
      if (cur.isPlaying) {
        simClockSec += rawDt * cur.flowSpeed;
      }

      if (camGoal.active) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, camGoal.pos.x, 6.2, rawDt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, camGoal.pos.y, 6.2, rawDt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, camGoal.pos.z, 6.2, rawDt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, camGoal.target.x, 6.8, rawDt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, camGoal.target.y, 6.8, rawDt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, camGoal.target.z, 6.8, rawDt);
        if (
          camera.position.distanceToSquared(camGoal.pos) < 0.002 &&
          controls.target.distanceToSquared(camGoal.target) < 0.002
        ) {
          camera.position.copy(camGoal.pos);
          controls.target.copy(camGoal.target);
          camGoal.active = false;
        }
      }

      controls.update();

      const screenIntervalMs = isSoftwareGl ? 140 : 80;
      const shouldUpdateScreens =
        dirtyScreensRef.current ||
        (cur.isPlaying && nowMs - lastScreenUpdateMs >= screenIntervalMs);
      if (shouldUpdateScreens) {
        lastScreenUpdateMs = nowMs;
        dirtyScreensRef.current = false;
      }

      const phaseNorm = (simClockSec * 0.22) % 1;
      updateSsbLabEquipmentVisuals(
        assets,
        cur.params,
        cur.result,
        cur.selectedNode,
        cur.isInspecting,
        phaseNorm,
        simClockSec,
        shouldUpdateScreens
      );

      updateSsbSignalPulses(signalFlow, cur.params, cur.result, simClockSec);

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      cameraApiRef.current = null;
      resizeObs.disconnect();
      controls.removeEventListener('start', stopGoalOnUserInput);
      controls.dispose();

      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);

      assets.disposables.geometries.forEach((g) => g.dispose());
      assets.disposables.materials.forEach((m) => m.dispose());
      assets.disposables.textures.forEach((t) => t.dispose());
      signalFlow.disposables.geometries.forEach((g) => g.dispose());
      signalFlow.disposables.materials.forEach((m) => m.dispose());
      envTarget.dispose();
      roomEnv.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  const activeInfo = getSsbStageInfo(selectedNode, params, result, inputSource);
  const hoverInfo =
    hoveredNode !== null ? getSsbStageInfo(hoveredNode, params, result, inputSource) : null;

  if (webglError) {
    return (
      <div className="rounded-lg border border-slate-700 bg-slate-900 p-5 text-slate-100 space-y-3">
        <div>
          <h3 className="text-sm font-semibold">3D SSB-SC Laboratory Fallback (2D Signal Chain)</h3>
          <p className="text-xs text-slate-400">
            WebGL hardware acceleration is unavailable ({webglError}). Click any stage below to inspect live signals.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {([1, 2, 3, 4, 5, 6] as SsbNodeId[]).map((nid) => {
            const info = getSsbStageInfo(nid, params, result, inputSource);
            const isSel = selectedNode === nid;
            return (
              <button
                key={nid}
                type="button"
                onClick={() => onSelectNode(nid, true)}
                className={`rounded border p-2.5 text-left text-xs transition-colors cursor-pointer ${
                  isSel
                    ? 'border-sky-400 bg-sky-950 text-white'
                    : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-slate-500'
                }`}
              >
                <div className="font-mono text-[10px] text-sky-400">{info.code}</div>
                <div className="font-semibold truncate">{info.shortTitle}</div>
                <div className="mt-1 font-mono text-[10px] text-slate-400 truncate">
                  {info.outputStats.rmsV.toFixed(3)} Vrms
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-lg border border-slate-800 bg-[#0b1018] shadow-sm">
      {/* Solid-surface Top Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#0f1622] px-3 py-2 text-xs text-slate-200">
        <div className="flex flex-wrap items-center gap-2">
          {isInspecting ? (
            <button
              type="button"
              onClick={() => onSelectNode(selectedNode, false)}
              className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-500 transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Return to Full Receiver</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSelectNode(selectedNode, true)}
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-100 hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5 text-sky-400" />
              <span>Focus {activeInfo.code}</span>
            </button>
          )}
          <span className="font-mono text-[11px] text-slate-300">
            {isInspecting
              ? `Inspecting ${activeInfo.code}: ${activeInfo.shortTitle}`
              : hoverInfo
                ? `Click to inspect ${hoverInfo.code}: ${hoverInfo.shortTitle}`
                : `SSB-${result.metrics.activeSideband} 6-Stage RF Lab Bench · Click any instrument to inspect`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
            title={isPlaying ? 'Pause 3D signal animation' : 'Resume 3D signal animation'}
          >
            {isPlaying ? (
              <Pause className="h-3 w-3 text-amber-400" />
            ) : (
              <Play className="h-3 w-3 text-emerald-400" />
            )}
            <span>{isPlaying ? 'Pause Flow' : 'Play Flow'}</span>
          </button>

          <div className="inline-flex items-center rounded border border-slate-700 bg-slate-800 p-0.5 font-mono text-[10px]">
            {([0.5, 1, 2] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setFlowSpeed(spd)}
                className={`rounded px-1.5 py-0.5 cursor-pointer ${
                  flowSpeed === spd ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {spd}×
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setIsExpanded((e) => !e)}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
            title={isExpanded ? 'Compact 3D bench height' : 'Expand 3D bench height'}
          >
            {isExpanded ? <Minimize2 className="h-3 w-3" /> : <Expand className="h-3 w-3" />}
            <span>{isExpanded ? 'Compact' : 'Expand'}</span>
          </button>

          <button
            type="button"
            onClick={() => cameraApiRef.current?.zoomBy(0.8)}
            className="inline-flex items-center rounded border border-slate-700 bg-slate-800 p-1 text-slate-200 hover:bg-slate-700 cursor-pointer"
            aria-label="Zoom in 3D view"
            title="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => cameraApiRef.current?.zoomBy(1.25)}
            className="inline-flex items-center rounded border border-slate-700 bg-slate-800 p-1 text-slate-200 hover:bg-slate-700 cursor-pointer"
            aria-label="Zoom out 3D view"
            title="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => cameraApiRef.current?.resetView()}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
            title="Reset camera view"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Three.js Canvas Mount */}
      <div
        ref={mountRef}
        onWheel={(e) => e.stopPropagation()}
        className={`relative w-full select-none transition-[height] duration-200 ${
          isExpanded
            ? 'h-[500px] sm:h-[580px]'
            : isInspecting
              ? 'h-[360px] sm:h-[420px]'
              : 'h-[380px] sm:h-[445px]'
        } ${hoveredNode !== null ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
      />

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 text-xs text-slate-200">
          Restoring 3D WebGL context…
        </div>
      )}

      {/* Bottom Domain Color Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[#0f1622] px-3 py-1.5 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-3 font-mono text-[10px]">
          <span className="text-sky-400">━ Received SSB r(t)</span>
          <span className="text-blue-400">━ AGC Leveled Path</span>
          <span className="text-teal-400">━ Independent LO (No RF In)</span>
          <span className="text-indigo-400">━ Mixer Out (Baseband + 2fc)</span>
          <span className="text-orange-400">╌ 2fc Rejected Sink</span>
          <span className="text-emerald-400">━ Recovered m̂(t)</span>
        </div>
        <span className="text-[10px] text-slate-400">
          Drag to orbit · Right-drag to pan · Scroll or +/− to zoom · Click unit to inspect
        </span>
      </div>
    </div>
  );
}
