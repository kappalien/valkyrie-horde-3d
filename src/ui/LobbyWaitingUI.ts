import type { CharacterClassDefinition } from '../characters/types';
import {
  DIFFICULTY_LIST,
  getDifficultyConfig,
  type DifficultyId,
} from '../core/Difficulty';

export interface LobbyPlayerDTO {
  id: string;
  name: string;
  classId: string;
  avatar: string;
  ready: boolean;
  isHost: boolean;
}

export interface LobbyStateData {
  roomId: string;
  hostId: string;
  difficulty: DifficultyId;
  players: LobbyPlayerDTO[];
}

/**
 * 多人連線組隊等候室畫面
 * 顯示房間代碼、全體隊友職業與 3D／.vrm 即時運算大頭照頭像、難度設定，
 * 等候其他玩家加入，直到房主點擊「進入戰役」才全員同步開戰！
 */
export class LobbyWaitingUI {
  private readonly container: HTMLDivElement;
  private myPlayerId = '';
  private myClassId = 'mage';
  private myReady = false;
  private state: LobbyStateData | null = null;
  private copiedHint = false;

  constructor(
    private readonly uiRoot: HTMLElement,
    private readonly classes: CharacterClassDefinition[],
    private readonly callbacks: {
      onSwitchClass: (def: CharacterClassDefinition) => void;
      onSwitchDifficulty: (diffId: DifficultyId) => void;
      onToggleReady: (ready: boolean) => void;
      onStartBattle: () => void;
      onLeaveRoom: () => void;
    },
  ) {
    this.container = document.createElement('div');
    this.container.className = 'waiting-overlay';
    this.container.style.display = 'none';
    this.uiRoot.appendChild(this.container);
  }

  public show(myPlayerId: string, myClassId: string, initialState: LobbyStateData): void {
    this.myPlayerId = myPlayerId;
    this.myClassId = myClassId;
    this.state = initialState;
    const me = initialState.players.find((p) => p.id === myPlayerId);
    this.myReady = Boolean(me?.ready);
    this.copiedHint = false;
    this.container.style.display = 'flex';
    this.render();
  }

  public updateState(next: LobbyStateData): void {
    this.state = next;
    const me = next.players.find((p) => p.id === this.myPlayerId);
    if (me) {
      this.myClassId = me.classId;
      this.myReady = me.ready;
    }
    if (this.container.style.display !== 'none') {
      this.render();
    }
  }

  public hide(): void {
    this.container.style.display = 'none';
  }

  private render(): void {
    if (!this.state) return;
    const isHost = this.state.hostId === this.myPlayerId;
    const diffCfg = getDifficultyConfig(this.state.difficulty);
    const maxSlots = 8;

    const slotsHtml: string[] = [];
    for (let i = 0; i < maxSlots; i++) {
      const p = this.state.players[i];
      if (p) {
        const cls = this.classes.find((c) => c.id === p.classId) ?? this.classes[0];
        const isMe = p.id === this.myPlayerId;
        slotsHtml.push(`
          <div class="waiting-slot filled ${isMe ? 'is-me' : ''}" style="--slot-accent:${cls.accentCss}">
            ${p.isHost ? '<div class="waiting-host-crown">👑 房主</div>' : ''}
            <div class="waiting-avatar-ring">
              ${
                p.avatar
                  ? `<img class="waiting-avatar-img" src="${p.avatar}" alt="${this.escapeHtml(p.name)}" />`
                  : `<div class="waiting-avatar-fallback">${cls.skills[0]?.icon ?? '⚔️'}</div>`
              }
            </div>
            <div class="waiting-player-name">${this.escapeHtml(p.name)}${isMe ? ' <span class="me-tag">(你)</span>' : ''}</div>
            <div class="waiting-class-pill">${cls.name}</div>
            <div class="waiting-ready-tag ${p.isHost || p.ready ? 'ready' : ''}">
              ${p.isHost ? '房主指揮中' : p.ready ? '✓ 已準備就緒' : '準備中...'}
            </div>
          </div>
        `);
      } else {
        slotsHtml.push(`
          <div class="waiting-slot empty">
            <div class="waiting-empty-icon">＋</div>
            <div class="waiting-empty-text">等待戰友加入...</div>
          </div>
        `);
      }
    }

    this.container.innerHTML = `
      <div class="waiting-modal">
        <div class="waiting-top">
          <div>
            <div class="waiting-subtitle">多人組隊等候室 ・ 等候隊友集結</div>
            <div class="waiting-room-row">
              <span class="waiting-room-label">房間代碼</span>
              <span class="waiting-room-code">${this.escapeHtml(this.state.roomId)}</span>
              <button class="btn-small" id="btn-copy-room">${this.copiedHint ? '✓ 已複製房號' : '📋 複製房號'}</button>
            </div>
          </div>

          <div class="waiting-meta-right">
            <div class="waiting-count-pill">👥 ${this.state.players.length} / ${maxSlots} 人</div>
            <div class="waiting-diff-pill" style="border-color:${diffCfg.colorCss};color:${diffCfg.colorCss}">
              難度：${diffCfg.name}
            </div>
          </div>
        </div>

        <div class="waiting-grid">
          ${slotsHtml.join('')}
        </div>

        <div class="waiting-config-bar">
          <div class="waiting-config-group">
            <span class="waiting-config-label">切換出戰職業：</span>
            <div class="waiting-chip-row">
              ${this.classes
                .map(
                  (cls) => `
                <button class="waiting-chip ${cls.id === this.myClassId ? 'active' : ''}" data-lobby-class="${cls.id}" style="--chip-color:${cls.accentCss}">
                  ${cls.name}
                </button>
              `,
                )
                .join('')}
            </div>
          </div>

          ${
            isHost
              ? `
            <div class="waiting-config-group">
              <span class="waiting-config-label">房主調整難度：</span>
              <div class="waiting-chip-row">
                ${DIFFICULTY_LIST.map(
                  (d) => `
                  <button class="waiting-chip ${d.id === this.state!.difficulty ? 'active' : ''}" data-lobby-diff="${d.id}" style="--chip-color:${d.colorCss}">
                    ${d.badge}
                  </button>
                `,
                ).join('')}
              </div>
            </div>
          `
              : ''
          }
        </div>

        <div class="waiting-footer">
          <button class="waiting-leave-btn" id="btn-leave-lobby">← 離開房間</button>
          ${
            isHost
              ? `<button class="waiting-start-btn" id="btn-host-start">⚔️ 進入戰役（全員同步開戰）</button>`
              : `
                <div class="waiting-member-actions">
                  <span class="waiting-wait-hint">⏳ 等待房主點擊「進入戰役」...</span>
                  <button class="waiting-ready-btn ${this.myReady ? 'is-ready' : ''}" id="btn-toggle-ready">
                    ${this.myReady ? '✓ 已準備（點擊取消）' : '點擊準備就緒'}
                  </button>
                </div>
              `
          }
        </div>
      </div>
    `;

    this.bindEvents();
  }

  private bindEvents(): void {
    this.container.querySelector('#btn-copy-room')?.addEventListener('click', () => {
      if (!this.state) return;
      void navigator.clipboard?.writeText(this.state.roomId);
      this.copiedHint = true;
      this.render();
      window.setTimeout(() => {
        this.copiedHint = false;
        if (this.container.style.display !== 'none') this.render();
      }, 1800);
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-lobby-class]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.lobbyClass;
        if (!cid || cid === this.myClassId) return;
        const found = this.classes.find((c) => c.id === cid);
        if (found) {
          this.myClassId = cid;
          this.callbacks.onSwitchClass(found);
        }
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-lobby-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const did = btn.dataset.lobbyDiff as DifficultyId | undefined;
        if (did) this.callbacks.onSwitchDifficulty(did);
      });
    });

    this.container.querySelector('#btn-host-start')?.addEventListener('click', () => {
      this.callbacks.onStartBattle();
    });

    this.container.querySelector('#btn-toggle-ready')?.addEventListener('click', () => {
      this.myReady = !this.myReady;
      this.callbacks.onToggleReady(this.myReady);
      this.render();
    });

    this.container.querySelector('#btn-leave-lobby')?.addEventListener('click', () => {
      this.callbacks.onLeaveRoom();
    });
  }

  private escapeHtml(str: string): string {
    return str
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }
}
