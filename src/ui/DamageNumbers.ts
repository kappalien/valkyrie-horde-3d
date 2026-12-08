import * as THREE from 'three';

interface FloatingTextItem {
  worldPos: THREE.Vector3;
  vx: number;
  vy: number;
  vz: number;
  text: string;
  color: string;
  outline: string;
  size: number;
  age: number;
  life: number;
  isCrit: boolean;
}

/**
 * 高效能彈跳傷害數字系統（2D Canvas 3D-to-Screen 即時投影）
 * 支援大量怪物同時挨打時穩定渲染上百個彈跳傷害值與暴擊特效，不造成 DOM 卡頓。
 */
export class DamageNumbers {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly items: FloatingTextItem[] = [];
  private readonly projVec = new THREE.Vector3();
  private readonly maxItems = 160;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('無法取得 DamageNumbers Canvas 2D Context');
    }
    this.ctx = context;
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  private resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(window.innerWidth * dpr);
    this.canvas.height = Math.floor(window.innerHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  public spawnDamage(worldPos: THREE.Vector3, amount: number, isCrit: boolean): void {
    if (this.items.length >= this.maxItems) {
      this.items.shift();
    }
    const rounded = Math.max(1, Math.round(amount));
    this.items.push({
      worldPos: worldPos.clone().add(
        new THREE.Vector3((Math.random() - 0.5) * 0.8, 1.5 + Math.random() * 0.4, (Math.random() - 0.5) * 0.8),
      ),
      vx: (Math.random() - 0.5) * 3.4,
      vy: isCrit ? 6.8 : 5.0,
      vz: (Math.random() - 0.5) * 3.4,
      text: isCrit ? `${rounded}!` : `${rounded}`,
      color: isCrit ? '#ffd166' : '#ffffff',
      outline: isCrit ? '#a4133c' : '#0b1021',
      size: isCrit ? 30 : 20,
      age: 0,
      life: isCrit ? 0.92 : 0.72,
      isCrit,
    });
  }

  public spawnLabel(worldPos: THREE.Vector3, text: string, color = '#4dffb5', size = 21): void {
    if (this.items.length >= this.maxItems) {
      this.items.shift();
    }
    this.items.push({
      worldPos: worldPos.clone().add(new THREE.Vector3(0, 2.3, 0)),
      vx: (Math.random() - 0.5) * 1.2,
      vy: 3.6,
      vz: 0,
      text,
      color,
      outline: '#090d1a',
      size,
      age: 0,
      life: 1.15,
      isCrit: false,
    });
  }

  public clear(): void {
    this.items.length = 0;
    this.ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }

  public updateAndRender(dt: number, camera: THREE.PerspectiveCamera): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.ctx.clearRect(0, 0, w, h);

    if (this.items.length === 0) return;

    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    this.ctx.lineJoin = 'round';

    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      item.age += dt;
      if (item.age >= item.life) {
        this.items.splice(i, 1);
        continue;
      }

      // 物理拋物線彈跳
      item.vy -= 14.5 * dt;
      item.worldPos.x += item.vx * dt;
      item.worldPos.y += item.vy * dt;
      item.worldPos.z += item.vz * dt;

      this.projVec.copy(item.worldPos).project(camera);
      if (this.projVec.z > 1) continue; // 在攝影機後方

      const sx = (this.projVec.x * 0.5 + 0.5) * w;
      const sy = (-this.projVec.y * 0.5 + 0.5) * h;

      const t = item.age / item.life;
      // 彈性放大縮小曲線
      const pop = t < 0.14 ? 0.65 + (t / 0.14) * 0.72 : 1.37 - Math.min(0.45, (t - 0.14) * 0.6);
      const alpha = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;

      this.ctx.save();
      this.ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      this.ctx.translate(sx, sy);
      this.ctx.scale(pop, pop);

      this.ctx.font = `900 ${item.size}px "Segoe UI", "Microsoft JhengHei", sans-serif`;
      this.ctx.lineWidth = item.isCrit ? 5.5 : 4;
      this.ctx.strokeStyle = item.outline;
      this.ctx.strokeText(item.text, 0, 0);

      this.ctx.fillStyle = item.color;
      this.ctx.fillText(item.text, 0, 0);

      if (item.isCrit && t < 0.5) {
        this.ctx.font = '900 11px "Segoe UI", sans-serif';
        this.ctx.lineWidth = 3;
        this.ctx.strokeText('CRIT', 0, -item.size * 0.65);
        this.ctx.fillStyle = '#ff5978';
        this.ctx.fillText('CRIT', 0, -item.size * 0.65);
      }

      this.ctx.restore();
    }
  }
}
