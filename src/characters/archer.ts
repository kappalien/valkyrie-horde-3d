import * as THREE from 'three';
import { buildStylizedFemaleRig } from './CharacterModelBuilder';
import type { CharacterClassDefinition } from './types';

/**
 * 職業 2：女性精靈弓箭手 — 月影精靈・希爾薇婭（Moonshadow Elven Ranger）
 * 集結自動追蹤穿透魔矢、Frost Lance 破土晶刺狙擊波與翡翠晶刺箭雨！
 */
export const ArcherClass: CharacterClassDefinition = {
  id: 'archer',
  name: '女性精靈弓箭手',
  title: '月影精靈・希爾薇婭',
  tag: '追蹤箭幕 / 霜風晶刺',
  description: '敏捷優雅的月影精靈射手，擅長自動追蹤穿透光箭、破土霜晶狙擊波與萬箭齊發清場。',
  accentHex: 0x2de2a8,
  accentCss: '#2de2a8',
  ratings: {
    power: 84,
    aoe: 92,
    speed: 93,
    crit: 90,
  },
  baseStats: {
    maxHp: 225,
    attack: 30,
    moveSpeed: 10.6,
    attackSpeed: 1.18,
    critChance: 0.28,
    critMultiplier: 2.0,
    cooldownReduction: 0.06,
  },
  skills: [
    {
      id: 'archer-pierce-shot',
      name: '穿心魔矢',
      icon: '🏹',
      category: 'single',
      description: '射出高速自動追蹤精靈箭，會彎曲鎖定敵人、連續穿透 2 名目標並附帶高額暴擊！',
      cooldown: 0.27,
      colorHex: 0x2de2a8,
      colorCss: '#2de2a8',
      animStyle: 'shoot',
      targeting: { shape: 'line', range: 28, width: 1.8 },
      execute: (ctx) => {
        ctx.audio.playBowShot(false);
        const origin = ctx.playerPos
          .clone()
          .add(new THREE.Vector3(0, 1.32, 0))
          .addScaledVector(ctx.aimDir, 0.9);
        ctx.vfx.spawnFlashLight(origin, 0x2de2a8, 5, 10, 0.16);

        ctx.projectiles.spawn({
          origin,
          direction: ctx.aimDir,
          speed: 40,
          maxRange: 34,
          radius: 0.8,
          damage: ctx.stats.attack * 1.18,
          critChance: ctx.stats.critChance + 0.1,
          critMultiplier: ctx.stats.critMultiplier,
          color: 0x2de2a8,
          shape: 'arrow',
          pierce: 2,
          homingStrength: 7.8,
          knockback: 5,
          scale: 1.08,
        });
      },
    },
    {
      id: 'archer-wind-snipe',
      name: '霜風晶刺狙擊',
      icon: '❄️',
      category: 'single',
      description: '【Frost Lance 獨享】射出必爆穿心巨箭，沿路徑撕裂冰紋並逐排破土爆發大量發光霜晶柱！',
      cooldown: 2.4,
      colorHex: 0x72ffea,
      colorCss: '#72ffea',
      animStyle: 'shoot',
      targeting: { shape: 'line', range: 30, width: 3.4 },
      execute: (ctx) => {
        ctx.audio.playBowShot(true);
        ctx.addScreenShake(0.46);

        const origin = ctx.playerPos
          .clone()
          .add(new THREE.Vector3(0, 1.32, 0))
          .addScaledVector(ctx.aimDir, 1.0);

        // 弓箭手獨享：Frost Lance 推進式破土霜晶柱波 + 聚風加速環（不再與法師雷射重複！）
        ctx.vfx.spawnWindGateRings({
          origin,
          direction: ctx.aimDir,
          color: 0x72ffea,
        });
        ctx.vfx.spawnCrystalFractureLine({
          start: ctx.playerPos.clone().addScaledVector(ctx.aimDir, 1.5),
          direction: ctx.aimDir,
          length: 29,
          width: 3.3,
          baseColor: 0x0ea5e9,
          rimColor: 0xb8fff6,
          rows: 13,
        });

        ctx.projectiles.spawn({
          origin,
          direction: ctx.aimDir,
          speed: 58,
          maxRange: 36,
          radius: 1.3,
          damage: ctx.stats.attack * 2.95,
          critChance: 1.0,
          critMultiplier: ctx.stats.critMultiplier + 0.35,
          color: 0x99ffee,
          shape: 'arrow',
          pierce: 15,
          knockback: 11.5,
          scale: 2.0,
        });

        ctx.vfx.spawnBurst({
          position: origin,
          color: 0x72ffea,
          count: 22,
          speed: 11,
          upward: 4,
          size: 0.9,
          life: 0.38,
        });
      },
    },
    {
      id: 'archer-multishot',
      name: '星散九重箭',
      icon: '🌟',
      category: 'aoe',
      description: '展開三層聚風加速光環，瞬間朝前方扇形齊射 9 支高速穿透精靈光箭！',
      cooldown: 3.4,
      colorHex: 0x4dff9e,
      colorCss: '#4dff9e',
      animStyle: 'shoot',
      targeting: { shape: 'cone', range: 20, angleRad: Math.PI * 0.52 },
      execute: (ctx) => {
        ctx.audio.playBowShot(true);
        ctx.addScreenShake(0.32);

        const count = 9;
        const totalSpread = Math.PI * 0.48;
        const origin = ctx.playerPos
          .clone()
          .add(new THREE.Vector3(0, 1.32, 0))
          .addScaledVector(ctx.aimDir, 0.85);

        ctx.vfx.spawnFlashLight(origin, 0x4dff9e, 10, 18, 0.3);
        // 弓箭手專屬聚風加速環（取代原本與刺客重複的刀光）
        ctx.vfx.spawnWindGateRings({
          origin,
          direction: ctx.aimDir,
          color: 0x4dff9e,
        });

        for (let i = 0; i < count; i++) {
          const offsetAngle = -totalSpread * 0.5 + (i / (count - 1)) * totalSpread;
          const dir = ctx.aimDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), offsetAngle);
          ctx.projectiles.spawn({
            origin,
            direction: dir,
            speed: 40,
            maxRange: 26,
            radius: 0.78,
            damage: ctx.stats.attack * 1.48,
            critChance: ctx.stats.critChance + 0.08,
            critMultiplier: ctx.stats.critMultiplier,
            color: i % 2 === 0 ? 0x2de2a8 : 0x9effc8,
            shape: 'arrow',
            pierce: 3,
            knockback: 6,
            scale: 1.15,
          });
        }
      },
    },
    {
      id: 'archer-arrow-rain',
      name: '萬箭齊發',
      icon: '🌧️',
      category: 'aoe',
      description: '【風靈藤蔓＋箭雨獨享】展開風紋法陣破土喚出翡翠靈藤環繞，連續降下三波漫天光箭雨收割！',
      cooldown: 5.4,
      colorHex: 0x3ef5c5,
      colorCss: '#3ef5c5',
      animStyle: 'shoot',
      targeting: { shape: 'circle', range: 24, radius: 8.6 },
      execute: (ctx) => {
        ctx.audio.playBowShot(true);
        const target = ctx.aimPos.clone();
        if (target.distanceTo(ctx.playerPos) > 24) {
          target.copy(ctx.playerPos).addScaledVector(ctx.aimDir, 24);
        }
        target.y = 0;

        const radius = 8.6;
        ctx.vfx.spawnMagicCircle({
          position: target,
          radius,
          color: 0x1ee6a8,
          secondaryColor: 0xb8ffea,
          duration: 2.0,
        });
        // GPU Vertex Shader 翡翠風靈藤蔓環繞箭雨區域舞動（與技能 2 冰晶完全區隔）
        ctx.vfx.spawnKrakenTendrils({
          center: target,
          radius: radius * 0.9,
          count: 12,
          baseColor: 0x0d9488,
          tipColor: 0x7effdf,
          duration: 2.15,
        });

        for (let wave = 0; wave < 3; wave++) {
          ctx.scheduleAction(wave * 0.38, () => {
            ctx.audio.playBowShot(true);
            ctx.addScreenShake(0.26);
            ctx.vfx.spawnArrowRainVisual(target, radius, 0x3effc3, 36);
            ctx.vfx.spawnShockwave({
              position: target,
              maxRadius: radius * 0.94,
              color: 0x2de2a8,
              duration: 0.36,
            });
            const victims = ctx.queryEnemiesInRadius(target.x, target.z, radius);
            for (const enemy of victims) {
              const kDir = new THREE.Vector3(enemy.x - target.x, 0, enemy.z - target.z).normalize();
              ctx.damageEnemy(enemy, ctx.stats.attack * 1.52, {
                bonusCritChance: 0.15,
                knockDir: kDir,
                knockForce: 4.5,
              });
            }
          });
        }
      },
    },
  ],
  buildModel: () => {
    const rig = buildStylizedFemaleRig({
      hairColor: 0xffe599,
      outfitPrimary: 0x134e4a,
      outfitSecondary: 0x6ee7b7,
      glowColor: 0x2de2a8,
      hairStyle: 'ponytail',
      pointedEars: true,
      hasCape: true,
    });

    const bowGroup = new THREE.Group();
    bowGroup.position.set(-0.04, -0.42, 0.25);
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(0.75, 0.04, 8, 22, Math.PI * 1.05),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0x2de2a8).multiplyScalar(2.1) }),
    );
    arc.rotation.z = -Math.PI * 0.52;
    arc.rotation.y = Math.PI * 0.5;

    const stringGeo = new THREE.CylinderGeometry(0.008, 0.008, 1.48, 4);
    const bowString = new THREE.Mesh(
      stringGeo,
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe6fff8).multiplyScalar(2.2) }),
    );
    bowString.position.z = -0.08;

    bowGroup.add(arc, bowString);
    rig.leftArm.add(bowGroup);

    const quiver = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.08, 0.72, 8),
      new THREE.MeshStandardMaterial({ color: 0x1f6f5b, roughness: 0.4, metalness: 0.4 }),
    );
    quiver.position.set(0.18, 1.32, -0.28);
    quiver.rotation.z = -0.32;
    rig.bodyGroup.add(quiver);

    rig.updateCustom = (time: number) => {
      arc.scale.setScalar(1 + Math.sin(time * 4) * 0.03);
    };

    return rig;
  },
};
