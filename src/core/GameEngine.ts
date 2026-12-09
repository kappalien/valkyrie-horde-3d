import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export interface CameraPresetInfo {
  name: string;
  distance: number;
  pitch: number;
}

const CAMERA_PRESETS: CameraPresetInfo[] = [
  { name: '經典斜俯', distance: 27, pitch: 0.84 },
  { name: '近距動作', distance: 13.5, pitch: 0.42 },
  { name: '高空廣角', distance: 40, pitch: 1.12 },
];

/**
 * 核心 3D 渲染引擎
 * 支援自由球面軌道攝影機（縮放距離、360° 水平旋轉、俯仰角調整與三種視角預設）、
 * 螢幕震動與 UnrealBloomPass 輝光後製。
 */
export class GameEngine {
  public readonly canvas: HTMLCanvasElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly composer: EffectComposer;
  public readonly bloomPass: UnrealBloomPass;

  public readonly playerLight: THREE.PointLight;
  public readonly sunLight: THREE.DirectionalLight;

  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly raycaster = new THREE.Raycaster();

  // 攝影機球面參數（可自由縮放與旋轉角度）
  private cameraTarget = new THREE.Vector3(0, 1.2, 0);
  private camDistance = 27;
  private desiredDistance = 27;
  private camYaw = 0;
  private desiredYaw = 0;
  private camPitch = 0.84;
  private desiredPitch = 0.84;
  private presetIndex = 0;

  private shakeIntensity = 0;
  private shakeDecay = 3.8;

  // 首頁選角展示手動控制參數（不自動旋轉，預設精準對齊全身黃金構圖比例）
  private showcaseYaw = 0;
  private desiredShowcaseYaw = 0;
  private showcasePitch = 0.12;
  private desiredShowcasePitch = 0.12;
  private showcaseDistance = 5.45;
  private desiredShowcaseDistance = 5.45;

  public mode: 'select' | 'play' = 'select';

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090d1a);
    this.scene.fog = new THREE.FogExp2(0x0b1124, 0.0092);

    this.camera = new THREE.PerspectiveCamera(
      48,
      window.innerWidth / window.innerHeight,
      0.2,
      320,
    );
    this.camera.position.set(0, 3.2, 6.2);

    const hemiLight = new THREE.HemisphereLight(0x88b4ff, 0x1a1428, 1.05);
    this.scene.add(hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xdce8ff, 1.85);
    this.sunLight.position.set(28, 46, 22);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 150;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0008;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.playerLight = new THREE.PointLight(0x7b61ff, 3.5, 18, 1.4);
    this.playerLight.position.set(0, 3, 0);
    this.scene.add(this.playerLight);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.72,
      0.52,
      0.78,
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    window.addEventListener('resize', this.handleResize);
  }

  /** 首頁選角展示：手動旋轉角色視角（水平 360° + 俯仰微調） */
  public adjustShowcaseOrbit(deltaYaw: number, deltaPitch = 0): void {
    this.desiredShowcaseYaw += deltaYaw;
    this.desiredShowcasePitch = THREE.MathUtils.clamp(
      this.desiredShowcasePitch + deltaPitch,
      -0.25,
      0.75,
    );
  }

  /** 首頁選角展示：滾輪平滑放大縮小（1.2m 臉部特寫 ~ 8.0m 廣角全身） */
  public adjustShowcaseZoom(delta: number): void {
    this.desiredShowcaseDistance = THREE.MathUtils.clamp(
      this.desiredShowcaseDistance + delta,
      1.2,
      8.0,
    );
  }

  /** 重置首頁展示視角回預設全身黃金比例 */
  public resetShowcaseCamera(): void {
    this.desiredShowcaseYaw = 0;
    this.desiredShowcasePitch = 0.12;
    this.desiredShowcaseDistance = 5.45;
  }

  /** 縮放攝影機距離（delta > 0 拉遠，delta < 0 放大拉近） */
  public adjustZoom(delta: number): void {
    this.desiredDistance = THREE.MathUtils.clamp(this.desiredDistance + delta, 9.5, 46);
  }

  /** 自由旋轉攝影機水平角（Yaw）與俯仰角（Pitch） */
  public adjustOrbit(deltaYaw: number, deltaPitch = 0): void {
    this.desiredYaw += deltaYaw;
    this.desiredPitch = THREE.MathUtils.clamp(this.desiredPitch + deltaPitch, 0.28, 1.26);
  }

  /** 一鍵循環切換三種預設視角，並回傳名稱 */
  public cycleCameraPreset(): string {
    this.presetIndex = (this.presetIndex + 1) % CAMERA_PRESETS.length;
    const preset = CAMERA_PRESETS[this.presetIndex];
    this.desiredDistance = preset.distance;
    this.desiredPitch = preset.pitch;
    return preset.name;
  }

  public getCurrentPresetName(): string {
    return CAMERA_PRESETS[this.presetIndex].name;
  }

  /** 取得目前攝影機水平旋轉角，供 WASD 移動方向自動對齊螢幕方向 */
  public getCameraYaw(): number {
    return this.camYaw;
  }

  public addScreenShake(amount: number): void {
    this.shakeIntensity = Math.min(1.4, Math.max(this.shakeIntensity, amount));
  }

  public setAccentLight(hexColor: number): void {
    this.playerLight.color.setHex(hexColor);
  }

  public raycastGround(ndcX: number, ndcY: number, out = new THREE.Vector3()): THREE.Vector3 {
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, out);
    if (!hit) {
      out.set(this.cameraTarget.x, 0, this.cameraTarget.z);
    }
    return out;
  }

  public updateCamera(dt: number, focusPos: THREE.Vector3): void {
    if (this.mode === 'select') {
      const smooth = 1 - Math.exp(-10 * dt);
      this.showcaseYaw += (this.desiredShowcaseYaw - this.showcaseYaw) * smooth;
      this.showcasePitch += (this.desiredShowcasePitch - this.showcasePitch) * smooth;
      this.showcaseDistance += (this.desiredShowcaseDistance - this.showcaseDistance) * smooth;

      // 拉近特寫時自動將焦點微抬至臉部，預設 5.45m 時對焦 y ≈ 1.37 讓全身完整呈現於底部卡片上方！
      const zoomT = THREE.MathUtils.clamp((this.showcaseDistance - 1.2) / (8.0 - 1.2), 0, 1);
      const lookY = THREE.MathUtils.lerp(1.68, 1.18, zoomT);

      const horiz = Math.cos(this.showcasePitch) * this.showcaseDistance;
      const vert = Math.sin(this.showcasePitch) * this.showcaseDistance;
      const desiredPos = new THREE.Vector3(
        focusPos.x + Math.sin(this.showcaseYaw) * horiz,
        Math.max(0.35, focusPos.y + lookY + vert),
        focusPos.z + Math.cos(this.showcaseYaw) * horiz,
      );

      this.camera.position.lerp(desiredPos, Math.min(1, dt * 12));
      this.cameraTarget.lerp(
        new THREE.Vector3(focusPos.x, focusPos.y + lookY, focusPos.z),
        Math.min(1, dt * 12),
      );
      this.camera.lookAt(this.cameraTarget);
    } else {
      const smooth = 1 - Math.exp(-9.5 * dt);
      this.camDistance += (this.desiredDistance - this.camDistance) * smooth;
      this.camYaw += (this.desiredYaw - this.camYaw) * smooth;
      this.camPitch += (this.desiredPitch - this.camPitch) * smooth;

      const lookHeight = THREE.MathUtils.lerp(1.45, 0.7, (this.camDistance - 9.5) / 36.5);
      this.cameraTarget.lerp(
        new THREE.Vector3(focusPos.x, focusPos.y + lookHeight, focusPos.z),
        smooth,
      );

      // 由球面座標計算攝影機偏移量
      const horiz = Math.cos(this.camPitch) * this.camDistance;
      const vert = Math.sin(this.camPitch) * this.camDistance;
      const desiredPos = new THREE.Vector3(
        this.cameraTarget.x + Math.sin(this.camYaw) * horiz,
        this.cameraTarget.y + vert,
        this.cameraTarget.z + Math.cos(this.camYaw) * horiz,
      );

      if (this.shakeIntensity > 0.005) {
        desiredPos.x += (Math.random() - 0.5) * this.shakeIntensity * 1.4;
        desiredPos.y += (Math.random() - 0.5) * this.shakeIntensity * 0.9;
        desiredPos.z += (Math.random() - 0.5) * this.shakeIntensity * 1.4;
        this.shakeIntensity = Math.max(0, this.shakeIntensity - this.shakeDecay * dt);
      }

      this.camera.position.lerp(desiredPos, Math.min(1, dt * 13));
      this.camera.lookAt(this.cameraTarget);
    }

    this.playerLight.position.set(focusPos.x, focusPos.y + 2.8, focusPos.z);
    this.sunLight.position.set(focusPos.x + 26, 46, focusPos.z + 20);
    this.sunLight.target.position.set(focusPos.x, 0, focusPos.z);
    this.sunLight.target.updateMatrixWorld();
  }

  public render(): void {
    this.composer.render();
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  };

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }
}
