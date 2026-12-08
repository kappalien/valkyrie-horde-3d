/**
 * 2D 空間雜湊網格（Spatial Hash Grid）
 * 讓同屏數百隻怪物的範圍技能（AOE）、扇形斬擊、碰撞分離與索敵查詢保持極低耗時。
 */
export interface SpatialEntity {
  id: number;
  x: number;
  z: number;
  radius: number;
  alive: boolean;
}

export class SpatialGrid<T extends SpatialEntity> {
  private readonly cells = new Map<number, T[]>();
  private readonly invCellSize: number;

  constructor(private readonly cellSize = 6) {
    this.invCellSize = 1 / cellSize;
  }

  private hash(cx: number, cz: number): number {
    // 將格子座標壓縮為單一整數鍵（支援 -16384 ~ +16383）
    return ((cx + 16384) << 15) | (cz + 16384);
  }

  public clear(): void {
    this.cells.clear();
  }

  public insert(item: T): void {
    if (!item.alive) return;
    const cx = Math.floor(item.x * this.invCellSize);
    const cz = Math.floor(item.z * this.invCellSize);
    const key = this.hash(cx, cz);
    let bucket = this.cells.get(key);
    if (!bucket) {
      bucket = [];
      this.cells.set(key, bucket);
    }
    bucket.push(item);
  }

  /** 查詢以 (x, z) 為中心、半徑 radius 內的所有實體 */
  public queryRadius(x: number, z: number, radius: number, out: T[] = []): T[] {
    out.length = 0;
    const minX = Math.floor((x - radius) * this.invCellSize);
    const maxX = Math.floor((x + radius) * this.invCellSize);
    const minZ = Math.floor((z - radius) * this.invCellSize);
    const maxZ = Math.floor((z + radius) * this.invCellSize);

    for (let cx = minX; cx <= maxX; cx++) {
      for (let cz = minZ; cz <= maxZ; cz++) {
        const bucket = this.cells.get(this.hash(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          if (!item.alive) continue;
          const dx = item.x - x;
          const dz = item.z - z;
          const maxDist = radius + item.radius;
          if (dx * dx + dz * dz <= maxDist * maxDist) {
            out.push(item);
          }
        }
      }
    }
    return out;
  }
}
