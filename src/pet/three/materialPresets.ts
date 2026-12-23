import * as THREE from "three";

export interface SssUniformBundle {
  uSssColor: { value: THREE.Color };
  uRimColor: { value: THREE.Color };
  uSssStrength: { value: number };
  uRimStrength: { value: number };
  uBacklightDir: { value: THREE.Vector3 };
}

export interface MaterialPalette {
  furBody: THREE.MeshPhysicalMaterial;
  furEar: THREE.MeshPhysicalMaterial;
  creamResin: THREE.MeshPhysicalMaterial;
  macaronPink: THREE.MeshPhysicalMaterial;
  bowBlue: THREE.MeshPhysicalMaterial;
  bowCenter: THREE.MeshPhysicalMaterial;
  eyeBlack: THREE.MeshPhysicalMaterial;
  noseBlack: THREE.MeshPhysicalMaterial;
  eyeHighlight: THREE.MeshBasicMaterial;
  blushLeft: THREE.MeshStandardMaterial;
  blushRight: THREE.MeshStandardMaterial;
  blushSolidLeft: THREE.MeshPhysicalMaterial;
  blushSolidRight: THREE.MeshPhysicalMaterial;
  strawberry: THREE.MeshPhysicalMaterial;
  leafGreen: THREE.MeshPhysicalMaterial;
  daisyPetal: THREE.MeshPhysicalMaterial;
  daisyCenter: THREE.MeshPhysicalMaterial;
  hornDark: THREE.MeshPhysicalMaterial;
  jellyLens: THREE.MeshPhysicalMaterial;
  champagneGold: THREE.MeshPhysicalMaterial;
  roseGold: THREE.MeshPhysicalMaterial;
  satinSilver: THREE.MeshPhysicalMaterial;
  ribbonVelvet: THREE.MeshPhysicalMaterial;
  emissiveWarmCore: THREE.MeshStandardMaterial;
  cloudShell: THREE.MeshPhysicalMaterial;
  sssUniforms: SssUniformBundle[];
  setBlushOpacity(opacity: number, tintHex?: number): void;
  setFurMoodTint(sssHex: number, rimHex: number, sssStrength: number, rimStrength: number): void;
  dispose(): void;
}

export interface StudioEnvBundle {
  readonly texture: THREE.Texture;
  dispose(): void;
}

/**
 * 程序化柔光箱棚拍环境（零外部 HDR 文件）：
 * 3 面暖奶油 / 浅粉蓝柔光灯板 + 暖桃底反光，让黑豆眼与糖果清漆自带双高光 Catchlight。
 */
export function createStudioSoftboxEnv(renderer: THREE.WebGLRenderer): StudioEnvBundle {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const disposables: Array<{ dispose(): void }> = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // 柔雾粉奶背景穹顶
  const domeGeo = trackGeo(new THREE.SphereGeometry(12, 24, 16));
  const domeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.58, 0.50, 0.48),
      side: THREE.BackSide,
    }),
  );
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // 主灯柔光箱（左上偏前暖奶油白 -> 黑豆眼主高光点）
  const keyPanelGeo = trackGeo(new THREE.PlaneGeometry(4.2, 3.2));
  const keyPanelMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(3.2, 2.95, 2.6),
      side: THREE.DoubleSide,
    }),
  );
  const keyPanel = new THREE.Mesh(keyPanelGeo, keyPanelMat);
  keyPanel.position.set(-2.9, 3.4, 3.8);
  keyPanel.lookAt(0, 0, 0);
  envScene.add(keyPanel);

  // 辅灯柔光箱（右上偏前马卡龙粉蓝 -> 第二颗灵动 Catchlight）
  const fillPanelGeo = trackGeo(new THREE.PlaneGeometry(3.0, 2.2));
  const fillPanelMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.7, 1.95, 2.35),
      side: THREE.DoubleSide,
    }),
  );
  const fillPanel = new THREE.Mesh(fillPanelGeo, fillPanelMat);
  fillPanel.position.set(3.4, 2.3, 3.0);
  fillPanel.lookAt(0, 0, 0);
  envScene.add(fillPanel);

  // 逆光轮廓光条（后上方奶油蜜桃，勾亮毛绒耳朵边缘）
  const rimPanelGeo = trackGeo(new THREE.PlaneGeometry(6.5, 1.6));
  const rimPanelMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 1.9, 1.75),
      side: THREE.DoubleSide,
    }),
  );
  const rimPanel = new THREE.Mesh(rimPanelGeo, rimPanelMat);
  rimPanel.position.set(0.4, 3.1, -4.2);
  rimPanel.lookAt(0, 0, 0);
  envScene.add(rimPanel);

  // 底部暖桃色漫反光板（消除下巴死黑阴影）
  const bounceGeo = trackGeo(new THREE.PlaneGeometry(9.0, 9.0));
  const bounceMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.25, 0.96, 0.84),
      side: THREE.DoubleSide,
    }),
  );
  const bounce = new THREE.Mesh(bounceGeo, bounceMat);
  bounce.position.set(0, -3.5, 0);
  bounce.rotation.x = -Math.PI / 2;
  envScene.add(bounce);

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  for (const item of disposables) {
    item.dispose();
  }

  return {
    texture: rt.texture,
    dispose(): void {
      rt.dispose();
    },
  };
}

/**
 * 程序化 256×256 盲盒哑光树脂 / 植绒微颗粒粗糙度贴图（零外部资源）。
 */
function createMicroRoughnessTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  let seed = 0x51a7c3f1;
  const nextRand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  for (let i = 0; i < size * size; i++) {
    const n = nextRand();
    const grain = 212 + Math.floor((n - 0.5) * 34);
    const v = Math.max(185, Math.min(248, grain));
    const p = i * 4;
    data[p] = v;
    data[p + 1] = v;
    data[p + 2] = v;
    data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 软萌腮红径向渐变贴图，保证边缘柔羽化、绝无生硬圆片感。
 */
function createSoftBlushTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.04, size / 2, size / 2, size * 0.48);
  grad.addColorStop(0.0, "rgba(255, 255, 255, 0.92)");
  grad.addColorStop(0.45, "rgba(255, 255, 255, 0.58)");
  grad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 注入暖桃色逆光 SSS Wrap Diffuse + 奶油金 Fresnel 绒边 Rim。
 * 保持线性亮度克制（< 1.0），避免把奶白毛发误推过 Bloom 阈值。
 */
function injectFlockedSssRim(
  mat: THREE.MeshPhysicalMaterial,
  uniforms: SssUniformBundle,
  cacheTag: string,
): void {
  mat.customProgramCacheKey = () => `lbd-flocked-sss-${cacheTag}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSssColor = uniforms.uSssColor;
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uSssStrength = uniforms.uSssStrength;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uBacklightDir = uniforms.uBacklightDir;

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      /* glsl */ `
      #include <common>
      uniform vec3 uSssColor;
      uniform vec3 uRimColor;
      uniform float uSssStrength;
      uniform float uRimStrength;
      uniform vec3 uBacklightDir;
      `,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_end>",
      /* glsl */ `
      #include <lights_fragment_end>
      {
        vec3 nView = normalize( normal );
        vec3 vView = normalize( geometryViewDir );
        float ndotv = clamp( dot( nView, vView ), 0.0, 1.0 );
        float fresnelVelvet = pow( 1.0 - ndotv, 2.35 );

        // 暖桃色透光 Wrap Diffuse（模拟耳朵/脸颊绒毛逆光薄透感）
        vec3 backLightV = normalize( ( viewMatrix * vec4( uBacklightDir, 0.0 ) ).xyz );
        float wrap = clamp( ( dot( nView, backLightV ) + 0.58 ) / 1.58, 0.0, 1.0 );
        float rimWrap = fresnelVelvet * ( 0.35 + 0.65 * wrap );

        reflectedLight.directDiffuse += diffuseColor.rgb * uSssColor * ( wrap * uSssStrength * 0.24 );
        reflectedLight.indirectSpecular += uRimColor * ( rimWrap * uRimStrength * 0.32 );
      }
      `,
    );
  };
}

export function createMaterialPalette(options: {
  enableSssWrap: boolean;
  enableMicroRoughness: boolean;
}): MaterialPalette {
  const disposables: Array<{ dispose(): void }> = [];
  const sssUniforms: SssUniformBundle[] = [];

  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const microRoughness = options.enableMicroRoughness ? createMicroRoughnessTexture() : null;
  if (microRoughness) disposables.push(microRoughness);

  const blushTex = createSoftBlushTexture();
  if (blushTex) disposables.push(blushTex);

  const makeFur = (colorHex: number, tag: string, sssScale = 1.0): THREE.MeshPhysicalMaterial => {
    const mat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: colorHex,
        roughness: 0.9,
        metalness: 0.0,
        sheen: 1.0,
        sheenRoughness: 0.62,
        sheenColor: new THREE.Color(0xffe6d8),
        roughnessMap: microRoughness ?? undefined,
        envMapIntensity: 0.62,
      }),
    );
    if (options.enableSssWrap) {
      const bundle: SssUniformBundle = {
        uSssColor: { value: new THREE.Color(0xffbfa8) },
        uRimColor: { value: new THREE.Color(0xfff0d6) },
        uSssStrength: { value: 0.54 * sssScale },
        uRimStrength: { value: 0.52 * sssScale },
        uBacklightDir: { value: new THREE.Vector3(-0.32, 0.52, -0.78).normalize() },
      };
      sssUniforms.push(bundle);
      injectFlockedSssRim(mat, bundle, tag);
    }
    return mat;
  };

  const furBody = makeFur(0xfffaf4, "body", 0.92);
  const furEar = makeFur(0xfff4eb, "ear", 1.25);

  const creamResin = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xfff5e9,
      roughness: 0.68,
      metalness: 0.0,
      clearcoat: 0.14,
      clearcoatRoughness: 0.48,
      roughnessMap: microRoughness ?? undefined,
      envMapIntensity: 0.9,
    }),
  );

  const macaronPink = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffbfd0,
      roughness: 0.62,
      metalness: 0.0,
      sheen: 0.45,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(0xffe8ef),
      envMapIntensity: 0.88,
    }),
  );

  const bowBlue = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x9cd3ff,
      roughness: 0.52,
      metalness: 0.0,
      sheen: 0.85,
      sheenRoughness: 0.45,
      sheenColor: new THREE.Color(0xdcf1ff),
      clearcoat: 0.22,
      clearcoatRoughness: 0.35,
      envMapIntensity: 1.0,
    }),
  );

  const bowCenter = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x76b8f5,
      roughness: 0.42,
      metalness: 0.0,
      clearcoat: 0.45,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.15,
    }),
  );

  const eyeBlack = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1b1114,
      roughness: 0.05,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.7,
    }),
  );

  const noseBlack = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x26171d,
      roughness: 0.12,
      metalness: 0.0,
      clearcoat: 0.92,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.35,
    }),
  );

  const eyeHighlight = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.98, 0.98, 1.0),
      toneMapped: false,
    }),
  );

  const createBlush = (): THREE.MeshStandardMaterial =>
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff85a6,
        map: blushTex ?? undefined,
        transparent: true,
        opacity: 0.68,
        roughness: 0.92,
        metalness: 0.0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );

  // Sculta 3D 立体腮红网格专用材质：无径向渐隐 UV 贴图，呈现饱满软萌蜜桃粉
  const createSolidBlush = (): THREE.MeshPhysicalMaterial =>
    trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xff8fa6,
        roughness: 0.85,
        metalness: 0.0,
        sheen: 0.6,
        sheenRoughness: 0.72,
        sheenColor: new THREE.Color(0xffd6e2),
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );

  const blushLeft = createBlush();
  const blushRight = createBlush();
  const blushSolidLeft = createSolidBlush();
  const blushSolidRight = createSolidBlush();

  const strawberry = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xff5a7f,
      roughness: 0.18,
      metalness: 0.0,
      clearcoat: 0.95,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.25,
    }),
  );

  const leafGreen = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x72d182,
      roughness: 0.56,
      metalness: 0.0,
      sheen: 0.35,
      sheenColor: new THREE.Color(0xcff7d4),
      envMapIntensity: 0.9,
    }),
  );

  const daisyPetal = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xfffdf6,
      roughness: 0.62,
      metalness: 0.0,
      sheen: 0.65,
      sheenColor: new THREE.Color(0xfff4d9),
      envMapIntensity: 0.9,
    }),
  );

  const daisyCenter = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffd15c,
      roughness: 0.45,
      metalness: 0.0,
      clearcoat: 0.25,
      clearcoatRoughness: 0.4,
    }),
  );

  const hornDark = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x4e1328,
      roughness: 0.24,
      metalness: 0.12,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      emissive: new THREE.Color(0x520b24),
      emissiveIntensity: 0.35,
      envMapIntensity: 1.25,
    }),
  );

  // 伪果冻半透明墨镜镜片（刻意不开 transmission，避免额外全场景渲染 Pass 吃显存）
  const jellyLens = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x8f4e68,
      transparent: true,
      opacity: 0.56,
      roughness: 0.06,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      depthWrite: false,
      envMapIntensity: 1.65,
    }),
  );

  const champagneGold = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xf1ca84,
      metalness: 0.86,
      roughness: 0.24,
      envMapIntensity: 1.38,
    }),
  );

  const roseGold = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xefa7a2,
      metalness: 0.84,
      roughness: 0.24,
      envMapIntensity: 1.35,
    }),
  );

  const satinSilver = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe6edf5,
      metalness: 0.9,
      roughness: 0.2,
      envMapIntensity: 1.4,
    }),
  );

  const ribbonVelvet = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xc21e4a,
      roughness: 0.72,
      metalness: 0.0,
      sheen: 1.0,
      sheenRoughness: 0.45,
      sheenColor: new THREE.Color(0xff80a0),
      emissive: new THREE.Color(0x4a0718),
      emissiveIntensity: 0.32,
    }),
  );

  const emissiveWarmCore = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff3cb,
      emissive: new THREE.Color(0xffd27a),
      emissiveIntensity: 1.65,
      roughness: 0.35,
      metalness: 0.0,
      toneMapped: false,
    }),
  );

  const cloudShell = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xfffaf4,
      roughness: 0.86,
      metalness: 0.0,
      sheen: 0.85,
      sheenColor: new THREE.Color(0xffe9c7),
      emissive: new THREE.Color(0xffdfa6),
      emissiveIntensity: 0.22,
    }),
  );

  return {
    furBody,
    furEar,
    creamResin,
    macaronPink,
    bowBlue,
    bowCenter,
    eyeBlack,
    noseBlack,
    eyeHighlight,
    blushLeft,
    blushRight,
    blushSolidLeft,
    blushSolidRight,
    strawberry,
    leafGreen,
    daisyPetal,
    daisyCenter,
    hornDark,
    jellyLens,
    champagneGold,
    roseGold,
    satinSilver,
    ribbonVelvet,
    emissiveWarmCore,
    cloudShell,
    sssUniforms,
    setBlushOpacity(opacity: number, tintHex?: number): void {
      const clamped = Math.max(0.08, Math.min(0.95, opacity));
      blushLeft.opacity = clamped;
      blushRight.opacity = clamped;
      blushSolidLeft.opacity = clamped;
      blushSolidRight.opacity = clamped;
      if (typeof tintHex === "number") {
        blushLeft.color.setHex(tintHex);
        blushRight.color.setHex(tintHex);
        blushSolidLeft.color.setHex(tintHex);
        blushSolidRight.color.setHex(tintHex);
      }
    },
    setFurMoodTint(sssHex: number, rimHex: number, sssStrength: number, rimStrength: number): void {
      for (const b of sssUniforms) {
        b.uSssColor.value.setHex(sssHex);
        b.uRimColor.value.setHex(rimHex);
        b.uSssStrength.value = sssStrength;
        b.uRimStrength.value = rimStrength;
      }
    },
    dispose(): void {
      for (const d of disposables) {
        d.dispose();
      }
      disposables.length = 0;
      sssUniforms.length = 0;
    },
  };
}
