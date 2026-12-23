import * as THREE from "three";
import type { MoodKey, PropSocketId } from "../types";
import type { MaterialPalette } from "./materialPresets";
import { countTriangles, disposeObject3D, loadGlbFromUrl } from "./propLoader";

export interface SocketTransformSpec {
  offset?: [number, number, number];
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
}

export interface ManifestPropEntry {
  category?: string;
  file?: string;
  topY?: number;
  heightM?: number;
  scale?: number;
  offsetM?: [number, number, number];
  rotationRad?: [number, number, number];
  hidesDefaultBow?: boolean;
  socket?: string;
}

export interface PresetManifest {
  modelFile?: string;
  pedestalTopY?: number;
  character?: {
    file?: string;
    pivotsM?: Record<string, [number, number, number]>;
    sockets?: Record<string, [number, number, number]>;
  };
  sockets?: Partial<Record<PropSocketId, SocketTransformSpec>>;
  props?: Record<string, string | ManifestPropEntry>;
}

const KNOWN_NODE_NAMES = [
  "body",
  "head",
  "snout",
  "nose",
  "ear_l",
  "ear_r",
  "paw_fl",
  "paw_fr",
  "paw_bl",
  "paw_br",
  "tail",
  "eye_l",
  "eye_r",
  "eye_hi_l",
  "eye_hi_r",
  "cheek_l",
  "cheek_r",
  "bow_l",
  "bow_r",
  "bow_center",
] as const;

type BlindBoxNodeName = (typeof KNOWN_NODE_NAMES)[number];

class Spring1D {
  value = 0;
  velocity = 0;
  constructor(
    private stiffness: number,
    private damping: number,
  ) {}

  step(target: number, dt: number): number {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const force = (target - this.value) * this.stiffness - this.velocity * this.damping;
    this.velocity += force * safeDt;
    this.value += this.velocity * safeDt;
    return this.value;
  }

  impulse(vel: number): void {
    this.velocity += vel;
  }
}

function normalizeNodeKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\.\d+$/, "");
}

function createProceduralBlindBoxMaltese(palette: MaterialPalette): THREE.Group {
  const root = new THREE.Group();
  root.name = "maltese_procedural_fallback";

  const makeMesh = (
    name: BlindBoxNodeName,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number],
    scale: [number, number, number] = [1, 1, 1],
    rot: [number, number, number] = [0, 0, 0],
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.position.set(pos[0], pos[1], pos[2]);
    m.scale.set(scale[0], scale[1], scale[2]);
    m.rotation.set(rot[0], rot[1], rot[2]);
    root.add(m);
    return m;
  };

  // 圆滚滚糯米团坐姿身体（底面贴 y=0）
  makeMesh("body", new THREE.SphereGeometry(0.068, 28, 22), palette.furBody, [0, 0.066, -0.004], [1.02, 0.96, 0.94]);

  // Q 版二头身大圆头（宽脸蛋）
  makeMesh("head", new THREE.SphereGeometry(0.088, 32, 26), palette.furBody, [0, 0.168, 0.006], [1.12, 0.97, 1.0]);

  // 圆润小翘嘴吻部
  makeMesh("snout", new THREE.SphereGeometry(0.025, 20, 16), palette.creamResin, [0, 0.146, 0.082], [1.18, 0.85, 0.95]);

  // 黑亮圆豆鼻头
  makeMesh("nose", new THREE.SphereGeometry(0.0115, 16, 12), palette.noseBlack, [0, 0.156, 0.104], [1.15, 0.86, 0.85]);

  // 软绵绵下垂小狗耳朵（水滴状拉伸球）
  makeMesh(
    "ear_l",
    new THREE.SphereGeometry(0.036, 20, 18),
    palette.furEar,
    [-0.095, 0.155, -0.004],
    [0.68, 1.52, 0.78],
    [0.06, 0.0, 0.28],
  );
  makeMesh(
    "ear_r",
    new THREE.SphereGeometry(0.036, 20, 18),
    palette.furEar,
    [0.095, 0.155, -0.004],
    [0.68, 1.52, 0.78],
    [0.06, 0.0, -0.28],
  );

  // 胖乎乎小短爪
  makeMesh("paw_fl", new THREE.SphereGeometry(0.024, 16, 14), palette.furBody, [-0.036, 0.023, 0.052], [0.95, 0.92, 1.2]);
  makeMesh("paw_fr", new THREE.SphereGeometry(0.024, 16, 14), palette.furBody, [0.036, 0.023, 0.052], [0.95, 0.92, 1.2]);
  makeMesh("paw_bl", new THREE.SphereGeometry(0.025, 16, 14), palette.furBody, [-0.052, 0.022, -0.028], [1.05, 0.85, 1.15]);
  makeMesh("paw_br", new THREE.SphereGeometry(0.025, 16, 14), palette.furBody, [0.052, 0.022, -0.028], [1.05, 0.85, 1.15]);

  // 圆润棉花糖小卷尾
  makeMesh("tail", new THREE.SphereGeometry(0.028, 18, 14), palette.furEar, [0, 0.062, -0.072], [0.96, 1.1, 1.05]);

  // 水灵大黑豆眼 + 双高光圆点
  makeMesh("eye_l", new THREE.SphereGeometry(0.0155, 18, 14), palette.eyeBlack, [-0.038, 0.172, 0.083], [0.95, 1.08, 0.72]);
  makeMesh("eye_r", new THREE.SphereGeometry(0.0155, 18, 14), palette.eyeBlack, [0.038, 0.172, 0.083], [0.95, 1.08, 0.72]);
  makeMesh("eye_hi_l", new THREE.SphereGeometry(0.0046, 12, 10), palette.eyeHighlight, [-0.043, 0.178, 0.095], [1, 1, 0.65]);
  makeMesh("eye_hi_r", new THREE.SphereGeometry(0.0046, 12, 10), palette.eyeHighlight, [0.033, 0.178, 0.095], [1, 1, 0.65]);

  // 粉嫩柔和微凸腮红贴片
  makeMesh(
    "cheek_l",
    new THREE.CircleGeometry(0.019, 20),
    palette.blushLeft,
    [-0.058, 0.149, 0.076],
    [1.15, 0.82, 1.0],
    [0.06, -0.46, 0],
  );
  makeMesh(
    "cheek_r",
    new THREE.CircleGeometry(0.019, 20),
    palette.blushRight,
    [0.058, 0.149, 0.076],
    [1.15, 0.82, 1.0],
    [0.06, 0.46, 0],
  );

  // 马尔济斯标志性头顶天蓝色小蝴蝶结
  makeMesh("bow_l", new THREE.SphereGeometry(0.022, 16, 14), palette.bowBlue, [-0.024, 0.252, 0.018], [1.2, 0.78, 0.75], [0, 0.15, 0.28]);
  makeMesh("bow_r", new THREE.SphereGeometry(0.022, 16, 14), palette.bowBlue, [0.024, 0.252, 0.018], [1.2, 0.78, 0.75], [0, -0.15, -0.28]);
  makeMesh("bow_center", new THREE.SphereGeometry(0.0115, 14, 12), palette.bowCenter, [0, 0.25, 0.022], [1.0, 0.92, 0.9]);

  return root;
}

export interface BlindBoxAnimInput {
  mood: MoodKey;
  heartRate: number;
  pointerX: number;
  pointerY: number;
  isTyping: boolean;
  hideDefaultBow: boolean;
}

export class BlindBoxRig {
  readonly root = new THREE.Group();
  readonly bodyPivot = new THREE.Group();
  readonly headPivot = new THREE.Group();
  readonly earLPivot = new THREE.Group();
  readonly earRPivot = new THREE.Group();
  readonly tailPivot = new THREE.Group();
  readonly bowPivot = new THREE.Group();
  readonly eyeLPivot = new THREE.Group();
  readonly eyeRPivot = new THREE.Group();
  readonly pawFLPivot = new THREE.Group();
  readonly pawFRPivot = new THREE.Group();
  readonly pawBLPivot = new THREE.Group();
  readonly pawBRPivot = new THREE.Group();

  readonly sockets: Record<PropSocketId, THREE.Group>;

  private loadedSource: THREE.Group | null = null;
  private usingFallback = true;
  private manifest: PresetManifest = {};
  private triangleCount = 0;

  // 动画状态
  private earLSpring = new Spring1D(120, 9.5);
  private earRSpring = new Spring1D(120, 9.5);
  private bowSpring = new Spring1D(150, 10.5);
  private tailSpring = new Spring1D(140, 11.0);
  private squashSpring = new Spring1D(180, 11.5);
  private headYaw = 0;
  private headPitch = 0;
  private headRoll = 0;
  private bodyTurn = 0;
  private blinkTimer = 2.6;
  private blinkProgress = 0;
  private isBlinking = false;
  private spinAngleRemaining = 0;
  private baseBodyScale = 1.0;

  private readonly palette: MaterialPalette;

  constructor(palette: MaterialPalette) {
    this.palette = palette;
    this.root.name = "blindbox_rig_root";
    this.bodyPivot.name = "pivot_body";
    this.headPivot.name = "pivot_head";
    this.earLPivot.name = "pivot_ear_l";
    this.earRPivot.name = "pivot_ear_r";
    this.tailPivot.name = "pivot_tail";
    this.bowPivot.name = "pivot_bow";
    this.eyeLPivot.name = "pivot_eye_l";
    this.eyeRPivot.name = "pivot_eye_r";
    this.pawFLPivot.name = "pivot_paw_fl";
    this.pawFRPivot.name = "pivot_paw_fr";
    this.pawBLPivot.name = "pivot_paw_bl";
    this.pawBRPivot.name = "pivot_paw_br";

    this.sockets = {
      socket_head_top: new THREE.Group(),
      socket_eye_bridge: new THREE.Group(),
      socket_neck_collar: new THREE.Group(),
      socket_hand_r: new THREE.Group(),
      socket_orbit_companion: new THREE.Group(),
      socket_pedestal: new THREE.Group(),
    };
    for (const [key, grp] of Object.entries(this.sockets)) {
      grp.name = key;
    }

    this.root.add(this.sockets.socket_pedestal);
    this.root.add(this.sockets.socket_orbit_companion);
    this.root.add(this.bodyPivot);

    // 默认先装配高颜值兜底盲盒，保证首帧零黑屏
    const fallback = createProceduralBlindBoxMaltese(this.palette);
    this.assembleFromSource(fallback, true);
  }

  async loadPreset(assetBasePath: string): Promise<PresetManifest> {
    const cleanBase = assetBasePath.replace(/\/$/, "");
    let manifest: PresetManifest = {};
    try {
      const resp = await fetch(`${cleanBase}/manifest.json`);
      if (resp.ok) {
        manifest = (await resp.json()) as PresetManifest;
      }
    } catch {
      // 无 manifest 或离线预览时沿用内置契约
    }
    this.manifest = manifest;

    const modelRel = this.resolveModelPath(cleanBase, manifest);
    try {
      const glbScene = await loadGlbFromUrl(modelRel);
      this.assembleFromSource(glbScene, false);
    } catch {
      // 加载失败时维持高颜值程序化兜底模型
      if (!this.usingFallback) {
        const fallback = createProceduralBlindBoxMaltese(this.palette);
        this.assembleFromSource(fallback, true);
      }
    }

    return manifest;
  }

  private resolveModelPath(cleanBase: string, manifest: PresetManifest): string {
    const m = manifest as Record<string, unknown>;
    if (typeof m.modelFile === "string" && m.modelFile.length > 0) {
      return `${cleanBase}/${m.modelFile.replace(/^\.\//, "")}`;
    }
    if (typeof m.model === "string" && m.model.length > 0) {
      return `${cleanBase}/${m.model.replace(/^\.\//, "")}`;
    }
    const character = m.character as Record<string, unknown> | undefined;
    if (character && typeof character.file === "string" && character.file.length > 0) {
      return `${cleanBase}/${character.file.replace(/^\.\//, "")}`;
    }
    return `${cleanBase}/maltese_blindbox.glb`;
  }

  private getMaterialForPart(part: string, isFallback: boolean): THREE.Material {
    if (part === "ear_l" || part === "ear_r" || part === "tail") return this.palette.furEar;
    if (part === "eye_l" || part === "eye_r") return this.palette.eyeBlack;
    if (part === "nose") return this.palette.noseBlack;
    if (part === "eye_hi_l" || part === "eye_hi_r") return this.palette.eyeHighlight;
    if (part === "cheek_l") return isFallback ? this.palette.blushLeft : this.palette.blushSolidLeft;
    if (part === "cheek_r") return isFallback ? this.palette.blushRight : this.palette.blushSolidRight;
    if (part === "bow_l" || part === "bow_r") return this.palette.bowBlue;
    if (part === "bow_center") return this.palette.bowCenter;
    if (part === "snout") return this.palette.creamResin;
    return this.palette.furBody;
  }

  private clearPivotChildren(pivot: THREE.Group): void {
    const toRemove: THREE.Object3D[] = [];
    for (const child of pivot.children) {
      if (Object.values(this.sockets).includes(child as THREE.Group)) continue;
      if (
        child === this.headPivot ||
        child === this.earLPivot ||
        child === this.earRPivot ||
        child === this.tailPivot ||
        child === this.bowPivot ||
        child === this.eyeLPivot ||
        child === this.eyeRPivot ||
        child === this.pawFLPivot ||
        child === this.pawFRPivot ||
        child === this.pawBLPivot ||
        child === this.pawBRPivot
      ) {
        continue;
      }
      toRemove.push(child);
    }
    for (const obj of toRemove) {
      pivot.remove(obj);
    }
  }

  private assembleFromSource(source: THREE.Group, isFallback: boolean): void {
    const protectedMats = new Set<THREE.Material>([
      this.palette.furBody,
      this.palette.furEar,
      this.palette.creamResin,
      this.palette.macaronPink,
      this.palette.bowBlue,
      this.palette.bowCenter,
      this.palette.eyeBlack,
      this.palette.noseBlack,
      this.palette.eyeHighlight,
      this.palette.blushLeft,
      this.palette.blushRight,
      this.palette.blushSolidLeft,
      this.palette.blushSolidRight,
    ]);

    if (this.loadedSource) {
      disposeObject3D(this.loadedSource, protectedMats);
      this.loadedSource = null;
    }

    const pivots = [
      this.bodyPivot,
      this.headPivot,
      this.earLPivot,
      this.earRPivot,
      this.tailPivot,
      this.bowPivot,
      this.eyeLPivot,
      this.eyeRPivot,
      this.pawFLPivot,
      this.pawFRPivot,
      this.pawBLPivot,
      this.pawBRPivot,
    ];
    for (const p of pivots) {
      this.clearPivotChildren(p);
      p.position.set(0, 0, 0);
      p.rotation.set(0, 0, 0);
      p.scale.set(1, 1, 1);
    }

    // 归一化整个模型高度到 ~0.265 m 且底面贴 y=0（防 mm↔m 错位）
    source.updateMatrixWorld(true);
    const overallBox = new THREE.Box3().setFromObject(source);
    const overallSize = new THREE.Vector3();
    const overallCenter = new THREE.Vector3();
    overallBox.getSize(overallSize);
    overallBox.getCenter(overallCenter);

    if (overallSize.y > 1e-4) {
      let scaleFactor = 1.0;
      if (overallSize.y > 0.45 || overallSize.y < 0.1) {
        scaleFactor = 0.265 / overallSize.y;
      }
      source.scale.multiplyScalar(scaleFactor);
      source.updateMatrixWorld(true);
      overallBox.setFromObject(source);
      overallBox.getSize(overallSize);
      overallBox.getCenter(overallCenter);
      source.position.x -= overallCenter.x;
      source.position.z -= overallCenter.z;
      source.position.y -= overallBox.min.y;
      source.updateMatrixWorld(true);
    }

    // 按节点名提取网格（先收集再重新挂载，避免遍历期间修改父子关系）
    const namedParts = new Map<BlindBoxNodeName, THREE.Object3D>();
    const unnamedMeshes: THREE.Object3D[] = [];
    const nodeNameSet = new Set<string>(KNOWN_NODE_NAMES);

    source.traverse((obj) => {
      if (obj === source) return;
      const key = normalizeNodeKey(obj.name);
      if (nodeNameSet.has(key) && !namedParts.has(key as BlindBoxNodeName)) {
        namedParts.set(key as BlindBoxNodeName, obj);
      } else if ((obj as THREE.Mesh).isMesh) {
        // 仅当其祖先都不是已命名节点时归入 body
        let parent: THREE.Object3D | null = obj.parent;
        let underNamed = false;
        while (parent && parent !== source) {
          if (nodeNameSet.has(normalizeNodeKey(parent.name))) {
            underNamed = true;
            break;
          }
          parent = parent.parent;
        }
        if (!underNamed) unnamedMeshes.push(obj);
      }
    });

    // 为所有网格绑定高奢盲盒材质与阴影属性
    const styleSubtree = (rootObj: THREE.Object3D, partKey: string): void => {
      const mat = this.getMaterialForPart(partKey, isFallback);
      const isDecal = partKey === "cheek_l" || partKey === "cheek_r";
      const isHighlight = partKey === "eye_hi_l" || partKey === "eye_hi_r";
      rootObj.traverse((n) => {
        const mesh = n as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.material = mat;
        mesh.castShadow = !isDecal && !isHighlight;
        mesh.receiveShadow = !isHighlight;
        if (isDecal) {
          mesh.renderOrder = 2;
        } else if (isHighlight) {
          mesh.renderOrder = 3;
        }
      });
    };

    // 计算世界空间局部包围盒，建立精确 Pivot 关节树
    const worldBoxOf = (obj: THREE.Object3D | undefined): THREE.Box3 | null => {
      if (!obj) return null;
      const b = new THREE.Box3().setFromObject(obj);
      return b.isEmpty() ? null : b;
    };

    const bodyObj = namedParts.get("body");
    const headObj = namedParts.get("head");
    const earLObj = namedParts.get("ear_l");
    const earRObj = namedParts.get("ear_r");
    const tailObj = namedParts.get("tail");
    const eyeLObj = namedParts.get("eye_l");
    const eyeRObj = namedParts.get("eye_r");
    const eyeHiLObj = namedParts.get("eye_hi_l");
    const eyeHiRObj = namedParts.get("eye_hi_r");
    const bowLObj = namedParts.get("bow_l");
    const bowRObj = namedParts.get("bow_r");
    const bowCenterObj = namedParts.get("bow_center");
    const pawFLObj = namedParts.get("paw_fl");
    const pawFRObj = namedParts.get("paw_fr");
    const pawBLObj = namedParts.get("paw_bl");
    const pawBRObj = namedParts.get("paw_br");

    const charBox = new THREE.Box3().setFromObject(source);
    const charSize = charBox.getSize(new THREE.Vector3());
    const bodyBox = worldBoxOf(bodyObj) ?? charBox.clone();
    const headBox = worldBoxOf(headObj) ?? new THREE.Box3(
      new THREE.Vector3(-0.08, charSize.y * 0.42, -0.07),
      new THREE.Vector3(0.08, charSize.y * 0.94, 0.08),
    );
    const headCenter = headBox.getCenter(new THREE.Vector3());
    const headSize = headBox.getSize(new THREE.Vector3());

    // bodyPivot 原点：底部中心，保证果冻回弹踩稳地面/底座
    const bodyCenter = bodyBox.getCenter(new THREE.Vector3());
    const manifestPivots = this.manifest.character?.pivotsM;
    const pivotFromManifest = (key: string): THREE.Vector3 | null => {
      const p = manifestPivots?.[key];
      return p && Array.isArray(p) && p.length === 3 ? new THREE.Vector3(p[0], p[1], p[2]) : null;
    };

    const bodyAnchorW = !isFallback ? (pivotFromManifest("body") ?? new THREE.Vector3(bodyCenter.x, Math.max(0, charBox.min.y), bodyCenter.z)) : new THREE.Vector3(bodyCenter.x, Math.max(0, charBox.min.y), bodyCenter.z);
    this.bodyPivot.position.copy(bodyAnchorW);

    // headPivot 原点：头颈衔接处
    const headAnchorW =
      (!isFallback && pivotFromManifest("head")) ||
      new THREE.Vector3(
        headCenter.x,
        headBox.min.y + headSize.y * 0.08,
        headCenter.z,
      );
    this.headPivot.position.copy(headAnchorW).sub(this.bodyPivot.position);
    this.bodyPivot.add(this.headPivot);

    // earL / earR Pivot：耳根靠近头部上侧内缘
    const attachWorldObj = (parentPivot: THREE.Group, obj: THREE.Object3D, partKey: string): void => {
      styleSubtree(obj, partKey);
      parentPivot.attach(obj);
    };

    const makeSubPivot = (
      parentPivot: THREE.Group,
      pivot: THREE.Group,
      worldAnchor: THREE.Vector3,
    ): void => {
      const parentWorld = new THREE.Vector3();
      parentPivot.getWorldPosition(parentWorld);
      pivot.position.copy(worldAnchor).sub(parentWorld);
      parentPivot.add(pivot);
    };

    this.root.updateMatrixWorld(true);

    if (bodyObj) attachWorldObj(this.bodyPivot, bodyObj, "body");
    for (const extra of unnamedMeshes) {
      attachWorldObj(this.bodyPivot, extra, "body");
    }

    if (headObj) attachWorldObj(this.headPivot, headObj, "head");
    const snoutObj = namedParts.get("snout");
    if (snoutObj) attachWorldObj(this.headPivot, snoutObj, "snout");
    const noseObj = namedParts.get("nose");
    if (noseObj) attachWorldObj(this.headPivot, noseObj, "nose");
    const cheekLObj = namedParts.get("cheek_l");
    if (cheekLObj) {
      attachWorldObj(this.headPivot, cheekLObj, "cheek_l");
      if (!isFallback) cheekLObj.position.z += 0.0012;
    }
    const cheekRObj = namedParts.get("cheek_r");
    if (cheekRObj) {
      attachWorldObj(this.headPivot, cheekRObj, "cheek_r");
      if (!isFallback) cheekRObj.position.z += 0.0012;
    }

    // 耳朵 Pivot（优先使用 manifest.character.pivotsM，否则按局部包围盒解算）
    const earLBox = worldBoxOf(earLObj);
    if (earLObj && earLBox) {
      const earLSz = earLBox.getSize(new THREE.Vector3());
      const earLAnchor =
        (!isFallback && pivotFromManifest("ear_l")) ||
        new THREE.Vector3(earLBox.max.x - earLSz.x * 0.16, earLBox.max.y - earLSz.y * 0.12, (earLBox.min.z + earLBox.max.z) * 0.5);
      makeSubPivot(this.headPivot, this.earLPivot, earLAnchor);
      attachWorldObj(this.earLPivot, earLObj, "ear_l");
    }
    const earRBox = worldBoxOf(earRObj);
    if (earRObj && earRBox) {
      const earRSz = earRBox.getSize(new THREE.Vector3());
      const earRAnchor =
        (!isFallback && pivotFromManifest("ear_r")) ||
        new THREE.Vector3(earRBox.min.x + earRSz.x * 0.16, earRBox.max.y - earRSz.y * 0.12, (earRBox.min.z + earRBox.max.z) * 0.5);
      makeSubPivot(this.headPivot, this.earRPivot, earRAnchor);
      attachWorldObj(this.earRPivot, earRObj, "ear_r");
    }

    // 眼睛 Pivot（高光点跟随眨眼缩放，不穿空不漂移）
    const eyeLBox = worldBoxOf(eyeLObj);
    if (eyeLObj && eyeLBox) {
      makeSubPivot(this.headPivot, this.eyeLPivot, eyeLBox.getCenter(new THREE.Vector3()));
      attachWorldObj(this.eyeLPivot, eyeLObj, "eye_l");
      if (eyeHiLObj) attachWorldObj(this.eyeLPivot, eyeHiLObj, "eye_hi_l");
    } else if (eyeHiLObj) {
      attachWorldObj(this.headPivot, eyeHiLObj, "eye_hi_l");
    }
    const eyeRBox = worldBoxOf(eyeRObj);
    if (eyeRObj && eyeRBox) {
      makeSubPivot(this.headPivot, this.eyeRPivot, eyeRBox.getCenter(new THREE.Vector3()));
      attachWorldObj(this.eyeRPivot, eyeRObj, "eye_r");
      if (eyeHiRObj) attachWorldObj(this.eyeRPivot, eyeHiRObj, "eye_hi_r");
    } else if (eyeHiRObj) {
      attachWorldObj(this.headPivot, eyeHiRObj, "eye_hi_r");
    }

    // 头顶蝴蝶结 Pivot
    const bowCenterBox = worldBoxOf(bowCenterObj) ?? worldBoxOf(bowLObj) ?? worldBoxOf(bowRObj);
    if (bowCenterBox) {
      const bC = bowCenterBox.getCenter(new THREE.Vector3());
      const bowAnchor = (!isFallback && pivotFromManifest("bow_center")) || new THREE.Vector3(bC.x, bowCenterBox.min.y, bC.z);
      makeSubPivot(this.headPivot, this.bowPivot, bowAnchor);
      if (bowLObj) attachWorldObj(this.bowPivot, bowLObj, "bow_l");
      if (bowRObj) attachWorldObj(this.bowPivot, bowRObj, "bow_r");
      if (bowCenterObj) attachWorldObj(this.bowPivot, bowCenterObj, "bow_center");
    }

    // 尾巴 Pivot（锚在尾根贴身体背部处）
    const tailBox = worldBoxOf(tailObj);
    if (tailObj && tailBox) {
      const tC = tailBox.getCenter(new THREE.Vector3());
      const tailAnchor = (!isFallback && pivotFromManifest("tail")) || new THREE.Vector3(tC.x, tC.y, tailBox.max.z - 0.006);
      makeSubPivot(this.bodyPivot, this.tailPivot, tailAnchor);
      attachWorldObj(this.tailPivot, tailObj, "tail");
    }

    // 四只小爪子 Pivot
    const mountPaw = (obj: THREE.Object3D | undefined, pivot: THREE.Group, key: BlindBoxNodeName): THREE.Box3 | null => {
      const b = worldBoxOf(obj);
      if (!obj || !b) return null;
      const c = b.getCenter(new THREE.Vector3());
      const anchor = (!isFallback && pivotFromManifest(key)) || new THREE.Vector3(c.x, b.max.y, c.z - 0.008);
      makeSubPivot(this.bodyPivot, pivot, anchor);
      attachWorldObj(pivot, obj, key);
      return b;
    };
    mountPaw(pawFLObj, this.pawFLPivot, "paw_fl");
    const pawFRBox = mountPaw(pawFRObj, this.pawFRPivot, "paw_fr");
    mountPaw(pawBLObj, this.pawBLPivot, "paw_bl");
    mountPaw(pawBRObj, this.pawBRPivot, "paw_br");

    // 挂载 6 个标准 Socket（优先对齐 manifest.character.sockets 角色局部坐标！）
    const mSockets = this.manifest.character?.sockets;
    const toLocalOf = (parent: THREE.Group, worldVec: THREE.Vector3): THREE.Vector3 => {
      const parentWorld = new THREE.Vector3();
      parent.getWorldPosition(parentWorld);
      return worldVec.clone().sub(parentWorld);
    };

    const headTopWorld = !isFallback && mSockets?.headTop ? new THREE.Vector3(...mSockets.headTop) : null;
    this.mountSocketAnchor(
      this.sockets.socket_head_top,
      this.headPivot,
      "socket_head_top",
      headTopWorld
        ? toLocalOf(this.headPivot, headTopWorld)
        : new THREE.Vector3(0, headBox.max.y - headAnchorW.y - 0.004, 0.014),
    );

    const eyeMidWorld = !isFallback && mSockets?.eyesCenter ? new THREE.Vector3(...mSockets.eyesCenter) : null;
    const eyeMidY =
      eyeLBox && eyeRBox
        ? ((eyeLBox.min.y + eyeLBox.max.y) * 0.25 + (eyeRBox.min.y + eyeRBox.max.y) * 0.25) - headAnchorW.y
        : headSize.y * 0.56;
    const eyeFrontZ =
      eyeLBox && eyeRBox
        ? Math.max(eyeLBox.max.z, eyeRBox.max.z) - headAnchorW.z + 0.008
        : headSize.z * 0.5 + 0.004;
    this.mountSocketAnchor(
      this.sockets.socket_eye_bridge,
      this.headPivot,
      "socket_eye_bridge",
      eyeMidWorld
        ? toLocalOf(this.headPivot, eyeMidWorld)
        : new THREE.Vector3(0, eyeMidY, eyeFrontZ),
    );

    const collarWorld = !isFallback && mSockets?.collar ? new THREE.Vector3(...mSockets.collar) : null;
    this.mountSocketAnchor(
      this.sockets.socket_neck_collar,
      this.bodyPivot,
      "socket_neck_collar",
      collarWorld
        ? toLocalOf(this.bodyPivot, collarWorld)
        : new THREE.Vector3(0, Math.max(0.06, headBox.min.y - this.bodyPivot.position.y - 0.002), bodyBox.max.z - this.bodyPivot.position.z - 0.008),
    );

    if (pawFRBox) {
      const pfW = new THREE.Vector3();
      this.pawFRPivot.getWorldPosition(pfW);
      this.mountSocketAnchor(
        this.sockets.socket_hand_r,
        this.pawFRPivot,
        "socket_hand_r",
        new THREE.Vector3(0, pawFRBox.min.y - pfW.y + 0.016, pawFRBox.max.z - pfW.z),
      );
    } else {
      this.mountSocketAnchor(
        this.sockets.socket_hand_r,
        this.bodyPivot,
        "socket_hand_r",
        new THREE.Vector3(0.055, 0.065, 0.055),
      );
    }

    this.loadedSource = source;
    this.usingFallback = isFallback;
    this.triangleCount = countTriangles(this.bodyPivot);
    this.baseBodyScale = 1.0;
  }

  private mountSocketAnchor(
    socket: THREE.Group,
    parent: THREE.Group,
    id: PropSocketId,
    fallbackLocalPos: THREE.Vector3,
  ): void {
    const spec = this.manifest.sockets?.[id];
    const override = spec?.offset ?? spec?.position;
    if (override && Array.isArray(override) && override.length === 3) {
      socket.position.set(override[0], override[1], override[2]);
    } else {
      socket.position.copy(fallbackLocalPos);
    }
    if (spec?.rotation && Array.isArray(spec.rotation) && spec.rotation.length === 3) {
      socket.rotation.set(spec.rotation[0], spec.rotation[1], spec.rotation[2]);
    } else {
      socket.rotation.set(0, 0, 0);
    }
    socket.scale.setScalar(typeof spec?.scale === "number" && spec.scale > 0 ? spec.scale : 1.0);
    parent.add(socket);
  }

  isUsingFallback(): boolean {
    return this.usingFallback;
  }

  getTriangleCount(): number {
    return this.triangleCount;
  }

  getPedestalTopY(): number {
    return typeof this.manifest.pedestalTopY === "number" ? this.manifest.pedestalTopY : 0;
  }

  getManifest(): PresetManifest {
    return this.manifest;
  }

  setStandingElevation(y: number): void {
    this.bodyPivot.position.y = y;
  }

  triggerPatBounce(intensity = 1.0): void {
    this.squashSpring.impulse(-2.8 * intensity);
    this.earLSpring.impulse(4.2 * intensity);
    this.earRSpring.impulse(-4.2 * intensity);
    this.bowSpring.impulse(3.8 * intensity);
    this.tailSpring.impulse(5.5 * intensity);
  }

  triggerMoodSwitchBounce(): void {
    this.squashSpring.impulse(-2.2);
    this.earLSpring.impulse(3.1);
    this.earRSpring.impulse(-3.1);
    this.bowSpring.impulse(2.8);
  }

  triggerShowcaseSpin(): void {
    this.spinAngleRemaining = Math.PI * 2;
    this.squashSpring.impulse(-1.8);
  }

  resetShowcaseOrientation(): void {
    this.spinAngleRemaining = 0;
    this.bodyPivot.rotation.y = 0;
  }

  update(timeSec: number, dt: number, input: BlindBoxAnimInput): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const damp = 1 - Math.exp(-safeDt * 6.5);
    const bpmHz = Math.max(0.85, Math.min(2.6, input.heartRate / 60));

    // 原版小蝴蝶结仅在无头饰时显示（防止与皇冠/草莓/雏菊打架）
    this.bowPivot.visible = !input.hideDefaultBow;

    // 360° 展示旋转（优雅缓动减速）
    let extraSpin = 0;
    if (this.spinAngleRemaining > 0.001) {
      const step = Math.min(this.spinAngleRemaining, Math.max(safeDt * 2.2, this.spinAngleRemaining * safeDt * 3.8));
      this.spinAngleRemaining -= step;
      extraSpin = Math.PI * 2 - this.spinAngleRemaining;
    }

    // 情绪姿态目标值
    let targetHeadYaw = input.pointerX * 0.34;
    let targetHeadPitch = -input.pointerY * 0.22;
    let targetHeadRoll = input.pointerX * -0.14;
    let targetBodyTurn = 0;
    let earFlop = 0;
    let tailFreq = 4.2;
    let tailAmp = 0.14;
    let breathAmp = 0.022;
    let breathFreq = bpmHz * 0.55;
    let shiver = 0;

    if (input.mood === "happy") {
      targetHeadRoll += Math.sin(timeSec * 3.8) * 0.09;
      targetHeadPitch += Math.sin(timeSec * 7.6) * 0.03;
      tailFreq = 11.5;
      tailAmp = 0.36;
      earFlop = Math.sin(timeSec * 6.2) * 0.09;
    } else if (input.mood === "tsundere") {
      targetHeadYaw -= 0.16;
      targetHeadRoll += 0.12;
      earFlop = Math.sin(timeSec * 2.8) * 0.04;
      tailFreq = 5.4;
      tailAmp = 0.18;
    } else if (input.mood === "yandere") {
      // 病娇心跳微颤 + 盯死屏幕前倾
      targetHeadYaw = input.pointerX * 0.18;
      targetHeadPitch = 0.11 - input.pointerY * 0.1;
      targetHeadRoll = 0.15;
      const beat = Math.pow(Math.max(0, Math.sin(timeSec * bpmHz * Math.PI * 2)), 6.0);
      shiver = (Math.sin(timeSec * 42.0) * 0.012 + Math.cos(timeSec * 33.0) * 0.008) * (0.4 + beat * 1.4);
      breathAmp = 0.03;
      tailFreq = 3.2;
      tailAmp = 0.07;
    } else if (input.mood === "shy") {
      targetHeadPitch += 0.14;
      targetHeadRoll = Math.sin(timeSec * 2.1) * 0.14;
      targetBodyTurn = Math.sin(timeSec * 1.9) * 0.08;
      earFlop = -0.08;
      tailFreq = 6.8;
      tailAmp = 0.22;
    } else if (input.mood === "pout") {
      targetBodyTurn = -0.42;
      targetHeadYaw -= 0.22;
      targetHeadRoll = -0.1;
      earFlop = -0.12;
      tailFreq = 2.0;
      tailAmp = 0.05;
    } else if (input.mood === "sleepy") {
      // 困倦打盹点头
      const nod = Math.sin(timeSec * 1.35);
      targetHeadPitch = 0.16 + Math.max(0, nod) * 0.15;
      targetHeadRoll = Math.sin(timeSec * 0.72) * 0.11;
      earFlop = -0.1;
      breathFreq = 0.38;
      breathAmp = 0.032;
      tailFreq = 1.1;
      tailAmp = 0.035;
    }

    if (input.isTyping) {
      targetHeadPitch += Math.sin(timeSec * 7.2) * 0.04;
      earFlop += Math.sin(timeSec * 8.4) * 0.04;
    }

    this.headYaw += (targetHeadYaw - this.headYaw) * damp;
    this.headPitch += (targetHeadPitch - this.headPitch) * damp;
    this.headRoll += (targetHeadRoll - this.headRoll) * damp;
    this.bodyTurn += (targetBodyTurn - this.bodyTurn) * (1 - Math.exp(-safeDt * 3.8));

    // 二阶阻尼弹簧（耳/蝴蝶结/尾巴/果冻回弹）
    const sq = this.squashSpring.step(0, safeDt);
    const breathWave = Math.sin(timeSec * breathFreq * Math.PI * 2);
    const sy = Math.max(0.76, Math.min(1.24, this.baseBodyScale + breathWave * breathAmp + sq * 0.11));
    const sxz = 1.0 / Math.sqrt(Math.max(0.55, sy));
    this.bodyPivot.scale.set(sxz, sy, sxz);
    this.bodyPivot.rotation.y = this.bodyTurn + extraSpin + shiver;

    this.headPivot.rotation.set(
      this.headPitch + shiver * 0.6,
      this.headYaw,
      this.headRoll + Math.sin(timeSec * 1.7) * 0.025,
    );

    const earLOffset = this.earLSpring.step(earFlop + Math.sin(timeSec * 2.1) * 0.03, safeDt);
    const earROffset = this.earRSpring.step(-earFlop - Math.sin(timeSec * 2.1 + 0.5) * 0.03, safeDt);
    this.earLPivot.rotation.z = earLOffset;
    this.earRPivot.rotation.z = earROffset;
    this.earLPivot.rotation.x = Math.abs(sq) * 0.14;
    this.earRPivot.rotation.x = Math.abs(sq) * 0.14;

    const bowBounce = this.bowSpring.step(0, safeDt);
    this.bowPivot.rotation.z = Math.sin(timeSec * 2.9) * 0.05 + bowBounce * 0.18;
    this.bowPivot.rotation.x = Math.cos(timeSec * 2.2) * 0.04;

    const tailTarget = Math.sin(timeSec * tailFreq) * tailAmp;
    this.tailPivot.rotation.y = this.tailSpring.step(tailTarget, safeDt);
    this.tailPivot.rotation.x = 0.08 + Math.sin(timeSec * tailFreq * 0.5) * 0.06;

    // 招手小短爪微动
    this.pawFRPivot.rotation.x =
      input.mood === "happy"
        ? -0.28 - Math.sin(timeSec * 8.5) * 0.24
        : input.isTyping
          ? Math.sin(timeSec * 10.5) * 0.12
          : Math.sin(timeSec * 1.6) * 0.03;
    this.pawFLPivot.rotation.x = input.isTyping ? Math.cos(timeSec * 10.5) * 0.1 : Math.sin(timeSec * 1.6 + 1.0) * 0.025;

    // 定时自然眨眼（scale.y 压扁回弹，不穿空！）
    let eyeScaleY = input.mood === "sleepy" ? 0.18 : 1.0;
    if (input.mood !== "sleepy") {
      if (!this.isBlinking) {
        this.blinkTimer -= safeDt;
        if (this.blinkTimer <= 0) {
          this.isBlinking = true;
          this.blinkProgress = 0;
        }
      } else {
        this.blinkProgress += safeDt / 0.14;
        if (this.blinkProgress >= 1.0) {
          this.isBlinking = false;
          this.blinkTimer = 2.4 + Math.random() * 2.9;
        } else {
          const tri = Math.sin(this.blinkProgress * Math.PI);
          eyeScaleY = Math.max(0.08, 1.0 - tri * 0.92);
        }
      }
    }
    this.eyeLPivot.scale.set(1, eyeScaleY, 1);
    this.eyeRPivot.scale.set(1, eyeScaleY, 1);
  }

  dispose(): void {
    if (this.loadedSource) {
      disposeObject3D(this.loadedSource);
      this.loadedSource = null;
    }
  }
}
