import * as THREE from 'three';

const COMMON_NOISE_GLSL = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 4; i++) {
      v += amp * vnoise(p);
      p = p * 2.07 + vec2(17.1, 31.7);
      amp *= 0.5;
    }
    return v;
  }

  // Voronoi 邊界距離：用於生成極度逼真的熔岩龜裂／冰裂／電灼裂紋
  float voronoiCrack(vec2 x) {
    vec2 n = floor(x);
    vec2 f = fract(x);
    float md = 8.0;
    float md2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = vec2(hash21(n + g), hash21(n + g + vec2(19.7, 73.1)));
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < md) {
          md2 = md;
          md = d;
        } else if (d < md2) {
          md2 = d;
        }
      }
    }
    return sqrt(md2) - sqrt(md);
  }
`;

const DECAL_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * 參考 LinearAbiltyCastingThreeJS 的純程序化地面裂縫與焦痕著色器
 * uMode:
 *  0.0 = Molten Fissure（Cinder Fall 熔岩龜裂：先熾白爆閃再冷卻為紅焰裂紋）
 *  1.0 = Electric Scorch（Storm Lance 放射狀電弧焦痕與電離脈動）
 *  2.0 = Frost/Crystal Fracture（Frost Lance 銳利冰晶放射裂縫）
 *  3.0 = Beam / Slash Scorch（沿直線延伸的熾熱灼燒溝痕）
 */
const DECAL_FRAG = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uMode;
  uniform vec3 uColorHot;
  uniform vec3 uColorCool;
  varying vec2 vUv;

  ${COMMON_NOISE_GLSL}

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);

    // 生命週期：快速炸開 (0..0.1) -> 緩慢冷卻熄滅 (0.1..1.0)
    float appear = smoothstep(0.0, 0.08, uProgress);
    float cool = 1.0 - smoothstep(0.22, 1.0, uProgress);

    if (uMode > 2.5) {
      // Mode 3: 線性雷射／劍氣灼燒軌道
      float along = smoothstep(0.0, 0.07, vUv.y) * (1.0 - smoothstep(0.93, 1.0, vUv.y));
      float centerDist = abs(vUv.x - 0.5) * 2.0;
      float n = fbm(vec2(vUv.x * 6.0, vUv.y * 18.0 - uTime * 2.0));
      float cracks = 1.0 - smoothstep(0.02, 0.14, voronoiCrack(vec2(vUv.x * 4.5, vUv.y * 20.0)));
      float coreLine = smoothstep(0.75, 0.0, centerDist + (n - 0.5) * 0.45);
      float intensity = (coreLine * 0.85 + cracks * coreLine * 1.4) * along * appear * cool;
      if (intensity < 0.02) discard;
      vec3 col = mix(uColorCool * 1.8, uColorHot * 3.4, clamp(coreLine * cool + cracks * 0.4, 0.0, 1.0));
      gl_FragColor = vec4(col, clamp(intensity, 0.0, 1.0));
      return;
    }

    if (r > 1.0) discard;
    float radialMask = smoothstep(1.0, 0.18, r);
    float angle = atan(p.y, p.x);

    float pattern = 0.0;
    if (uMode < 0.5) {
      // Mode 0: Cinder Fall 熔岩龜裂
      float warp = fbm(p * 3.2) * 0.45;
      float vEdge = voronoiCrack(p * 4.2 + warp);
      float crack = 1.0 - smoothstep(0.015, 0.13 * (0.4 + 0.6 * cool), vEdge);
      float magmaCore = exp(-r * 2.8) * (0.55 + 0.45 * fbm(p * 5.0 - uTime * 1.5));
      pattern = (crack * 1.45 + magmaCore) * radialMask;
    } else if (uMode < 1.5) {
      // Mode 1: Storm Lance 放射電灼紋
      float spokes = pow(abs(sin(angle * 7.0 + fbm(p * 6.0) * 3.5)), 6.0);
      float crack = 1.0 - smoothstep(0.01, 0.09, voronoiCrack(p * 5.5));
      float flicker = 0.65 + 0.35 * sin(uTime * 36.0 + r * 12.0);
      pattern = (spokes * 1.2 + crack * 0.9 + exp(-r * 3.6)) * radialMask * flicker;
    } else {
      // Mode 2: Frost Lance 冰晶裂紋
      float shards = pow(abs(cos(angle * 6.0 + fbm(p * 4.0) * 1.8)), 5.0);
      float crack = 1.0 - smoothstep(0.01, 0.11, voronoiCrack(p * 5.0));
      float ring = smoothstep(0.08, 0.0, abs(r - 0.72)) * 0.6;
      pattern = (shards * 1.15 + crack * 1.25 + ring) * radialMask;
    }

    float alpha = clamp(pattern * appear * cool, 0.0, 1.0);
    if (alpha < 0.02) discard;

    float heat = clamp(pattern * cool * 1.15, 0.0, 1.0);
    vec3 col = mix(uColorCool * 1.6, uColorHot * 3.5, heat);
    gl_FragColor = vec4(col, alpha);
  }
`;

export type GroundDecalMode = 'molten' | 'electric' | 'frost' | 'scorchLine';

const MODE_MAP: Record<GroundDecalMode, number> = {
  molten: 0,
  electric: 1,
  frost: 2,
  scorchLine: 3,
};

export function createGroundDecalMaterial(
  mode: GroundDecalMode,
  hotColorHex: number,
  coolColorHex: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: DECAL_VERT,
    fragmentShader: DECAL_FRAG,
    uniforms: {
      uProgress: { value: 0 },
      uTime: { value: 0 },
      uMode: { value: MODE_MAP[mode] },
      uColorHot: { value: new THREE.Color(hotColorHex) },
      uColorCool: { value: new THREE.Color(coolColorHex) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * 體積螺旋能量外殼 Shader（Nova Beam 外層扭曲電漿殼 & 燃燒隕石火球）
 */
const VOLUMETRIC_SHELL_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uDisplace;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec3 pos = position;
    if (uDisplace > 0.001) {
      float wave = sin(pos.y * 5.5 - uTime * 22.0 + pos.x * 4.0) * cos(pos.z * 4.5 + uTime * 16.0);
      pos += normal * wave * uDisplace;
    }
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const VOLUMETRIC_SHELL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColorInner;
  uniform vec3 uColorOuter;
  uniform float uScrollSpeed;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  ${COMMON_NOISE_GLSL}

  void main() {
    float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.1);
    // 雙螺旋流動能量紋
    vec2 spiralUv = vec2(vUv.x * 4.0 + vUv.y * 6.0, vUv.y * 10.0 - uTime * uScrollSpeed);
    float n1 = fbm(spiralUv);
    float n2 = fbm(vec2(vUv.x * 6.0 - vUv.y * 4.0, vUv.y * 14.0 - uTime * uScrollSpeed * 1.4));
    float energy = smoothstep(0.28, 0.86, n1 * 0.6 + n2 * 0.55);

    float endFade = smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));
    float alpha = (energy * 0.72 + fresnel * 0.9) * endFade * uOpacity;
    if (alpha < 0.02) discard;

    vec3 col = mix(uColorOuter * 2.2, uColorInner * 3.6, clamp(fresnel * 0.7 + energy * 0.5, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

export function createVolumetricShellMaterial(params: {
  colorInner: number;
  colorOuter: number;
  scrollSpeed?: number;
  displace?: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VOLUMETRIC_SHELL_VERT,
    fragmentShader: VOLUMETRIC_SHELL_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uColorInner: { value: new THREE.Color(params.colorInner) },
      uColorOuter: { value: new THREE.Color(params.colorOuter) },
      uScrollSpeed: { value: params.scrollSpeed ?? 16.0 },
      uDisplace: { value: params.displace ?? 0.08 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Fresnel 發光晶刺 Shader（Frost Lance 破土冰晶／翡翠晶柱／猩紅刀晶）
 */
const CRYSTAL_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying float vHeight;
  void main() {
    vHeight = clamp(position.y / 2.2, 0.0, 1.0);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CRYSTAL_FRAG = /* glsl */ `
  uniform vec3 uColorBase;
  uniform vec3 uColorRim;
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying float vHeight;

  void main() {
    float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.2);
    vec3 col = mix(uColorBase * 1.4, uColorRim * 3.2, clamp(fresnel * 0.85 + vHeight * 0.55, 0.0, 1.0));
    gl_FragColor = vec4(col, uOpacity * (0.68 + fresnel * 0.32));
  }
`;

export function createCrystalShardMaterial(baseHex: number, rimHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: CRYSTAL_VERT,
    fragmentShader: CRYSTAL_FRAG,
    uniforms: {
      uColorBase: { value: new THREE.Color(baseHex) },
      uColorRim: { value: new THREE.Color(rimHex) },
      uOpacity: { value: 1.0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * 【LinearAbilityExtThreeJS — Electrical Sphere】
 * 暗黑拋光電離球：深邃反射核心 + Fresnel 電離光暈 + 表面 Voronoi 流動電網放電
 */
const ELEC_SPHERE_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  void main() {
    vUv = uv;
    vLocalPos = position;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const ELEC_SPHERE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uArcColor;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  ${COMMON_NOISE_GLSL}

  void main() {
    float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.6);
    vec2 sp = vec2(atan(vLocalPos.z, vLocalPos.x) * 1.4, vLocalPos.y * 2.2);
    float warp = fbm(sp * 2.5 + vec2(uTime * 1.6, -uTime * 1.2));
    float arcNet = 1.0 - smoothstep(0.015, 0.085, voronoiCrack(sp * 3.2 + warp * 1.4 + uTime * 0.9));
    float flicker = 0.72 + 0.28 * sin(uTime * 34.0 + vLocalPos.y * 8.0);

    vec3 darkCore = vec3(0.03, 0.05, 0.11);
    vec3 electric = uArcColor * (fresnel * 2.8 + arcNet * 3.8 * flicker);
    vec3 col = darkCore + electric + vec3(1.8, 2.2, 2.6) * pow(arcNet, 3.0) * flicker;
    gl_FragColor = vec4(col, uOpacity);
  }
`;

export function createElectricalSphereMaterial(arcColorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: ELEC_SPHERE_VERT,
    fragmentShader: ELEC_SPHERE_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uArcColor: { value: new THREE.Color(arcColorHex) },
    },
    transparent: true,
  });
}

/**
 * 【LinearAbilityExtThreeJS — Kraken Crown】
 * GPU Vertex Shader 波浪扭動觸手／靈藤著色器（完全在 GPU 計算曲線行進波，零 CPU 負擔）
 */
const TENTACLE_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uErupt;
  uniform float uPhase;
  varying float vHeight;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vec3 pos = position;
    // position.y 範圍為 0..5.2
    float h = clamp(pos.y / 5.2, 0.0, 1.0);
    vHeight = h;

    // 隨高度增加的有機行進波與外彎弧度
    float wave1 = sin(h * 5.2 - uTime * 7.5 + uPhase) * 0.95 * h * h;
    float wave2 = cos(h * 3.8 - uTime * 5.2 + uPhase * 1.7) * 0.65 * h;
    float outwardBend = h * h * 1.35;

    pos.x += wave1 + outwardBend;
    pos.z += wave2;
    pos.y *= uErupt;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const TENTACLE_FRAG = /* glsl */ `
  uniform vec3 uColorBase;
  uniform vec3 uColorTip;
  uniform float uOpacity;
  uniform float uTime;
  varying float vHeight;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.0);
    float pulse = 0.5 + 0.5 * sin(vHeight * 14.0 - uTime * 12.0);
    vec3 col = mix(uColorBase * 1.15, uColorTip * 3.0, clamp(vHeight * 0.75 + fresnel * 0.65 + pulse * 0.2, 0.0, 1.0));
    gl_FragColor = vec4(col, uOpacity * (0.78 + fresnel * 0.22));
  }
`;

export function createTentacleMaterial(
  baseHex: number,
  tipHex: number,
  phase: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: TENTACLE_VERT,
    fragmentShader: TENTACLE_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uErupt: { value: 0 },
      uPhase: { value: phase },
      uColorBase: { value: new THREE.Color(baseHex) },
      uColorTip: { value: new THREE.Color(tipHex) },
      uOpacity: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

