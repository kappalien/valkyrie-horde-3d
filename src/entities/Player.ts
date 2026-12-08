import * as THREE from 'three';
import { CustomModelStore, loadExternalCharacterRig } from '../characters/ExternalModelLoader';
import type { DifficultyConfig } from '../core/Difficulty';
import type {
  AttackAnimStyle,
  CharacterBaseStats,
  CharacterClassDefinition,
  CharacterModelRig,
  SkillContext,
} from '../characters/types';
import type { OpenWorldMap } from '../world/OpenWorldMap';

/**
 * 玩家角色控制器
 * 整合內建風格化女性模型與外部 .vrm / .glb 載入模型，統一驅動移動、技能與動作。
 */
export class Player {
  public classDef!: CharacterClassDefinition;
  public rig!: CharacterModelRig;
  public stats!: CharacterBaseStats;

  public readonly position = new THREE.Vector3(0, 0, 0);
  public readonly aimPosition = new THREE.Vector3(0, 0, 5);
  public readonly aimDir = new THREE.Vector3(0, 0, 1);
  public yaw = 0;

  public hp = 200;
  public level = 1;
  public xp = 0;
  public xpToNext = 60;
  public alive = true;

  public selectedSkillIndex = 0;
  public skillCooldowns: number[] = [0, 0, 0, 0];
  public dashCooldown = 0;
  public readonly dashMaxCooldown = 1.65;
  public invulnTimer = 0;
  public hurtFlashTimer = 0;
  private hitInvulnDuration = 0.38;
  private healMultiplier = 1.0;

  private dashTimer = 0;
  private dashDir = new THREE.Vector3();
  private animTime = 0;
  private attackAnimTimer = 0;
  private attackAnimDuration = 0.28;
  private attackAnimStyle: AttackAnimStyle = 'cast';
  private comboStep = 0;
  private walkCycle = 0;
  private loadVersion = 0;

  private readonly aimReticle: THREE.Mesh;

  constructor(private readonly scene: THREE.Scene) {
    const reticleGeo = new THREE.RingGeometry(0.45, 0.65, 24);
    reticleGeo.rotateX(-Math.PI / 2);
    const reticleMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xffffff).multiplyScalar(1.8),
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.aimReticle = new THREE.Mesh(reticleGeo, reticleMat);
    this.aimReticle.position.y = 0.09;
    this.aimReticle.visible = false;
    this.scene.add(this.aimReticle);
  }

  public setClass(def: CharacterClassDefinition, onExternalLoaded?: () => void): void {
    this.classDef = def;
    this.swapRig(def.buildModel());

    (this.aimReticle.material as THREE.MeshBasicMaterial).color
      .setHex(def.accentHex)
      .multiplyScalar(2.0);

    this.resetForNewRun();

    // 若此職業已匯入自訂 .vrm / .glb 或設定了 externalModelUrl，背景非同步載入替換
    const custom = CustomModelStore.get(def.id);
    const targetUrl = custom?.url ?? def.externalModelUrl;
    if (targetUrl) {
      void this.applyExternalModel(targetUrl, def.id, custom?.isVrm).then(() => {
        onExternalLoaded?.();
      });
    }
  }

  /** 非同步載入並套用 .vrm / .glb 外部模型 */
  public async applyExternalModel(url: string, classId: string, isVrmHint?: boolean): Promise<void> {
    const token = ++this.loadVersion;
    const loadedRig = await loadExternalCharacterRig(url, classId, isVrmHint);
    if (token !== this.loadVersion || this.classDef.id !== classId) {
      loadedRig.dispose?.();
      return;
    }
    this.swapRig(loadedRig);
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.yaw;
  }

  public restoreDefaultModel(): void {
    this.loadVersion += 1;
    CustomModelStore.clear(this.classDef.id);
    this.swapRig(this.classDef.buildModel());
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.yaw;
  }

  private swapRig(nextRig: CharacterModelRig): void {
    if (this.rig) {
      this.scene.remove(this.rig.root);
      this.rig.dispose?.();
    }
    this.rig = nextRig;
    this.scene.add(this.rig.root);
  }

  public resetForNewRun(): void {
    this.stats = { ...this.classDef.baseStats };
    this.hp = this.stats.maxHp;
    this.level = 1;
    this.xp = 0;
    this.xpToNext = 55;
    this.alive = true;
    this.position.set(0, 0, 0);
    this.yaw = 0;
    this.selectedSkillIndex = 0;
    this.skillCooldowns = this.classDef.skills.map(() => 0);
    this.dashCooldown = 0;
    this.dashTimer = 0;
    this.invulnTimer = 0;
    this.attackAnimTimer = 0;
    this.comboStep = 0;
    this.rig.root.position.set(0, 0, 0);
    this.rig.root.rotation.set(0, 0, 0);
  }

  /** 通關或隊友復活時重置位置與回血 */
  public reviveAtCenter(healRatio = 0.6): void {
    this.alive = true;
    this.hp = Math.max(this.hp, Math.round(this.stats.maxHp * healRatio));
    this.position.set((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 4);
    this.invulnTimer = 2.0;
    this.rig.root.position.copy(this.position);
    this.rig.root.visible = true;
  }

  public setAimReticleVisible(visible: boolean): void {
    this.aimReticle.visible = visible;
  }

  public selectSkill(index: number): void {
    const count = this.classDef.skills.length;
    this.selectedSkillIndex = ((index % count) + count) % count;
  }

  public cycleSkill(delta: number): void {
    this.selectSkill(this.selectedSkillIndex + delta);
  }

  public getEffectiveCooldown(skillIndex: number): number {
    const skill = this.classDef.skills[skillIndex];
    if (!skill) return 0.5;
    if (skillIndex === 0) {
      return Math.max(0.12, skill.cooldown / this.stats.attackSpeed);
    }
    return Math.max(0.45, skill.cooldown * (1 - Math.min(0.6, this.stats.cooldownReduction)));
  }

  /** 嘗試施放技能；回傳實際施放的技能槽索引（-1 表示冷卻中未施放） */
  public tryCastSkill(
    slotIndex: number,
    buildContext: (comboStep: number) => SkillContext,
    fallbackToBasic = false,
  ): number {
    if (!this.alive) return -1;

    let actualSlot = slotIndex;
    if (this.skillCooldowns[actualSlot] > 0) {
      if (fallbackToBasic && actualSlot !== 0 && this.skillCooldowns[0] <= 0) {
        actualSlot = 0;
      } else {
        return -1;
      }
    }

    const skill = this.classDef.skills[actualSlot];
    if (!skill) return -1;

    this.comboStep += 1;
    this.skillCooldowns[actualSlot] = this.getEffectiveCooldown(actualSlot);
    this.attackAnimStyle = skill.animStyle;
    this.attackAnimDuration = skill.animStyle === 'spin' ? 1.35 : 0.28;
    this.attackAnimTimer = this.attackAnimDuration;

    const ctx = buildContext(this.comboStep);
    skill.execute(ctx);
    return actualSlot;
  }

  public tryDash(moveVec: THREE.Vector3, onDashFX: (pos: THREE.Vector3, yaw: number) => void): boolean {
    if (!this.alive || this.dashCooldown > 0) return false;
    this.dashCooldown = this.dashMaxCooldown * (1 - Math.min(0.45, this.stats.cooldownReduction));
    this.dashTimer = 0.19;
    this.invulnTimer = Math.max(this.invulnTimer, 0.34);

    if (moveVec.lengthSq() > 0.01) {
      this.dashDir.copy(moveVec).normalize();
    } else {
      this.dashDir.copy(this.aimDir).normalize();
    }

    onDashFX(this.position, this.yaw);
    return true;
  }

  public teleportTo(target: THREE.Vector3, map: OpenWorldMap): void {
    this.position.set(target.x, 0, target.z);
    map.resolvePosition(this.position, 0.65);
    this.rig.root.position.copy(this.position);
  }

  public setDifficulty(diff: DifficultyConfig): void {
    this.hitInvulnDuration = diff.playerInvulnSec;
    this.healMultiplier = diff.healMult;
  }

  public takeDamage(amount: number): boolean {
    if (!this.alive || this.invulnTimer > 0) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.invulnTimer = this.hitInvulnDuration;
    this.hurtFlashTimer = 0.24;
    if (this.hp <= 0) {
      this.alive = false;
      this.rig.root.visible = false;
    }
    return true;
  }

  public gainXP(amount: number): boolean {
    this.xp += amount;
    let leveledUp = false;
    while (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level += 1;
      this.xpToNext = Math.round(this.xpToNext * 1.28 + 25);
      this.stats.maxHp += 18;
      this.stats.attack = Math.round(this.stats.attack * 1.09 + 3);
      this.stats.attackSpeed = +(this.stats.attackSpeed + 0.04).toFixed(2);
      this.stats.critChance = Math.min(0.85, +(this.stats.critChance + 0.015).toFixed(3));
      this.hp = Math.min(this.stats.maxHp, this.hp + this.stats.maxHp * 0.35 * this.healMultiplier);
      leveledUp = true;
    }
    return leveledUp;
  }

  public updateShowcase(dt: number): void {
    this.animTime += dt;
    if (!this.rig) return;
    this.rig.root.visible = true;
    this.rig.root.position.set(0, 0, 0);
    // 停止自動左右搖擺，保持穩定正面供玩家自由拖曳檢視
    this.rig.root.rotation.y = 0;

    if (this.rig.updatePose) {
      this.rig.updatePose({
        time: this.animTime,
        dt,
        isMoving: false,
        walkCycle: 0,
        attackTimer: 0,
        attackDuration: 0.28,
        attackStyle: 'cast',
        comboStep: 0,
        isHurt: false,
        isShowcase: true,
      });
    } else {
      this.rig.hairGroup.rotation.x = Math.sin(this.animTime * 2.8) * 0.08;
      this.rig.leftArm.rotation.x = Math.sin(this.animTime * 2.0) * 0.08;
      this.rig.rightArm.rotation.x = -0.25 + Math.cos(this.animTime * 2.0) * 0.08;
      this.rig.leftLeg.rotation.x = 0;
      this.rig.rightLeg.rotation.x = 0;
      this.rig.bodyGroup.rotation.y = 0;
    }

    this.rig.updateCustom?.(this.animTime, dt);
  }

  public updatePlay(
    dt: number,
    moveVec: THREE.Vector3,
    worldAim: THREE.Vector3,
    map: OpenWorldMap,
    onAfterimage: (pos: THREE.Vector3, yaw: number) => void,
  ): void {
    this.animTime += dt;

    for (let i = 0; i < this.skillCooldowns.length; i++) {
      if (this.skillCooldowns[i] > 0) {
        this.skillCooldowns[i] = Math.max(0, this.skillCooldowns[i] - dt);
      }
    }
    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.hurtFlashTimer > 0) this.hurtFlashTimer = Math.max(0, this.hurtFlashTimer - dt);

    this.aimPosition.set(worldAim.x, 0, worldAim.z);
    const dx = this.aimPosition.x - this.position.x;
    const dz = this.aimPosition.z - this.position.z;
    if (dx * dx + dz * dz > 0.04) {
      this.aimDir.set(dx, 0, dz).normalize();
      this.yaw = Math.atan2(this.aimDir.x, this.aimDir.z);
    }

    this.aimReticle.position.set(this.aimPosition.x, 0.09, this.aimPosition.z);
    this.aimReticle.rotation.z = this.animTime * 2.6;

    if (this.alive) {
      if (this.dashTimer > 0) {
        this.dashTimer -= dt;
        const dashSpeed = this.stats.moveSpeed * 3.15;
        this.position.addScaledVector(this.dashDir, dashSpeed * dt);
        if (Math.random() < 0.65) {
          onAfterimage(this.position, this.yaw);
        }
      } else if (moveVec.lengthSq() > 0.001) {
        this.position.addScaledVector(moveVec, this.stats.moveSpeed * dt);
      }
      map.resolvePosition(this.position, 0.65);
    }

    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.yaw;

    const moving = moveVec.lengthSq() > 0.01 && this.alive;
    if (moving) {
      this.walkCycle += dt * (this.stats.moveSpeed * 1.15);
    }

    if (this.attackAnimTimer > 0) {
      this.attackAnimTimer = Math.max(0, this.attackAnimTimer - dt);
    }

    if (this.rig.updatePose) {
      this.rig.updatePose({
        time: this.animTime,
        dt,
        isMoving: moving,
        walkCycle: this.walkCycle,
        attackTimer: this.attackAnimTimer,
        attackDuration: this.attackAnimDuration,
        attackStyle: this.attackAnimStyle,
        comboStep: this.comboStep,
        isHurt: this.hurtFlashTimer > 0,
        isShowcase: false,
      });
    } else {
      if (moving) {
        const swing = Math.sin(this.walkCycle) * 0.65;
        this.rig.leftLeg.rotation.x = swing;
        this.rig.rightLeg.rotation.x = -swing;
        this.rig.bodyGroup.position.y = Math.abs(Math.cos(this.walkCycle)) * 0.09;
        this.rig.hairGroup.rotation.x = 0.25 + Math.sin(this.walkCycle * 2) * 0.1;
      } else {
        this.rig.leftLeg.rotation.x *= 0.82;
        this.rig.rightLeg.rotation.x *= 0.82;
        this.rig.bodyGroup.position.y = Math.sin(this.animTime * 3) * 0.03;
        this.rig.hairGroup.rotation.x = 0.08 + Math.sin(this.animTime * 3) * 0.05;
      }

      if (this.attackAnimTimer > 0) {
        if (this.attackAnimStyle === 'spin') {
          this.rig.bodyGroup.rotation.y += dt * 24;
          this.rig.leftArm.rotation.z = 1.25;
          this.rig.rightArm.rotation.z = -1.25;
          this.rig.leftArm.rotation.x = -0.4;
          this.rig.rightArm.rotation.x = -0.4;
        } else if (this.attackAnimStyle === 'slash') {
          const swingPhase = (this.attackAnimDuration - this.attackAnimTimer) / this.attackAnimDuration;
          const dir = this.comboStep % 2 === 0 ? 1 : -1;
          this.rig.bodyGroup.rotation.y = dir * (swingPhase * 1.3 - 0.65);
          this.rig.rightArm.rotation.x = -1.3 + swingPhase * 1.4;
          this.rig.leftArm.rotation.x = -0.8 - swingPhase * 0.7;
          this.rig.leftArm.rotation.z = 0.2;
          this.rig.rightArm.rotation.z = -0.2;
        } else if (this.attackAnimStyle === 'shoot') {
          this.rig.bodyGroup.rotation.y = 0.35;
          this.rig.leftArm.rotation.x = -1.45;
          this.rig.rightArm.rotation.x = -1.2;
          this.rig.leftArm.rotation.z = 0;
          this.rig.rightArm.rotation.z = 0;
        } else {
          this.rig.bodyGroup.rotation.y = 0;
          this.rig.rightArm.rotation.x = -1.55;
          this.rig.leftArm.rotation.x = -0.9;
          this.rig.leftArm.rotation.z = 0.25;
          this.rig.rightArm.rotation.z = -0.15;
        }
      } else {
        this.rig.bodyGroup.rotation.y *= 0.8;
        this.rig.leftArm.rotation.z *= 0.8;
        this.rig.rightArm.rotation.z *= 0.8;
        const idleArm = moving ? Math.sin(this.walkCycle) * 0.4 : 0;
        this.rig.leftArm.rotation.x = -idleArm;
        this.rig.rightArm.rotation.x = idleArm - 0.2;
      }
    }

    this.rig.updateCustom?.(this.animTime, dt);
  }
}
