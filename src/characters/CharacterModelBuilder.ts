import * as THREE from 'three';
import type { CharacterModelRig } from './types';

export interface FemaleHeroStyle {
  hairColor: number;
  skinColor?: number;
  outfitPrimary: number;
  outfitSecondary: number;
  glowColor: number;
  hairStyle: 'long' | 'ponytail' | 'twinTails';
  pointedEars?: boolean;
  hasCape?: boolean;
}

/**
 * 風格化女性 3D 英雄建構器
 * 建立具備修長比例、飄逸長髮/馬尾、裙甲/戰袍與發光裝飾的女性角色骨架，
 * 並回傳標準 CharacterModelRig 供動畫與武器系統驅動。
 */
export function buildStylizedFemaleRig(style: FemaleHeroStyle): CharacterModelRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const skinMat = new THREE.MeshStandardMaterial({
    color: style.skinColor ?? 0xffe0cc,
    roughness: 0.55,
    metalness: 0.05,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: style.hairColor,
    roughness: 0.42,
    metalness: 0.12,
  });
  const primaryMat = new THREE.MeshStandardMaterial({
    color: style.outfitPrimary,
    roughness: 0.35,
    metalness: 0.28,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: style.outfitSecondary,
    roughness: 0.3,
    metalness: 0.55,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(style.glowColor).multiplyScalar(2.1),
  });

  // 雙腿與長靴
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.16, 0.86, 0);
  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.16, 0.86, 0);

  const thighGeo = new THREE.CapsuleGeometry(0.105, 0.32, 6, 10);
  const bootGeo = new THREE.CylinderGeometry(0.105, 0.085, 0.48, 10);

  for (const leg of [leftLeg, rightLeg]) {
    const thigh = new THREE.Mesh(thighGeo, skinMat);
    thigh.position.y = -0.22;
    thigh.castShadow = true;

    const boot = new THREE.Mesh(bootGeo, secondaryMat);
    boot.position.y = -0.6;
    boot.castShadow = true;

    const bootTrim = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.02, 6, 14), glowMat);
    bootTrim.rotation.x = Math.PI / 2;
    bootTrim.position.y = -0.39;

    leg.add(thigh, boot, bootTrim);
    bodyGroup.add(leg);
  }

  // 腰身與上身鎧衣（女性纖細腰線）
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.21, 0.32, 12), primaryMat);
  waist.position.y = 1.02;
  waist.castShadow = true;
  bodyGroup.add(waist);

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.165, 0.42, 12), primaryMat);
  chest.position.y = 1.36;
  chest.castShadow = true;
  bodyGroup.add(chest);

  // 胸口寶石核心
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), glowMat);
  gem.position.set(0, 1.4, 0.21);
  bodyGroup.add(gem);

  // 戰裙 / 擺裙
  const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.56, 14, 1, true), primaryMat);
  skirt.material.side = THREE.DoubleSide;
  skirt.position.y = 0.82;
  skirt.castShadow = true;
  bodyGroup.add(skirt);

  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.035, 8, 18), secondaryMat);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 1.04;
  bodyGroup.add(belt);

  // 肩飾
  for (const side of [-1, 1]) {
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), secondaryMat);
    pauldron.scale.set(1.15, 0.65, 1.0);
    pauldron.position.set(side * 0.3, 1.54, 0);
    bodyGroup.add(pauldron);
  }

  // 披風（選配）
  if (style.hasCape) {
    const capeGeo = new THREE.PlaneGeometry(0.82, 1.15, 4, 4);
    const capeMat = new THREE.MeshStandardMaterial({
      color: style.outfitPrimary,
      emissive: new THREE.Color(style.glowColor),
      emissiveIntensity: 0.2,
      roughness: 0.5,
      side: THREE.DoubleSide,
    });
    const cape = new THREE.Mesh(capeGeo, capeMat);
    cape.position.set(0, 1.02, -0.27);
    cape.rotation.x = 0.2;
    bodyGroup.add(cape);
  }

  // 頭部與五官（發光眼眸）
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.82, 0);
  bodyGroup.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 14), skinMat);
  head.castShadow = true;
  headGroup.add(head);

  // 精靈尖耳
  if (style.pointedEars) {
    const earGeo = new THREE.ConeGeometry(0.055, 0.26, 6);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, skinMat);
      ear.position.set(side * 0.24, 0.02, -0.02);
      ear.rotation.z = -side * 1.15;
      ear.rotation.x = -0.25;
      headGroup.add(ear);
    }
  }

  // 雙眼
  const eyeGeo = new THREE.SphereGeometry(0.032, 8, 8);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, glowMat);
    eye.position.set(side * 0.085, 0.01, 0.2);
    headGroup.add(eye);
  }

  // 髮型與飄動髮束
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.255, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.65),
    hairMat,
  );
  hairCap.position.y = 0.02;
  headGroup.add(hairCap);

  // 瀏海
  const bangs = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.22, 6), hairMat);
  bangs.position.set(0, 0.08, 0.16);
  bangs.rotation.x = Math.PI + 0.35;
  headGroup.add(bangs);

  const hairGroup = new THREE.Group();
  hairGroup.position.set(0, 0.04, -0.18);
  headGroup.add(hairGroup);

  if (style.hairStyle === 'long') {
    const backHair = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.95, 10), hairMat);
    backHair.position.set(0, -0.44, -0.05);
    backHair.rotation.x = 0.18;
    hairGroup.add(backHair);
  } else if (style.hairStyle === 'ponytail') {
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.025, 8, 12), glowMat);
    tie.position.set(0, 0.04, -0.04);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.98, 10), hairMat);
    tail.position.set(0, -0.42, -0.14);
    tail.rotation.x = 0.32;
    hairGroup.add(tie, tail);
  } else {
    for (const side of [-1, 1]) {
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.82, 8), hairMat);
      tail.position.set(side * 0.2, -0.36, -0.08);
      tail.rotation.z = side * 0.28;
      tail.rotation.x = 0.22;
      hairGroup.add(tail);
    }
  }

  // 雙臂
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.34, 1.5, 0);
  const rightArm = new THREE.Group();
  rightArm.position.set(0.34, 1.5, 0);

  const armGeo = new THREE.CapsuleGeometry(0.075, 0.44, 6, 8);
  for (const arm of [leftArm, rightArm]) {
    const armMesh = new THREE.Mesh(armGeo, skinMat);
    armMesh.position.y = -0.25;
    armMesh.castShadow = true;

    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.22, 8), secondaryMat);
    bracer.position.y = -0.38;
    arm.add(armMesh, bracer);
    bodyGroup.add(arm);
  }

  const weaponGroup = new THREE.Group();
  rightArm.add(weaponGroup);

  return {
    root,
    bodyGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    hairGroup,
    weaponGroup,
  };
}
