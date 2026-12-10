import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Box, RotateCcw } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Viewport3DChannel } from '../engine/document/schema';
import type { PBRTransferCanvases } from '../gpu/pbrPipeline';
import { useAppStore } from '../store/useAppStore';
import { loadCustom3DModel, type LoadedCustomModel } from './customModelLoader';
import {
  generateProceduralSkirtGeometries,
  SKIRT_PRESETS,
} from './skirtGenerator';
import {
  applyCameraPreset,
  createStudioRig,
  type CameraPresetId,
  type StudioRig,
} from './studioRig';

export interface SkirtViewportProps {
  canvases: PBRTransferCanvases | null;
  pbrVersion: number;
  resetSignal?: number;
  compact?: boolean;
  onFpsUpdate?: (fps: number) => void;
}

const CHANNEL_BUTTONS: Array<{ id: Viewport3DChannel; label: string }> = [
  { id: 'final', label: 'Final PBR' },
  { id: 'alpha', label: 'Alpha' },
  { id: 'normal', label: 'Normal' },
  { id: 'height', label: 'Height' },
  { id: 'ao', label: 'AO' },
  { id: 'wireframe', label: 'Wire' },
];

const CAMERA_PRESETS: Array<{ id: CameraPresetId; label: string }> = [
  { id: 'front-full', label: 'Front Full' },
  { id: 'hem-closeup', label: 'Hem Close-up' },
  { id: 'backlight-sheer', label: 'Backlight Sheer' },
];

export function SkirtViewport({
  canvases,
  pbrVersion,
  resetSignal = 0,
  compact = false,
  onFpsUpdate,
}: SkirtViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const customModelRef = useRef<LoadedCustomModel | null>(null);

  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('front-full');
  const [customModelInfo, setCustomModelInfo] = useState<{
    fileName: string;
    slots: Array<{ id: string; label: string }>;
    selectedSlotId: string;
  } | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);

  const channel = useAppStore((s) => s.viewport.viewport3DChannel);
  const skirtParams = useAppStore((s) => s.viewport.skirtParams);
  const roughnessBase = useAppStore((s) => s.doc.pbr.roughnessBase);
  const sheenIntensity = useAppStore((s) => s.doc.pbr.sheenIntensity);
  const normalStrength = useAppStore((s) => s.doc.pbr.normalStrength);
  const setViewport3DChannel = useAppStore((s) => s.setViewport3DChannel);

  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    rig: StudioRig;
    skirtMesh: THREE.Mesh;
    laceMesh: THREE.Mesh;
    skirtBodyMat: THREE.MeshStandardMaterial;
    skirtSatinMat: THREE.MeshStandardMaterial;
    lacePbrMat: THREE.MeshPhysicalMaterial;
    laceInspectMat: THREE.MeshBasicMaterial;
    texAlbedo: THREE.CanvasTexture | null;
    texAlpha: THREE.CanvasTexture | null;
    texNormal: THREE.CanvasTexture | null;
    texHeight: THREE.CanvasTexture | null;
    texAo: THREE.CanvasTexture | null;
    texRoughness: THREE.CanvasTexture | null;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const presetCfg = SKIRT_PRESETS[useAppStore.getState().viewport.skirtParams.presetId];
    scene.background = new THREE.Color(presetCfg.backdropColor);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.05, 50);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.5;
    controls.maxDistance = 10.0;

    const rig = createStudioRig(renderer, scene);
    applyCameraPreset('front-full', camera, controls.target, rig);
    controls.update();

    const skirtBodyMat = new THREE.MeshStandardMaterial({
      color: presetCfg.skirtColor,
      roughness: presetCfg.skirtRoughness,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const skirtSatinMat = new THREE.MeshStandardMaterial({
      color: presetCfg.satinColor,
      roughness: presetCfg.satinRoughness,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });

    const lacePbrMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 1.0,
      metalness: 0.0,
      alphaTest: 0.12,
      transparent: true,
      side: THREE.DoubleSide,
      sheen: 0.45,
      sheenRoughness: 0.5,
      sheenColor: new THREE.Color('#fffbeb'),
    });

    const laceInspectMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      side: THREE.DoubleSide,
    });

    const { skirtGeometry, laceGeometry } = generateProceduralSkirtGeometries(
      useAppStore.getState().viewport.skirtParams,
    );

    const skirtMesh = new THREE.Mesh(skirtGeometry, [skirtBodyMat, skirtSatinMat]);
    const laceMesh = new THREE.Mesh(laceGeometry, lacePbrMat);
    scene.add(skirtMesh);
    scene.add(laceMesh);

    threeRef.current = {
      renderer,
      scene,
      camera,
      controls,
      rig,
      skirtMesh,
      laceMesh,
      skirtBodyMat,
      skirtSatinMat,
      lacePbrMat,
      laceInspectMat,
      texAlbedo: null,
      texAlpha: null,
      texNormal: null,
      texHeight: null,
      texAo: null,
      texRoughness: null,
    };

    const resizeObs = new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObs.observe(container);

    let rafId = 0;
    let frames = 0;
    let lastFpsTime = performance.now();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);

      frames += 1;
      const now = performance.now();
      if (now - lastFpsTime >= 1000) {
        onFpsUpdate?.(Math.round((frames * 1000) / (now - lastFpsTime)));
        frames = 0;
        lastFpsTime = now;
      }
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      controls.dispose();
      rig.dispose();

      if (customModelRef.current) {
        scene.remove(customModelRef.current.root);
        customModelRef.current.dispose();
        customModelRef.current = null;
      }

      const ctx = threeRef.current;
      if (ctx) {
        ctx.skirtMesh.geometry.dispose();
        ctx.laceMesh.geometry.dispose();
        ctx.skirtBodyMat.dispose();
        ctx.skirtSatinMat.dispose();
        ctx.lacePbrMat.dispose();
        ctx.laceInspectMat.dispose();
        ctx.texAlbedo?.dispose();
        ctx.texAlpha?.dispose();
        ctx.texNormal?.dispose();
        ctx.texHeight?.dispose();
        ctx.texAo?.dispose();
        ctx.texRoughness?.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      threeRef.current = null;
    };
  }, [onFpsUpdate]);

  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;

    const { skirtGeometry, laceGeometry } = generateProceduralSkirtGeometries(skirtParams);
    ctx.skirtMesh.geometry.dispose();
    ctx.laceMesh.geometry.dispose();
    ctx.skirtMesh.geometry = skirtGeometry;
    ctx.laceMesh.geometry = laceGeometry;

    const preset = SKIRT_PRESETS[skirtParams.presetId];
    ctx.scene.background = new THREE.Color(preset.backdropColor);
    ctx.skirtBodyMat.color.set(preset.skirtColor);
    ctx.skirtBodyMat.roughness = preset.skirtRoughness;
    ctx.skirtSatinMat.color.set(preset.satinColor);
    ctx.skirtSatinMat.roughness = preset.satinRoughness;
  }, [skirtParams]);

  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx || !canvases) return;

    const makeTex = (canvas: HTMLCanvasElement, colorSpace: THREE.ColorSpace): THREE.CanvasTexture => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.colorSpace = colorSpace;
      tex.anisotropy = 4;
      return tex;
    };

    if (!ctx.texAlbedo) {
      ctx.texAlbedo = makeTex(canvases.albedo, THREE.SRGBColorSpace);
      ctx.texAlpha = makeTex(canvases.alpha, THREE.NoColorSpace);
      ctx.texNormal = makeTex(canvases.normal, THREE.NoColorSpace);
      ctx.texHeight = makeTex(canvases.height, THREE.NoColorSpace);
      ctx.texAo = makeTex(canvases.ao, THREE.NoColorSpace);
      ctx.texRoughness = makeTex(canvases.roughness, THREE.NoColorSpace);

      ctx.lacePbrMat.map = ctx.texAlbedo;
      ctx.lacePbrMat.alphaMap = ctx.texAlpha;
      ctx.lacePbrMat.normalMap = ctx.texNormal;
      ctx.lacePbrMat.aoMap = ctx.texAo;
      ctx.lacePbrMat.roughnessMap = ctx.texRoughness;
      ctx.lacePbrMat.needsUpdate = true;
    }

    ctx.texAlbedo.needsUpdate = true;
    ctx.texAlpha!.needsUpdate = true;
    ctx.texNormal!.needsUpdate = true;
    ctx.texHeight!.needsUpdate = true;
    ctx.texAo!.needsUpdate = true;
    ctx.texRoughness!.needsUpdate = true;
  }, [canvases, pbrVersion]);

  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;

    ctx.lacePbrMat.sheen = sheenIntensity;
    ctx.lacePbrMat.roughness = roughnessBase;
    ctx.lacePbrMat.normalScale.set(
      Math.max(0.2, normalStrength * 0.45),
      Math.max(0.2, normalStrength * 0.45),
    );
    ctx.lacePbrMat.wireframe = channel === 'wireframe';

    const activeLaceMat =
      channel === 'final' || channel === 'wireframe' ? ctx.lacePbrMat : ctx.laceInspectMat;

    if (channel !== 'final' && channel !== 'wireframe') {
      ctx.laceInspectMat.map =
        channel === 'alpha'
          ? ctx.texAlpha
          : channel === 'normal'
            ? ctx.texNormal
            : channel === 'height'
              ? ctx.texHeight
              : ctx.texAo;
      ctx.laceInspectMat.needsUpdate = true;
    }

    if (customModelRef.current && customModelInfo) {
      ctx.skirtMesh.visible = false;
      ctx.laceMesh.visible = false;
      customModelRef.current.applyLaceToSlot(customModelInfo.selectedSlotId, activeLaceMat);
    } else {
      ctx.skirtMesh.visible = true;
      ctx.laceMesh.visible = true;
      ctx.laceMesh.material = activeLaceMat;
    }
  }, [channel, roughnessBase, sheenIntensity, normalStrength, pbrVersion, customModelInfo]);

  useEffect(() => {
    if (resetSignal === 0) return;
    const ctx = threeRef.current;
    if (!ctx) return;
    setCameraPreset('front-full');
    applyCameraPreset('front-full', ctx.camera, ctx.controls.target, ctx.rig);
    ctx.controls.update();
  }, [resetSignal]);

  const handleCameraPreset = (preset: CameraPresetId) => {
    setCameraPreset(preset);
    const ctx = threeRef.current;
    if (!ctx) return;
    applyCameraPreset(preset, ctx.camera, ctx.controls.target, ctx.rig);
    ctx.controls.update();
  };

  const handleClearCustomModel = () => {
    const ctx = threeRef.current;
    if (ctx && customModelRef.current) {
      ctx.scene.remove(customModelRef.current.root);
      customModelRef.current.dispose();
      customModelRef.current = null;
      ctx.skirtMesh.visible = true;
      ctx.laceMesh.visible = true;
    }
    setCustomModelInfo(null);
    setModelError(null);
  };

  const handleDropModel = (e: DragEvent<HTMLDivElement>) => {
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    const modelFile = Array.from(files).find((f) => {
      const n = f.name.toLowerCase();
      return n.endsWith('.glb') || n.endsWith('.gltf') || n.endsWith('.obj');
    });
    if (!modelFile) return;

    e.preventDefault();
    setModelError(null);
    void loadCustom3DModel(modelFile)
      .then((loaded) => {
        const ctx = threeRef.current;
        if (!ctx) {
          loaded.dispose();
          return;
        }
        if (customModelRef.current) {
          ctx.scene.remove(customModelRef.current.root);
          customModelRef.current.dispose();
        }
        customModelRef.current = loaded;
        ctx.scene.add(loaded.root);

        const defaultSlot = loaded.slots[0]?.id ?? '';
        if (defaultSlot) {
          loaded.applyLaceToSlot(defaultSlot, ctx.lacePbrMat);
        }
        setCustomModelInfo({
          fileName: loaded.fileName,
          slots: loaded.slots.map((s) => ({ id: s.id, label: s.label })),
          selectedSlotId: defaultSlot,
        });
      })
      .catch((err: unknown) => {
        setModelError(err instanceof Error ? err.message : 'Failed to load 3D model');
      });
  };

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-zinc-950"
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes('Files')) {
          e.preventDefault();
        }
      }}
      onDrop={handleDropModel}
    >
      <div ref={mountRef} className="h-full w-full" />

      {/* Responsive Top HUD Bar (Camera Presets + Channel Inspector, hidden in compact PiP) */}
      {!compact && (
        <div className="pointer-events-none absolute top-2.5 right-2.5 left-2.5 flex flex-wrap items-center justify-between gap-1.5">
          <div className="pointer-events-auto flex flex-wrap gap-0.5 rounded border border-zinc-800/80 bg-zinc-900/90 p-0.5 text-[10px] backdrop-blur">
            {CAMERA_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleCameraPreset(p.id)}
                className={`rounded px-2 py-1 font-medium transition ${
                  cameraPreset === p.id
                    ? 'bg-violet-600 text-white'
                    : 'text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="pointer-events-auto flex flex-wrap gap-0.5 rounded border border-zinc-800/80 bg-zinc-900/90 p-0.5 text-[10px] backdrop-blur">
            {CHANNEL_BUTTONS.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => setViewport3DChannel(ch.id)}
                className={`rounded px-2 py-1 font-medium transition ${
                  channel === ch.id
                    ? 'bg-sky-600 text-white'
                    : 'text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                {ch.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Custom Model Material Slot Picker */}
      {customModelInfo && (
        <div className="absolute top-13 left-3 flex items-center gap-2 rounded border border-amber-600/60 bg-zinc-900/90 px-2.5 py-1.5 text-[11px] backdrop-blur">
          <Box className="h-3.5 w-3.5 text-amber-300" />
          <span className="max-w-[130px] truncate font-medium text-amber-200">
            {customModelInfo.fileName}
          </span>
          <select
            value={customModelInfo.selectedSlotId}
            onChange={(e) => {
              const slotId = e.target.value;
              setCustomModelInfo((prev) =>
                prev ? { ...prev, selectedSlotId: slotId } : null,
              );
            }}
            className="max-w-[180px] rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-100"
          >
            {customModelInfo.slots.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleClearCustomModel}
            title="Restore Procedural Skirt"
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-700"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Skirt</span>
          </button>
        </div>
      )}

      {modelError && (
        <div className="absolute top-13 left-3 rounded border border-rose-700 bg-rose-950/90 px-2.5 py-1 text-[11px] text-rose-200">
          {modelError}
        </div>
      )}

      {!compact && (
        <div className="pointer-events-none absolute bottom-3 left-3 max-w-[calc(100%-6.5rem)] truncate rounded border border-zinc-800/80 bg-zinc-900/80 px-2.5 py-1 text-[10px] text-zinc-400 backdrop-blur">
          Drop .glb/.obj here · Drag: Orbit · Right-Drag: Pan · Wheel: Zoom
        </div>
      )}
    </div>
  );
}
