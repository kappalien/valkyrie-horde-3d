import * as THREE from 'three';
import { buildStylizedFemaleRig } from './CharacterModelBuilder';
import type { CharacterClassDefinition } from './types';

/**
 * 職業 1：女性法師 — 星輝魔導師（Astral Sorceress）
 * 集結 Nova Beam 多層體積雷射炮、Cinder Fall 熔岩龜裂隕石與 Storm Lance 3D 分岔雷電！
 */
export const MageClass: CharacterClassDefinition = {
  id: 'mage',
  name: '女性法師',
  title: '星輝魔導師・艾莉絲',
  tag: '元素爆發 / 遠程毀滅',
  description: '駕馭星辰、熔岩與天雷的頂級魔導師，擁有體積雷射炮、熔岩裂縫星隕與 3D 分岔天雷清場。',
  accentHex: 0x8b6dff,
  accentCss: '#8b6dff',
  ratings: {
    power: 96,
    aoe: 99,
    speed: 68,
    crit: 76,
  },
  baseStats: {
    maxHp: 210,
    attack: 34,
    moveSpeed: 9.2,
    attackSpeed: 1.0,
    critChance: 0.2,
    critMultiplier: 1.9,
    cooldownReduction: 0.05,
  },
  skills: [
    {
      id: 'mage-arcane-bolt',
      name: '秘法星彈',
      icon: '✨',
      category: 'single',
      description: '連續發射 2 顆追蹤秘法星彈，命中後產生小型星爆傷害。',
      cooldown: 0.36,
      colorHex: 0x9b7bff,
      colorCss: '#9b7bff',
      animStyle: 'cast',
      targeting: { shape: 'line', range: 26, width: 2.0 },
      execute: (ctx) => {
        ctx.audio.playMagicCast(true);
        const side = new THREE.Vector3(-ctx.aimDir.z, 0, ctx.aimDir.x);
        const muzzle = ctx.playerPos.clone().add(new THREE.Vector3(0, 1.35, 0)).addScaledVector(ctx.aimDir, 0.9);
        ctx.vfx.spawnFlashLight(muzzle, 0x9b7bff, 6, 12, 0.18);

        for (let i = 0; i < 2; i++) {
          const offset = i === 0 ? -0.45 : 0.45;
          const origin = muzzle.clone().addScaledVector(side, offset);
          const dir = ctx.aimDir.clone().addScaledVector(side, offset * 0.22).normalize();
          ctx.projectiles.spawn({
            origin,
            direction: dir,
            speed: 30,
            maxRange: 30,
            radius: 0.85,
            damage: ctx.stats.attack * 0.92,
            critChance: ctx.stats.critChance,
            critMultiplier: ctx.stats.critMultiplier,
            color: 0x9b7bff,
            shape: 'orb',
            homingStrength: 5.8,
            explodeRadius: 2.1,
            knockback: 4.5,
            scale: 0.95,
          });
        }
        ctx.vfx.spawnBurst({
          position: muzzle,
          color: 0xb99eff,
          count: 8,
          speed: 5,
          upward: 2,
          size: 0.65,
          life: 0.28,
        });
      },
    },
    {
      id: 'mage-aurora-beam',
      name: '極光貫穿炮',
      icon: '⚡',
      category: 'single',
      description: '【Nova Beam】發射多層螺旋體積雷射炮，灼燒整條地面並對直線強敵造成毀滅貫穿傷害！',
      cooldown: 2.5,
      colorHex: 0x38e4ff,
      colorCss: '#38e4ff',
      animStyle: 'cast',
      targeting: { shape: 'line', range: 28, width: 3.6 },
      execute: (ctx) => {
        ctx.audio.playBeam();
        ctx.addScreenShake(0.52);

        const length = 28;
        const start = ctx.playerPos
          .clone()
          .add(new THREE.Vector3(0, 1.32, 0))
          .addScaledVector(ctx.aimDir, 1.0);
        const end = start.clone().addScaledVector(ctx.aimDir, length);

        // Multi-pass 體積螺旋雷射炮 + 砲口雙環 + 地面焦痕 + 動態強光
        ctx.vfx.spawnNovaBeam({
          start,
          end,
          coreRadius: 0.78,
          colorInner: 0x80f7ff,
          colorOuter: 0x3b82ff,
          duration: 0.58,
        });
        ctx.vfx.spawnMagicCircle({
          position: ctx.playerPos,
          radius: 2.6,
          color: 0x38e4ff,
          secondaryColor: 0xffffff,
          duration: 0.65,
        });
        ctx.vfx.spawnBurst({
          position: start,
          color: 0x6ef3ff,
          count: 24,
          speed: 11,
          upward: 4,
          size: 0.95,
          life: 0.42,
        });

        const hits = ctx.queryEnemiesInLine(
          ctx.playerPos.x,
          ctx.playerPos.z,
          ctx.aimDir.x,
          ctx.aimDir.z,
          length,
          2.0,
        );
        for (const enemy of hits) {
          ctx.damageEnemy(enemy, ctx.stats.attack * 3.05, {
            bonusCritChance: 0.25,
            knockDir: ctx.aimDir,
            knockForce: 10,
          });
          ctx.vfx.spawnBurst({
            position: new THREE.Vector3(enemy.x, 1.1, enemy.z),
            color: 0x38e4ff,
            count: 10,
            speed: 8.5,
            upward: 4,
            size: 0.88,
            life: 0.35,
          });
        }
      },
    },
    {
      id: 'mage-meteor-shower',
      name: '星隕天降',
      icon: '☄️',
      category: 'aoe',
      description: '【Cinder Fall】展開旋轉法陣召喚 6 顆體積火球星隕，砸裂地面留下熾熱熔岩龜裂轟炸敵群！',
      cooldown: 4.8,
      colorHex: 0xff6b35,
      colorCss: '#ff6b35',
      animStyle: 'cast',
      targeting: { shape: 'circle', range: 22, radius: 7.8 },
      execute: (ctx) => {
        ctx.audio.playMagicCast(false);
        const target = ctx.aimPos.clone();
        const dist = target.distanceTo(ctx.playerPos);
        if (dist > 22) {
          target.copy(ctx.playerPos).addScaledVector(ctx.aimDir, 22);
        }
        target.y = 0;

        const aoeRadius = 7.8;
        ctx.vfx.spawnMagicCircle({
          position: target,
          radius: aoeRadius,
          color: 0xff5a2b,
          secondaryColor: 0xffd166,
          duration: 1.9,
        });

        const meteorCount = 6;
        for (let i = 0; i < meteorCount; i++) {
          const angle = (i / meteorCount) * Math.PI * 2 + Math.random() * 0.5;
          const r = i === 0 ? 0.4 : 1.6 + Math.random() * (aoeRadius - 2.3);
          const impactPos = new THREE.Vector3(
            target.x + Math.cos(angle) * r,
            0.1,
            target.z + Math.sin(angle) * r,
          );

          ctx.vfx.spawnMeteor({
            target: impactPos,
            delay: i * 0.14,
            color: i % 2 === 0 ? 0xff5722 : 0xff9f1c,
            onImpact: (pos) => {
              ctx.audio.playExplosion();
              ctx.addScreenShake(0.45);
              const victims = ctx.queryEnemiesInRadius(pos.x, pos.z, 4.8);
              for (const enemy of victims) {
                const kDir = new THREE.Vector3(enemy.x - pos.x, 0, enemy.z - pos.z).normalize();
                ctx.damageEnemy(enemy, ctx.stats.attack * 2.2, {
                  knockDir: kDir,
                  knockForce: 10.5,
                });
              }
            },
          });
        }
      },
    },
    {
      id: 'mage-thunder-nova',
      name: '雷霆新星',
      icon: '🌩️',
      category: 'aoe',
      description: '【Storm Lance】引爆周身電離法陣，降下 3D 立體分岔天雷與連鎖粗雷柱貫穿周圍敵潮！',
      cooldown: 5.6,
      colorHex: 0x5be7ff,
      colorCss: '#5be7ff',
      animStyle: 'cast',
      targeting: { shape: 'self', range: 13.0, radius: 13.0 },
      execute: (ctx) => {
        ctx.audio.playThunder();
        ctx.addScreenShake(0.65);

        const radius = 13.0;
        ctx.vfx.spawnMagicCircle({
          position: ctx.playerPos,
          radius: radius * 0.72,
          color: 0x624bff,
          secondaryColor: 0x5be7ff,
          duration: 0.95,
        });
        ctx.vfx.spawnGroundDecal({
          position: ctx.playerPos,
          radius: radius * 0.72,
          mode: 'electric',
          hotColor: 0xffffff,
          coolColor: 0x5be7ff,
          duration: 2.2,
        });
        ctx.vfx.spawnFlashLight(ctx.playerPos, 0x5be7ff, 16, 28, 0.55);
        // LinearAbilityExtThreeJS — 召喚懸浮暗黑反射電離黑球持續放電！
        ctx.vfx.spawnElectricalSphere({
          position: ctx.playerPos,
          radius: 1.5,
          color: 0x5be7ff,
          duration: 2.5,
        });
        ctx.vfx.spawnShockwave({
          position: ctx.playerPos,
          maxRadius: radius,
          color: 0x5be7ff,
          duration: 0.48,
        });
        ctx.vfx.spawnBurst({
          position: ctx.playerPos.clone().add(new THREE.Vector3(0, 1.3, 0)),
          color: 0x70f3ff,
          count: 38,
          speed: 15,
          upward: 7,
          size: 1.1,
          life: 0.55,
        });

        const victims = ctx.queryEnemiesInRadius(ctx.playerPos.x, ctx.playerPos.z, radius);
        const origin = ctx.playerPos.clone().add(new THREE.Vector3(0, 1.6, 0));

        victims.forEach((enemy, idx) => {
          const ePos = new THREE.Vector3(enemy.x, 1.0, enemy.z);
          if (idx < 10) {
            // 前 10 隻同時承受 3D 粗體積連鎖閃電＋前 4 隻額外遭天降巨雷轟擊！
            ctx.vfx.spawnVolumetricLightning({
              start: origin,
              end: ePos,
              color: idx % 2 === 0 ? 0x5be7ff : 0xb388ff,
              thickness: 0.14,
              branches: 2,
              duration: 0.36,
              leaveScorch: idx < 6,
            });
            if (idx < 4) {
              const sky = new THREE.Vector3(enemy.x + (Math.random() - 0.5) * 3, 22, enemy.z + (Math.random() - 0.5) * 3);
              ctx.vfx.spawnVolumetricLightning({
                start: sky,
                end: ePos,
                color: 0x7ef9ff,
                thickness: 0.22,
                branches: 3,
                duration: 0.42,
                leaveScorch: true,
              });
            }
          }
          const kDir = new THREE.Vector3(enemy.x - ctx.playerPos.x, 0, enemy.z - ctx.playerPos.z).normalize();
          ctx.damageEnemy(enemy, ctx.stats.attack * 2.65, {
            bonusCritChance: 0.2,
            knockDir: kDir,
            knockForce: 11.5,
          });
        });
      },
    },
  ],
  buildModel: () => {
    const rig = buildStylizedFemaleRig({
      hairColor: 0xd9d8ff,
      outfitPrimary: 0x352472,
      outfitSecondary: 0xd8b4ff,
      glowColor: 0x8b6dff,
      hairStyle: 'long',
      hasCape: true,
    });

    // 精緻浮空星辰魔導杖（置於畫面左中開闊側，與 VRM 版一致，完全不被右側面板遮擋也不壓標題）
    const staffGroup = new THREE.Group();
    staffGroup.position.set(-0.58, 0.95, 0.18);
    staffGroup.rotation.set(0.06, 0, 0.12);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.02, 1.48, 10),
      new THREE.MeshStandardMaterial({
        color: 0xd8c8ff,
        metalness: 0.78,
        roughness: 0.22,
        emissive: 0x3b1d78,
        emissiveIntensity: 0.45,
      }),
    );
    pole.position.y = -0.12;

    const cradle = new THREE.Mesh(
      new THREE.TorusGeometry(0.2, 0.02, 8, 22, Math.PI * 1.35),
      new THREE.MeshStandardMaterial({
        color: 0xffe08a,
        emissive: 0x8b6dff,
        emissiveIntensity: 0.55,
        metalness: 0.8,
        roughness: 0.2,
      }),
    );
    cradle.position.y = 0.72;
    cradle.rotation.z = -Math.PI * 0.18;

    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.135, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xa682ff).multiplyScalar(1.6) }),
    );
    crystal.position.y = 0.74;

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.25, 0.014, 8, 26),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0x4beeff).multiplyScalar(1.55) }),
    );
    halo.position.y = 0.74;

    const haloInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.17, 0.011, 8, 22),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff79c6).multiplyScalar(1.48) }),
    );
    haloInner.position.y = 0.74;

    const backHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.52, 0.018, 8, 32),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9b7bff).multiplyScalar(1.45) }),
    );
    backHalo.position.set(0, 1.42, -0.38);
    rig.bodyGroup.add(backHalo);

    staffGroup.add(pole, cradle, crystal, halo, haloInner);
    rig.bodyGroup.add(staffGroup);

    rig.updateCustom = (time: number) => {
      staffGroup.position.y = 0.95 + Math.sin(time * 2.8) * 0.045;
      crystal.rotation.y = time * 2.5;
      crystal.position.y = 0.74 + Math.sin(time * 3.4) * 0.03;
      halo.rotation.x = time * 1.6;
      halo.rotation.y = time * 1.2;
      haloInner.rotation.y = -time * 2.1;
      haloInner.rotation.z = time * 1.5;
      backHalo.rotation.z = time * 1.1;
      backHalo.position.y = 1.42 + Math.sin(time * 2.8) * 0.045;
    };

    return rig;
  },
};
