import * as THREE from 'three';

const CIRCLE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CIRCLE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColor;
  uniform vec3 uColorSecondary;
  varying vec2 vUv;

  #define PI 3.14159265359

  mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
  }

  float sdEquilateralTriangle(vec2 p, float r) {
    const float k = sqrt(3.0);
    p.x = abs(p.x) - r;
    p.y = p.y + r / k;
    if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0;
    p.x -= clamp(p.x, -2.0 * r, 0.0);
    return -length(p) * sign(p.y);
  }

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float angle = atan(p.y, p.x);

    // 外環與內環
    float outerRing = smoothstep(0.032, 0.0, abs(r - 0.92));
    float outerRing2 = smoothstep(0.018, 0.0, abs(r - 0.80));
    float innerRing = smoothstep(0.024, 0.0, abs(r - 0.48));

    // 旋轉符文齒輪刻度
    float runeTicks = smoothstep(0.55, 0.88, sin(angle * 24.0 + uTime * 3.0))
                    * smoothstep(0.79, 0.82, r) * (1.0 - smoothstep(0.90, 0.93, r));

    // 正反雙重六芒星魔法陣
    vec2 p1 = rot(uTime * 1.1) * p;
    vec2 p2 = rot(-uTime * 1.1 + PI) * p;
    float tri1 = smoothstep(0.022, 0.0, abs(sdEquilateralTriangle(p1, 0.62)));
    float tri2 = smoothstep(0.022, 0.0, abs(sdEquilateralTriangle(p2, 0.62)));
    float star = max(tri1, tri2);

    // 中心能量波紋
    float pulse = (0.5 + 0.5 * sin(r * 18.0 - uTime * 7.0)) * (1.0 - r) * 0.45;
    float coreGlow = exp(-r * 3.2) * 0.85;

    float intensity = outerRing * 1.4 + outerRing2 * 0.9 + innerRing * 1.1 + runeTicks * 1.1 + star * 1.25 + pulse + coreGlow;
    float alpha = clamp(intensity, 0.0, 1.0) * uOpacity;
    if (alpha < 0.015) discard;

    vec3 col = mix(uColor * 1.9, uColorSecondary * 2.8, clamp(star + outerRing + coreGlow, 0.0, 1.0));
    gl_FragColor = vec4(col, alpha);
  }
`;

const BEAM_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BEAM_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    // 沿著光束方向高速流動的能量條紋
    float wave = 0.5 + 0.5 * sin(vUv.y * 28.0 - uTime * 34.0 + sin(vUv.x * 12.0) * 1.4);
    float edgeFade = sin(vUv.x * 3.14159265);
    float endFade = smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));
    float core = pow(edgeFade, 2.2);

    vec3 col = mix(uColor * 2.4, vec3(2.8, 2.9, 3.2), core * (0.65 + 0.35 * wave));
    float alpha = (0.45 + 0.55 * wave) * edgeFade * endFade * uOpacity;
    if (alpha < 0.02) discard;

    gl_FragColor = vec4(col, alpha);
  }
`;

export function createMagicCircleMaterial(
  colorHex: number,
  secondaryHex = 0xffffff,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: CIRCLE_VERTEX_SHADER,
    fragmentShader: CIRCLE_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uColor: { value: new THREE.Color(colorHex) },
      uColorSecondary: { value: new THREE.Color(secondaryHex) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

export function createBeamMaterial(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: BEAM_VERTEX_SHADER,
    fragmentShader: BEAM_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uColor: { value: new THREE.Color(colorHex) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}
