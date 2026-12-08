import * as THREE from 'three';
import {
  createCrystalShardMaterial,
  createElectricalSphereMaterial,
  createGroundDecalMaterial,
  createTentacleMaterial,
  createVolumetricShellMaterial,
  type GroundDecalMode,
} from './AdvancedShaders';
import { createBeamMaterial, createMagicCircleMaterial } from './MagicCircleShader';
import { createSlashArcGeometry, createSlashMaterial } from './SlashShader';

interface ParticleData {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  gravity: number;
  drag: number;
  color: THREE.Color;
}

interface PooledFlashLight {
  light: THREE.PointLight;
  age: number;
  duration: number;
  peakIntensity: number;
  active: boolean;
}

interface TransientEffect {
  update: (dt: number) => boolean;
  dispose: () => void;
}

export interface BurstOptions {
  position: THREE.Vector3;
  color: number;
  count?: number;
  speed?: number;
  upward?: number;
  size?: number;
  life?: number;
  gravity?: number;
  spread?: number;
}

/**
 * 進階 3D 視覺特效管理器（融合 LinearAbiltyCastingThreeJS 全套程序化 VFX 技術）
 * - InstancedMesh 粒子池（最高 3000 顆）
 * - 8 顆物件池複用動態閃光點光源（照亮地面與敵群，零 Shader 重編譯）
 * - Nova Beam 多層體積螺旋雷射炮
 * - Cinder Fall 燃燒火球隕石 + Voronoi 熔岩龜裂貼花
 * - Storm Lance 3D 粗細管狀主雷 + 多道分岔電弧 + 電灼地紋
 * - Frost Lance 推進式破土 Fresnel 晶刺裂縫波
 * - FBM 雙層電漿刀光 + 地面斬裂焦痕
 */
export class VFXManager {
  private readonly maxParticles = 3000;
  private readonly particles: ParticleData[] = [];
  private readonly particleMesh: THREE.InstancedMesh;
  private particleCursor = 0;

  private readonly flashLights: PooledFlashLight[] = [];
  private lightCursor = 0;

  private readonly dummy = new THREE.Object3D();
  private readonly effects: TransientEffect[] = [];

  private readonly planeGeo = new THREE.PlaneGeometry(2, 2);
  private readonly unitQuadGeo = new THREE.PlaneGeometry(1, 1);
  private readonly ringGeo = new THREE.RingGeometry(0.74, 1.0, 40);
  private readonly meteorCoreGeo = new THREE.DodecahedronGeometry(0.92, 1);
  private readonly meteorShellGeo = new THREE.SphereGeometry(1.38, 16, 12);
  private readonly arrowGeo = new THREE.CylinderGeometry(0.045, 0.045, 2.3, 6);
  private readonly crystalSpireGeo: THREE.ConeGeometry;
  private readonly pyreBladeGeo: THREE.ConeGeometry;
  private readonly tentacleGeo: THREE.CylinderGeometry;

  constructor(private readonly scene: THREE.Scene) {
    this.planeGeo.rotateX(-Math.PI / 2);
    this.unitQuadGeo.rotateX(-Math.PI / 2);
    this.ringGeo.rotateX(-Math.PI / 2);

    // 尖銳多面晶柱（軸心在底部 y=0 方便破土伸長）
    this.crystalSpireGeo = new THREE.ConeGeometry(0.42, 2.4, 5);
    this.crystalSpireGeo.translate(0, 1.2, 0);

    // Pyre Crown 烈焰巨刃單體幾何（扁平劍刃造型）
    this.pyreBladeGeo = new THREE.ConeGeometry(0.55, 4.4, 4);
    this.pyreBladeGeo.scale(1.0, 1.0, 0.34);
    this.pyreBladeGeo.translate(0, 2.2, 0);

    // Kraken Crown 高分段漸細觸手幾何（供 GPU Vertex Shader 彎曲波動）
    this.tentacleGeo = new THREE.CylinderGeometry(0.04, 0.42, 5.2, 7, 18, false);
    this.tentacleGeo.translate(0, 2.6, 0);

    // 1. Instanced 粒子池
    const pGeo = new THREE.OctahedronGeometry(0.22, 0);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, this.maxParticles);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;

    const initColor = new THREE.Color(0xffffff);
    for (let i = 0; i < this.maxParticles; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        size: 0,
        gravity: 9,
        drag: 0.96,
        color: new THREE.Color(0xffffff),
      });
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
      this.particleMesh.setColorAt(i, initColor);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.particleMesh);

    // 2. 預建 8 顆動態閃光點光源池（避免動態 add/remove 光源造成卡頓）
    for (let i = 0; i < 8; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 18, 1.6);
      light.position.set(0, -50, 0);
      this.scene.add(light);
      this.flashLights.push({
        light,
        age: 0,
        duration: 0.3,
        peakIntensity: 0,
        active: false,
      });
    }
  }

  /** 觸發物件池動態爆閃點光源，照亮周圍地面與怪物 */
  public spawnFlashLight(
    pos: THREE.Vector3,
    colorHex: number,
    intensity = 10,
    distance = 20,
    duration = 0.36,
  ): void {
    const slot = this.flashLights[this.lightCursor];
    this.lightCursor = (this.lightCursor + 1) % this.flashLights.length;

    slot.light.color.setHex(colorHex);
    slot.light.position.set(pos.x, Math.max(1.2, pos.y + 1.4), pos.z);
    slot.light.distance = distance;
    slot.light.intensity = intensity;
    slot.peakIntensity = intensity;
    slot.duration = duration;
    slot.age = 0;
    slot.active = true;
  }

  /** 發射批次 HDR 發光粒子爆發 */
  public spawnBurst(opts: BurstOptions): void {
    const count = opts.count ?? 18;
    const speed = opts.speed ?? 9;
    const upward = opts.upward ?? 4.5;
    const size = opts.size ?? 1.0;
    const life = opts.life ?? 0.55;
    const gravity = opts.gravity ?? 12;
    const spread = opts.spread ?? 0.4;

    const baseColor = new THREE.Color(opts.color);
    baseColor.multiplyScalar(2.0);

    for (let i = 0; i < count; i++) {
      const idx = this.particleCursor;
      this.particleCursor = (this.particleCursor + 1) % this.maxParticles;
      const p = this.particles[idx];

      const theta = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      p.active = true;
      p.x = opts.position.x + (Math.random() - 0.5) * spread;
      p.y = opts.position.y + Math.random() * spread;
      p.z = opts.position.z + (Math.random() - 0.5) * spread;
      p.vx = Math.cos(theta) * spd;
      p.vy = upward * (0.3 + Math.random() * 0.95);
      p.vz = Math.sin(theta) * spd;
      p.age = 0;
      p.life = life * (0.65 + Math.random() * 0.65);
      p.size = size * (0.65 + Math.random() * 0.75);
      p.gravity = gravity;
      p.drag = 0.95;
      p.color.copy(baseColor);
      if (Math.random() < 0.28) {
        p.color.lerp(new THREE.Color(2.5, 2.5, 2.5), 0.62);
      }
      this.particleMesh.setColorAt(idx, p.color);
    }
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  /** 生成純 GLSL 程序化地面龜裂／電灼／冰裂貼花（先熾亮再慢慢冷卻熄滅） */
  public spawnGroundDecal(params: {
    position: THREE.Vector3;
    radius: number;
    mode: Exclude<GroundDecalMode, 'scorchLine'>;
    hotColor: number;
    coolColor: number;
    duration?: number;
  }): void {
    const mat = createGroundDecalMaterial(params.mode, params.hotColor, params.coolColor);
    const mesh = new THREE.Mesh(this.planeGeo, mat);
    mesh.position.set(params.position.x, 0.065 + Math.random() * 0.015, params.position.z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    mesh.scale.setScalar(params.radius);
    this.scene.add(mesh);

    const dur = params.duration ?? 2.8;
    let elapsed = 0;
    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        mat.uniforms.uTime.value = elapsed;
        mat.uniforms.uProgress.value = Math.min(1, elapsed / dur);
        return elapsed < dur;
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  /** 生成沿直線延伸的熾熱地面焦痕軌道（用於 Nova Beam 雷射炮與十字裂空斬） */
  public spawnScorchLine(params: {
    start: THREE.Vector3;
    direction: THREE.Vector3;
    length: number;
    width: number;
    hotColor: number;
    coolColor: number;
    duration?: number;
  }): void {
    const dir = params.direction.clone().setY(0).normalize();
    const mat = createGroundDecalMaterial('scorchLine', params.hotColor, params.coolColor);
    const mesh = new THREE.Mesh(this.unitQuadGeo, mat);
    const mid = params.start.clone().addScaledVector(dir, params.length * 0.5);
    mesh.position.set(mid.x, 0.075, mid.z);
    mesh.rotation.y = Math.atan2(dir.x, dir.z);
    mesh.scale.set(params.width, 1, params.length);
    this.scene.add(mesh);

    const dur = params.duration ?? 2.2;
    let elapsed = 0;
    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        mat.uniforms.uTime.value = elapsed;
        mat.uniforms.uProgress.value = Math.min(1, elapsed / dur);
        return elapsed < dur;
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  /**
   * 【Nova Beam】多層體積螺旋雷射炮
   * 包含：白熱核心光柱 + FBM 螺旋扭曲電漿外殼 + 雙層砲口聚能光環 + 地面焦痕 + 動態強光
   */
  public spawnNovaBeam(params: {
    start: THREE.Vector3;
    end: THREE.Vector3;
    coreRadius: number;
    colorInner: number;
    colorOuter: number;
    duration?: number;
  }): void {
    const dir = new THREE.Vector3().subVectors(params.end, params.start);
    const len = Math.max(1, dir.length());
    const dirNorm = dir.clone().normalize();
    const mid = new THREE.Vector3().addVectors(params.start, params.end).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirNorm);

    const group = new THREE.Group();

    // 1. 內層高強度核心光柱
    const coreGeo = new THREE.CylinderGeometry(params.coreRadius * 0.72, params.coreRadius * 0.9, len, 14, 1, true);
    const coreMat = createBeamMaterial(params.colorInner);
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.copy(mid);
    coreMesh.quaternion.copy(quat);

    // 2. 外層 FBM 螺旋扭曲體積能量殼
    const shellGeo = new THREE.CylinderGeometry(params.coreRadius * 1.65, params.coreRadius * 2.05, len, 18, 24, true);
    const shellMat = createVolumetricShellMaterial({
      colorInner: 0xffffff,
      colorOuter: params.colorOuter,
      scrollSpeed: 22,
      displace: 0.14,
    });
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);
    shellMesh.position.copy(mid);
    shellMesh.quaternion.copy(quat);

    // 3. 雙層砲口聚能光環（垂直光束發射方向）
    const muzzleRingGeo = new THREE.TorusGeometry(params.coreRadius * 2.2, 0.09, 8, 28);
    const muzzleMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(params.colorInner).multiplyScalar(2.8),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring1 = new THREE.Mesh(muzzleRingGeo, muzzleMat);
    ring1.position.copy(params.start);
    ring1.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dirNorm);

    const ring2 = new THREE.Mesh(muzzleRingGeo, muzzleMat);
    ring2.position.copy(params.start).addScaledVector(dirNorm, 2.2);
    ring2.quaternion.copy(ring1.quaternion);
    ring2.scale.setScalar(0.75);

    group.add(coreMesh, shellMesh, ring1, ring2);
    this.scene.add(group);

    // 4. 沿光束地面焦痕 + 動態閃光點光源
    this.spawnScorchLine({
      start: new THREE.Vector3(params.start.x, 0, params.start.z),
      direction: dirNorm,
      length: len,
      width: params.coreRadius * 4.4,
      hotColor: 0xffffff,
      coolColor: params.colorOuter,
      duration: 2.3,
    });
    this.spawnFlashLight(params.start, params.colorInner, 14, 24, 0.5);
    this.spawnFlashLight(mid, params.colorOuter, 12, 26, 0.48);

    const dur = params.duration ?? 0.56;
    let elapsed = 0;

    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        const t = Math.min(1, elapsed / dur);
        const fade = 1 - Math.pow(t, 1.85);
        const pulse = 1 + Math.sin(t * Math.PI) * 0.42 - t * 0.48;

        coreMat.uniforms.uTime.value = elapsed;
        coreMat.uniforms.uOpacity.value = fade;
        shellMat.uniforms.uTime.value = elapsed;
        shellMat.uniforms.uOpacity.value = fade * 0.92;
        muzzleMat.opacity = fade;

        coreMesh.scale.set(Math.max(0.1, pulse), 1, Math.max(0.1, pulse));
        shellMesh.scale.set(Math.max(0.15, pulse * 1.05), 1, Math.max(0.15, pulse * 1.05));
        ring1.scale.setScalar(0.8 + t * 1.5);
        ring2.scale.setScalar(0.6 + t * 2.1);

        // 光束沿途持續噴濺微粒火花
        if (Math.random() < 0.85) {
          const samplePos = params.start.clone().addScaledVector(dirNorm, Math.random() * len);
          this.spawnBurst({
            position: samplePos,
            color: params.colorOuter,
            count: 2,
            speed: 5.5,
            upward: 2.5,
            size: 0.65,
            life: 0.25,
            gravity: 4,
          });
        }

        return elapsed < dur;
      },
      dispose: () => {
        this.scene.remove(group);
        coreGeo.dispose();
        coreMat.dispose();
        shellGeo.dispose();
        shellMat.dispose();
        muzzleRingGeo.dispose();
        muzzleMat.dispose();
      },
    });
  }

  /**
   * 【Storm Lance】3D 立體管狀粗閃電＋多道分岔電弧＋電灼焦痕
   * 突破 WebGL 1px 線寬限制，呈現具立體發光厚度的暴烈雷柱！
   */
  public spawnVolumetricLightning(params: {
    start: THREE.Vector3;
    end: THREE.Vector3;
    color?: number;
    thickness?: number;
    branches?: number;
    duration?: number;
    leaveScorch?: boolean;
  }): void {
    const colorHex = params.color ?? 0x5be7ff;
    const thickness = params.thickness ?? 0.14;
    const branches = params.branches ?? 2;
    const duration = params.duration ?? 0.34;

    const group = new THREE.Group();
    const disposables: Array<{ dispose: () => void }> = [];

    const buildJaggedPoints = (a: THREE.Vector3, b: THREE.Vector3, segs: number, jitter: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const p = new THREE.Vector3().lerpVectors(a, b, t);
        if (i > 0 && i < segs) {
          const amp = jitter * Math.sin(t * Math.PI);
          p.x += (Math.random() - 0.5) * amp;
          p.y += (Math.random() - 0.5) * amp * 0.65 + 0.25;
          p.z += (Math.random() - 0.5) * amp;
        }
        pts.push(p);
      }
      return pts;
    };

    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.9, 3.0, 3.2),
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(2.5),
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(coreMat, outerMat);

    // 主閃電核心管 + 電離外管
    const mainPts = buildJaggedPoints(params.start, params.end, 10, 2.2);
    const mainCurve = new THREE.CatmullRomCurve3(mainPts);
    const coreGeo = new THREE.TubeGeometry(mainCurve, 18, thickness * 0.45, 5, false);
    const outerGeo = new THREE.TubeGeometry(mainCurve, 18, thickness * 1.28, 6, false);
    group.add(new THREE.Mesh(coreGeo, coreMat), new THREE.Mesh(outerGeo, outerMat));
    disposables.push(coreGeo, outerGeo);

    // 多道分岔子電弧
    for (let b = 0; b < branches; b++) {
      const forkIdx = 2 + Math.floor(Math.random() * Math.max(1, mainPts.length - 4));
      const forkStart = mainPts[forkIdx].clone();
      const forkEnd = forkStart.clone().add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 4.5,
          -forkStart.y * (0.4 + Math.random() * 0.55),
          (Math.random() - 0.5) * 4.5,
        ),
      );
      forkEnd.y = Math.max(0.12, forkEnd.y);
      const forkCurve = new THREE.CatmullRomCurve3(buildJaggedPoints(forkStart, forkEnd, 5, 1.2));
      const forkGeo = new THREE.TubeGeometry(forkCurve, 9, thickness * 0.42, 4, false);
      group.add(new THREE.Mesh(forkGeo, outerMat));
      disposables.push(forkGeo);
    }

    this.scene.add(group);

    if (params.leaveScorch) {
      this.spawnGroundDecal({
        position: params.end,
        radius: 2.3,
        mode: 'electric',
        hotColor: 0xffffff,
        coolColor: colorHex,
        duration: 1.6,
      });
    }

    let elapsed = 0;
    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        const t = elapsed / duration;
        // 模擬真實閃電高頻二次閃爍（Restrike Flicker）
        const flicker = t < 0.45 ? (Math.sin(elapsed * 85) > -0.35 ? 1.0 : 0.35) : 1 - (t - 0.45) / 0.55;
        coreMat.opacity = Math.max(0, flicker);
        outerMat.opacity = Math.max(0, flicker * 0.72);
        return elapsed < duration;
      },
      dispose: () => {
        this.scene.remove(group);
        for (const d of disposables) d.dispose();
      },
    });
  }

  /**
   * 【Frost Lance】推進式破土晶刺裂縫波
   * 沿直線推進撕裂地面，逐排破土長出數十根 Fresnel 發光尖銳晶柱，隨後爆碎成晶塵！
   */
  public spawnCrystalFractureLine(params: {
    start: THREE.Vector3;
    direction: THREE.Vector3;
    length: number;
    width?: number;
    baseColor: number;
    rimColor: number;
    rows?: number;
  }): void {
    const dir = params.direction.clone().setY(0).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const width = params.width ?? 2.4;
    const rows = params.rows ?? 11;

    // 地面晶裂軌道
    this.spawnScorchLine({
      start: params.start,
      direction: dir,
      length: params.length,
      width: width * 1.45,
      hotColor: params.rimColor,
      coolColor: params.baseColor,
      duration: 2.2,
    });

    interface SpireInstance {
      mesh: THREE.Mesh;
      delay: number;
      targetScaleY: number;
      baseScaleXZ: number;
      pos: THREE.Vector3;
      shattered: boolean;
    }

    const group = new THREE.Group();
    const mat = createCrystalShardMaterial(params.baseColor, params.rimColor);
    const spires: SpireInstance[] = [];

    for (let r = 0; r < rows; r++) {
      const progress = (r + 0.5) / rows;
      const dist = progress * params.length;
      const perRow = 3;
      for (let c = 0; c < perRow; c++) {
        const lateral = ((c / (perRow - 1)) - 0.5) * width + (Math.random() - 0.5) * 0.65;
        const pos = params.start
          .clone()
          .addScaledVector(dir, dist + (Math.random() - 0.5) * 0.8)
          .addScaledVector(side, lateral);
        pos.y = 0;

        const mesh = new THREE.Mesh(this.crystalSpireGeo, mat);
        mesh.position.copy(pos);
        // 微微向外傾斜與順著推進方向前傾，呈現極具攻擊性的破土張力
        mesh.rotation.set(
          (Math.random() - 0.5) * 0.55,
          Math.random() * Math.PI * 2,
          (Math.random() - 0.5) * 0.55,
        );
        mesh.scale.set(0.001, 0.001, 0.001);
        group.add(mesh);

        spires.push({
          mesh,
          delay: progress * 0.28 + Math.random() * 0.04,
          targetScaleY: 0.75 + Math.random() * 1.15 + progress * 0.35,
          baseScaleXZ: 0.65 + Math.random() * 0.6,
          pos,
          shattered: false,
        });
      }
    }

    this.scene.add(group);
    this.spawnFlashLight(
      params.start.clone().addScaledVector(dir, params.length * 0.4),
      params.rimColor,
      11,
      24,
      0.55,
    );

    let elapsed = 0;
    const totalDuration = 1.45;

    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        const globalFade = elapsed > 0.95 ? 1 - (elapsed - 0.95) / (totalDuration - 0.95) : 1;
        mat.uniforms.uOpacity.value = Math.max(0, globalFade);

        for (const sp of spires) {
          const localT = elapsed - sp.delay;
          if (localT < 0) continue;

          if (localT < 0.14) {
            // 破土瞬間彈性衝出
            const pop = 1 - Math.pow(1 - localT / 0.14, 3);
            sp.mesh.scale.set(sp.baseScaleXZ, sp.targetScaleY * pop * 1.12, sp.baseScaleXZ);
          } else if (localT < 0.78) {
            sp.mesh.scale.set(sp.baseScaleXZ, sp.targetScaleY, sp.baseScaleXZ);
          } else {
            const shrink = Math.max(0.01, 1 - (localT - 0.78) / 0.38);
            sp.mesh.scale.set(sp.baseScaleXZ * shrink, sp.targetScaleY * shrink, sp.baseScaleXZ * shrink);
            if (!sp.shattered) {
              sp.shattered = true;
              this.spawnBurst({
                position: sp.pos.clone().add(new THREE.Vector3(0, 1.1, 0)),
                color: params.rimColor,
                count: 3,
                speed: 5.5,
                upward: 4,
                size: 0.6,
                life: 0.32,
              });
            }
          }
        }
        return elapsed < totalDuration;
      },
      dispose: () => {
        this.scene.remove(group);
        mat.dispose();
      },
    });
  }

  /** 在圓形範圍內隨機破土爆出一叢發光晶刺（萬箭齊發／重擊範圍收尾） */
  public spawnCrystalCluster(params: {
    center: THREE.Vector3;
    radius: number;
    count: number;
    baseColor: number;
    rimColor: number;
  }): void {
    const group = new THREE.Group();
    const mat = createCrystalShardMaterial(params.baseColor, params.rimColor);
    const items: Array<{ mesh: THREE.Mesh; delay: number; sy: number; sxz: number }> = [];

    for (let i = 0; i < params.count; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * params.radius;
      const mesh = new THREE.Mesh(this.crystalSpireGeo, mat);
      mesh.position.set(params.center.x + Math.cos(a) * dist, 0, params.center.z + Math.sin(a) * dist);
      mesh.rotation.set((Math.random() - 0.5) * 0.5, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.5);
      mesh.scale.setScalar(0.001);
      group.add(mesh);
      items.push({
        mesh,
        delay: Math.random() * 0.16,
        sy: 0.7 + Math.random() * 1.0,
        sxz: 0.55 + Math.random() * 0.5,
      });
    }
    this.scene.add(group);

    let elapsed = 0;
    const dur = 1.05;
    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        mat.uniforms.uOpacity.value = elapsed > 0.65 ? Math.max(0, 1 - (elapsed - 0.65) / 0.4) : 1;
        for (const it of items) {
          const lt = elapsed - it.delay;
          if (lt < 0) continue;
          const pop = Math.min(1, lt / 0.12);
          const endShrink = lt > 0.6 ? Math.max(0.01, 1 - (lt - 0.6) / 0.35) : 1;
          it.mesh.scale.set(it.sxz * endShrink, it.sy * pop * endShrink, it.sxz * endShrink);
        }
        return elapsed < dur;
      },
      dispose: () => {
        this.scene.remove(group);
        mat.dispose();
      },
    });
  }

  /** 生成雙層 FBM 電漿弧形刀光 */
  public spawnSlashArc(params: {
    position: THREE.Vector3;
    yaw: number;
    innerRadius: number;
    outerRadius: number;
    arcAngle?: number;
    colorCore?: number;
    colorEdge?: number;
    duration?: number;
    tiltX?: number;
    tiltZ?: number;
    direction?: number;
    spinSpeed?: number;
    followTarget?: () => THREE.Vector3;
  }): void {
    const geo = createSlashArcGeometry(
      params.innerRadius,
      params.outerRadius,
      params.arcAngle ?? Math.PI * 1.15,
      40,
    );
    const mat = createSlashMaterial(
      params.colorCore ?? 0xffffff,
      params.colorEdge ?? 0xff2e63,
      params.direction ?? 1,
    );
    const mesh = new THREE.Mesh(geo, mat);

    const holder = new THREE.Group();
    holder.position.copy(params.position);
    holder.rotation.y = params.yaw - Math.PI / 2;
    mesh.rotation.x = params.tiltX ?? 0;
    mesh.rotation.z = params.tiltZ ?? 0;
    holder.add(mesh);
    this.scene.add(holder);

    const duration = params.duration ?? 0.24;
    const spinSpeed = params.spinSpeed ?? 0;
    let elapsed = 0;

    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        const t = Math.min(1, elapsed / duration);
        mat.uniforms.uProgress.value = t;
        if (spinSpeed !== 0) {
          holder.rotation.y += spinSpeed * dt;
        }
        if (params.followTarget) {
          const pos = params.followTarget();
          holder.position.set(pos.x, params.position.y, pos.z);
        }
        return elapsed < duration;
      },
      dispose: () => {
        this.scene.remove(holder);
        geo.dispose();
        mat.dispose();
      },
    });
  }

  /** 生成旋轉發光魔法陣 */
  public spawnMagicCircle(params: {
    position: THREE.Vector3;
    radius: number;
    color: number;
    secondaryColor?: number;
    duration: number;
  }): void {
    const mat = createMagicCircleMaterial(params.color, params.secondaryColor ?? 0xffffff);
    const mesh = new THREE.Mesh(this.planeGeo, mat);
    mesh.position.set(params.position.x, 0.08, params.position.z);
    mesh.scale.setScalar(params.radius);
    this.scene.add(mesh);

    let elapsed = 0;
    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        const p = elapsed / params.duration;
        mat.uniforms.uTime.value = elapsed;
        const fadeIn = Math.min(1, p * 5);
        const fadeOut = 1 - Math.max(0, (p - 0.72) / 0.28);
        mat.uniforms.uOpacity.value = fadeIn * fadeOut;
        return elapsed < params.duration;
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  /** 生成擴散震波環 */
  public spawnShockwave(params: {
    position: THREE.Vector3;
    maxRadius: number;
    color: number;
    duration?: number;
    y?: number;
  }): void {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(params.color).multiplyScalar(2.4),
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.set(params.position.x, params.y ?? 0.14, params.position.z);
    mesh.scale.setScalar(0.3);
    this.scene.add(mesh);

    const dur = params.duration ?? 0.38;
    let elapsed = 0;
    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        const t = Math.min(1, elapsed / dur);
        const ease = 1 - Math.pow(1 - t, 3);
        mesh.scale.setScalar(0.3 + ease * params.maxRadius);
        mat.opacity = (1 - t) * 0.95;
        return elapsed < dur;
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  /** 舊版輕量光束接口（仍供疾風狙擊等風痕輔助使用） */
  public spawnBeam(params: {
    start: THREE.Vector3;
    end: THREE.Vector3;
    radius: number;
    color: number;
    duration?: number;
  }): void {
    const dir = new THREE.Vector3().subVectors(params.end, params.start);
    const len = Math.max(0.5, dir.length());
    const geo = new THREE.CylinderGeometry(params.radius, params.radius * 1.15, len, 12, 1, true);
    const mat = createBeamMaterial(params.color);
    const mesh = new THREE.Mesh(geo, mat);

    const mid = new THREE.Vector3().addVectors(params.start, params.end).multiplyScalar(0.5);
    mesh.position.copy(mid);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    this.scene.add(mesh);

    const dur = params.duration ?? 0.35;
    let elapsed = 0;
    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        const t = Math.min(1, elapsed / dur);
        mat.uniforms.uTime.value = elapsed;
        mat.uniforms.uOpacity.value = 1 - Math.pow(t, 1.8);
        return elapsed < dur;
      },
      dispose: () => {
        this.scene.remove(mesh);
        geo.dispose();
        mat.dispose();
      },
    });
  }

  /** 保留相容接口並升級導向 3D 管狀閃電 */
  public spawnLightningBolt(
    start: THREE.Vector3,
    end: THREE.Vector3,
    colorHex = 0x67e8ff,
    duration = 0.28,
  ): void {
    this.spawnVolumetricLightning({
      start,
      end,
      color: colorHex,
      thickness: 0.12,
      branches: 1,
      duration,
      leaveScorch: true,
    });
  }

  /**
   * 【Cinder Fall】燃燒火球星隕（體積火焰外殼＋熾熱核心＋落地 Voronoi 熔岩龜裂＋動態火光）
   */
  public spawnMeteor(params: {
    target: THREE.Vector3;
    delay?: number;
    color?: number;
    onImpact: (pos: THREE.Vector3) => void;
  }): void {
    const delay = params.delay ?? 0;
    const color = params.color ?? 0xff5a1f;
    const fallDuration = 0.45;
    const startPos = new THREE.Vector3(
      params.target.x + (Math.random() - 0.5) * 7,
      25,
      params.target.z - 8 + (Math.random() - 0.5) * 5,
    );

    const meteorGroup = new THREE.Group();
    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xfff0c2).multiplyScalar(2.6),
    });
    const shellMat = createVolumetricShellMaterial({
      colorInner: 0xffd166,
      colorOuter: color,
      scrollSpeed: 18,
      displace: 0.16,
    });

    const coreMesh = new THREE.Mesh(this.meteorCoreGeo, coreMat);
    const shellMesh = new THREE.Mesh(this.meteorShellGeo, shellMat);
    meteorGroup.add(coreMesh, shellMesh);
    meteorGroup.visible = false;
    this.scene.add(meteorGroup);

    let elapsed = 0;
    let impacted = false;

    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        if (elapsed < delay) return true;

        meteorGroup.visible = true;
        const t = Math.min(1, (elapsed - delay) / fallDuration);
        const eased = t * t;
        meteorGroup.position.lerpVectors(startPos, params.target, eased);
        coreMesh.rotation.x += dt * 8;
        coreMesh.rotation.y += dt * 6;
        shellMat.uniforms.uTime.value = elapsed;

        if (Math.random() < 0.85) {
          this.spawnBurst({
            position: meteorGroup.position,
            color,
            count: 3,
            speed: 3.2,
            upward: 2.2,
            size: 0.82,
            life: 0.28,
            gravity: 2,
          });
        }

        if (t >= 1 && !impacted) {
          impacted = true;
          // 落地瞬間炸開 Voronoi 熔岩龜裂 + 動態熾熱火光 + 震波
          this.spawnGroundDecal({
            position: params.target,
            radius: 4.9,
            mode: 'molten',
            hotColor: 0xfff3b0,
            coolColor: 0xff3b0a,
            duration: 3.1,
          });
          this.spawnFlashLight(params.target, 0xff6b2b, 15, 24, 0.55);
          this.spawnShockwave({
            position: params.target,
            maxRadius: 5.0,
            color,
            duration: 0.44,
          });
          this.spawnBurst({
            position: new THREE.Vector3(params.target.x, 0.4, params.target.z),
            color,
            count: 32,
            speed: 14,
            upward: 9.5,
            size: 1.45,
            life: 0.65,
          });
          params.onImpact(params.target);
          return false;
        }
        return true;
      },
      dispose: () => {
        this.scene.remove(meteorGroup);
        coreMat.dispose();
        shellMat.dispose();
      },
    });
  }

  /** 生成精靈萬箭齊發（箭雨視覺波次＋動態翠綠閃光） */
  public spawnArrowRainVisual(
    center: THREE.Vector3,
    radius: number,
    colorHex = 0x45ffbe,
    arrowCount = 32,
  ): void {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(2.3),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
    });

    interface FallingArrow {
      mesh: THREE.Mesh;
      delay: number;
      start: THREE.Vector3;
      end: THREE.Vector3;
      hit: boolean;
    }

    const arrows: FallingArrow[] = [];
    for (let i = 0; i < arrowCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * radius;
      const end = new THREE.Vector3(
        center.x + Math.cos(a) * dist,
        0.2,
        center.z + Math.sin(a) * dist,
      );
      const start = new THREE.Vector3(end.x - 3.5, 19 + Math.random() * 5, end.z - 2.5);
      const mesh = new THREE.Mesh(this.arrowGeo, mat);
      const dir = new THREE.Vector3().subVectors(end, start).normalize();
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      mesh.visible = false;
      group.add(mesh);
      arrows.push({
        mesh,
        delay: Math.random() * 0.5,
        start,
        end,
        hit: false,
      });
    }
    this.scene.add(group);
    this.spawnFlashLight(center, colorHex, 9, 22, 0.45);

    let elapsed = 0;
    const fallTime = 0.22;
    const totalDuration = 0.92;

    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        for (const arrow of arrows) {
          const localT = (elapsed - arrow.delay) / fallTime;
          if (localT < 0) continue;
          if (localT <= 1) {
            arrow.mesh.visible = true;
            arrow.mesh.position.lerpVectors(arrow.start, arrow.end, localT);
          } else {
            arrow.mesh.visible = false;
            if (!arrow.hit) {
              arrow.hit = true;
              this.spawnBurst({
                position: arrow.end,
                color: colorHex,
                count: 3,
                speed: 4.8,
                upward: 3.4,
                size: 0.58,
                life: 0.26,
              });
            }
          }
        }
        return elapsed < totalDuration;
      },
      dispose: () => {
        this.scene.remove(group);
        mat.dispose();
      },
    });
  }

  /**
   * 【LinearAbilityExtThreeJS — Electrical Sphere】
   * 召喚暗黑反射 Fresnel 電離黑球懸浮於半空，表面佈滿高壓電網並定時向周圍放電！
   */
  public spawnElectricalSphere(params: {
    position: THREE.Vector3;
    radius?: number;
    color?: number;
    duration?: number;
  }): void {
    const colorHex = params.color ?? 0x5be7ff;
    const sphereR = params.radius ?? 1.45;
    const duration = params.duration ?? 2.4;

    const group = new THREE.Group();
    group.position.set(params.position.x, 3.2, params.position.z);

    const sphereGeo = new THREE.SphereGeometry(sphereR, 28, 22);
    const sphereMat = createElectricalSphereMaterial(colorHex);
    const sphereMesh = new THREE.Mesh(sphereGeo, sphereMat);

    const ringGeo = new THREE.TorusGeometry(sphereR * 1.45, 0.055, 8, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(2.4),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ringA = new THREE.Mesh(ringGeo, ringMat);
    const ringB = new THREE.Mesh(ringGeo, ringMat);
    ringB.rotation.x = Math.PI / 2;

    group.add(sphereMesh, ringA, ringB);
    this.scene.add(group);
    this.spawnFlashLight(group.position, colorHex, 14, 24, duration * 0.85);

    let elapsed = 0;
    let dischargeTimer = 0.25;

    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        const p = elapsed / duration;
        const popIn = Math.min(1, p * 6);
        const fadeOut = p > 0.78 ? Math.max(0, 1 - (p - 0.78) / 0.22) : 1;

        group.scale.setScalar(popIn * (0.95 + Math.sin(elapsed * 8) * 0.05) * (0.25 + 0.75 * fadeOut));
        group.position.y = 3.2 + Math.sin(elapsed * 4.5) * 0.28;
        ringA.rotation.x += dt * 3.4;
        ringA.rotation.y += dt * 2.1;
        ringB.rotation.z -= dt * 3.8;
        ringB.rotation.y -= dt * 1.9;

        sphereMat.uniforms.uTime.value = elapsed;
        sphereMat.uniforms.uOpacity.value = fadeOut;
        ringMat.opacity = 0.85 * fadeOut;

        dischargeTimer -= dt;
        if (dischargeTimer <= 0 && p < 0.85) {
          dischargeTimer = 0.34;
          const a = Math.random() * Math.PI * 2;
          const dist = 4 + Math.random() * 5.5;
          const strikeEnd = new THREE.Vector3(
            group.position.x + Math.cos(a) * dist,
            0.15,
            group.position.z + Math.sin(a) * dist,
          );
          this.spawnVolumetricLightning({
            start: group.position.clone(),
            end: strikeEnd,
            color: colorHex,
            thickness: 0.13,
            branches: 2,
            duration: 0.26,
            leaveScorch: true,
          });
        }

        return elapsed < duration;
      },
      dispose: () => {
        this.scene.remove(group);
        sphereGeo.dispose();
        sphereMat.dispose();
        ringGeo.dispose();
        ringMat.dispose();
      },
    });
  }

  /**
   * 【LinearAbilityExtThreeJS — Pyre Crown】
   * 在目標周圍破土升起一圈燃燒的烈焰巨刃王冠（14 把 FBM 熾焰刀柱），極具壓迫感！
   */
  public spawnPyreCrown(params: {
    center: THREE.Vector3;
    radius: number;
    bladeCount?: number;
    colorInner?: number;
    colorOuter?: number;
    duration?: number;
  }): void {
    const count = params.bladeCount ?? 14;
    const duration = params.duration ?? 1.65;
    const colorInner = params.colorInner ?? 0xfff0c2;
    const colorOuter = params.colorOuter ?? 0xff2e63;

    const group = new THREE.Group();
    group.position.set(params.center.x, 0, params.center.z);

    const bladeMat = createVolumetricShellMaterial({
      colorInner,
      colorOuter,
      scrollSpeed: 18,
      displace: 0.05,
    });

    const blades: Array<{ mesh: THREE.Mesh; delay: number; targetY: number }> = [];
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const mesh = new THREE.Mesh(this.pyreBladeGeo, bladeMat);
      mesh.position.set(Math.cos(angle) * params.radius, 0, Math.sin(angle) * params.radius);
      mesh.rotation.y = -angle + Math.PI / 2;
      mesh.rotation.x = 0.24; // 刀尖略微向外張開呈王冠狀
      mesh.scale.set(0.01, 0.01, 0.01);
      group.add(mesh);
      blades.push({
        mesh,
        delay: (i % 4) * 0.035,
        targetY: 0.85 + Math.random() * 0.5,
      });
    }

    this.scene.add(group);
    this.spawnFlashLight(params.center, colorOuter, 14, 24, 0.7);
    this.spawnMagicCircle({
      position: params.center,
      radius: params.radius * 1.15,
      color: colorOuter,
      secondaryColor: colorInner,
      duration: duration,
    });

    let elapsed = 0;
    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        const p = elapsed / duration;
        const fade = p > 0.72 ? Math.max(0, 1 - (p - 0.72) / 0.28) : 1;
        bladeMat.uniforms.uTime.value = elapsed;
        bladeMat.uniforms.uOpacity.value = fade;
        group.rotation.y += dt * 0.55;

        for (const b of blades) {
          const lt = elapsed - b.delay;
          if (lt < 0) continue;
          const erupt = Math.min(1, 1 - Math.pow(1 - Math.min(1, lt / 0.16), 3));
          b.mesh.scale.set(0.95 * fade + 0.05, b.targetY * erupt * fade, 0.95);
        }
        return elapsed < duration;
      },
      dispose: () => {
        this.scene.remove(group);
        bladeMat.dispose();
      },
    });
  }

  /**
   * 【LinearAbilityExtThreeJS — Kraken Crown】
   * GPU Vertex Shader 驅動之環狀波動觸手／風靈藤蔓，破土竄出並流暢扭動揮舞！
   */
  public spawnKrakenTendrils(params: {
    center: THREE.Vector3;
    radius: number;
    count?: number;
    baseColor?: number;
    tipColor?: number;
    duration?: number;
  }): void {
    const count = params.count ?? 10;
    const duration = params.duration ?? 2.1;
    const baseColor = params.baseColor ?? 0x10b981;
    const tipColor = params.tipColor ?? 0xa7fff4;

    const group = new THREE.Group();
    group.position.set(params.center.x, 0, params.center.z);
    const mats: THREE.ShaderMaterial[] = [];

    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const mat = createTentacleMaterial(baseColor, tipColor, i * 1.15);
      const mesh = new THREE.Mesh(this.tentacleGeo, mat);
      const r = params.radius * (0.72 + Math.random() * 0.32);
      mesh.position.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
      mesh.rotation.y = -angle;
      const s = 0.8 + Math.random() * 0.48;
      mesh.scale.set(s, s, s);
      group.add(mesh);
      mats.push(mat);
    }

    this.scene.add(group);
    this.spawnFlashLight(params.center, tipColor, 11, 22, 0.65);

    let elapsed = 0;
    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        const p = elapsed / duration;
        const erupt = p < 0.16 ? 1 - Math.pow(1 - p / 0.16, 3) : p > 0.78 ? Math.max(0, 1 - (p - 0.78) / 0.22) : 1;
        const opacity = p > 0.8 ? Math.max(0, 1 - (p - 0.8) / 0.2) : 1;

        for (const m of mats) {
          m.uniforms.uTime.value = elapsed;
          m.uniforms.uErupt.value = erupt;
          m.uniforms.uOpacity.value = opacity;
        }
        return elapsed < duration;
      },
      dispose: () => {
        this.scene.remove(group);
        for (const m of mats) m.dispose();
      },
    });
  }

  /**
   * 【精靈弓箭手專屬】三層同心聚風加速光環（箭矢穿過風環高速爆射！）
   */
  public spawnWindGateRings(params: {
    origin: THREE.Vector3;
    direction: THREE.Vector3;
    color?: number;
  }): void {
    const dir = params.direction.clone().setY(0).normalize();
    const colorHex = params.color ?? 0x2de2a8;
    const group = new THREE.Group();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    const disposables: Array<{ dispose: () => void }> = [];

    const rings: THREE.Mesh[] = [];
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(2.4),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(mat);

    for (let i = 0; i < 3; i++) {
      const geo = new THREE.TorusGeometry(0.95 + i * 0.45, 0.055, 8, 28);
      disposables.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(params.origin).addScaledVector(dir, 0.7 + i * 1.1);
      mesh.quaternion.copy(quat);
      group.add(mesh);
      rings.push(mesh);
    }

    this.scene.add(group);
    let elapsed = 0;
    const dur = 0.38;

    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        const t = Math.min(1, elapsed / dur);
        mat.opacity = (1 - t) * 0.92;
        rings.forEach((r, idx) => {
          const s = 0.75 + t * (0.9 + idx * 0.35);
          r.scale.setScalar(s);
          r.rotation.z += dt * (idx % 2 === 0 ? 8 : -8);
        });
        return elapsed < dur;
      },
      dispose: () => {
        this.scene.remove(group);
        for (const d of disposables) d.dispose();
      },
    });
  }

  /**
   * 【雙刀刺客專屬】猩紅暗影空間裂隙帶（瞬移路徑拉開一道扭曲血影空間裂縫）
   */
  public spawnShadowRiftTrail(params: {
    start: THREE.Vector3;
    end: THREE.Vector3;
    color?: number;
  }): void {
    const colorHex = params.color ?? 0xff1e56;
    const dir = new THREE.Vector3().subVectors(params.end, params.start);
    const len = Math.max(1, dir.length());
    const mid = new THREE.Vector3().addVectors(params.start, params.end).multiplyScalar(0.5);

    const geo = new THREE.PlaneGeometry(len, 1.55);
    const mat = createVolumetricShellMaterial({
      colorInner: 0xffffff,
      colorOuter: colorHex,
      scrollSpeed: 24,
      displace: 0.12,
    });

    const group = new THREE.Group();
    group.position.set(mid.x, 1.15, mid.z);
    group.rotation.y = Math.atan2(dir.x, dir.z) - Math.PI / 2;

    const meshA = new THREE.Mesh(geo, mat);
    const meshB = new THREE.Mesh(geo, mat);
    meshB.rotation.x = Math.PI / 2;
    group.add(meshA, meshB);
    this.scene.add(group);

    let elapsed = 0;
    const dur = 0.42;
    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        const t = Math.min(1, elapsed / dur);
        mat.uniforms.uTime.value = elapsed;
        mat.uniforms.uOpacity.value = 1 - Math.pow(t, 1.6);
        const sy = Math.max(0.05, 1.15 - t * 1.05);
        meshA.scale.set(1, sy, 1);
        meshB.scale.set(1, sy, 1);
        return elapsed < dur;
      },
      dispose: () => {
        this.scene.remove(group);
        geo.dispose();
        mat.dispose();
      },
    });
  }

  /** 生成衝刺／瞬移發光殘影 */
  public spawnAfterimage(position: THREE.Vector3, yaw: number, colorHex: number): void {
    const geo = new THREE.CapsuleGeometry(0.42, 1.0, 4, 8);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(1.9),
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(position.x, position.y + 1.0, position.z);
    mesh.rotation.y = yaw;
    this.scene.add(mesh);

    let elapsed = 0;
    const duration = 0.28;
    this.effects.push({
      update: (dt: number) => {
        elapsed += dt;
        const t = elapsed / duration;
        mat.opacity = (1 - t) * 0.68;
        mesh.scale.setScalar(1 + t * 0.2);
        return elapsed < duration;
      },
      dispose: () => {
        this.scene.remove(mesh);
        geo.dispose();
        mat.dispose();
      },
    });
  }

  public update(dt: number): void {
    // 1. 更新物件池動態閃光點光源
    for (let i = 0; i < this.flashLights.length; i++) {
      const fl = this.flashLights[i];
      if (!fl.active) continue;
      fl.age += dt;
      if (fl.age >= fl.duration) {
        fl.active = false;
        fl.light.intensity = 0;
      } else {
        const t = fl.age / fl.duration;
        fl.light.intensity = fl.peakIntensity * Math.pow(1 - t, 1.8);
      }
    }

    // 2. 更新 Instanced 粒子池
    let anyDirty = false;
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.particles[i];
      if (!p.active) continue;

      anyDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.dummy.position.set(0, -999, 0);
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      p.vy -= p.gravity * dt;
      const damp = Math.pow(p.drag, dt * 60);
      p.vx *= damp;
      p.vz *= damp;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.08) {
        p.y = 0.08;
        p.vy *= -0.35;
      }

      const lifeRatio = 1 - p.age / p.life;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.age * 5, p.age * 7, 0);
      this.dummy.scale.setScalar(p.size * lifeRatio);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
    }

    if (anyDirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }

    // 3. 更新暫時特效
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const alive = this.effects[i].update(dt);
      if (!alive) {
        this.effects[i].dispose();
        this.effects.splice(i, 1);
      }
    }
  }

  public clearAll(): void {
    for (const fx of this.effects) {
      fx.dispose();
    }
    this.effects.length = 0;

    for (const fl of this.flashLights) {
      fl.active = false;
      fl.light.intensity = 0;
    }

    for (let i = 0; i < this.maxParticles; i++) {
      this.particles[i].active = false;
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
  }
}
