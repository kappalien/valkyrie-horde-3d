import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import {
  createVRMAnimationClip,
  VRMAnimationLoaderPlugin,
  type VRMAnimation,
} from '@pixiv/three-vrm-animation';
import type { CharacterModelRig, CharacterPoseState } from './types';

let cachedBattleReadyAnim: Promise<VRMAnimation | null> | null = null;

/** 載入並快取公用「戰鬥準備.vrma」標準 VRM 動作（全角色共用） */
function loadBattleReadyVRMA(): Promise<VRMAnimation | null> {
  if (!cachedBattleReadyAnim) {
    cachedBattleReadyAnim = (async () => {
      try {
        const animLoader = new GLTFLoader();
        animLoader.register((parser) => new VRMAnimationLoaderPlugin(parser));
        const gltf = await animLoader.loadAsync('/animations/battle-ready.vrma');
        const list = gltf.userData.vrmAnimations as VRMAnimation[] | undefined;
        return list && list.length > 0 ? list[0] : null;
      } catch {
        return null;
      }
    })();
  }
  return cachedBattleReadyAnim;
}

export interface CustomModelEntry {
  url: string;
  fileName: string;
  isVrm: boolean;
  isObjectUrl: boolean;
}

interface StoredModelRecord {
  classId: string;
  fileName: string;
  isVrm: boolean;
  blob: Blob;
}

const MODEL_DB_NAME = 'valkyrie_horde_models_db';
const MODEL_STORE_NAME = 'models';

function openModelDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(MODEL_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MODEL_STORE_NAME)) {
        db.createObjectStore(MODEL_STORE_NAME, { keyPath: 'classId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPutModel(record: StoredModelRecord): Promise<void> {
  try {
    const db = await openModelDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MODEL_STORE_NAME, 'readwrite');
      tx.objectStore(MODEL_STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // 若無痕模式不支援 IndexedDB 則退回純記憶體模式
  }
}

async function idbDeleteModel(classId: string): Promise<void> {
  try {
    const db = await openModelDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MODEL_STORE_NAME, 'readwrite');
      tx.objectStore(MODEL_STORE_NAME).delete(classId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

async function idbGetAllModels(): Promise<StoredModelRecord[]> {
  try {
    const db = await openModelDB();
    const rows = await new Promise<StoredModelRecord[]>((resolve, reject) => {
      const tx = db.transaction(MODEL_STORE_NAME, 'readonly');
      const req = tx.objectStore(MODEL_STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredModelRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows;
  } catch {
    return [];
  }
}

/**
 * 每個職業自訂匯入模型的永久儲存庫（IndexedDB 持久化 + 記憶體 ObjectURL 快取）
 * 匯入 .vrm 或 .glb 一次後，重整網頁或重啟遊戲都會自動載入記住！
 */
class CustomModelStoreImpl {
  private readonly map = new Map<string, CustomModelEntry>();

  public async initFromIndexedDB(): Promise<void> {
    const rows = await idbGetAllModels();
    for (const row of rows) {
      if (!row?.blob || !row.classId) continue;
      const prev = this.map.get(row.classId);
      if (prev?.isObjectUrl) URL.revokeObjectURL(prev.url);
      this.map.set(row.classId, {
        url: URL.createObjectURL(row.blob),
        fileName: row.fileName,
        isVrm: row.isVrm,
        isObjectUrl: true,
      });
    }
  }

  public setFromFile(classId: string, file: File): CustomModelEntry {
    const prev = this.map.get(classId);
    if (prev?.isObjectUrl) {
      URL.revokeObjectURL(prev.url);
    }
    const url = URL.createObjectURL(file);
    const lower = file.name.toLowerCase();
    const isVrm = lower.endsWith('.vrm');
    const entry: CustomModelEntry = {
      url,
      fileName: file.name,
      isVrm,
      isObjectUrl: true,
    };
    this.map.set(classId, entry);
    void idbPutModel({ classId, fileName: file.name, isVrm, blob: file });
    return entry;
  }

  public get(classId: string): CustomModelEntry | undefined {
    return this.map.get(classId);
  }

  public clear(classId: string): void {
    const prev = this.map.get(classId);
    if (prev?.isObjectUrl) {
      URL.revokeObjectURL(prev.url);
    }
    this.map.delete(classId);
    void idbDeleteModel(classId);
  }
}

export const CustomModelStore = new CustomModelStoreImpl();

/** 建立精緻法師浮空星辰魔導杖（含新月托架、旋轉稜晶、雙層細光環與 3 顆環繞星塵） */
function buildOrnateMageStaff(): { group: THREE.Group; animate: (time: number, casting: boolean) => void } {
  const group = new THREE.Group();

  // 典雅銀紫杖身（長度適中 1.48m，杖頭精準落於角色肩頭平齊高度，完整入鏡不壓標題）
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

  // 杖底尖錐與中段金環裝飾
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

  // 杖頂新月法環托架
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

  // 懸浮核心星辰稜晶（適度 HDR 1.55x，清晰發光不糊成白球）
  const crystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.135, 0),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xa682ff).multiplyScalar(1.65) }),
  );
  crystal.position.y = 0.74;

  // 雙層反向旋轉細緻魔導光環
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

  // 3 顆環繞杖頂飛舞的微型星光粒子
  const moteGeo = new THREE.OctahedronGeometry(0.034, 0);
  const moteMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x7ef9ff).multiplyScalar(1.75),
  });
  const motes: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(moteGeo, moteMat);
    group.add(m);
    motes.push(m);
  }

  group.add(pole, tipBottom, collar, cradle, crystal, haloOuter, haloInner);

  const animate = (time: number, casting: boolean): void => {
    const speed = casting ? 3.2 : 1.0;
    crystal.rotation.y += 0.04 * speed;
    crystal.rotation.x = Math.sin(time * 2.4) * 0.28;
    crystal.position.y = 0.74 + Math.sin(time * 3.6) * 0.032;

    haloOuter.rotation.x = time * 1.4 * (casting ? 2.2 : 1);
    haloOuter.rotation.y = time * 1.1 * (casting ? 2.2 : 1);
    haloInner.rotation.y = -time * 1.9 * (casting ? 2.2 : 1);
    haloInner.rotation.z = time * 1.5;

    for (let i = 0; i < motes.length; i++) {
      const a = time * (2.6 * speed) + (i * Math.PI * 2) / 3;
      const r = casting ? 0.34 : 0.25;
      motes[i].position.set(
        Math.cos(a) * r,
        0.74 + Math.sin(a * 1.7 + i) * 0.13,
        Math.sin(a) * r,
      );
      motes[i].rotation.y = a * 2;
    }
  };

  return { group, animate };
}

/** 建立弓箭手／刺客手部發光武器物件 */
function buildClassWeaponForHand(
  classId: string,
  hand: 'left' | 'right',
): { object: THREE.Object3D; animate?: (time: number) => void } | null {
  if (classId === 'archer' && hand === 'left') {
    const bow = new THREE.Group();
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(0.76, 0.04, 8, 22, Math.PI * 1.05),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0x2de2a8).multiplyScalar(2.2) }),
    );
    arc.rotation.z = -Math.PI * 0.52;
    arc.rotation.y = Math.PI * 0.5;
    const str = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.009, 1.48, 4),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe6fff8).multiplyScalar(2.3) }),
    );
    str.position.z = -0.08;
    bow.add(arc, str);
    return {
      object: bow,
      animate: (time: number) => {
        arc.scale.setScalar(1 + Math.sin(time * 4) * 0.035);
      },
    };
  }

  if (classId === 'assassin') {
    const bladeGroup = new THREE.Group();
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.28, 6),
      new THREE.MeshStandardMaterial({ color: 0x1e1e2c, metalness: 0.8, roughness: 0.2 }),
    );
    handle.rotation.x = Math.PI / 2;
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.052, 0.13, 1.18),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2e63).multiplyScalar(2.5) }),
    );
    blade.position.z = 0.66;
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.075, 0.3, 4),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(2.6) }),
    );
    tip.rotation.x = Math.PI / 2;
    tip.position.z = 1.38;
    bladeGroup.add(handle, blade, tip);
    return {
      object: bladeGroup,
      animate: (time: number) => {
        bladeGroup.scale.set(1, 1 + Math.sin(time * 8) * 0.06, 1);
      },
    };
  }

  return null;
}

/**
 * 載入外部 .vrm 或 .glb 模型並封裝成統一的 CharacterModelRig
 * - .vrm：採用方案一「標準 VRMHumanoid 程式化骨架動作驅動 + 表情聯動 + 自動眨眼 + SpringBone 物理 + 手部武器掛載」
 * - .glb：支援內建 AnimationMixer（自動偵測 Idle / Run / Attack）或程式化律動
 */
export async function loadExternalCharacterRig(
  url: string,
  classId: string,
  isVrmHint?: boolean,
): Promise<CharacterModelRig> {
  const isVrm = isVrmHint ?? url.toLowerCase().endsWith('.vrm');
  const loader = new GLTFLoader();
  if (isVrm) {
    loader.register((parser) => new VRMLoaderPlugin(parser));
  }

  const gltf = await loader.loadAsync(url);

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // 佔位群組以滿足 CharacterModelRig 介面
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  const hairGroup = new THREE.Group();
  const weaponGroup = new THREE.Group();

  const vrm = gltf.userData.vrm as VRM | undefined;

  if (vrm) {
    // 優化網格並自動修正 VRM 0.x / 1.0 朝向（VRM 預設面向 -Z，遊戲正向為 +Z）
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    if (vrm.meta?.metaVersion === '0') {
      VRMUtils.rotateVRM0(vrm);
    }

    // 啟用陰影並微調材質避免 Bloom 過曝
    vrm.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
      }
    });

    // 以真實人形骨骼高度（頭骨至腳底）正規化身高至 2.0m，避免長髮／飾品／碰撞體導致角色被過度縮小！
    vrm.scene.updateMatrixWorld(true);
    const headRaw = vrm.humanoid?.getRawBoneNode('head');
    const footRaw =
      vrm.humanoid?.getRawBoneNode('leftFoot') ?? vrm.humanoid?.getRawBoneNode('rightFoot');

    let measuredHeight = 0;
    if (headRaw && footRaw) {
      const headPos = new THREE.Vector3();
      const footPos = new THREE.Vector3();
      headRaw.getWorldPosition(headPos);
      footRaw.getWorldPosition(footPos);
      measuredHeight = Math.abs(headPos.y - footPos.y) + 0.28;
    }

    const box = new THREE.Box3().setFromObject(vrm.scene);
    const boxHeight = box.getSize(new THREE.Vector3()).y;
    const effectiveHeight = measuredHeight > 0.35 ? measuredHeight : boxHeight;
    const scale = effectiveHeight > 0.01 ? 2.02 / effectiveHeight : 1;

    vrm.scene.scale.setScalar(scale);
    vrm.scene.updateMatrixWorld(true);

    // 貼齊地面 y = 0（優先用腳底骨骼對齊，避免飄空或陷地）
    if (footRaw) {
      const footWorld = new THREE.Vector3();
      footRaw.getWorldPosition(footWorld);
      vrm.scene.position.y -= footWorld.y - 0.07;
    } else {
      box.setFromObject(vrm.scene);
      vrm.scene.position.y -= box.min.y;
    }

    // 讓 VRM 面向 +Z（rotateVRM0 已將 VRM0 轉向 +Z；VRM1 預設面對 -Z 需旋轉 180°）
    if (vrm.meta?.metaVersion === '1') {
      vrm.scene.rotation.y = Math.PI;
    }

    bodyGroup.add(vrm.scene);

    // 【關鍵修正】
    // 1. 弓箭手／刺客武器掛載於真實渲染手骨並以真實 worldScale 反向補償
    // 2. 法師採用「跟手浮空星辰魔導杖」掛於 bodyGroup（100% 不受各款 VRM 手骨旋轉與縮放差異影響！）
    const customAnimators: Array<(time: number, casting: boolean) => void> = [];
    const worldScaleVec = new THREE.Vector3();

    const rHand =
      vrm.humanoid?.getRawBoneNode('rightHand') ?? vrm.humanoid?.getNormalizedBoneNode('rightHand');
    const lHand =
      vrm.humanoid?.getRawBoneNode('leftHand') ?? vrm.humanoid?.getNormalizedBoneNode('leftHand');
    const rWeapon = buildClassWeaponForHand(classId, 'right');
    const lWeapon = buildClassWeaponForHand(classId, 'left');

    if (rHand && rWeapon) {
      rHand.getWorldScale(worldScaleVec);
      const inv = worldScaleVec.x > 0.001 ? 1 / worldScaleVec.x : 1 / scale;
      rWeapon.object.scale.setScalar(inv);
      rHand.add(rWeapon.object);
      if (rWeapon.animate) customAnimators.push((t) => rWeapon.animate!(t));
    }
    if (lHand && lWeapon) {
      lHand.getWorldScale(worldScaleVec);
      const inv = worldScaleVec.x > 0.001 ? 1 / worldScaleVec.x : 1 / scale;
      lWeapon.object.scale.setScalar(inv);
      lHand.add(lWeapon.object);
      if (lWeapon.animate) customAnimators.push((t) => lWeapon.animate!(t));
    }

    // 法師專屬：跟手浮空星辰魔導杖 + 身後旋轉星輝光環（掛於 bodyGroup 保證永不穿模、永不擋臉）
    if (classId === 'mage') {
      const mageStaff = buildOrnateMageStaff();
      mageStaff.group.position.set(-0.52, 0.96, 0.24);
      mageStaff.group.rotation.set(0.08, 0, 0.12);
      bodyGroup.add(mageStaff.group);

      const backHalo = new THREE.Mesh(
        new THREE.TorusGeometry(0.56, 0.018, 8, 36),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9b7bff).multiplyScalar(1.45) }),
      );
      backHalo.position.set(0, 1.38, -0.36);
      bodyGroup.add(backHalo);

      const handWorldPos = new THREE.Vector3();
      const handLocalPos = new THREE.Vector3();

      customAnimators.push((time: number, casting: boolean) => {
        // 追蹤右手世界位置轉換為 bodyGroup 局部座標，讓法杖自然伴隨右手懸浮立姿！
        if (rHand) {
          rHand.getWorldPosition(handWorldPos);
          handLocalPos.copy(handWorldPos);
          bodyGroup.worldToLocal(handLocalPos);
          const targetX = THREE.MathUtils.clamp(handLocalPos.x - 0.14, -0.78, -0.26);
          const targetY = THREE.MathUtils.clamp(handLocalPos.y + 0.08, 0.72, 1.32) + Math.sin(time * 2.8) * 0.04;
          const targetZ = THREE.MathUtils.clamp(handLocalPos.z + (casting ? 0.34 : 0.14), -0.1, 0.75);
          mageStaff.group.position.lerp(new THREE.Vector3(targetX, targetY, targetZ), 0.22);
        } else {
          mageStaff.group.position.set(-0.52, 0.96 + Math.sin(time * 2.8) * 0.04, casting ? 0.52 : 0.24);
        }

        mageStaff.group.rotation.x = casting ? 0.38 : 0.08 + Math.sin(time * 2.0) * 0.04;
        mageStaff.group.rotation.z = 0.12 + Math.cos(time * 1.8) * 0.03;
        mageStaff.animate(time, casting);

        backHalo.rotation.z = time * (casting ? 2.6 : 1.1);
        backHalo.position.y = 1.38 + Math.sin(time * 2.6) * 0.045;
      });
    }

    // 載入「戰鬥準備.vrma」作為首頁 3D 展示與站立待機動作（所有 VRM 女角通用！）
    let vrmMixer: THREE.AnimationMixer | null = null;
    let idleAction: THREE.AnimationAction | null = null;
    const vrmAnim = await loadBattleReadyVRMA();
    if (vrmAnim) {
      try {
        const clip = createVRMAnimationClip(vrmAnim, vrm);
        vrmMixer = new THREE.AnimationMixer(vrm.scene);
        idleAction = vrmMixer.clipAction(clip);
        idleAction.setLoop(THREE.LoopRepeat, Infinity);
        idleAction.play();
      } catch {
        vrmMixer = null;
        idleAction = null;
      }
    }

    let wasUsingVrma = false;

    // 混合方案：首頁與站立待機使用「戰鬥準備.vrma」，奔跑與施放技能使用修正後的標準 Humanoid 骨架驅動
    const updatePose = (pose: CharacterPoseState): void => {
      const h = vrm.humanoid;
      const shouldUseVrmaIdle =
        Boolean(vrmMixer && idleAction) &&
        (pose.isShowcase || (!pose.isMoving && pose.attackTimer <= 0));

      if (shouldUseVrmaIdle && vrmMixer && idleAction) {
        if (!wasUsingVrma) {
          wasUsingVrma = true;
          vrm.humanoid?.resetNormalizedPose();
          idleAction.reset().play();
        }
        vrmMixer.update(pose.dt);
        // 鎖定 hips 水平座標於原地，保留真實重心起伏與全身戰鬥準備姿態
        const hips = h?.getNormalizedBoneNode('hips');
        if (hips) {
          hips.position.x = 0;
          hips.position.z = 0;
        }
        bodyGroup.rotation.y *= 0.85;
        bodyGroup.position.y = 0;
      } else if (h) {
        if (wasUsingVrma) {
          wasUsingVrma = false;
          h.resetNormalizedPose();
        }

        const spine = h.getNormalizedBoneNode('spine');
        const chest = h.getNormalizedBoneNode('chest');
        const head = h.getNormalizedBoneNode('head');
        const lUpperArm = h.getNormalizedBoneNode('leftUpperArm');
        const rUpperArm = h.getNormalizedBoneNode('rightUpperArm');
        const lLowerArm = h.getNormalizedBoneNode('leftLowerArm');
        const rLowerArm = h.getNormalizedBoneNode('rightLowerArm');
        const lUpperLeg = h.getNormalizedBoneNode('leftUpperLeg');
        const rUpperLeg = h.getNormalizedBoneNode('rightUpperLeg');
        const lLowerLeg = h.getNormalizedBoneNode('leftLowerLeg');
        const rLowerLeg = h.getNormalizedBoneNode('rightLowerLeg');

        // 1. 基礎待機姿勢（修正 Z 軸正負號：左臂負 Z、右臂正 Z 才會自然垂放！）
        const breath = Math.sin(pose.time * 2.6) * 0.03;
        if (spine) spine.rotation.set(0.05 + breath, 0, 0);
        if (chest) chest.rotation.set(breath, 0, 0);
        if (head) head.rotation.set(0, Math.sin(pose.time * 0.9) * 0.05, 0);

        if (lUpperArm) lUpperArm.rotation.set(-0.08, 0, -1.16);
        if (rUpperArm) rUpperArm.rotation.set(-0.08, 0, 1.16);
        if (lLowerArm) lLowerArm.rotation.set(0, 0.24, -0.1);
        if (rLowerArm) rLowerArm.rotation.set(0, -0.24, 0.1);

        // 2. 奔跑腿部與上半身擺動
        if (pose.isMoving && !pose.isShowcase) {
          const s = Math.sin(pose.walkCycle);
          const c = Math.cos(pose.walkCycle);
          if (lUpperLeg) lUpperLeg.rotation.set(-s * 0.72, 0, 0);
          if (rUpperLeg) rUpperLeg.rotation.set(s * 0.72, 0, 0);
          if (lLowerLeg) lLowerLeg.rotation.set(Math.max(0, c * 0.85), 0, 0);
          if (rLowerLeg) rLowerLeg.rotation.set(Math.max(0, -c * 0.85), 0, 0);
          if (spine) spine.rotation.x = 0.16;
          if (lUpperArm) lUpperArm.rotation.x = s * 0.52;
          if (rUpperArm) rUpperArm.rotation.x = -s * 0.52;
          bodyGroup.position.y = Math.abs(c) * 0.08;
        } else {
          if (lUpperLeg) lUpperLeg.rotation.set(0, 0, -0.04);
          if (rUpperLeg) rUpperLeg.rotation.set(0, 0, 0.04);
          if (lLowerLeg) lLowerLeg.rotation.set(0.04, 0, 0);
          if (rLowerLeg) rLowerLeg.rotation.set(0.04, 0, 0);
          bodyGroup.position.y = Math.sin(pose.time * 2.5) * 0.025;
        }

        // 3. 職業專屬技能施放動作（修正後 Z 軸方向）
        if (pose.attackTimer > 0 && !pose.isShowcase) {
          const p = 1 - pose.attackTimer / Math.max(0.05, pose.attackDuration);
          if (pose.attackStyle === 'spin') {
            bodyGroup.rotation.y += pose.dt * 23;
            if (lUpperArm) lUpperArm.rotation.set(0, 0, -0.18);
            if (rUpperArm) rUpperArm.rotation.set(0, 0, 0.18);
            if (lLowerArm) lLowerArm.rotation.set(0, 0.12, 0);
            if (rLowerArm) rLowerArm.rotation.set(0, -0.12, 0);
          } else if (pose.attackStyle === 'slash') {
            const dir = pose.comboStep % 2 === 0 ? 1 : -1;
            const swing = Math.sin(p * Math.PI);
            if (spine) spine.rotation.y = dir * (p * 1.15 - 0.55);
            if (rUpperArm) rUpperArm.rotation.set(-1.15 + p * 1.45, dir * 0.35, 0.72);
            if (lUpperArm) lUpperArm.rotation.set(-0.75 - swing * 0.65, -dir * 0.3, -0.72);
            if (rLowerArm) rLowerArm.rotation.set(-0.25, -0.45, 0);
            if (lLowerArm) lLowerArm.rotation.set(-0.25, 0.45, 0);
          } else if (pose.attackStyle === 'shoot') {
            if (spine) spine.rotation.y = 0.55;
            if (lUpperArm) lUpperArm.rotation.set(-1.35, 0.12, -0.42);
            if (lLowerArm) lLowerArm.rotation.set(0, 0.1, 0);
            const draw = Math.sin(Math.min(1, p * 2.2) * Math.PI);
            if (rUpperArm) rUpperArm.rotation.set(-1.25, -0.35, 0.55);
            if (rLowerArm) rLowerArm.rotation.set(-0.25, -1.15 * draw - 0.3, 0);
          } else {
            // cast 法師前推施法
            const surge = Math.sin(p * Math.PI);
            if (spine) spine.rotation.x = -0.1 * surge;
            if (rUpperArm) rUpperArm.rotation.set(-1.35 - surge * 0.32, 0, 0.55);
            if (rLowerArm) rLowerArm.rotation.set(-0.18, -0.35, 0);
            if (lUpperArm) lUpperArm.rotation.set(-0.95, 0.2, -0.68);
            if (lLowerArm) lLowerArm.rotation.set(-0.2, 0.45, 0);
          }
        } else {
          bodyGroup.rotation.y *= 0.82;
        }
      }

      // 4. 表情聯動與自動眨眼
      const expr = vrm.expressionManager;
      if (expr) {
        const blinkCycle = pose.time % 4.2;
        const blinkVal = blinkCycle > 4.02 ? Math.sin(((blinkCycle - 4.02) / 0.18) * Math.PI) : 0;
        expr.setValue('blink', blinkVal);
        expr.setValue('happy', pose.isShowcase ? 0.45 : 0);
        expr.setValue('angry', pose.attackTimer > 0 && !pose.isShowcase ? 0.7 : 0);
        expr.setValue('surprised', pose.isHurt ? 0.85 : 0);
      }

      // 5. 更新 VRM SpringBone 物理（頭髮／裙擺自然飄動！）與職業武器發光動畫
      vrm.update(pose.dt);
      const isCasting = pose.attackTimer > 0 && !pose.isShowcase;
      for (const animFn of customAnimators) {
        animFn(pose.time, isCasting);
      }
    };

    return {
      root,
      bodyGroup,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      hairGroup,
      weaponGroup,
      updatePose,
      getHeadWorldPosition: (out: THREE.Vector3) => {
        const hb = vrm.humanoid?.getRawBoneNode('head');
        if (hb) {
          hb.getWorldPosition(out);
          out.y += 0.08; // 微調對焦至臉部中央
          return out;
        }
        return out.set(0, 1.78, 0);
      },
      dispose: () => {
        vrmMixer?.stopAllAction();
        VRMUtils.deepDispose(vrm.scene);
      },
    };
  }

  // ===== 一般 GLB / GLTF 模型 =====
  const model = gltf.scene;
  model.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const scale = size.y > 0.01 ? 1.82 / size.y : 1;
  model.scale.setScalar(scale);
  box.setFromObject(model);
  model.position.y -= box.min.y;
  bodyGroup.add(model);

  // 若 GLB 附帶內建動畫（例如 Mixamo 匯出），自動透過 AnimationMixer 切換播放
  let mixer: THREE.AnimationMixer | null = null;
  let idleAction: THREE.AnimationAction | null = null;
  let runAction: THREE.AnimationAction | null = null;
  let attackAction: THREE.AnimationAction | null = null;
  let currentAction: THREE.AnimationAction | null = null;

  if (gltf.animations && gltf.animations.length > 0) {
    mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) {
      const n = clip.name.toLowerCase();
      if (!runAction && (n.includes('run') || n.includes('walk'))) {
        runAction = mixer.clipAction(clip);
      } else if (!attackAction && (n.includes('attack') || n.includes('slash') || n.includes('cast') || n.includes('shoot'))) {
        attackAction = mixer.clipAction(clip);
      } else if (!idleAction && n.includes('idle')) {
        idleAction = mixer.clipAction(clip);
      }
    }
    if (!idleAction) {
      idleAction = mixer.clipAction(gltf.animations[0]);
    }
    currentAction = idleAction;
    currentAction.play();
  }

  const switchAction = (next: THREE.AnimationAction | null) => {
    if (!next || next === currentAction) return;
    currentAction?.fadeOut(0.14);
    next.reset().fadeIn(0.14).play();
    currentAction = next;
  };

  const updatePose = (pose: CharacterPoseState): void => {
    if (mixer) {
      if (pose.attackTimer > 0 && attackAction && !pose.isShowcase) {
        switchAction(attackAction);
      } else if (pose.isMoving && runAction && !pose.isShowcase) {
        switchAction(runAction);
      } else {
        switchAction(idleAction);
      }
      mixer.update(pose.dt);
    }

    // 搭配程式化動態輔助（即使靜態 GLB 也有動感）
    if (pose.attackTimer > 0 && !pose.isShowcase) {
      if (pose.attackStyle === 'spin') {
        bodyGroup.rotation.y += pose.dt * 23;
      } else {
        const p = 1 - pose.attackTimer / Math.max(0.05, pose.attackDuration);
        bodyGroup.position.z = Math.sin(p * Math.PI) * 0.25;
      }
    } else {
      bodyGroup.rotation.y *= 0.82;
      bodyGroup.position.z *= 0.8;
      bodyGroup.position.y = pose.isMoving ? Math.abs(Math.sin(pose.walkCycle)) * 0.12 : Math.sin(pose.time * 2.5) * 0.03;
    }
  };

  return {
    root,
    bodyGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    hairGroup,
    weaponGroup,
    updatePose,
    dispose: () => {
      mixer?.stopAllAction();
    },
  };
}
