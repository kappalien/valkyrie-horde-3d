import * as THREE from 'three';

export interface ClassShowcaseWeaponBundle {
  /** 更新武器懸浮、旋轉光環與施放爆發動畫 */
  update: (time: number, acting: boolean, rHandWorld?: THREE.Vector3 | null, lHandWorld?: THREE.Vector3 | null) => void;
}

/**
 * 1. 女性法師：跟手浮空星辰魔導杖 ＋ 身後旋轉星輝光環
 */
export function attachMageOrnateVFX(bodyGroup: THREE.Group): ClassShowcaseWeaponBundle {
  const staff = new THREE.Group();
  staff.position.set(-0.56, 0.96, 0.22);
  staff.rotation.set(0.06, 0, 0.12);

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.019, 1.48, 10),
    new THREE.MeshStandardMaterial({
      color: 0xd8c8ff,
      metalness: 0.78,
      roughness: 0.22,
      emissive: 0x3b1d78,
      emissiveIntensity: 0.45,
    }),
  );
  pole.position.y = -0.14;

  const tipBottom = new THREE.Mesh(
    new THREE.ConeGeometry(0.032, 0.15, 6),
    new THREE.MeshStandardMaterial({ color: 0xffd166, metalness: 0.85, roughness: 0.2 }),
  );
  tipBottom.rotation.x = Math.PI;
  tipBottom.position.y = -0.94;

  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.052, 0.013, 8, 16),
    new THREE.MeshStandardMaterial({ color: 0xffd166, metalness: 0.85, roughness: 0.2 }),
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.56;

  const cradle = new THREE.Mesh(
    new THREE.TorusGeometry(0.2, 0.02, 8, 24, Math.PI * 1.35),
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
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xa682ff).multiplyScalar(1.65) }),
  );
  crystal.position.y = 0.74;

  const haloOuter = new THREE.Mesh(
    new THREE.TorusGeometry(0.26, 0.014, 8, 28),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x4beeff).multiplyScalar(1.55) }),
  );
  haloOuter.position.y = 0.74;

  const haloInner = new THREE.Mesh(
    new THREE.TorusGeometry(0.175, 0.011, 8, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff79c6).multiplyScalar(1.5) }),
  );
  haloInner.position.y = 0.74;

  const moteGeo = new THREE.OctahedronGeometry(0.034, 0);
  const moteMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x7ef9ff).multiplyScalar(1.75),
  });
  const motes: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(moteGeo, moteMat);
    staff.add(m);
    motes.push(m);
  }

  staff.add(pole, tipBottom, collar, cradle, crystal, haloOuter, haloInner);
  bodyGroup.add(staff);

  const backHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.56, 0.018, 8, 36),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9b7bff).multiplyScalar(1.45) }),
  );
  backHalo.position.set(0, 1.38, -0.36);
  bodyGroup.add(backHalo);

  const localHand = new THREE.Vector3();

  return {
    update: (time, acting, rHandWorld) => {
      if (rHandWorld) {
        localHand.copy(rHandWorld);
        bodyGroup.worldToLocal(localHand);
        const tx = THREE.MathUtils.clamp(localHand.x - 0.14, -0.78, -0.3);
        const ty = THREE.MathUtils.clamp(localHand.y + 0.06, 0.74, 1.3) + Math.sin(time * 2.8) * 0.04;
        const tz = THREE.MathUtils.clamp(localHand.z + (acting ? 0.34 : 0.16), -0.05, 0.75);
        staff.position.lerp(new THREE.Vector3(tx, ty, tz), 0.22);
      } else {
        staff.position.set(-0.56, 0.96 + Math.sin(time * 2.8) * 0.04, acting ? 0.48 : 0.22);
      }

      const speed = acting ? 3.0 : 1.0;
      staff.rotation.x = acting ? 0.36 : 0.06 + Math.sin(time * 2.0) * 0.035;
      staff.rotation.z = 0.12 + Math.cos(time * 1.8) * 0.025;

      crystal.rotation.y += 0.04 * speed;
      crystal.rotation.x = Math.sin(time * 2.4) * 0.28;
      crystal.position.y = 0.74 + Math.sin(time * 3.6) * 0.032;

      haloOuter.rotation.x = time * 1.4 * (acting ? 2.2 : 1);
      haloOuter.rotation.y = time * 1.1 * (acting ? 2.2 : 1);
      haloInner.rotation.y = -time * 1.9 * (acting ? 2.2 : 1);
      haloInner.rotation.z = time * 1.5;

      for (let i = 0; i < motes.length; i++) {
        const a = time * (2.6 * speed) + (i * Math.PI * 2) / 3;
        const r = acting ? 0.34 : 0.25;
        motes[i].position.set(Math.cos(a) * r, 0.74 + Math.sin(a * 1.7 + i) * 0.13, Math.sin(a) * r);
        motes[i].rotation.y = a * 2;
      }

      backHalo.rotation.z = time * (acting ? 2.6 : 1.1);
      backHalo.position.y = 1.38 + Math.sin(time * 2.6) * 0.045;
    },
  };
}

/**
 * 2. 女性精靈弓箭手：華麗月影星光長弓 ＋ 張弦搭箭蓄力精靈神箭 ＋ 雙重聚風魔法星環 ＋ 身後翡翠風輪
 *    以 XY 展示平面構圖（微轉 3/4 英雄射擊角度），確保從首頁正面一眼看清彎月弓臂、V 字拉弦與整支發光長箭！
 */
export function attachArcherOrnateVFX(bodyGroup: THREE.Group): ClassShowcaseWeaponBundle {
  const bowRoot = new THREE.Group();
  // 置於畫面左中開闊側，微斜向上指向左上方，3/4 英雄展演視角，弓＋弦＋箭＋特效完全立體清晰！
  bowRoot.position.set(-0.84, 1.22, 0.34);
  bowRoot.rotation.set(0.06, 0.24, -0.22);

  // 高飽和翡翠／青光／流金材質（避免純白過曝，讓 Bloom 呈現銳利鮮豔的翡翠霓虹光暈）
  const emeraldCoreMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x00f59b).multiplyScalar(1.42),
  });
  const cyanNeonMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x2ef2ff).multiplyScalar(1.48),
  });
  const goldGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffd166).multiplyScalar(1.38),
  });
  const darkEmeraldMetal = new THREE.MeshStandardMaterial({
    color: 0x0b3d35,
    emissive: 0x059669,
    emissiveIntensity: 0.45,
    metalness: 0.85,
    roughness: 0.2,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xffd166,
    emissive: 0xd97706,
    emissiveIntensity: 0.35,
    metalness: 0.9,
    roughness: 0.18,
  });

  // 雙層精靈彎月弓臂（位於 XY 平面，向左凸出、開口向右，正面視角 100% 展示優美弧線！）
  const outerArc = new THREE.Mesh(
    new THREE.TorusGeometry(0.84, 0.036, 10, 36, Math.PI * 1.12),
    emeraldCoreMat,
  );
  outerArc.rotation.z = Math.PI * 0.44;

  const spineArc = new THREE.Mesh(
    new THREE.TorusGeometry(0.79, 0.028, 8, 32, Math.PI * 1.06),
    darkEmeraldMetal,
  );
  spineArc.rotation.z = Math.PI * 0.47;

  const innerGoldArc = new THREE.Mesh(
    new THREE.TorusGeometry(0.74, 0.016, 8, 30, Math.PI * 1.0),
    goldTrimMat,
  );
  innerGoldArc.rotation.z = Math.PI * 0.5;

  // 弓臂外緣半透明翡翠能量光幕（讓整張弓自帶流光輪廓）
  const bowAuraArc = new THREE.Mesh(
    new THREE.TorusGeometry(0.88, 0.055, 8, 32, Math.PI * 1.06),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x00ffaa).multiplyScalar(1.25),
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  bowAuraArc.rotation.z = Math.PI * 0.47;

  // 上下精靈雙翼弓梢（Winged Tips）
  const wingGeo = new THREE.ConeGeometry(0.068, 0.4, 4);
  const topWing = new THREE.Mesh(wingGeo, goldGlowMat);
  topWing.position.set(0.18, 0.88, 0);
  topWing.rotation.z = -0.68;

  const botWing = new THREE.Mesh(wingGeo, goldGlowMat);
  botWing.position.set(0.18, -0.88, 0);
  botWing.rotation.z = Math.PI + 0.68;

  // 弓把中央精靈星晶與金環護架
  const gripGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.088, 0), cyanNeonMat);
  gripGem.position.set(-0.84, 0, 0);
  const gripHalo = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 8, 22), goldGlowMat);
  gripHalo.position.set(-0.84, 0, 0);

  // 拉滿呈鮮明 V 字的能量弓弦（連接上下弓梢至右方搭弦點）
  const stringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x7ef9ff).multiplyScalar(1.45),
  });
  const makeSegment = (p1: THREE.Vector3, p2: THREE.Vector3, radius: number, mat: THREE.Material) => {
    const dir = new THREE.Vector3().subVectors(p2, p1);
    const len = dir.length();
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 6), mat);
    mesh.position.copy(p1).add(p2).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return mesh;
  };
  const topTipPt = new THREE.Vector3(0.14, 0.82, 0);
  const botTipPt = new THREE.Vector3(0.14, -0.82, 0);
  const nockPt = new THREE.Vector3(0.46, 0, 0);
  const upperStr = makeSegment(topTipPt, nockPt, 0.01, stringMat);
  const lowerStr = makeSegment(botTipPt, nockPt, 0.01, stringMat);

  // ===== 搭弦蓄力精靈神箭（沿 -X 方向瞄準射出，箭身＋箭羽＋菱形箭鏃＋能量軌跡全部清晰可見！）=====
  const arrowGroup = new THREE.Group();
  arrowGroup.position.set(-0.22, 0, 0);

  // 金翠雙色修長箭身
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.015, 1.56, 8),
    emeraldCoreMat,
  );
  shaft.rotation.z = Math.PI / 2;

  const shaftHighlight = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.026, 1.48, 8),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x00ffbb).multiplyScalar(1.3),
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  shaftHighlight.rotation.z = Math.PI / 2;

  // 銳利翡翠星光箭鏃（指向 -X）
  const arrowHead = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.34, 4), cyanNeonMat);
  arrowHead.rotation.z = Math.PI / 2;
  arrowHead.position.x = -0.88;

  const arrowBarb = new THREE.Mesh(new THREE.ConeGeometry(0.056, 0.18, 4), goldGlowMat);
  arrowBarb.rotation.z = -Math.PI / 2;
  arrowBarb.position.x = -0.66;

  // 箭尾三片鮮明發光翠綠＋流金光羽（位於 +X 搭弦處）
  const featherGeo = new THREE.BoxGeometry(0.32, 0.095, 0.014);
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(featherGeo, i === 0 ? goldGlowMat : emeraldCoreMat);
    f.position.x = 0.62;
    f.rotation.x = (i * Math.PI) / 3;
    arrowGroup.add(f);
  }

  // 箭頭三層逆轉「精靈聚風蓄力魔法陣環」（Charge Gate Rings，垂直於箭身）
  const chargeRingA = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.015, 8, 28), emeraldCoreMat);
  chargeRingA.rotation.y = Math.PI / 2;
  chargeRingA.position.x = -0.64;

  const chargeRingB = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.012, 8, 24), cyanNeonMat);
  chargeRingB.rotation.y = Math.PI / 2;
  chargeRingB.position.x = -0.82;

  const chargeRingC = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.01, 8, 18), goldGlowMat);
  chargeRingC.rotation.y = Math.PI / 2;
  chargeRingC.position.x = -0.44;

  arrowGroup.add(shaft, shaftHighlight, arrowHead, arrowBarb, chargeRingA, chargeRingB, chargeRingC);

  // 6 顆環繞弓箭與箭尖飛舞的翡翠／流金風靈星塵
  const moteGeo = new THREE.OctahedronGeometry(0.036, 0);
  const motes: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const mat = i % 3 === 0 ? goldGlowMat : i % 2 === 0 ? cyanNeonMat : emeraldCoreMat;
    const m = new THREE.Mesh(moteGeo, mat);
    bowRoot.add(m);
    motes.push(m);
  }

  bowRoot.add(
    outerArc,
    spineArc,
    innerGoldArc,
    bowAuraArc,
    topWing,
    botWing,
    gripGem,
    gripHalo,
    upperStr,
    lowerStr,
    arrowGroup,
  );
  bodyGroup.add(bowRoot);

  // 身後翡翠＋青金雙層風之魔法輪（優雅不遮臉）
  const backWindRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.56, 0.016, 8, 36),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x00e699).multiplyScalar(1.38) }),
  );
  backWindRing.position.set(0, 1.38, -0.38);

  const backWindInner = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.011, 8, 28),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd166).multiplyScalar(1.3) }),
  );
  backWindInner.position.set(0, 1.38, -0.4);
  bodyGroup.add(backWindRing, backWindInner);

  const localHand = new THREE.Vector3();

  return {
    update: (time, acting, _rHandWorld, lHandWorld) => {
      if (lHandWorld) {
        localHand.copy(lHandWorld);
        bodyGroup.worldToLocal(localHand);
        const tx = THREE.MathUtils.clamp(localHand.x - 0.62, -1.02, -0.66);
        const ty = THREE.MathUtils.clamp(localHand.y + 0.16, 1.0, 1.44) + Math.sin(time * 2.5) * 0.04;
        const tz = THREE.MathUtils.clamp(localHand.z + (acting ? 0.42 : 0.26), 0.14, 0.8);
        bowRoot.position.lerp(new THREE.Vector3(tx, ty, tz), 0.2);
      } else {
        bowRoot.position.set(-0.84, 1.22 + Math.sin(time * 2.5) * 0.04, acting ? 0.56 : 0.34);
      }

      const speed = acting ? 3.2 : 1.0;
      const drawPulse = acting ? 0.12 : Math.sin(time * 2.8) * 0.05;
      arrowGroup.position.x = -0.22 + drawPulse;
      arrowGroup.rotation.x = time * (acting ? 10 : 1.8);

      chargeRingA.rotation.x = time * 2.4 * speed;
      chargeRingA.scale.setScalar(1 + Math.sin(time * 4.8) * 0.09);
      chargeRingB.rotation.x = -time * 3.5 * speed;
      chargeRingB.scale.setScalar(1 + Math.cos(time * 5.8) * 0.11);
      chargeRingC.rotation.x = time * 4.2 * speed;

      gripGem.rotation.y = time * 3.0;
      gripHalo.rotation.z = -time * 2.2;
      backWindRing.rotation.z = -time * (acting ? 2.5 : 0.9);
      backWindInner.rotation.z = time * (acting ? 3.2 : 1.4);
      backWindRing.position.y = 1.38 + Math.sin(time * 2.4) * 0.04;
      backWindInner.position.y = backWindRing.position.y;

      for (let i = 0; i < motes.length; i++) {
        const a = time * (2.3 * speed) + (i * Math.PI * 2) / motes.length;
        motes[i].position.set(
          -0.35 + Math.cos(a) * 0.55,
          Math.sin(a * 1.3 + i) * 0.62,
          Math.sin(a) * 0.28,
        );
        motes[i].rotation.y = a * 2;
      }
    },
  };
}

/**
 * 3. 女性暴力雙刀刺客：左右雙側「緋夜紅蓮妖刃」＋ 彎月血氣燃燒刃翼 ＋ 雙重紅蓮斬氣環 ＋ 交叉殺意光輪
 */
export function attachAssassinOrnateVFX(bodyGroup: THREE.Group): ClassShowcaseWeaponBundle {
  const crimsonCoreMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff1744).multiplyScalar(1.52),
  });
  const flameGoldMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff9100).multiplyScalar(1.48),
  });
  const crimsonTipMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff7597).multiplyScalar(1.55),
  });
  const auraShellMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff0a43).multiplyScalar(1.45),
    transparent: true,
    opacity: 0.44,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const wingArcMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff2e63).multiplyScalar(1.52),
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x161121,
    metalness: 0.9,
    roughness: 0.18,
  });
  const goldGuardMat = new THREE.MeshStandardMaterial({
    color: 0xffa62b,
    emissive: 0xd90429,
    emissiveIntensity: 0.55,
    metalness: 0.88,
    roughness: 0.18,
  });

  const makeDemonBlade = (sideSign: 1 | -1) => {
    const bladeRoot = new THREE.Group();

    // 暗黑金屬刀柄＋尾端紅寶石＋華麗雙翼金紅護手
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.022, 0.36, 8), darkMetalMat);
    handle.position.y = -0.32;

    const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), crimsonCoreMat);
    pommel.position.y = -0.52;

    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.048, 0.085), goldGuardMat);
    guard.position.y = -0.14;

    // 暗黑重金屬刀脊 + 熾紅高飽和妖刀刃芯 + 熔岩金流光中線 + 銳利紅粉鋒尖
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.042, 1.18, 0.058), darkMetalMat);
    spine.position.set(-sideSign * 0.015, 0.46, -0.018);

    const coreBlade = new THREE.Mesh(new THREE.BoxGeometry(0.032, 1.24, 0.095), crimsonCoreMat);
    coreBlade.position.set(sideSign * 0.018, 0.5, 0.02);

    const flameVein = new THREE.Mesh(new THREE.BoxGeometry(0.016, 1.06, 0.105), flameGoldMat);
    flameVein.position.set(sideSign * 0.008, 0.48, 0.026);

    const sharpTip = new THREE.Mesh(new THREE.ConeGeometry(0.074, 0.38, 4), crimsonTipMat);
    sharpTip.position.set(0, 1.28, 0.015);

    // 燃燒血氣電漿外殼（Additive Blending）
    const auraShell = new THREE.Mesh(new THREE.BoxGeometry(0.105, 1.48, 0.19), auraShellMat);
    auraShell.position.set(0, 0.58, 0.02);

    // 沿刀刃外側張開的「彎月血紅刀氣能量翼」（Crescent Blood Aura Wing）
    const bladeWave = new THREE.Mesh(
      new THREE.TorusGeometry(0.76, 0.046, 8, 28, Math.PI * 0.72),
      wingArcMat,
    );
    bladeWave.position.set(-sideSign * 0.48, 0.56, 0.02);
    bladeWave.rotation.z = sideSign > 0 ? -Math.PI * 0.36 : Math.PI * 0.64;

    // 雙層反向旋轉紅蓮＋熔岩金斬氣環（Orbiting Dual Slash Rings）
    const slashRingOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.25, 0.016, 8, 26),
      crimsonCoreMat,
    );
    slashRingOuter.position.set(0, 0.62, 0);
    slashRingOuter.rotation.x = Math.PI * 0.42;

    const slashRingInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.16, 0.012, 8, 22),
      flameGoldMat,
    );
    slashRingInner.position.set(0, 0.24, 0);
    slashRingInner.rotation.x = -Math.PI * 0.38;

    bladeRoot.add(
      handle,
      pommel,
      guard,
      spine,
      coreBlade,
      flameVein,
      sharpTip,
      auraShell,
      bladeWave,
      slashRingOuter,
      slashRingInner,
    );
    return { bladeRoot, auraShell, bladeWave, slashRingOuter, slashRingInner };
  };

  const rightBlade = makeDemonBlade(-1);
  const leftBlade = makeDemonBlade(1);

  // 左右對稱霸氣交叉懸浮展示（畫面左中與右側都超醒目且絕不擋面板！）
  rightBlade.bladeRoot.position.set(-0.68, 1.06, 0.28);
  rightBlade.bladeRoot.rotation.set(0.16, 0.22, 0.36);

  leftBlade.bladeRoot.position.set(0.64, 1.02, 0.28);
  leftBlade.bladeRoot.rotation.set(-0.12, -0.22, -0.4);

  bodyGroup.add(rightBlade.bladeRoot, leftBlade.bladeRoot);

  // 身後交叉猩紅殺意雙光環（Crossed Crimson Halos）
  const backHaloA = new THREE.Mesh(
    new THREE.TorusGeometry(0.6, 0.018, 8, 36),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1744).multiplyScalar(1.48) }),
  );
  backHaloA.position.set(0, 1.36, -0.36);
  backHaloA.rotation.y = 0.34;

  const backHaloB = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.014, 8, 32),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff8c00).multiplyScalar(1.48) }),
  );
  backHaloB.position.set(0, 1.36, -0.38);
  backHaloB.rotation.y = -0.34;

  bodyGroup.add(backHaloA, backHaloB);

  // 8 顆圍繞雙刀上下飛舞的熾紅＋流金電漿火塵粒子
  const sparkGeo = new THREE.OctahedronGeometry(0.038, 0);
  const sparks: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const s = new THREE.Mesh(sparkGeo, i % 2 === 0 ? crimsonCoreMat : flameGoldMat);
    bodyGroup.add(s);
    sparks.push(s);
  }

  return {
    update: (time, acting) => {
      const speed = acting ? 3.5 : 1.0;
      const pulse = 1 + Math.sin(time * (acting ? 18 : 7.5)) * 0.16;

      rightBlade.bladeRoot.position.set(
        -0.68 - (acting ? 0.12 : 0),
        1.06 + Math.sin(time * 3.2) * 0.05,
        acting ? 0.56 : 0.28,
      );
      rightBlade.bladeRoot.rotation.z = 0.36 + Math.sin(time * 2.5) * 0.07;
      rightBlade.bladeRoot.rotation.x = acting ? 0.85 : 0.16;
      rightBlade.auraShell.scale.set(pulse, 1, pulse);
      rightBlade.bladeWave.scale.setScalar(1 + Math.sin(time * 6) * 0.06);
      rightBlade.slashRingOuter.rotation.z = time * 3.4 * speed;
      rightBlade.slashRingOuter.position.y = 0.56 + Math.sin(time * 4.5) * 0.24;
      rightBlade.slashRingInner.rotation.z = -time * 4.6 * speed;

      leftBlade.bladeRoot.position.set(
        0.64 + (acting ? 0.12 : 0),
        1.02 + Math.cos(time * 3.2) * 0.05,
        acting ? 0.56 : 0.28,
      );
      leftBlade.bladeRoot.rotation.z = -0.4 - Math.cos(time * 2.5) * 0.07;
      leftBlade.bladeRoot.rotation.x = acting ? 0.85 : -0.12;
      leftBlade.auraShell.scale.set(pulse, 1, pulse);
      leftBlade.bladeWave.scale.setScalar(1 + Math.cos(time * 6) * 0.06);
      leftBlade.slashRingOuter.rotation.z = -time * 3.6 * speed;
      leftBlade.slashRingOuter.position.y = 0.56 + Math.cos(time * 4.5) * 0.24;
      leftBlade.slashRingInner.rotation.z = time * 4.8 * speed;

      backHaloA.rotation.z = time * 1.5 * speed;
      backHaloB.rotation.z = -time * 2.1 * speed;

      for (let i = 0; i < sparks.length; i++) {
        const a = time * (2.8 * speed) + (i * Math.PI * 2) / sparks.length;
        const r = 0.72 + Math.sin(time * 3 + i) * 0.15;
        sparks[i].position.set(
          Math.cos(a) * r,
          1.12 + Math.sin(a * 1.6 + i) * 0.46,
          Math.sin(a) * r * 0.72,
        );
        sparks[i].rotation.set(a * 2, a * 3, 0);
      }
    },
  };
}

/** 依職業 ID 統一掛載對應的華麗武器與光環 VFX（VRM 與內建角色通用！） */
export function attachClassShowcaseVFX(
  classId: string,
  bodyGroup: THREE.Group,
): ClassShowcaseWeaponBundle {
  if (classId === 'archer') return attachArcherOrnateVFX(bodyGroup);
  if (classId === 'assassin') return attachAssassinOrnateVFX(bodyGroup);
  return attachMageOrnateVFX(bodyGroup);
}
