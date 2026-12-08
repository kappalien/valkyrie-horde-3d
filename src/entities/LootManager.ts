import * as THREE from 'three';
import type { EnemyArchetype } from './EnemyManager';
import type { Player } from './Player';

export type LootType = 'xp' | 'attack' | 'attackSpeed' | 'crit' | 'heal' | 'speed';

export interface LootPickupResult {
  type: LootType;
  label: string;
  colorCss: string;
  position: THREE.Vector3;
  leveledUp: boolean;
}

interface LootItem {
  type: LootType;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vy: number;
  vx: number;
  vz: number;
  age: number;
  magnetized: boolean;
  stageBonus: number;
  disposables: Array<{ dispose: () => void }>;
}

const LOOT_META: Record<LootType, { colorHex: number; colorCss: string; label: string; beam: boolean }> = {
  xp: { colorHex: 0x4cc9f0, colorCss: '#4cc9f0', label: '+經驗', beam: false },
  attack: { colorHex: 0xff595e, colorCss: '#ff595e', label: '力量核心 +攻擊力', beam: true },
  attackSpeed: { colorHex: 0xffca3a, colorCss: '#ffca3a', label: '疾風晶石 +10% 攻速/冷卻', beam: true },
  crit: { colorHex: 0xc77dff, colorCss: '#c77dff', label: '猩紅符文 +5% 暴擊率', beam: true },
  heal: { colorHex: 0x38e54d, colorCss: '#38e54d', label: '生命精粹 +HP與上限', beam: true },
  speed: { colorHex: 0x00f5d4, colorCss: '#00f5d4', label: '迅捷之羽 +移速', beam: true },
};

/**
 * 掉落物與磁吸屬性強化系統
 * 隨關卡深度微幅提升掉落寶石品質；擊倒每波 Boss 會噴出大型強化寶石噴泉！
 */
export class LootManager {
  public readonly items: LootItem[] = [];
  public healMultiplier = 1.0;
  private readonly maxItems = 150;

  private readonly gemGeo = new THREE.OctahedronGeometry(0.32, 0);
  private readonly xpGeo = new THREE.OctahedronGeometry(0.2, 0);
  private readonly beamGeo = new THREE.CylinderGeometry(0.08, 0.22, 4.4, 8, 1, true);

  constructor(private readonly scene: THREE.Scene) {}

  public spawnFromEnemyKill(x: number, z: number, archetype: EnemyArchetype, stage = 1): void {
    this.spawnDrop(x, z, 'xp', stage);

    if (archetype === 'boss') {
      const bossDrops: LootType[] = [
        'attack',
        'attack',
        'attackSpeed',
        'crit',
        'crit',
        'heal',
        'heal',
        'speed',
        'xp',
        'xp',
      ];
      for (const b of bossDrops) {
        this.spawnDrop(x, z, b, stage);
      }
      return;
    }

    if (archetype === 'elite') {
      const buffs: LootType[] = ['attack', 'attackSpeed', 'crit', 'heal', 'speed', 'attack'];
      for (const b of buffs) {
        this.spawnDrop(x, z, b, stage);
      }
      return;
    }

    const dropChance = archetype === 'bruiser' ? 0.55 : 0.2;
    if (Math.random() < dropChance) {
      const pool: LootType[] = ['attack', 'attackSpeed', 'crit', 'heal', 'speed'];
      const picked = pool[Math.floor(Math.random() * pool.length)];
      this.spawnDrop(x, z, picked, stage);
    }
  }

  /** 拆毀建築物時從廢墟爆出隱藏強化寶藏（3~4 顆強化寶石！） */
  public spawnBuildingTreasure(x: number, z: number, stage = 1): void {
    const pool: LootType[] = ['attack', 'attackSpeed', 'crit', 'speed', 'heal'];
    const count = 3 + (Math.random() < 0.45 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const picked = pool[Math.floor(Math.random() * pool.length)];
      this.spawnDrop(x + (Math.random() - 0.5) * 3.5, z + (Math.random() - 0.5) * 3.5, picked, stage);
    }
  }

  private spawnDrop(x: number, z: number, type: LootType, stage: number): void {
    if (this.items.length >= this.maxItems) {
      const oldest = this.items.shift();
      if (oldest) this.destroyItem(oldest);
    }

    const meta = LOOT_META[type];
    const group = new THREE.Group();
    const disposables: Array<{ dispose: () => void }> = [];

    const gemMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(meta.colorHex).multiplyScalar(2.2),
    });
    const gem = new THREE.Mesh(type === 'xp' ? this.xpGeo : this.gemGeo, gemMat);
    gem.position.y = 0.48;
    group.add(gem);
    disposables.push(gemMat);

    if (meta.beam) {
      const beamMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(meta.colorHex).multiplyScalar(1.9),
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const beam = new THREE.Mesh(this.beamGeo, beamMat);
      beam.position.y = 2.2;
      group.add(beam);
      disposables.push(beamMat);
    }

    const angle = Math.random() * Math.PI * 2;
    const popSpeed = 2.8 + Math.random() * 5.2;
    const pos = new THREE.Vector3(x, 0.5, z);
    group.position.copy(pos);
    this.scene.add(group);

    this.items.push({
      type,
      mesh: group,
      pos,
      vx: Math.cos(angle) * popSpeed,
      vy: 6.5 + Math.random() * 3.8,
      vz: Math.sin(angle) * popSpeed,
      age: 0,
      magnetized: false,
      stageBonus: Math.max(1, stage),
      disposables,
    });
  }

  private destroyItem(item: LootItem): void {
    this.scene.remove(item.mesh);
    for (const d of item.disposables) d.dispose();
  }

  public update(
    dt: number,
    player: Player,
    onPickup: (result: LootPickupResult) => void,
  ): void {
    const magnetRange = 10.2;
    const pickupRange = 1.3;

    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      item.age += dt;

      if (!item.magnetized) {
        if (item.pos.y > 0.05 || item.vy > 0) {
          item.vy -= 22 * dt;
          item.pos.x += item.vx * dt;
          item.pos.y += item.vy * dt;
          item.pos.z += item.vz * dt;
          if (item.pos.y <= 0.05) {
            item.pos.y = 0.05;
            item.vy = Math.abs(item.vy) > 2.2 ? -item.vy * 0.38 : 0;
            item.vx *= 0.45;
            item.vz *= 0.45;
          }
        }
      }

      const dx = player.position.x - item.pos.x;
      const dz = player.position.z - item.pos.z;
      const distSq = dx * dx + dz * dz;

      if (player.alive && distSq < magnetRange * magnetRange && item.age > 0.16) {
        item.magnetized = true;
      }

      if (item.magnetized && player.alive) {
        const dist = Math.sqrt(distSq) || 0.001;
        const pullSpeed = 26 + item.age * 4;
        item.pos.x += (dx / dist) * pullSpeed * dt;
        item.pos.z += (dz / dist) * pullSpeed * dt;
        item.pos.y = THREE.MathUtils.lerp(item.pos.y, 0.9, Math.min(1, dt * 10));

        if (dist < pickupRange) {
          const result = this.applyLootEffect(item, player);
          this.destroyItem(item);
          this.items.splice(i, 1);
          onPickup(result);
          continue;
        }
      }

      if (item.age > 45) {
        this.destroyItem(item);
        this.items.splice(i, 1);
        continue;
      }

      item.mesh.position.copy(item.pos);
      item.mesh.children[0].rotation.y += dt * 3.4;
      item.mesh.children[0].position.y = 0.48 + Math.sin(item.age * 4.5) * 0.12;
    }
  }

  private applyLootEffect(item: LootItem, player: Player): LootPickupResult {
    const meta = LOOT_META[item.type];
    let leveledUp = false;
    let label = meta.label;
    const bonusMult = 1 + (item.stageBonus - 1) * 0.12;

    switch (item.type) {
      case 'xp':
        leveledUp = player.gainXP(Math.round(18 * bonusMult));
        break;
      case 'attack': {
        const addAtk = Math.round(6 * bonusMult);
        player.stats.attack += addAtk;
        label = `力量核心 +${addAtk} 攻擊力`;
        break;
      }
      case 'attackSpeed':
        player.stats.attackSpeed = +(player.stats.attackSpeed + 0.1).toFixed(2);
        player.stats.cooldownReduction = Math.min(0.6, +(player.stats.cooldownReduction + 0.03).toFixed(3));
        break;
      case 'crit':
        player.stats.critChance = Math.min(0.95, +(player.stats.critChance + 0.05).toFixed(3));
        player.stats.critMultiplier = +(player.stats.critMultiplier + 0.08).toFixed(2);
        break;
      case 'heal': {
        const addHp = Math.max(4, Math.round(16 * bonusMult * this.healMultiplier));
        const healAmt = Math.max(8, Math.round(58 * bonusMult * this.healMultiplier));
        player.stats.maxHp += addHp;
        player.hp = Math.min(player.stats.maxHp, player.hp + healAmt);
        label = `生命精粹 +${healAmt} HP`;
        break;
      }
      case 'speed':
        player.stats.moveSpeed = Math.min(18.5, +(player.stats.moveSpeed + 0.55).toFixed(2));
        break;
    }

    return {
      type: item.type,
      label,
      colorCss: meta.colorCss,
      position: item.pos.clone(),
      leveledUp,
    };
  }

  public clearAll(): void {
    for (const item of this.items) {
      this.destroyItem(item);
    }
    this.items.length = 0;
  }
}
