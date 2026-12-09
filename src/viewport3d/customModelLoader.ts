import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

export interface ModelMaterialSlot {
  id: string;
  label: string;
  mesh: THREE.Mesh;
  materialIndex: number; // -1 if single material
  originalMaterial: THREE.Material;
}

export interface LoadedCustomModel {
  fileName: string;
  root: THREE.Group;
  slots: ModelMaterialSlot[];
  applyLaceToSlot: (slotId: string, laceMaterial: THREE.Material) => void;
  dispose: () => void;
}

function normalizeModelToStudioRig(root: THREE.Group): void {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return;

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
  const scale = 1.65 / maxDim;
  root.scale.multiplyScalar(scale);
  root.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(root);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);
  root.position.x -= scaledCenter.x;
  root.position.z -= scaledCenter.z;
  root.position.y -= scaledBox.min.y;
  root.updateMatrixWorld(true);
}

function extractMaterialSlots(root: THREE.Group): ModelMaterialSlot[] {
  const slots: ModelMaterialSlot[] = [];
  let meshCounter = 0;

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    meshCounter += 1;
    const meshName = obj.name || `Mesh_${meshCounter}`;

    if (Array.isArray(obj.material)) {
      obj.material.forEach((mat, idx) => {
        const matName = mat.name || `Material_${idx + 1}`;
        slots.push({
          id: `${obj.uuid}:${idx}`,
          label: `${meshName} · ${matName}`,
          mesh: obj,
          materialIndex: idx,
          originalMaterial: mat,
        });
      });
    } else if (obj.material) {
      const matName = obj.material.name || 'Default Material';
      slots.push({
        id: `${obj.uuid}:-1`,
        label: `${meshName} · ${matName}`,
        mesh: obj,
        materialIndex: -1,
        originalMaterial: obj.material,
      });
    }
  });

  return slots;
}

function disposeMaterial(mat: THREE.Material): void {
  mat.dispose();
}

export async function loadCustom3DModel(file: File): Promise<LoadedCustomModel> {
  const lower = file.name.toLowerCase();
  let root: THREE.Group;

  if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
    const buffer = await file.arrayBuffer();
    const loader = new GLTFLoader();
    const gltf = await loader.parseAsync(buffer, '');
    root = gltf.scene;
  } else if (lower.endsWith('.obj')) {
    const text = await file.text();
    const loader = new OBJLoader();
    root = loader.parse(text);
  } else {
    throw new Error('Unsupported 3D file format. Please drop a .glb, .gltf, or .obj file.');
  }

  normalizeModelToStudioRig(root);
  const slots = extractMaterialSlots(root);

  const applyLaceToSlot = (slotId: string, laceMaterial: THREE.Material) => {
    for (const slot of slots) {
      const targetMat = slot.id === slotId ? laceMaterial : slot.originalMaterial;
      if (slot.materialIndex >= 0 && Array.isArray(slot.mesh.material)) {
        slot.mesh.material[slot.materialIndex] = targetMat;
      } else {
        slot.mesh.material = targetMat;
      }
    }
  };

  const dispose = () => {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    for (const slot of slots) {
      disposeMaterial(slot.originalMaterial);
    }
  };

  return {
    fileName: file.name,
    root,
    slots,
    applyLaceToSlot,
    dispose,
  };
}
