import * as THREE from 'three';

export interface BuildingPlacement {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  rotY: number;
}

export interface BuildingTheme {
  wallColor: number;
  trimColor: number;
  roofColor: number;
  windowGlow: number;
  style: 'gothic' | 'haussmann' | 'pagoda' | 'citadel';
}

/**
 * 參考 ProceduralBuildingsThreeJS 的程序化多層建築生成器
 * 純程式化產生多樓層立面、發光窗格紋理、凸出陽台、層間腰線（Cornice）與不同風格屋頂，
 * 搭配寬敞街道佈局，讓開放式割草戰場充滿立體城市遺跡感而不卡走位。
 */
export class ProceduralBuildingFactory {
  /** 產生程序化發光窗戶立面貼圖（每關地貌可切換不同窗光與石牆色調） */
  public static createFacadeTexture(
    wallHex: number,
    windowGlowHex: number,
    rand: () => number,
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    const wallCol = new THREE.Color(wallHex);
    ctx.fillStyle = `#${wallCol.getHexString()}`;
    ctx.fillRect(0, 0, 256, 512);

    // 細緻石磚接縫紋理
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.lineWidth = 2;
    for (let y = 0; y < 512; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }

    // 多層發光窗格（部分亮燈、部分暗窗，呈現城市夜景層次）
    const glowCol = new THREE.Color(windowGlowHex);
    const glowCss = `#${glowCol.getHexString()}`;
    const cols = 4;
    const rows = 8;
    const cellW = 256 / cols;
    const cellH = 512 / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const wx = c * cellW + 13;
        const wy = r * cellH + 10;
        const ww = cellW - 26;
        const wh = cellH - 22;

        // 窗框凹槽
        ctx.fillStyle = 'rgba(6, 9, 18, 0.85)';
        ctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);

        const lit = rand() < 0.62;
        if (lit) {
          const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
          grad.addColorStop(0, '#ffffff');
          grad.addColorStop(0.35, glowCss);
          grad.addColorStop(1, 'rgba(20, 28, 52, 0.85)');
          ctx.fillStyle = grad;
        } else {
          ctx.fillStyle = 'rgba(18, 25, 44, 0.9)';
        }
        ctx.fillRect(wx, wy, ww, wh);

        // 窗櫺十字格
        ctx.strokeStyle = 'rgba(10, 14, 26, 0.72)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(wx + ww * 0.5, wy);
        ctx.lineTo(wx + ww * 0.5, wy + wh);
        ctx.moveTo(wx, wy + wh * 0.52);
        ctx.lineTo(wx + ww, wy + wh * 0.52);
        ctx.stroke();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    return tex;
  }

  /** 建構單棟多層程序化建築群組 */
  public static buildBuilding(params: {
    width: number;
    depth: number;
    floors: number;
    floorHeight: number;
    theme: BuildingTheme;
    wallMat: THREE.MeshStandardMaterial;
    trimMat: THREE.MeshStandardMaterial;
    roofMat: THREE.MeshStandardMaterial;
    glowMat: THREE.MeshBasicMaterial;
    disposables: Array<{ dispose: () => void }>;
  }): THREE.Group {
    const { width, depth, floors, floorHeight, theme, wallMat, trimMat, roofMat, glowMat, disposables } = params;
    const totalH = floors * floorHeight;
    const group = new THREE.Group();

    // 1. 一樓基座門廊（略寬、厚實石造）
    const baseH = floorHeight * 1.1;
    const baseGeo = new THREE.BoxGeometry(width + 0.5, baseH, depth + 0.5);
    const base = new THREE.Mesh(baseGeo, trimMat);
    base.position.y = baseH * 0.5;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);
    disposables.push(baseGeo);

    // 發光入口拱門裝飾（前後兩側）
    const doorGeo = new THREE.BoxGeometry(Math.min(2.6, width * 0.34), baseH * 0.72, 0.24);
    for (const side of [-1, 1]) {
      const door = new THREE.Mesh(doorGeo, glowMat);
      door.position.set(0, baseH * 0.38, side * (depth * 0.5 + 0.22));
      group.add(door);
    }
    disposables.push(doorGeo);

    // 2. 主建築樓層塔身
    const bodyH = Math.max(floorHeight, totalH - baseH);
    const bodyGeo = new THREE.BoxGeometry(width, bodyH, depth);
    const body = new THREE.Mesh(bodyGeo, wallMat);
    body.position.y = baseH + bodyH * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);
    disposables.push(bodyGeo);

    // 3. 層間挑簷腰線（Cornices）與法式／中式陽台
    const ledgeGeo = new THREE.BoxGeometry(width + 0.65, 0.28, depth + 0.65);
    disposables.push(ledgeGeo);
    for (let f = 1; f <= floors; f++) {
      const y = f * floorHeight;
      const ledge = new THREE.Mesh(ledgeGeo, trimMat);
      ledge.position.y = y;
      ledge.castShadow = true;
      group.add(ledge);
    }

    // 兩側立體陽台護欄（參考 Haussmann / New York 立面細節）
    if (floors >= 3) {
      const balGeo = new THREE.BoxGeometry(width * 0.58, 0.55, 0.72);
      disposables.push(balGeo);
      for (let f = 2; f < floors; f += 2) {
        for (const zSide of [-1, 1]) {
          const bal = new THREE.Mesh(balGeo, trimMat);
          bal.position.set(0, f * floorHeight + 0.32, zSide * (depth * 0.5 + 0.3));
          group.add(bal);
        }
      }
    }

    // 4. 多樣化風格屋頂（哥德尖塔 / 巴黎曼薩德斜頂 / 中式重簷飛脊 / 魔導堡壘穹頂）
    const roofY = totalH + 0.14;
    if (theme.style === 'gothic') {
      const spireGeo = new THREE.ConeGeometry(Math.min(width, depth) * 0.68, floorHeight * 2.1, 4);
      spireGeo.rotateY(Math.PI / 4);
      const spire = new THREE.Mesh(spireGeo, roofMat);
      spire.position.y = roofY + floorHeight * 1.05;
      spire.castShadow = true;
      group.add(spire);
      disposables.push(spireGeo);

      const finialGeo = new THREE.OctahedronGeometry(0.45, 0);
      const finial = new THREE.Mesh(finialGeo, glowMat);
      finial.position.y = roofY + floorHeight * 2.25;
      group.add(finial);
      disposables.push(finialGeo);
    } else if (theme.style === 'haussmann') {
      const mansardGeo = new THREE.CylinderGeometry(
        Math.min(width, depth) * 0.45,
        Math.max(width, depth) * 0.72,
        floorHeight * 0.95,
        4,
      );
      mansardGeo.rotateY(Math.PI / 4);
      const mansard = new THREE.Mesh(mansardGeo, roofMat);
      mansard.position.y = roofY + floorHeight * 0.48;
      mansard.castShadow = true;
      group.add(mansard);
      disposables.push(mansardGeo);

      const trimRingGeo = new THREE.BoxGeometry(width * 0.62, 0.22, depth * 0.62);
      const trimRing = new THREE.Mesh(trimRingGeo, glowMat);
      trimRing.position.y = roofY + floorHeight * 0.98;
      group.add(trimRing);
      disposables.push(trimRingGeo);
    } else if (theme.style === 'pagoda') {
      // 重簷飛翹屋頂
      for (let tier = 0; tier < 2; tier++) {
        const scale = 1 - tier * 0.34;
        const eaveGeo = new THREE.ConeGeometry(
          Math.max(width, depth) * 0.85 * scale,
          floorHeight * 0.75 * scale,
          4,
        );
        eaveGeo.rotateY(Math.PI / 4);
        const eave = new THREE.Mesh(eaveGeo, roofMat);
        eave.position.y = roofY + tier * floorHeight * 0.78 + floorHeight * 0.38;
        eave.castShadow = true;
        group.add(eave);
        disposables.push(eaveGeo);
      }
      const lanternGeo = new THREE.SphereGeometry(0.42, 10, 8);
      const lantern = new THREE.Mesh(lanternGeo, glowMat);
      lantern.position.y = roofY + floorHeight * 1.65;
      group.add(lantern);
      disposables.push(lanternGeo);
    } else {
      // 魔導要塞鋸齒女牆 + 發光能量尖塔
      const crownGeo = new THREE.BoxGeometry(width + 0.4, 0.85, depth + 0.4);
      const crown = new THREE.Mesh(crownGeo, trimMat);
      crown.position.y = roofY + 0.42;
      group.add(crown);
      disposables.push(crownGeo);

      const beaconGeo = new THREE.CylinderGeometry(0.18, 0.48, floorHeight * 1.4, 6);
      const beacon = new THREE.Mesh(beaconGeo, glowMat);
      beacon.position.y = roofY + floorHeight * 0.9;
      group.add(beacon);
      disposables.push(beaconGeo);
    }

    return group;
  }
}
