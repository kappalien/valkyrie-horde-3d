import * as THREE from 'three';
import { CharacterRegistry } from '../characters/CharacterRegistry';
import type { CharacterClassDefinition, CharacterModelRig, SkillContext } from '../characters/types';
import type { AudioSynth } from '../core/AudioSynth';
import type { ProjectileManager } from '../vfx/ProjectileManager';
import type { VFXManager } from '../vfx/VFXManager';

export interface RemotePlayerDTO {
  id: string;
  name: string;
  classId: string;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  kills: number;
}

interface RemoteHeroInstance {
  id: string;
  name: string;
  classDef: CharacterClassDefinition;
  rig: CharacterModelRig;
  labelSprite: THREE.Sprite;
  pos: THREE.Vector3;
  targetPos: THREE.Vector3;
  yaw: number;
  targetYaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  kills: number;
  walkCycle: number;
  attackTimer: number;
}

/**
 * 多人連線隊友 3D 實體管理器
 * 即時插值渲染房內所有其他玩家的 3D 職業角色、頭頂名稱標籤與華麗技能視覺特效。
 */
export class RemotePlayerManager {
  public readonly peers = new Map<string, RemoteHeroInstance>();
  private animTime = 0;

  constructor(private readonly scene: THREE.Scene) {}

  private createNameSprite(name: string, accentCss: string): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(10, 14, 28, 0.72)';
    ctx.beginPath();
    ctx.roundRect(16, 12, 224, 40, 14);
    ctx.fill();
    ctx.strokeStyle = accentCss;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.font = 'bold 22px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.slice(0, 12), 128, 33);

    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(2.5, 0.62, 1);
    sprite.position.set(0, 2.55, 0);
    return sprite;
  }

  public syncRoster(myId: string, players: RemotePlayerDTO[]): void {
    const seen = new Set<string>();

    for (const p of players) {
      if (p.id === myId) continue;
      seen.add(p.id);

      let peer = this.peers.get(p.id);
      if (!peer) {
        const classDef = CharacterRegistry.getAll().find((c) => c.id === p.classId) ?? CharacterRegistry.getAll()[0];
        const rig = classDef.buildModel();
        const labelSprite = this.createNameSprite(p.name, classDef.accentCss);
        rig.root.add(labelSprite);
        rig.root.position.set(p.x, 0, p.z);
        this.scene.add(rig.root);

        peer = {
          id: p.id,
          name: p.name,
          classDef,
          rig,
          labelSprite,
          pos: new THREE.Vector3(p.x, 0, p.z),
          targetPos: new THREE.Vector3(p.x, 0, p.z),
          yaw: p.yaw,
          targetYaw: p.yaw,
          hp: p.hp,
          maxHp: p.maxHp,
          alive: p.alive,
          kills: p.kills,
          walkCycle: 0,
          attackTimer: 0,
        };
        this.peers.set(p.id, peer);
      }

      peer.targetPos.set(p.x, 0, p.z);
      peer.targetYaw = p.yaw;
      peer.hp = p.hp;
      peer.maxHp = p.maxHp;
      peer.alive = p.alive;
      peer.kills = p.kills;
      peer.rig.root.visible = p.alive;
    }

    for (const [id, peer] of this.peers.entries()) {
      if (!seen.has(id)) {
        this.scene.remove(peer.rig.root);
        peer.rig.dispose?.();
        this.peers.delete(id);
      }
    }
  }

  /** 在本地重現隊友施放的華麗技能特效（不重複扣血，只渲染視覺） */
  public playRemoteSkillVFX(
    playerId: string,
    slotIndex: number,
    aimX: number,
    aimZ: number,
    vfx: VFXManager,
    projectiles: ProjectileManager,
    audio: AudioSynth,
    scheduleAction: (delaySec: number, fn: () => void) => void,
  ): void {
    const peer = this.peers.get(playerId);
    if (!peer || !peer.alive) return;
    const skill = peer.classDef.skills[slotIndex];
    if (!skill) return;

    peer.attackTimer = skill.animStyle === 'spin' ? 1.2 : 0.28;
    const aimPos = new THREE.Vector3(aimX, 0, aimZ);
    const aimDir = aimPos.clone().sub(peer.pos).setY(0);
    if (aimDir.lengthSq() < 0.001) aimDir.set(0, 0, 1);
    else aimDir.normalize();

    const visualOnlyCtx: SkillContext = {
      playerPos: peer.pos.clone(),
      aimPos,
      aimDir,
      playerYaw: Math.atan2(aimDir.x, aimDir.z),
      stats: { ...peer.classDef.baseStats, attack: 0 },
      comboStep: Math.floor(Math.random() * 10),
      vfx,
      projectiles,
      audio,
      addScreenShake: () => {},
      teleportPlayer: (target) => {
        peer.pos.copy(target);
        peer.targetPos.copy(target);
      },
      getPlayerPos: () => peer.pos.clone(),
      scheduleAction,
      queryEnemiesInRadius: () => [],
      queryEnemiesInCone: () => [],
      queryEnemiesInLine: () => [],
      findNearestEnemy: () => null,
      damageEnemy: () => {},
    };

    skill.execute(visualOnlyCtx);
  }

  public update(dt: number): void {
    this.animTime += dt;
    const smooth = 1 - Math.exp(-14 * dt);

    for (const peer of this.peers.values()) {
      if (!peer.alive) continue;
      const dx = peer.targetPos.x - peer.pos.x;
      const dz = peer.targetPos.z - peer.pos.z;
      const moving = dx * dx + dz * dz > 0.015;

      peer.pos.x += dx * smooth;
      peer.pos.z += dz * smooth;

      // 最短角度旋轉插值
      let dYaw = peer.targetYaw - peer.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      peer.yaw += dYaw * smooth;

      peer.rig.root.position.copy(peer.pos);
      peer.rig.root.rotation.y = peer.yaw;

      if (moving) {
        peer.walkCycle += dt * 11;
        const swing = Math.sin(peer.walkCycle) * 0.6;
        peer.rig.leftLeg.rotation.x = swing;
        peer.rig.rightLeg.rotation.x = -swing;
      } else {
        peer.rig.leftLeg.rotation.x *= 0.85;
        peer.rig.rightLeg.rotation.x *= 0.85;
      }

      if (peer.attackTimer > 0) {
        peer.attackTimer -= dt;
        peer.rig.rightArm.rotation.x = -1.35;
      } else {
        peer.rig.rightArm.rotation.x = -0.2;
      }

      peer.rig.updateCustom?.(this.animTime, dt);
    }
  }

  public clear(): void {
    for (const peer of this.peers.values()) {
      this.scene.remove(peer.rig.root);
      peer.rig.dispose?.();
    }
    this.peers.clear();
  }
}
