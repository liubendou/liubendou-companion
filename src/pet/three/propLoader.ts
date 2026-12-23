import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

let sharedLoader: GLTFLoader | null = null;

function getLoader(): GLTFLoader {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
  }
  return sharedLoader;
}

export function loadGlbFromUrl(url: string): Promise<THREE.Group> {
  const loader = getLoader();
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        resolve(gltf.scene);
      },
      undefined,
      (err) => {
        reject(err instanceof Error ? err : new Error(`Failed to load GLB from ${url}`));
      },
    );
  });
}

export function loadGlbFromBytes(bytes: ArrayBuffer, label = "custom-prop.glb"): Promise<THREE.Group> {
  if (!bytes || bytes.byteLength < 12) {
    return Promise.reject(new Error(`Invalid GLB buffer for ${label} (too small).`));
  }
  const loader = getLoader();
  return new Promise((resolve, reject) => {
    try {
      loader.parse(
        bytes,
        "",
        (gltf) => {
          resolve(gltf.scene);
        },
        (err) => {
          reject(err instanceof Error ? err : new Error(`Failed to parse GLB ${label}`));
        },
      );
    } catch (err) {
      reject(err instanceof Error ? err : new Error(`Failed to parse GLB ${label}`));
    }
  });
}

export interface NormalizeOptions {
  /** 期望最大边长（米），超出/过小区间时自动缩放防止 mm/m 错位 */
  targetMaxDim: number;
  /** 纵向对齐方式：bottom 踩地，top 挂坠，center 居中 */
  alignY: "bottom" | "top" | "center";
  /** 若为 true，强制按 targetMaxDim 精确拟合（适合用户自定义 Sculta 道具） */
  forceFit?: boolean;
}

/**
 * 计算 AABB 并进行防呆归一化，彻底杜绝 mm↔m 放大 1000 倍或缩小成微尘。
 * 返回归一化后的尺寸（米）。
 */
export function normalizeObjectToSocket(root: THREE.Object3D, options: NormalizeOptions): THREE.Vector3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) {
    throw new Error("GLB bounding box is empty.");
  }

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  if (
    !Number.isFinite(size.x) ||
    !Number.isFinite(size.y) ||
    !Number.isFinite(size.z) ||
    !Number.isFinite(center.x) ||
    !Number.isFinite(center.y) ||
    !Number.isFinite(center.z)
  ) {
    throw new Error("GLB contains non-finite vertex positions.");
  }

  const maxDim = Math.max(size.x, size.y, size.z);
  if (maxDim < 1e-6) {
    throw new Error("GLB bounding box is degenerate.");
  }

  let scaleFactor = 1.0;
  if (options.forceFit) {
    scaleFactor = options.targetMaxDim / maxDim;
  } else if (maxDim > options.targetMaxDim * 1.45 || maxDim < options.targetMaxDim * 0.25) {
    scaleFactor = options.targetMaxDim / maxDim;
  }

  if (scaleFactor !== 1.0) {
    root.scale.multiplyScalar(scaleFactor);
    root.updateMatrixWorld(true);
    box.setFromObject(root);
    box.getSize(size);
    box.getCenter(center);
  }

  root.position.x -= center.x;
  root.position.z -= center.z;
  if (options.alignY === "bottom") {
    root.position.y -= box.min.y;
  } else if (options.alignY === "top") {
    root.position.y -= box.max.y;
  } else {
    root.position.y -= center.y;
  }
  root.updateMatrixWorld(true);

  return size;
}

const TEXTURE_MAP_KEYS = [
  "map",
  "normalMap",
  "roughnessMap",
  "metalnessMap",
  "emissiveMap",
  "aoMap",
  "alphaMap",
  "bumpMap",
  "clearcoatMap",
  "clearcoatRoughnessMap",
  "clearcoatNormalMap",
] as const;

function disposeMaterialSafely(mat: THREE.Material, protectedMaterials?: Set<THREE.Material>): void {
  if (protectedMaterials?.has(mat)) return;
  const record = mat as unknown as Record<string, unknown>;
  for (const key of TEXTURE_MAP_KEYS) {
    const tex = record[key];
    if (tex && typeof (tex as THREE.Texture).dispose === "function") {
      (tex as THREE.Texture).dispose();
    }
  }
  mat.dispose();
}

/**
 * 彻底释放 Object3D 子树的几何体与非共享材质/贴图，防止热重载泄漏显存。
 */
export function disposeObject3D(root: THREE.Object3D, protectedMaterials?: Set<THREE.Material>): void {
  root.traverse((node) => {
    const asMesh = node as THREE.Mesh;
    if (asMesh.geometry && typeof asMesh.geometry.dispose === "function") {
      asMesh.geometry.dispose();
    }
    const mat = asMesh.material;
    if (Array.isArray(mat)) {
      for (const m of mat) {
        if (m) disposeMaterialSafely(m, protectedMaterials);
      }
    } else if (mat) {
      disposeMaterialSafely(mat, protectedMaterials);
    }
  });
}

export function countTriangles(root: THREE.Object3D): number {
  let tris = 0;
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || !mesh.visible) return;
    const geom = mesh.geometry;
    if (geom.index) {
      tris += geom.index.count / 3;
    } else {
      const pos = geom.getAttribute("position");
      if (pos) tris += pos.count / 3;
    }
  });
  return Math.round(tris);
}
