import * as THREE from 'three';
import { buildStylizedFemaleRig } from './CharacterModelBuilder';
import type { CharacterClassDefinition } from './types';

/**
 * 職業 3：女性暴力雙刀刺客 — 猩紅雙刃・緋夜（Crimson Twin-Blade Assassin）
 * 集結 FBM 雙層電漿刀光、血雷瞬移（Storm Lance 血雷變體）、360° 旋風刀氣與裂地血晶十字斬！
 */
export const AssassinClass: CharacterClassDefinition = {
  id: 'assassin',
  name: '女性暴力雙刀刺客',
  title: '猩紅雙刃・緋夜',
  tag: '血雷暴擊 / 裂地刀氣',
  description: '揮舞雙持猩紅妖刃的狂暴女刺客，結合血雷瞬殺、FBM 電漿刀氣龍捲與裂地紅蓮十字斬。',
  accentHex: 0xff2e63,
  accentCss: '#ff2e63',
  ratings: {
    power: 94,
    aoe: 91,
    speed: 99,
    crit: 99,
  },
  baseStats: {
    maxHp: 255,
    attack: 36,
    moveSpeed: 11.4,
    attackSpeed: 1.32,
    critChance: 0.36,
    critMultiplier: 2.2,
    cooldownReduction: 0.08,
  },
  skills: [
    {
      id: 'assassin-blood-combo',
      name: '血影連斬',
      icon: '⚔️',
      category: 'single',
      description: '極速交替揮出 FBM 電漿雙層猩紅刀光，伴隨刀光閃耀對前方敵群造成狂暴連斬！',
      cooldown: 0.22,
      colorHex: 0xff2e63,
      colorCss: '#ff2e63',
      animStyle: 'slash',
      targeting: { shape: 'cone', range: 5.5, angleRad: Math.PI * 0.88 },
      execute: (ctx) => {
        const flip = ctx.comboStep % 2 === 0 ? 1 : -1;
        ctx.audio.playSlash(false);

        const pos = ctx.playerPos.clone().add(new THREE.Vector3(0, 1.15, 0));
        ctx.vfx.spawnFlashLight(pos.clone().addScaledVector(ctx.aimDir, 2.0), 0xff2e63, 7, 13, 0.16);

        // 雙層 FBM 電漿彎月刀光
        ctx.vfx.spawnSlashArc({
          position: pos,
          yaw: ctx.playerYaw,
          innerRadius: 1.25,
          outerRadius: 4.8,
          arcAngle: Math.PI * 1.12,
          colorCore: 0xffffff,
          colorEdge: 0xff1e56,
          duration: 0.22,
          tiltX: flip * 0.34,
          tiltZ: flip * 0.22,
          direction: flip,
        });
        ctx.vfx.spawnSlashArc({
          position: pos.clone().add(new THREE.Vector3(0, 0.12, 0)),
          yaw: ctx.playerYaw,
          innerRadius: 2.0,
          outerRadius: 5.2,
          arcAngle: Math.PI * 0.95,
          colorCore: 0xffccd5,
          colorEdge: 0xff758f,
          duration: 0.18,
          tiltX: flip * 0.22,
          direction: flip,
        });

        const victims = ctx.queryEnemiesInCone(
          ctx.playerPos.x,
          ctx.playerPos.z,
          ctx.aimDir.x,
          ctx.aimDir.z,
          5.3,
          Math.PI * 0.45,
        );
        for (const enemy of victims) {
          ctx.damageEnemy(enemy, ctx.stats.attack * 1.28, {
            knockDir: ctx.aimDir,
            knockForce: 5.5,
          });
          ctx.vfx.spawnBurst({
            position: new THREE.Vector3(enemy.x, 1.1, enemy.z),
            color: 0xff2e63,
            count: 8,
            speed: 8.5,
            upward: 4,
            size: 0.75,
            life: 0.26,
          });
        }
      },
    },
    {
      id: 'assassin-shadow-blink',
      name: '影刃瞬殺',
      icon: '🩸',
      category: 'single',
      description: '【影裂刀籠獨享】撕開猩紅暗影空間瞬移突襲，以四重立體交錯刀網必爆處決目標！',
      cooldown: 2.1,
      colorHex: 0xff5470,
      colorCss: '#ff5470',
      animStyle: 'slash',
      targeting: { shape: 'circle', range: 12, radius: 5.2 },
      execute: (ctx) => {
        ctx.audio.playDash();
        ctx.audio.playSlash(true);
        ctx.addScreenShake(0.5);

        const startPos = ctx.playerPos.clone();
        const nearest = ctx.findNearestEnemy(ctx.aimPos.x, ctx.aimPos.z, 9.5);
        let dest: THREE.Vector3;
        if (nearest) {
          dest = new THREE.Vector3(nearest.x, 0, nearest.z).addScaledVector(ctx.aimDir, 1.3);
        } else {
          const dist = Math.min(12, startPos.distanceTo(ctx.aimPos));
          dest = startPos.clone().addScaledVector(ctx.aimDir, Math.max(4, dist));
        }

        // 刺客專屬：猩紅暗影空間裂隙帶＋連續 6 道血影殘影（不再與法師雷電重複！）
        ctx.vfx.spawnShadowRiftTrail({
          start: startPos,
          end: dest,
          color: 0xff1e56,
        });

        for (let i = 0; i < 6; i++) {
          const p = new THREE.Vector3().lerpVectors(startPos, dest, i / 6);
          ctx.vfx.spawnAfterimage(p, ctx.playerYaw, 0xff2e63);
        }

        ctx.teleportPlayer(dest);

        const slashPos = dest.clone().add(new THREE.Vector3(0, 1.25, 0));
        ctx.vfx.spawnFlashLight(slashPos, 0xff2e63, 14, 22, 0.4);

        // 四重全方位立體刀籠處決（Omni-Slash Cage）
        const cageConfigs = [
          { yaw: ctx.playerYaw, tiltX: 0.65, tiltZ: 0.25, dir: 1, edge: 0xff1e56 },
          { yaw: ctx.playerYaw + Math.PI * 0.5, tiltX: -0.65, tiltZ: -0.25, dir: -1, edge: 0xff5470 },
          { yaw: ctx.playerYaw + Math.PI, tiltX: 0.45, tiltZ: -0.5, dir: 1, edge: 0xff9a3c },
          { yaw: ctx.playerYaw - Math.PI * 0.5, tiltX: -0.45, tiltZ: 0.5, dir: -1, edge: 0xff1e56 },
        ];
        for (const c of cageConfigs) {
          ctx.vfx.spawnSlashArc({
            position: slashPos,
            yaw: c.yaw,
            innerRadius: 0.9,
            outerRadius: 5.8,
            arcAngle: Math.PI * 1.25,
            colorCore: 0xffffff,
            colorEdge: c.edge,
            duration: 0.28,
            tiltX: c.tiltX,
            tiltZ: c.tiltZ,
            direction: c.dir,
          });
        }

        ctx.vfx.spawnShockwave({
          position: dest,
          maxRadius: 5.5,
          color: 0xff2e63,
          duration: 0.34,
        });
        ctx.vfx.spawnBurst({
          position: slashPos,
          color: 0xff2e63,
          count: 30,
          speed: 13.5,
          upward: 5.5,
          size: 1.0,
          life: 0.45,
        });

        const victims = ctx.queryEnemiesInRadius(dest.x, dest.z, 5.5);
        for (const enemy of victims) {
          const kDir = new THREE.Vector3(enemy.x - dest.x, 0, enemy.z - dest.z).normalize();
          ctx.damageEnemy(enemy, ctx.stats.attack * 2.95, {
            forceCrit: true,
            knockDir: kDir,
            knockForce: 10.5,
          });
        }
      },
    },
    {
      id: 'assassin-blade-storm',
      name: '猩紅劍刃風暴',
      icon: '🌪️',
      category: 'aoe',
      description: '高速旋轉雙刃掀起跟隨移動的 FBM 血紅刀氣龍捲，腳下焦灼裂地並持續絞殺周圍敵潮！',
      cooldown: 4.4,
      colorHex: 0xff1a53,
      colorCss: '#ff1a53',
      animStyle: 'spin',
      targeting: { shape: 'self', range: 7.0, radius: 7.0 },
      execute: (ctx) => {
        const ticks = 8;
        const radius = 7.0;

        // LinearAbilityExtThreeJS — 烈焰刀環王冠（Pyre Crown）破土升起環繞絞殺戰場！
        ctx.vfx.spawnPyreCrown({
          center: ctx.playerPos,
          radius: radius * 0.92,
          bladeCount: 14,
          colorInner: 0xfff0c2,
          colorOuter: 0xff1e56,
          duration: 1.75,
        });

        for (let i = 0; i < ticks; i++) {
          ctx.scheduleAction(i * 0.17, () => {
            const p = ctx.getPlayerPos();
            ctx.audio.playSlash(i % 2 === 0);
            ctx.addScreenShake(0.22);

            ctx.vfx.spawnSlashArc({
              position: new THREE.Vector3(p.x, 1.0 + (i % 3) * 0.28, p.z),
              yaw: i * 1.35,
              innerRadius: 1.5,
              outerRadius: radius,
              arcAngle: Math.PI * 1.85,
              colorCore: 0xffffff,
              colorEdge: i % 2 === 0 ? 0xff1744 : 0xff7b54,
              duration: 0.25,
              tiltX: (i % 2 === 0 ? 1 : -1) * 0.18,
              spinSpeed: 15,
              followTarget: ctx.getPlayerPos,
            });

            if (i % 2 === 0) {
              ctx.vfx.spawnFlashLight(p, 0xff2e63, 11, 20, 0.26);
              ctx.vfx.spawnShockwave({
                position: p,
                maxRadius: radius * 0.98,
                color: 0xff2e63,
                duration: 0.3,
              });
            }

            const victims = ctx.queryEnemiesInRadius(p.x, p.z, radius);
            for (const enemy of victims) {
              const kDir = new THREE.Vector3(enemy.x - p.x, 0, enemy.z - p.z).normalize();
              ctx.damageEnemy(enemy, ctx.stats.attack * 1.08, {
                bonusCritChance: 0.15,
                knockDir: kDir,
                knockForce: 5.0,
              });
            }
          });
        }
      },
    },
    {
      id: 'assassin-cross-cleave',
      name: '裂空十字斬',
      icon: '💥',
      category: 'aoe',
      description: '【三道斬裂焦痕獨享】劈出巨型立體 X 紅蓮刀光，釋放三道貫穿血刃波並撕裂三條熾紅斬痕！',
      cooldown: 5.0,
      colorHex: 0xff4d6d,
      colorCss: '#ff4d6d',
      animStyle: 'slash',
      targeting: { shape: 'cone', range: 24, angleRad: Math.PI * 0.36 },
      execute: (ctx) => {
        ctx.audio.playSlash(true);
        ctx.audio.playExplosion();
        ctx.addScreenShake(0.7);

        const pos = ctx.playerPos.clone().add(new THREE.Vector3(0, 1.25, 0));
        ctx.vfx.spawnFlashLight(pos, 0xff2e63, 16, 26, 0.55);

        // 巨型三層紅蓮十字斬擊弧（水平＋雙斜角立體交錯）
        ctx.vfx.spawnSlashArc({
          position: pos,
          yaw: ctx.playerYaw,
          innerRadius: 1.6,
          outerRadius: 8.2,
          arcAngle: Math.PI * 1.35,
          colorCore: 0xffffff,
          colorEdge: 0xff1e56,
          duration: 0.38,
          tiltX: 0.62,
          direction: 1,
        });
        ctx.vfx.spawnSlashArc({
          position: pos,
          yaw: ctx.playerYaw,
          innerRadius: 1.6,
          outerRadius: 8.2,
          arcAngle: Math.PI * 1.35,
          colorCore: 0xffffff,
          colorEdge: 0xff9a3c,
          duration: 0.38,
          tiltX: -0.62,
          direction: -1,
        });
        ctx.vfx.spawnSlashArc({
          position: pos,
          yaw: ctx.playerYaw,
          innerRadius: 2.0,
          outerRadius: 8.8,
          arcAngle: Math.PI * 1.1,
          colorCore: 0xffe5ec,
          colorEdge: 0xff0055,
          duration: 0.34,
          tiltX: 0,
          direction: 1,
        });

        // 3 道穿透血刃波 ＋ 沿地面切開 3 道熾紅發光斬裂焦痕（不再重複使用弓手晶刺！）
        const angles = [-0.28, 0, 0.28];
        for (const a of angles) {
          const dir = ctx.aimDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
          ctx.projectiles.spawn({
            origin: pos.clone().addScaledVector(dir, 1.2),
            direction: dir,
            speed: 34,
            maxRange: 27,
            radius: 2.2,
            damage: ctx.stats.attack * 2.55,
            critChance: ctx.stats.critChance + 0.25,
            critMultiplier: ctx.stats.critMultiplier,
            color: a === 0 ? 0xff1e56 : 0xff6b6b,
            shape: 'slashWave',
            pierce: 28,
            knockback: 12,
            scale: a === 0 ? 1.45 : 1.12,
          });

          ctx.vfx.spawnScorchLine({
            start: ctx.playerPos.clone().addScaledVector(dir, 1.2),
            direction: dir,
            length: 25,
            width: a === 0 ? 2.6 : 1.7,
            hotColor: 0xffe5ec,
            coolColor: 0xff1e56,
            duration: 2.4,
          });
        }

        ctx.vfx.spawnShockwave({
          position: ctx.playerPos,
          maxRadius: 8.6,
          color: 0xff2e63,
          duration: 0.42,
        });
      },
    },
  ],
  buildModel: () => {
    const rig = buildStylizedFemaleRig({
      hairColor: 0x1a1523,
      outfitPrimary: 0x241326,
      outfitSecondary: 0xff2e63,
      glowColor: 0xff2e63,
      hairStyle: 'twinTails',
      hasCape: false,
    });

    const makeBlade = (mirror: number) => {
      const bladeGroup = new THREE.Group();
      bladeGroup.position.set(mirror * 0.04, -0.45, 0.12);

      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.32, 6),
        new THREE.MeshStandardMaterial({ color: 0x1e1e2c, metalness: 0.8, roughness: 0.2 }),
      );
      handle.rotation.x = Math.PI / 2;

      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 0.14, 1.25),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2e63).multiplyScalar(2.4) }),
      );
      blade.position.z = 0.72;

      const edge = new THREE.Mesh(
        new THREE.ConeGeometry(0.08, 0.32, 4),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(2.6) }),
      );
      edge.rotation.x = Math.PI / 2;
      edge.position.z = 1.48;

      bladeGroup.add(handle, blade, edge);
      return bladeGroup;
    };

    const rightBlade = makeBlade(1);
    const leftBlade = makeBlade(-1);
    rig.weaponGroup.add(rightBlade);
    rig.leftArm.add(leftBlade);

    const scarf = new THREE.Mesh(
      new THREE.TorusGeometry(0.19, 0.05, 8, 16),
      new THREE.MeshStandardMaterial({ color: 0xd90429, roughness: 0.5 }),
    );
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 1.62;
    rig.bodyGroup.add(scarf);

    rig.updateCustom = (time: number) => {
      const pulse = 1 + Math.sin(time * 8) * 0.06;
      rightBlade.scale.set(1, pulse, 1);
      leftBlade.scale.set(1, pulse, 1);
    };

    return rig;
  },
};
