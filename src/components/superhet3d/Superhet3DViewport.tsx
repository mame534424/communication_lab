import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { SuperhetParams, SuperhetSimulationResult } from '../../dsp/superheterodyne';
import {
  buildLabBenchScene,
  updateLabEquipmentVisuals,
  type LabBenchSceneAssets,
} from './labEquipmentBuilders';
import {
  createSignalFlowSystem,
  updateSignalFlowPulses,
  type SignalFlowSystem,
} from './signalCablesAndPulses';
import { getNodeInspectionInfo, type SuperhetNodeId } from './stageMetadata';

export interface Superhet3DViewportProps {
  params: SuperhetParams;
  result: SuperhetSimulationResult;
  inputSource: 'math' | 'audio' | 'video';
  selectedNode: SuperhetNodeId;
  isInspecting: boolean;
  onSelectNode: (nodeId: SuperhetNodeId, inspect: boolean) => void;
}

const OVERVIEW_POS = new THREE.Vector3(0.5, 11.4, 23.4);
const OVERVIEW_TARGET = new THREE.Vector3(0.5, 0.85, -0.75);

export function Superhet3DViewport({
  params,
  result,
  inputSource,
  selectedNode,
  isInspecting,
  onSelectNode,
}: Superhet3DViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [flowSpeed, setFlowSpeed] = useState<0.5 | 1 | 2>(1);
  const [hoveredNode, setHoveredNode] = useState<SuperhetNodeId | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);

  // Synced reactive state for the persistent Three.js animation loop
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

  // Camera choreography refs accessible from React HUD buttons
  const cameraApiRef = useRef<{
    focusNode: (nodeId: SuperhetNodeId, inspect: boolean) => void;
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

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      setWebglError(
        err instanceof Error ? err.message : 'WebGL initialization is unavailable in this browser.'
      );
      return;
    }

    const gl = renderer.getContext();
    const dbgInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbgInfo
      ? String(gl.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL) || '')
      : String(gl.getParameter(gl.RENDERER) || '');
    const isSoftwareGl = /swiftshader|llvmpipe|software|mesa/i.test(rendererStr);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
    renderer.setSize(container.clientWidth || 960, container.clientHeight || 440);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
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

    // PBR Environment IBL via RoomEnvironment + PMREM
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;

    // 3-Point RF Studio Lighting
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.78);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff3e4, 2.15);
    keyLight.position.set(8, 17, 14);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(isSoftwareGl ? 1024 : 2048, isSoftwareGl ? 1024 : 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.camera.left = -19;
    keyLight.shadow.camera.right = 19;
    keyLight.shadow.camera.top = 11;
    keyLight.shadow.camera.bottom = -11;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.85);
    rimLight.position.set(-14, 9, -12);
    scene.add(rimLight);

    const camera = new THREE.PerspectiveCamera(
      38,
      (container.clientWidth || 960) / Math.max(1, container.clientHeight || 440),
      0.2,
      110
    );
    camera.position.copy(OVERVIEW_POS);

    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(OVERVIEW_TARGET);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 3.2;
    controls.maxDistance = 38;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.minPolarAngle = 0.14;
    controls.update();

    // Build RF bench hardware + coaxial interconnects
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const assets: LabBenchSceneAssets = buildLabBenchScene(maxAniso);
    scene.add(assets.benchGroup);

    const clickableRoots: THREE.Object3D[] = [];
    assets.modules.forEach((mod) => {
      scene.add(mod.group);
      clickableRoots.push(mod.group);
    });

    const signalFlow: SignalFlowSystem = createSignalFlowSystem(assets.modules);
    scene.add(signalFlow.group);

    // Camera transition state
    const camGoal = {
      active: false,
      pos: OVERVIEW_POS.clone(),
      target: OVERVIEW_TARGET.clone(),
    };

    const setCameraGoal = (nodeId: SuperhetNodeId, inspect: boolean) => {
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

    // Apply initial camera goal if mounted already inspecting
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
        const len = THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance);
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

    // Raycasting for equipment selection & hover
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const pickNodeAt = (clientX: number, clientY: number): SuperhetNodeId | null => {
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
            return obj.userData.nodeId as SuperhetNodeId;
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
      if (dist > 6) return; // Ignore orbit/pan drags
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

    // ResizeObserver for responsive viewport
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

    // Main Render Loop with Software-WebGL pacing & throttled CanvasTexture refresh
    let rafId = 0;
    let disposed = false;
    let lastTimeMs = performance.now();
    let simClockSec = 0;
    let lastScreenUpdateMs = -1000;

    const tick = (nowMs: number) => {
      if (disposed) return;
      const rawDt = Math.min(0.08, Math.max(0.001, (nowMs - lastTimeMs) / 1000));
      lastTimeMs = nowMs;

      const cur = liveRef.current;
      if (cur.isPlaying) {
        simClockSec += rawDt * cur.flowSpeed;
      }

      // Smooth damped camera goal interpolation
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

      // Throttle procedural CanvasTexture redraws (~12 fps while playing, or immediate on param change)
      const screenIntervalMs = isSoftwareGl ? 140 : 80;
      const shouldUpdateScreens =
        dirtyScreensRef.current ||
        (cur.isPlaying && nowMs - lastScreenUpdateMs >= screenIntervalMs);
      if (shouldUpdateScreens) {
        lastScreenUpdateMs = nowMs;
        dirtyScreensRef.current = false;
      }

      const phaseNorm = (simClockSec * 0.22) % 1;
      updateLabEquipmentVisuals(
        assets,
        cur.params,
        cur.result,
        cur.inputSource,
        cur.selectedNode,
        cur.isInspecting,
        phaseNorm,
        simClockSec,
        shouldUpdateScreens
      );

      updateSignalFlowPulses(signalFlow, cur.params, cur.result, simClockSec);

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        // Yield cleanly on software WebGL so UI clicks never queue up
        window.setTimeout(() => {
          if (!disposed) rafId = requestAnimationFrame(tick);
        }, 18);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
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

  const activeInfo = getNodeInspectionInfo(selectedNode, params, result, inputSource);
  const hoverInfo =
    hoveredNode !== null ? getNodeInspectionInfo(hoveredNode, params, result, inputSource) : null;

  if (webglError) {
    return (
      <div className="rounded-lg border border-slate-700 bg-slate-900 p-5 text-slate-100 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">3D RF Workbench Fallback (2D Signal Chain)</h3>
            <p className="text-xs text-slate-400">
              WebGL hardware acceleration is unavailable ({webglError}). Click any stage below to inspect live signals.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 lg:grid-cols-10">
          {([0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as SuperhetNodeId[]).map((nid) => {
            const info = getNodeInspectionInfo(nid, params, result, inputSource);
            const isSel = selectedNode === nid;
            return (
              <button
                key={nid}
                type="button"
                onClick={() => onSelectNode(nid, true)}
                className={`rounded border p-2 text-left text-xs transition-colors ${
                  isSel
                    ? 'border-sky-400 bg-sky-950 text-white'
                    : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-slate-500'
                }`}
              >
                <div className="font-mono text-[10px] text-sky-400">{info.code}</div>
                <div className="font-semibold truncate">{info.shortTitle}</div>
                <div className="mt-1 font-mono text-[10px] text-slate-400 truncate">
                  {info.outputStats.rmsV.toFixed(2)} Vrms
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
      {/* Top 3D Viewport Bar (Clean solid contrast without backdrop-filter over WebGL) */}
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
                : 'Full 9-Stage RF Lab Bench · Click any unit to inspect'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
            title={isPlaying ? 'Pause signal flow' : 'Resume signal flow'}
          >
            {isPlaying ? <Pause className="h-3 w-3 text-amber-400" /> : <Play className="h-3 w-3 text-emerald-400" />}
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
            title="Reset camera angle"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Interactive Three.js Canvas Mount */}
      <div
        ref={mountRef}
        onWheel={(e) => e.stopPropagation()}
        className={`relative w-full select-none ${
          isInspecting ? 'h-[360px] sm:h-[420px]' : 'h-[380px] sm:h-[445px]'
        } ${hoveredNode !== null ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
      />

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 text-xs text-slate-200">
          Restoring 3D WebGL context…
        </div>
      )}

      {/* Bottom Signal-Flow Domain Legend & Navigation Hint */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[#0f1622] px-3 py-1.5 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-3 font-mono text-[10px]">
          <span className="text-sky-400">━ RF Path</span>
          <span className="text-amber-400">━ DC +12V Bias (LNA)</span>
          <span className="text-teal-400">━ Independent LO</span>
          <span className="text-indigo-400">━ Mixer Output</span>
          <span className="text-cyan-400">━ IF Band</span>
          <span className="text-emerald-400">━ Baseband / Audio</span>
          <span className="text-orange-400">╌ Rejected Spurs</span>
        </div>
        <span className="text-[10px] text-slate-400">
          Drag to orbit · Right-drag to pan · Scroll or +/− to zoom · Click hardware to inspect
        </span>
      </div>
    </div>
  );
}
