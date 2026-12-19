import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { Box, Moon, RotateCcw, Sun } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  resolvePatternDomain,
  type Camera3DPresetId,
  type PBRMaterialMode,
  type SkirtDisplayMode,
  type StudioThemeId,
  type Viewport3DChannel,
} from '../engine/document/schema';
import type {
  PBRPipeline,
  PBRRenderPayload,
  PBRTransferCanvases,
} from '../gpu/pbrPipeline';
import { useAppStore } from '../store/useAppStore';
import { registerViewport3DBridge } from '../ui/chrome/studioActionBridge';
import { loadCustom3DModel, type LoadedCustomModel } from './customModelLoader';
import {
  generateProceduralSkirtGeometries,
  SKIRT_PRESETS,
} from './skirtGenerator';
import {
  applyCameraPreset,
  applyStudioTheme,
  createStudioRig,
  type CameraPresetId,
  type StudioRig,
} from './studioRig';

export interface SkirtViewportProps {
  pipeline?: PBRPipeline | null;
  canvases: PBRTransferCanvases | null;
  pbrVersion: number;
  resetSignal?: number;
  compact?: boolean;
  onFpsUpdate?: (fps: number) => void;
}

const CHANNEL_BUTTONS: Array<{ id: Viewport3DChannel; label: string }> = [
  { id: 'final', label: 'PBR' },
  { id: 'alpha', label: 'Alpha' },
  { id: 'height', label: 'Height' },
  { id: 'normal', label: 'Normal' },
  { id: 'ao', label: 'AO' },
  { id: 'roughness', label: 'Roughness' },
  { id: 'wireframe', label: 'Wire' },
];

const MODEL_PRESETS: Array<{ id: SkirtDisplayMode; label: string }> = [
  { id: 'ruffle-petticoat', label: 'Ruffle Petticoat' },
  { id: 'single-strip', label: 'Single Lace Strip' },
  { id: 'hem-trim', label: 'Skirt Hem' },
  { id: 'full-skirt', label: 'Full Skirt' },
  { id: 'draped-fabric', label: 'Draped Fabric' },
];

const CAMERA_PRESETS: Array<{ id: CameraPresetId; label: string }> = [
  { id: 'front-full', label: 'Front' },
  { id: 'hem-closeup', label: 'Macro' },
  { id: 'backlight-sheer', label: 'Sheer Backlight' },
];

export function SkirtViewport({
  pipeline = null,
  canvases,
  pbrVersion,
  resetSignal = 0,
  compact = false,
  onFpsUpdate,
}: SkirtViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const customModelRef = useRef<LoadedCustomModel | null>(null);

  const [customModelInfo, setCustomModelInfo] = useState<{
    fileName: string;
    slots: Array<{ id: string; label: string }>;
    selectedSlotId: string;
  } | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);

  const workspaceMode = useAppStore((s) => s.viewport.workspaceMode);
  const channel = useAppStore((s) => s.viewport.viewport3DChannel);
  const cameraPreset = useAppStore((s) => s.viewport.camera3DPreset ?? 'front-full');
  const studioTheme: StudioThemeId = useAppStore((s) => s.viewport.studioTheme ?? 'bright');
  const skirtParams = useAppStore((s) => s.viewport.skirtParams);
  const tileWidth = useAppStore((s) => s.doc.tileWidth);
  const tileHeight = useAppStore((s) => s.doc.tileHeight);
  const roughnessBase = useAppStore((s) => s.doc.pbr.roughnessBase);
  const sheenIntensity = useAppStore((s) => s.doc.pbr.sheenIntensity);
  const normalStrength = useAppStore((s) => s.doc.pbr.normalStrength);
  const materialMode: PBRMaterialMode = useAppStore(
    (s) => s.doc.pbr.materialMode ?? 'sheer-lace',
  );
  const patternDomain = useAppStore((s) => resolvePatternDomain(s.doc));
  const updatePBR = useAppStore((s) => s.updatePBR);
  const setViewport3DChannel = useAppStore((s) => s.setViewport3DChannel);
  const setSkirtDisplayMode = useAppStore((s) => s.setSkirtDisplayMode);
  const setCamera3DPreset = useAppStore((s) => s.setCamera3DPreset);
  const setStudioTheme = useAppStore((s) => s.setStudioTheme);

  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    rig: StudioRig;
    skirtMesh: THREE.Mesh;
    laceMesh: THREE.Mesh;
    laceSheerMesh: THREE.Mesh;
    skirtBodyMat: THREE.MeshPhysicalMaterial;
    skirtSatinMat: THREE.MeshPhysicalMaterial;
    lacePbrMat: THREE.MeshPhysicalMaterial;
    laceSheerMat: THREE.MeshPhysicalMaterial;
    laceInspectMat: THREE.MeshBasicMaterial;
    texAlbedo: THREE.CanvasTexture | null;
    texAlpha: THREE.CanvasTexture | null;
    texNormal: THREE.CanvasTexture | null;
    texHeight: THREE.CanvasTexture | null;
    texAo: THREE.CanvasTexture | null;
    texRoughness: THREE.CanvasTexture | null;
    boundWidth: number;
    boundHeight: number;
    boundRepeatV: boolean;
  } | null>(null);

  const syncTexturesToThree = useCallback(
    (sourceCanvases: PBRTransferCanvases, forceRebind = false) => {
      const ctx = threeRef.current;
      if (!ctx) return;

      const storeState = useAppStore.getState();
      const curDisplay = storeState.viewport.skirtParams.displayMode ?? 'hem-trim';
      const curDomain = resolvePatternDomain(storeState.doc);
      const curMatMode: PBRMaterialMode = storeState.doc.pbr.materialMode ?? 'sheer-lace';
      const repeatV =
        curDisplay === 'full-skirt' ||
        curDisplay === 'draped-fabric' ||
        curDomain === 'pattern-2d';
      const w = sourceCanvases.albedo.width;
      const h = sourceCanvases.albedo.height;
      const texImage = ctx.texAlbedo?.image as HTMLCanvasElement | undefined;
      const sizeMismatch =
        !ctx.texAlbedo ||
        !texImage ||
        texImage.width !== w ||
        texImage.height !== h ||
        ctx.boundWidth !== w ||
        ctx.boundHeight !== h ||
        ctx.boundRepeatV !== repeatV;

      if (forceRebind || sizeMismatch) {
        ctx.texAlbedo?.dispose();
        ctx.texAlpha?.dispose();
        ctx.texNormal?.dispose();
        ctx.texHeight?.dispose();
        ctx.texAo?.dispose();
        ctx.texRoughness?.dispose();

        const maxAniso = Math.min(8, ctx.renderer.capabilities.getMaxAnisotropy() || 1);
        const makeTex = (
          canvas: HTMLCanvasElement,
          colorSpace: THREE.ColorSpace,
        ): THREE.CanvasTexture => {
          const tex = new THREE.CanvasTexture(canvas);
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = repeatV ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
          tex.colorSpace = colorSpace;
          tex.anisotropy = maxAniso;
          tex.needsUpdate = true;
          return tex;
        };

        ctx.texAlbedo = makeTex(sourceCanvases.albedo, THREE.SRGBColorSpace);
        ctx.texAlpha = makeTex(sourceCanvases.alpha, THREE.NoColorSpace);
        ctx.texNormal = makeTex(sourceCanvases.normal, THREE.NoColorSpace);
        ctx.texHeight = makeTex(sourceCanvases.height, THREE.NoColorSpace);
        ctx.texAo = makeTex(sourceCanvases.ao, THREE.NoColorSpace);
        ctx.texRoughness = makeTex(sourceCanvases.roughness, THREE.NoColorSpace);

        ctx.lacePbrMat.map = ctx.texAlbedo;
        ctx.lacePbrMat.alphaMap = curMatMode === 'opaque-brocade' ? null : ctx.texAlpha;
        ctx.lacePbrMat.normalMap = ctx.texNormal;
        ctx.lacePbrMat.bumpMap = ctx.texHeight;
        ctx.lacePbrMat.bumpScale = 0.022;
        ctx.lacePbrMat.aoMap = ctx.texAo;
        ctx.lacePbrMat.roughnessMap = ctx.texRoughness;
        ctx.lacePbrMat.roughness = 1.0;
        ctx.lacePbrMat.needsUpdate = true;

        ctx.laceSheerMat.map = ctx.texAlbedo;
        ctx.laceSheerMat.alphaMap = ctx.texAlpha;
        ctx.laceSheerMat.normalMap = ctx.texNormal;
        ctx.laceSheerMat.bumpMap = ctx.texHeight;
        ctx.laceSheerMat.bumpScale = 0.022;
        ctx.laceSheerMat.aoMap = ctx.texAo;
        ctx.laceSheerMat.roughnessMap = ctx.texRoughness;
        ctx.laceSheerMat.roughness = 1.0;
        ctx.laceSheerMat.needsUpdate = true;

        const activeCh = storeState.viewport.viewport3DChannel;
        if (activeCh !== 'final' && activeCh !== 'wireframe') {
          ctx.laceInspectMat.map =
            activeCh === 'alpha'
              ? ctx.texAlpha
              : activeCh === 'normal'
                ? ctx.texNormal
                : activeCh === 'height'
                  ? ctx.texHeight
                  : activeCh === 'roughness'
                    ? ctx.texRoughness
                    : ctx.texAo;
          ctx.laceInspectMat.needsUpdate = true;
        }

        ctx.boundWidth = w;
        ctx.boundHeight = h;
        ctx.boundRepeatV = repeatV;
      } else {
        ctx.texAlbedo!.needsUpdate = true;
        ctx.texAlpha!.needsUpdate = true;
        ctx.texNormal!.needsUpdate = true;
        ctx.texHeight!.needsUpdate = true;
        ctx.texAo!.needsUpdate = true;
        ctx.texRoughness!.needsUpdate = true;
      }

      ctx.renderer.render(ctx.scene, ctx.camera);
    },
    [],
  );

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const state = useAppStore.getState();
    const scene = new THREE.Scene();
    const presetCfg = SKIRT_PRESETS[state.viewport.skirtParams.presetId];
    const initTheme = state.viewport.studioTheme ?? 'bright';
    scene.background = new THREE.Color(initTheme === 'bright' ? '#D8DBE0' : presetCfg.backdropColor);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.05, 50);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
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
    const initDisplay = state.viewport.skirtParams.displayMode ?? 'ruffle-petticoat';
    const initCam = state.viewport.camera3DPreset ?? 'front-full';
    applyStudioTheme(initTheme, scene, renderer, rig, presetCfg.backdropColor);
    applyCameraPreset(initCam, camera, controls.target, rig, initDisplay);
    controls.update();

    const isCageModeInit = initDisplay === 'ruffle-petticoat' || initDisplay === 'single-strip';
    const isDrapeInit = initDisplay === 'draped-fabric';
    const skirtBodyMat = new THREE.MeshPhysicalMaterial({
      color: isDrapeInit
        ? '#23212A'
        : isCageModeInit
          ? initTheme === 'bright'
            ? '#B8BCC4'
            : '#252730'
          : presetCfg.skirtColor,
      roughness: isDrapeInit
        ? 0.9
        : isCageModeInit
          ? 0.88
          : Math.max(0.55, presetCfg.skirtRoughness),
      metalness: 0.0,
      sheen: isDrapeInit ? 0.15 : 0.45,
      sheenRoughness: 0.6,
      side: THREE.DoubleSide,
    });
    const skirtSatinMat = new THREE.MeshPhysicalMaterial({
      color: isDrapeInit ? '#3A3745' : isCageModeInit ? '#F3F0EA' : presetCfg.satinColor,
      roughness: 0.52,
      metalness: 0.0,
      sheen: 0.65,
      sheenRoughness: 0.45,
      side: THREE.DoubleSide,
    });

    // Two-pass sheer translucent fabric PBR
    // Pass 1: crisp opaque cordonnet/thread core (alphaTest 0.62, depthWrite true)
    // Pass 2: sheer gauze/tulle fringe (strict LessDepth so Pass 1 pixels are never double-blended — Fix B-09)
    const lacePbrMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.0,
      alphaTest: 0.62,
      transparent: false,
      depthWrite: true,
      depthFunc: THREE.LessEqualDepth,
      normalScale: new THREE.Vector2(1.0, 1.0),
      bumpScale: 0.022,
      side: THREE.DoubleSide,
      sheen: 0.85,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color('#fffcf5'),
      transmission: 0.0,
    });

    const laceSheerMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.0,
      alphaTest: 0.08,
      transparent: true,
      depthWrite: false,
      depthFunc: THREE.LessDepth,
      normalScale: new THREE.Vector2(1.0, 1.0),
      bumpScale: 0.022,
      side: THREE.DoubleSide,
      sheen: 0.85,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color('#fffcf5'),
      transmission: 0.0,
    });

    const laceInspectMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      side: THREE.DoubleSide,
    });

    const { skirtGeometry, laceGeometry } = generateProceduralSkirtGeometries(
      state.viewport.skirtParams,
      state.doc.tileWidth,
      state.doc.tileHeight,
    );

    const skirtMesh = new THREE.Mesh(skirtGeometry, [skirtBodyMat, skirtSatinMat]);
    const laceMesh = new THREE.Mesh(laceGeometry, lacePbrMat);
    laceMesh.renderOrder = 1;
    const laceSheerMesh = new THREE.Mesh(laceGeometry, laceSheerMat);
    laceSheerMesh.renderOrder = 2;
    scene.add(skirtMesh);
    scene.add(laceMesh);
    scene.add(laceSheerMesh);

    threeRef.current = {
      renderer,
      scene,
      camera,
      controls,
      rig,
      skirtMesh,
      laceMesh,
      laceSheerMesh,
      skirtBodyMat,
      skirtSatinMat,
      lacePbrMat,
      laceSheerMat,
      laceInspectMat,
      texAlbedo: null,
      texAlpha: null,
      texNormal: null,
      texHeight: null,
      texAo: null,
      texRoughness: null,
      boundWidth: 0,
      boundHeight: 0,
      boundRepeatV:
        initDisplay === 'full-skirt' ||
        initDisplay === 'draped-fabric' ||
        resolvePatternDomain(state.doc) === 'pattern-2d',
    };

    let contextLost = false;
    const handleContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
    };
    const handleContextRestored = () => {
      contextLost = false;
      renderer.render(scene, camera);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const resizeObs = new ResizeObserver(() => {
      if (container.clientWidth === 0 || container.clientHeight === 0) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      const vpState = useAppStore.getState().viewport;
      const curPreset = vpState.camera3DPreset ?? 'front-full';
      if (curPreset === 'front-full') {
        applyCameraPreset(
          curPreset,
          camera,
          controls.target,
          rig,
          vpState.skirtParams.displayMode ?? 'ruffle-petticoat',
        );
        controls.update();
      }
    });
    resizeObs.observe(container);

    let rafId = 0;
    let frames = 0;
    let lastFpsTime = performance.now();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (contextLost || container.clientWidth === 0 || container.clientHeight === 0) {
        return;
      }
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
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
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
        ctx.laceSheerMat.dispose();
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

    const { skirtGeometry, laceGeometry } = generateProceduralSkirtGeometries(
      skirtParams,
      tileWidth,
      tileHeight,
    );
    ctx.skirtMesh.geometry.dispose();
    ctx.laceMesh.geometry.dispose();
    ctx.skirtMesh.geometry = skirtGeometry;
    ctx.laceMesh.geometry = laceGeometry;
    ctx.laceSheerMesh.geometry = laceGeometry;

    const preset = SKIRT_PRESETS[skirtParams.presetId];
    const mode = skirtParams.displayMode ?? 'ruffle-petticoat';
    const isCageMode = mode === 'ruffle-petticoat' || mode === 'single-strip';
    const isDrapeMode = mode === 'draped-fabric';
    applyStudioTheme(studioTheme, ctx.scene, ctx.renderer, ctx.rig, preset.backdropColor);
    applyCameraPreset(cameraPreset, ctx.camera, ctx.controls.target, ctx.rig, mode);
    ctx.controls.update();

    if (isDrapeMode) {
      ctx.skirtBodyMat.color.set('#23212A');
      ctx.skirtBodyMat.roughness = 0.9;
      ctx.skirtBodyMat.sheen = 0.15;
      ctx.skirtSatinMat.color.set('#3A3745');
    } else {
      ctx.skirtBodyMat.color.set(
        isCageMode
          ? studioTheme === 'bright'
            ? '#B8BCC4'
            : '#252730'
          : preset.skirtColor,
      );
      ctx.skirtBodyMat.roughness = isCageMode ? 0.88 : Math.max(0.55, preset.skirtRoughness);
      ctx.skirtBodyMat.sheen = 0.45;
      ctx.skirtSatinMat.color.set(isCageMode ? '#F3F0EA' : preset.satinColor);
    }
    ctx.skirtSatinMat.roughness = 0.52;
    ctx.skirtSatinMat.sheen = 0.65;

    if (canvases) {
      syncTexturesToThree(canvases, false);
    } else {
      ctx.renderer.render(ctx.scene, ctx.camera);
    }
  }, [
    skirtParams,
    tileWidth,
    tileHeight,
    patternDomain,
    studioTheme,
    cameraPreset,
    canvases,
    syncTexturesToThree,
  ]);

  // Direct pipeline subscription (SPEC_V3 §1.1.4): ensures both Main 3D & Floating PiP stay synchronized on resize & edit
  useEffect(() => {
    if (!pipeline) return;
    const latest = pipeline.getLastPayload();
    if (latest) {
      syncTexturesToThree(latest.canvases, latest.dimensionsChanged);
    }
    return pipeline.subscribe((payload: PBRRenderPayload) => {
      syncTexturesToThree(payload.canvases, payload.dimensionsChanged);
    });
  }, [pipeline, syncTexturesToThree]);

  useEffect(() => {
    if (!canvases) return;
    syncTexturesToThree(canvases, false);
  }, [canvases, pbrVersion, syncTexturesToThree]);

  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;

    const isBrocade = materialMode === 'opaque-brocade';
    const reliefScale = Math.max(0.5, Math.min(1.8, normalStrength / 3.2));

    // Single source of truth: uNormalStrength is applied once in normalAo.frag (Fix B-08)
    ctx.lacePbrMat.sheen = sheenIntensity;
    ctx.lacePbrMat.roughness = ctx.texRoughness ? 1.0 : roughnessBase;
    ctx.lacePbrMat.normalScale.set(1.0, 1.0);
    ctx.lacePbrMat.bumpScale = 0.022 * reliefScale;
    ctx.lacePbrMat.wireframe = channel === 'wireframe';

    if (isBrocade) {
      const needsCompile =
        ctx.lacePbrMat.alphaMap !== null || ctx.lacePbrMat.alphaTest !== 0;
      ctx.lacePbrMat.alphaMap = null;
      ctx.lacePbrMat.transparent = false;
      ctx.lacePbrMat.alphaTest = 0;
      ctx.lacePbrMat.depthWrite = true;
      ctx.lacePbrMat.roughnessMap = ctx.texRoughness;
      if (needsCompile) ctx.lacePbrMat.needsUpdate = true;
    } else {
      const needsCompile =
        ctx.lacePbrMat.alphaMap !== ctx.texAlpha || ctx.lacePbrMat.alphaTest !== 0.62;
      ctx.lacePbrMat.alphaMap = ctx.texAlpha;
      ctx.lacePbrMat.transparent = false;
      ctx.lacePbrMat.alphaTest = 0.62;
      ctx.lacePbrMat.depthWrite = true;
      ctx.lacePbrMat.roughnessMap = ctx.texRoughness;
      if (needsCompile) ctx.lacePbrMat.needsUpdate = true;
    }

    ctx.laceSheerMat.sheen = sheenIntensity;
    ctx.laceSheerMat.roughness = ctx.texRoughness ? 1.0 : roughnessBase;
    ctx.laceSheerMat.normalScale.set(1.0, 1.0);
    ctx.laceSheerMat.bumpScale = 0.022 * reliefScale;
    ctx.laceSheerMat.wireframe = false;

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
              : channel === 'roughness'
                ? ctx.texRoughness
                : ctx.texAo;
      ctx.laceInspectMat.needsUpdate = true;
    }

    if (customModelRef.current && customModelInfo) {
      ctx.skirtMesh.visible = false;
      ctx.laceMesh.visible = false;
      ctx.laceSheerMesh.visible = false;
      customModelRef.current.applyLaceToSlot(customModelInfo.selectedSlotId, activeLaceMat);
    } else {
      const isDrape = (skirtParams.displayMode ?? 'ruffle-petticoat') === 'draped-fabric';
      const showLining = skirtParams.showFabricLining ?? true;
      ctx.skirtMesh.visible = isDrape ? showLining && !isBrocade : true;
      ctx.laceMesh.visible = true;
      ctx.laceMesh.material = activeLaceMat;
      ctx.laceSheerMesh.visible = channel === 'final' && !isBrocade;
    }
    ctx.renderer.render(ctx.scene, ctx.camera);
  }, [
    channel,
    roughnessBase,
    sheenIntensity,
    normalStrength,
    materialMode,
    skirtParams.displayMode,
    skirtParams.showFabricLining,
    pbrVersion,
    customModelInfo,
  ]);

  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;
    const mode = skirtParams.displayMode ?? 'ruffle-petticoat';
    applyCameraPreset(cameraPreset, ctx.camera, ctx.controls.target, ctx.rig, mode);
    ctx.controls.update();
  }, [cameraPreset, skirtParams.displayMode]);

  useEffect(() => {
    if (resetSignal === 0) return;
    const ctx = threeRef.current;
    if (!ctx) return;
    const mode = skirtParams.displayMode ?? 'ruffle-petticoat';
    setCamera3DPreset('front-full');
    applyCameraPreset('front-full', ctx.camera, ctx.controls.target, ctx.rig, mode);
    ctx.controls.update();
  }, [resetSignal, skirtParams.displayMode, setCamera3DPreset]);

  const handleCameraPreset = (preset: Camera3DPresetId) => {
    setCamera3DPreset(preset);
    const ctx = threeRef.current;
    if (!ctx) return;
    const mode = skirtParams.displayMode ?? 'ruffle-petticoat';
    applyCameraPreset(preset, ctx.camera, ctx.controls.target, ctx.rig, mode);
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
      ctx.laceSheerMesh.visible = channel === 'final';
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

  const displayMode: SkirtDisplayMode = skirtParams.displayMode ?? 'ruffle-petticoat';
  const isSquareTile = tileWidth === tileHeight;
  const rightDownRef = useRef<{ x: number; y: number; moved: boolean }>({ x: 0, y: 0, moved: false });

  useEffect(() => {
    registerViewport3DBridge({
      captureSnapshot: () => {
        const ctx = threeRef.current;
        if (!ctx) return;
        ctx.renderer.render(ctx.scene, ctx.camera);
        const url = ctx.renderer.domElement.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = url;
        a.download = 'lace-atelier-3d-snapshot.png';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      },
      orbitNudge: (dx, dy) => {
        const ctx = threeRef.current;
        if (!ctx) return;
        const offset = ctx.camera.position.clone().sub(ctx.controls.target);
        const spherical = new THREE.Spherical().setFromVector3(offset);
        spherical.theta -= dx * 0.025;
        spherical.phi = Math.max(0.15, Math.min(Math.PI - 0.15, spherical.phi + dy * 0.02));
        offset.setFromSpherical(spherical);
        ctx.camera.position.copy(ctx.controls.target).add(offset);
        ctx.controls.update();
      },
    });
    return () => registerViewport3DBridge(null);
  }, []);

  return (
    <div
      data-focus-scope="viewport-3d"
      data-viewport-3d="true"
      data-dropzone="true"
      className="flex h-full w-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-well)' }}
      onPointerDownCapture={(e) => {
        if (e.button === 2) {
          rightDownRef.current = { x: e.clientX, y: e.clientY, moved: false };
        }
      }}
      onPointerMoveCapture={(e) => {
        if (
          e.buttons === 2 &&
          !rightDownRef.current.moved &&
          Math.hypot(e.clientX - rightDownRef.current.x, e.clientY - rightDownRef.current.y) > 4
        ) {
          rightDownRef.current.moved = true;
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (rightDownRef.current.moved) {
          rightDownRef.current.moved = false;
          return;
        }
        useAppStore.getState().openContextMenu({
          x: e.clientX,
          y: e.clientY,
          target: { kind: 'viewport-3d' },
        });
      }}
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes('Files')) {
          e.preventDefault();
        }
      }}
      onDrop={handleDropModel}
    >
      {/* Single-Row 32px Viewport Header (SPEC_V4 §3.3) */}
      {!compact && workspaceMode !== '3d-lookdev' && (
        <div
          data-testid="viewport-3d-header"
          style={{
            height: '32px',
            backgroundColor: 'var(--bg-panel)',
            borderBottom: '1px solid var(--border-subtle)',
          }}
          className="flex shrink-0 items-center justify-between gap-1.5 overflow-hidden px-2 text-[11px]"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <select
              aria-label="3D Model"
              data-testid="3d-model-select"
              value={displayMode}
              onChange={(e) => setSkirtDisplayMode(e.target.value as SkirtDisplayMode)}
              style={{
                height: '22px',
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="px-1.5 text-[10px] font-medium outline-none focus:border-[var(--accent)]"
            >
              {MODEL_PRESETS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>

            <select
              aria-label="3D Camera"
              data-testid="3d-camera-select"
              value={cameraPreset}
              onChange={(e) => handleCameraPreset(e.target.value as Camera3DPresetId)}
              style={{
                height: '22px',
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="px-1.5 text-[10px] font-medium outline-none focus:border-[var(--accent)]"
            >
              {CAMERA_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>

            {isSquareTile && (
              <span
                title="Square 1:1 pattern tile active"
                style={{ color: 'var(--semantic-seam)' }}
                className="shrink-0 font-mono text-[10px] font-semibold"
              >
                1:1
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <div
              data-testid="3d-material-mode-toggle"
              className="flex items-center overflow-hidden"
              style={{
                height: '22px',
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              <button
                type="button"
                aria-pressed={materialMode === 'sheer-lace'}
                onClick={() => updatePBR({ materialMode: 'sheer-lace' })}
                style={{
                  height: '100%',
                  backgroundColor:
                    materialMode === 'sheer-lace' ? 'var(--accent-subtle)' : 'transparent',
                  color:
                    materialMode === 'sheer-lace' ? 'var(--accent)' : 'var(--text-secondary)',
                }}
                className="ui-control px-1.5 text-[10px] font-medium hover:text-[var(--text-primary)]"
              >
                Sheer
              </button>
              <button
                type="button"
                aria-pressed={materialMode === 'opaque-brocade'}
                onClick={() => updatePBR({ materialMode: 'opaque-brocade' })}
                style={{
                  height: '100%',
                  borderLeft: '1px solid var(--border-subtle)',
                  backgroundColor:
                    materialMode === 'opaque-brocade' ? 'var(--accent-subtle)' : 'transparent',
                  color:
                    materialMode === 'opaque-brocade'
                      ? 'var(--accent)'
                      : 'var(--text-secondary)',
                }}
                className="ui-control px-1.5 text-[10px] font-medium hover:text-[var(--text-primary)]"
              >
                Brocade
              </button>
            </div>

            <select
              aria-label="3D Channel"
              data-testid="3d-channel-select"
              value={channel}
              onChange={(e) => setViewport3DChannel(e.target.value as Viewport3DChannel)}
              style={{
                height: '22px',
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="px-1.5 text-[10px] font-medium outline-none focus:border-[var(--accent)]"
            >
              {CHANNEL_BUTTONS.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              data-testid="studio-light-toggle"
              aria-label="Toggle Studio Lighting"
              onClick={() => setStudioTheme(studioTheme === 'bright' ? 'dark' : 'bright')}
              style={{
                height: '22px',
                backgroundColor:
                  studioTheme === 'bright' ? 'var(--accent-subtle)' : 'var(--bg-control)',
                border:
                  studioTheme === 'bright'
                    ? '1px solid var(--accent-border)'
                    : '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: studioTheme === 'bright' ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              className="ui-control ui-btn-press flex items-center gap-1 px-2 text-[10px] font-medium hover:text-[var(--text-primary)]"
            >
              {studioTheme === 'bright' ? (
                <>
                  <Sun size={11} strokeWidth={1.75} />
                  <span>Bright</span>
                </>
              ) : (
                <>
                  <Moon size={11} strokeWidth={1.75} />
                  <span>Dark</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div ref={mountRef} className="h-full w-full" />

        {/* Custom Model Material Slot Picker */}
        {customModelInfo && (
          <div
            className="absolute top-3 left-3 flex items-center gap-2 px-2.5 py-1.5 text-[11px]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            <Box className="h-3.5 w-3.5" style={{ color: 'var(--semantic-hem)' }} />
            <span className="max-w-[130px] truncate font-medium" style={{ color: 'var(--text-primary)' }}>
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
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="max-w-[180px] px-1.5 py-0.5 text-[10px]"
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
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="flex items-center gap-1 px-1.5 py-0.5 text-[10px]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Skirt</span>
            </button>
          </div>
        )}

        {modelError && (
          <div
            className="absolute top-3 left-3 px-2.5 py-1 text-[11px]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--semantic-danger)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--semantic-danger)',
            }}
          >
            {modelError}
          </div>
        )}

        {!compact && (
          <div
            className="pointer-events-none absolute bottom-3 left-3 max-w-[calc(100%-6.5rem)] truncate px-2.5 py-1 text-[10px]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-secondary)',
            }}
          >
            Drop .glb/.obj here · Drag: Orbit · Right-Drag: Pan · Wheel: Zoom
          </div>
        )}
      </div>
    </div>
  );
}
