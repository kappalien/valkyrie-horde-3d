import * as THREE from 'three';
import type { SkillDefinition } from '../characters/types';

const IND_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// 直線軌道箭頭 Shader（LOL Skillshot 風格：發光邊軌 + 流動箭頭能量波 + 箭頭尖端）
const LINE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    // vUv.x: 0..1 寬度, vUv.y: 0(起點) -> 1(終點箭頭)
    float cx = abs(vUv.x - 0.5) * 2.0;

    // 終點箭頭收尖區域 (vUv.y > 0.84)
    float tipT = clamp((vUv.y - 0.84) / 0.16, 0.0, 1.0);
    float maxW = mix(0.82, 0.0, tipT);
    if (cx > maxW && vUv.y > 0.84) discard;

    float rail = smoothstep(0.08, 0.0, abs(cx - 0.78)) * (1.0 - step(0.84, vUv.y));
    float tipBorder = smoothstep(0.09, 0.0, abs(cx - maxW)) * step(0.84, vUv.y);
    float startFade = smoothstep(0.0, 0.08, vUv.y);

    // 流動向前箭頭紋路 >>>
    float chevronCoord = vUv.y * 8.0 - cx * 1.15 - uTime * 3.8;
    float chevron = smoothstep(0.65, 0.95, fract(chevronCoord)) * smoothstep(0.82, 0.25, cx);

    float fill = (1.0 - smoothstep(0.0, maxW, cx)) * 0.22;
    float intensity = (fill + rail * 0.95 + tipBorder * 1.2 + chevron * 0.58) * startFade;
    if (intensity < 0.02) discard;

    gl_FragColor = vec4(uColor * 1.9, clamp(intensity * 0.72, 0.0, 0.85));
  }
`;

// 範圍圓形／自身爆發圈 Shader
const CIRCLE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uDashed;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float angle = atan(p.y, p.x);
    float outerRing = smoothstep(0.045, 0.0, abs(r - 0.95));
    if (uDashed > 0.5) {
      outerRing *= step(0.0, sin(angle * 18.0 + uTime * 2.0));
    }
    float innerWave = smoothstep(0.04, 0.0, abs(r - fract(uTime * 0.75))) * (1.0 - r) * 0.55;
    float fill = (1.0 - r * 0.4) * (uDashed > 0.5 ? 0.04 : 0.17);
    float centerDot = smoothstep(0.1, 0.0, r) * (uDashed > 0.5 ? 0.0 : 0.7);

    float intensity = outerRing * 1.1 + innerWave + fill + centerDot;
    if (intensity < 0.02) discard;

    gl_FragColor = vec4(uColor * 1.85, clamp(intensity * 0.68, 0.0, 0.85));
  }
`;

// 扇形斬擊／散射範圍 Shader
const CONE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uHalfAngle;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0 || r < 0.08) discard;

    // 預設基準方向為 +Y（對應幾何體旋轉後的 +Z 前方）
    float a = abs(atan(p.x, p.y));
    if (a > uHalfAngle) discard;

    float edgeAngle = smoothstep(0.05, 0.0, abs(a - uHalfAngle));
    float outerArc = smoothstep(0.045, 0.0, abs(r - 0.96));
    float wave = smoothstep(0.7, 0.98, fract(r * 4.5 - uTime * 2.6)) * 0.45;
    float fill = (1.0 - r * 0.35) * 0.18;

    float intensity = edgeAngle * 0.95 + outerArc * 1.15 + wave + fill;
    gl_FragColor = vec4(uColor * 1.85, clamp(intensity * 0.68, 0.0, 0.82));
  }
`;

/**
 * LOL / LinearAbiltyCastingThreeJS 風格地面施法指示器
 * 隨當前選中技能即時變換直線箭頭、落點光圈、扇形斬擊區或周身爆發圈。
 */
export class SkillshotIndicator {
  private readonly lineMesh: THREE.Mesh;
  private readonly lineMat: THREE.ShaderMaterial;

  private readonly circleMesh: THREE.Mesh;
  private readonly circleMat: THREE.ShaderMaterial;

  private readonly rangeRingMesh: THREE.Mesh;
  private readonly rangeRingMat: THREE.ShaderMaterial;

  private readonly coneMesh: THREE.Mesh;
  private readonly coneMat: THREE.ShaderMaterial;

  private visible = false;

  constructor(scene: THREE.Scene) {
    // 直線軌道：原點在起點 (0,0)，向 +Z 延伸 1 單位
    const lineGeo = new THREE.PlaneGeometry(1, 1);
    lineGeo.rotateX(-Math.PI / 2);
    lineGeo.translate(0, 0, 0.5);
    this.lineMat = new THREE.ShaderMaterial({
      vertexShader: IND_VERT,
      fragmentShader: LINE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0x38e4ff) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.lineMesh = new THREE.Mesh(lineGeo, this.lineMat);
    this.lineMesh.position.y = 0.085;
    this.lineMesh.visible = false;

    const circleGeo = new THREE.PlaneGeometry(2, 2);
    circleGeo.rotateX(-Math.PI / 2);
    this.circleMat = new THREE.ShaderMaterial({
      vertexShader: IND_VERT,
      fragmentShader: CIRCLE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xff6b35) },
        uDashed: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.circleMesh = new THREE.Mesh(circleGeo, this.circleMat);
    this.circleMesh.position.y = 0.09;
    this.circleMesh.visible = false;

    this.rangeRingMat = new THREE.ShaderMaterial({
      vertexShader: IND_VERT,
      fragmentShader: CIRCLE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xffffff) },
        uDashed: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.rangeRingMesh = new THREE.Mesh(circleGeo, this.rangeRingMat);
    this.rangeRingMesh.position.y = 0.075;
    this.rangeRingMesh.visible = false;

    const coneGeo = new THREE.PlaneGeometry(2, 2);
    coneGeo.rotateX(-Math.PI / 2);
    this.coneMat = new THREE.ShaderMaterial({
      vertexShader: IND_VERT,
      fragmentShader: CONE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uHalfAngle: { value: Math.PI * 0.35 },
        uColor: { value: new THREE.Color(0xff2e63) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.coneMesh = new THREE.Mesh(coneGeo, this.coneMat);
    this.coneMesh.position.y = 0.085;
    this.coneMesh.visible = false;

    scene.add(this.lineMesh, this.circleMesh, this.rangeRingMesh, this.coneMesh);
  }

  public setVisible(v: boolean): void {
    this.visible = v;
    if (!v) {
      this.lineMesh.visible = false;
      this.circleMesh.visible = false;
      this.rangeRingMesh.visible = false;
      this.coneMesh.visible = false;
    }
  }

  public update(
    time: number,
    skill: SkillDefinition | undefined,
    playerPos: THREE.Vector3,
    aimPos: THREE.Vector3,
    aimDir: THREE.Vector3,
    playerYaw: number,
  ): void {
    if (!this.visible || !skill?.targeting) {
      this.lineMesh.visible = false;
      this.circleMesh.visible = false;
      this.rangeRingMesh.visible = false;
      this.coneMesh.visible = false;
      return;
    }

    const hint = skill.targeting;
    this.lineMesh.visible = false;
    this.circleMesh.visible = false;
    this.rangeRingMesh.visible = false;
    this.coneMesh.visible = false;

    if (hint.shape === 'line') {
      this.lineMat.uniforms.uTime.value = time;
      this.lineMat.uniforms.uColor.value.setHex(skill.colorHex);
      this.lineMesh.position.set(playerPos.x, 0.085, playerPos.z);
      this.lineMesh.rotation.y = playerYaw;
      this.lineMesh.scale.set(hint.width ?? 2.4, 1, hint.range);
      this.lineMesh.visible = true;
    } else if (hint.shape === 'circle') {
      const target = aimPos.clone();
      if (target.distanceTo(playerPos) > hint.range) {
        target.copy(playerPos).addScaledVector(aimDir, hint.range);
      }
      this.circleMat.uniforms.uTime.value = time;
      this.circleMat.uniforms.uColor.value.setHex(skill.colorHex);
      this.circleMesh.position.set(target.x, 0.09, target.z);
      this.circleMesh.scale.setScalar(hint.radius ?? 6.5);
      this.circleMesh.visible = true;

      this.rangeRingMat.uniforms.uTime.value = time;
      this.rangeRingMat.uniforms.uColor.value.setHex(skill.colorHex);
      this.rangeRingMesh.position.set(playerPos.x, 0.075, playerPos.z);
      this.rangeRingMesh.scale.setScalar(hint.range);
      this.rangeRingMesh.visible = true;
    } else if (hint.shape === 'cone') {
      this.coneMat.uniforms.uTime.value = time;
      this.coneMat.uniforms.uHalfAngle.value = (hint.angleRad ?? Math.PI * 0.5) * 0.5;
      this.coneMat.uniforms.uColor.value.setHex(skill.colorHex);
      this.coneMesh.position.set(playerPos.x, 0.085, playerPos.z);
      // PlaneGeometry +UV.y 旋轉 -PI/2 後指向 -Z，需再轉 PI 與 +Z 對齊
      this.coneMesh.rotation.y = playerYaw + Math.PI;
      this.coneMesh.scale.setScalar(hint.range);
      this.coneMesh.visible = true;
    } else if (hint.shape === 'self') {
      this.circleMat.uniforms.uTime.value = time;
      this.circleMat.uniforms.uColor.value.setHex(skill.colorHex);
      this.circleMesh.position.set(playerPos.x, 0.085, playerPos.z);
      this.circleMesh.scale.setScalar(hint.radius ?? hint.range);
      this.circleMesh.visible = true;
    }
  }
}
