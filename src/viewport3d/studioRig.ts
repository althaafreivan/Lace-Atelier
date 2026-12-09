import * as THREE from 'three';

export type CameraPresetId = 'front-full' | 'hem-closeup' | 'backlight-sheer';

export interface StudioRig {
  lightsGroup: THREE.Group;
  keyLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  sheerBackLight: THREE.SpotLight;
  envTexture: THREE.Texture;
  dispose: () => void;
}

export function createStudioRig(renderer: THREE.WebGLRenderer, scene: THREE.Scene): StudioRig {
  const lightsGroup = new THREE.Group();

  const hemi = new THREE.HemisphereLight('#f8fafc', '#1e293b', 0.48);
  lightsGroup.add(hemi);

  const keyLight = new THREE.DirectionalLight('#fff8ef', 1.85);
  keyLight.position.set(2.8, 3.2, 3.4);
  lightsGroup.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#c7d2fe', 0.72);
  fillLight.position.set(-3.2, 1.4, 2.2);
  lightsGroup.add(fillLight);

  const rimLight = new THREE.DirectionalLight('#e2e8f0', 0.95);
  rimLight.position.set(0.2, 2.6, -3.5);
  lightsGroup.add(rimLight);

  const sheerBackLight = new THREE.SpotLight('#fde68a', 1.2, 14, Math.PI * 0.35, 0.65, 1.0);
  sheerBackLight.position.set(0, 0.3, -3.0);
  sheerBackLight.target.position.set(0, 0.1, 0);
  lightsGroup.add(sheerBackLight);
  lightsGroup.add(sheerBackLight.target);

  scene.add(lightsGroup);

  // Procedural studio PMREM neutral environment
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#181922');

  const panelMat1 = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const panelMat2 = new THREE.MeshBasicMaterial({ color: '#dbeafe' });
  const panelGeo = new THREE.PlaneGeometry(4, 3);

  const topPanel = new THREE.Mesh(panelGeo, panelMat1);
  topPanel.position.set(0, 5, 2);
  topPanel.rotation.x = Math.PI * 0.45;
  envScene.add(topPanel);

  const sidePanel = new THREE.Mesh(panelGeo, panelMat2);
  sidePanel.position.set(-5, 1, 0);
  sidePanel.rotation.y = Math.PI * 0.5;
  envScene.add(sidePanel);

  const rt = pmrem.fromScene(envScene, 0.04);
  scene.environment = rt.texture;

  panelGeo.dispose();
  panelMat1.dispose();
  panelMat2.dispose();
  pmrem.dispose();

  return {
    lightsGroup,
    keyLight,
    fillLight,
    rimLight,
    sheerBackLight,
    envTexture: rt.texture,
    dispose: () => {
      scene.remove(lightsGroup);
      scene.environment = null;
      rt.dispose();
    },
  };
}

export function applyCameraPreset(
  preset: CameraPresetId,
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3,
  rig: StudioRig,
): void {
  if (preset === 'front-full') {
    camera.position.set(0, 0.9, 4.15);
    target.set(0, 0.62, 0);
    rig.keyLight.intensity = 1.85;
    rig.rimLight.intensity = 0.95;
    rig.sheerBackLight.intensity = 1.2;
  } else if (preset === 'hem-closeup') {
    camera.position.set(0.45, 0.22, 1.88);
    target.set(0.12, 0.0, 0.98);
    rig.keyLight.intensity = 2.15;
    rig.rimLight.intensity = 1.1;
    rig.sheerBackLight.intensity = 1.4;
  } else {
    // 'backlight-sheer'
    camera.position.set(0, 0.2, 2.05);
    target.set(0, -0.02, 0.95);
    rig.keyLight.intensity = 0.75;
    rig.rimLight.intensity = 2.8;
    rig.sheerBackLight.intensity = 5.5;
  }
}
