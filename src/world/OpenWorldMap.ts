import * as THREE from 'three';
import { createMagicCircleMaterial } from '../vfx/MagicCircleShader';
import { ProceduralBuildingFactory, type BuildingTheme } from './ProceduralBuildings';

export interface ObstacleCollider {
  x: number;
  z: number;
  radius: number;
}

export interface DestructibleBuilding {
  id: number;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  height: number;
  floors: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  collapsing: boolean;
  collapseProgress: number;
  tiltDirX: number;
  tiltDirZ: number;
  hitFlashTimer: number;
  shakeTimer: number;
  smokeTimer: number;
  baseEmissiveColor: THREE.Color;
  mesh: THREE.Group;
  wallMat: THREE.MeshStandardMaterial;
  rubbleMesh: THREE.Mesh;
}

export interface BuildingDamageCallbacks {
  onBuildingHit: (building: DestructibleBuilding, damage: number) => void;
  onBuildingDestroyed: (building: DestructibleBuilding) => void;
}

export interface BiomeDefinition {
  name: string;
  skyHex: number;
  fogHex: number;
  groundBase: string;
  groundSpeckA: string;
  groundSpeckB: string;
  gridLine: string;
  pillarColor: number;
  crystalColors: [number, number, number];
  rockColor: number;
  treeLeafColor: number;
  treeLeafEmissive: number;
  borderColor: number;
  altarPrimary: number;
  altarSecondary: number;
  buildingTheme: BuildingTheme;
}

const BIOMES: BiomeDefinition[] = [
  {
    name: '星輝聖城',
    skyHex: 0x090d1a,
    fogHex: 0x0b1124,
    groundBase: '#11182b',
    groundSpeckA: 'rgba(42, 65, 110, 0.16)',
    groundSpeckB: 'rgba(18, 28, 48, 0.25)',
    gridLine: 'rgba(92, 134, 210, 0.16)',
    pillarColor: 0x222c44,
    crystalColors: [0x6286ff, 0x38e4ff, 0xa66cff],
    rockColor: 0x1c2538,
    treeLeafColor: 0x16425b,
    treeLeafEmissive: 0x0d3b66,
    borderColor: 0x4a7dff,
    altarPrimary: 0x5271ff,
    altarSecondary: 0x8ef5ff,
    buildingTheme: {
      wallColor: 0x232d48,
      trimColor: 0x384972,
      roofColor: 0x1a223b,
      windowGlow: 0x6ce5ff,
      style: 'haussmann',
    },
  },
  {
    name: '熔岩魔堡',
    skyHex: 0x160908,
    fogHex: 0x1d0b09,
    groundBase: '#1f1210',
    groundSpeckA: 'rgba(165, 58, 28, 0.18)',
    groundSpeckB: 'rgba(45, 16, 12, 0.3)',
    gridLine: 'rgba(255, 102, 43, 0.18)',
    pillarColor: 0x2f1d1b,
    crystalColors: [0xff5722, 0xff9f1c, 0xff2e63],
    rockColor: 0x2a1816,
    treeLeafColor: 0x6b2218,
    treeLeafEmissive: 0x9c2a12,
    borderColor: 0xff5a2b,
    altarPrimary: 0xff5400,
    altarSecondary: 0xffd166,
    buildingTheme: {
      wallColor: 0x2c1a18,
      trimColor: 0x472823,
      roofColor: 0x1f0f0d,
      windowGlow: 0xff7b29,
      style: 'citadel',
    },
  },
  {
    name: '極霜尖塔',
    skyHex: 0x071522,
    fogHex: 0x0a1e30,
    groundBase: '#102334',
    groundSpeckA: 'rgba(120, 210, 255, 0.16)',
    groundSpeckB: 'rgba(25, 55, 82, 0.24)',
    gridLine: 'rgba(130, 228, 255, 0.18)',
    pillarColor: 0x223e54,
    crystalColors: [0x48cae4, 0x90e0ef, 0x5390d9],
    rockColor: 0x1c354a,
    treeLeafColor: 0x1d5b79,
    treeLeafEmissive: 0x2a8fb3,
    borderColor: 0x48cae4,
    altarPrimary: 0x00b4d8,
    altarSecondary: 0xcaf0f8,
    buildingTheme: {
      wallColor: 0x1e3852,
      trimColor: 0x3b6991,
      roofColor: 0x13283d,
      windowGlow: 0x8ef2ff,
      style: 'gothic',
    },
  },
  {
    name: '虛空古都',
    skyHex: 0x12081f,
    fogHex: 0x190b2b,
    groundBase: '#180f28',
    groundSpeckA: 'rgba(164, 74, 255, 0.18)',
    groundSpeckB: 'rgba(40, 14, 68, 0.28)',
    gridLine: 'rgba(205, 112, 255, 0.17)',
    pillarColor: 0x2c1b44,
    crystalColors: [0xc77dff, 0xff4d94, 0x7b2cbf],
    rockColor: 0x241538,
    treeLeafColor: 0x4a1e6b,
    treeLeafEmissive: 0x7a24a8,
    borderColor: 0xc77dff,
    altarPrimary: 0x9d4edd,
    altarSecondary: 0xff8fab,
    buildingTheme: {
      wallColor: 0x291742,
      trimColor: 0x472870,
      roofColor: 0x1a0d2e,
      windowGlow: 0xe07aff,
      style: 'gothic',
    },
  },
  {
    name: '翡翠閣樓',
    skyHex: 0x071914,
    fogHex: 0x0a231c,
    groundBase: '#0f251e',
    groundSpeckA: 'rgba(46, 196, 142, 0.17)',
    groundSpeckB: 'rgba(14, 48, 36, 0.28)',
    gridLine: 'rgba(72, 232, 168, 0.16)',
    pillarColor: 0x1b3a30,
    crystalColors: [0x2de2a8, 0x80ffdb, 0x52b788],
    rockColor: 0x183028,
    treeLeafColor: 0x185a43,
    treeLeafEmissive: 0x1d7a59,
    borderColor: 0x2de2a8,
    altarPrimary: 0x2de2a8,
    altarSecondary: 0xd8f3dc,
    buildingTheme: {
      wallColor: 0x17382e,
      trimColor: 0x2b6352,
      roofColor: 0x112b23,
      windowGlow: 0x6dffcf,
      style: 'pagoda',
    },
  },
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 無限關卡自動生成開放式都市戰場（含 40 棟可破壞多層建築）
 */
export class OpenWorldMap {
  public readonly mapRadius = 112;
  public readonly colliders: ObstacleCollider[] = [];
  public readonly buildings: DestructibleBuilding[] = [];
  public destroyedBuildingsCount = 0;
  public currentStage = 1;
  public currentStageSeed = 1001;
  public currentBiome: BiomeDefinition = BIOMES[0];

  private readonly scene: THREE.Scene;
  private stageGroup = new THREE.Group();
  private altarMat!: THREE.ShaderMaterial;
  private floatingCrystals: THREE.Mesh[] = [];
  private ambientDust!: THREE.Points;
  private stageDisposables: Array<{ dispose: () => void }> = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.scene.add(this.stageGroup);
    this.generateStage(1, 1001);
  }

  public generateStage(stage: number, seed: number): BiomeDefinition {
    this.disposeStageGroup();

    this.currentStage = stage;
    this.currentStageSeed = seed;
    const biome = BIOMES[(Math.max(1, stage) - 1) % BIOMES.length];
    this.currentBiome = biome;
    const rand = mulberry32(seed);

    this.scene.background = new THREE.Color(biome.skyHex);
    this.scene.fog = new THREE.FogExp2(biome.fogHex, 0.0088);

    // 1. 地面紋理
    const groundTex = this.createGroundTexture(biome, rand);
    const groundGeo = new THREE.CircleGeometry(this.mapRadius + 18, 72);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.84,
      metalness: 0.14,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    this.stageGroup.add(ground);
    this.stageDisposables.push(groundTex, groundGeo, groundMat);

    // 2. 中央祭壇魔法陣
    this.altarMat = createMagicCircleMaterial(biome.altarPrimary, biome.altarSecondary);
    const altarGeo = new THREE.PlaneGeometry(14, 14);
    altarGeo.rotateX(-Math.PI / 2);
    const altar = new THREE.Mesh(altarGeo, this.altarMat);
    altar.position.y = 0.05;
    this.stageGroup.add(altar);
    this.stageDisposables.push(altarGeo, this.altarMat);

    // 3. 40 棟高密度可破壞城區建築（內環 10 棟 + 中環 14 棟 + 外環 16 棟）
    this.buildDestructibleCity(biome, stage, rand);

    // 4. 遠古符文石柱與浮空水晶
    this.buildRunePillars(biome, rand);

    // 5. 岩石與魔晶靈樹
    this.buildInstancedProps(biome, rand);

    // 6. 邊界結界環
    const borderGeo = new THREE.RingGeometry(this.mapRadius - 0.5, this.mapRadius + 0.5, 96);
    borderGeo.rotateX(-Math.PI / 2);
    const borderMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(biome.borderColor).multiplyScalar(1.9),
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const border = new THREE.Mesh(borderGeo, borderMat);
    border.position.y = 0.12;
    this.stageGroup.add(border);
    this.stageDisposables.push(borderGeo, borderMat);

    // 7. 漂浮星塵
    this.ambientDust = this.createAmbientDust(biome, rand);
    this.stageGroup.add(this.ambientDust);

    return biome;
  }

  private buildDestructibleCity(biome: BiomeDefinition, stage: number, rand: () => number): void {
    const theme = biome.buildingTheme;
    const facadeTex = ProceduralBuildingFactory.createFacadeTexture(
      theme.wallColor,
      theme.windowGlow,
      rand,
    );
    const trimMat = new THREE.MeshStandardMaterial({
      color: theme.trimColor,
      roughness: 0.55,
      metalness: 0.35,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: theme.roofColor,
      roughness: 0.45,
      metalness: 0.45,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(theme.windowGlow).multiplyScalar(2.1),
    });
    const rubbleGeo = new THREE.DodecahedronGeometry(1.0, 0);
    const rubbleMat = new THREE.MeshStandardMaterial({
      color: theme.roofColor,
      emissive: new THREE.Color(theme.windowGlow),
      emissiveIntensity: 0.18,
      roughness: 0.92,
    });
    this.stageDisposables.push(facadeTex, trimMat, roofMat, glowMat, rubbleGeo, rubbleMat);

    // 三環高密度都市配置：內環拉近至 23m，一開場舉目即是高聳城樓！
    const rings = [
      { count: 10, radius: 24, jitter: 3.5, minFloors: 3, maxFloors: 4, minW: 5.8, maxW: 8.2 },
      { count: 14, radius: 49, jitter: 5.5, minFloors: 4, maxFloors: 6, minW: 7.4, maxW: 10.6 },
      { count: 16, radius: 80, jitter: 6.5, minFloors: 5, maxFloors: 8, minW: 8.8, maxW: 12.8 },
    ];

    let nextId = 1;
    const stageHpScale = 1 + (stage - 1) * 0.22;

    for (const ring of rings) {
      const startAngle = rand() * Math.PI * 2;
      for (let i = 0; i < ring.count; i++) {
        const angle = startAngle + (i / ring.count) * Math.PI * 2 + (rand() - 0.5) * 0.14;
        const dist = ring.radius + (rand() - 0.5) * ring.jitter * 2;
        const x = Math.cos(angle) * dist;
        const z = Math.sin(angle) * dist;

        const width = ring.minW + rand() * (ring.maxW - ring.minW);
        const depth = ring.minW + rand() * (ring.maxW - ring.minW);
        const floors = ring.minFloors + Math.floor(rand() * (ring.maxFloors - ring.minFloors + 1));
        const floorHeight = 3.0;

        // 避開與既有建築重疊
        if (this.isInsideAnyBuilding(x, z, Math.max(width, depth) * 0.52 + 2.4)) {
          continue;
        }

        // 每棟建築獨立 wallMat（共用同一張貼圖零顯存浪費，卻能單獨閃白與焦黑受損！）
        const wallMat = new THREE.MeshStandardMaterial({
          map: facadeTex,
          emissiveMap: facadeTex,
          emissive: new THREE.Color(theme.windowGlow),
          emissiveIntensity: 0.42,
          roughness: 0.65,
          metalness: 0.2,
        });
        this.stageDisposables.push(wallMat);

        const bldg = ProceduralBuildingFactory.buildBuilding({
          width,
          depth,
          floors,
          floorHeight,
          theme,
          wallMat,
          trimMat,
          roofMat,
          glowMat,
          disposables: this.stageDisposables,
        });
        bldg.position.set(x, 0, z);
        this.stageGroup.add(bldg);

        // 倒塌後的廢墟碎石堆（平時隱藏）
        const rubbleMesh = new THREE.Mesh(rubbleGeo, rubbleMat);
        rubbleMesh.position.set(x, 0.35, z);
        rubbleMesh.scale.set(width * 0.52, 0.55, depth * 0.52);
        rubbleMesh.rotation.y = rand() * Math.PI;
        rubbleMesh.visible = false;
        this.stageGroup.add(rubbleMesh);

        const maxHp = Math.round((190 + floors * 52) * stageHpScale);
        this.buildings.push({
          id: nextId++,
          x,
          z,
          halfW: width * 0.5 + 0.35,
          halfD: depth * 0.5 + 0.35,
          height: floors * floorHeight + 3,
          floors,
          hp: maxHp,
          maxHp,
          alive: true,
          collapsing: false,
          collapseProgress: 0,
          tiltDirX: (rand() - 0.5) * 2,
          tiltDirZ: (rand() - 0.5) * 2,
          hitFlashTimer: 0,
          shakeTimer: 0,
          smokeTimer: 0,
          baseEmissiveColor: new THREE.Color(theme.windowGlow),
          mesh: bldg,
          wallMat,
          rubbleMesh,
        });
      }
    }
  }

  /** 對單棟建築造成傷害並檢查是否崩塌 */
  private applyDamageToBuilding(
    b: DestructibleBuilding,
    rawDamage: number,
    callbacks: BuildingDamageCallbacks,
  ): void {
    if (!b.alive || rawDamage <= 0) return;
    const dmg = Math.max(1, Math.round(rawDamage));
    b.hp -= dmg;
    b.hitFlashTimer = 0.12;
    b.shakeTimer = 0.18;
    callbacks.onBuildingHit(b, dmg);

    if (b.hp <= 0) {
      b.hp = 0;
      b.alive = false;
      b.collapsing = true;
      b.collapseProgress = 0;
      b.rubbleMesh.visible = true;
      this.destroyedBuildingsCount += 1;
      callbacks.onBuildingDestroyed(b);
    }
  }

  /** 圓形範圍技能對建築造成傷害（隕石、雷霆新星、箭雨、劍刃風暴、Boss 震地） */
  public damageBuildingsInRadius(
    x: number,
    z: number,
    radius: number,
    rawDamage: number,
    callbacks: BuildingDamageCallbacks,
  ): void {
    const rSq = radius * radius;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b.alive) continue;
      const cx = Math.max(b.x - b.halfW, Math.min(x, b.x + b.halfW));
      const cz = Math.max(b.z - b.halfD, Math.min(z, b.z + b.halfD));
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz <= rSq) {
        this.applyDamageToBuilding(b, rawDamage, callbacks);
      }
    }
  }

  /** 扇形近戰技能對建築造成傷害（雙刀血影連斬） */
  public damageBuildingsInCone(
    ox: number,
    oz: number,
    dirX: number,
    dirZ: number,
    radius: number,
    halfAngleRad: number,
    rawDamage: number,
    callbacks: BuildingDamageCallbacks,
  ): void {
    const cosLim = Math.cos(halfAngleRad);
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b.alive) continue;
      const cx = Math.max(b.x - b.halfW, Math.min(ox, b.x + b.halfW));
      const cz = Math.max(b.z - b.halfD, Math.min(oz, b.z + b.halfD));
      const dx = cx - ox;
      const dz = cz - oz;
      const dSq = dx * dx + dz * dz;
      if (dSq > radius * radius) continue;
      if (dSq < 1.5) {
        this.applyDamageToBuilding(b, rawDamage, callbacks);
        continue;
      }
      const d = Math.sqrt(dSq);
      if ((dx * dirX + dz * dirZ) / d >= cosLim) {
        this.applyDamageToBuilding(b, rawDamage, callbacks);
      }
    }
  }

  /** 直線光束技能對建築造成傷害（極光貫穿炮） */
  public damageBuildingsInLine(
    sx: number,
    sz: number,
    dirX: number,
    dirZ: number,
    length: number,
    halfWidth: number,
    rawDamage: number,
    callbacks: BuildingDamageCallbacks,
  ): void {
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b.alive) continue;
      const rx = b.x - sx;
      const rz = b.z - sz;
      const proj = rx * dirX + rz * dirZ;
      const approxR = Math.max(b.halfW, b.halfD);
      if (proj < -approxR || proj > length + approxR) continue;
      const px = rx - dirX * proj;
      const pz = rz - dirZ * proj;
      const lim = halfWidth + approxR;
      if (px * px + pz * pz <= lim * lim) {
        this.applyDamageToBuilding(b, rawDamage, callbacks);
      }
    }
  }

  /** 投射物命中建築檢測（回傳是否命中了任一棟建築） */
  public hitBuildingWithProjectile(
    x: number,
    z: number,
    radius: number,
    rawDamage: number,
    hitBuildingIds: Set<number>,
    callbacks: BuildingDamageCallbacks,
  ): DestructibleBuilding | null {
    const rSq = radius * radius;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b.alive || hitBuildingIds.has(b.id)) continue;
      const cx = Math.max(b.x - b.halfW, Math.min(x, b.x + b.halfW));
      const cz = Math.max(b.z - b.halfD, Math.min(z, b.z + b.halfD));
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz <= rSq) {
        hitBuildingIds.add(b.id);
        this.applyDamageToBuilding(b, rawDamage, callbacks);
        return b;
      }
    }
    return null;
  }

  private isInsideAnyBuilding(x: number, z: number, pad = 2.4): boolean {
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (Math.abs(x - b.x) < b.halfW + pad && Math.abs(z - b.z) < b.halfD + pad) {
        return true;
      }
    }
    return false;
  }

  private disposeStageGroup(): void {
    this.scene.remove(this.stageGroup);
    for (const d of this.stageDisposables) {
      d.dispose();
    }
    this.stageDisposables.length = 0;
    this.floatingCrystals.length = 0;
    this.colliders.length = 0;
    this.buildings.length = 0;
    this.stageGroup = new THREE.Group();
    this.scene.add(this.stageGroup);
  }

  private createGroundTexture(biome: BiomeDefinition, rand: () => number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = biome.groundBase;
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 3200; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const r = 1 + rand() * 3.8;
      ctx.fillStyle = rand() < 0.5 ? biome.groundSpeckA : biome.groundSpeckB;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = biome.gridLine;
    ctx.lineWidth = 2;
    const step = 64;
    for (let i = 0; i <= 512; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(34, 34);
    tex.anisotropy = 4;
    return tex;
  }

  private buildRunePillars(biome: BiomeDefinition, rand: () => number): void {
    const stoneMat = new THREE.MeshStandardMaterial({
      color: biome.pillarColor,
      roughness: 0.72,
      metalness: 0.28,
    });
    const pillarGeo = new THREE.CylinderGeometry(1.05, 1.35, 7.0, 6);
    const crystalGeo = new THREE.OctahedronGeometry(0.85, 0);
    this.stageDisposables.push(stoneMat, pillarGeo, crystalGeo);

    const ringConfigs = [
      { count: 6, radius: 16, color: biome.crystalColors[0] },
      { count: 10, radius: 64, color: biome.crystalColors[1] },
      { count: 12, radius: 98, color: biome.crystalColors[2] },
    ];

    for (const cfg of ringConfigs) {
      const crystalMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(cfg.color).multiplyScalar(2.1),
      });
      this.stageDisposables.push(crystalMat);
      const baseOffset = rand() * Math.PI * 2;

      for (let i = 0; i < cfg.count; i++) {
        const angle = baseOffset + (i / cfg.count) * Math.PI * 2 + (rand() - 0.5) * 0.2;
        const r = cfg.radius + (rand() - 0.5) * 3;
        const x = Math.cos(angle) * r;
        const z = Math.sin(angle) * r;
        if (this.isInsideAnyBuilding(x, z, 2.5)) continue;

        const pillar = new THREE.Mesh(pillarGeo, stoneMat);
        pillar.position.set(x, 3.5, z);
        pillar.castShadow = true;
        pillar.receiveShadow = true;
        this.stageGroup.add(pillar);

        const crystal = new THREE.Mesh(crystalGeo, crystalMat);
        crystal.position.set(x, 8.5, z);
        crystal.userData.baseY = 8.5;
        crystal.userData.phase = rand() * Math.PI * 2;
        this.stageGroup.add(crystal);
        this.floatingCrystals.push(crystal);

        this.colliders.push({ x, z, radius: 1.45 });
      }
    }
  }

  private buildInstancedProps(biome: BiomeDefinition, rand: () => number): void {
    const rockCount = 55;
    const treeCount = 55;
    const dummy = new THREE.Object3D();

    const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: biome.rockColor,
      roughness: 0.88,
      metalness: 0.14,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    this.stageDisposables.push(rockGeo, rockMat);

    for (let i = 0; i < rockCount; i++) {
      let x = 0;
      let z = 0;
      let tries = 0;
      do {
        const angle = rand() * Math.PI * 2;
        const dist = 18 + rand() * (this.mapRadius - 22);
        x = Math.cos(angle) * dist;
        z = Math.sin(angle) * dist;
        tries++;
      } while (this.isInsideAnyBuilding(x, z, 2.4) && tries < 10);

      const scale = 0.8 + rand() * 1.5;
      dummy.position.set(x, scale * 0.45, z);
      dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      dummy.scale.set(scale * 1.2, scale * 0.72, scale);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      if (scale > 1.6) {
        this.colliders.push({ x, z, radius: scale * 0.78 });
      }
    }
    this.stageGroup.add(rocks);

    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.38, 3.2, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x261f33, roughness: 0.9 });
    const leafGeo = new THREE.ConeGeometry(1.9, 4.4, 7);
    const leafMat = new THREE.MeshStandardMaterial({
      color: biome.treeLeafColor,
      emissive: biome.treeLeafEmissive,
      emissiveIntensity: 0.45,
      roughness: 0.6,
    });
    this.stageDisposables.push(trunkGeo, trunkMat, leafGeo, leafMat);

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, treeCount);
    trunks.castShadow = true;
    leaves.castShadow = true;

    for (let i = 0; i < treeCount; i++) {
      let x = 0;
      let z = 0;
      let tries = 0;
      do {
        const angle = rand() * Math.PI * 2;
        const dist = 20 + rand() * (this.mapRadius - 24);
        x = Math.cos(angle) * dist;
        z = Math.sin(angle) * dist;
        tries++;
      } while (this.isInsideAnyBuilding(x, z, 2.8) && tries < 10);

      const s = 0.85 + rand() * 0.85;
      dummy.position.set(x, 1.6 * s, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 4.3 * s, z);
      dummy.updateMatrix();
      leaves.setMatrixAt(i, dummy.matrix);

      this.colliders.push({ x, z, radius: 0.68 * s });
    }

    this.stageGroup.add(trunks, leaves);
  }

  private createAmbientDust(biome: BiomeDefinition, rand: () => number): THREE.Points {
    const count = 420;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const r = rand() * this.mapRadius;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = 0.6 + rand() * 14;
      positions[i * 3 + 2] = Math.sin(a) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: biome.crystalColors[1],
      size: 0.3,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.stageDisposables.push(geo, mat);
    return new THREE.Points(geo, mat);
  }

  public resolvePosition(pos: THREE.Vector3, entityRadius: number): void {
    const maxR = this.mapRadius - entityRadius;
    const distSq = pos.x * pos.x + pos.z * pos.z;
    if (distSq > maxR * maxR) {
      const dist = Math.sqrt(distSq);
      pos.x = (pos.x / dist) * maxR;
      pos.z = (pos.z / dist) * maxR;
    }

    // 僅對「尚未倒塌」的可破壞建築執行碰撞（建築倒塌瞬間即變為可通行廢墟！）
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b.alive) continue;
      const clampedX = Math.max(b.x - b.halfW, Math.min(pos.x, b.x + b.halfW));
      const clampedZ = Math.max(b.z - b.halfD, Math.min(pos.z, b.z + b.halfD));
      const dx = pos.x - clampedX;
      const dz = pos.z - clampedZ;
      const dSq = dx * dx + dz * dz;

      if (dSq < entityRadius * entityRadius) {
        if (dSq > 0.00001) {
          const d = Math.sqrt(dSq);
          const push = entityRadius - d;
          pos.x += (dx / d) * push;
          pos.z += (dz / d) * push;
        } else {
          const penX = b.halfW + entityRadius - Math.abs(pos.x - b.x);
          const penZ = b.halfD + entityRadius - Math.abs(pos.z - b.z);
          if (penX < penZ) {
            pos.x += pos.x >= b.x ? penX : -penX;
          } else {
            pos.z += pos.z >= b.z ? penZ : -penZ;
          }
        }
      }
    }

    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const minD = c.radius + entityRadius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        const push = minD - d;
        pos.x += (dx / d) * push;
        pos.z += (dz / d) * push;
      }
    }
  }

  public update(
    time: number,
    dt: number,
    onBuildingSmoke?: (pos: THREE.Vector3, collapsing: boolean) => void,
  ): void {
    this.altarMat.uniforms.uTime.value = time;
    this.ambientDust.rotation.y += dt * 0.015;
    for (const crystal of this.floatingCrystals) {
      crystal.rotation.y += dt * 1.4;
      crystal.position.y =
        (crystal.userData.baseY as number) +
        Math.sin(time * 2.2 + (crystal.userData.phase as number)) * 0.45;
    }

    // 更新 40 棟建築的受擊震動、閃白、半血冒煙與整棟崩塌動畫
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];

      if (b.alive) {
        if (b.hitFlashTimer > 0) {
          b.hitFlashTimer -= dt;
          b.wallMat.emissive.setHex(0xffe0b2);
          b.wallMat.emissiveIntensity = 1.9;
        } else {
          const damaged = b.hp < b.maxHp * 0.5;
          if (damaged) {
            b.wallMat.emissive.setHex(0xff4800);
            b.wallMat.emissiveIntensity = 0.55 + Math.sin(time * 9 + b.id) * 0.2;
            b.smokeTimer -= dt;
            if (b.smokeTimer <= 0) {
              b.smokeTimer = 0.28 + Math.random() * 0.25;
              onBuildingSmoke?.(new THREE.Vector3(b.x, b.height * 0.55, b.z), false);
            }
          } else {
            b.wallMat.emissive.copy(b.baseEmissiveColor);
            b.wallMat.emissiveIntensity = 0.42;
          }
        }

        if (b.shakeTimer > 0) {
          b.shakeTimer -= dt;
          b.mesh.position.set(
            b.x + (Math.random() - 0.5) * 0.42,
            0,
            b.z + (Math.random() - 0.5) * 0.42,
          );
        } else {
          b.mesh.position.set(b.x, 0, b.z);
        }
      } else if (b.collapsing) {
        b.collapseProgress += dt / 1.15;
        const p = Math.min(1, b.collapseProgress);
        const ease = p * p;

        // 整棟大樓傾斜震顫並轟然下沉坍塌
        b.mesh.position.set(
          b.x + (Math.random() - 0.5) * 0.65 * (1 - p),
          -ease * (b.height + 2.5),
          b.z + (Math.random() - 0.5) * 0.65 * (1 - p),
        );
        b.mesh.rotation.x = ease * b.tiltDirX * 0.45;
        b.mesh.rotation.z = ease * b.tiltDirZ * 0.45;

        b.smokeTimer -= dt;
        if (b.smokeTimer <= 0) {
          b.smokeTimer = 0.08;
          onBuildingSmoke?.(new THREE.Vector3(b.x, Math.max(1, (1 - ease) * b.height * 0.6), b.z), true);
        }

        if (p >= 1) {
          b.collapsing = false;
          b.mesh.visible = false;
        }
      }
    }
  }
}
