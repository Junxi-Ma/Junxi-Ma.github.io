// Supabase 联机层：房主浏览器跑权威内核；公开局面与私密视角由令牌 RPC 隔离。
import { RoomCore } from './local-room.js';
import { randomUUID } from './shim-crypto.js';

export class CloudSession {
  constructor(supabase, { onState, onRoom, onStatus, onError } = {}) {
    this.sb = supabase;
    this.onState = onState || (() => {});
    this.onRoom = onRoom || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onError = onError || (() => {});
    this.code = null;
    this.seatId = null;
    this.token = null;
    this.role = null;
    this.hostName = '';
    this.core = null;
    this.pollTimer = null;
    this.writeTimer = null;
    this.retryTimer = null;
    this.pending = null;
    this.lastWrittenSeq = 0;
    this.lastRevision = 0;
    this.polling = false;
    this.closed = false;
    this.destroyed = false;
  }

  // ---------- 房主 ----------
  async host({ name } = {}) {
    this.role = 'host';
    const { data, error } = await this.sb.rpc('board_room_katan_create', {
      p_host_name: String(name || '房主').slice(0, 20),
      p_password: '',
    });
    if (error || !data?.code || !data?.token || !data?.seat_id) {
      throw new Error('建房失败：' + (error?.message || '云端没有返回房间凭证'));
    }

    this.code = data.code;
    this.seatId = data.seat_id;
    this.token = data.token;
    this.hostName = String(name || '房主').slice(0, 12);
    this.core = new RoomCore((payload) => {
      this.applyState(payload);
      this.queueWrite(payload);
    });
    this.core.createRoom({ code: this.code, mode: 'multiplayer' });
    this.core.join({ seatId: this.seatId, name });

    this.startHostPolling();
    this.onStatus({ role: 'host', code: this.code, ready: true, seatId: this.seatId });
    return this.code;
  }

  startHostPolling() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => { this.pollActions(); }, 700);
    setTimeout(() => { this.pollActions(); }, 0);
  }

  async pollActions() {
    if (!this.code || !this.token || this.polling || this.destroyed) return;
    this.polling = true;
    try {
      const { data, error } = await this.sb.rpc('board_room_katan_fetch_actions', {
        p_code: this.code,
        p_token: this.token,
        p_limit: 100,
      });
      if (error) {
        if (!this.destroyed) this.onError({ message: '同步动作失败：' + error.message });
        return;
      }
      for (const row of data || []) this.consumeAction(row);
    } finally {
      this.polling = false;
    }
  }

  consumeAction(row) {
    if (!row || this.destroyed || !this.core) return;
    if (row.seat_id === this.seatId) return;
    const result = this.core.handle(row.seat_id, row.payload);
    if (result?.error && result.error !== '未知消息类型') {
      this.onError({ seatId: row.seat_id, message: result.error });
    }
  }

  // 状态写库节流：只发布单调递增的序号，RPC 会拆出私密视角。
  queueWrite(payload) {
    this.pending = payload;
    if (this.writeTimer || this.retryTimer) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null;
      this.flushWrite();
    }, 120);
  }

  flushWrite() {
    const next = this.pending;
    this.pending = null;
    if (!next || !this.code || !this.token || this.destroyed) return;
    const seq = Number(next.seq) || 0;
    if (seq <= this.lastWrittenSeq) return;
    const previousSeq = this.lastWrittenSeq;
    this.lastWrittenSeq = seq;
    const password = this.core?.room ? String(this.core.room.password || '') : null;
    this.sb.rpc('board_room_katan_publish', {
      p_code: this.code,
      p_token: this.token,
      p_seq: seq,
      p_snapshot: next,
      p_password: password,
    }).then(({ data, error }) => {
      if (this.destroyed) return;
      if (error) {
        this.lastWrittenSeq = previousSeq;
        this.pending = this.pending || next;
        this.onError({ message: '状态同步失败：' + error.message });
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          this.queueWrite(this.pending || next);
        }, 1500);
        return;
      }
      if (data?.revision) this.lastRevision = Number(data.revision);
    });
  }

  // ---------- 玩家 / 观战者 ----------
  async join({ code, name, kind, password }) {
    this.code = String(code || '').trim().toUpperCase();
    this.role = kind === 'spectator' ? 'spectator' : 'guest';
    const { data, error } = await this.sb.rpc('board_room_katan_join', {
      p_code: this.code,
      p_name: String(name || '玩家').slice(0, 20),
      p_kind: kind === 'spectator' ? 'spectator' : 'human',
      p_password: String(password || ''),
    });
    if (error || !data?.code || !data?.token || !data?.seat_id) {
      throw new Error(error?.message || '加入房间失败');
    }

    this.code = data.code;
    this.seatId = data.seat_id;
    this.token = data.token;
    this.role = data.role === 'spectator' ? 'spectator' : 'guest';
    this.hostName = data.room?.host_name || '';
    this.lastRevision = Number(data.revision) || 0;
    this.onStatus({
      role: this.role,
      code: this.code,
      ready: false,
      hostName: this.hostName,
      seatId: this.seatId,
    });

    if (data.view) this.applyGuestView(data.view, data.room, data.public_state);
    else if (data.room) this.onRoom(data.room, data.public_state || null);

    this.startGuestPolling();
    await this.send({ type: 'join', name, kind, password });
    return this.code;
  }

  startGuestPolling() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => { this.pollView(); }, 900);
    setTimeout(() => { this.pollView(); }, 0);
  }

  async pollView() {
    if (!this.code || !this.token || this.polling || this.destroyed) return;
    this.polling = true;
    try {
      const { data, error } = await this.sb.rpc('board_room_katan_get_view', {
        p_code: this.code,
        p_token: this.token,
        p_since_revision: this.lastRevision,
      });
      if (error) {
        if (!this.destroyed) this.onError({ message: '同步局面失败：' + error.message });
        return;
      }
      if (!data) return;
      this.lastRevision = Number(data.revision) || this.lastRevision;
      if (data.view) this.applyGuestView(data.view, data.room, data.public_state);
      else if (data.room) this.onRoom(data.room, data.public_state || null);
    } finally {
      this.polling = false;
    }
  }

  applyGuestView(view, room, publicState) {
    if (!view || this.destroyed) return;
    this.onState(view, room || publicState?.room || null, publicState || null);
  }

  // 房主本地快照可直接取自己的视角；访客只能收到 RPC 返回的单个 view。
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

  async send(payload) {
    if (!this.code || !this.token) throw new Error('房间凭证不存在');
    const { error } = await this.sb.rpc('board_room_katan_submit_action', {
      p_code: this.code,
      p_token: this.token,
      p_action_id: randomUUID(),
      p_payload: payload,
    });
    if (error) {
      this.onError({ message: '动作发送失败：' + error.message });
      throw new Error(error.message);
    }
  }

  local(payload) {
    return this.core.handle(this.seatId, payload);
  }

  async closeRoom() {
    if (this.closed || this.role !== 'host' || !this.code || !this.token) return;
    this.closed = true;
    try {
      await this.sb.rpc('board_room_katan_close', { p_code: this.code, p_token: this.token });
    } catch { /* 页面卸载时尽力而为 */ }
  }

  async destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.writeTimer) clearTimeout(this.writeTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.pollTimer = null;
    this.writeTimer = null;
    this.retryTimer = null;
    await this.closeRoom();
    this.core?.destroy();
    this.core = null;
  }
}
