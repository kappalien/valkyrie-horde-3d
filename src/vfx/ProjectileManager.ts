import * as THREE from 'three';
import type { EnemyEntity } from '../entities/EnemyManager';
import type { VFXManager } from './VFXManager';

export type ProjectileShape = 'orb' | 'arrow' | 'slashWave';

export interface SpawnProjectileParams {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  speed: number;
  maxRange: number;
  radius: number;
  damage: number;
  critChance: number;
  critMultiplier: number;
  color: number;
  shape: ProjectileShape;
  pierce?: number; // 可穿透目標數（0 = 命中即爆）
  homingStrength?: number; // 追蹤轉向強度
  explodeRadius?: number; // 命中爆炸半徑
  knockback?: number;
  scale?: number;
}

interface ActiveProjectile {
  mesh: THREE.Object3D;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  speed: number;
  traveled: number;
  maxRange: number;
  radius: number;
  damage: number;
  critChance: number;
  critMultiplier: number;
  color: number;
  pierceLeft: number;
  homingStrength: number;
  explodeRadius: number;
  knockback: number;
  hitIds: Set<number>;
  hitBuildingIds: Set<number>;
  trailTimer: number;
  disposables: Array<{ dispose: () => void }>;
}

export interface ProjectileHitCallback {
  queryNear: (x: number, z: number, radius: number) => EnemyEntity[];
  findNearest: (x: number, z: number, maxRange: number, excludeIds: Set<number>) => EnemyEntity | null;
  damageEnemy: (
    enemy: EnemyEntity,
    rawDamage: number,
    critChance: number,
    critMult: number,
    knockDir: THREE.Vector3,
    knockForce: number,
  ) => void;
  hitBuilding?: (
    x: number,
    z: number,
    radius: number,
    damage: number,
    hitBuildingIds: Set<number>,
  ) => boolean;
}

/**
 * 飛行投射物與發光軌跡管理器
 * 支援追蹤秘法球、高速穿透精靈光箭、以及刺客十字裂空劍氣波。
 */
export class ProjectileManager {
  private readonly list: ActiveProjectile[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    private readonly vfx: VFXManager,
  ) {}

  public spawn(params: SpawnProjectileParams): void {
    const dir = params.direction.clone().setY(0).normalize();
    const scale = params.scale ?? 1;
    const { mesh, disposables } = this.createMesh(params.shape, params.color, scale);
    mesh.position.copy(params.origin);
    mesh.rotation.y = Math.atan2(dir.x, dir.z);
    this.scene.add(mesh);

    this.list.push({
      mesh,
      pos: params.origin.clone(),
      dir,
      speed: params.speed,
      traveled: 0,
      maxRange: params.maxRange,
      radius: params.radius,
      damage: params.damage,
      critChance: params.critChance,
      critMultiplier: params.critMultiplier,
      color: params.color,
      pierceLeft: params.pierce ?? 0,
      homingStrength: params.homingStrength ?? 0,
      explodeRadius: params.explodeRadius ?? 0,
      knockback: params.knockback ?? 4,
      hitIds: new Set<number>(),
      hitBuildingIds: new Set<number>(),
      trailTimer: 0,
      disposables,
    });
  }

  private createMesh(
    shape: ProjectileShape,
    colorHex: number,
    scale: number,
  ): { mesh: THREE.Object3D; disposables: Array<{ dispose: () => void }> } {
    const group = new THREE.Group();
    const disposables: Array<{ dispose: () => void }> = [];
    const hdrColor = new THREE.Color(colorHex).multiplyScalar(2.4);

    if (shape === 'orb') {
      const coreGeo = new THREE.SphereGeometry(0.32 * scale, 10, 10);
      const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 2.8, 3.0) });
      const auraGeo = new THREE.SphereGeometry(0.52 * scale, 10, 10);
      const auraMat = new THREE.MeshBasicMaterial({
        color: hdrColor,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      group.add(new THREE.Mesh(coreGeo, coreMat), new THREE.Mesh(auraGeo, auraMat));
      disposables.push(coreGeo, coreMat, auraGeo, auraMat);
    } else if (shape === 'arrow') {
      const shaftGeo = new THREE.CylinderGeometry(0.055 * scale, 0.03 * scale, 2.3 * scale, 6);
      shaftGeo.rotateX(Math.PI / 2);
      const shaftMat = new THREE.MeshBasicMaterial({ color: hdrColor });
      const headGeo = new THREE.ConeGeometry(0.16 * scale, 0.5 * scale, 5);
      headGeo.rotateX(Math.PI / 2);
      const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 2.9, 2.9) });
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.z = 1.15 * scale;
      group.add(new THREE.Mesh(shaftGeo, shaftMat), head);
      disposables.push(shaftGeo, shaftMat, headGeo, headMat);
    } else {
      // 巨型十字裂空劍氣波
      const bladeGeo = new THREE.BoxGeometry(3.4 * scale, 0.24 * scale, 0.7 * scale);
      const bladeMat = new THREE.MeshBasicMaterial({
        color: hdrColor,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const b1 = new THREE.Mesh(bladeGeo, bladeMat);
      b1.rotation.z = Math.PI * 0.16;
      const b2 = new THREE.Mesh(bladeGeo, bladeMat);
      b2.rotation.z = -Math.PI * 0.16;
      group.add(b1, b2);
      disposables.push(bladeGeo, bladeMat);
    }

    return { mesh: group, disposables };
  }

  public update(dt: number, combat: ProjectileHitCallback): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];

      // 追蹤修正
      if (p.homingStrength > 0) {
        const target = combat.findNearest(p.pos.x, p.pos.z, 15, p.hitIds);
        if (target) {
          const desired = new THREE.Vector3(target.x - p.pos.x, 0, target.z - p.pos.z).normalize();
          p.dir.lerp(desired, Math.min(1, dt * p.homingStrength)).normalize();
          p.mesh.rotation.y = Math.atan2(p.dir.x, p.dir.z);
        }
      }

      const step = p.speed * dt;
      p.pos.addScaledVector(p.dir, step);
      p.traveled += step;
      p.mesh.position.copy(p.pos);

      // 發光尾跡粒子
      p.trailTimer += dt;
      if (p.trailTimer >= 0.025) {
        p.trailTimer = 0;
        this.vfx.spawnBurst({
          position: p.pos,
          color: p.color,
          count: 1,
          speed: 1.2,
          upward: 0.4,
          size: 0.55,
          life: 0.22,
          gravity: 0,
          spread: 0.15,
        });
      }

      // 碰撞判定
      const candidates = combat.queryNear(p.pos.x, p.pos.z, p.radius);
      let shouldRemove = false;

      for (const enemy of candidates) {
        if (!enemy.alive || p.hitIds.has(enemy.id)) continue;
        p.hitIds.add(enemy.id);

        if (p.explodeRadius > 0) {
          const splash = combat.queryNear(p.pos.x, p.pos.z, p.explodeRadius);
          for (const se of splash) {
            const kDir = new THREE.Vector3(se.x - p.pos.x, 0, se.z - p.pos.z).normalize();
            combat.damageEnemy(se, p.damage, p.critChance, p.critMultiplier, kDir, p.knockback);
          }
          this.vfx.spawnShockwave({
            position: p.pos,
            maxRadius: p.explodeRadius,
            color: p.color,
            duration: 0.28,
          });
          this.vfx.spawnBurst({
            position: p.pos,
            color: p.color,
            count: 16,
            speed: 9,
            upward: 5,
            size: 1.0,
            life: 0.42,
          });
        } else {
          combat.damageEnemy(enemy, p.damage, p.critChance, p.critMultiplier, p.dir, p.knockback);
          this.vfx.spawnBurst({
            position: new THREE.Vector3(enemy.x, 1.1, enemy.z),
            color: p.color,
            count: 7,
            speed: 6.5,
            upward: 3.5,
            size: 0.72,
            life: 0.28,
          });
        }

        if (p.pierceLeft <= 0) {
          shouldRemove = true;
          break;
        }
        p.pierceLeft -= 1;
      }

      // 投射物撞擊可破壞建築物判定
      if (!shouldRemove && combat.hitBuilding) {
        const hitBldg = combat.hitBuilding(
          p.pos.x,
          p.pos.z,
          p.radius,
          p.damage,
          p.hitBuildingIds,
        );
        if (hitBldg) {
          this.vfx.spawnBurst({
            position: p.pos,
            color: p.color,
            count: 9,
            speed: 8,
            upward: 4.5,
            size: 0.78,
            life: 0.32,
          });
          if (p.pierceLeft <= 0) {
            shouldRemove = true;
          } else {
            p.pierceLeft -= 1;
          }
        }
      }

      if (shouldRemove || p.traveled >= p.maxRange) {
        this.scene.remove(p.mesh);
        for (const d of p.disposables) d.dispose();
        this.list.splice(i, 1);
      }
    }
  }

  public clearAll(): void {
    for (const p of this.list) {
      this.scene.remove(p.mesh);
      for (const d of p.disposables) d.dispose();
    }
    this.list.length = 0;
  }
}
