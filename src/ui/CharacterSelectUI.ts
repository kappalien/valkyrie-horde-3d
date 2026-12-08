import { CustomModelStore } from '../characters/ExternalModelLoader';
import type { CharacterClassDefinition } from '../characters/types';
import {
  DIFFICULTY_LIST,
  getDifficultyConfig,
  type DifficultyId,
} from '../core/Difficulty';
import type { LeaderboardEntry } from '../services/LeaderboardService';
import type { SoloSaveData } from '../services/SaveGameService';

/**
 * 開局 3D 預覽選角首頁
 * 整合：
 * 1. 左側 Top 20 屠殺排行榜
 * 2. 中央底部三職業卡片＋即時 3D 祭壇角色預覽
 * 3. 右側技能詳情、.vrm / .glb 一鍵匯入模型、單人挑戰與多人連線大廳開房／加入
 */
export class CharacterSelectUI {
  private readonly container: HTMLDivElement;
  private selectedId: string;
  private selectedDifficulty: DifficultyId =
    (localStorage.getItem('valkyrie_difficulty') as DifficultyId) || 'hard';
  private playerName = localStorage.getItem('valkyrie_player_name') || '';
  private roomCodeInput = '';
  private statusMsg = '';
  private top20: LeaderboardEntry[] = [];
  private lbSource: 'server' | 'local' = 'local';
  private savedRun: SoloSaveData | null = null;
  private isDraggingShowcase = false;
  private lastDragX = 0;
  private lastDragY = 0;

  constructor(
    private readonly uiRoot: HTMLElement,
    private readonly classes: CharacterClassDefinition[],
    private readonly callbacks: {
      onPreviewClass: (def: CharacterClassDefinition) => void;
      onShowcaseOrbit: (deltaYaw: number, deltaPitch: number) => void;
      onShowcaseZoom: (delta: number) => void;
      onStartSolo: (def: CharacterClassDefinition, playerName: string, difficulty: DifficultyId) => void;
      onContinueSolo: (save: SoloSaveData) => void;
      onClearSoloSave: () => void;
      onStartCoop: (params: {
        def: CharacterClassDefinition;
        playerName: string;
        difficulty: DifficultyId;
        roomId: string;
        createNew: boolean;
      }) => Promise<void>;
      onImportModelFile: (def: CharacterClassDefinition, file: File) => Promise<void>;
      onResetModel: (def: CharacterClassDefinition) => void;
      onRefreshLeaderboard: () => Promise<{ top20: LeaderboardEntry[]; source: 'server' | 'local' }>;
      onLoadSavedRun: () => Promise<SoloSaveData | null>;
    },
  ) {
    this.selectedId = classes[0].id;
    this.container = document.createElement('div');
    this.container.className = 'select-overlay';
    this.uiRoot.appendChild(this.container);
    this.bindShowcaseCameraInteractions();
    this.render();
  }

  /** 首頁空白展示區支援滑鼠左／右鍵拖曳旋轉角色與滾輪放大縮小 */
  private bindShowcaseCameraInteractions(): void {
    const isInteractivePanel = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      return Boolean(
        target.closest('.leaderboard-panel, .class-detail-panel, .class-card, button, input'),
      );
    };

    this.container.addEventListener('mousedown', (e) => {
      if (isInteractivePanel(e.target)) return;
      if (e.button !== 0 && e.button !== 2) return;
      this.isDraggingShowcase = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.isDraggingShowcase) return;
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.callbacks.onShowcaseOrbit(-dx * 0.0085, dy * 0.006);
    });

    window.addEventListener('mouseup', () => {
      this.isDraggingShowcase = false;
    });

    this.container.addEventListener(
      'wheel',
      (e) => {
        if (isInteractivePanel(e.target)) return;
        e.preventDefault();
        this.callbacks.onShowcaseZoom(e.deltaY > 0 ? 0.42 : -0.42);
      },
      { passive: false },
    );

    this.container.addEventListener('contextmenu', (e) => {
      if (!isInteractivePanel(e.target)) e.preventDefault();
    });
  }

  public getPlayerName(): string {
    return this.playerName.trim() || '無名戰姬';
  }

  public show(): void {
    this.container.style.display = 'flex';
    this.statusMsg = '';
    const current = this.classes.find((c) => c.id === this.selectedId) ?? this.classes[0];
    this.callbacks.onPreviewClass(current);
    void this.refreshHomeData();
  }

  public hide(): void {
    this.container.style.display = 'none';
  }

  public async refreshHomeData(): Promise<void> {
    const [lbRes, save] = await Promise.all([
      this.callbacks.onRefreshLeaderboard(),
      this.callbacks.onLoadSavedRun(),
    ]);
    this.top20 = lbRes.top20;
    this.lbSource = lbRes.source;
    this.savedRun = save;
    this.render();
  }

  private render(): void {
    const selected = this.classes.find((c) => c.id === this.selectedId) ?? this.classes[0];
    const customModel = CustomModelStore.get(selected.id);

    this.container.innerHTML = `
      <div class="select-header">
        <h1 class="select-title">VALKYRIE HORDE 3D</h1>
        <p class="select-subtitle">無限自動生成關卡 ・ 40 棟可破壞城區 ・ 多人組隊割草 ｜ 🖱️ 拖曳背景可 360° 旋轉角色、滾輪放大縮小</p>
      </div>

      <div class="select-workspace">
        <!-- 左側：Top 20 屠殺排行榜 -->
        <div class="leaderboard-panel">
          <div class="lb-header">
            <h3>🏆 屠殺英雄榜 TOP 20</h3>
            <span class="lb-source-tag">${this.lbSource === 'server' ? '全服連線' : '本機紀錄'}</span>
          </div>
          <div class="lb-list">
            ${
              this.top20.length === 0
                ? '<div class="lb-empty">尚無上榜紀錄<br/>馬上開戰刷新全服第一名！</div>'
                : this.top20
                    .map((item, idx) => {
                      const rank = idx + 1;
                      const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`;
                      const topCls = rank === 1 ? 'top1' : rank === 2 ? 'top2' : rank === 3 ? 'top3' : '';
                      const diffCfg = getDifficultyConfig(item.difficulty);
                      return `
                        <div class="lb-row ${topCls}">
                          <div class="lb-rank">${medal}</div>
                          <div>
                            <div class="lb-name">${this.escapeHtml(item.name)}</div>
                            <div class="lb-sub">${this.escapeHtml(item.className)} ・ <span style="color:${diffCfg.colorCss}">${diffCfg.badge}</span> ・ ${item.mode === 'coop' ? '多人' : '單人'}</div>
                          </div>
                          <div class="lb-stage">第${item.stage}關</div>
                          <div class="lb-kills">${item.kills} 殺</div>
                        </div>
                      `;
                    })
                    .join('')
            }
          </div>
        </div>

        <!-- 中央底部：三職業卡片 -->
        <div class="select-center-bottom">
          <div class="class-cards">
            ${this.classes
              .map(
                (cls) => `
              <div class="class-card ${cls.id === selected.id ? 'active' : ''}" data-class-id="${cls.id}" style="--card-accent:${cls.accentCss}">
                <div class="class-card-tag">${cls.tag}</div>
                <h3>${cls.name}</h3>
                <div class="class-title-sub">${cls.title}</div>
                <p>${cls.description}</p>
              </div>
            `,
              )
              .join('')}
          </div>
        </div>

        <!-- 右側：詳情、VRM匯入與單人／多人開局 -->
        <div class="class-detail-panel" style="--detail-accent:${selected.accentCss}">
          <div class="detail-header">
            <h2>${selected.title}</h2>
            <span class="detail-role">${selected.name}</span>
          </div>

          <div class="stat-bars">
            ${this.renderStatBar('爆發威力', selected.ratings.power)}
            ${this.renderStatBar('群攻清場', selected.ratings.aoe)}
            ${this.renderStatBar('敏捷攻速', selected.ratings.speed)}
            ${this.renderStatBar('暴擊收割', selected.ratings.crit)}
          </div>

          <div class="skill-preview-list">
            ${selected.skills
              .map(
                (sk, idx) => `
              <div class="skill-preview-item">
                <div class="skill-badge" style="color:${sk.colorCss};border:1px solid ${sk.colorCss}55">${sk.icon}</div>
                <div class="skill-meta">
                  <div class="skill-meta-top">
                    <span>[${idx + 1}] ${sk.name}</span>
                    <span class="skill-type-pill ${sk.category === 'aoe' ? 'skill-type-aoe' : 'skill-type-single'}">
                      ${sk.category === 'aoe' ? '群攻' : '單體'}
                    </span>
                  </div>
                  <div class="skill-meta-desc">${sk.description}</div>
                </div>
              </div>
            `,
              )
              .join('')}
          </div>

          <!-- .VRM / .GLB 一鍵匯入模型 -->
          <div class="vrm-box">
            <div class="vrm-info">
              <div style="color:#9eb0d4;font-size:10.5px">自訂 3D 模型（支援 .VRM 骨架物理 / .GLB）</div>
              <div class="vrm-filename">${customModel ? `已套用：${this.escapeHtml(customModel.fileName)}` : '目前使用：內建風格化女角'}</div>
            </div>
            <div class="vrm-actions">
              <input type="file" id="input-model-file" accept=".vrm,.glb,.gltf" style="display:none" />
              <button class="btn-small" id="btn-import-model">匯入模型</button>
              ${customModel ? '<button class="btn-small" id="btn-reset-model">恢復預設</button>' : ''}
            </div>
          </div>

          <!-- 難度選擇、玩家名稱 & 單人／多人連線按鈕 -->
          <div class="lobby-controls">
            <div class="difficulty-box">
              <div class="difficulty-row">
                ${DIFFICULTY_LIST.map(
                  (d) => `
                  <button class="diff-btn ${d.id === this.selectedDifficulty ? 'active' : ''}" data-diff-id="${d.id}" style="--diff-color:${d.colorCss}">
                    ${d.badge}
                  </button>
                `,
                ).join('')}
              </div>
              <div class="diff-desc">${getDifficultyConfig(this.selectedDifficulty).description}</div>
            </div>

            <div class="lobby-input-row">
              <input class="dark-input" id="input-player-name" maxlength="16" placeholder="輸入你的戰姬暱稱（選填）" value="${this.escapeHtml(this.playerName)}" />
              <input class="dark-input" id="input-room-code" maxlength="8" style="max-width:128px;text-transform:uppercase" placeholder="房號（選填）" value="${this.escapeHtml(this.roomCodeInput)}" />
            </div>

            ${
              this.savedRun
                ? `
              <div class="continue-wrap">
                <button class="continue-btn" id="btn-continue-solo">
                  <div class="continue-btn-title">▶ 繼續上次戰役</div>
                  <div class="continue-btn-meta">${this.escapeHtml(this.savedRun.className)} ・ 第 ${this.savedRun.stage} 關 ・ LV.${this.savedRun.player.level} ・ ${this.savedRun.kills} 殺 ・ ${getDifficultyConfig(this.savedRun.difficulty).badge}</div>
                </button>
                <button class="continue-del-btn" id="btn-delete-save" title="清除中途存檔">🗑️</button>
              </div>
            `
                : ''
            }

            <button class="start-btn" id="btn-enter-solo">${this.savedRun ? '開始全新單人戰役 ⚔️' : '單人無雙開戰 ⚔️'}</button>

            <div class="coop-btn-row">
              <button class="coop-btn" id="btn-coop-quick">🌐 多人快速加入 / 進房</button>
              <button class="coop-btn" id="btn-coop-create">🏠 建立新多人房間</button>
            </div>

            <div class="lobby-status" id="lobby-status-msg">${this.escapeHtml(this.statusMsg)}</div>
          </div>
        </div>
      </div>
    `;

    this.bindEvents(selected);
  }

  private bindEvents(selected: CharacterClassDefinition): void {
    this.container.querySelectorAll<HTMLElement>('.class-card').forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.dataset.classId;
        if (!id || id === this.selectedId) return;
        this.selectedId = id;
        const next = this.classes.find((c) => c.id === id)!;
        this.callbacks.onPreviewClass(next);
        this.render();
      });
    });

    const nameInput = this.container.querySelector<HTMLInputElement>('#input-player-name');
    nameInput?.addEventListener('input', () => {
      this.playerName = nameInput.value;
      localStorage.setItem('valkyrie_player_name', this.playerName);
    });

    const roomInput = this.container.querySelector<HTMLInputElement>('#input-room-code');
    roomInput?.addEventListener('input', () => {
      this.roomCodeInput = roomInput.value.toUpperCase();
    });

    // VRM / GLB 匯入
    const fileInput = this.container.querySelector<HTMLInputElement>('#input-model-file');
    this.container.querySelector('#btn-import-model')?.addEventListener('click', () => {
      fileInput?.click();
    });

    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      this.setStatus(`正在載入 ${file.name} ...`);
      try {
        await this.callbacks.onImportModelFile(selected, file);
        this.statusMsg = `✅ 已套用 ${file.name}（支援骨架動作與武器掛載）`;
        this.render();
      } catch (err) {
        this.setStatus(`❌ 載入模型失敗：${err instanceof Error ? err.message : '格式不支援'}`);
      }
    });

    this.container.querySelector('#btn-reset-model')?.addEventListener('click', () => {
      this.callbacks.onResetModel(selected);
      this.statusMsg = '已恢復預設角色外觀';
      this.render();
    });

    this.container.querySelectorAll<HTMLButtonElement>('.diff-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.diffId as DifficultyId | undefined;
        if (!id || id === this.selectedDifficulty) return;
        this.selectedDifficulty = id;
        localStorage.setItem('valkyrie_difficulty', id);
        this.render();
      });
    });

    // 繼續上次存檔戰役
    this.container.querySelector('#btn-continue-solo')?.addEventListener('click', () => {
      if (this.savedRun) {
        this.callbacks.onContinueSolo(this.savedRun);
      }
    });

    this.container.querySelector('#btn-delete-save')?.addEventListener('click', () => {
      this.callbacks.onClearSoloSave();
      this.savedRun = null;
      this.statusMsg = '已清除單人中途存檔';
      this.render();
    });

    // 單人開始
    this.container.querySelector('#btn-enter-solo')?.addEventListener('click', () => {
      this.callbacks.onStartSolo(selected, this.getPlayerName(), this.selectedDifficulty);
    });

    // 多人快速加入或輸入房號加入
    this.container.querySelector('#btn-coop-quick')?.addEventListener('click', async () => {
      this.setStatus('正在連線至多人伺服器...');
      try {
        await this.callbacks.onStartCoop({
          def: selected,
          playerName: this.getPlayerName(),
          difficulty: this.selectedDifficulty,
          roomId: this.roomCodeInput.trim(),
          createNew: false,
        });
      } catch (err) {
        this.setStatus(`❌ ${err instanceof Error ? err.message : '連線失敗'}`);
      }
    });

    // 建立全新多人房
    this.container.querySelector('#btn-coop-create')?.addEventListener('click', async () => {
      this.setStatus('正在建立多人房間...');
      try {
        await this.callbacks.onStartCoop({
          def: selected,
          playerName: this.getPlayerName(),
          difficulty: this.selectedDifficulty,
          roomId: '',
          createNew: true,
        });
      } catch (err) {
        this.setStatus(`❌ ${err instanceof Error ? err.message : '建房失敗'}`);
      }
    });
  }

  private setStatus(msg: string): void {
    this.statusMsg = msg;
    const el = this.container.querySelector('#lobby-status-msg');
    if (el) el.textContent = msg;
  }

  private renderStatBar(label: string, val: number): string {
    return `
      <div class="stat-row">
        <div class="stat-row-label"><span>${label}</span><span>${val}</span></div>
        <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${val}%"></div></div>
      </div>
    `;
  }

  private escapeHtml(str: string): string {
    return str
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }
}
