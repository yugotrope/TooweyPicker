import * as THREE from 'three';
import type { ModelType } from '../state';

type GLTFLoaderType = import('three/examples/jsm/loaders/GLTFLoader.js').GLTFLoader;
type OBJLoaderType = import('three/examples/jsm/loaders/OBJLoader.js').OBJLoader;
type STLLoaderType = import('three/examples/jsm/loaders/STLLoader.js').STLLoader;

let gltfLoaderInstance: GLTFLoaderType | null = null;
let objLoaderInstance: OBJLoaderType | null = null;
let stlLoaderInstance: STLLoaderType | null = null;

async function getGltfLoader(): Promise<GLTFLoaderType> {
  if (!gltfLoaderInstance) {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    gltfLoaderInstance = new GLTFLoader();
  }
  return gltfLoaderInstance;
}

async function getObjLoader(): Promise<OBJLoaderType> {
  if (!objLoaderInstance) {
    const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js');
    objLoaderInstance = new OBJLoader();
  }
  return objLoaderInstance;
}

async function getStlLoader(): Promise<STLLoaderType> {
  if (!stlLoaderInstance) {
    const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
    stlLoaderInstance = new STLLoader();
  }
  return stlLoaderInstance;
}

/**
 * Normalizes any imported Three.js Object3D (from Sketchfab GLB/GLTF/OBJ):
 * - Extracts all Mesh children
 * - Applies our custom 4-light ShaderMaterial
 * - Computes normals for meshes that have none
 * - Centers at origin and scales to fit the viewport cleanly
 */
function normalizeExternalModel(
  root: THREE.Object3D,
  material: THREE.ShaderMaterial
): THREE.Group {
  const wrapper = new THREE.Group();
  root.updateMatrixWorld(true);

  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      meshes.push(obj as THREE.Mesh);
    }
  });

  if (meshes.length === 0) {
    throw new Error('No meshes found in 3D model file');
  }

  for (const src of meshes) {
    const geo = src.geometry.clone();
    geo.applyMatrix4(src.matrixWorld);
    if (!geo.attributes.normal) {
      geo.computeVertexNormals();
    }
    wrapper.add(new THREE.Mesh(geo, material));
  }

  // Center and scale uniformly in geometry space so local origin is (0, 0, 0)
  const box = new THREE.Box3().setFromObject(wrapper);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
  const scale = 1.92 / maxDim;

  for (const child of wrapper.children) {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.geometry.translate(-center.x, -center.y, -center.z);
      mesh.geometry.scale(scale, scale, scale);
    }
  }

  return wrapper;
}

export async function loadModelFromUrl(
  url: string,
  material: THREE.ShaderMaterial
): Promise<THREE.Group> {
  const lower = url.toLowerCase();
  if (lower.endsWith('.stl')) {
    const stlLoader = await getStlLoader();
    const geo = await stlLoader.loadAsync(url);
    return normalizeExternalModel(new THREE.Mesh(geo, material), material);
  }
  if (lower.endsWith('.obj')) {
    const objLoader = await getObjLoader();
    const obj = await objLoader.loadAsync(url);
    return normalizeExternalModel(obj, material);
  }
  const gltfLoader = await getGltfLoader();
  const gltf = await gltfLoader.loadAsync(url);
  return normalizeExternalModel(gltf.scene, material);
}

export async function loadModelFromFile(
  file: File,
  material: THREE.ShaderMaterial
): Promise<THREE.Group> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.stl')) {
    const stlLoader = await getStlLoader();
    const buffer = await file.arrayBuffer();
    const geo = stlLoader.parse(buffer);
    return normalizeExternalModel(new THREE.Mesh(geo, material), material);
  }
  if (lower.endsWith('.obj')) {
    const objLoader = await getObjLoader();
    const text = await file.text();
    const obj = objLoader.parse(text);
    return normalizeExternalModel(obj, material);
  }
  if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
    const gltfLoader = await getGltfLoader();
    const buffer = await file.arrayBuffer();
    const gltf = await gltfLoader.parseAsync(buffer, '');
    return normalizeExternalModel(gltf.scene, material);
  }
  throw new Error('Unsupported format. Drop a .glb, .gltf, .obj, or .stl file.');
}

/**
 * Builds procedural fallback 3D meshes:
 * - sphere: smooth high-resolution sphere
 * - planar: procedural Asaro-inspired planar head (replaced automatically if public/models/asaro.glb exists)
 */
export function buildModelGroup(
  type: ModelType,
  material: THREE.ShaderMaterial
): THREE.Group {
  const group = new THREE.Group();

  if (type === 'sphere') {
    const geo = new THREE.SphereGeometry(0.96, 64, 48);
    group.add(new THREE.Mesh(geo, material));
    return group;
  }

  return buildPlanarHead(material);
}

function buildPlanarHead(material: THREE.ShaderMaterial): THREE.Group {
  const group = new THREE.Group();

  const headGeo = new THREE.SphereGeometry(0.76, 12, 10);
  const pos = headGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    y *= 1.24;
    if (y < 0.0) {
      const t = Math.min(1, -y / 0.94);
      x *= 1.0 - 0.36 * t;
      z *= 1.0 - 0.14 * t;
      if (z > 0.25 && y < -0.5) {
        z += 0.1;
      }
    }
    const sideLimit = 0.54;
    if (Math.abs(x) > sideLimit) {
      x = Math.sign(x) * (sideLimit + (Math.abs(x) - sideLimit) * 0.28);
    }
    if (z > 0.35 && y > 0.02 && y < 0.22 && Math.abs(x) > 0.08 && Math.abs(x) < 0.42) {
      z -= 0.09;
    }
    if (z > 0.35 && y >= 0.22 && y < 0.36) {
      z += 0.06;
    }
    if (z > 0.25 && y > -0.22 && y < 0.02 && Math.abs(x) > 0.24) {
      x += Math.sign(x) * 0.05;
      z += 0.05;
    }

    pos.setXYZ(i, x, y + 0.18, z);
  }
  const flatHead = headGeo.toNonIndexed();
  flatHead.computeVertexNormals();
  group.add(new THREE.Mesh(flatHead, material));

  const noseGeo = new THREE.ConeGeometry(0.14, 0.38, 4);
  noseGeo.rotateY(Math.PI / 4);
  noseGeo.scale(0.85, 1.0, 1.05);
  const flatNose = noseGeo.toNonIndexed();
  flatNose.computeVertexNormals();
  const nose = new THREE.Mesh(flatNose, material);
  nose.position.set(0, 0.1, 0.72);
  nose.rotation.x = 0.24;
  group.add(nose);

  const muzzleGeo = new THREE.BoxGeometry(0.36, 0.22, 0.22);
  const flatMuzzle = muzzleGeo.toNonIndexed();
  flatMuzzle.computeVertexNormals();
  const muzzle = new THREE.Mesh(flatMuzzle, material);
  muzzle.position.set(0, -0.24, 0.6);
  muzzle.rotation.x = 0.12;
  group.add(muzzle);

  const earGeo = new THREE.BoxGeometry(0.11, 0.32, 0.18);
  const flatEar = earGeo.toNonIndexed();
  flatEar.computeVertexNormals();
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(flatEar, material);
    ear.position.set(side * 0.58, 0.12, -0.05);
    ear.rotation.y = side * 0.28;
    group.add(ear);
  }

  const neckGeo = new THREE.CylinderGeometry(0.28, 0.38, 0.72, 8);
  const flatNeck = neckGeo.toNonIndexed();
  flatNeck.computeVertexNormals();
  const neck = new THREE.Mesh(flatNeck, material);
  neck.position.set(0, -0.82, -0.08);
  group.add(neck);

  group.scale.setScalar(0.86);
  group.position.y = 0.08;
  return group;
}
