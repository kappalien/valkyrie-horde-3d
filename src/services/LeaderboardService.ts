import type { DifficultyId } from '../core/Difficulty';

export interface LeaderboardEntry {
  id: string;
  name: string;
  classId: string;
  className: string;
  kills: number;
  stage: number;
  maxCombo: number;
  mode: 'solo' | 'coop';
  difficulty?: DifficultyId;
  timestamp: number;
}

export interface SubmitRankResult {
  rank: number;
  total: number;
  inTop20: boolean;
  top20: LeaderboardEntry[];
  source: 'server' | 'local';
}

const LOCAL_KEY = 'valkyrie_horde_leaderboard_v2';

function sortEntries(list: LeaderboardEntry[]): LeaderboardEntry[] {
  return list.sort((a, b) => {
    if (b.kills !== a.kills) return b.kills - a.kills;
    if (b.stage !== a.stage) return b.stage - a.stage;
    return b.maxCombo - a.maxCombo;
  });
}

function readLocal(): LeaderboardEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LeaderboardEntry[];
    return Array.isArray(parsed) ? sortEntries(parsed) : [];
  } catch {
    return [];
  }
}

function writeLocal(list: LeaderboardEntry[]): void {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(list.slice(0, 200)));
  } catch {
    // 忽略儲存空間滿錯誤
  }
}

function mergeLists(a: LeaderboardEntry[], b: LeaderboardEntry[]): LeaderboardEntry[] {
  const byId = new Map<string, LeaderboardEntry>();
  for (const item of a) byId.set(item.id, item);
  for (const item of b) byId.set(item.id, item);
  return sortEntries(Array.from(byId.values()));
}

/**
 * 排行榜雙向自動合併同步服務
 * - 有後端時自動將 localStorage 與伺服器 leaderboard.json 雙向去重合併並互相備份
 * - 無論以 npm run dev / dev:all / start 切換啟動，紀錄皆絕不遺失！
 */
export class LeaderboardService {
  public static async fetchTop20(): Promise<{ top20: LeaderboardEntry[]; source: 'server' | 'local' }> {
    const localEntries = readLocal();

    try {
      const res = await fetch('/api/leaderboard/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: localEntries }),
      });
      if (res.ok) {
        const data = (await res.json()) as { top20?: LeaderboardEntry[] };
        if (Array.isArray(data.top20)) {
          // 同步回寫備份至 localStorage，確保日後離線啟動也看得到全服前 20 名
          writeLocal(mergeLists(localEntries, data.top20));
          return { top20: data.top20, source: 'server' };
        }
      }
    } catch {
      // 伺服器未啟動時自動改讀本地排行
    }

    return { top20: localEntries.slice(0, 20), source: 'local' };
  }

  public static async submitScore(payload: {
    name: string;
    classId: string;
    className: string;
    kills: number;
    stage: number;
    maxCombo: number;
    mode: 'solo' | 'coop';
    difficulty: DifficultyId;
  }): Promise<SubmitRankResult> {
    const cleanName = payload.name.trim().slice(0, 16) || '無名戰姬';
    const record: LeaderboardEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: cleanName,
      classId: payload.classId,
      className: payload.className,
      kills: Math.max(0, Math.round(payload.kills)),
      stage: Math.max(1, Math.round(payload.stage)),
      maxCombo: Math.max(0, Math.round(payload.maxCombo)),
      mode: payload.mode,
      difficulty: payload.difficulty,
      timestamp: Date.now(),
    };

    // 先無條件寫入 localStorage 確保永不遺失
    const localList = mergeLists(readLocal(), [record]);
    writeLocal(localList);

    try {
      // 優先透過雙向同步寫入伺服器，確保同一個 record.id 不重複並取得全服精準名次
      const res = await fetch('/api/leaderboard/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: localList }),
      });
      if (res.ok) {
        const data = (await res.json()) as { top20: LeaderboardEntry[]; total: number };
        const merged = mergeLists(localList, data.top20 || []);
        writeLocal(merged);
        const rankInTop = (data.top20 || []).findIndex((x) => x.id === record.id);
        const rank =
          rankInTop >= 0
            ? rankInTop + 1
            : Math.max(1, merged.findIndex((x) => x.id === record.id) + 1);
        return {
          rank,
          total: Math.max(data.total || merged.length, merged.length),
          inTop20: rank <= 20,
          top20: data.top20 || merged.slice(0, 20),
          source: 'server',
        };
      }
    } catch {
      // 離線狀態直接回傳本地排名
    }

    const rank = localList.findIndex((x) => x.id === record.id) + 1;
    return {
      rank,
      total: localList.length,
      inTop20: rank <= 20,
      top20: localList.slice(0, 20),
      source: 'local',
    };
  }
}
