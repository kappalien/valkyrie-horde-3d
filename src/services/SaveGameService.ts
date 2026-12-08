import type { CharacterBaseStats } from '../characters/types';
import type { DifficultyId } from '../core/Difficulty';

export interface SoloSaveData {
  classId: string;
  className: string;
  playerName: string;
  difficulty: DifficultyId;
  stage: number;
  stageSeed: number;
  stageKills: number;
  stageQuota: number;
  kills: number;
  maxCombo: number;
  comboCount: number;
  destroyedBuildings: number;
  player: {
    hp: number;
    level: number;
    xp: number;
    xpToNext: number;
    stats: CharacterBaseStats;
    selectedSkillIndex: number;
    x: number;
    z: number;
  };
  savedAt: number;
}

const SAVE_LOCAL_KEY = 'valkyrie_solo_save_v1';

function readLocalSave(): SoloSaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SoloSaveData;
    if (!parsed || !parsed.classId || !parsed.player) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * 單人中途自動存檔服務（localStorage + 伺服器檔案雙重備份）
 * 支援每 5 秒自動存檔、過關／升級即時存檔、關閉分頁前自動存檔，
 * 重啟後可在首頁一鍵點擊「繼續上次戰役」！
 */
export class SaveGameService {
  public static save(data: SoloSaveData, syncToServer = true): void {
    try {
      localStorage.setItem(SAVE_LOCAL_KEY, JSON.stringify(data));
    } catch {
      // ignore
    }

    if (syncToServer) {
      void fetch('/api/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ save: data }),
        keepalive: true,
      }).catch(() => {});
    }
  }

  public static async loadLatest(): Promise<SoloSaveData | null> {
    const local = readLocalSave();
    let remote: SoloSaveData | null = null;

    try {
      const res = await fetch('/api/save');
      if (res.ok) {
        const data = (await res.json()) as { save?: SoloSaveData | null };
        if (data.save && data.save.classId && data.save.player) {
          remote = data.save;
        }
      }
    } catch {
      // 離線僅用 local
    }

    if (local && remote) {
      const newer = local.savedAt >= remote.savedAt ? local : remote;
      try {
        localStorage.setItem(SAVE_LOCAL_KEY, JSON.stringify(newer));
      } catch {
        // ignore
      }
      return newer;
    }

    const best = local ?? remote;
    if (best) {
      try {
        localStorage.setItem(SAVE_LOCAL_KEY, JSON.stringify(best));
      } catch {
        // ignore
      }
    }
    return best;
  }

  public static clear(): void {
    try {
      localStorage.removeItem(SAVE_LOCAL_KEY);
    } catch {
      // ignore
    }
    void fetch('/api/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ save: null }),
    }).catch(() => {});
  }
}
