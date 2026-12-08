import * as THREE from 'three';

/**
 * 鍵盤與滑鼠輸入管理器
 * 支援：
 * - WASD 移動（可自動對齊攝影機水平角度）
 * - 左鍵連發、右鍵瞬發、滾輪快速切換技能、1~4 / QERF 瞬發技能、Space 衝刺
 * - 視角縮放（Ctrl/Shift + 滾輪 或 + / - 鍵）
 * - 視角旋轉（中鍵拖曳、Alt + 左鍵拖曳 或 Z / X 鍵）
 * - V 鍵一鍵切換視角預設
 */
export class InputManager {
  private readonly keys = new Set<string>();
  public readonly mouseNDC = new THREE.Vector2(0, 0);
  public isLeftMouseDown = false;
  public isRightMouseDown = false;

  private isOrbitDragging = false;
  private lastDragX = 0;
  private lastDragY = 0;

  public onSelectSkill: ((slotIndex: number, immediateCast: boolean) => void) | null = null;
  public onCycleSkill: ((delta: number) => void) | null = null;
  public onDashPressed: (() => void) | null = null;
  public onRightClick: (() => void) | null = null;
  public onCameraZoom: ((delta: number) => void) | null = null;
  public onCameraOrbit: ((deltaYaw: number, deltaPitch: number) => void) | null = null;
  public onCycleCameraPreset: (() => void) | null = null;

  public enabled = false;

  constructor(private readonly domElement: HTMLElement) {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    domElement.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    domElement.addEventListener('wheel', this.handleWheel, { passive: false });
    domElement.addEventListener('contextmenu', this.handleContextMenu);
  }

  /** 取得平面移動方向向量 (x, z)，並自動跟隨當前攝影機水平角度旋轉 */
  public getMoveVector(out = new THREE.Vector3(), cameraYaw = 0): THREE.Vector3 {
    out.set(0, 0, 0);
    if (!this.enabled) return out;

    let forward = 0;
    let right = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) right += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) right -= 1;

    if (forward !== 0 || right !== 0) {
      // 攝影機面向角色的方向為 (-sin(yaw), -cos(yaw))，右方向為 (cos(yaw), -sin(yaw))
      const sinY = Math.sin(cameraYaw);
      const cosY = Math.cos(cameraYaw);
      out.x = -sinY * forward + cosY * right;
      out.z = -cosY * forward - sinY * right;
      out.normalize();
    }
    return out;
  }

  /** 持續按鍵旋轉視角（Z / X 順逆時針平順旋轉） */
  public pollContinuousCamera(dt: number): void {
    if (!this.enabled) return;
    if (this.keys.has('KeyZ') || this.keys.has('BracketLeft')) {
      this.onCameraOrbit?.(-1.8 * dt, 0);
    }
    if (this.keys.has('KeyX') || this.keys.has('BracketRight')) {
      this.onCameraOrbit?.(1.8 * dt, 0);
    }
  }

  public clear(): void {
    this.keys.clear();
    this.isLeftMouseDown = false;
    this.isRightMouseDown = false;
    this.isOrbitDragging = false;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled) return;
    this.keys.add(e.code);

    if (e.repeat) return;

    if (e.code === 'Digit1' || e.code === 'KeyQ') {
      this.onSelectSkill?.(0, true);
    } else if (e.code === 'Digit2' || e.code === 'KeyE') {
      this.onSelectSkill?.(1, true);
    } else if (e.code === 'Digit3' || e.code === 'KeyR') {
      this.onSelectSkill?.(2, true);
    } else if (e.code === 'Digit4' || e.code === 'KeyF') {
      this.onSelectSkill?.(3, true);
    } else if (e.code === 'Space') {
      e.preventDefault();
      this.onDashPressed?.();
    } else if (e.code === 'KeyV') {
      this.onCycleCameraPreset?.();
    } else if (e.code === 'Equal' || e.code === 'NumpadAdd') {
      this.onCameraZoom?.(-4);
    } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
      this.onCameraZoom?.(4);
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseMove = (e: MouseEvent): void => {
    this.mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
    this.mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;

    if (this.enabled && this.isOrbitDragging) {
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.onCameraOrbit?.(-dx * 0.0075, dy * 0.006);
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.enabled) return;
    // 滑鼠中鍵 或 Alt+左鍵：自由拖曳旋轉攝影機角度
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      this.isOrbitDragging = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      return;
    }

    if (e.button === 0) {
      this.isLeftMouseDown = true;
    } else if (e.button === 2) {
      this.isRightMouseDown = true;
      this.onRightClick?.();
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 1 || this.isOrbitDragging) {
      this.isOrbitDragging = false;
    }
    if (e.button === 0) this.isLeftMouseDown = false;
    if (e.button === 2) this.isRightMouseDown = false;
  };

  private handleWheel = (e: WheelEvent): void => {
    if (!this.enabled) return;
    e.preventDefault();
    // Ctrl / Shift + 滾輪：平滑放大縮小視角；一般滾輪：快速切換技能
    if (e.ctrlKey || e.shiftKey) {
      this.onCameraZoom?.(e.deltaY > 0 ? 3.2 : -3.2);
      return;
    }
    if (e.deltaY > 0) {
      this.onCycleSkill?.(1);
    } else if (e.deltaY < 0) {
      this.onCycleSkill?.(-1);
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    this.domElement.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.domElement.removeEventListener('wheel', this.handleWheel);
    this.domElement.removeEventListener('contextmenu', this.handleContextMenu);
  }
}
