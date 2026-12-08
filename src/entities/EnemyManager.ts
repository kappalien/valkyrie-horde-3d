import * as THREE from 'three';
import { DIFFICULTIES, type DifficultyConfig } from '../core/Difficulty';
import { SpatialGrid, type SpatialEntity } from '../core/SpatialGrid';
import type { OpenWorldMap } from '../world/OpenWorldMap';

export type EnemyArchetype = 'swarmer' | 'bruiser' | 'stalker' | 'elite' | 'boss';
export type StagePhase = 'horde' | 'boss' | 'clearing';

export interface EnemyEntity extends SpatialEntity {
  archetype: EnemyArchetype;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  scale: number;
  xpValue: number;
  baseColor: THREE.Color;
  vx: number;
  vz: number;
  targetX: number;
  targetZ: number;
  hitFlashTimer: number;
  phase: number;
  yaw: number;
  bossName?: string;
}

export interface ServerEnemyDTO {
  id: number;
  arch: EnemyArchetype;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  scale: number;
  radius: number;
  dmg: number;
  bossName?: string;
}

export interface StageCallbacks {
  onPlayerContactDamage: (dmg: number) => void;
  onBossSpawned: (boss: EnemyEntity) => void;
  onBossTelegraph: (pos: THREE.Vector3, radius: number) => void;
  onBossSlam: (pos: THREE.Vector3, radius: number, damage: number) => void;
  onBossDefeated: (boss: EnemyEntity, nextStage: number) => void;
  onStageAdvance: (nextStage: number, seed: number) => void;
}

interface ArchetypeConfig {
  hp: number;
  speed: number;
  damage: number;
  radius: number;
  scale: number;
  xpValue: number;
  color: number;
}

const ARCHETYPES: Record<EnemyArchetype, ArchetypeConfig> = {
  swarmer: {
    hp: 46,
    speed: 5.5,
    damage: 10,
    radius: 0.72,
    scale: 0.92,
    xpValue: 10,
    color: 0x9d4edd,
  },
  stalker: {
    hp: 38,
    speed: 7.4,
    damage: 12,
    radius: 0.65,
    scale: 0.82,
    xpValue: 13,
    color: 0x00b4d8,
  },
  bruiser: {
    hp: 118,
    speed: 4.1,
    damage: 18,
    radius: 1.05,
    scale: 1.38,
    xpValue: 24,
    color: 0xe85d04,
  },
  elite: {
    hp: 380,
    speed: 4.5,
    damage: 24,
    radius: 1.5,
    scale: 2.0,
    xpValue: 75,
    color: 0xffbe0b,
  },
  boss: {
    hp: 960,
    speed: 4.7,
    damage: 26,
    radius: 2.35,
    scale: 3.1,
    xpValue: 260,
    color: 0xff1e56,
  },
};

const BOSS_TITLES = [
  '深淵魔將',
  '熔核毀滅者',
  '極霜暴君',
  '虛空吞噬者',
  '翠影災厄王',
  '星辰審判者',
  '煉獄魔神',
];

/**
 * 無限關卡敵潮與每波專屬 Boss 管理器
 * - 支援單人本地權威模式與多人伺服器同步模式（remoteSyncMode）
 * - 每關清怪達標後必定降臨 1 隻隨關卡無限增強的領域 Boss，擊倒後自動生成下一關卡！
 */
export class EnemyManager {
  public readonly maxEnemies = 320;
  public readonly enemies: EnemyEntity[] = [];
  public readonly grid = new SpatialGrid<EnemyEntity>(6.5);

  public activeCount = 0;
  public totalKills = 0;
  public stage = 1;
  public stageKills = 0;
  public stageQuota = 26;
  public stagePhase: StagePhase = 'horde';
  public stageTransitionTimer = 0;
  public elapsedTime = 0;
  public remoteSyncMode = false;
  public difficulty: DifficultyConfig = DIFFICULTIES.normal;

  private spawnTimer = 0;
  private eliteTimer = 18;
  private bossSkillTimer = 4.5;
  private bossTelegraphTimer = 0;
  private bossTelegraphPos = new THREE.Vector3();
  private bossTelegraphRadius = 8.5;

  private readonly bodyMesh: THREE.InstancedMesh;
  private readonly coreMesh: THREE.InstancedMesh;
  private readonly bossMeshGroup: THREE.Group;
  private readonly bossArmorMat: THREE.MeshStandardMaterial;
  private readonly bossHaloMesh: THREE.Mesh;
  private readonly bossCrownMesh: THREE.Mesh;

  private readonly dummy = new THREE.Object3D();
  private readonly tempColor = new THREE.Color();
  private readonly whiteFlash = new THREE.Color(3.2, 3.2, 3.2);
  private readonly queryBuffer: EnemyEntity[] = [];

  constructor(private readonly scene: THREE.Scene) {
    const bodyGeo = new THREE.ConeGeometry(0.68, 1.7, 6);
    bodyGeo.translate(0, 0.85, 0);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.3,
    });

    const coreGeo = new THREE.OctahedronGeometry(0.28, 0);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    this.bodyMesh = new THREE.InstancedMesh(bodyGeo, bodyMat, this.maxEnemies);
    this.bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.bodyMesh.frustumCulled = false;

    this.coreMesh = new THREE.InstancedMesh(coreGeo, coreMat, this.maxEnemies);
    this.coreMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coreMesh.frustumCulled = false;

    // 專屬關卡 Boss 霸氣複合 3D 模型（暗黑鎧甲巨魔 + 旋轉發光王冠與魔環）
    this.bossMeshGroup = new THREE.Group();
    this.bossMeshGroup.visible = false;
    this.bossArmorMat = new THREE.MeshStandardMaterial({
      color: 0x241226,
      emissive: 0x7209b7,
      emissiveIntensity: 0.65,
      roughness: 0.28,
      metalness: 0.65,
    });
    const bossTorso = new THREE.Mesh(new THREE.OctahedronGeometry(1.45, 1), this.bossArmorMat);
    bossTorso.position.y = 2.4;
    bossTorso.scale.set(1.05, 1.45, 1.05);
    bossTorso.castShadow = true;

    const bossCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.75, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2e63).multiplyScalar(2.6) }),
    );
    bossCore.position.set(0, 2.55, 1.05);

    this.bossCrownMesh = new THREE.Mesh(
      new THREE.TorusKnotGeometry(0.95, 0.14, 42, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffbe0b).multiplyScalar(2.3) }),
    );
    this.bossCrownMesh.position.y = 4.65;

    this.bossHaloMesh = new THREE.Mesh(
      new THREE.TorusGeometry(2.35, 0.08, 8, 36),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1e56).multiplyScalar(2.4) }),
    );
    this.bossHaloMesh.rotation.x = Math.PI / 2;
    this.bossHaloMesh.position.y = 2.4;

    // 雙巨角
    const hornGeo = new THREE.ConeGeometry(0.32, 1.65, 6);
    const hornMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff4d6d).multiplyScalar(2.2) });
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(hornGeo, hornMat);
      horn.position.set(side * 1.15, 3.85, 0.25);
      horn.rotation.z = -side * 0.55;
      this.bossMeshGroup.add(horn);
    }

    this.bossMeshGroup.add(bossTorso, bossCore, this.bossCrownMesh, this.bossHaloMesh);
    this.scene.add(this.bodyMesh, this.coreMesh, this.bossMeshGroup);

    for (let i = 0; i < this.maxEnemies; i++) {
      this.enemies.push({
        id: i,
        archetype: 'swarmer',
        x: 0,
        z: 0,
        targetX: 0,
        targetZ: 0,
        radius: 0.72,
        alive: false,
        hp: 0,
        maxHp: 1,
        speed: 5,
        damage: 10,
        scale: 1,
        xpValue: 10,
        baseColor: new THREE.Color(0x9d4edd),
        vx: 0,
        vz: 0,
        hitFlashTimer: 0,
        phase: Math.random() * Math.PI * 2,
        yaw: 0,
      });
      this.hideInstance(i);
    }

    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.coreMesh.instanceMatrix.needsUpdate = true;
  }

  private hideInstance(index: number): void {
    this.dummy.position.set(0, -999, 0);
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    this.bodyMesh.setMatrixAt(index, this.dummy.matrix);
    this.coreMesh.setMatrixAt(index, this.dummy.matrix);
  }

  public getActiveBoss(): EnemyEntity | null {
    for (let i = 0; i < this.maxEnemies; i++) {
      const e = this.enemies[i];
      if (e.alive && e.archetype === 'boss') return e;
    }
    return null;
  }

  public setDifficulty(diff: DifficultyConfig): void {
    this.difficulty = diff;
  }

  public reset(): void {
    this.activeCount = 0;
    this.totalKills = 0;
    this.stage = 1;
    this.stageKills = 0;
    this.stageQuota = 26;
    this.stagePhase = 'horde';
    this.stageTransitionTimer = 0;
    this.elapsedTime = 0;
    this.spawnTimer = 0;
    this.eliteTimer = 16;
    this.bossSkillTimer = 4.2;
    this.bossTelegraphTimer = 0;
    this.bossMeshGroup.visible = false;
    this.grid.clear();
    for (let i = 0; i < this.maxEnemies; i++) {
      this.enemies[i].alive = false;
      this.hideInstance(i);
    }
    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.coreMesh.instanceMatrix.needsUpdate = true;
  }

  /** 開始指定關卡（單人模式進入下一關時呼叫） */
  public startStage(stage: number, playerPos: THREE.Vector3, map: OpenWorldMap): void {
    this.stage = stage;
    this.stageKills = 0;
    this.stageQuota = 26 + (stage - 1) * 8;
    this.stagePhase = 'horde';
    this.stageTransitionTimer = 0;
    this.bossTelegraphTimer = 0;
    this.bossMeshGroup.visible = false;

    // 清除上一關殘留怪物
    this.activeCount = 0;
    for (let i = 0; i < this.maxEnemies; i++) {
      this.enemies[i].alive = false;
      this.hideInstance(i);
    }
    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.coreMesh.instanceMatrix.needsUpdate = true;

    this.spawnInitialHorde(playerPos, map);
  }

  public spawnInitialHorde(playerPos: THREE.Vector3, map: OpenWorldMap): void {
    const initCount = Math.min(85, 38 + this.stage * 5);
    for (let i = 0; i < initCount; i++) {
      const arch: EnemyArchetype = i % 6 === 0 ? 'bruiser' : i % 3 === 0 ? 'stalker' : 'swarmer';
      this.spawnOneAround(playerPos, map, arch, 18, 38);
    }
  }

  private findFreeSlot(): EnemyEntity | null {
    for (let i = 0; i < this.maxEnemies; i++) {
      if (!this.enemies[i].alive) return this.enemies[i];
    }
    return null;
  }

  private spawnOneAround(
    center: THREE.Vector3,
    map: OpenWorldMap,
    archetype: EnemyArchetype,
    minDist = 24,
    maxDist = 42,
  ): EnemyEntity | null {
    const slot = this.findFreeSlot();
    if (!slot) return null;

    const cfg = ARCHETYPES[archetype];
    const hpGrowth =
      archetype === 'boss'
        ? Math.pow(1.34, this.stage - 1)
        : Math.pow(1.22, this.stage - 1);
    const dmgGrowth = 1 + (this.stage - 1) * (archetype === 'boss' ? 0.22 : 0.14);
    const speedGrowth = 1 + Math.min(0.65, (this.stage - 1) * 0.04);

    const angle = Math.random() * Math.PI * 2;
    const dist = minDist + Math.random() * (maxDist - minDist);
    const pos = new THREE.Vector3(
      center.x + Math.cos(angle) * dist,
      0,
      center.z + Math.sin(angle) * dist,
    );
    map.resolvePosition(pos, cfg.radius);

    slot.alive = true;
    slot.archetype = archetype;
    slot.x = pos.x;
    slot.z = pos.z;
    slot.targetX = pos.x;
    slot.targetZ = pos.z;
    slot.radius = archetype === 'boss' ? Math.min(3.4, cfg.radius + (this.stage - 1) * 0.06) : cfg.radius;
    slot.maxHp = Math.round(cfg.hp * hpGrowth * this.difficulty.enemyHpMult);
    slot.hp = slot.maxHp;
    slot.speed = cfg.speed * speedGrowth * this.difficulty.enemySpeedMult;
    slot.damage = Math.round(cfg.damage * dmgGrowth * this.difficulty.enemyDmgMult);
    slot.scale = archetype === 'boss' ? Math.min(1.65, 1 + (this.stage - 1) * 0.04) : cfg.scale;
    slot.xpValue = Math.round(cfg.xpValue * (1 + (this.stage - 1) * 0.25));
    slot.baseColor.setHex(cfg.color);
    slot.vx = 0;
    slot.vz = 0;
    slot.hitFlashTimer = 0;
    slot.phase = Math.random() * Math.PI * 2;
    if (archetype === 'boss') {
      const title = BOSS_TITLES[(this.stage - 1) % BOSS_TITLES.length];
      slot.bossName = `${title} Lv.${this.stage}`;
    } else {
      slot.bossName = undefined;
    }

    this.activeCount += 1;
    return slot;
  }

  /** 多人連線模式：同步伺服器下發的敵潮與關卡狀態快照 */
  public applyServerSnapshot(payload: {
    stage: number;
    stageKills: number;
    stageQuota: number;
    stagePhase: StagePhase;
    enemies: ServerEnemyDTO[];
  }): void {
    this.stage = payload.stage;
    this.stageKills = payload.stageKills;
    this.stageQuota = payload.stageQuota;
    this.stagePhase = payload.stagePhase;

    const aliveIds = new Set<number>();
    for (const dto of payload.enemies) {
      if (dto.id < 0 || dto.id >= this.maxEnemies) continue;
      aliveIds.add(dto.id);
      const slot = this.enemies[dto.id];
      const wasAlive = slot.alive;

      slot.alive = true;
      slot.archetype = dto.arch;
      slot.targetX = dto.x;
      slot.targetZ = dto.z;
      if (!wasAlive) {
        slot.x = dto.x;
        slot.z = dto.z;
      }
      slot.hp = dto.hp;
      slot.maxHp = dto.maxHp;
      slot.scale = dto.scale;
      slot.radius = dto.radius;
      slot.damage = dto.dmg;
      slot.bossName = dto.bossName;
      slot.baseColor.setHex(ARCHETYPES[dto.arch].color);
    }

    let count = 0;
    for (let i = 0; i < this.maxEnemies; i++) {
      const e = this.enemies[i];
      if (!aliveIds.has(i)) {
        if (e.alive) {
          e.alive = false;
          this.hideInstance(i);
        }
      } else {
        count += 1;
      }
    }
    this.activeCount = count;
  }

  public applyDamage(
    enemy: EnemyEntity,
    amount: number,
    knockDir?: THREE.Vector3,
    knockForce = 5,
  ): boolean {
    if (!enemy.alive) return false;
    enemy.hitFlashTimer = 0.1;

    // 多人模式下，血量與擊殺由伺服器最終裁定（本地立即閃白與微擊退提供即時手感）
    if (this.remoteSyncMode) {
      enemy.hp = Math.max(1, enemy.hp - amount);
      return false;
    }

    enemy.hp -= amount;
    if (knockDir) {
      const resist =
        enemy.archetype === 'boss'
          ? 0.08
          : enemy.archetype === 'elite'
            ? 0.25
            : enemy.archetype === 'bruiser'
              ? 0.6
              : 1.0;
      enemy.vx += knockDir.x * knockForce * resist;
      enemy.vz += knockDir.z * knockForce * resist;
    }

    if (enemy.hp <= 0) {
      enemy.alive = false;
      this.activeCount = Math.max(0, this.activeCount - 1);
      this.totalKills += 1;
      if (this.stagePhase === 'horde') {
        this.stageKills += 1;
      }
      this.hideInstance(enemy.id);
      if (enemy.archetype === 'boss') {
        this.bossMeshGroup.visible = false;
      }
      return true;
    }
    return false;
  }

  public queryRadius(x: number, z: number, radius: number): EnemyEntity[] {
    return this.grid.queryRadius(x, z, radius, []);
  }

  public queryCone(
    ox: number,
    oz: number,
    dirX: number,
    dirZ: number,
    radius: number,
    halfAngleRad: number,
  ): EnemyEntity[] {
    const near = this.grid.queryRadius(ox, oz, radius, []);
    const cosLimit = Math.cos(halfAngleRad);
    return near.filter((e) => {
      const dx = e.x - ox;
      const dz = e.z - oz;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 2.2) return true;
      const len = Math.sqrt(lenSq);
      const dot = (dx * dirX + dz * dirZ) / len;
      return dot >= cosLimit;
    });
  }

  public queryLine(
    sx: number,
    sz: number,
    dirX: number,
    dirZ: number,
    length: number,
    halfWidth: number,
  ): EnemyEntity[] {
    const midX = sx + dirX * length * 0.5;
    const midZ = sz + dirZ * length * 0.5;
    const near = this.grid.queryRadius(midX, midZ, length * 0.55 + halfWidth, []);
    return near.filter((e) => {
      const rx = e.x - sx;
      const rz = e.z - sz;
      const proj = rx * dirX + rz * dirZ;
      if (proj < -0.5 || proj > length + e.radius) return false;
      const perpX = rx - dirX * proj;
      const perpZ = rz - dirZ * proj;
      const limit = halfWidth + e.radius;
      return perpX * perpX + perpZ * perpZ <= limit * limit;
    });
  }

  public findNearest(
    x: number,
    z: number,
    maxRange: number,
    excludeIds?: Set<number>,
  ): EnemyEntity | null {
    const near = this.grid.queryRadius(x, z, maxRange, []);
    let best: EnemyEntity | null = null;
    let bestSq = maxRange * maxRange;
    for (const e of near) {
      if (excludeIds?.has(e.id)) continue;
      const dx = e.x - x;
      const dz = e.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = e;
      }
    }
    return best;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    map: OpenWorldMap,
    callbacks: StageCallbacks,
  ): void {
    this.elapsedTime += dt;

    if (this.remoteSyncMode) {
      this.updateRemoteVisuals(dt, playerPos, callbacks.onPlayerContactDamage);
      return;
    }

    // ===== 單人模式：關卡推進與 Boss 邏輯 =====
    if (this.stagePhase === 'clearing') {
      this.stageTransitionTimer -= dt;
      if (this.stageTransitionTimer <= 0) {
        const nextStage = this.stage + 1;
        const nextSeed = Math.floor(Date.now() % 1000000) + nextStage * 7919;
        callbacks.onStageAdvance(nextStage, nextSeed);
        return;
      }
    } else if (this.stagePhase === 'horde' && this.stageKills >= this.stageQuota) {
      // 清怪達標：召喚本關專屬 Boss！
      const boss = this.spawnOneAround(playerPos, map, 'boss', 22, 28);
      if (boss) {
        this.stagePhase = 'boss';
        this.bossSkillTimer = 3.2;
        this.bossTelegraphTimer = 0;
        callbacks.onBossSpawned(boss);
      }
    } else if (this.stagePhase === 'boss') {
      const boss = this.getActiveBoss();
      if (!boss) {
        this.stagePhase = 'clearing';
        this.stageTransitionTimer = 3.4;
      } else {
        // Boss 定期發動範圍紅圈蓄力震波！
        if (this.bossTelegraphTimer > 0) {
          this.bossTelegraphTimer -= dt;
          if (this.bossTelegraphTimer <= 0) {
            callbacks.onBossSlam(
              this.bossTelegraphPos.clone(),
              this.bossTelegraphRadius,
              Math.round(boss.damage * 1.45),
            );
          }
        } else {
          this.bossSkillTimer -= dt;
          if (this.bossSkillTimer <= 0) {
            this.bossSkillTimer = Math.max(1.8, (5.2 - this.stage * 0.16) * this.difficulty.bossCdMult);
            this.bossTelegraphTimer = Math.max(0.75, 1.15 * this.difficulty.bossCdMult);
            this.bossTelegraphPos.set(boss.x, 0, boss.z);
            this.bossTelegraphRadius = Math.min(13, 8.2 + this.stage * 0.25);
            callbacks.onBossTelegraph(this.bossTelegraphPos.clone(), this.bossTelegraphRadius);
          }
        }
      }
    }

    // 敵潮持續補充（Boss 戰中也會少量增援小怪維持割草張力）
    if (this.stagePhase !== 'clearing') {
      const desiredCount =
        this.stagePhase === 'boss'
          ? Math.min(115, Math.round((26 + this.stage * 5) * this.difficulty.spawnDensityMult))
          : Math.min(285, Math.round((58 + this.stage * 18) * this.difficulty.spawnDensityMult));

      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.activeCount < desiredCount) {
        this.spawnTimer = Math.max(0.2, (0.72 - this.stage * 0.03) / this.difficulty.spawnDensityMult);
        const batchSize = Math.min(10, 4 + Math.floor(this.stage * 0.7));
        for (let b = 0; b < batchSize; b++) {
          const r = Math.random();
          const arch: EnemyArchetype =
            r < 0.62 ? 'swarmer' : r < 0.84 ? 'stalker' : 'bruiser';
          this.spawnOneAround(playerPos, map, arch, 25, 44);
        }
      }

      this.eliteTimer -= dt;
      if (this.eliteTimer <= 0 && this.stagePhase === 'horde') {
        this.eliteTimer = Math.max(12, 22 - this.stage * 0.7);
        this.spawnOneAround(playerPos, map, 'elite', 28, 38);
      }
    }

    // 重建空間網格
    this.grid.clear();
    for (let i = 0; i < this.maxEnemies; i++) {
      if (this.enemies[i].alive) {
        this.grid.insert(this.enemies[i]);
      }
    }

    const tempVec = new THREE.Vector3();
    let activeBossRef: EnemyEntity | null = null;

    for (let i = 0; i < this.maxEnemies; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;

      const dx = playerPos.x - e.x;
      const dz = playerPos.z - e.z;
      const distSq = dx * dx + dz * dz;
      const dist = Math.sqrt(distSq) || 0.001;

      if (dist > 68 && e.archetype !== 'boss') {
        const angle = Math.random() * Math.PI * 2;
        e.x = playerPos.x + Math.cos(angle) * 38;
        e.z = playerPos.z + Math.sin(angle) * 38;
      }

      const moveX = (dx / dist) * e.speed;
      const moveZ = (dz / dist) * e.speed;

      let sepX = 0;
      let sepZ = 0;
      if (e.archetype !== 'boss') {
        const neighbors = this.grid.queryRadius(e.x, e.z, e.radius * 2.0, this.queryBuffer);
        for (let n = 0; n < neighbors.length; n++) {
          const other = neighbors[n];
          if (other.id === e.id) continue;
          const ox = e.x - other.x;
          const oz = e.z - other.z;
          const odSq = ox * ox + oz * oz;
          const minSep = e.radius + other.radius;
          if (odSq < minSep * minSep && odSq > 0.0001) {
            const od = Math.sqrt(odSq);
            const push = (minSep - od) * 5.2;
            sepX += (ox / od) * push;
            sepZ += (oz / od) * push;
          }
        }
      }

      e.x += (moveX + sepX + e.vx) * dt;
      e.z += (moveZ + sepZ + e.vz) * dt;

      const damp = Math.exp(-8.5 * dt);
      e.vx *= damp;
      e.vz *= damp;

      tempVec.set(e.x, 0, e.z);
      map.resolvePosition(tempVec, e.radius);
      e.x = tempVec.x;
      e.z = tempVec.z;

      if (dist < e.radius + 0.72) {
        callbacks.onPlayerContactDamage(e.damage);
      }

      e.yaw = Math.atan2(dx, dz);

      if (e.archetype === 'boss') {
        activeBossRef = e;
        this.hideInstance(i);
      } else {
        this.writeInstancedEnemy(i, e, dt);
      }
    }

    this.updateBossVisual(activeBossRef, dt);
    this.flushInstanceBuffers();
  }

  private updateRemoteVisuals(
    dt: number,
    playerPos: THREE.Vector3,
    onPlayerContactDamage: (dmg: number) => void,
  ): void {
    this.grid.clear();
    let activeBossRef: EnemyEntity | null = null;
    const smooth = 1 - Math.exp(-14 * dt);

    for (let i = 0; i < this.maxEnemies; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;

      e.x += (e.targetX - e.x) * smooth;
      e.z += (e.targetZ - e.z) * smooth;
      this.grid.insert(e);

      const dx = playerPos.x - e.x;
      const dz = playerPos.z - e.z;
      const distSq = dx * dx + dz * dz;
      e.yaw = Math.atan2(dx, dz);

      if (distSq < (e.radius + 0.72) * (e.radius + 0.72)) {
        onPlayerContactDamage(e.damage);
      }

      if (e.archetype === 'boss') {
        activeBossRef = e;
        this.hideInstance(i);
      } else {
        this.writeInstancedEnemy(i, e, dt);
      }
    }

    this.updateBossVisual(activeBossRef, dt);
    this.flushInstanceBuffers();
  }

  private writeInstancedEnemy(i: number, e: EnemyEntity, dt: number): void {
    const hop = Math.abs(Math.sin(this.elapsedTime * (e.speed * 1.3) + e.phase)) * 0.22;

    this.dummy.position.set(e.x, hop, e.z);
    this.dummy.rotation.set(0, e.yaw, Math.sin(this.elapsedTime * 8 + e.phase) * 0.08);
    this.dummy.scale.setScalar(e.scale);
    this.dummy.updateMatrix();
    this.bodyMesh.setMatrixAt(i, this.dummy.matrix);

    this.dummy.position.set(e.x, hop + 1.48 * e.scale, e.z);
    this.dummy.rotation.set(this.elapsedTime * 2, this.elapsedTime * 3 + e.phase, 0);
    this.dummy.scale.setScalar(e.scale * (e.archetype === 'elite' ? 1.35 : 0.92));
    this.dummy.updateMatrix();
    this.coreMesh.setMatrixAt(i, this.dummy.matrix);

    if (e.hitFlashTimer > 0) {
      e.hitFlashTimer -= dt;
      this.bodyMesh.setColorAt(i, this.whiteFlash);
      this.coreMesh.setColorAt(i, this.whiteFlash);
    } else {
      this.bodyMesh.setColorAt(i, e.baseColor);
      this.tempColor.copy(e.baseColor).multiplyScalar(2.35);
      this.coreMesh.setColorAt(i, this.tempColor);
    }
  }

  private updateBossVisual(boss: EnemyEntity | null, dt: number): void {
    if (!boss) {
      this.bossMeshGroup.visible = false;
      return;
    }
    this.bossMeshGroup.visible = true;
    const hover = Math.sin(this.elapsedTime * 3.4) * 0.35;
    this.bossMeshGroup.position.set(boss.x, hover, boss.z);
    this.bossMeshGroup.rotation.y = boss.yaw;
    this.bossMeshGroup.scale.setScalar(boss.scale);

    this.bossCrownMesh.rotation.y += dt * 2.2;
    this.bossCrownMesh.rotation.x += dt * 1.4;
    this.bossHaloMesh.rotation.z -= dt * 1.8;

    if (boss.hitFlashTimer > 0) {
      boss.hitFlashTimer -= dt;
      this.bossArmorMat.emissive.setHex(0xffffff);
      this.bossArmorMat.emissiveIntensity = 2.6;
    } else {
      this.bossArmorMat.emissive.setHex(0x880e4f);
      this.bossArmorMat.emissiveIntensity = 0.72;
    }
  }

  private flushInstanceBuffers(): void {
    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.coreMesh.instanceMatrix.needsUpdate = true;
    if (this.bodyMesh.instanceColor) this.bodyMesh.instanceColor.needsUpdate = true;
    if (this.coreMesh.instanceColor) this.coreMesh.instanceColor.needsUpdate = true;
  }
}
