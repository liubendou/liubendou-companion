import * as THREE from "three";
import type { AccessoryId, PendantId } from "../accessories";
import type { CompanionLightId, PropSocketId } from "../types";
import type { ManifestPropEntry, PresetManifest } from "./blindBoxRig";
import type { MaterialPalette } from "./materialPresets";
import { disposeObject3D, loadGlbFromBytes, loadGlbFromUrl, normalizeObjectToSocket } from "./propLoader";

const SOCKET_SIZE_BUDGET: Record<PropSocketId, number> = {
  socket_head_top: 0.095,
  socket_eye_bridge: 0.125,
  socket_neck_collar: 0.056,
  socket_hand_r: 0.068,
  socket_orbit_companion: 0.068,
  socket_pedestal: 0.255,
};

const ACCESSORY_FILES: Partial<Record<AccessoryId, { file: string; socket: PropSocketId }>> = {
  daisy: { file: "props/acc_daisy.glb", socket: "socket_head_top" },
  strawberry: { file: "props/acc_strawberry.glb", socket: "socket_head_top" },
  sunglasses: { file: "props/acc_sunglasses.glb", socket: "socket_eye_bridge" },
  demon_horns: { file: "props/acc_demon_horns.glb", socket: "socket_head_top" },
  crown: { file: "props/acc_crown.glb", socket: "socket_head_top" },
};

const PENDANT_FILES: Partial<Record<PendantId, string>> = {
  brass_bell: "props/pendant_brass_bell.glb",
  ribbon_lock: "props/pendant_ribbon_lock.glb",
  crescent_tag: "props/pendant_crescent_tag.glb",
};

const COMPANION_FILES: Partial<Record<CompanionLightId, string>> = {
  star: "props/companion_star.glb",
  cloud: "props/companion_cloud.glb",
};

function makeProceduralPedestal(palette: MaterialPalette): THREE.Group {
  const g = new THREE.Group();
  g.name = "procedural_pedestal_macaron";

  const bottomCookie = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.122, 0.018, 40), palette.creamResin);
  bottomCookie.position.y = 0.009;
  bottomCookie.receiveShadow = true;
  bottomCookie.castShadow = true;
  g.add(bottomCookie);

  const creamFilling = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.012, 40), palette.macaronPink);
  creamFilling.position.y = 0.023;
  creamFilling.receiveShadow = true;
  g.add(creamFilling);

  const topCookie = new THREE.Mesh(new THREE.CylinderGeometry(0.116, 0.119, 0.016, 40), palette.creamResin);
  topCookie.position.y = 0.036;
  topCookie.receiveShadow = true;
  topCookie.castShadow = true;
  g.add(topCookie);

  const goldRing = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.0032, 12, 48), palette.champagneGold);
  goldRing.rotation.x = Math.PI / 2;
  goldRing.position.y = 0.023;
  g.add(goldRing);

  return g;
}

function makeProceduralAccessory(id: AccessoryId, palette: MaterialPalette): THREE.Group | null {
  if (id === "none") return null;
  const g = new THREE.Group();
  g.name = `procedural_acc_${id}`;

  if (id === "daisy") {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.SphereGeometry(0.015, 14, 10), palette.daisyPetal);
      petal.scale.set(0.85, 0.42, 1.35);
      petal.position.set(Math.sin(a) * 0.022, 0.008, Math.cos(a) * 0.022);
      petal.rotation.y = a;
      g.add(petal);
    }
    const center = new THREE.Mesh(new THREE.SphereGeometry(0.013, 14, 10), palette.daisyCenter);
    center.scale.set(1, 0.65, 1);
    center.position.y = 0.01;
    g.add(center);
    g.rotation.set(0.25, -0.2, -0.18);
  } else if (id === "strawberry") {
    const berry = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.048, 18), palette.strawberry);
    berry.rotation.x = Math.PI;
    berry.position.y = 0.02;
    g.add(berry);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.024, 16, 12), palette.strawberry);
    cap.scale.set(1, 0.65, 1);
    cap.position.y = 0.036;
    g.add(cap);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), palette.leafGreen);
      leaf.scale.set(0.75, 0.25, 1.4);
      leaf.position.set(Math.sin(a) * 0.014, 0.048, Math.cos(a) * 0.014);
      leaf.rotation.y = a;
      g.add(leaf);
    }
    g.rotation.z = 0.2;
  } else if (id === "sunglasses") {
    const makeLens = (x: number) => {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0036, 10, 28), palette.champagneGold);
      rim.position.set(x, 0, 0);
      g.add(rim);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.021, 24), palette.jellyLens);
      lens.position.set(x, 0, 0.001);
      g.add(lens);
    };
    makeLens(-0.036);
    makeLens(0.036);
    const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.0026, 0.0026, 0.03, 10), palette.champagneGold);
    bridge.rotation.z = Math.PI / 2;
    bridge.position.set(0, 0.005, 0);
    g.add(bridge);
  } else if (id === "demon_horns") {
    for (const sign of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.048, 16), palette.hornDark);
      horn.position.set(sign * 0.042, 0.016, 0.002);
      horn.rotation.z = -sign * 0.36;
      horn.rotation.x = 0.14;
      g.add(horn);
    }
  } else if (id === "crown") {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.006, 12, 28), palette.champagneGold);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.01;
    g.add(band);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.028, 12), palette.champagneGold);
      spike.position.set(Math.sin(a) * 0.032, 0.025, Math.cos(a) * 0.032);
      g.add(spike);
      const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 10, 8), palette.creamResin);
      pearl.position.set(Math.sin(a) * 0.032, 0.04, Math.cos(a) * 0.032);
      g.add(pearl);
    }
    const gem = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 14, 12), palette.strawberry);
    gem.position.set(0, 0.018, 0.035);
    g.add(gem);
  }

  return g;
}

function makeProceduralPendant(id: PendantId, palette: MaterialPalette): THREE.Group | null {
  if (id === "none") return null;
  const g = new THREE.Group();
  g.name = `procedural_pendant_${id}`;

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.007, 0.002, 8, 16), palette.champagneGold);
  g.add(ring);

  if (id === "brass_bell") {
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.016, 18, 16), palette.champagneGold);
    bell.position.y = -0.02;
    g.add(bell);
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0018, 8, 24), palette.roseGold);
    seam.rotation.x = Math.PI / 2;
    seam.position.y = -0.02;
    g.add(seam);
  } else if (id === "ribbon_lock") {
    const lock = new THREE.Mesh(new THREE.SphereGeometry(0.016, 18, 14), palette.ribbonVelvet);
    lock.scale.set(1.15, 0.95, 0.65);
    lock.position.y = -0.022;
    g.add(lock);
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0022, 8, 18, Math.PI), palette.roseGold);
    shackle.position.y = -0.011;
    g.add(shackle);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.005, 12, 10), palette.emissiveWarmCore);
    glow.position.set(0, -0.022, 0.011);
    g.add(glow);
  } else if (id === "crescent_tag") {
    const moon = new THREE.Mesh(new THREE.TorusGeometry(0.015, 0.0045, 10, 24, Math.PI * 1.4), palette.satinSilver);
    moon.rotation.z = Math.PI * 0.45;
    moon.position.y = -0.022;
    g.add(moon);
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.006, 0), palette.emissiveWarmCore);
    star.position.set(0.005, -0.02, 0.002);
    g.add(star);
  }

  return g;
}

function makeProceduralCompanion(id: CompanionLightId, palette: MaterialPalette): THREE.Group | null {
  if (id === "none") return null;
  const g = new THREE.Group();
  g.name = `procedural_companion_${id}`;

  if (id === "star") {
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.019, 1), palette.emissiveWarmCore);
    core.scale.set(1.0, 1.0, 0.55);
    g.add(core);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.022, 10), palette.champagneGold);
      tip.position.set(Math.sin(a) * 0.022, Math.cos(a) * 0.022, 0);
      tip.rotation.z = -a;
      g.add(tip);
    }
  } else if (id === "cloud") {
    const puffs: Array<[number, number, number, number]> = [
      [0, 0.004, 0, 0.022],
      [-0.019, -0.003, 0, 0.017],
      [0.019, -0.003, 0, 0.017],
      [-0.008, 0.011, 0.005, 0.015],
      [0.01, 0.009, -0.004, 0.014],
    ];
    for (const [x, y, z, r] of puffs) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), palette.cloudShell);
      puff.position.set(x, y, z);
      g.add(puff);
    }
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 10), palette.emissiveWarmCore);
    core.position.set(0, 0.002, 0.006);
    g.add(core);
  }

  return g;
}

export class SocketRegistry {
  private readonly sockets: Record<PropSocketId, THREE.Group>;
  private readonly palette: MaterialPalette;
  private readonly protectedMats: Set<THREE.Material>;
  private readonly mountedObjects = new Map<PropSocketId, THREE.Object3D>();
  private readonly pendingToken = new Map<PropSocketId, number>();
  private readonly companionLight: THREE.PointLight;

  private assetBasePath = "./pets/3d/presets";
  private manifest: PresetManifest = {};
  private currentAccessory: AccessoryId = "none";
  private currentPendant: PendantId = "none";
  private currentCompanion: CompanionLightId = "star";
  private pedestalTopY = 0;

  constructor(sockets: Record<PropSocketId, THREE.Group>, palette: MaterialPalette) {
    this.sockets = sockets;
    this.palette = palette;
    this.protectedMats = new Set<THREE.Material>([
      palette.furBody,
      palette.furEar,
      palette.creamResin,
      palette.macaronPink,
      palette.bowBlue,
      palette.bowCenter,
      palette.eyeBlack,
      palette.noseBlack,
      palette.eyeHighlight,
      palette.blushLeft,
      palette.blushRight,
      palette.blushSolidLeft,
      palette.blushSolidRight,
      palette.strawberry,
      palette.leafGreen,
      palette.daisyPetal,
      palette.daisyCenter,
      palette.hornDark,
      palette.jellyLens,
      palette.champagneGold,
      palette.roseGold,
      palette.satinSilver,
      palette.ribbonVelvet,
      palette.emissiveWarmCore,
      palette.cloudShell,
    ]);

    // 伴生夜灯柔光点光源（暖黄低强度短距离，照亮小狗脸颊与耳朵绒边）
    this.companionLight = new THREE.PointLight(0xffd78e, 0.28, 0.58, 2.0);
    this.companionLight.position.set(0, 0, 0.01);
    this.sockets.socket_orbit_companion.add(this.companionLight);
  }

  configure(assetBasePath: string, manifest: PresetManifest): void {
    this.assetBasePath = assetBasePath.replace(/\/$/, "");
    this.manifest = manifest;
  }

  getPedestalTopY(): number {
    return this.pedestalTopY;
  }

  private bumpToken(socket: PropSocketId): number {
    const next = (this.pendingToken.get(socket) ?? 0) + 1;
    this.pendingToken.set(socket, next);
    return next;
  }

  private clearSocket(socket: PropSocketId): void {
    const existing = this.mountedObjects.get(socket);
    if (existing) {
      this.sockets[socket].remove(existing);
      disposeObject3D(existing, this.protectedMats);
      this.mountedObjects.delete(socket);
    }
  }

  private mountIntoSocket(socket: PropSocketId, obj: THREE.Object3D): void {
    this.clearSocket(socket);
    this.sockets[socket].add(obj);
    this.mountedObjects.set(socket, obj);
  }

  private applySmartMaterials(root: THREE.Object3D, hint: string): void {
    root.traverse((n) => {
      const mesh = n as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = `${mesh.name || ""} ${mesh.parent?.name || ""}`.toLowerCase();
      if (name.includes("glow") || name.includes("core") || name.includes("emissive")) {
        mesh.material = this.palette.emissiveWarmCore;
        mesh.castShadow = false;
      } else if (name.includes("lens")) {
        mesh.material = this.palette.jellyLens;
        mesh.castShadow = false;
      } else if (hint === "strawberry") {
        mesh.material = name.includes("leaf")
          ? this.palette.leafGreen
          : name.includes("seed")
            ? this.palette.daisyCenter
            : this.palette.strawberry;
      } else if (hint === "daisy") {
        mesh.material = name.includes("center") ? this.palette.daisyCenter : this.palette.daisyPetal;
      } else if (hint === "pedestal") {
        mesh.material =
          name.includes("fill") || name.includes("pink")
            ? this.palette.macaronPink
            : name.includes("ring") || name.includes("gold")
              ? this.palette.champagneGold
              : this.palette.creamResin;
      } else if (hint === "crown") {
        mesh.material = name.includes("gem") || name.includes("heart")
          ? this.palette.strawberry
          : this.palette.champagneGold;
      } else if (hint === "sunglasses") {
        mesh.material = this.palette.champagneGold;
      } else if (hint === "cloud") {
        mesh.material = this.palette.cloudShell;
      } else if (hint === "star") {
        mesh.material = this.palette.champagneGold;
      } else if (hint === "demon_horns") {
        mesh.material = this.palette.hornDark;
      } else if (hint === "ribbon_lock") {
        mesh.material = name.includes("heart") ? this.palette.emissiveWarmCore : this.palette.ribbonVelvet;
      } else if (hint === "crescent_tag") {
        mesh.material = this.palette.satinSilver;
      } else if (hint === "brass_bell") {
        mesh.material = this.palette.champagneGold;
      } else if (name.includes("gem") || name.includes("heart")) {
        mesh.material = this.palette.strawberry;
      } else if (name.includes("leaf")) {
        mesh.material = this.palette.leafGreen;
      } else if (name.includes("bell") || name.includes("ring") || name.includes("frame")) {
        mesh.material = this.palette.champagneGold;
      }
      mesh.receiveShadow = true;
    });
  }

  private getManifestEntry(key: string): ManifestPropEntry | null {
    const entry = this.manifest.props?.[key];
    if (!entry) return null;
    if (typeof entry === "string") return { file: entry };
    return entry;
  }

  private resolvePropUrl(defaultRel: string, key: string): string {
    const entry = this.getManifestEntry(key);
    if (entry?.file && entry.file.length > 0) {
      return `${this.assetBasePath}/${entry.file.replace(/^\.\//, "")}`;
    }
    return `${this.assetBasePath}/${defaultRel}`;
  }

  private applyManifestTransform(obj: THREE.Object3D, entry: ManifestPropEntry | null, socketKey: "headTop" | "hairBow" | "eyesCenter" | "collar" | null): void {
    if (!entry) return;
    if (entry.rotationRad && entry.rotationRad.length === 3) {
      obj.rotation.set(entry.rotationRad[0], entry.rotationRad[1], entry.rotationRad[2]);
    }
    if (typeof entry.scale === "number" && entry.scale > 0) {
      obj.scale.setScalar(entry.scale);
    }
    // manifest 的 offsetM 是相对角色原点（+Y 向上，+Z 朝前）的绝对位置；
    // 换算成相对对应 Socket 基准坐标的微偏移，保证配饰严丝合缝贴合头皮/眼眶/领口！
    if (socketKey && entry.offsetM && entry.offsetM.length === 3) {
      const baseRef = this.manifest.character?.sockets?.[socketKey];
      if (baseRef && baseRef.length === 3) {
        obj.position.set(
          entry.offsetM[0] - baseRef[0],
          entry.offsetM[1] - baseRef[1],
          entry.offsetM[2] - baseRef[2],
        );
      }
    }
  }

  shouldHideDefaultBow(accessory: AccessoryId): boolean {
    if (accessory === "none") return false;
    const entry = this.getManifestEntry(accessory);
    if (entry && typeof entry.hidesDefaultBow === "boolean") {
      return entry.hidesDefaultBow;
    }
    return accessory !== "sunglasses" && accessory !== "demon_horns";
  }

  async loadPedestal(): Promise<number> {
    const socket: PropSocketId = "socket_pedestal";
    const token = this.bumpToken(socket);

    try {
      const entry = this.getManifestEntry("pedestal_macaron");
      const glb = await loadGlbFromUrl(this.resolvePropUrl("props/pedestal_macaron.glb", "pedestal_macaron"));
      if (this.pendingToken.get(socket) !== token) {
        disposeObject3D(glb, this.protectedMats);
        return this.pedestalTopY;
      }
      const size = normalizeObjectToSocket(glb, {
        targetMaxDim: SOCKET_SIZE_BUDGET[socket],
        alignY: "bottom",
      });
      this.applySmartMaterials(glb, "pedestal");
      this.mountIntoSocket(socket, glb);
      this.pedestalTopY =
        typeof entry?.heightM === "number" && entry.heightM > 0 && Math.abs(entry.heightM - size.y) < 0.015
          ? entry.heightM
          : size.y;
    } catch {
      if (this.pendingToken.get(socket) !== token) return this.pedestalTopY;
      const fallback = makeProceduralPedestal(this.palette);
      this.mountIntoSocket(socket, fallback);
      this.pedestalTopY = 0.044;
    }

    return this.pedestalTopY;
  }

  async setAccessory(id: AccessoryId): Promise<void> {
    this.currentAccessory = id;
    const headToken = this.bumpToken("socket_head_top");
    const eyeToken = this.bumpToken("socket_eye_bridge");

    this.clearSocket("socket_head_top");
    this.clearSocket("socket_eye_bridge");

    const spec = ACCESSORY_FILES[id];
    if (!spec) return;

    const myToken = spec.socket === "socket_head_top" ? headToken : eyeToken;
    try {
      const entry = this.getManifestEntry(id);
      const glb = await loadGlbFromUrl(this.resolvePropUrl(spec.file, id));
      if (this.pendingToken.get(spec.socket) !== myToken) {
        disposeObject3D(glb, this.protectedMats);
        return;
      }
      // manifest 已校准的 Sculta 预设保留其原始雕刻锚点（如墨镜 z=0 在鼻梁、花朵/草莓在底部）
      if (entry?.offsetM && entry.offsetM.length === 3) {
        this.applyManifestTransform(
          glb,
          entry,
          entry.socket === "eyesCenter" ? "eyesCenter" : "headTop",
        );
        // 若该头饰参考点在 hairBow，补上 hairBow - headTop 差值
        if (entry.socket === "hairBow" && this.manifest.character?.sockets?.headTop) {
          const ht = this.manifest.character.sockets.headTop;
          glb.position.set(
            entry.offsetM[0] - ht[0],
            entry.offsetM[1] - ht[1],
            entry.offsetM[2] - ht[2],
          );
        }
      } else {
        normalizeObjectToSocket(glb, {
          targetMaxDim: SOCKET_SIZE_BUDGET[spec.socket],
          alignY: spec.socket === "socket_head_top" ? "bottom" : "center",
        });
      }
      this.applySmartMaterials(glb, id);
      this.mountIntoSocket(spec.socket, glb);
    } catch {
      if (this.pendingToken.get(spec.socket) !== myToken) return;
      const fallback = makeProceduralAccessory(id, this.palette);
      if (fallback) {
        this.mountIntoSocket(spec.socket, fallback);
      }
    }
  }

  async setPendant(id: PendantId): Promise<void> {
    this.currentPendant = id;
    const socket: PropSocketId = "socket_neck_collar";
    const token = this.bumpToken(socket);
    this.clearSocket(socket);

    const file = PENDANT_FILES[id];
    if (!file) return;

    try {
      const entry = this.getManifestEntry(id);
      const glb = await loadGlbFromUrl(this.resolvePropUrl(file, id));
      if (this.pendingToken.get(socket) !== token) {
        disposeObject3D(glb, this.protectedMats);
        return;
      }
      if (entry?.offsetM && entry.offsetM.length === 3) {
        this.applyManifestTransform(glb, entry, "collar");
      } else {
        normalizeObjectToSocket(glb, {
          targetMaxDim: SOCKET_SIZE_BUDGET[socket],
          alignY: "top",
        });
      }
      this.applySmartMaterials(glb, id);
      this.mountIntoSocket(socket, glb);
    } catch {
      if (this.pendingToken.get(socket) !== token) return;
      const fallback = makeProceduralPendant(id, this.palette);
      if (fallback) {
        this.mountIntoSocket(socket, fallback);
      }
    }
  }

  async setCompanionLight(id: CompanionLightId): Promise<void> {
    this.currentCompanion = id;
    const socket: PropSocketId = "socket_orbit_companion";
    const token = this.bumpToken(socket);
    this.clearSocket(socket);

    const file = COMPANION_FILES[id];
    this.companionLight.visible = id !== "none";
    if (!file) return;

    try {
      const key = `companion_${id}`;
      const entry = this.getManifestEntry(key);
      const glb = await loadGlbFromUrl(this.resolvePropUrl(file, key));
      if (this.pendingToken.get(socket) !== token) {
        disposeObject3D(glb, this.protectedMats);
        return;
      }
      normalizeObjectToSocket(glb, {
        targetMaxDim: SOCKET_SIZE_BUDGET[socket],
        alignY: "center",
      });
      this.applyManifestTransform(glb, entry, null);
      this.applySmartMaterials(glb, id);
      this.mountIntoSocket(socket, glb);
    } catch {
      if (this.pendingToken.get(socket) !== token) return;
      const fallback = makeProceduralCompanion(id, this.palette);
      if (fallback) {
        this.mountIntoSocket(socket, fallback);
      }
    }
  }

  /**
   * 从 ArrayBuffer 字节流热重载自定义 Sculta .glb 到任意 Socket。
   * 内置 AABB 自动归一化保护，并在替换前彻底 dispose 旧资产。
   */
  async loadCustomPropBytes(socket: PropSocketId, bytes: ArrayBuffer, label?: string): Promise<void> {
    const token = this.bumpToken(socket);
    const glb = await loadGlbFromBytes(bytes, label ?? `${socket}.glb`);
    if (this.pendingToken.get(socket) !== token) {
      disposeObject3D(glb, this.protectedMats);
      return;
    }

    const alignY =
      socket === "socket_pedestal" || socket === "socket_head_top"
        ? "bottom"
        : socket === "socket_neck_collar"
          ? "top"
          : "center";

    const size = normalizeObjectToSocket(glb, {
      targetMaxDim: SOCKET_SIZE_BUDGET[socket],
      alignY,
      forceFit: true,
    });
    glb.traverse((n) => {
      const mesh = n as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    this.mountIntoSocket(socket, glb);

    if (socket === "socket_pedestal") {
      this.pedestalTopY = size.y;
    }
  }

  getAccessory(): AccessoryId {
    return this.currentAccessory;
  }

  getPendant(): PendantId {
    return this.currentPendant;
  }

  getCompanionLight(): CompanionLightId {
    return this.currentCompanion;
  }

  update(timeSec: number, heartRate: number, audioPulse = 0): void {
    // 伴生夜灯沿 ∞ 字轨迹温柔浮游 + 暖黄微呼吸
    if (this.currentCompanion !== "none") {
      const s = this.sockets.socket_orbit_companion;
      const t = timeSec * 0.72;
      s.position.set(
        0.135 + Math.sin(t) * 0.036,
        0.245 + Math.sin(t * 2.0) * 0.022,
        0.03 + Math.cos(t) * 0.028,
      );
      s.rotation.y = Math.sin(timeSec * 0.9) * 0.35;
      s.rotation.z = Math.sin(timeSec * 1.4) * 0.1;

      const breath = 0.24 + 0.08 * Math.sin(timeSec * 2.4) + audioPulse * 0.14;
      this.companionLight.intensity = breath;
    }

    // 项圈垂坠挂件随心率轻微摆动
    if (this.currentPendant !== "none") {
      const p = this.sockets.socket_neck_collar;
      const bpmHz = Math.max(0.85, Math.min(2.6, heartRate / 60));
      p.rotation.z = Math.sin(timeSec * bpmHz * 1.4) * 0.085;
      p.rotation.x = Math.sin(timeSec * bpmHz * 0.7) * 0.04;
    }
  }

  dispose(): void {
    for (const socket of Object.keys(this.sockets) as PropSocketId[]) {
      this.clearSocket(socket);
    }
  }
}
