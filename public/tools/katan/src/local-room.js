// 浏览器内房间内核：从上游 server.js 移植的房间 / 对局 / 机器人逻辑。
// 与上游的差别只有三处：
//   1. 没有 WebSocket —— 状态经 onPush 交给外壳（单机直接进 UI，联机写 Supabase）
//   2. 去掉 Timer.unref()（Node 专属）与断线托管
//   3. 模型 Bot 恒不可用：前端没有密钥，profile.decide 自动回退到规则策略
import { randomId } from './shim-crypto.js';
import { createGame, playerAct, serialize, addLog } from './game/engine.js';
import { ruleBotAction } from './bot.js';
import { nextBot } from './game/bot-scheduling.js';
import { DEFAULT_BOT_DIFFICULTY, getBotProfile } from './bots/profiles.js';
import { MAP_LAYOUTS } from './game/map-layouts.js';

// 空配置 → bot.js:389 判定"模型配置不完整"，所有难度档自动退化为规则 Bot。
const AI_CONFIG = Object.freeze({
  baseUrl: '', apiMode: 'chat', model: '', models: {}, apiKey: '', timeout: 9000,
});

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 去掉易混字符

export function genRoomCode() {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

export function publicRoom(room) {
  return {
    code: room.code,
    mode: room.mode,
    settings: { ...room.settings },
    locked: !!room.password,
    started: !!room.game,
    rosterVersion: room.rosterVersion || 1,
    // 观战者不在 players 里，用座位号判定房主身份才准确
    hostSeatId: room.hostSeatId,
    isHost: false, // 由外壳按 viewer 覆写
    viewerKind: null,
    viewerSeatId: null,
    spectatorCount: room.spectators.length,
    players: room.players.map((p) => ({
      seatId: p.seatId,
      name: p.name,
      kind: p.kind || 'human',
      difficulty: p.kind === 'bot' ? p.difficulty : null,
      isHost: room.hostSeatId === p.seatId,
      connected: p.kind === 'bot' ? true : p.connected !== false,
    })),
  };
}

export class RoomCore {
  constructor(onPush) {
    this.onPush = onPush || (() => {});
    this.room = null;
    this.seq = 0;
    this.pushTimer = null;
    this.log = [];
  }

  isHost(room, pl) {
    return Boolean(pl) && room.hostSeatId === pl.seatId;
  }

  findSeat(seatId) {
    const room = this.room;
    if (!room) return null;
    return room.players.find((p) => p.seatId === seatId)
      || room.spectators.find((p) => p.seatId === seatId)
      || null;
  }

  syncBots(room) {
    room.settings.botCount = room.players.filter((p) => p.kind === 'bot').length;
    room.settings.withBots = room.settings.botCount > 0;
  }

  // 同屏轮流玩的第二位真人：引擎层按真人处理，只是视角需要跟着回合切换。
  addLocalPlayer(room, name) {
    const seated = room.players.filter((p) => p.kind !== 'bot').length;
    const fallback = '玩家' + (seated + 1);
    const pl = {
      seatId: 'local-' + randomId(5),
      name: String(name || fallback).trim().slice(0, 12) || fallback,
      kind: 'local',
      gamePlayerId: null,
      connected: true,
    };
    room.players.push(pl);
    return pl;
  }

  addBotTo(room, spec = {}) {
    const profile = getBotProfile(spec.difficulty || (spec.type === 'rule' ? 'low' : DEFAULT_BOT_DIFFICULTY));
    const bot = {
      seatId: 'bot-' + randomId(5),
      name: spec.name || 'AI',
      kind: 'bot',
      // 用档位自身的 id；之前取 profile.ai.id 只有旧模型档才有，导致所有 AI 都被存成 low
      difficulty: profile?.id || DEFAULT_BOT_DIFFICULTY,
      gamePlayerId: null,
      connected: true,
    };
    room.players.push(bot);
    this.syncBots(room);
    return bot;
  }

  createRoom({ mode = 'multiplayer', code = genRoomCode(), settings = {} } = {}) {
    const room = {
      code,
      mode: mode === 'ai-only' ? 'ai-only' : 'multiplayer',
      players: [],
      spectators: [],
      game: null,
      hostSeatId: null,
      password: '',
      rosterVersion: 1,
      settings: {
        mapSize: 'small', targetVP: 10, startBonus: 'none',
        withBots: mode === 'ai-only',
        botCount: mode === 'ai-only' ? 4 : 2,
        botDifficulty: DEFAULT_BOT_DIFFICULTY,
        ...settings,
      },
      botBusy: false,
      botTimer: null,
      offerTimer: null,
      timedOffer: null,
      botActionSeq: 0,
    };
    if (room.mode === 'ai-only') {
      for (let i = 0; i < 4; i++) this.addBotTo(room, {});
    } else {
      this.syncBots(room);
    }
    this.room = room;
    return room;
  }

  join({ seatId, name, kind }) {
    const room = this.room;
    if (!room) return null;
    let pl = this.findSeat(seatId);
    if (pl) {
      pl.connected = true;
      if (name && pl.kind !== 'bot') pl.name = String(name).trim().slice(0, 12) || pl.name;
      if (kind && (kind === 'spectator') !== (pl.kind === 'spectator') && !room.game) {
        // 对局外允许切换身份
        room.players = room.players.filter((p) => p !== pl);
        room.spectators = room.spectators.filter((p) => p !== pl);
        pl.kind = kind === 'spectator' ? 'spectator' : 'human';
        (pl.kind === 'spectator' ? room.spectators : room.players).push(pl);
      }
    } else {
      // 满 8 席或主动要求观战时，直接以观众身份进来，不占玩家位
      const asSpectator = kind === 'spectator' || Boolean(room.game) || room.mode === 'ai-only' || room.players.length >= 8;
      pl = {
        seatId,
        name: String(name || '玩家').trim().slice(0, 12) || '玩家',
        kind: asSpectator ? 'spectator' : 'human',
        gamePlayerId: null,
        connected: true,
      };
      (asSpectator ? room.spectators : room.players).push(pl);
    }
    if (!room.hostSeatId) room.hostSeatId = pl.seatId;
    this.syncBots(room);
    this.push();
    return pl;
  }

  // 断线标记：联机心跳超时后调用，让其他人看到灰名。
  setConnected(seatId, connected) {
    const pl = this.findSeat(seatId);
    if (!pl) return;
    pl.connected = connected;
    this.push();
  }

  handle(seatId, msg) {
    const room = this.room;
    if (!room) return { error: '房间不存在' };
    if (!msg || typeof msg !== 'object') return { error: '无效消息' };
    // join 必须排在座位检查之前：新玩家此刻还不在名单里。
    if (msg.type === 'join') {
      const existing = this.findSeat(seatId);
      if (room.password && !existing && String(msg.password || '') !== room.password) {
        return { error: '房间密码错误' };
      }
      this.join({ seatId, name: msg.name, kind: msg.kind });
      return {};
    }
    const pl = this.findSeat(seatId);
    if (!pl) return { error: '不在房间内' };

    switch (msg.type) {
      case 'join':
        this.join({ seatId, name: msg.name, kind: msg.kind });
        return {};

      case 'settings': {
        const { mapSize, targetVP, startBonus, password, withBots, botCount, botDifficulty } = msg.settings || {};
        if (!this.isHost(room, pl)) return { error: '只有房主可以修改设置' };
        if (room.game) return { error: '游戏已开始' };
        if (botDifficulty !== undefined && (typeof botDifficulty !== 'string' || !getBotProfile(botDifficulty))) return { error: '未知的 AI 难度' };
        if (password !== undefined && password !== null && typeof password !== 'string') return { error: '房间密码无效' };
        let count = room.settings.botCount;
        if (Number.isInteger(botCount) && botCount >= 0 && botCount <= 8) count = botCount;
        if (withBots === false && room.mode !== 'ai-only') count = 0;
        if (withBots === true && !count) count = 2;
        if (count + room.players.filter((p) => p.kind === 'human').length > 8) return { error: '最多只能有 8 名玩家和机器人' };
        if (typeof mapSize === 'string' && Object.hasOwn(MAP_LAYOUTS, mapSize)) room.settings.mapSize = mapSize;
        if ([7, 10, 12, 15].includes(targetVP)) room.settings.targetVP = targetVP;
        if (['none', 'random1', 'random2'].includes(startBonus)) room.settings.startBonus = startBonus;
        if (password !== undefined) room.password = String(password || '').trim().slice(0, 24);
        if (botDifficulty !== undefined) {
          room.settings.botDifficulty = getBotProfile(botDifficulty).ai?.id || 'low';
          for (const bot of room.players.filter((p) => p.kind === 'bot')) bot.difficulty = room.settings.botDifficulty;
        }
        while (room.players.filter((p) => p.kind === 'bot').length > count) {
          const idx = room.players.map((p) => p.kind).lastIndexOf('bot');
          if (idx >= 0) room.players.splice(idx, 1);
        }
        while (room.players.filter((p) => p.kind === 'bot').length < count) this.addBotTo(room, { difficulty: room.settings.botDifficulty });
        this.syncBots(room);
        this.push();
        return {};
      }

      case 'addLocal': {
        if (!this.isHost(room, pl)) return { error: '只有房主可以添加本机玩家' };
        if (room.game) return { error: '对局开始后不能添加本机玩家' };
        if (room.players.length >= 8) return { error: '最多 8 个席位' };
        this.addLocalPlayer(room, msg.name);
        this.push();
        return {};
      }

      case 'addBot':
      case 'updateBot':
      case 'removeBot': {
        if (!this.isHost(room, pl)) return { error: '只有房主可以管理 AI' };
        if (room.game) return { error: '对局开始后不能修改席位' };
        if (msg.type !== 'removeBot' && (typeof msg.difficulty !== 'string' || !getBotProfile(msg.difficulty))) return { error: '未知的 AI 难度' };
        if (msg.type === 'addBot') {
          if (room.players.length >= 8) return { error: '房间已满，最多 8 个席位' };
          this.addBotTo(room, { difficulty: msg.difficulty });
        } else {
          const bot = room.players.find((p) => p.kind === 'bot' && p.seatId === msg.seatId);
          if (!bot) return { error: 'AI 席位不存在' };
          if (msg.type === 'removeBot') room.players = room.players.filter((p) => p !== bot);
          else bot.difficulty = getBotProfile(msg.difficulty).ai?.id || 'low';
        }
        this.syncBots(room);
        this.push();
        return {};
      }

      case 'setRole': {
        if (room.game) return { error: '对局开始后不能更换身份' };
        if (!['player', 'spectator'].includes(msg.role)) return { error: '身份无效' };
        if (msg.role === 'player' && pl.kind === 'spectator') {
          if (room.mode === 'ai-only') return { error: '纯 AI 房间只能观战' };
          if (room.players.length >= 8) return { error: '房间已满，请等待空闲席位' };
          room.spectators = room.spectators.filter((p) => p !== pl);
          pl.kind = 'human';
          room.players.push(pl);
        } else if (msg.role === 'spectator' && pl.kind === 'human') {
          room.players = room.players.filter((p) => p !== pl);
          pl.kind = 'spectator';
          room.spectators.push(pl);
        }
        this.push();
        return {};
      }

      case 'rename': {
        if (pl.kind !== 'human') return { error: '观战者不能改名' };
        if (room.game) return { error: '对局开始后不能改名' };
        if (typeof msg.name !== 'string') return { error: '名字无效' };
        pl.name = msg.name.trim().slice(0, 12) || pl.name;
        this.push();
        return {};
      }

      case 'leaveRoom': {
        if (room.game) return { error: '对局已开始，席位将保留以便重连' };
        room.players = room.players.filter((p) => p !== pl);
        room.spectators = room.spectators.filter((p) => p !== pl);
        if (room.hostSeatId === pl.seatId) {
          const people = room.players.find((p) => p.kind !== 'bot');
          room.hostSeatId = people ? people.seatId : null;
        }
        this.push();
        return { left: true };
      }

      case 'start': {
        if (!this.isHost(room, pl)) return { error: '只有房主可以开始游戏' };
        if (room.game) return { error: '游戏已开始' };
        const bots = room.mode !== 'ai-only'
          && !room.players.some((p) => p.kind === 'bot')
          && Array.isArray(msg.bots) ? msg.bots : [];
        const validSpec = (spec) => spec && typeof spec === 'object'
          && ['difficulty', 'type', 'name'].every((k) => spec[k] === undefined || typeof spec[k] === 'string');
        if (!bots.every(validSpec)) return { error: '机器人配置无效' };
        if (bots.some((spec) => !getBotProfile(spec.difficulty || (spec.type === 'rule' ? 'rule' : DEFAULT_BOT_DIFFICULTY)))) return { error: '未知的 AI 难度' };
        if (room.players.length + bots.length < 2) return { error: '至少需要 2 名玩家或机器人' };
        if (room.players.length + bots.length > 8) return { error: '最多只能有 8 名玩家和机器人' };
        for (const spec of bots) this.addBotTo(room, spec || {});
        const humanCount = room.players.filter((p) => p.kind === 'human').length;
        room.game = createGame({
          ...room.settings,
          playerNames: room.players.map((p) => p.name),
          playerKinds: room.players.map((p) => (p.kind === 'bot' ? 'bot' : 'human')),
          playerDifficulties: room.players.map((p) => p.difficulty),
        });
        room.players.forEach((p, i) => { p.gamePlayerId = room.game.players[i].id; });
        addLog(room.game, null, `对局配置：${humanCount} 名玩家 · ${room.players.filter((p) => p.kind === 'bot').length} 个机器人`);
        this.push();
        return {};
      }

      case 'action': {
        if (!room.game) return { error: '游戏尚未开始' };
        if (!pl.gamePlayerId) return { error: '观战者不能操作' };
        const err = playerAct(room.game, pl.gamePlayerId, msg.action || {});
        if (err) return { error: err };
        this.push();
        return {};
      }

      case 'restart': {
        if (!this.isHost(room, pl)) return { error: '只有房主可以重新开始' };
        if (!room.game || room.game.winner == null) return { error: '本局还未结束' };
        this.stopTimers();
        room.game = createGame({
          ...room.settings,
          playerNames: room.players.map((p) => p.name),
          playerKinds: room.players.map((p) => (p.kind === 'bot' ? 'bot' : 'human')),
          playerDifficulties: room.players.map((p) => p.difficulty),
        });
        room.players.forEach((p, i) => { p.gamePlayerId = room.game.players[i].id; });
        this.push();
        return {};
      }

      case 'endGame': {
        if (!this.isHost(room, pl)) return { error: '只有房主可以结束对局' };
        if (room.mode !== 'ai-only' || !room.game) return { error: '仅支持结束正在进行的 AI 观战对局' };
        this.stopTimers();
        room.game = null;
        for (const player of room.players) player.gamePlayerId = null;
        this.push();
        return {};
      }

      default:
        return { error: '未知消息类型' };
    }
  }

  stopTimers() {
    const room = this.room;
    if (!room) return;
    clearTimeout(room.botTimer);
    clearTimeout(room.offerTimer);
    room.botTimer = null;
    room.offerTimer = null;
    room.timedOffer = null;
    room.botBusy = false;
  }

  // 合并同一 tick 内的多次变更，避免一次操作写多遍库。
  push() {
    if (this.pushTimer) return;
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      this.flush();
    }, 16);
  }

  flush() {
    const room = this.room;
    if (!room) return;
    this.onPush(this.snapshot());
    this.scheduleBots();
  }

  snapshot() {
    const room = this.room;
    const pub = publicRoom(room);
    if (!room.game) return { type: 'room', room: pub, seq: ++this.seq, ts: Date.now() };
    const seatMap = {};
    const views = {};
    // 只给真人座位生成视角：机器人由内核直接序列化，写进库纯属浪费（每个视角约 20KB）。
    for (const p of room.players) {
      if (p.kind === 'bot' || !p.gamePlayerId) continue;
      seatMap[p.seatId] = p.gamePlayerId;
      views[p.gamePlayerId] = serialize(room.game, p.gamePlayerId);
    }
    // 观战者，以及开局后才进来的玩家（没有 gamePlayerId），都靠这份脱敏视角。
    const needsSpectator = room.spectators.length > 0
      || room.players.some((p) => p.kind !== 'bot' && !p.gamePlayerId);
    if (needsSpectator) views.__spectator = serialize(room.game, null);
    return { type: 'state', room: pub, seatMap, views, seq: ++this.seq, ts: Date.now() };
  }

  scheduleBots() {
    const room = this.room;
    if (!room) return;
    const offer = room.game?.offer;
    if (room.timedOffer !== offer) {
      clearTimeout(room.offerTimer);
      room.timedOffer = offer;
      if (offer && room.players.some((p) => p.kind === 'bot' && p.gamePlayerId === room.game.players[offer.from]?.id)) {
        const game = room.game;
        room.offerTimer = setTimeout(() => {
          if (room.game !== game || game.offer !== offer || game.winner != null) return;
          playerAct(game, game.players[offer.from].id, { type: 'cancelOffer' });
          addLog(game, null, '交易等待 30 秒未完成，机器人已撤回提案');
          this.push();
        }, 30000);
      }
    }
    if (!room.game || room.botBusy || room.botTimer || room.game.winner != null) return;
    const bot = nextBot(room.game, room.players);
    if (!bot) return;
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      this.runBot(bot).catch((err) => console.error('BOT ERROR:', err));
    }, 120);
  }

  async runBot(bot) {
    const room = this.room;
    if (!room || !room.game || room.game.winner != null || room.botBusy) return;
    const game = room.game;
    const playerId = bot.gamePlayerId;
    const state = serialize(game, playerId);
    const fallback = ruleBotAction(state);
    if (!fallback) return;
    const profile = getBotProfile(bot.difficulty);
    room.botBusy = true;
    try {
      const action = await profile.decide({
        state, config: AI_CONFIG, fallback, memory: {},
        remainingCalls: 0, onUsage: () => {}, onDecision: () => {}, onProgress: () => {}, onFallback: () => {},
      });
      if (room.game !== game || bot.gamePlayerId !== playerId || game.winner != null) return;
      const err = playerAct(game, playerId, action || fallback);
      if (err) {
        const fresh = ruleBotAction(serialize(game, playerId));
        if (fresh) playerAct(game, playerId, fresh);
      }
    } finally {
      room.botBusy = false;
      this.push();
    }
  }

  destroy() {
    this.stopTimers();
    clearTimeout(this.pushTimer);
    this.pushTimer = null;
    this.room = null;
  }
}
