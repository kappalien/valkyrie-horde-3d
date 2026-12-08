import type { CharacterClassDefinition } from '../characters/types';
import type { DifficultyConfig } from '../core/Difficulty';
import type { EnemyManager } from '../entities/EnemyManager';
import type { LootManager } from '../entities/LootManager';
import type { Player } from '../entities/Player';
import type { RemotePlayerManager } from '../entities/RemotePlayerManager';
import type { SubmitRankResult } from '../services/LeaderboardService';
import type { OpenWorldMap } from '../world/OpenWorldMap';

/**
 * 戰鬥即時 HUD
 * 包含無限關卡進度、每波大型 Boss 血條、多人房間隊友列表、觀戰提示、小地圖雷達、
 * 快捷技能列與戰敗名稱排位結算彈窗。
 */
export class HUD {
  private readonly root: HTMLDivElement;
  private minimapCtx: CanvasRenderingContext2D | null = null;
  private toastStack!: HTMLDivElement;
  private gameoverOverlay: HTMLDivElement | null = null;

  private skillSlotEls: HTMLDivElement[] = [];
  private skillCdEls: HTMLDivElement[] = [];
  private dashCdEl!: HTMLDivElement;

  private hpFill!: HTMLDivElement;
  private hpText!: HTMLSpanElement;
  private xpFill!: HTMLDivElement;
  private levelBadge!: HTMLSpanElement;
  private statAtk!: HTMLElement;
  private statSpd!: HTMLElement;
  private statCrit!: HTMLElement;
  private statMove!: HTMLElement;

  private stageEl!: HTMLElement;
  private biomeEl!: HTMLElement;
  private diffBadgeEl!: HTMLElement;
  private killsEl!: HTMLElement;
  private hordeEl!: HTMLElement;
  private demolishEl!: HTMLElement;
  private stageProgBox!: HTMLDivElement;
  private stageProgText!: HTMLElement;
  private stageProgFill!: HTMLDivElement;

  private bossBarBox!: HTMLDivElement;
  private bossTitleEl!: HTMLElement;
  private bossHpTextEl!: HTMLElement;
  private bossBarFill!: HTMLDivElement;

  private partyCard!: HTMLDivElement;
  private partyRoomEl!: HTMLElement;
  private partyListEl!: HTMLDivElement;
  private spectateBanner!: HTMLDivElement;

  private comboBox!: HTMLDivElement;
  private comboCountEl!: HTMLDivElement;
  private comboRankEl!: HTMLDivElement;
  private comboFuseEl!: HTMLDivElement;
  private comboNextEl!: HTMLDivElement;
  private lastDisplayedCombo = 0;
  private muteBtn!: HTMLButtonElement;
  private camPresetBtn!: HTMLButtonElement;

  constructor(
    private readonly uiLayer: HTMLElement,
    private readonly actions: {
      onClickSkill: (slotIndex: number) => void;
      onToggleMute: () => boolean;
      onReturnSelect: () => void;
      onRetreatSettle: () => void;
      onRetry: () => void;
      onSubmitScore: (playerName: string) => Promise<SubmitRankResult>;
      onCameraZoom: (delta: number) => void;
      onCameraRotate: (deltaYaw: number) => void;
      onCycleCameraPreset: () => string;
    },
  ) {
    this.root = document.createElement('div');
    this.root.className = 'hud-root';
    this.root.style.display = 'none';
    this.uiLayer.appendChild(this.root);
  }

  public mountForClass(def: CharacterClassDefinition, roomId?: string): void {
    this.hideGameOver();
    this.root.style.display = 'block';

    const keyLabels = ['1 / Q', '2 / E', '3 / R', '4 / F'];

    this.root.innerHTML = `
      <div class="hud-top-left">
        <div class="hud-card">
          <div class="hero-header">
            <span class="hero-name" style="color:${def.accentCss}">${def.title}</span>
            <span class="hero-level" id="hud-level">LV.1</span>
          </div>
          <div class="bar-wrap">
            <div class="bar-label"><span>生命值 HP</span><span id="hud-hp-text">200 / 200</span></div>
            <div class="bar-bg"><div class="hp-fill" id="hud-hp-fill" style="width:100%"></div></div>
          </div>
          <div class="bar-wrap" style="margin-bottom:0">
            <div class="bar-label"><span>經驗值 XP</span><span>升級全屬性提升</span></div>
            <div class="bar-bg sm"><div class="xp-fill" id="hud-xp-fill" style="width:0%"></div></div>
          </div>
          <div class="stats-grid">
            <div class="stat-chip"><span>攻擊力</span><strong id="hud-stat-atk">0</strong></div>
            <div class="stat-chip"><span>攻速</span><strong id="hud-stat-spd">1.0x</strong></div>
            <div class="stat-chip"><span>暴擊率</span><strong id="hud-stat-crit">20%</strong></div>
            <div class="stat-chip"><span>移速</span><strong id="hud-stat-move">10</strong></div>
          </div>
        </div>

        <div class="hud-card party-card" id="hud-party-card" style="display:${roomId ? 'block' : 'none'}">
          <div class="party-room-row">
            <span>🌐 多人房號：<strong id="hud-room-code">${roomId || ''}</strong></span>
            <span style="font-size:10.5px;color:#9eb0d4">過關自動復活隊友</span>
          </div>
          <div id="hud-party-list"></div>
        </div>
      </div>

      <div class="hud-top-center">
        <div class="counter-row">
          <div class="counter-pill"><span>關卡</span><strong id="hud-stage">第 1 關</strong><span id="hud-biome">星輝聖城</span></div>
          <div class="counter-pill"><span>難度</span><strong id="hud-diff">普通</strong></div>
          <div class="counter-pill"><span>擊殺</span><strong id="hud-kills" style="color:#ff6b8b">0</strong></div>
          <div class="counter-pill"><span>拆樓</span><strong id="hud-demolish" style="color:#ff9f1c">0</strong></div>
          <div class="counter-pill"><span>敵潮</span><strong id="hud-horde" style="color:#ffd166">0</strong></div>
        </div>

        <div class="stage-progress-box" id="hud-stage-prog-box">
          <div class="stage-progress-label">
            <span>🔥 擊殺敵潮喚醒關卡 Boss</span>
            <span id="hud-stage-prog-text">0 / 26</span>
          </div>
          <div class="bar-bg sm"><div class="stage-progress-fill" id="hud-stage-prog-fill" style="width:0%"></div></div>
        </div>

        <div class="boss-bar-box" id="hud-boss-box">
          <div class="boss-bar-header">
            <span class="boss-bar-title" id="hud-boss-title">⚠️ 深淵魔將 Lv.1</span>
            <span class="boss-bar-hp-text" id="hud-boss-hp">1000 / 1000</span>
          </div>
          <div class="boss-bar-track">
            <div class="boss-bar-fill" id="hud-boss-fill" style="width:100%"></div>
          </div>
        </div>
      </div>

      <div class="spectate-banner" id="hud-spectate-banner">
        👻 你已倒地！隊友仍在作戰中，擊倒本關 Boss 後將自動復活！
      </div>

      <div class="hud-top-right">
        <div class="minimap-wrap">
          <canvas id="minimap-canvas" width="146" height="146"></canvas>
        </div>
        <div class="hud-actions">
          <button class="hud-mini-btn" id="hud-btn-zoom-in" title="放大視角 (+)">🔍+</button>
          <button class="hud-mini-btn" id="hud-btn-zoom-out" title="拉遠視角 (-)">🔍-</button>
          <button class="hud-mini-btn" id="hud-btn-rot" title="旋轉視角 (Z/X 或中鍵拖曳)">🔄</button>
          <button class="hud-mini-btn" id="hud-btn-cam" title="切換預設視角 (V)">📷 經典斜俯</button>
        </div>
        <div class="hud-actions">
          <button class="hud-mini-btn" id="hud-btn-mute">🔊 音效</button>
          <button class="hud-mini-btn" id="hud-btn-retreat" style="border-color:rgba(255,209,102,0.45);color:#ffe082" title="結束本局並結算目前排位上榜">🏁 撤退結算</button>
          <button class="hud-mini-btn" id="hud-btn-select" title="自動存檔並返回首頁（可繼續遊戲）">💾 存檔回首頁</button>
        </div>
      </div>

      <div class="combo-box" id="hud-combo-box">
        <div class="combo-aura"></div>
        <div class="combo-rank" id="hud-combo-rank">RAMPAGE!</div>
        <div class="combo-count-row">
          <div class="combo-count" id="hud-combo-count">0</div>
          <div class="combo-label">HITS</div>
        </div>
        <div class="combo-fuse-track">
          <div class="combo-fuse-fill" id="hud-combo-fuse"></div>
        </div>
        <div class="combo-next-hint" id="hud-combo-next"></div>
      </div>

      <div class="toast-stack" id="hud-toast-stack"></div>

      <div class="hud-bottom">
        <div class="controls-hint">
          WASD 移動 ｜ 左鍵 施放 ｜ 滾輪/1~4/QERF 切技 ｜ Space 閃避 ｜ 中鍵拖曳/Z·X 轉視角 ｜ Ctrl+滾輪/+·- 縮放 ｜ V 切預設視角
        </div>
        <div class="skill-bar" id="hud-skill-bar">
          ${def.skills
            .map(
              (sk, idx) => `
            <div class="skill-slot ${idx === 0 ? 'selected' : ''}" data-slot="${idx}" style="--slot-color:${sk.colorCss}">
              <span class="skill-slot-key">${keyLabels[idx] ?? idx + 1}</span>
              <span class="skill-slot-tag ${sk.category === 'aoe' ? 'skill-type-aoe' : 'skill-type-single'}">
                ${sk.category === 'aoe' ? '群' : '單'}
              </span>
              <div class="skill-slot-icon">${sk.icon}</div>
              <div class="skill-slot-name">${sk.name}</div>
              <div class="skill-cd-mask" data-cd-slot="${idx}"></div>
            </div>
          `,
            )
            .join('')}
          <div class="skill-slot skill-dash-slot" style="--slot-color:#68d8ff">
            <span class="skill-slot-key">Space</span>
            <div class="skill-slot-icon">💨</div>
            <div class="skill-slot-name">瞬步閃避</div>
            <div class="skill-cd-mask" id="hud-dash-cd"></div>
          </div>
        </div>
      </div>
    `;

    this.hpFill = this.root.querySelector('#hud-hp-fill')!;
    this.hpText = this.root.querySelector('#hud-hp-text')!;
    this.xpFill = this.root.querySelector('#hud-xp-fill')!;
    this.levelBadge = this.root.querySelector('#hud-level')!;
    this.statAtk = this.root.querySelector('#hud-stat-atk')!;
    this.statSpd = this.root.querySelector('#hud-stat-spd')!;
    this.statCrit = this.root.querySelector('#hud-stat-crit')!;
    this.statMove = this.root.querySelector('#hud-stat-move')!;

    this.stageEl = this.root.querySelector('#hud-stage')!;
    this.biomeEl = this.root.querySelector('#hud-biome')!;
    this.diffBadgeEl = this.root.querySelector('#hud-diff')!;
    this.killsEl = this.root.querySelector('#hud-kills')!;
    this.demolishEl = this.root.querySelector('#hud-demolish')!;
    this.hordeEl = this.root.querySelector('#hud-horde')!;
    this.stageProgBox = this.root.querySelector('#hud-stage-prog-box')!;
    this.stageProgText = this.root.querySelector('#hud-stage-prog-text')!;
    this.stageProgFill = this.root.querySelector('#hud-stage-prog-fill')!;

    this.bossBarBox = this.root.querySelector('#hud-boss-box')!;
    this.bossTitleEl = this.root.querySelector('#hud-boss-title')!;
    this.bossHpTextEl = this.root.querySelector('#hud-boss-hp')!;
    this.bossBarFill = this.root.querySelector('#hud-boss-fill')!;

    this.partyCard = this.root.querySelector('#hud-party-card')!;
    this.partyRoomEl = this.root.querySelector('#hud-room-code')!;
    this.partyListEl = this.root.querySelector('#hud-party-list')!;
    this.spectateBanner = this.root.querySelector('#hud-spectate-banner')!;

    this.comboBox = this.root.querySelector('#hud-combo-box')!;
    this.comboCountEl = this.root.querySelector('#hud-combo-count')!;
    this.comboRankEl = this.root.querySelector('#hud-combo-rank')!;
    this.comboFuseEl = this.root.querySelector('#hud-combo-fuse')!;
    this.comboNextEl = this.root.querySelector('#hud-combo-next')!;
    this.lastDisplayedCombo = 0;
    this.toastStack = this.root.querySelector('#hud-toast-stack')!;
    this.dashCdEl = this.root.querySelector('#hud-dash-cd')!;
    this.muteBtn = this.root.querySelector('#hud-btn-mute')!;
    this.camPresetBtn = this.root.querySelector('#hud-btn-cam')!;

    this.root.querySelector('#hud-btn-zoom-in')?.addEventListener('click', () => {
      this.actions.onCameraZoom(-5);
    });
    this.root.querySelector('#hud-btn-zoom-out')?.addEventListener('click', () => {
      this.actions.onCameraZoom(5);
    });
    this.root.querySelector('#hud-btn-rot')?.addEventListener('click', () => {
      this.actions.onCameraRotate(Math.PI / 4);
    });
    this.camPresetBtn.addEventListener('click', () => {
      const name = this.actions.onCycleCameraPreset();
      this.camPresetBtn.textContent = `📷 ${name}`;
    });

    const minimapCanvas = this.root.querySelector<HTMLCanvasElement>('#minimap-canvas');
    this.minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;

    this.skillSlotEls = Array.from(this.root.querySelectorAll<HTMLDivElement>('.skill-slot[data-slot]'));
    this.skillCdEls = Array.from(this.root.querySelectorAll<HTMLDivElement>('.skill-cd-mask[data-cd-slot]'));

    this.skillSlotEls.forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.slot);
        this.actions.onClickSkill(idx);
      });
    });

    this.muteBtn.addEventListener('click', () => {
      const muted = this.actions.onToggleMute();
      this.muteBtn.textContent = muted ? '🔇 靜音' : '🔊 音效';
    });

    this.root.querySelector('#hud-btn-retreat')?.addEventListener('click', () => {
      this.actions.onRetreatSettle();
    });

    this.root.querySelector('#hud-btn-select')?.addEventListener('click', () => {
      this.actions.onReturnSelect();
    });
  }

  public hide(): void {
    this.root.style.display = 'none';
    this.hideGameOver();
  }

  public pushToast(text: string, colorCss = '#4cc9f0'): void {
    if (!this.toastStack) return;
    const el = document.createElement('div');
    el.className = 'toast-item';
    el.style.setProperty('--toast-color', colorCss);
    el.textContent = text;
    this.toastStack.appendChild(el);
    while (this.toastStack.children.length > 5) {
      this.toastStack.firstElementChild?.remove();
    }
    window.setTimeout(() => {
      el.remove();
    }, 2800);
  }

  public setCameraPresetLabel(name: string): void {
    if (this.camPresetBtn) {
      this.camPresetBtn.textContent = `📷 ${name}`;
    }
  }

  public update(params: {
    player: Player;
    enemies: EnemyManager;
    loot: LootManager;
    remotePlayers: RemotePlayerManager;
    map: OpenWorldMap;
    biomeName: string;
    difficulty: DifficultyConfig;
    myKills: number;
    combo: number;
    comboTimerRatio: number;
    isCoop: boolean;
    roomId: string;
    myName: string;
  }): void {
    if (this.root.style.display === 'none') return;
    const { player, enemies, loot, remotePlayers, map, biomeName, difficulty, myKills, combo, comboTimerRatio, isCoop, roomId, myName } = params;

    const hpPct = Math.max(0, Math.min(100, (player.hp / player.stats.maxHp) * 100));
    this.hpFill.style.width = `${hpPct}%`;
    this.hpText.textContent = `${Math.ceil(player.hp)} / ${Math.ceil(player.stats.maxHp)}`;

    const xpPct = Math.max(0, Math.min(100, (player.xp / player.xpToNext) * 100));
    this.xpFill.style.width = `${xpPct}%`;
    this.levelBadge.textContent = `LV.${player.level}`;

    this.statAtk.textContent = `${Math.round(player.stats.attack)}`;
    this.statSpd.textContent = `${player.stats.attackSpeed.toFixed(2)}x`;
    this.statCrit.textContent = `${Math.round(player.stats.critChance * 100)}%`;
    this.statMove.textContent = `${player.stats.moveSpeed.toFixed(1)}`;

    this.stageEl.textContent = `第 ${enemies.stage} 關`;
    this.biomeEl.textContent = biomeName;
    this.diffBadgeEl.textContent = difficulty.badge;
    this.diffBadgeEl.style.color = difficulty.colorCss;
    this.killsEl.textContent = `${myKills}`;
    this.demolishEl.textContent = `${map.destroyedBuildingsCount}`;
    this.hordeEl.textContent = `${enemies.activeCount}`;

    // 關卡進度條與 Boss 血條切換
    const boss = enemies.getActiveBoss();
    if (boss) {
      this.stageProgBox.style.display = 'none';
      this.bossBarBox.classList.add('visible');
      this.bossTitleEl.textContent = `👑 ${boss.bossName || `領域首領 Lv.${enemies.stage}`}`;
      this.bossHpTextEl.textContent = `${Math.max(0, Math.ceil(boss.hp))} / ${boss.maxHp}`;
      this.bossBarFill.style.width = `${Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100))}%`;
    } else if (enemies.stagePhase === 'clearing') {
      this.bossBarBox.classList.remove('visible');
      this.stageProgBox.style.display = 'block';
      this.stageProgText.textContent = '✨ Boss 已擊倒！正在開啟下一關傳送門...';
      this.stageProgFill.style.width = '100%';
    } else {
      this.bossBarBox.classList.remove('visible');
      this.stageProgBox.style.display = 'block';
      const pct = Math.min(100, (enemies.stageKills / Math.max(1, enemies.stageQuota)) * 100);
      this.stageProgText.textContent = `${Math.min(enemies.stageKills, enemies.stageQuota)} / ${enemies.stageQuota}`;
      this.stageProgFill.style.width = `${pct}%`;
    }

    // 多人隊友面板與觀戰提示
    if (isCoop) {
      this.partyCard.style.display = 'block';
      this.partyRoomEl.textContent = roomId;
      let html = `<div class="party-member ${player.alive ? '' : 'dead'}"><span>⭐ ${myName}（你）</span><span>${myKills}殺</span></div>`;
      for (const peer of remotePlayers.peers.values()) {
        html += `<div class="party-member ${peer.alive ? '' : 'dead'}"><span>${peer.name}</span><span>${peer.kills}殺</span></div>`;
      }
      this.partyListEl.innerHTML = html;
      this.spectateBanner.classList.toggle('visible', !player.alive && !this.gameoverOverlay);
    } else {
      this.partyCard.style.display = 'none';
      this.spectateBanner.classList.remove('visible');
    }

    if (combo >= 5) {
      this.comboBox.classList.add('visible');
      this.comboCountEl.textContent = combo.toLocaleString('en-US');
      this.comboFuseEl.style.width = `${Math.max(0, Math.min(100, comboTimerRatio * 100))}%`;

      // 7 段高難度狂暴連擊稱號與門檻（最高 20,000 連擊封神）
      let tierClass = 'tier-1';
      let rankTitle = 'RAMPAGE!';
      let nextGoal: number | null = 200;

      if (combo >= 20000) {
        tierClass = 'tier-7';
        rankTitle = '👑 GODLIKE ANNIHILATION';
        nextGoal = null;
      } else if (combo >= 12000) {
        tierClass = 'tier-6';
        rankTitle = '☄️ EXTINCTION OVERDRIVE';
        nextGoal = 20000;
      } else if (combo >= 6000) {
        tierClass = 'tier-5';
        rankTitle = '🔥 APOCALYPSE!!!!!';
        nextGoal = 12000;
      } else if (combo >= 2500) {
        tierClass = 'tier-4';
        rankTitle = '💀 MASSACRE!!!!';
        nextGoal = 6000;
      } else if (combo >= 800) {
        tierClass = 'tier-3';
        rankTitle = '⚡ SAVAGE!!!';
        nextGoal = 2500;
      } else if (combo >= 200) {
        tierClass = 'tier-2';
        rankTitle = '🩸 BRUTAL!!';
        nextGoal = 800;
      }

      this.comboRankEl.textContent = rankTitle;
      this.comboNextEl.textContent = nextGoal
        ? `距下段位還差 ${(nextGoal - combo).toLocaleString('en-US')} HITS`
        : '★ 20,000 連擊狂暴神域達成 ★';
      this.comboBox.classList.remove(
        'tier-1',
        'tier-2',
        'tier-3',
        'tier-4',
        'tier-5',
        'tier-6',
        'tier-7',
      );
      this.comboBox.classList.add(tierClass);

      if (combo !== this.lastDisplayedCombo) {
        this.lastDisplayedCombo = combo;
        this.comboBox.classList.remove('slam');
        void this.comboBox.offsetWidth;
        this.comboBox.classList.add('slam');
      }
    } else {
      this.comboBox.classList.remove(
        'visible',
        'slam',
        'tier-1',
        'tier-2',
        'tier-3',
        'tier-4',
        'tier-5',
        'tier-6',
        'tier-7',
      );
      this.lastDisplayedCombo = combo;
    }

    for (let i = 0; i < this.skillSlotEls.length; i++) {
      this.skillSlotEls[i].classList.toggle('selected', i === player.selectedSkillIndex);
      const cd = player.skillCooldowns[i] ?? 0;
      const mask = this.skillCdEls[i];
      if (cd > 0.05) {
        mask.classList.add('active');
        mask.textContent = cd.toFixed(1);
      } else {
        mask.classList.remove('active');
        mask.textContent = '';
      }
    }

    if (player.dashCooldown > 0.05) {
      this.dashCdEl.classList.add('active');
      this.dashCdEl.textContent = player.dashCooldown.toFixed(1);
    } else {
      this.dashCdEl.classList.remove('active');
      this.dashCdEl.textContent = '';
    }

    this.renderMinimap(player, enemies, loot, remotePlayers, map);
  }

  private renderMinimap(
    player: Player,
    enemies: EnemyManager,
    loot: LootManager,
    remotePlayers: RemotePlayerManager,
    map: OpenWorldMap,
  ): void {
    const ctx = this.minimapCtx;
    if (!ctx) return;

    const size = 146;
    const half = size / 2;
    const scale = 1.45;

    ctx.clearRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(120, 175, 255, 0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.45, 0, Math.PI * 2);
    ctx.arc(half, half, half * 0.85, 0, Math.PI * 2);
    ctx.stroke();

    // 存活中的建築物輪廓方塊（拆掉後即從小地圖即時消失！）
    ctx.fillStyle = 'rgba(130, 165, 225, 0.3)';
    for (let i = 0; i < map.buildings.length; i++) {
      const b = map.buildings[i];
      if (!b.alive) continue;
      const bx = (b.x - player.position.x) * scale + half;
      const by = (b.z - player.position.z) * scale + half;
      const bw = b.halfW * 2 * scale;
      const bh = b.halfD * 2 * scale;
      if (bx + bw < 0 || bx - bw > size || by + bh < 0 || by - bh > size) continue;
      ctx.fillRect(bx - bw * 0.5, by - bh * 0.5, bw, bh);
    }

    // 掉落物
    for (let i = 0; i < loot.items.length; i++) {
      const it = loot.items[i];
      if (it.type === 'xp') continue;
      const rx = (it.pos.x - player.position.x) * scale + half;
      const ry = (it.pos.z - player.position.z) * scale + half;
      if (rx < 4 || rx > size - 4 || ry < 4 || ry > size - 4) continue;
      ctx.fillStyle = '#52ffca';
      ctx.fillRect(rx - 1.5, ry - 1.5, 3, 3);
    }

    // 怪物與 Boss
    for (let i = 0; i < enemies.enemies.length; i++) {
      const e = enemies.enemies[i];
      if (!e.alive) continue;
      const rx = (e.x - player.position.x) * scale + half;
      const ry = (e.z - player.position.z) * scale + half;
      if (rx < 4 || rx > size - 4 || ry < 4 || ry > size - 4) continue;
      if (e.archetype === 'boss') {
        ctx.fillStyle = '#ffbe0b';
        ctx.beginPath();
        ctx.arc(rx, ry, 5.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = e.archetype === 'elite' ? '#ff9f1c' : '#ff4d6d';
        ctx.beginPath();
        ctx.arc(rx, ry, e.archetype === 'elite' ? 3.2 : 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 隊友藍點
    for (const peer of remotePlayers.peers.values()) {
      if (!peer.alive) continue;
      const rx = (peer.pos.x - player.position.x) * scale + half;
      const ry = (peer.pos.z - player.position.z) * scale + half;
      if (rx < 4 || rx > size - 4 || ry < 4 || ry > size - 4) continue;
      ctx.fillStyle = '#52e5ff';
      ctx.beginPath();
      ctx.arc(rx, ry, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // 自己白點
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(half, half, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  public showGameOver(stats: {
    kills: number;
    stage: number;
    level: number;
    maxCombo: number;
    defaultName: string;
    isRetreat?: boolean;
  }): void {
    if (this.gameoverOverlay) return;
    const div = document.createElement('div');
    div.className = 'gameover-overlay';
    div.innerHTML = `
      <div class="gameover-card">
        <h2>${stats.isRetreat ? '🏁 撤退結算' : '⚔️ 戰役結算'}</h2>
        <p style="margin:0;color:#a8b8da;font-size:13px">輸入名稱登錄全服擊殺排行並立即結算目前排位！</p>
        <div class="gameover-stats">
          <div class="gameover-stat"><div>總擊殺數</div><strong style="color:#ff7597">${stats.kills}</strong></div>
          <div class="gameover-stat"><div>抵達關卡</div><strong style="color:#7cc8ff">第 ${stats.stage} 關</strong></div>
          <div class="gameover-stat"><div>最高連擊</div><strong>${stats.maxCombo}</strong></div>
          <div class="gameover-stat"><div>英雄等級</div><strong>LV.${stats.level}</strong></div>
        </div>

        <div class="rank-submit-box">
          <div style="font-size:12px;color:#ffe082;font-weight:700">🏆 依據總擊殺數自動排位</div>
          <div class="rank-submit-row">
            <input class="dark-input" id="go-player-name" maxlength="16" placeholder="輸入上榜名稱" value="${stats.defaultName.replaceAll('"', '&quot;')}" />
            <button class="btn-submit-rank" id="go-submit-rank">結算排位</button>
          </div>
          <div class="rank-result-badge" id="go-rank-result"></div>
        </div>

        <div class="gameover-btns">
          <button class="btn-retry" id="go-retry">再戰一場 ⚔️</button>
          <button class="btn-reselect" id="go-select">返回首頁看 Top 20</button>
        </div>
      </div>
    `;

    let submitted = false;
    const nameInput = div.querySelector<HTMLInputElement>('#go-player-name')!;
    const submitBtn = div.querySelector<HTMLButtonElement>('#go-submit-rank')!;
    const resultEl = div.querySelector<HTMLDivElement>('#go-rank-result')!;

    submitBtn.addEventListener('click', async () => {
      if (submitted) return;
      const finalName = nameInput.value.trim() || '無名戰姬';
      localStorage.setItem('valkyrie_player_name', finalName);
      submitBtn.disabled = true;
      submitBtn.textContent = '結算中...';

      const res = await this.actions.onSubmitScore(finalName);
      submitted = true;
      submitBtn.textContent = '已上榜 ✓';
      nameInput.disabled = true;
      resultEl.textContent = res.inTop20
        ? `🎉 恭喜擠進 TOP 20！目前排位：第 ${res.rank} 名（共 ${res.total} 筆）`
        : `目前排位：第 ${res.rank} 名（共 ${res.total} 筆紀錄）`;
    });

    div.querySelector('#go-retry')?.addEventListener('click', () => {
      this.hideGameOver();
      this.actions.onRetry();
    });
    div.querySelector('#go-select')?.addEventListener('click', () => {
      this.hideGameOver();
      this.actions.onReturnSelect();
    });

    this.uiLayer.appendChild(div);
    this.gameoverOverlay = div;
  }

  public hideGameOver(): void {
    this.gameoverOverlay?.remove();
    this.gameoverOverlay = null;
  }
}
