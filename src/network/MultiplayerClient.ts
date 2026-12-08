import type { DifficultyId } from '../core/Difficulty';
import type { EnemyArchetype, ServerEnemyDTO, StagePhase } from '../entities/EnemyManager';
import type { RemotePlayerDTO } from '../entities/RemotePlayerManager';
import type { LobbyPlayerDTO, LobbyStateData } from '../ui/LobbyWaitingUI';

export interface JoinedRoomInfo {
  playerId: string;
  roomId: string;
  hostId: string;
  status: 'lobby' | 'playing';
  stage: number;
  stageSeed: number;
  difficulty: DifficultyId;
  players: LobbyPlayerDTO[];
}

export interface RoomSummary {
  roomId: string;
  players: number;
  stage: number;
  phase: StagePhase;
}

export interface ServerSnapshotMsg {
  type: 'snapshot';
  stage: number;
  stageSeed: number;
  stageKills: number;
  stageQuota: number;
  stagePhase: StagePhase;
  players: RemotePlayerDTO[];
  enemies: ServerEnemyDTO[];
}

export interface EnemyHitReport {
  enemyId: number;
  damage: number;
  knockX: number;
  knockZ: number;
}

export interface MultiplayerCallbacks {
  onJoinedRoom: (info: JoinedRoomInfo) => void;
  onLobbyState: (state: LobbyStateData) => void;
  onBattleStarted: (info: {
    roomId: string;
    stage: number;
    stageSeed: number;
    difficulty: DifficultyId;
  }) => void;
  onSnapshot: (snap: ServerSnapshotMsg) => void;
  onRemoteSkill: (msg: { playerId: string; slotIndex: number; aimX: number; aimZ: number }) => void;
  onEnemyKilled: (msg: {
    enemyId: number;
    arch: EnemyArchetype;
    x: number;
    z: number;
    killerId: string;
    stage: number;
  }) => void;
  onBossSpawned: (msg: { bossName: string; stage: number }) => void;
  onBossTelegraph: (msg: { x: number; z: number; radius: number }) => void;
  onBossSlam: (msg: { x: number; z: number; radius: number; damage: number }) => void;
  onStageChanged: (msg: { stage: number; seed: number }) => void;
  onTeamWipe: (msg: { stage: number; kills: number }) => void;
  onDisconnected: (reason: string) => void;
}

/**
 * WebSocket 多人連線用戶端
 * 負責建立／加入房間、高頻狀態回報、技能特效廣播與接收伺服器權威快照。
 */
export class MultiplayerClient {
  private ws: WebSocket | null = null;
  public playerId = '';
  public roomId = '';
  public connected = false;

  private pendingHits: EnemyHitReport[] = [];
  private hitFlushTimer = 0;
  private stateSendTimer = 0;

  constructor(private readonly callbacks: MultiplayerCallbacks) {}

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  public async fetchRooms(): Promise<RoomSummary[]> {
    try {
      const res = await fetch('/api/rooms');
      if (!res.ok) return [];
      const data = (await res.json()) as { rooms?: RoomSummary[] };
      return data.rooms ?? [];
    } catch {
      return [];
    }
  }

  public connectAndJoin(params: {
    playerName: string;
    classId: string;
    difficulty: DifficultyId;
    avatar: string;
    roomId?: string;
    createNew?: boolean;
  }): Promise<JoinedRoomInfo> {
    this.disconnect();

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.getWsUrl());
      this.ws = ws;

      const timeout = window.setTimeout(() => {
        if (!this.connected) {
          ws.close();
          reject(new Error('連線逾時：請確認已啟動多人伺服器（npm run dev:all 或 npm run start）'));
        }
      }, 4500);

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'join',
            name: params.playerName,
            classId: params.classId,
            difficulty: params.difficulty,
            avatar: params.avatar,
            roomId: params.roomId || '',
            createNew: Boolean(params.createNew),
          }),
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.type === 'joined') {
            window.clearTimeout(timeout);
            this.connected = true;
            this.playerId = msg.playerId;
            this.roomId = msg.roomId;
            const info: JoinedRoomInfo = {
              playerId: msg.playerId,
              roomId: msg.roomId,
              hostId: msg.hostId || msg.playerId,
              status: msg.status === 'playing' ? 'playing' : 'lobby',
              stage: msg.stage || 1,
              stageSeed: msg.stageSeed || 1001,
              difficulty: msg.difficulty || 'normal',
              players: Array.isArray(msg.players) ? msg.players : [],
            };
            this.callbacks.onJoinedRoom(info);
            resolve(info);
          } else if (msg.type === 'lobby_state') {
            this.callbacks.onLobbyState({
              roomId: msg.roomId,
              hostId: msg.hostId,
              difficulty: msg.difficulty || 'normal',
              players: Array.isArray(msg.players) ? msg.players : [],
            });
          } else if (msg.type === 'battle_started') {
            this.callbacks.onBattleStarted({
              roomId: msg.roomId,
              stage: msg.stage || 1,
              stageSeed: msg.stageSeed || 1001,
              difficulty: msg.difficulty || 'normal',
            });
          } else if (msg.type === 'snapshot') {
            this.callbacks.onSnapshot(msg as ServerSnapshotMsg);
          } else if (msg.type === 'player_skill') {
            this.callbacks.onRemoteSkill(msg);
          } else if (msg.type === 'enemy_killed') {
            this.callbacks.onEnemyKilled(msg);
          } else if (msg.type === 'boss_spawned') {
            this.callbacks.onBossSpawned(msg);
          } else if (msg.type === 'boss_telegraph') {
            this.callbacks.onBossTelegraph(msg);
          } else if (msg.type === 'boss_slam') {
            this.callbacks.onBossSlam(msg);
          } else if (msg.type === 'stage_changed') {
            this.callbacks.onStageChanged(msg);
          } else if (msg.type === 'team_wipe') {
            this.callbacks.onTeamWipe(msg);
          } else if (msg.type === 'error') {
            window.clearTimeout(timeout);
            reject(new Error(msg.message || '加入房間失敗'));
          }
        } catch {
          // 忽略格式異常封包
        }
      };

      ws.onerror = () => {
        window.clearTimeout(timeout);
        if (!this.connected) {
          reject(new Error('無法連線至多人伺服器，請先執行 npm run dev:all'));
        }
      };

      ws.onclose = () => {
        const wasConnected = this.connected;
        this.connected = false;
        this.ws = null;
        if (wasConnected) {
          this.callbacks.onDisconnected('與多人伺服器中斷連線');
        }
      };
    });
  }

  public sendLobbyUpdate(update: {
    classId?: string;
    avatar?: string;
    ready?: boolean;
    difficulty?: DifficultyId;
  }): void {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'lobby_update', ...update }));
  }

  public sendStartBattle(): void {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'start_battle' }));
  }

  public queueEnemyHit(report: EnemyHitReport): void {
    if (!this.connected) return;
    this.pendingHits.push(report);
  }

  public sendSkillCast(slotIndex: number, aimX: number, aimZ: number): void {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        type: 'skill',
        slotIndex,
        aimX: +aimX.toFixed(2),
        aimZ: +aimZ.toFixed(2),
      }),
    );
  }

  public tickSend(
    dt: number,
    state: { x: number; z: number; yaw: number; hp: number; maxHp: number; alive: boolean },
  ): void {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    this.stateSendTimer += dt;
    if (this.stateSendTimer >= 0.05) {
      this.stateSendTimer = 0;
      this.ws.send(
        JSON.stringify({
          type: 'state',
          x: +state.x.toFixed(2),
          z: +state.z.toFixed(2),
          yaw: +state.yaw.toFixed(2),
          hp: Math.round(state.hp),
          maxHp: Math.round(state.maxHp),
          alive: state.alive,
        }),
      );
    }

    this.hitFlushTimer += dt;
    if (this.pendingHits.length > 0 && this.hitFlushTimer >= 0.04) {
      this.hitFlushTimer = 0;
      this.ws.send(
        JSON.stringify({
          type: 'hits',
          hits: this.pendingHits.splice(0, this.pendingHits.length),
        }),
      );
    }
  }

  public disconnect(): void {
    this.pendingHits.length = 0;
    this.connected = false;
    this.roomId = '';
    this.playerId = '';
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }
}
