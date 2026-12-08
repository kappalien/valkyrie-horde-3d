import * as THREE from 'three';

const SLASH_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * 強化版 FBM 電漿烈焰彎月刀光著色器
 * 結合多層 FBM 流動噪點、白熱銳利刃口與尾跡溶解火花，大幅增強斬擊張力。
 */
const SLASH_FRAGMENT_SHADER = /* glsl */ `
  uniform float uProgress;
  uniform vec3 uColorCore;
  uniform vec3 uColorEdge;
  uniform float uDirection;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 3; i++) {
      v += amp * noise(p);
      p = p * 2.1 + vec2(11.3, 5.7);
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    float arc = uDirection > 0.0 ? vUv.x : (1.0 - vUv.x);

    float head = uProgress * 1.48;
    float tail = max(0.0, head - 0.92);
    float sweepMask = smoothstep(tail, tail + 0.34, arc) * (1.0 - smoothstep(head - 0.1, head, arc));

    float n = fbm(vec2(arc * 9.0 - uProgress * 8.5, vUv.y * 6.0));
    float nFine = noise(vec2(arc * 24.0 - uProgress * 14.0, vUv.y * 12.0));
    float bladeEdge = smoothstep(0.08, 0.78, vUv.y) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
    float plasma = smoothstep(0.22, 0.85, n * 0.65 + bladeEdge * 0.88);
    float sparks = smoothstep(0.76, 0.95, nFine) * (1.0 - vUv.y * 0.4);

    float fadeOut = 1.0 - smoothstep(0.55, 1.0, uProgress);
    float alpha = sweepMask * (bladeEdge * plasma + sparks * 0.55) * fadeOut;

    if (alpha < 0.02) discard;

    float coreMix = smoothstep(0.56, 0.93, vUv.y) * smoothstep(0.35, 0.85, plasma) + sparks * 0.4;
    vec3 color = mix(uColorEdge * 2.4, uColorCore * 4.2, clamp(coreMix, 0.0, 1.0));

    gl_FragColor = vec4(color, clamp(alpha * 1.3, 0.0, 1.0));
  }
`;

export function createSlashArcGeometry(
  innerRadius: number,
  outerRadius: number,
  arcAngle: number,
  segments = 40,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const halfAngle = arcAngle * 0.5;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const angle = -halfAngle + t * arcAngle;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    const taper = Math.sin(t * Math.PI);
    const rIn = THREE.MathUtils.lerp(outerRadius * 0.88, innerRadius, taper);
    const rOut = outerRadius;

    positions.push(cos * rIn, 0, sin * rIn);
    uvs.push(t, 0);

    positions.push(cos * rOut, 0, sin * rOut);
    uvs.push(t, 1);

    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createSlashMaterial(
  colorCoreHex: number,
  colorEdgeHex: number,
  direction = 1,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SLASH_VERTEX_SHADER,
    fragmentShader: SLASH_FRAGMENT_SHADER,
    uniforms: {
      uProgress: { value: 0 },
      uColorCore: { value: new THREE.Color(colorCoreHex) },
      uColorEdge: { value: new THREE.Color(colorEdgeHex) },
      uDirection: { value: direction },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}
