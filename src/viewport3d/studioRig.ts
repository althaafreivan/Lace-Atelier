import * as THREE from 'three';
import type { SkirtDisplayMode, StudioThemeId } from '../engine/document/schema';

export type CameraPresetId = 'front-full' | 'hem-closeup' | 'backlight-sheer';

export interface StudioRig {
  lightsGroup: THREE.Group;
  hemiLight: THREE.HemisphereLight;
  keyLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  sheerBackLight: THREE.SpotLight;
  groundShadow: THREE.Mesh;
  groundShadowMat: THREE.MeshBasicMaterial;
  envTexture: THREE.Texture;
  dispose: () => void;
}

function createSoftShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(12, 14, 18, 0.48)');
  grad.addColorStop(0.55, 'rgba(12, 14, 18, 0.16)');
  grad.addColorStop(1, 'rgba(12, 14, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createStudioRig(renderer: THREE.WebGLRenderer, scene: THREE.Scene): StudioRig {
  const lightsGroup = new THREE.Group();

  const hemiLight = new THREE.HemisphereLight('#ffffff', '#334155', 0.85);
  lightsGroup.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fffaf2', 2.05);
  keyLight.position.set(2.8, 3.2, 3.4);
  lightsGroup.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#e0e7ff', 1.15);
  fillLight.position.set(-3.2, 1.4, 2.4);
  lightsGroup.add(fillLight);

  const rimLight = new THREE.DirectionalLight('#f8fafc', 1.15);
  rimLight.position.set(0.2, 2.6, -3.5);
  lightsGroup.add(rimLight);

  const sheerBackLight = new THREE.SpotLight('#fef3c7', 1.4, 14, Math.PI * 0.35, 0.65, 1.0);
  sheerBackLight.position.set(0, 0.45, -3.0);
  sheerBackLight.target.position.set(0, 0.35, 0);
  lightsGroup.add(sheerBackLight);
  lightsGroup.add(sheerBackLight.target);

  const shadowTex = createSoftShadowTexture();
  const groundGeo = new THREE.CircleGeometry(2.3, 48);
  const groundShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex ?? undefined,
    color: '#0b0c10',
    transparent: true,
    opacity: shadowTex ? 0.55 : 0.12,
    depthWrite: false,
  });
  const groundShadow = new THREE.Mesh(groundGeo, groundShadowMat);
  groundShadow.rotation.x = -Math.PI * 0.5;
  groundShadow.position.set(0, -0.25, 0);
  lightsGroup.add(groundShadow);

  scene.add(lightsGroup);

  // Procedural studio PMREM neutral softbox environment
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#272930');

  const panelMat1 = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const panelMat2 = new THREE.MeshBasicMaterial({ color: '#e2e8f0' });
  const panelGeo = new THREE.PlaneGeometry(5, 4);

  const topPanel = new THREE.Mesh(panelGeo, panelMat1);
  topPanel.position.set(0, 5, 2);
  topPanel.rotation.x = Math.PI * 0.45;
  envScene.add(topPanel);

  const sidePanel = new THREE.Mesh(panelGeo, panelMat2);
  sidePanel.position.set(-5, 1.2, 1.5);
  sidePanel.rotation.y = Math.PI * 0.4;
  envScene.add(sidePanel);

  const rightPanel = new THREE.Mesh(panelGeo, panelMat2);
  rightPanel.position.set(5, 1.2, 1.5);
  rightPanel.rotation.y = -Math.PI * 0.4;
  envScene.add(rightPanel);

  const rt = pmrem.fromScene(envScene, 0.04);
  scene.environment = rt.texture;

  panelGeo.dispose();
  panelMat1.dispose();
  panelMat2.dispose();
  pmrem.dispose();

  return {
    lightsGroup,
    hemiLight,
    keyLight,
    fillLight,
    rimLight,
    sheerBackLight,
    groundShadow,
    groundShadowMat,
    envTexture: rt.texture,
    dispose: () => {
      scene.remove(lightsGroup);
      scene.environment = null;
      groundGeo.dispose();
      shadowTex?.dispose();
      groundShadowMat.dispose();
      rt.dispose();
    },
  };
}

export function applyStudioTheme(
  theme: StudioThemeId,
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  rig: StudioRig,
  darkBackdropHex = '#111216',
): void {
  if (theme === 'bright') {
    scene.background = new THREE.Color('#D8DBE0');
    rig.hemiLight.color.set('#ffffff');
    rig.hemiLight.groundColor.set('#cbd5e1');
    rig.hemiLight.intensity = 0.85;
    rig.keyLight.color.set('#fff9ef');
    rig.keyLight.intensity = 1.9;
    rig.fillLight.color.set('#eff6ff');
    rig.fillLight.intensity = 1.1;
    rig.rimLight.intensity = 1.1;
    rig.groundShadowMat.opacity = 0.45;
    renderer.toneMappingExposure = 0.94;
  } else {
    scene.background = new THREE.Color(darkBackdropHex);
    rig.hemiLight.color.set('#f8fafc');
    rig.hemiLight.groundColor.set('#1e293b');
    rig.hemiLight.intensity = 0.48;
    rig.keyLight.color.set('#fff8ef');
    rig.keyLight.intensity = 1.85;
    rig.fillLight.color.set('#c7d2fe');
    rig.fillLight.intensity = 0.72;
    rig.rimLight.intensity = 1.05;
    rig.groundShadowMat.opacity = 0.25;
    renderer.toneMappingExposure = 1.05;
  }
}

export function applyCameraPreset(
  preset: CameraPresetId,
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3,
  rig: StudioRig,
  displayMode: SkirtDisplayMode = 'hem-trim',
): void {
  // Fit horizontal FOV safely when 3D pane is tall & narrow (e.g. Split mode)
  const narrowZoomFactor =
    camera.aspect > 0.1 && camera.aspect < 0.85
      ? Math.min(1.65, Math.max(1.0, 0.85 / camera.aspect * 0.82))
      : 1.0;

  if (displayMode === 'single-strip') {
    rig.groundShadow.visible = false;
    if (preset === 'front-full') {
      camera.position.set(0, 0.72, 2.25 * narrowZoomFactor);
      target.set(0, 0.62, 0);
      rig.sheerBackLight.intensity = 1.5;
    } else if (preset === 'hem-closeup') {
      camera.position.set(0.28, 0.56, 1.15 * narrowZoomFactor);
      target.set(0.05, 0.52, 0);
      rig.sheerBackLight.intensity = 1.7;
    } else {
      camera.position.set(0, 0.56, 1.35 * narrowZoomFactor);
      target.set(0, 0.52, 0);
      rig.rimLight.intensity = 2.6;
      rig.sheerBackLight.intensity = 4.5;
    }
    return;
  }

  rig.groundShadow.visible = true;

  if (displayMode === 'draped-fabric') {
    rig.groundShadow.visible = true;
    if (preset === 'front-full') {
      camera.position.set(0, 0.72, 2.75 * narrowZoomFactor);
      target.set(0, 0.68, 0);
      rig.sheerBackLight.intensity = 1.4;
    } else if (preset === 'hem-closeup') {
      camera.position.set(0.22, 0.58, 1.25 * narrowZoomFactor);
      target.set(0.04, 0.55, 0);
      rig.sheerBackLight.intensity = 1.6;
    } else {
      camera.position.set(0, 0.65, 1.65 * narrowZoomFactor);
      target.set(0, 0.62, 0);
      rig.rimLight.intensity = 2.6;
      rig.sheerBackLight.intensity = 4.6;
    }
    return;
  }

  if (displayMode === 'ruffle-petticoat') {
    if (preset === 'front-full') {
      camera.position.set(0, 0.82, 4.0 * narrowZoomFactor);
      target.set(0, 0.56, 0);
      rig.sheerBackLight.intensity = 1.4;
    } else if (preset === 'hem-closeup') {
      camera.position.set(0.42, 0.36, 1.85);
      target.set(0.08, 0.24, 0.85);
      rig.sheerBackLight.intensity = 1.6;
    } else {
      camera.position.set(0, 0.42, 2.15);
      target.set(0, 0.32, 0.75);
      rig.rimLight.intensity = 2.6;
      rig.sheerBackLight.intensity = 4.8;
    }
    return;
  }

  if (preset === 'front-full') {
    camera.position.set(0, 0.9, 4.15 * narrowZoomFactor);
    target.set(0, 0.62, 0);
    rig.sheerBackLight.intensity = 1.2;
  } else if (preset === 'hem-closeup') {
    camera.position.set(0.45, 0.22, 1.88);
    target.set(0.12, 0.0, 0.98);
    rig.sheerBackLight.intensity = 1.4;
  } else {
    camera.position.set(0, 0.2, 2.05);
    target.set(0, -0.02, 0.95);
    rig.rimLight.intensity = 2.8;
    rig.sheerBackLight.intensity = 5.5;
  }
}
