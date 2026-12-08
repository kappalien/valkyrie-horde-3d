import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DATA_DIR = path.join(__dirname, 'data');
const LEADERBOARD_FILE = path.join(DATA_DIR, 'leaderboard.json');
const SOLO_SAVE_FILE = path.join(DATA_DIR, 'solo-save.json');

const PORT = Number(process.env.PORT || 3001);
const MAP_RADIUS = 106;
const MAX_ENEMIES = 260;

// ===== 排行榜持久化 =====
fs.mkdirSync(DATA_DIR, { recursive: true });

function loadLeaderboard() {
  try {
    if (!fs.existsSync(LEADERBOARD_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(LEADERBOARD_FILE, 'utf8'));
    return Array.isArray(parsed) ? sortLeaderboard(parsed) : [];
  } catch {
    return [];
  }
}

function sortLeaderboard(list) {
  return list.sort((a, b) => {
    if (b.kills !== a.kills) return b.kills - a.kills;
    if (b.stage !== a.stage) return b.stage - a.stage;
    return b.maxCombo - a.maxCombo;
  });
}

let leaderboard = loadLeaderboard();

function saveLeaderboard() {
  try {
    fs.writeFileSync(LEADERBOARD_FILE, JSON.stringify(leaderboard.slice(0, 500), null, 2), 'utf8');
  } catch (err) {
    console.error('[Leaderboard] 寫入失敗:', err);
  }
}

function loadSoloSave() {
  try {
    if (!fs.existsSync(SOLO_SAVE_FILE)) return null;
    return JSON.parse(fs.readFileSync(SOLO_SAVE_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function writeSoloSave(data) {
  try {
    if (!data) {
      if (fs.existsSync(SOLO_SAVE_FILE)) fs.unlinkSync(SOLO_SAVE_FILE);
      return;
    }
    fs.writeFileSync(SOLO_SAVE_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('[SoloSave] 寫入失敗:', err);
  }
}

let soloSaveCache = loadSoloSave();

// ===== 敵人與 Boss 數值定義 =====
const ARCHETYPES = {
  swarmer: { hp: 46, speed: 5.5, damage: 10, radius: 0.72, scale: 0.92 },
  stalker: { hp: 38, speed: 7.4, damage: 12, radius: 0.65, scale: 0.82 },
  bruiser: { hp: 118, speed: 4.1, damage: 18, radius: 1.05, scale: 1.38 },
  elite: { hp: 380, speed: 4.5, damage: 24, radius: 1.5, scale: 2.0 },
  boss: { hp: 960, speed: 4.7, damage: 26, radius: 2.35, scale: 1.0 },
};

const DIFF_CONFIG = {
  normal: { hp: 1.0, dmg: 1.0, spd: 1.0, density: 1.0, bossCd: 1.0 },
  hard: { hp: 1.55, dmg: 2.2, spd: 1.15, density: 1.18, bossCd: 0.84 },
  nightmare: { hp: 2.3, dmg: 3.6, spd: 1.28, density: 1.35, bossCd: 0.72 },
  inferno: { hp: 3.3, dmg: 5.2, spd: 1.4, density: 1.5, bossCd: 0.6 },
};

const BOSS_TITLES = [
  '深淵魔將',
  '熔核毀滅者',
  '極霜暴君',
  '虛空吞噬者',
  '翠影災厄王',
  '星辰審判者',
  '煉獄魔神',
];

function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

class GameRoom {
  constructor(roomId, difficulty = 'normal') {
    this.roomId = roomId;
    this.status = 'lobby'; // 'lobby' | 'playing'
    this.hostId = '';
    this.difficulty = DIFF_CONFIG[difficulty] ? difficulty : 'normal';
    this.diffCfg = DIFF_CONFIG[this.difficulty];
    this.players = new Map(); // playerId -> state
    this.stage = 1;
    this.stageSeed = Math.floor(Math.random() * 900000) + 1000;
    this.stageKills = 0;
    this.stageQuota = 28;
    this.stagePhase = 'horde'; // 'horde' | 'boss' | 'clearing'
    this.transitionTimer = 0;
    this.spawnTimer = 0;
    this.eliteTimer = 18;
    this.bossSkillTimer = 4.0;
    this.bossTelegraphTimer = 0;
    this.bossTelegraph = { x: 0, z: 0, radius: 8.5 };
    this.wiped = false;

    this.enemies = Array.from({ length: MAX_ENEMIES }, (_, id) => ({
      id,
      alive: false,
      arch: 'swarmer',
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      hp: 0,
      maxHp: 1,
      speed: 5,
      dmg: 10,
      radius: 0.72,
      scale: 1,
      bossName: undefined,
    }));
  }

  getActiveEnemyCount() {
    let n = 0;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (this.enemies[i].alive) n++;
    }
    return n;
  }

  getActiveBoss() {
    for (let i = 0; i < MAX_ENEMIES; i++) {
      const e = this.enemies[i];
      if (e.alive && e.arch === 'boss') return e;
    }
    return null;
  }

  broadcast(msg, excludePlayerId = null) {
    const raw = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (p.id === excludePlayerId) continue;
      if (p.ws.readyState === WebSocket.OPEN) {
        p.ws.send(raw);
      }
    }
  }

  getLobbyPlayersDTO() {
    const out = [];
    for (const p of this.players.values()) {
      out.push({
        id: p.id,
        name: p.name,
        classId: p.classId,
        avatar: p.avatar,
        ready: p.ready,
        isHost: p.id === this.hostId,
      });
    }
    return out;
  }

  broadcastLobbyState() {
    this.broadcast({
      type: 'lobby_state',
      roomId: this.roomId,
      hostId: this.hostId,
      status: this.status,
      difficulty: this.difficulty,
      players: this.getLobbyPlayersDTO(),
    });
  }

  setDifficulty(difficulty) {
    if (!DIFF_CONFIG[difficulty]) return;
    this.difficulty = difficulty;
    this.diffCfg = DIFF_CONFIG[difficulty];
  }

  startBattle() {
    if (this.status === 'playing') return;
    this.status = 'playing';
    this.stage = 1;
    this.stageSeed = Math.floor(Math.random() * 900000) + 1000;
    this.stageKills = 0;
    this.stageQuota = 26 + Math.max(0, this.players.size - 1) * 6;
    this.stagePhase = 'horde';
    this.wiped = false;

    for (let i = 0; i < MAX_ENEMIES; i++) {
      this.enemies[i].alive = false;
    }
    for (const p of this.players.values()) {
      p.alive = true;
      p.kills = 0;
      p.x = (Math.random() - 0.5) * 4;
      p.z = (Math.random() - 0.5) * 4;
    }

    this.spawnInitialHorde();
    this.broadcast({
      type: 'battle_started',
      roomId: this.roomId,
      stage: this.stage,
      stageSeed: this.stageSeed,
      difficulty: this.difficulty,
    });
  }

  addPlayer(ws, playerId, name, classId, avatar = '') {
    const cleanAvatar =
      typeof avatar === 'string' && avatar.startsWith('data:image/') && avatar.length < 65000
        ? avatar
        : '';
    const player = {
      id: playerId,
      ws,
      name: String(name || '戰姬').trim().slice(0, 14) || '戰姬',
      classId: String(classId || 'mage'),
      avatar: cleanAvatar,
      ready: false,
      x: (Math.random() - 0.5) * 4,
      z: (Math.random() - 0.5) * 4,
      yaw: 0,
      hp: 220,
      maxHp: 220,
      alive: true,
      kills: 0,
    };
    this.players.set(playerId, player);
    if (!this.hostId) {
      this.hostId = playerId;
      player.ready = true;
    }
    if (this.status === 'playing' && this.getActiveEnemyCount() === 0 && this.stagePhase === 'horde') {
      this.spawnInitialHorde();
    }
    return player;
  }

  removePlayer(playerId) {
    this.players.delete(playerId);
    if (this.hostId === playerId) {
      const next = this.players.keys().next();
      this.hostId = next.done ? '' : next.value;
      if (this.hostId) {
        const newHost = this.players.get(this.hostId);
        if (newHost) newHost.ready = true;
      }
    }
  }

  getAlivePlayers() {
    const out = [];
    for (const p of this.players.values()) {
      if (p.alive) out.push(p);
    }
    return out;
  }

  spawnInitialHorde() {
    const playerCount = Math.max(1, this.players.size);
    const count = Math.min(75, 34 + this.stage * 5 + playerCount * 6);
    for (let i = 0; i < count; i++) {
      const arch = i % 6 === 0 ? 'bruiser' : i % 3 === 0 ? 'stalker' : 'swarmer';
      this.spawnOne(arch, 18, 38);
    }
  }

  spawnOne(arch, minDist = 24, maxDist = 42) {
    let slot = null;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (!this.enemies[i].alive) {
        slot = this.enemies[i];
        break;
      }
    }
    if (!slot) return null;

    const alive = this.getAlivePlayers();
    const anchor = alive.length > 0 ? alive[Math.floor(Math.random() * alive.length)] : { x: 0, z: 0 };
    const cfg = ARCHETYPES[arch];
    const playerScale = 1 + Math.max(0, this.players.size - 1) * 0.45;
    const hpGrowth =
      arch === 'boss'
        ? Math.pow(1.34, this.stage - 1) * playerScale
        : Math.pow(1.22, this.stage - 1) * (1 + Math.max(0, this.players.size - 1) * 0.15);
    const dmgGrowth = 1 + (this.stage - 1) * (arch === 'boss' ? 0.22 : 0.14);
    const speedGrowth = 1 + Math.min(0.65, (this.stage - 1) * 0.04);

    const angle = Math.random() * Math.PI * 2;
    const dist = minDist + Math.random() * (maxDist - minDist);
    let x = anchor.x + Math.cos(angle) * dist;
    let z = anchor.z + Math.sin(angle) * dist;
    const r = Math.hypot(x, z);
    if (r > MAP_RADIUS - 3) {
      x = (x / r) * (MAP_RADIUS - 3);
      z = (z / r) * (MAP_RADIUS - 3);
    }

    slot.alive = true;
    slot.arch = arch;
    slot.x = x;
    slot.z = z;
    slot.vx = 0;
    slot.vz = 0;
    slot.maxHp = Math.round(cfg.hp * hpGrowth * this.diffCfg.hp);
    slot.hp = slot.maxHp;
    slot.speed = cfg.speed * speedGrowth * this.diffCfg.spd;
    slot.dmg = Math.round(cfg.damage * dmgGrowth * this.diffCfg.dmg);
    slot.radius = arch === 'boss' ? Math.min(3.4, cfg.radius + (this.stage - 1) * 0.06) : cfg.radius;
    slot.scale = arch === 'boss' ? Math.min(1.65, 1 + (this.stage - 1) * 0.04) : cfg.scale;
    slot.bossName =
      arch === 'boss'
        ? `${BOSS_TITLES[(this.stage - 1) % BOSS_TITLES.length]} Lv.${this.stage}`
        : undefined;

    return slot;
  }

  handleHits(playerId, hits) {
    if (!Array.isArray(hits)) return;
    const attacker = this.players.get(playerId);

    for (const h of hits) {
      const id = Number(h.enemyId);
      if (id < 0 || id >= MAX_ENEMIES) continue;
      const e = this.enemies[id];
      if (!e.alive) continue;

      const dmg = Math.max(1, Math.min(50000, Number(h.damage) || 0));
      e.hp -= dmg;

      const resist = e.arch === 'boss' ? 0.08 : e.arch === 'elite' ? 0.25 : 0.8;
      e.vx += (Number(h.knockX) || 0) * resist;
      e.vz += (Number(h.knockZ) || 0) * resist;

      if (e.hp <= 0) {
        e.alive = false;
        if (attacker) attacker.kills += 1;
        if (this.stagePhase === 'horde') {
          this.stageKills += 1;
        }
        this.broadcast({
          type: 'enemy_killed',
          enemyId: e.id,
          arch: e.arch,
          x: +e.x.toFixed(2),
          z: +e.z.toFixed(2),
          killerId: playerId,
          stage: this.stage,
        });

        if (e.arch === 'boss') {
          this.stagePhase = 'clearing';
          this.transitionTimer = 3.5;
        }
      }
    }
  }

  advanceStage() {
    this.stage += 1;
    this.stageSeed = Math.floor(Math.random() * 900000) + this.stage * 7919;
    this.stageKills = 0;
    const playerCount = Math.max(1, this.players.size);
    this.stageQuota = 26 + (this.stage - 1) * 8 + (playerCount - 1) * 6;
    this.stagePhase = 'horde';
    this.bossTelegraphTimer = 0;

    for (let i = 0; i < MAX_ENEMIES; i++) {
      this.enemies[i].alive = false;
    }

    // 進入下一關時復活所有倒地隊友
    for (const p of this.players.values()) {
      p.alive = true;
      p.x = (Math.random() - 0.5) * 5;
      p.z = (Math.random() - 0.5) * 5;
      p.hp = p.maxHp;
    }

    this.broadcast({
      type: 'stage_changed',
      stage: this.stage,
      seed: this.stageSeed,
    });

    this.spawnInitialHorde();
  }

  tick(dt) {
    if (this.players.size === 0 || this.status !== 'playing') return;

    const alivePlayers = this.getAlivePlayers();
    if (alivePlayers.length === 0) {
      if (!this.wiped) {
        this.wiped = true;
        for (const p of this.players.values()) {
          if (p.ws.readyState === WebSocket.OPEN) {
            p.ws.send(
              JSON.stringify({
                type: 'team_wipe',
                stage: this.stage,
                kills: p.kills,
              }),
            );
          }
        }
      }
      return;
    }
    this.wiped = false;

    // 1. 關卡階段控制
    if (this.stagePhase === 'clearing') {
      this.transitionTimer -= dt;
      if (this.transitionTimer <= 0) {
        this.advanceStage();
      }
    } else if (this.stagePhase === 'horde' && this.stageKills >= this.stageQuota) {
      const boss = this.spawnOne('boss', 22, 28);
      if (boss) {
        this.stagePhase = 'boss';
        this.bossSkillTimer = 3.2;
        this.bossTelegraphTimer = 0;
        this.broadcast({
          type: 'boss_spawned',
          bossName: boss.bossName,
          stage: this.stage,
        });
      }
    } else if (this.stagePhase === 'boss') {
      const boss = this.getActiveBoss();
      if (!boss) {
        this.stagePhase = 'clearing';
        this.transitionTimer = 3.5;
      } else if (this.bossTelegraphTimer > 0) {
        this.bossTelegraphTimer -= dt;
        if (this.bossTelegraphTimer <= 0) {
          this.broadcast({
            type: 'boss_slam',
            x: +this.bossTelegraph.x.toFixed(2),
            z: +this.bossTelegraph.z.toFixed(2),
            radius: this.bossTelegraph.radius,
            damage: Math.round(boss.dmg * 1.45),
          });
        }
      } else {
        this.bossSkillTimer -= dt;
        if (this.bossSkillTimer <= 0) {
          this.bossSkillTimer = Math.max(1.8, (5.2 - this.stage * 0.16) * this.diffCfg.bossCd);
          this.bossTelegraphTimer = Math.max(0.75, 1.15 * this.diffCfg.bossCd);
          this.bossTelegraph = {
            x: boss.x,
            z: boss.z,
            radius: Math.min(13, 8.2 + this.stage * 0.25),
          };
          this.broadcast({
            type: 'boss_telegraph',
            x: +boss.x.toFixed(2),
            z: +boss.z.toFixed(2),
            radius: this.bossTelegraph.radius,
          });
        }
      }
    }

    // 2. 動態刷怪
    if (this.stagePhase !== 'clearing') {
      const activeCount = this.getActiveEnemyCount();
      const playerBonus = (alivePlayers.length - 1) * 24;
      const desired =
        this.stagePhase === 'boss'
          ? Math.min(95, 26 + this.stage * 5 + Math.floor(playerBonus * 0.5))
          : Math.min(230, 56 + this.stage * 16 + playerBonus);

      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && activeCount < desired) {
        this.spawnTimer = Math.max(0.32, 0.78 - this.stage * 0.03);
        const batch = Math.min(10, 4 + Math.floor(this.stage * 0.6) + alivePlayers.length);
        for (let b = 0; b < batch; b++) {
          const r = Math.random();
          const arch = r < 0.62 ? 'swarmer' : r < 0.84 ? 'stalker' : 'bruiser';
          this.spawnOne(arch, 25, 44);
        }
      }

      this.eliteTimer -= dt;
      if (this.eliteTimer <= 0 && this.stagePhase === 'horde') {
        this.eliteTimer = Math.max(12, 22 - this.stage * 0.7);
        this.spawnOne('elite', 28, 38);
      }
    }

    // 3. 怪物移動朝向最近存活玩家
    const damp = Math.exp(-8.0 * dt);
    const activeDTOs = [];

    for (let i = 0; i < MAX_ENEMIES; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;

      let target = alivePlayers[0];
      let bestSq = Infinity;
      for (const p of alivePlayers) {
        const dx = p.x - e.x;
        const dz = p.z - e.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestSq) {
          bestSq = dSq;
          target = p;
        }
      }

      const dx = target.x - e.x;
      const dz = target.z - e.z;
      const dist = Math.sqrt(bestSq) || 0.001;

      e.x += ((dx / dist) * e.speed + e.vx) * dt;
      e.z += ((dz / dist) * e.speed + e.vz) * dt;
      e.vx *= damp;
      e.vz *= damp;

      const r = Math.hypot(e.x, e.z);
      if (r > MAP_RADIUS - e.radius) {
        e.x = (e.x / r) * (MAP_RADIUS - e.radius);
        e.z = (e.z / r) * (MAP_RADIUS - e.radius);
      }

      activeDTOs.push({
        id: e.id,
        arch: e.arch,
        x: +e.x.toFixed(2),
        z: +e.z.toFixed(2),
        hp: Math.max(0, Math.round(e.hp)),
        maxHp: e.maxHp,
        scale: e.scale,
        radius: e.radius,
        dmg: e.dmg,
        bossName: e.bossName,
      });
    }

    // 4. 廣播房內權威狀態快照
    const playerDTOs = [];
    for (const p of this.players.values()) {
      playerDTOs.push({
        id: p.id,
        name: p.name,
        classId: p.classId,
        x: +p.x.toFixed(2),
        z: +p.z.toFixed(2),
        yaw: +p.yaw.toFixed(2),
        hp: p.hp,
        maxHp: p.maxHp,
        alive: p.alive,
        kills: p.kills,
      });
    }

    this.broadcast({
      type: 'snapshot',
      stage: this.stage,
      stageSeed: this.stageSeed,
      stageKills: this.stageKills,
      stageQuota: this.stageQuota,
      stagePhase: this.stagePhase,
      players: playerDTOs,
      enemies: activeDTOs,
    });
  }
}

const rooms = new Map();

function findOrCreateRoom(requestedId, createNew, difficulty = 'normal') {
  if (createNew) {
    let code = makeRoomCode();
    while (rooms.has(code)) code = makeRoomCode();
    const room = new GameRoom(code, difficulty);
    rooms.set(code, room);
    return room;
  }

  const normalized = String(requestedId || '').trim().toUpperCase();
  if (normalized) {
    let existing = rooms.get(normalized);
    if (!existing) {
      existing = new GameRoom(normalized, difficulty);
      rooms.set(normalized, existing);
    }
    return existing;
  }

  // 自動配對優先加入「等候中」未滿 8 人的房間，其次才加入戰鬥中未滿房
  for (const r of rooms.values()) {
    if (r.players.size > 0 && r.players.size < 8 && r.status === 'lobby') {
      return r;
    }
  }
  for (const r of rooms.values()) {
    if (r.players.size > 0 && r.players.size < 8 && !r.wiped) {
      return r;
    }
  }

  let code = makeRoomCode();
  while (rooms.has(code)) code = makeRoomCode();
  const room = new GameRoom(code, difficulty);
  rooms.set(code, room);
  return room;
}

// ===== HTTP Server (REST API + 正式版靜態檔) =====
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.vrm': 'application/octet-stream',
  '.vrma': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host}`);

  if (req.method === 'OPTIONS') {
    sendJson(res, 200, { ok: true });
    return;
  }

  // Top 20 排行榜查詢
  if (url.pathname === '/api/leaderboard' && req.method === 'GET') {
    sendJson(res, 200, {
      top20: leaderboard.slice(0, 20),
      total: leaderboard.length,
    });
    return;
  }

  // 排行榜雙向合併同步（自動將前端 localStorage 紀錄去重併入伺服器檔案）
  if (url.pathname === '/api/leaderboard/sync' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 262144) req.destroy();
    });
    req.on('end', () => {
      try {
        const data = JSON.parse(body || '{}');
        const incoming = Array.isArray(data.entries) ? data.entries : [];
        const byId = new Map(leaderboard.map((e) => [e.id, e]));
        let changed = false;

        for (const raw of incoming) {
          if (!raw || typeof raw.id !== 'string' || byId.has(raw.id)) continue;
          const entry = {
            id: raw.id.slice(0, 48),
            name: String(raw.name || '無名戰姬').trim().slice(0, 16) || '無名戰姬',
            classId: String(raw.classId || 'mage'),
            className: String(raw.className || '女性法師').slice(0, 20),
            kills: Math.max(0, Math.round(Number(raw.kills) || 0)),
            stage: Math.max(1, Math.round(Number(raw.stage) || 1)),
            maxCombo: Math.max(0, Math.round(Number(raw.maxCombo) || 0)),
            mode: raw.mode === 'coop' ? 'coop' : 'solo',
            difficulty: DIFF_CONFIG[raw.difficulty] ? raw.difficulty : 'normal',
            timestamp: Number(raw.timestamp) || Date.now(),
          };
          byId.set(entry.id, entry);
          changed = true;
        }

        if (changed) {
          leaderboard = sortLeaderboard(Array.from(byId.values()));
          saveLeaderboard();
        }

        sendJson(res, 200, {
          top20: leaderboard.slice(0, 20),
          total: leaderboard.length,
        });
      } catch {
        sendJson(res, 400, { error: 'Invalid sync payload' });
      }
    });
    return;
  }

  // 單人中途存檔讀寫 API（讓切換 5173 / 3001 埠號也能繼承存檔）
  if (url.pathname === '/api/save' && req.method === 'GET') {
    sendJson(res, 200, { save: soloSaveCache });
    return;
  }

  if (url.pathname === '/api/save' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 65536) req.destroy();
    });
    req.on('end', () => {
      try {
        const data = JSON.parse(body || '{}');
        soloSaveCache = data.save || null;
        writeSoloSave(soloSaveCache);
        sendJson(res, 200, { ok: true });
      } catch {
        sendJson(res, 400, { error: 'Invalid save payload' });
      }
    });
    return;
  }

  // 戰敗提交名稱並即時結算排位
  if (url.pathname === '/api/leaderboard' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 16384) req.destroy();
    });
    req.on('end', () => {
      try {
        const data = JSON.parse(body || '{}');
        const entry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: String(data.name || '無名戰姬').trim().slice(0, 16) || '無名戰姬',
          classId: String(data.classId || 'mage'),
          className: String(data.className || '女性法師').slice(0, 20),
          kills: Math.max(0, Math.round(Number(data.kills) || 0)),
          stage: Math.max(1, Math.round(Number(data.stage) || 1)),
          maxCombo: Math.max(0, Math.round(Number(data.maxCombo) || 0)),
          mode: data.mode === 'coop' ? 'coop' : 'solo',
          difficulty: DIFF_CONFIG[data.difficulty] ? data.difficulty : 'normal',
          timestamp: Date.now(),
        };
        leaderboard.push(entry);
        sortLeaderboard(leaderboard);
        saveLeaderboard();

        const rank = leaderboard.findIndex((x) => x.id === entry.id) + 1;
        sendJson(res, 200, {
          rank,
          total: leaderboard.length,
          inTop20: rank <= 20,
          top20: leaderboard.slice(0, 20),
        });
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON payload' });
      }
    });
    return;
  }

  // 查詢目前線上的公開房間列表
  if (url.pathname === '/api/rooms' && req.method === 'GET') {
    const list = [];
    for (const r of rooms.values()) {
      if (r.players.size > 0) {
        list.push({
          roomId: r.roomId,
          players: r.players.size,
          stage: r.stage,
          phase: r.stagePhase,
        });
      }
    }
    sendJson(res, 200, { rooms: list });
    return;
  }

  // 若已建置 dist/，直接提供靜態前端檔案
  if (fs.existsSync(DIST_DIR)) {
    const safePath = url.pathname === '/' ? '/index.html' : url.pathname;
    const filePath = path.join(DIST_DIR, path.normalize(safePath));
    if (filePath.startsWith(DIST_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
      return;
    }
  }

  sendJson(res, 404, { error: 'Not Found' });
});

// ===== WebSocket 多人房間伺服器 =====
const wss = new WebSocketServer({ server, path: '/ws' });
let nextPlayerSeq = 1;

wss.on('connection', (ws) => {
  const playerId = `P${nextPlayerSeq++}`;
  let currentRoom = null;

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'join') {
        if (currentRoom) {
          currentRoom.removePlayer(playerId);
          if (currentRoom.players.size > 0) currentRoom.broadcastLobbyState();
        }
        currentRoom = findOrCreateRoom(msg.roomId, msg.createNew, msg.difficulty);
        currentRoom.addPlayer(ws, playerId, msg.name, msg.classId, msg.avatar);

        ws.send(
          JSON.stringify({
            type: 'joined',
            playerId,
            roomId: currentRoom.roomId,
            hostId: currentRoom.hostId,
            status: currentRoom.status,
            stage: currentRoom.stage,
            stageSeed: currentRoom.stageSeed,
            difficulty: currentRoom.difficulty,
            players: currentRoom.getLobbyPlayersDTO(),
          }),
        );
        currentRoom.broadcastLobbyState();
      } else if (msg.type === 'lobby_update' && currentRoom && currentRoom.status === 'lobby') {
        const p = currentRoom.players.get(playerId);
        if (p) {
          if (typeof msg.classId === 'string') p.classId = msg.classId;
          if (typeof msg.ready === 'boolean') p.ready = msg.ready;
          if (typeof msg.avatar === 'string' && msg.avatar.startsWith('data:image/') && msg.avatar.length < 65000) {
            p.avatar = msg.avatar;
          }
          if (typeof msg.difficulty === 'string' && playerId === currentRoom.hostId) {
            currentRoom.setDifficulty(msg.difficulty);
          }
          currentRoom.broadcastLobbyState();
        }
      } else if (msg.type === 'start_battle' && currentRoom && currentRoom.status === 'lobby') {
        if (playerId === currentRoom.hostId) {
          currentRoom.startBattle();
        }
      } else if (msg.type === 'state' && currentRoom && currentRoom.status === 'playing') {
        const p = currentRoom.players.get(playerId);
        if (p) {
          p.x = Number(msg.x) || 0;
          p.z = Number(msg.z) || 0;
          p.yaw = Number(msg.yaw) || 0;
          p.hp = Number(msg.hp) || 0;
          p.maxHp = Number(msg.maxHp) || 200;
          p.alive = Boolean(msg.alive);
        }
      } else if (msg.type === 'skill' && currentRoom) {
        currentRoom.broadcast(
          {
            type: 'player_skill',
            playerId,
            slotIndex: Number(msg.slotIndex) || 0,
            aimX: Number(msg.aimX) || 0,
            aimZ: Number(msg.aimZ) || 0,
          },
          playerId,
        );
      } else if (msg.type === 'hits' && currentRoom) {
        currentRoom.handleHits(playerId, msg.hits);
      }
    } catch {
      // 忽略異常訊息
    }
  });

  ws.on('close', () => {
    if (currentRoom) {
      currentRoom.removePlayer(playerId);
      if (currentRoom.players.size === 0) {
        rooms.delete(currentRoom.roomId);
      } else {
        currentRoom.broadcastLobbyState();
      }
      currentRoom = null;
    }
  });
});

// 20Hz 伺服器模擬迴圈
setInterval(() => {
  const dt = 0.05;
  for (const [id, room] of rooms.entries()) {
    if (room.players.size === 0) {
      rooms.delete(id);
      continue;
    }
    room.tick(dt);
  }
}, 50);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Valkyrie Horde Server] 多人連線 & 排行榜伺服器已啟動：http://localhost:${PORT}`);
});
