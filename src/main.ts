import './style.css';
import * as THREE from 'three';
import { CharacterRegistry } from './characters/CharacterRegistry';
import { CustomModelStore } from './characters/ExternalModelLoader';
import { PortraitRenderer } from './characters/PortraitRenderer';
import type { CharacterClassDefinition, SkillContext } from './characters/types';
import { AudioSynth } from './core/AudioSynth';
import { getDifficultyConfig, type DifficultyConfig, type DifficultyId } from './core/Difficulty';
import { GameEngine } from './core/GameEngine';
import { InputManager } from './core/InputManager';
import { EnemyManager, type EnemyEntity } from './entities/EnemyManager';
import { LootManager } from './entities/LootManager';
import { Player } from './entities/Player';
import { RemotePlayerManager } from './entities/RemotePlayerManager';
import { MultiplayerClient } from './network/MultiplayerClient';
import { LeaderboardService } from './services/LeaderboardService';
import { SaveGameService, type SoloSaveData } from './services/SaveGameService';
import { CharacterSelectUI } from './ui/CharacterSelectUI';
import { DamageNumbers } from './ui/DamageNumbers';
import { HUD } from './ui/HUD';
import { LobbyWaitingUI } from './ui/LobbyWaitingUI';
import { ProjectileManager } from './vfx/ProjectileManager';
import { SkillshotIndicator } from './vfx/SkillshotIndicator';
import { VFXManager } from './vfx/VFXManager';
import {
  OpenWorldMap,
  type BuildingDamageCallbacks,
  type DestructibleBuilding,
} from './world/OpenWorldMap';

interface ScheduledAction {
  remaining: number;
  fn: () => void;
}

class ValkyrieHordeGame {
  private readonly engine: GameEngine;
  private readonly map: OpenWorldMap;
  private readonly input: InputManager;
  private readonly audio: AudioSynth;
  private readonly vfx: VFXManager;
  private readonly skillIndicator: SkillshotIndicator;
  private readonly projectiles: ProjectileManager;
  private readonly player: Player;
  private readonly enemies: EnemyManager;
  private readonly loot: LootManager;
  private readonly remotePlayers: RemotePlayerManager;
  private readonly mpClient: MultiplayerClient;
  private readonly portraitRenderer: PortraitRenderer;
  private readonly damageNumbers: DamageNumbers;
  private readonly selectUI: CharacterSelectUI;
  private readonly lobbyUI: LobbyWaitingUI;
  private readonly hud: HUD;

  private readonly scheduledActions: ScheduledAction[] = [];
  private readonly moveVec = new THREE.Vector3();
  private readonly aimWorld = new THREE.Vector3();

  private state: 'select' | 'lobby' | 'play' | 'gameover' = 'select';
  private playMode: 'solo' | 'coop' = 'solo';
  private difficulty: DifficultyConfig = getDifficultyConfig('hard');
  private playerName = '無名戰姬';
  private myKills = 0;

  private lastTimestamp = performance.now();
  private totalTime = 0;
  private comboCount = 0;
  private maxCombo = 0;
  private comboResetTimer = 0;
  private comboMaxWindow = 3.2;
  private autoSaveTimer = 0;

  constructor() {
    const webglCanvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
    const damageCanvas = document.getElementById('damage-canvas') as HTMLCanvasElement;
    const uiLayer = document.getElementById('ui-layer') as HTMLElement;

    this.engine = new GameEngine(webglCanvas);
    this.map = new OpenWorldMap(this.engine.scene);
    this.input = new InputManager(webglCanvas);
    this.audio = new AudioSynth();
    this.vfx = new VFXManager(this.engine.scene);
    this.skillIndicator = new SkillshotIndicator(this.engine.scene);
    this.projectiles = new ProjectileManager(this.engine.scene, this.vfx);
    this.player = new Player(this.engine.scene);
    this.enemies = new EnemyManager(this.engine.scene);
    this.loot = new LootManager(this.engine.scene);
    this.remotePlayers = new RemotePlayerManager(this.engine.scene);
    this.portraitRenderer = new PortraitRenderer();
    this.damageNumbers = new DamageNumbers(damageCanvas);

    this.mpClient = new MultiplayerClient({
      onJoinedRoom: (info) => {
        this.applyDifficulty(info.difficulty);
        this.map.generateStage(info.stage, info.stageSeed);
      },
      onLobbyState: (lobbyState) => {
        this.applyDifficulty(lobbyState.difficulty);
        this.lobbyUI.updateState(lobbyState);
      },
      onBattleStarted: (info) => {
        this.applyDifficulty(info.difficulty);
        this.map.generateStage(info.stage, info.stageSeed);
        this.lobbyUI.hide();
        this.prepareBattleCommon(this.player.classDef, this.playerName, 'coop', info.roomId);
        this.applyDifficulty(info.difficulty);
        this.hud.pushToast(
          `⚔️ 全員出發！多人房間【${info.roomId}】（${this.difficulty.name}）正式開戰！`,
          '#52e5ff',
        );
      },
      onSnapshot: (snap) => {
        if (this.playMode !== 'coop' || this.state !== 'play') return;
        this.enemies.applyServerSnapshot(snap);
        this.remotePlayers.syncRoster(this.mpClient.playerId, snap.players);
        const me = snap.players.find((p) => p.id === this.mpClient.playerId);
        if (me) {
          this.myKills = me.kills;
        }
      },
      onRemoteSkill: (msg) => {
        if (this.playMode !== 'coop' || this.state !== 'play') return;
        this.remotePlayers.playRemoteSkillVFX(
          msg.playerId,
          msg.slotIndex,
          msg.aimX,
          msg.aimZ,
          this.vfx,
          this.projectiles,
          this.audio,
          (delay, fn) => this.scheduledActions.push({ remaining: delay, fn }),
        );
      },
      onEnemyKilled: (msg) => {
        if (this.playMode !== 'coop' || this.state !== 'play') return;
        this.spawnKillCelebration(msg.x, msg.z, msg.arch, msg.stage);
      },
      onBossSpawned: (msg) => {
        this.onBossWarning(msg.bossName, msg.stage);
      },
      onBossTelegraph: (msg) => {
        this.showBossTelegraph(new THREE.Vector3(msg.x, 0, msg.z), msg.radius);
      },
      onBossSlam: (msg) => {
        this.executeBossSlam(new THREE.Vector3(msg.x, 0, msg.z), msg.radius, msg.damage);
      },
      onStageChanged: (msg) => {
        this.handleStageAdvance(msg.stage, msg.seed, true);
      },
      onTeamWipe: (msg) => {
        if (this.state === 'play') {
          this.triggerGameOver(msg.kills, msg.stage);
        }
      },
      onDisconnected: (reason) => {
        if (this.playMode === 'coop' && (this.state === 'play' || this.state === 'lobby')) {
          this.hud.pushToast(`⚠️ ${reason}`, '#ff595e');
          this.enterSelectMode();
        }
      },
    });

    const allClasses = CharacterRegistry.getAll();

    this.hud = new HUD(uiLayer, {
      onClickSkill: (slotIndex) => {
        if (this.state !== 'play') return;
        this.player.selectSkill(slotIndex);
        this.castPlayerSkill(slotIndex, false);
      },
      onToggleMute: () => {
        this.audio.muted = !this.audio.muted;
        return this.audio.muted;
      },
      onReturnSelect: () => {
        if (this.state === 'play' && this.playMode === 'solo' && this.player.alive) {
          this.saveCurrentSoloRun(true);
        }
        this.enterSelectMode();
      },
      onRetreatSettle: () => {
        if (this.state !== 'play') return;
        this.triggerGameOver(this.myKills, this.enemies.stage, true);
      },
      onRetry: () => {
        if (this.playMode === 'coop') {
          this.enterSelectMode();
        } else {
          this.startSoloBattle(this.player.classDef, this.playerName, this.difficulty.id);
        }
      },
      onSubmitScore: (name) => {
        this.playerName = name;
        return LeaderboardService.submitScore({
          name,
          classId: this.player.classDef.id,
          className: this.player.classDef.name,
          kills: this.myKills,
          stage: this.enemies.stage,
          maxCombo: this.maxCombo,
          mode: this.playMode,
          difficulty: this.difficulty.id,
        });
      },
      onCameraZoom: (delta) => {
        this.engine.adjustZoom(delta);
      },
      onCameraRotate: (deltaYaw) => {
        this.engine.adjustOrbit(deltaYaw, 0);
      },
      onCycleCameraPreset: () => {
        const name = this.engine.cycleCameraPreset();
        this.hud.pushToast(`📷 已切換視角：${name}`, '#80edff');
        return name;
      },
    });

    this.lobbyUI = new LobbyWaitingUI(uiLayer, allClasses, {
      onSwitchClass: (def) => {
        this.engine.setAccentLight(def.accentHex);
        // 立即切換角色骨架，並在預設模型與非同步 VRM 載入後分別重算大頭照同步給所有隊友
        this.player.setClass(def, () => {
          if (this.state === 'lobby') {
            const vrmAvatar = this.captureMyPortrait();
            this.mpClient.sendLobbyUpdate({ classId: def.id, avatar: vrmAvatar });
          }
        });
        const avatar = this.captureMyPortrait();
        this.mpClient.sendLobbyUpdate({ classId: def.id, avatar });
      },
      onSwitchDifficulty: (diffId) => {
        this.applyDifficulty(diffId);
        this.mpClient.sendLobbyUpdate({ difficulty: diffId });
      },
      onToggleReady: (ready) => {
        this.mpClient.sendLobbyUpdate({ ready });
      },
      onStartBattle: () => {
        this.mpClient.sendStartBattle();
      },
      onLeaveRoom: () => {
        this.enterSelectMode();
      },
    });

    this.selectUI = new CharacterSelectUI(uiLayer, allClasses, {
      onPreviewClass: (def) => this.previewHero(def),
      onShowcaseOrbit: (dyaw, dpitch) => this.engine.adjustShowcaseOrbit(dyaw, dpitch),
      onShowcaseZoom: (delta) => this.engine.adjustShowcaseZoom(delta),
      onStartSolo: (def, name, diff) => this.startSoloBattle(def, name, diff),
      onContinueSolo: (save) => this.continueSoloBattle(save),
      onClearSoloSave: () => SaveGameService.clear(),
      onStartCoop: (params) => this.startCoopBattle(params),
      onImportModelFile: async (def, file) => {
        const entry = CustomModelStore.setFromFile(def.id, file);
        await this.player.applyExternalModel(entry.url, def.id, entry.isVrm);
      },
      onResetModel: () => {
        this.player.restoreDefaultModel();
      },
      onRefreshLeaderboard: () => LeaderboardService.fetchTop20(),
      onLoadSavedRun: () => SaveGameService.loadLatest(),
    });

    this.bindInputs();
    window.addEventListener('beforeunload', () => {
      if (this.state === 'play' && this.playMode === 'solo' && this.player.alive) {
        this.saveCurrentSoloRun(true);
      }
    });

    this.enterSelectMode();
    void this.initPersistedModels();
    requestAnimationFrame(this.loop);
  }

  private async initPersistedModels(): Promise<void> {
    await CustomModelStore.initFromIndexedDB();
    if (this.state === 'select' && this.player.classDef) {
      this.player.setClass(this.player.classDef);
      await this.selectUI.refreshHomeData();
    }
  }

  private saveCurrentSoloRun(syncToServer = true): void {
    if (this.playMode !== 'solo' || this.state !== 'play' || !this.player.alive) return;
    const data: SoloSaveData = {
      classId: this.player.classDef.id,
      className: this.player.classDef.name,
      playerName: this.playerName,
      difficulty: this.difficulty.id,
      stage: this.enemies.stage,
      stageSeed: this.map.currentStageSeed,
      stageKills: this.enemies.stageKills,
      stageQuota: this.enemies.stageQuota,
      kills: this.myKills,
      maxCombo: this.maxCombo,
      comboCount: this.comboCount,
      destroyedBuildings: this.map.destroyedBuildingsCount,
      player: {
        hp: this.player.hp,
        level: this.player.level,
        xp: this.player.xp,
        xpToNext: this.player.xpToNext,
        stats: { ...this.player.stats },
        selectedSkillIndex: this.player.selectedSkillIndex,
        x: this.player.position.x,
        z: this.player.position.z,
      },
      savedAt: Date.now(),
    };
    SaveGameService.save(data, syncToServer);
  }

  private bindInputs(): void {
    this.input.onSelectSkill = (slotIndex, immediateCast) => {
      if (this.state !== 'play') return;
      this.audio.unlock();
      this.player.selectSkill(slotIndex);
      if (immediateCast) {
        this.castPlayerSkill(slotIndex, false);
      }
    };

    this.input.onCycleSkill = (delta) => {
      if (this.state !== 'play') return;
      this.player.cycleSkill(delta);
    };

    this.input.onRightClick = () => {
      if (this.state !== 'play') return;
      this.audio.unlock();
      this.castPlayerSkill(this.player.selectedSkillIndex, false);
    };

    this.input.onDashPressed = () => {
      if (this.state !== 'play') return;
      this.audio.unlock();
      this.input.getMoveVector(this.moveVec, this.engine.getCameraYaw());
      this.player.tryDash(this.moveVec, (pos, yaw) => {
        this.audio.playDash();
        this.vfx.spawnAfterimage(pos, yaw, this.player.classDef.accentHex);
        this.vfx.spawnShockwave({
          position: pos,
          maxRadius: 2.8,
          color: this.player.classDef.accentHex,
          duration: 0.25,
        });
      });
    };

    this.input.onCameraZoom = (delta) => {
      if (this.state !== 'play') return;
      this.engine.adjustZoom(delta);
    };

    this.input.onCameraOrbit = (deltaYaw, deltaPitch) => {
      if (this.state !== 'play') return;
      this.engine.adjustOrbit(deltaYaw, deltaPitch);
    };

    this.input.onCycleCameraPreset = () => {
      if (this.state !== 'play') return;
      const name = this.engine.cycleCameraPreset();
      this.hud.setCameraPresetLabel(name);
      this.hud.pushToast(`📷 已切換視角：${name}`, '#80edff');
    };
  }

  private castPlayerSkill(slotIndex: number, fallbackToBasic: boolean): void {
    const firedSlot = this.player.tryCastSkill(
      slotIndex,
      (step) => this.buildSkillContext(step),
      fallbackToBasic,
    );
    if (firedSlot >= 0 && this.playMode === 'coop') {
      this.mpClient.sendSkillCast(firedSlot, this.player.aimPosition.x, this.player.aimPosition.z);
    }
  }

  private previewHero(def: CharacterClassDefinition): void {
    this.player.setClass(def);
    this.engine.setAccentLight(def.accentHex);
    this.vfx.spawnShockwave({
      position: new THREE.Vector3(0, 0, 0),
      maxRadius: 4.5,
      color: def.accentHex,
      duration: 0.55,
    });
    this.vfx.spawnBurst({
      position: new THREE.Vector3(0, 1.0, 0),
      color: def.accentHex,
      count: 24,
      speed: 7,
      upward: 5.5,
      size: 0.8,
      life: 0.65,
    });
  }

  private enterSelectMode(): void {
    this.mpClient.disconnect();
    this.remotePlayers.clear();

    this.state = 'select';
    this.engine.mode = 'select';
    this.input.enabled = false;
    this.input.clear();
    this.scheduledActions.length = 0;

    this.enemies.remoteSyncMode = false;
    this.enemies.reset();
    this.loot.clearAll();
    this.projectiles.clearAll();
    this.vfx.clearAll();
    this.damageNumbers.clear();

    this.map.generateStage(1, 1001);
    this.player.setAimReticleVisible(false);
    this.skillIndicator.setVisible(false);
    this.lobbyUI.hide();
    this.hud.hide();
    this.selectUI.show();
  }

  private prepareBattleCommon(def: CharacterClassDefinition, name: string, mode: 'solo' | 'coop', roomId?: string): void {
    this.audio.unlock();
    this.playMode = mode;
    this.playerName = name;
    this.state = 'play';
    this.engine.mode = 'play';
    this.input.enabled = true;
    this.input.clear();
    this.scheduledActions.length = 0;

    this.myKills = 0;
    this.comboCount = 0;
    this.maxCombo = 0;
    this.comboResetTimer = 0;

    this.vfx.clearAll();
    this.projectiles.clearAll();
    this.loot.clearAll();
    this.remotePlayers.clear();
    this.damageNumbers.clear();
    this.enemies.reset();
    this.enemies.remoteSyncMode = mode === 'coop';

    this.player.setClass(def);
    this.player.setAimReticleVisible(true);
    this.skillIndicator.setVisible(true);
    this.engine.setAccentLight(def.accentHex);

    this.selectUI.hide();
    this.hud.mountForClass(def, roomId);
  }

  private applyDifficulty(diffId: DifficultyId): void {
    this.difficulty = getDifficultyConfig(diffId);
    this.player.setDifficulty(this.difficulty);
    this.enemies.setDifficulty(this.difficulty);
    this.loot.healMultiplier = this.difficulty.healMult;
  }

  private buildBuildingCallbacks(): BuildingDamageCallbacks {
    return {
      onBuildingHit: (b: DestructibleBuilding, dmg: number) => {
        const hitPos = new THREE.Vector3(b.x, Math.min(4.2, b.height * 0.45), b.z);
        this.damageNumbers.spawnDamage(hitPos, dmg, false);
        this.audio.playHit(false);
        this.vfx.spawnBurst({
          position: hitPos,
          color: 0xffb703,
          count: 5,
          speed: 7,
          upward: 4,
          size: 0.65,
          life: 0.3,
        });
      },
      onBuildingDestroyed: (b: DestructibleBuilding) => {
        const center = new THREE.Vector3(b.x, 1.5, b.z);
        const groundCenter = new THREE.Vector3(b.x, 0.1, b.z);

        this.audio.playBuildingCollapse();
        this.engine.addScreenShake(0.75);

        // 巨型建築崩塌塵爆、熔岩震波與閃光！
        this.vfx.spawnFlashLight(center, 0xff9f1c, 16, 28, 0.65);
        this.vfx.spawnShockwave({
          position: groundCenter,
          maxRadius: 13.5,
          color: 0xff9f1c,
          duration: 0.55,
        });
        this.vfx.spawnGroundDecal({
          position: groundCenter,
          radius: Math.max(b.halfW, b.halfD) * 1.45,
          mode: 'molten',
          hotColor: 0xffe082,
          coolColor: 0xff5a1f,
          duration: 3.4,
        });
        this.vfx.spawnBurst({
          position: new THREE.Vector3(b.x, b.height * 0.4, b.z),
          color: 0xff9f1c,
          count: 48,
          speed: 16,
          upward: 11,
          size: 1.55,
          life: 0.85,
          spread: Math.max(b.halfW, b.halfD),
        });

        // 建築崩塌壓殺周圍 13m 內所有敵潮！
        const crushRadius = 13.0;
        const crushDamage = this.player.stats.attack * 4.5 + this.enemies.stage * 45;
        const victims = this.enemies.queryRadius(b.x, b.z, crushRadius);
        for (const enemy of victims) {
          const kDir = new THREE.Vector3(enemy.x - b.x, 0, enemy.z - b.z).normalize();
          this.dealDamageToEnemy(enemy, crushDamage, 1.0, 1.5, kDir, 14);
        }

        // 拆樓必定爆出隱藏強化寶藏！
        this.loot.spawnBuildingTreasure(b.x, b.z, this.enemies.stage);
        this.damageNumbers.spawnLabel(
          new THREE.Vector3(b.x, 3.6, b.z),
          victims.length > 0 ? `💥 建築崩塌！壓碎 ${victims.length} 敵！` : '💥 建築崩塌！寶藏現身！',
          '#ffd166',
          24,
        );
        this.hud.pushToast(
          `🏚️ 摧毀城樓！壓擊 ${victims.length} 隻敵人並爆出隱藏寶藏！`,
          '#ff9f1c',
        );
      },
    };
  }

  private startSoloBattle(def: CharacterClassDefinition, name: string, diffId: DifficultyId): void {
    this.mpClient.disconnect();
    SaveGameService.clear();
    this.map.destroyedBuildingsCount = 0;
    const initialSeed = Math.floor(Date.now() % 900000) + 1000;
    const biome = this.map.generateStage(1, initialSeed);
    this.prepareBattleCommon(def, name, 'solo');
    this.applyDifficulty(diffId);
    this.enemies.startStage(1, this.player.position, this.map);
    this.autoSaveTimer = 3.0;
    this.saveCurrentSoloRun(true);
    this.hud.pushToast(
      `第 1 關【${biome.name}】｜難度：${this.difficulty.name}！已開啟自動存檔！`,
      this.difficulty.colorCss,
    );
  }

  private continueSoloBattle(save: SoloSaveData): void {
    this.mpClient.disconnect();
    const def =
      CharacterRegistry.getAll().find((c) => c.id === save.classId) ??
      CharacterRegistry.getAll()[0];

    const biome = this.map.generateStage(save.stage, save.stageSeed);
    this.map.destroyedBuildingsCount = save.destroyedBuildings || 0;

    this.prepareBattleCommon(def, save.playerName, 'solo');
    this.applyDifficulty(save.difficulty);

    // 完整還原英雄等級、生命、強化屬性與位置
    this.player.stats = { ...save.player.stats };
    this.player.hp = Math.max(1, Math.min(this.player.stats.maxHp, save.player.hp));
    this.player.level = Math.max(1, save.player.level);
    this.player.xp = Math.max(0, save.player.xp);
    this.player.xpToNext = Math.max(30, save.player.xpToNext);
    this.player.selectedSkillIndex = save.player.selectedSkillIndex || 0;
    this.player.position.set(save.player.x || 0, 0, save.player.z || 0);
    this.map.resolvePosition(this.player.position, 0.7);
    this.player.rig.root.position.copy(this.player.position);

    this.myKills = save.kills || 0;
    this.maxCombo = save.maxCombo || 0;
    this.comboCount = save.comboCount || 0;
    if (this.comboCount > 0) {
      this.comboResetTimer = 3.2;
    }

    // 還原關卡進度與敵潮
    this.enemies.startStage(save.stage, this.player.position, this.map);
    this.enemies.totalKills = this.myKills;
    this.enemies.stageKills = Math.min(save.stageKills || 0, Math.max(0, this.enemies.stageQuota - 1));
    this.autoSaveTimer = 4.0;

    this.hud.pushToast(
      `▶ 已讀取存檔！繼續第 ${save.stage} 關【${biome.name}】（LV.${this.player.level}・${this.myKills} 殺）`,
      '#38e54d',
    );
  }

  /** 即時離屏運算目前角色（含已匯入 .vrm）的 3D 頭部畫像 */
  private captureMyPortrait(): string {
    return this.portraitRenderer.captureHeadPortrait(
      this.engine.renderer,
      this.player.rig,
      this.player.classDef.accentHex,
    );
  }

  private async startCoopBattle(params: {
    def: CharacterClassDefinition;
    playerName: string;
    difficulty: DifficultyId;
    roomId: string;
    createNew: boolean;
  }): Promise<void> {
    this.playMode = 'coop';
    this.playerName = params.playerName;
    this.map.destroyedBuildingsCount = 0;
    this.applyDifficulty(params.difficulty);

    // 運算當前角色（若已匯入 .vrm 則直接對準 VRM 真實頭部骨骼拍攝！）的大頭照頭像
    const avatar = this.captureMyPortrait();

    const joined = await this.mpClient.connectAndJoin({
      playerName: params.playerName,
      classId: params.def.id,
      difficulty: params.difficulty,
      avatar,
      roomId: params.roomId,
      createNew: params.createNew,
    });

    if (joined.status === 'lobby') {
      // 建房或加入等候中房間 → 進入專屬多人等候室，等待房主按下「進入戰役」！
      this.state = 'lobby';
      this.engine.mode = 'select';
      this.input.enabled = false;
      this.selectUI.hide();
      this.hud.hide();
      this.lobbyUI.show(joined.playerId, params.def.id, {
        roomId: joined.roomId,
        hostId: joined.hostId,
        difficulty: joined.difficulty,
        players: joined.players,
      });
    } else {
      // 若加入的是已經開打的房間 → 直接空降加入戰局
      this.lobbyUI.hide();
      this.prepareBattleCommon(params.def, params.playerName, 'coop', joined.roomId);
      this.applyDifficulty(joined.difficulty);
      this.hud.pushToast(
        `🌐 已中途空降多人房間【${joined.roomId}】（${this.difficulty.name}）！`,
        '#52e5ff',
      );
    }
  }

  private onBossWarning(bossName: string, stage: number): void {
    this.audio.playThunder();
    this.engine.addScreenShake(0.7);
    this.hud.pushToast(`⚠️ 第 ${stage} 關領域首領【${bossName}】降臨！擊倒即可通關！`, '#ff2e63');
  }

  private showBossTelegraph(pos: THREE.Vector3, radius: number): void {
    this.vfx.spawnMagicCircle({
      position: pos,
      radius,
      color: 0xff1e56,
      secondaryColor: 0xffbe0b,
      duration: 1.25,
    });
  }

  private executeBossSlam(pos: THREE.Vector3, radius: number, damage: number): void {
    this.audio.playExplosion();
    this.engine.addScreenShake(0.65);
    this.vfx.spawnFlashLight(pos, 0xff1e56, 16, 26, 0.55);
    this.vfx.spawnGroundDecal({
      position: pos,
      radius,
      mode: 'molten',
      hotColor: 0xffd166,
      coolColor: 0xff1e56,
      duration: 2.8,
    });
    // LinearAbilityExtThreeJS — Boss 震地同時從地底伸出虛空暗紫觸手！
    this.vfx.spawnKrakenTendrils({
      center: pos,
      radius: radius * 0.78,
      count: 10,
      baseColor: 0x5a189a,
      tipColor: 0xff2e63,
      duration: 1.9,
    });
    this.vfx.spawnShockwave({
      position: pos,
      maxRadius: radius,
      color: 0xff1e56,
      duration: 0.45,
    });
    this.vfx.spawnBurst({
      position: new THREE.Vector3(pos.x, 0.8, pos.z),
      color: 0xff4d6d,
      count: 34,
      speed: 14,
      upward: 7,
      size: 1.2,
      life: 0.55,
    });

    const dx = this.player.position.x - pos.x;
    const dz = this.player.position.z - pos.z;
    if (dx * dx + dz * dz <= radius * radius) {
      this.handlePlayerHurt(damage);
    }

    // 關卡 Boss 震地重擊也會直接砸毀身邊的建築物！
    this.map.damageBuildingsInRadius(pos.x, pos.z, radius * 1.1, damage * 2.5, this.buildBuildingCallbacks());
  }

  private handleStageAdvance(nextStage: number, seed: number, isCoop: boolean): void {
    this.audio.playLevelUp();
    this.projectiles.clearAll();
    const biome = this.map.generateStage(nextStage, seed);
    this.player.reviveAtCenter(0.7);

    if (!isCoop) {
      this.enemies.startStage(nextStage, this.player.position, this.map);
      this.saveCurrentSoloRun(true);
    }

    this.vfx.spawnMagicCircle({
      position: this.player.position,
      radius: 7.5,
      color: biome.altarPrimary,
      secondaryColor: biome.altarSecondary,
      duration: 1.4,
    });
    this.hud.pushToast(`🌀 進入第 ${nextStage} 關【${biome.name}】！敵人與 Boss 屬性大幅增強！`, '#ffd166');
  }

  private spawnKillCelebration(
    x: number,
    z: number,
    arch: EnemyEntity['archetype'],
    stage: number,
  ): void {
    const pos = new THREE.Vector3(x, 0.9, z);
    const color = arch === 'boss' ? 0xff1e56 : arch === 'elite' ? 0xffbe0b : 0xb565ff;
    this.vfx.spawnBurst({
      position: pos,
      color,
      count: arch === 'boss' ? 65 : arch === 'elite' ? 34 : 13,
      speed: arch === 'boss' ? 18 : arch === 'elite' ? 13 : 9,
      upward: arch === 'boss' ? 10 : 6,
      size: arch === 'boss' ? 1.65 : arch === 'elite' ? 1.25 : 0.85,
      life: arch === 'boss' ? 0.85 : 0.52,
    });

    if (arch === 'boss') {
      this.audio.playExplosion();
      this.audio.playLevelUp();
      this.engine.addScreenShake(0.95);
      this.vfx.spawnShockwave({
        position: new THREE.Vector3(x, 0.2, z),
        maxRadius: 14,
        color: 0xffd166,
        duration: 0.65,
      });
      this.hud.pushToast(`👑 第 ${stage} 關 Boss 已擊破！快吸取滿地強化寶石！`, '#ffd166');
    } else if (arch === 'elite') {
      this.audio.playExplosion();
      this.engine.addScreenShake(0.55);
      this.vfx.spawnShockwave({
        position: new THREE.Vector3(x, 0.2, z),
        maxRadius: 7.5,
        color: 0xffd166,
        duration: 0.45,
      });
      this.hud.pushToast('🔥 擊殺菁英強敵！爆出大量強化寶石！', '#ffd166');
    }

    this.loot.spawnFromEnemyKill(x, z, arch, stage);
  }

  private buildSkillContext(comboStep: number): SkillContext {
    return {
      playerPos: this.player.position.clone(),
      aimPos: this.player.aimPosition.clone(),
      aimDir: this.player.aimDir.clone(),
      playerYaw: this.player.yaw,
      stats: this.player.stats,
      comboStep,
      vfx: this.vfx,
      projectiles: this.projectiles,
      audio: this.audio,
      addScreenShake: (amount) => this.engine.addScreenShake(amount),
      teleportPlayer: (target) => this.player.teleportTo(target, this.map),
      getPlayerPos: () => this.player.position.clone(),
      scheduleAction: (delaySec, fn) => {
        this.scheduledActions.push({ remaining: delaySec, fn });
      },
      queryEnemiesInRadius: (x, z, r) => {
        this.map.damageBuildingsInRadius(
          x,
          z,
          r,
          this.player.stats.attack * 1.55,
          this.buildBuildingCallbacks(),
        );
        return this.enemies.queryRadius(x, z, r);
      },
      queryEnemiesInCone: (ox, oz, dx, dz, r, halfAngle) => {
        this.map.damageBuildingsInCone(
          ox,
          oz,
          dx,
          dz,
          r + 0.8,
          halfAngle,
          this.player.stats.attack * 1.35,
          this.buildBuildingCallbacks(),
        );
        return this.enemies.queryCone(ox, oz, dx, dz, r, halfAngle);
      },
      queryEnemiesInLine: (sx, sz, dx, dz, len, hw) => {
        this.map.damageBuildingsInLine(
          sx,
          sz,
          dx,
          dz,
          len,
          hw,
          this.player.stats.attack * 2.8,
          this.buildBuildingCallbacks(),
        );
        return this.enemies.queryLine(sx, sz, dx, dz, len, hw);
      },
      findNearestEnemy: (x, z, maxR) => this.enemies.findNearest(x, z, maxR),
      damageEnemy: (enemy, rawDamage, options) => {
        const critChance = options?.forceCrit
          ? 1.0
          : Math.min(1, this.player.stats.critChance + (options?.bonusCritChance ?? 0));
        this.dealDamageToEnemy(
          enemy,
          rawDamage,
          critChance,
          this.player.stats.critMultiplier,
          options?.knockDir,
          options?.knockForce ?? 6,
        );
      },
    };
  }

  private dealDamageToEnemy(
    enemy: EnemyEntity,
    rawDamage: number,
    critChance: number,
    critMult: number,
    knockDir?: THREE.Vector3,
    knockForce = 6,
  ): void {
    if (!enemy.alive || rawDamage <= 0) return;

    const isCrit = Math.random() < critChance;
    const variance = 0.92 + Math.random() * 0.16;
    const finalDamage = rawDamage * variance * (isCrit ? critMult : 1);

    const enemyPos = new THREE.Vector3(enemy.x, enemy.archetype === 'boss' ? 2.4 : 0.8, enemy.z);
    const killed = this.enemies.applyDamage(enemy, finalDamage, knockDir, knockForce);

    if (this.playMode === 'coop') {
      this.mpClient.queueEnemyHit({
        enemyId: enemy.id,
        damage: Math.round(finalDamage),
        knockX: knockDir ? +(knockDir.x * knockForce).toFixed(2) : 0,
        knockZ: knockDir ? +(knockDir.z * knockForce).toFixed(2) : 0,
      });
    }

    this.damageNumbers.spawnDamage(enemyPos, finalDamage, isCrit);
    this.audio.playHit(isCrit);

    this.comboCount += 1;
    this.maxCombo = Math.max(this.maxCombo, this.comboCount);
    // 高連擊壓力機制（20,000 連擊刻度）：連擊越高，斷連倒數越緊迫（3.2s -> 1.85s）
    this.comboMaxWindow =
      this.comboCount >= 20000
        ? 1.85
        : this.comboCount >= 12000
          ? 2.05
          : this.comboCount >= 6000
            ? 2.3
            : this.comboCount >= 2500
              ? 2.55
              : this.comboCount >= 800
                ? 2.8
                : this.comboCount >= 200
                  ? 3.0
                  : 3.2;
    this.comboResetTimer = this.comboMaxWindow;

    if (killed && this.playMode === 'solo') {
      this.myKills = this.enemies.totalKills;
      this.spawnKillCelebration(enemy.x, enemy.z, enemy.archetype, this.enemies.stage);
    }
  }

  private handlePlayerHurt(dmg: number): void {
    if (this.state !== 'play') return;
    const hurt = this.player.takeDamage(dmg);
    if (!hurt) return;

    this.engine.addScreenShake(0.32);
    this.damageNumbers.spawnLabel(this.player.position, `-${dmg}`, '#ff4d6d', 22);

    if (!this.player.alive) {
      if (this.playMode === 'solo') {
        this.triggerGameOver(this.myKills, this.enemies.stage);
      } else {
        this.hud.pushToast('💀 你已倒地！等待隊友擊倒 Boss 過關即可復活！', '#ffbe0b');
      }
    }
  }

  private triggerGameOver(kills: number, stage: number, isRetreat = false): void {
    if (this.playMode === 'solo') {
      SaveGameService.clear();
    }
    this.state = 'gameover';
    this.input.enabled = false;
    this.input.clear();
    this.hud.showGameOver({
      kills,
      stage,
      level: this.player.level,
      maxCombo: this.maxCombo,
      defaultName: this.playerName,
      isRetreat,
    });
  }

  private updateScheduledActions(dt: number): void {
    for (let i = this.scheduledActions.length - 1; i >= 0; i--) {
      const act = this.scheduledActions[i];
      act.remaining -= dt;
      if (act.remaining <= 0) {
        this.scheduledActions.splice(i, 1);
        if (this.state === 'play') {
          act.fn();
        }
      }
    }
  }

  private loop = (now: number): void => {
    const dt = Math.min(0.05, (now - this.lastTimestamp) / 1000);
    this.lastTimestamp = now;
    this.totalTime += dt;

    this.map.update(this.totalTime, dt, (smokePos, collapsing) => {
      this.vfx.spawnBurst({
        position: smokePos,
        color: collapsing ? 0xff9f1c : 0xff5a1f,
        count: collapsing ? 6 : 2,
        speed: collapsing ? 9 : 3,
        upward: collapsing ? 6 : 5,
        size: collapsing ? 1.15 : 0.72,
        life: collapsing ? 0.55 : 0.45,
        gravity: collapsing ? 12 : -2,
        spread: collapsing ? 2.4 : 1.4,
      });
    });

    if (this.state === 'select' || this.state === 'lobby') {
      this.player.updateShowcase(dt);
      this.vfx.update(dt);
      this.engine.updateCamera(dt, this.player.position);
      this.engine.render();
    } else {
      this.input.pollContinuousCamera(dt);
      this.engine.raycastGround(this.input.mouseNDC.x, this.input.mouseNDC.y, this.aimWorld);
      this.input.getMoveVector(this.moveVec, this.engine.getCameraYaw());

      this.player.updatePlay(dt, this.moveVec, this.aimWorld, this.map, (pos, yaw) => {
        this.vfx.spawnAfterimage(pos, yaw, this.player.classDef.accentHex);
      });

      if (this.state === 'play' && this.input.isLeftMouseDown && this.player.alive) {
        this.audio.unlock();
        this.castPlayerSkill(this.player.selectedSkillIndex, true);
      }

      if (this.playMode === 'coop') {
        this.mpClient.tickSend(dt, {
          x: this.player.position.x,
          z: this.player.position.z,
          yaw: this.player.yaw,
          hp: this.player.hp,
          maxHp: this.player.stats.maxHp,
          alive: this.player.alive,
        });
        this.remotePlayers.update(dt);
      }

      this.updateScheduledActions(dt);

      this.projectiles.update(dt, {
        queryNear: (x, z, r) => this.enemies.queryRadius(x, z, r),
        findNearest: (x, z, maxR, exclude) => this.enemies.findNearest(x, z, maxR, exclude),
        damageEnemy: (enemy, rawDmg, critChance, critMult, kDir, kForce) => {
          this.dealDamageToEnemy(enemy, rawDmg, critChance, critMult, kDir, kForce);
        },
        hitBuilding: (x, z, radius, damage, hitBuildingIds) => {
          return (
            this.map.hitBuildingWithProjectile(
              x,
              z,
              radius,
              damage,
              hitBuildingIds,
              this.buildBuildingCallbacks(),
            ) !== null
          );
        },
      });

      this.enemies.update(dt, this.player.position, this.map, {
        onPlayerContactDamage: (contactDmg) => this.handlePlayerHurt(contactDmg),
        onBossSpawned: (boss) => this.onBossWarning(boss.bossName || '領域首領', this.enemies.stage),
        onBossTelegraph: (pos, radius) => this.showBossTelegraph(pos, radius),
        onBossSlam: (pos, radius, dmg) => this.executeBossSlam(pos, radius, dmg),
        onBossDefeated: () => {},
        onStageAdvance: (nextStage, seed) => this.handleStageAdvance(nextStage, seed, false),
      });

      this.loot.update(dt, this.player, (pickup) => {
        if (pickup.type !== 'xp') {
          this.audio.playLoot();
          this.damageNumbers.spawnLabel(this.player.position, pickup.label, pickup.colorCss, 19);
          this.hud.pushToast(`獲得 ${pickup.label}`, pickup.colorCss);
        }
        if (pickup.leveledUp) {
          this.audio.playLevelUp();
          this.vfx.spawnMagicCircle({
            position: this.player.position,
            radius: 4.8,
            color: 0xffd166,
            secondaryColor: 0xffffff,
            duration: 1.0,
          });
          this.vfx.spawnBurst({
            position: this.player.position.clone().add(new THREE.Vector3(0, 1.2, 0)),
            color: 0xffd166,
            count: 32,
            speed: 10,
            upward: 8,
            size: 1.0,
            life: 0.7,
          });
          this.damageNumbers.spawnLabel(
            this.player.position,
            `LEVEL UP! LV.${this.player.level}`,
            '#ffd166',
            26,
          );
          this.hud.pushToast(`✨ 升至 LV.${this.player.level}！全屬性與生命大幅提升！`, '#ffd166');
          if (this.playMode === 'solo') {
            this.saveCurrentSoloRun(true);
          }
        }
      });

      // 單人模式每 5 秒背景自動存檔
      if (this.state === 'play' && this.playMode === 'solo' && this.player.alive) {
        this.autoSaveTimer -= dt;
        if (this.autoSaveTimer <= 0) {
          this.autoSaveTimer = 5.0;
          this.saveCurrentSoloRun(true);
        }
      }

      // 過關換圖傳送期間自動凍結倒數，避免跨關衝 20,000 連擊時無辜斷連
      if (this.comboResetTimer > 0 && this.enemies.stagePhase !== 'clearing') {
        this.comboResetTimer -= dt;
        if (this.comboResetTimer <= 0) {
          this.comboCount = 0;
        }
      }

      this.vfx.update(dt);

      const selectedSkill = this.player.classDef.skills[this.player.selectedSkillIndex];
      this.skillIndicator.setVisible(this.state === 'play' && this.player.alive);
      this.skillIndicator.update(
        this.totalTime,
        selectedSkill,
        this.player.position,
        this.player.aimPosition,
        this.player.aimDir,
        this.player.yaw,
      );

      // 若在多人模式倒地觀戰，攝影機自動切換跟隨存活隊友
      let camFocus = this.player.position;
      if (!this.player.alive && this.playMode === 'coop') {
        for (const peer of this.remotePlayers.peers.values()) {
          if (peer.alive) {
            camFocus = peer.pos;
            break;
          }
        }
      }

      this.engine.updateCamera(dt, camFocus);
      this.engine.render();
      this.damageNumbers.updateAndRender(dt, this.engine.camera);
      this.hud.update({
        player: this.player,
        enemies: this.enemies,
        loot: this.loot,
        remotePlayers: this.remotePlayers,
        map: this.map,
        biomeName: this.map.currentBiome.name,
        difficulty: this.difficulty,
        myKills: this.myKills,
        combo: this.comboCount,
        comboTimerRatio: Math.max(0, this.comboResetTimer / this.comboMaxWindow),
        isCoop: this.playMode === 'coop',
        roomId: this.mpClient.roomId,
        myName: this.playerName,
      });
    }

    requestAnimationFrame(this.loop);
  };
}

new ValkyrieHordeGame();
