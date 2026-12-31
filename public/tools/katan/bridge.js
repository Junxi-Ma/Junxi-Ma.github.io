// 前端桥接层：用 WebSocket 兼容对象冒充原来的服务端连接。
//   单机（无 room 参数）  -> 浏览器内 RoomCore，规则 Bot 自动托管
//   联机（有 room 参数或勾选联机）-> Supabase CloudSession，房主浏览器当权威端
// app.js 只认 readyState / onopen / onmessage / onclose / send 这几个接口。
(function () {
  'use strict';

  var K = window.Katan;
  if (!K) { console.error('[Katan] core.js 未加载，桥接层不可用'); return; }

  var SUPA_URL = 'https://pimyumfvricwpigqlacv.supabase.co';
  var SUPA_KEY = 'sb_publishable_Lz1UOc8oPtTOxv6shuYPYA__5bBUcE9';
  var LIB = '../../assets/js/vendor/supabase.esm.js?v=1';
  var SEAT_KEY = 'catan_seat_id';

  var sbPromise = null;
  var liveSolo = null; // 单机 transport 复用，避免 visibilitychange 反复重建
  var liveSession = null;
  var HOST_KEY = 'catan_host_room';
  var HOST_TOKEN_KEY = 'catan_host_token';

  // 房主刷新页面会丢掉内存里的权威内核，房间随之作废。
  // 这里在 app.js 读 URL 之前把房间参数抹掉，让刷新回到大厅而不是变成僵尸访客。
  (function guardHostRefresh() {
    var hostRoom = null;
    var hostToken = null;
    var urlRoom = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
    try {
      hostRoom = localStorage.getItem(HOST_KEY);
      hostToken = sessionStorage.getItem(HOST_TOKEN_KEY);
    } catch (e) { /* noop */ }
    if (!hostRoom || !urlRoom || hostRoom !== urlRoom) return;
    try {
      localStorage.removeItem(HOST_KEY);
      sessionStorage.removeItem(HOST_TOKEN_KEY);
    } catch (e) { /* noop */ }
    history.replaceState(null, '', location.pathname);
    // 房主刷新会丢失浏览器内的权威内核；用一次性房主凭证把房间标成已结束。
    if (hostToken) closeHostRoom(urlRoom, hostToken);
  })();

  function closeHostRoom(code, token) {
    try {
      return fetch(SUPA_URL + '/rest/v1/rpc/board_room_katan_close', {
        method: 'POST',
        headers: {
          apikey: SUPA_KEY,
          Authorization: 'Bearer ' + SUPA_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_code: code, p_token: token }),
        keepalive: true,
      }).catch(function () {});
    } catch (e) { return Promise.resolve(); }
  }

  function loadSupabase() {
    if (!sbPromise) {
      sbPromise = import(LIB)
        .then(function (m) { return m.createClient(SUPA_URL, SUPA_KEY, { auth: { persistSession: false, autoRefreshToken: false } }); })
        .catch(function (e) { console.warn('[Katan] Supabase 库加载失败', e); return null; });
    }
    return sbPromise;
  }

  function seatId() {
    var s = null;
    try { s = localStorage.getItem(SEAT_KEY); } catch (e) { /* 隐私模式 */ }
    if (!s) {
      s = 'seat-' + K.randomId(9);
      try { localStorage.setItem(SEAT_KEY, s); } catch (e) { /* noop */ }
    }
    return s;
  }

  function makeTransport() {
    var t = {
      readyState: 0,
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      _dispatch: null,
    };
    t._emit = function (name, payload) {
      var fn = t[name];
      if (typeof fn === 'function') { try { fn(payload); } catch (e) { console.error(e); } }
    };
    t._msg = function (obj) { t._emit('onmessage', { data: JSON.stringify(obj) }); };
    t.send = function (str) {
      if (t.readyState !== 1 || !t._dispatch) return;
      var msg;
      try { msg = JSON.parse(str); } catch (e) { return; }
      try { t._dispatch(msg); } catch (e) { console.error('[Katan] dispatch', e); }
    };
    t.close = function () {
      t.readyState = 3;
      t._dispatch = null;
      if (liveSession) { liveSession.destroy().catch(function () {}); liveSession = null; }
      if (liveSolo && liveSolo.core) { liveSolo.core.destroy(); liveSolo = null; }
      t._emit('onclose', { code: 1000, wasClean: true });
    };
    return t;
  }

  // 把 publicRoom 按观看者补上身份字段（上游是服务端按连接逐一填充的）
  function roomView(room, me) {
    var mine = (room.players || []).filter(function (p) { return p.seatId === me; })[0];
    return Object.assign({}, room, {
      viewerSeatId: me,
      viewerKind: mine ? 'human' : 'spectator',
      // 观战者不在 players 里，必须用座位号比较，否则 AI 观战房没人能开局
      isHost: room.hostSeatId === me,
    });
  }

  function pushToUI(t, me, payload) {
    if (!payload) return;
    if (payload.room) t._msg({ type: 'room', room: roomView(payload.room, me) });
    if (payload.type !== 'state' || !payload.views) return;
    var viewer = activeLocalSeat(t, me);
    var gamePlayerId = payload.seatMap && payload.seatMap[viewer];
    var state = payload.views[gamePlayerId] || payload.views.__spectator;
    if (state) t._msg({ type: 'state', state: state });
  }

  // 同屏轮流玩：视角跟着当前该操作的那位本机玩家走，手牌才不会串人。
  function activeLocalSeat(t, me) {
    var core = t._core;
    var room = core && core.room;
    var g = room && room.game;
    if (!g) return me;
    // 开局摆放阶段不推进 g.current，当前玩家由 setupSteps 决定
    var idx = g.phase === 'setup' && g.setupSteps
      ? (g.setupSteps[g.setupStep] || {}).p
      : g.current;
    if (!Number.isInteger(idx)) return me;
    var cur = g.players[idx];
    if (!cur) return me;
    var who = room.players.filter(function (p) {
      return p.gamePlayerId === cur.id && p.kind !== 'bot';
    })[0];
    return who ? who.seatId : me;
  }

  // ---------- 单机 ----------
  function openSolo(opts) {
    if (liveSolo && liveSolo.code === opts.code && liveSolo.core && liveSolo.core.room) {
      return liveSolo.transport;
    }

    var t = makeTransport();
    var me = seatId();
    var isAiOnly = opts.mode === 'ai-only';
    var core = new K.RoomCore(function (payload) { pushToUI(t, me, payload); });

    core.createRoom({ mode: isAiOnly ? 'ai-only' : 'multiplayer', code: opts.code || undefined });
    core.join({ seatId: me, name: opts.name });
    if (!isAiOnly) {
      // 默认放两位 AI，进房就能直接开局；难度在房间里还能改。
      core.handle(me, { type: 'addBot', difficulty: 'medium' });
      core.handle(me, { type: 'addBot', difficulty: 'medium' });
    }

    t.__solo = true;
    t._core = core;
    t._dispatch = function (msg) {
      // 同屏轮流：动作要以"当前该操作的人"的身份发出，否则第二个人永远被判越权。
      var actor = activeLocalSeat(t, me);
      var r = core.handle(actor, msg);
      if (r && r.error) t._msg({ type: 'error', msg: r.error });
      if (r && r.left) { liveSolo = null; t._msg({ type: 'left' }); }
    };
    t.readyState = 1;
    liveSolo = { code: opts.code || (core.room && core.room.code), core: core, transport: t };

    setTimeout(function () {
      t._emit('onopen', {});
      core.push();
    }, 0);
    return t;
  }

  // ---------- 联机 ----------
  async function openHost(t, opts) {
    var sb = await loadSupabase();
    if (!sb) throw new Error('联机服务不可用（Supabase 库未加载）');

    var session = new K.CloudSession(sb, {
      onState: function (view, room) {
        if (room) t._msg({ type: 'room', room: roomView(room, session.seatId) });
        if (view) t._msg({ type: 'state', state: view });
      },
      onRoom: function (room) { if (room) t._msg({ type: 'room', room: roomView(room, session.seatId) }); },
      onError: function (e) { t._msg({ type: 'error', msg: e.message || '联机出错' }); },
    });

    liveSession = session;
    var code = await session.host({ name: opts.name });
    try {
      localStorage.setItem(HOST_KEY, code);
      sessionStorage.setItem(HOST_TOKEN_KEY, session.token);
    } catch (e) { /* noop */ }

    t._dispatch = function (msg) {
      var r = session.local(msg);
      if (r && r.error) t._msg({ type: 'error', msg: r.error });
      if (r && r.left) t._msg({ type: 'left' });
    };
    t.readyState = 1;
    setTimeout(function () { t._emit('onopen', {}); }, 0);
    return code;
  }

  async function openGuest(t, opts) {
    var sb = await loadSupabase();
    if (!sb) throw new Error('联机服务不可用（Supabase 库未加载）');

    var session = new K.CloudSession(sb, {
      onState: function (view, room) {
        if (room) t._msg({ type: 'room', room: roomView(room, session.seatId) });
        if (view) t._msg({ type: 'state', state: view });
      },
      onRoom: function (room) { if (room) t._msg({ type: 'room', room: roomView(room, session.seatId) }); },
      onError: function (e) { t._msg({ type: 'error', msg: e.message || '联机出错' }); },
    });

    liveSession = session;
    await session.join({ code: opts.code, name: opts.name, kind: opts.spectate ? 'spectator' : undefined, password: opts.password });

    t._dispatch = function (msg) {
      session.send(msg).catch(function (e) {
        t._msg({ type: 'error', msg: '动作未送达：' + (e.message || e) });
      });
    };
    t.readyState = 1;
    setTimeout(function () { t._emit('onopen', {}); }, 0);
  }

  // ---------- 对外接口 ----------
  function open(opts) {
    opts = opts || {};
    var t = makeTransport();
    if (opts.online) {
      var init = opts.code ? openGuest : openHost;
      init(t, opts).catch(function (e) {
        t.readyState = 1;
        t._msg({ type: 'error', msg: e.message || '联机初始化失败' });
      });
    } else {
      return openSolo(opts);
    }
    return t;
  }

  async function listRooms() {
    var sb = await loadSupabase();
    if (!sb) return [];
    var res = await sb.rpc('board_room_katan_list');
    if (res.error) throw res.error;
    return (res.data || []).map(function (r) {
      var state = r.state || {};
      var room = state.room || {};
      return {
        code: r.code,
        locked: Boolean(room.locked),
        players: (room.players || []).filter(function (p) { return p.kind !== 'bot'; }).length,
        maxPlayers: 8,
        bots: (room.players || []).filter(function (p) { return p.kind === 'bot'; }).length,
        spectators: room.spectatorCount || 0,
        status: r.status || 'waiting',
        settings: Object.assign({ mapSize: 'small', targetCount: 10 }, room.settings || {}),
        canJoin: (room.players || []).filter(function (p) { return p.kind !== 'bot'; }).length < 8,
      };
    });
  }

  // 房主直接关页面（不是刷新）时，内存内核随页面消失，房间要标成已结束，
  // 否则会留下一个搜得到、进不去、也没人开局的僵尸房间。
  window.addEventListener('beforeunload', function () {
    if (!liveSession || liveSession.role !== 'host' || !liveSession.code || !liveSession.token) return;
    try { sessionStorage.removeItem(HOST_TOKEN_KEY); } catch (e) { /* noop */ }
    closeHostRoom(liveSession.code, liveSession.token);
  });

  window.KatanBridge = {
    open: open,
    listRooms: listRooms,
    seatId: seatId,
    online: true,
  };
})();
