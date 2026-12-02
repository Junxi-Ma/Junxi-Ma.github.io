// Supabase 联机层：房主浏览器跑权威内核，状态写 board_rooms，动作走 board_room_actions。
// 与上游 server.js 的模型同构，只是把 ws.broadcast 换成了 Realtime。
import { RoomCore, genRoomCode } from './local-room.js';

const ROOM_TABLE = 'board_rooms';
const ACTION_TABLE = 'board_room_actions';

export class CloudSession {
  constructor(supabase, { onState, onRoom, onStatus, onError } = {}) {
    this.sb = supabase;
    this.onState = onState || (() => {});
    this.onRoom = onRoom || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onError = onError || (() => {});
    this.code = null;
    this.seatId = null;
    this.role = null;
    this.core = null;
    this.channels = [];
    this.writeTimer = null;
    this.pending = null;
    this.lastWrittenSeq = 0;
    this.destroyed = false;
  }

  // ---------- 房主 ----------
  async host({ name, seatId }) {
    this.role = 'host';
    this.seatId = seatId;
    let code = genRoomCode();
    for (let i = 0; i < 8; i++) {
      const { data } = await this.sb.from(ROOM_TABLE).select('code').eq('code', code).maybeSingle();
      if (!data) break;
      code = genRoomCode();
    }
    // 房间码是随机的，撞码概率极低；清一次旧动作纯粹是防脏数据累积。
    await this.sb.from(ACTION_TABLE).delete().eq('room_code', code);
    const { error } = await this.sb.from(ROOM_TABLE).insert({
      code, kind: 'catan', state: {}, host_name: String(name || '房主').slice(0, 12), status: 'waiting',
    });
    if (error) throw new Error('建房失败：' + error.message);

    this.code = code;
    this.core = new RoomCore((payload) => {
      this.applyState(payload);
      this.queueWrite(payload);
    });
    this.core.createRoom({ code, mode: 'multiplayer' });
    this.core.join({ seatId, name });

    await this.subscribeActions();
    this.onStatus({ role: 'host', code, ready: true });
    return code;
  }

  async subscribeActions() {
    // 必须等到 SUBSCRIBED 才算就绪：否则房主会在通道还没连上时就开始接收动作。
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        this.onStatus({ role: 'host', code: this.code, ready: ok });
        resolve(ok);
      };
      const channel = this.sb.channel('catan-actions-' + this.code)
        .on('postgres_changes',
          { event: 'INSERT', schema: 'public', table: ACTION_TABLE, filter: `room_code=eq.${this.code}` },
          (payload) => this.consumeAction(payload.new))
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') done(true);
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') done(false);
        });
      this.channels.push(channel);
      setTimeout(() => done(false), 8000);
    });
  }

  consumeAction(row) {
    if (!row || this.destroyed) return;
    if (row.seat_id === this.seatId) return; // 房主自己的操作直接进内核，不走队列
    const result = this.core.handle(row.seat_id, row.payload);
    if (result?.error && result.error !== '未知消息类型') {
      this.onError({ seatId: row.seat_id, message: result.error });
    }
  }

  // 写库节流：合并 120ms 内的多次变更，只写最新一份（机器人连续行动时会连发）。
  queueWrite(payload) {
    this.pending = payload;
    if (this.writeTimer) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null;
      const next = this.pending;
      this.pending = null;
      if (!next || next.seq <= this.lastWrittenSeq) return;
      this.lastWrittenSeq = next.seq;
      this.sb.from(ROOM_TABLE)
        .update({ state: next, status: next.type === 'state' ? 'playing' : 'waiting', updated_at: new Date().toISOString() })
        .eq('code', this.code)
        .then(({ error }) => { if (error) this.onError({ message: '状态同步失败：' + error.message }); });
    }, 120);
  }

  // ---------- 玩家 ----------
  async join({ code, name, seatId, kind }) {
    this.role = 'guest';
    this.code = String(code || '').trim().toUpperCase();
    this.seatId = seatId;

    const { data, error } = await this.sb.from(ROOM_TABLE).select('*').eq('code', this.code).maybeSingle();
    if (error) throw new Error('查询房间失败：' + error.message);
    if (!data) throw new Error('房间不存在');
    if (data.kind !== 'catan') throw new Error('这不是卡坦岛房间');
    if (data.status === 'finished') throw new Error('这个房间已经结束了，请让房主重新建房');

    this.hostName = data.host_name || '';
    this.onStatus({ role: 'guest', code: this.code, ready: false, hostName: this.hostName });
    // 先把已有状态渲染出来，避免进房瞬间空白
    if (data.state) this.applyState(data.state);

    await this.subscribeRoom();
    await this.send({ type: 'join', name, kind });

    // 兜底：订阅就绪前房主可能已经推过一轮，主动拉一次最新状态。
    const { data: fresh } = await this.sb.from(ROOM_TABLE).select('state').eq('code', this.code).maybeSingle();
    if (fresh?.state) this.applyState(fresh.state);
    return this.code;
  }

  async subscribeRoom() {
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        this.onStatus({ role: 'guest', code: this.code, ready: ok, hostName: this.hostName });
        resolve(ok);
      };
      const channel = this.sb.channel('catan-room-' + this.code)
        .on('postgres_changes',
          { event: 'UPDATE', schema: 'public', table: ROOM_TABLE, filter: `code=eq.${this.code}` },
          (payload) => this.applyState(payload.new?.state))
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') done(true);
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') done(false);
        });
      this.channels.push(channel);
      setTimeout(() => done(false), 8000);
    });
  }

  // 房主与玩家共用：从快照里取出自己那份视角
  applyState(payload) {
    if (!payload || this.destroyed) return;
    if (!payload.views) {
      this.onRoom(payload.room || null, payload);
      return;
    }
    const gamePlayerId = payload.seatMap?.[this.seatId];
    const view = payload.views[gamePlayerId] || payload.views.__spectator;
    if (!view) return;
    this.onState(view, payload.room, payload);
  }

  // 玩家发动作：走 INSERT 队列
  async send(payload) {
    const { error } = await this.sb.from(ACTION_TABLE).insert({
      room_code: this.code, seat_id: this.seatId, payload,
    });
    if (error) {
      this.onError({ message: '动作发送失败：' + error.message });
      throw new Error(error.message);
    }
  }

  // 房主自己操作：直接进内核算，不写队列
  local(payload) {
    return this.core.handle(this.seatId, payload);
  }

  async destroy() {
    this.destroyed = true;
    clearTimeout(this.writeTimer);
    for (const ch of this.channels) {
      try { await this.sb.removeChannel(ch); } catch { /* noop */ }
    }
    this.channels = [];
    this.core?.destroy();
    this.core = null;
  }
}
