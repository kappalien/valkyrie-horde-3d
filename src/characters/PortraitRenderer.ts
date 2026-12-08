import * as THREE from 'three';
import type { CharacterModelRig } from './types';

/**
 * 即時 3D 角色頭部畫像離屏渲染器
 * 自動鎖定 .vrm 真實 head 骨骼（或內建角色頭部）於離屏 RenderTarget 拍攝清晰正面大頭照，
 * 輸出輕量 JPEG DataURL 供多人等候室與全體隊友顯示。
 */
export class PortraitRenderer {
  private readonly size = 160;
  private readonly target: THREE.WebGLRenderTarget;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly rimLight: THREE.PointLight;
  private readonly pixelBuf: Uint8Array;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  constructor() {
    this.target = new THREE.WebGLRenderTarget(this.size, this.size, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
    });

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x13192e);

    const hemi = new THREE.HemisphereLight(0xdcebff, 0x262040, 1.45);
    const key = new THREE.DirectionalLight(0xffffff, 1.55);
    key.position.set(1.2, 2.2, 2.8);
    this.rimLight = new THREE.PointLight(0x8b6dff, 3.0, 6);
    this.rimLight.position.set(-1.1, 2.1, -0.8);

    this.scene.add(hemi, key, this.rimLight);

    this.camera = new THREE.PerspectiveCamera(32, 1, 0.08, 20);
    this.pixelBuf = new Uint8Array(this.size * this.size * 4);

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size;
    this.canvas.height = this.size;
    this.ctx = this.canvas.getContext('2d')!;
  }

  /** 對當前角色骨架拍攝一張正面頭部特寫大頭照（約 7~12 KB JPEG DataURL） */
  public captureHeadPortrait(
    renderer: THREE.WebGLRenderer,
    rig: CharacterModelRig,
    accentHex: number,
  ): string {
    const prevParent = rig.root.parent;
    const prevPos = rig.root.position.clone();
    const prevRot = rig.root.rotation.clone();
    const prevVis = rig.root.visible;

    const prevTarget = renderer.getRenderTarget();
    const prevColor = new THREE.Color(accentHex);
    this.rimLight.color.copy(prevColor);
    (this.scene.background as THREE.Color).setHex(0x12182d).lerp(prevColor, 0.14);

    try {
      rig.root.visible = true;
      rig.root.position.set(0, 0, 0);
      rig.root.rotation.set(0, 0, 0);
      this.scene.add(rig.root);
      rig.root.updateMatrixWorld(true);

      const headPos = new THREE.Vector3(0, 1.82, 0);
      if (rig.getHeadWorldPosition) {
        rig.getHeadWorldPosition(headPos);
      }

      // 32° 人像特寫鏡頭：對焦於角色臉部中央
      this.camera.position.set(headPos.x, headPos.y + 0.02, headPos.z + 0.96);
      this.camera.lookAt(headPos.x, headPos.y, headPos.z);

      renderer.setRenderTarget(this.target);
      renderer.clear();
      renderer.render(this.scene, this.camera);
      renderer.readRenderTargetPixels(this.target, 0, 0, this.size, this.size, this.pixelBuf);

      // WebGL 像素原點在左下角，翻轉 Y 寫入 Canvas
      const imgData = this.ctx.createImageData(this.size, this.size);
      const rowBytes = this.size * 4;
      for (let y = 0; y < this.size; y++) {
        const srcOff = (this.size - 1 - y) * rowBytes;
        const dstOff = y * rowBytes;
        imgData.data.set(this.pixelBuf.subarray(srcOff, srcOff + rowBytes), dstOff);
      }
      this.ctx.putImageData(imgData, 0, 0);

      return this.canvas.toDataURL('image/jpeg', 0.84);
    } catch {
      return '';
    } finally {
      renderer.setRenderTarget(prevTarget);
      this.scene.remove(rig.root);
      rig.root.position.copy(prevPos);
      rig.root.rotation.copy(prevRot);
      rig.root.visible = prevVis;
      if (prevParent) {
        prevParent.add(rig.root);
        rig.root.updateMatrixWorld(true);
      }
    }
  }
}
