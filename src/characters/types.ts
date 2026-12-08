import * as THREE from 'three';
import type { AudioSynth } from '../core/AudioSynth';
import type { EnemyEntity } from '../entities/EnemyManager';
import type { ProjectileManager } from '../vfx/ProjectileManager';
import type { VFXManager } from '../vfx/VFXManager';

export type SkillCategory = 'single' | 'aoe';
export type AttackAnimStyle = 'cast' | 'shoot' | 'slash' | 'spin';

export interface SkillTargetingHint {
  shape: 'line' | 'circle' | 'cone' | 'self';
  range: number;
  width?: number;
  radius?: number;
  angleRad?: number;
}

export interface CharacterBaseStats {
  maxHp: number;
  attack: number;
  moveSpeed: number;
  attackSpeed: number; // 攻速倍率 (1.0 = 基準)
  critChance: number; // 0 ~ 1
  critMultiplier: number; // 例如 1.8 = 180% 暴擊傷害
  cooldownReduction: number; // 0 ~ 0.65
}

/** 傳遞給角色骨架（含內建角色、VRM、GLB）的統一動態姿態狀態 */
export interface CharacterPoseState {
  time: number;
  dt: number;
  isMoving: boolean;
  walkCycle: number;
  attackTimer: number;
  attackDuration: number;
  attackStyle: AttackAnimStyle;
  comboStep: number;
  isHurt: boolean;
  isShowcase: boolean;
}

/**
 * 3D 角色骨架掛載點
 * 內建角色與外部 .vrm / .glb 模型皆實作此統一介面。
 */
export interface CharacterModelRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  hairGroup: THREE.Group;
  weaponGroup: THREE.Group;
  /** 外部 VRM / GLB 專用姿態驅動（若有實作則取代內建簡易肢體旋轉） */
  updatePose?: (pose: CharacterPoseState) => void;
  /** 選角畫面與戰鬥中的職業專屬微動畫（如浮空法杖、光環旋轉） */
  updateCustom?: (time: number, dt: number) => void;
  /** 取得頭部中心世界座標（供 .vrm / .glb 即時運算大頭照頭像） */
  getHeadWorldPosition?: (out: THREE.Vector3) => THREE.Vector3;
  /** 釋放外部載入資源 */
  dispose?: () => void;
}

/** 技能施放時由戰鬥核心注入的上下文 */
export interface SkillContext {
  playerPos: THREE.Vector3;
  aimPos: THREE.Vector3;
  aimDir: THREE.Vector3;
  playerYaw: number;
  stats: CharacterBaseStats;
  comboStep: number;
  vfx: VFXManager;
  projectiles: ProjectileManager;
  audio: AudioSynth;
  addScreenShake: (amount: number) => void;
  teleportPlayer: (target: THREE.Vector3) => void;
  getPlayerPos: () => THREE.Vector3;
  scheduleAction: (delaySec: number, fn: () => void) => void;
  queryEnemiesInRadius: (x: number, z: number, radius: number) => EnemyEntity[];
  queryEnemiesInCone: (
    originX: number,
    originZ: number,
    dirX: number,
    dirZ: number,
    radius: number,
    halfAngleRad: number,
  ) => EnemyEntity[];
  queryEnemiesInLine: (
    startX: number,
    startZ: number,
    dirX: number,
    dirZ: number,
    length: number,
    halfWidth: number,
  ) => EnemyEntity[];
  findNearestEnemy: (x: number, z: number, maxRange: number) => EnemyEntity | null;
  damageEnemy: (
    enemy: EnemyEntity,
    rawDamage: number,
    options?: {
      forceCrit?: boolean;
      bonusCritChance?: number;
      knockDir?: THREE.Vector3;
      knockForce?: number;
    },
  ) => void;
}

export interface SkillDefinition {
  id: string;
  name: string;
  icon: string;
  category: SkillCategory;
  description: string;
  cooldown: number; // 秒
  colorHex: number;
  colorCss: string;
  animStyle: AttackAnimStyle;
  targeting?: SkillTargetingHint;
  execute: (ctx: SkillContext) => void;
}

export interface CharacterClassDefinition {
  id: string;
  name: string;
  title: string;
  tag: string;
  description: string;
  accentHex: number;
  accentCss: string;
  /** 可預設指定專案內 public/models/xxx.vrm 或 .glb 路徑 */
  externalModelUrl?: string;
  ratings: {
    power: number;
    aoe: number;
    speed: number;
    crit: number;
  };
  baseStats: CharacterBaseStats;
  skills: SkillDefinition[];
  buildModel: () => CharacterModelRig;
}
