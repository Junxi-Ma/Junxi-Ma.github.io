/* ============================================================
   棋乐馆 — 国际象棋 / 中国象棋 / 五子棋 / 围棋
   启动器选棋类 × 模式 × 难度 / 执子 → 全屏棋盘对局。
   引擎：
   · 国际象棋：vendor/chess.js 规则权威 + vendor/stockfish.js（Worker）四档 AI，
     内置 negamax 兜底；易位支持「王走两格」与「王吃到车」两种手势。
   · 中国象棋 / 五子棋 / 围棋：各自模块 + ai-worker.js 后台搜索。
   联机：四棋通用 board_rooms（Supabase，房间码准入），state 为局面真相。
   排行榜：chess_results 表 + get_chess_leaderboard RPC，终局自动上报。
   ============================================================ */
import {
  START_FEN, ChessGame, chessAiMove, pieceGlyph, sqToAlg, algToSq,
} from './engine.js?v=26';
import * as Gomoku from './gomoku.js?v=26';
import * as Xiangqi from './xiangqi.js?v=26';
import * as Go from './go.js?v=26';
import { getSupabase, isConfigured } from '../../assets/js/supabase.js';

(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const store = {
    get(k, d) {
      try {
        const v = localStorage.getItem(k);
        return v == null ? d : JSON.parse(v);
      } catch { return d; }
    },
    set(k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 静默 */ }
    },
  };

  const launcherEl = $('#ch-launcher');
  const gameEl = $('#ch-game');
  const boardEl = $('#ch-board');
  const statusEl = $('#ch-status');
  const modeChip = $('#ch-modechip');
  const clockEl = $('#ch-clock');
  const capTopEl = $('#ch-cap-top');
  const capBottomEl = $('#ch-cap-bottom');
  const roomChip = $('#ch-roomchip');

  /* ---------- 全局 ---------- */
  const KINDS = ['chess', 'xiangqi', 'gomoku', 'go'];
  const KIND_LABEL = { chess: '国际象棋', xiangqi: '中国象棋', gomoku: '五子棋', go: '围棋', c4: '三维四子棋' };
  /* 三维四子棋是三维 WebGL 棋盘，自成一套交互（拖动转视角、点立柱落子），
     所以它只支持双人同屏，不进排行榜，对局视图里换成内嵌页面。 */
  const EMBED_KINDS = ['c4'];
  const SIDE_NAME = {
    chess: { w: '白', b: '黑' },
    xiangqi: { r: '红', b: '黑' },
    gomoku: { 1: '黑', 2: '白' },
    go: { 1: '黑', 2: '白' },
  };
  const DIFF_LABELS = {
    chess: ['新手', '业余', '棋手', '大师'],
    xiangqi: ['入门', '初级', '中级', '高级'],
    gomoku: ['简单', '中等', '困难'],
    go: ['简单', '中等', '困难'],
  };
  const SIDE_LABELS = {
    chess: { w: '执白先行', b: '执黑后行' },
    xiangqi: { r: '执红先行', b: '执黑后行' },
    gomoku: { 1: '执黑先行', 2: '执白后行' },
    go: { 1: '执黑先行', 2: '执白后行' },
  };
  const oppSide = (k, s) => ({
    chess: s === 'w' ? 'b' : 'w',
    xiangqi: s === 'r' ? 'b' : 'r',
    gomoku: s === 1 ? 2 : 1,
    go: s === 1 ? 2 : 1,
  }[k]);

  let kind = null;
  let mode = 'ai';             // ai | local | online
  let over = false;
  let resultText = '';
  let flipped = false;
  let startTime = Date.now();
  let clockTimer = null;
  let thinking = false;
  let recorded = false;        // 本局战绩是否已上报
  let gameEpoch = 0;
  let cloudSb = null;
  let cloudUser = null;
  let online = null;           // { code, kind, seat('first'|'second'|null), channel, poll, room, finishedShown }

  function myName() {
    return cloudUser?.name || store.get('ch-name-v1', '') || '';
  }
  async function ensureName() {
    let name = myName();
    if (name) return name;
    name = await new Promise((resolve) => {
      showDialog('怎么称呼你？', (body) => {
        const input = document.createElement('input');
        input.className = 'ch-code-input';
        input.style.letterSpacing = '0';
        input.maxLength = 16;
        input.placeholder = '对局昵称';
        body.appendChild(input);
        const foot = document.createElement('div');
        foot.className = 'ch-actions';
        const ok = document.createElement('button');
        ok.className = 'ch-btn primary';
        ok.type = 'button';
        ok.textContent = '开始对弈';
        ok.addEventListener('click', () => {
          const v = input.value.trim() || '棋手';
          store.set('ch-name-v1', v);
          resolve(v);
        });
        foot.appendChild(ok);
        body.appendChild(foot);
        setTimeout(() => input.focus(), 0);
      });
    });
    closeDialog();
    return name;
  }

  /* ================================================================
     AI 后台 Worker（象棋 / 五子棋 / 围棋）；失败降级主线程
     ================================================================ */
  const AI_LOCAL = {
    xiangqi: (st, opts) => Xiangqi.findBestMove(st, opts),
    gomoku: (bd, me, level) => Gomoku.bestMove(bd, me, level),
    go: (bd, color, ko, level) => Go.aiMove(bd, color, ko, level),
  };
  let aiWorker = null;
  let aiWorkerTried = false;
  let aiWorkerSeq = 0;
  const aiPending = new Map();
  function ensureAiWorker() {
    if (aiWorkerTried) return aiWorker;
    aiWorkerTried = true;
    try {
      const w = new Worker(new URL('./ai-worker.js?v=26', import.meta.url), { type: 'module' });
      w.onmessage = (e) => {
        const { id, ok, result, error } = e.data || {};
        const p = aiPending.get(id);
        if (!p) return;
        aiPending.delete(id);
        if (ok) p.resolve(result);
        else { console.warn('[棋] AI Worker 出错，回退主线程：', error); p.resolve(null); }
      };
      w.onerror = (e) => {
        console.warn('[棋] AI Worker 不可用，改用主线程搜索：', e.message || '');
        for (const [, p] of aiPending) p.resolve(null);
        aiPending.clear();
        try { w.terminate(); } catch { /* 忽略 */ }
        aiWorker = null;
      };
      aiWorker = w;
    } catch { aiWorker = null; }
    return aiWorker;
  }
  /* 返回 null 表示 worker 侧失败，调用方应回退主线程实现 */
  function callAi(fn, ...args) {
    const w = ensureAiWorker();
    if (!w) return Promise.resolve(null);
    return new Promise((resolve) => {
      const id = ++aiWorkerSeq;
      aiPending.set(id, { resolve });
      w.postMessage({ id, fn, args });
    });
  }

  /* ---------- 视图 ---------- */
  function showGame(chipText) {
    modeChip.textContent = chipText;
    launcherEl.hidden = true;
    gameEl.hidden = false;
    startClock();
    if (!EMBED_KINDS.includes(kind)) {
      fitBoard();
      requestAnimationFrame(fitBoard);
    }
    render();
  }
  function showLauncher() {
    gameEl.hidden = true;
    launcherEl.hidden = false;
    stopClock();
    // 内嵌棋盘卸载，否则 WebGL 渲染循环会在后台一直跑
    const emb = $('#ch-embed');
    const frame = $('#ch-embed-frame');
    if (emb) emb.hidden = true;
    if (frame && frame.src !== 'about:blank') frame.src = 'about:blank';
    boardEl.hidden = false;
    const boardFrame = document.querySelector('.ch-boardframe');
    if (boardFrame) boardFrame.hidden = false;
    capTopEl.hidden = false;
    capBottomEl.hidden = false;
  }

  /* ---------- 计时 / 对话框 ---------- */
  function fmt(t) {
    const m = String((t / 60) | 0).padStart(2, '0');
    const s = String(t % 60) | 0;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }
  function startClock() {
    stopClock();
    clockTimer = setInterval(() => {
      const t = Math.floor((Date.now() - startTime) / 1000);
      clockEl.textContent = fmt(t);
    }, 500);
  }
  function stopClock() { clearInterval(clockTimer); clockTimer = null; clockEl.textContent = ''; }
  function freezeClock() {
    clearInterval(clockTimer);
    clockTimer = null;
    clockEl.textContent = fmt(Math.floor((Date.now() - startTime) / 1000));
  }

  const modalEl = () => $('#ch-modal');
  let dialogCleanup = null;
  function showDialog(title, textOrBuilder, opts) {
    if (dialogCleanup) { dialogCleanup(); dialogCleanup = null; }
    const titleEl = $('#ch-card-title');
    const textEl = $('#ch-card-text');
    const actionsEl = modalEl().querySelector('.ch-actions');
    titleEl.textContent = title;
    if (typeof textOrBuilder === 'function') {
      textEl.hidden = true;
      textEl.textContent = '';
      let host = modalEl().querySelector('.ch-dialog-body');
      if (!host) {
        host = document.createElement('div');
        host.className = 'ch-dialog-body';
        textEl.after(host);
      }
      host.hidden = false;
      host.textContent = '';
      actionsEl.hidden = true;
      textOrBuilder(host);
      dialogCleanup = () => { host.textContent = ''; host.hidden = true; actionsEl.hidden = false; };
    } else {
      textEl.hidden = false;
      textEl.textContent = textOrBuilder == null ? '' : String(textOrBuilder);
      actionsEl.hidden = false;
      const host = modalEl().querySelector('.ch-dialog-body');
      if (host) { host.textContent = ''; host.hidden = true; }
    }
    modalEl().hidden = false;
    if (opts && typeof opts.focus === 'function') setTimeout(opts.focus, 0);
  }
  function closeDialog() {
    modalEl().hidden = true;
    if (dialogCleanup) { dialogCleanup(); dialogCleanup = null; }
  }
  $('#ch-card-ok').addEventListener('click', () => closeDialog());

  /* ================================================================
     棋盘容器的棋种 class：必须互斥
     （历史 bug：残留的 .go 类接管 19×19 网格布局 → 棋盘显示错乱）
     ================================================================ */
  const BOARD_KIND_CLASS = ['gomoku', 'xiangqi', 'go', 'chess'];
  function resetBoardClass(keep) {
    boardEl.classList.remove(...BOARD_KIND_CLASS);
    if (keep) boardEl.classList.add(keep);
  }

  /* ================================================================
     一、国际象棋（chess.js 规则 + Stockfish AI）
     ================================================================ */
  const GC = {
    game: new ChessGame(),
    level: 2,
    me: 'w',          // 人机模式下我执的颜色
    selected: -1,     // sq 索引
    selMoves: [],     // 选中格的 verbose moves
    selPiece: null,
    thinking: false,
    kbCursor: 56,
  };

  function chessBuild() {
    boardEl.textContent = '';
    resetBoardClass(null);
    for (let dp = 0; dp < 64; dp++) {
      const sq = document.createElement('button');
      sq.type = 'button';
      sq.className = 'ch-sq';
      sq.dataset.dp = dp;
      boardEl.appendChild(sq);
    }
  }
  const chessDispToSq = (dp) => (flipped ? 63 - dp : dp);
  const chessSqToDisp = (sq) => (flipped ? 63 - sq : sq);

  function chessRender() {
    const st = GC.game;
    const checkedKing = (!over && st.inCheck()) ? st.kingSq(st.turn()) : -1;
    const bdArr = st.boardArray();
    const last = st.lastMove();
    for (let dp = 0; dp < 64; dp++) {
      const sq = chessDispToSq(dp);
      const el = boardEl.children[dp];
      const r = sq >> 3, c = sq & 7;
      el.className = 'ch-sq ' + ((r + c) % 2 === 0 ? 'light' : 'dark');
      const p = bdArr[sq];
      el.innerHTML = '';
      const dispR = dp >> 3, dispC = dp & 7;
      if (dispC === (flipped ? 7 : 0)) {
        const t = document.createElement('span');
        t.className = 'ch-coord rank';
        t.textContent = String(8 - dispR);
        el.appendChild(t);
      }
      if (dispR === (flipped ? 0 : 7)) {
        const t = document.createElement('span');
        t.className = 'ch-coord file';
        t.textContent = String.fromCharCode(97 + (flipped ? 7 - dispC : dispC));
        el.appendChild(t);
      }
      if (p) {
        const s = document.createElement('span');
        s.className = 'ch-piece ' + p.c;
        s.textContent = pieceGlyph(p);
        el.appendChild(s);
      }
      if (last && (sq === last.from || sq === last.to)) el.classList.add('last');
      if (sq === GC.selected) el.classList.add('sel');
      if (sq === checkedKing) el.classList.add('check');
      const target = GC.selMoves.find((x) => algToSq(x.to) === sq);
      if (target) {
        const mark = document.createElement('span');
        mark.className = p ? 'ring' : 'dot';
        el.appendChild(mark);
      }
    }
    chessCaptures();
  }

  function chessCaptures() {
    const lost = GC.game.captured();
    const glyphOf = (t, c) => pieceGlyph({ t, c });
    const strip = (c) => ['q', 'r', 'b', 'n', 'p'].flatMap((t) => Array(lost[c][t]).fill(glyphOf(t, c))).join('');
    capTopEl.textContent = strip('b');
    capBottomEl.textContent = strip('w');
  }

  function chessMyColor() {
    if (mode === 'local') return GC.game.turn();
    if (mode === 'ai') return GC.me;
    return online && online.seat ? sideOf('chess', online.seat) : null;
  }

  function chessOnSquare(dp) {
    if (over || gameEl.hidden) return;
    if (GC.thinking) return;
    if (mode === 'ai' && GC.game.turn() === oppSide('chess', GC.me)) return;
    if (mode === 'online' && !onlineCanPlay('chess')) return;
    const sq = chessDispToSq(dp);
    const bdArr = GC.game.boardArray();
    if (GC.selected >= 0) {
      const ms = GC.selMoves.filter((x) => algToSq(x.to) === sq);
      if (ms.length) {
        if (ms.some((x) => x.promotion)) { chessPromo(ms); return; }
        chessApply(ms[0]);
        return;
      }
      // 易位手势 2：选中王后直接点己方车（chess.js 只认王走两格）
      const clicked = bdArr[sq];
      const selSq = chessDispToSq(GC.selected);
      const selP = bdArr[selSq];
      if (clicked && clicked.t === 'r' && clicked.c === chessMyColor() && selP && selP.t === 'k' && selP.c === clicked.c) {
        const homeRow = clicked.c === 'w' ? 7 : 0;
        if ((sq >> 3) === homeRow) {
          const castle = GC.selMoves.find((x) =>
            (x.flags.includes('k') && algToSq(x.to) === homeRow * 8 + 6 && sq === homeRow * 8 + 7) ||
            (x.flags.includes('q') && algToSq(x.to) === homeRow * 8 + 2 && sq === homeRow * 8 + 0));
          if (castle) { chessApply(castle); return; }
        }
      }
    }
    const p = bdArr[sq];
    const myColor = chessMyColor();
    if (p && p.c === myColor && (mode !== 'online' || GC.game.turn() === myColor)) {
      GC.selected = sq;
      GC.selMoves = GC.game.movesAt(sqToAlg(sq));
      GC.selPiece = p.t;
      GC.kbCursor = chessSqToDisp(sq);
      chessRender();
    } else {
      GC.selected = -1;
      GC.selMoves = [];
      GC.selPiece = null;
      chessRender();
    }
  }

  let chessPendingPromo = null;
  function chessPromo(ms) {
    chessPendingPromo = ms;
    const row = $('#ch-promo-row');
    row.textContent = '';
    const seen = new Set();
    for (const m of ms) {
      if (seen.has(m.promotion)) continue;
      seen.add(m.promotion);
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = pieceGlyph({ t: m.promotion, c: m.color });
      b.addEventListener('click', () => {
        $('#ch-promo').hidden = true;
        const list = chessPendingPromo;
        chessPendingPromo = null;
        if (list) {
          const pick = list.find((x) => x.promotion === m.promotion) || list[0];
          chessApply(pick);
        }
      });
      row.appendChild(b);
    }
    $('#ch-promo').hidden = false;
  }

  /* 应用走法（v 为 chess.js verbose move：from/to 代数坐标） */
  function chessApply(v) {
    const rec = GC.game.apply(v.from, v.to, v.promotion);
    if (!rec) return;
    GC.selected = -1;
    GC.selMoves = [];
    GC.selPiece = null;
    chessAfterMove();
  }

  function chessAfterMove() {
    render();
    if (mode === 'online' && online) onlinePush(); // 先同步，再判终局（否则对手看不到最后一手）
    const status = GC.game.status();
    if (status.over) { chessFinish(status); return; }
    if (mode === 'ai' && GC.game.turn() !== GC.me) chessAiReply();
  }

  async function chessAiReply() {
    const epoch = gameEpoch;
    GC.thinking = true;
    renderStatus();
    const fen = GC.game.fen();
    const mv = await chessAiMove(fen, GC.level);
    if (epoch !== gameEpoch) return;
    GC.thinking = false;
    if (!mv || over || kind !== 'chess' || mode !== 'ai') { render(); return; }
    chessApply(mv);
  }

  function chessStatusText(status) {
    const loser = GC.game.turn() === 'w' ? '白' : '黑';
    const winner = loser === '白' ? '黑' : '白';
    if (status.reason === 'checkmate') {
      if (mode === 'ai') return winner === SIDE_NAME.chess[GC.me] ? '将杀 —— 你赢了 🎉' : '将杀 —— 你输了 😵';
      if (mode === 'online') return `将杀 —— ${winner}方胜`;
      return `将杀 —— ${winner}方胜`;
    }
    if (status.reason === 'stalemate') return '逼和 —— 和棋 🤝';
    if (status.reason === 'fifty') return '五十回合无进展 —— 和棋 🤝';
    if (status.reason === 'repetition') return '三次重复局面 —— 和棋 🤝';
    return '双方子力不足 —— 和棋 🤝';
  }

  function chessFinish(status) {
    const text = chessStatusText(status);
    endGame(text);
    if (status.reason === 'checkmate') {
      const w = status.winner; // 'w' | 'b'
      const winSide = w === 'w' ? 'first' : 'second'; // 白 = 先手
      if (mode === 'online' && online) onlineMarkFinished(winSide === 'first' ? 'first' : 'second');
    } else if (mode === 'online' && online) {
      onlineMarkFinished('draw');
    }
    if (mode === 'ai') {
      const myWin = status.reason === 'checkmate' && SIDE_NAME.chess[GC.me] === (status.winner === 'w' ? '白' : '黑');
      recordGame(status.reason === 'checkmate' ? (myWin ? 'win' : 'loss') : 'draw');
    }
  }

  function chessNew() {
    GC.game = new ChessGame();
    GC.selected = -1;
    GC.selMoves = [];
    GC.selPiece = null;
    GC.thinking = false;
    flipped = mode === 'ai' ? GC.me === 'b' : false;
    GC.kbCursor = flipped ? 63 : 56;
    chessBuild();
    chessRender();
  }

  /* ================================================================
     二、五子棋（1 黑先行 / 2 白；level 0-2）
     ================================================================ */
  const GG = {
    bd: null, me: 1, vsAI: true, level: 1, history: [],
    lastIdx: null, winLine: null, moves: [],
  };

  function gomokuBuild() {
    boardEl.textContent = '';
    resetBoardClass('gomoku');
    for (let i = 0; i < 225; i++) {
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'ch-sq gk';
      d.dataset.i = i;
      boardEl.appendChild(d);
    }
  }

  function gomokuPaint(i) {
    const el = boardEl.children[i];
    el.className = 'ch-sq gk';
    el.innerHTML = '';
    const v = GG.bd[i];
    if (v) {
      const s = document.createElement('span');
      s.className = 'gk-stone ' + (v === 1 ? 'black' : 'white');
      el.appendChild(s);
    }
  }

  function gomokuRender() {
    for (let i = 0; i < 225; i++) gomokuPaint(i);
    if (GG.lastIdx != null && GG.bd[GG.lastIdx]) boardEl.children[GG.lastIdx].classList.add('gk-last');
    if (GG.winLine) for (const k of GG.winLine) boardEl.children[k].classList.add('gk-winline');
  }

  function gomokuNew(opts) {
    GG.bd = Gomoku.emptyBoard();
    GG.history = [];
    GG.moves = [];
    GG.me = opts.me;
    GG.vsAI = opts.vsAI;
    GG.level = opts.level;
    GG.lastIdx = null;
    GG.winLine = null;
    GG.turnNow = 1;
    gomokuBuild();
    gomokuRender();
  }

  async function gomokuAiMove() {
    const epoch = gameEpoch;
    thinking = true;
    renderStatus();
    const aiColor = oppSide('gomoku', GG.me);
    const r = await callAi('gomoku', GG.bd, aiColor, GG.level);
    const fallback = r && r.idx != null ? r : await Promise.resolve(AI_LOCAL.gomoku(GG.bd, aiColor, GG.level));
    if (epoch !== gameEpoch) return;
    thinking = false;
    if (!fallback || kind !== 'gomoku' || over) { renderStatus(); return; }
    gomokuPlace(fallback.idx);
  }

  function gomokuPlace(i) {
    if (over || !GG.bd || GG.bd[i]) return;
    const mover = GG.turnNow;
    GG.history.push({ bd: Int8Array.from(GG.bd), turnNow: mover, i });
    GG.bd[i] = mover;
    GG.moves.push(i);
    GG.lastIdx = i;
    // 先翻面再同步：房间里的 state.turn 表示「接下来谁走」，否则对方按旧回合判断会以为还是自己走
    GG.turnNow = mover === 1 ? 2 : 1;
    if (mode === 'online' && online) onlinePush();
    const line = Gomoku.checkWin(GG.bd, i);
    if (line) {
      GG.winLine = line;
      gomokuRender();
      gomokuEnd(mover, (mover === 1 ? '黑方' : '白方') + '五连获胜 🎉');
      return;
    }
    // 棋盘下满仍无五连 → 和棋（无禁手休闲规则下唯一的和棋情形）
    if (GG.moves.length >= 225) {
      gomokuRender();
      gomokuEnd(null, '棋盘已下满，双方未成五连 —— 和棋 🤝');
      return;
    }
    gomokuRender();
    renderStatus();
    if (mode === 'ai' && GG.vsAI && GG.turnNow !== GG.me && kind === 'gomoku' && !over) gomokuAiMove();
  }

  function gomokuEnd(winnerSide, text) {
    endGame(text);
    if (winnerSide == null) { // 和棋
      if (mode === 'online' && online) onlineMarkFinished('draw');
      if (GG.vsAI) recordGame('draw');
      return;
    }
    if (mode === 'online' && online) onlineMarkFinished(winnerSide === 1 ? 'first' : 'second');
    if (GG.vsAI) recordGame(winnerSide === GG.me ? 'win' : 'loss');
  }

  function gomokuUndo() {
    if (!GG.history.length) return;
    const steps = GG.vsAI && GG.history.length >= 2 ? 2 : 1;
    for (let k = 0; k < steps && GG.history.length; k++) {
      const h = GG.history.pop();
      GG.moves.pop();
      GG.bd = Int8Array.from(h.bd);
      GG.turnNow = h.turnNow;
    }
    GG.lastIdx = GG.history.length ? GG.history[GG.history.length - 1].i : null;
    GG.winLine = null;
    over = false; resultText = ''; recorded = false;
    gomokuRender();
  }

  /* ================================================================
     三、围棋（1 黑 / 2 白；level 0-2）
     ================================================================ */
  const GO = {
    bd: null, turn: 1, ko: -1, passes: 0, history: [], moves: [],
    caps: { 1: 0, 2: 0 }, lastIdx: null,
    vsAI: true, level: 1, me: 1,
  };

  const GO_STARS = [[3, 3], [3, 9], [3, 15], [9, 3], [9, 9], [9, 15], [15, 3], [15, 9], [15, 15]];

  function goBuild() {
    boardEl.textContent = '';
    resetBoardClass('go');
    for (let i = 0; i < 361; i++) {
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'ch-sq gopt';
      d.dataset.i = i;
      boardEl.appendChild(d);
    }
    for (const [r, c] of GO_STARS) {
      const star = document.createElement('span');
      star.className = 'go-star';
      star.style.left = ((c + 0.5) / 19 * 100).toFixed(4) + '%';
      star.style.top = ((r + 0.5) / 19 * 100).toFixed(4) + '%';
      boardEl.appendChild(star);
    }
  }
  function goCell(i) { return boardEl.children[i]; }

  function goPaint(i) {
    const el = goCell(i);
    if (!el) return;
    el.className = 'ch-sq gopt';
    el.innerHTML = '';
    const v = GO.bd[i];
    if (v) {
      const sp = document.createElement('span');
      sp.className = 'go-stone ' + (v === 1 ? 'black' : 'white');
      el.appendChild(sp);
    }
  }

  function goRender() {
    for (let i = 0; i < 361; i++) goPaint(i);
    if (GO.lastIdx != null && GO.bd[GO.lastIdx]) {
      const ring = document.createElement('span');
      ring.className = 'go-last';
      goCell(GO.lastIdx).appendChild(ring);
    }
    renderCapturesGo();
  }

  function renderCapturesGo() {
    const mk = (n, cls) => {
      let out = '';
      for (let k = 0; k < n && k < 30; k++) out += '<span class="go-caps ' + cls + '"></span>';
      return out + (n > 30 ? '…' : '');
    };
    capTopEl.innerHTML = mk(GO.caps[2], 'w');
    capBottomEl.innerHTML = mk(GO.caps[1], 'b');
  }

  function goNew(opts) {
    GO.bd = Go.emptyBoard();
    GO.turn = 1; GO.ko = -1; GO.passes = 0;
    GO.history = []; GO.moves = []; GO.caps = { 1: 0, 2: 0 }; GO.lastIdx = null;
    GO.vsAI = opts.vsAI; GO.level = opts.level; GO.me = opts.me ?? 1;
    goBuild();
    goRender();
  }

  function goPlayAt(i) {
    const snap = { bd: Int8Array.from(GO.bd), turn: GO.turn, ko: GO.ko, passes: GO.passes, caps: { ...GO.caps }, lastIdx: GO.lastIdx };
    const r = Go.play(GO.bd, i, GO.turn, GO.ko);
    if (!r.ok) return false;
    GO.history.push(snap);
    GO.moves.push(i);
    GO.caps[GO.turn] += r.captured.length;
    GO.ko = r.ko;
    GO.passes = 0;
    GO.lastIdx = i;
    GO.turn = GO.turn === 1 ? 2 : 1;
    goRender();
    renderStatus();
    if (mode === 'online' && online) onlinePush(); // 先同步，再触发后续
    if (mode === 'ai' && GO.vsAI && GO.turn !== GO.me && kind === 'go' && !over) goAiMove();
    return true;
  }

  async function goAiMove() {
    const epoch = gameEpoch;
    thinking = true;
    renderStatus();
    const aiColor = oppSide('go', GO.me);
    const r = await callAi('go', GO.bd, aiColor, GO.ko, GO.level);
    const fallback = r && (r.pass || r.idx != null) ? r : await Promise.resolve(AI_LOCAL.go(GO.bd, aiColor, GO.ko, GO.level));
    if (epoch !== gameEpoch) return;
    thinking = false;
    if (!fallback || kind !== 'go' || over) { renderStatus(); return; }
    if (fallback.pass || fallback.idx == null) { goPass(true); return; }
    goPlayAt(fallback.idx);
  }

  function goPass(ai) {
    // 手动停一手必须轮到自己；AI 停手（ai=true）不受此限
    if (!ai) {
      if (mode === 'ai' && GO.turn !== GO.me) return;
      if (mode === 'online' && !onlineCanPlay('go')) return;
    }
    GO.history.push({ bd: Int8Array.from(GO.bd), turn: GO.turn, ko: GO.ko, passes: GO.passes, caps: { ...GO.caps }, lastIdx: GO.lastIdx });
    GO.moves.push(-1);
    GO.passes++;
    GO.ko = -1;
    GO.turn = GO.turn === 1 ? 2 : 1;
    GO.lastIdx = null;
    goRender();
    if (mode === 'online' && online) onlinePush(); // 先同步，再判双停
    if (GO.passes >= 2) { goScoreEnd(); return; }
    renderStatus();
    if (!over && mode === 'ai' && GO.vsAI && GO.turn !== GO.me && kind === 'go') goAiMove();
  }

  function goScoreEnd() {
    const t = Go.score(GO.bd);
    const whiteTotal = t.white + Go.KOMI;
    const diff = Math.round(Math.abs(t.black - whiteTotal) * 2) / 2;
    const blackWin = t.black > whiteTotal;
    const text = `黑 ${t.black} 子 · 白 ${whiteTotal} 子（贴 ${Go.KOMI}）—— ` +
      (Math.abs(t.black - whiteTotal) < 1e-9 ? '和棋 🤝' : blackWin ? '黑胜 ' + diff + ' 子' : '白胜 ' + diff + ' 子');
    goRender();
    endGame(text);
    if (mode === 'online' && online) onlineMarkFinished(Math.abs(t.black - whiteTotal) < 1e-9 ? 'draw' : blackWin ? 'first' : 'second');
    if (GO.vsAI) {
      const myIsBlack = GO.me === 1;
      const iWin = blackWin === myIsBlack;
      recordGame(iWin ? 'win' : 'loss');
    }
  }

  function goUndo() {
    if (!GO.history.length) return;
    const steps = GO.vsAI && GO.history.length >= 2 ? 2 : 1;
    for (let k = 0; k < steps && GO.history.length; k++) {
      const h = GO.history.pop();
      GO.moves.pop();
      GO.bd = Int8Array.from(h.bd);
      GO.turn = h.turn; GO.ko = h.ko; GO.passes = h.passes; GO.caps = { ...h.caps };
      GO.lastIdx = h.lastIdx ?? null;
    }
    over = false; resultText = ''; recorded = false;
    goRender();
  }

  /* ================================================================
     四、中国象棋（'r' 红先行 / 'b' 黑；level 0-3）
     ================================================================ */
  const XQ = {
    st: null, history: [], moves: [], selected: -1, targets: [],
    vsAI: true, level: 2, me: 'r', lastMove: null,
  };
  const XQ_CHAR = {
    r: { k: '帥', a: '仕', b: '相', n: '傌', r: '俥', c: '炮', p: '兵' },
    b: { k: '將', a: '士', b: '象', n: '馬', r: '車', c: '砲', p: '卒' },
  };

  const enc = (bd) => bd.map((p) => (p ? (p.c === 'r' ? p.t.charCodeAt(0) : -p.t.charCodeAt(0)) : 0));
  const dec = (arr) => arr.map((v) => {
    if (v === 0) return null;
    return v > 0 ? { t: String.fromCharCode(v), c: 'r' } : { t: String.fromCharCode(-v), c: 'b' };
  });

  function xiangqiBuild() {
    boardEl.textContent = '';
    resetBoardClass('xiangqi');
    for (let i = 0; i < 90; i++) {
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'ch-sq xq';
      d.dataset.i = i;
      boardEl.appendChild(d);
    }
    const river = document.createElement('div');
    river.className = 'ch-xq-river';
    river.innerHTML = '<span>楚 河</span><span>漢 界</span>';
    boardEl.appendChild(river);
  }

  function xiangqiPaint(i) {
    const el = boardEl.children[i];
    if (!el) return;
    el.innerHTML = '';
    const p = XQ.st.bd[i];
    if (!p) return;
    const s = document.createElement('span');
    s.className = 'xq-piece ' + p.c;
    s.textContent = XQ_CHAR[p.c][p.t];
    el.appendChild(s);
  }

  function xiangqiRender() {
    const targets = new Set(XQ.targets.map((m) => m.to));
    for (let i = 0; i < 90; i++) {
      const el = boardEl.children[i];
      if (!el) continue;
      el.classList.toggle('sel', i === XQ.selected);
      el.classList.toggle('target', targets.has(i));
      el.classList.toggle('lastmove', !!XQ.lastMove && (i === XQ.lastMove.from || i === XQ.lastMove.to));
      xiangqiPaint(i);
    }
  }

  function xiangqiNew(opts) {
    XQ.st = Xiangqi.initState();
    XQ.history = [];
    XQ.moves = [];
    XQ.selected = -1; XQ.targets = []; XQ.lastMove = null;
    XQ.vsAI = opts.vsAI;
    XQ.level = opts.level;
    XQ.me = opts.me || 'r';
    xiangqiBuild();
    xiangqiRender();
  }

  async function xiangqiAiMove() {
    const epoch = gameEpoch;
    thinking = true;
    renderStatus();
    const r = await callAi('xiangqi', XQ.st, { level: XQ.level });
    const fallback = r && r.move ? r : await Promise.resolve(AI_LOCAL.xiangqi(XQ.st, { level: XQ.level }));
    if (epoch !== gameEpoch) return;
    thinking = false;
    if (!fallback || !fallback.move || kind !== 'xiangqi' || over) { renderStatus(); return; }
    xiangqiApply(fallback.move);
  }

  function xiangqiApply(m) {
    XQ.history.push({ bd: enc(XQ.st.bd), turn: XQ.st.turn, half: XQ.st.half || 0, key: Xiangqi.positionKey(XQ.st) });
    Xiangqi.makeMove(XQ.st, m);
    XQ.moves.push({ f: m.from, t: m.to });
    XQ.lastMove = { from: m.from, to: m.to };
    XQ.selected = -1; XQ.targets = [];
    render(); // 含棋盘 + 状态栏 + 按钮态
    if (mode === 'online' && online) onlinePush(); // 先同步，再判终局
    const status = Xiangqi.gameStatus(XQ.st, { repetition: xiangqiRepetitions() });
    if (status.over) {
      let text;
      if (status.reason === 'repetition') text = '三次重复局面 —— 和棋 🤝';
      else if (status.reason === 'natural') text = '60 回合无吃子 —— 和棋 🤝';
      else {
        const winner = status.winner === 'r' ? '红方' : '黑方';
        text = XQ.vsAI
          ? (status.winner === XQ.me ? '将死对方 —— 你赢了 🎉' : '被将死 —— 你输了 😵')
          : `${winner}胜 🎉`;
      }
      endGame(text);
      const winIsFirst = status.winner === 'r';
      if (mode === 'online' && online) onlineMarkFinished(status.winner ? (winIsFirst ? 'first' : 'second') : 'draw');
      if (XQ.vsAI) recordGame(status.winner ? (status.winner === XQ.me ? 'win' : 'loss') : 'draw');
      renderStatus();
      return;
    }
    if (mode === 'ai' && XQ.vsAI && XQ.st.turn !== XQ.me && kind === 'xiangqi' && !over) xiangqiAiMove();
  }

  function xiangqiRepetitions() {
    const key = Xiangqi.positionKey(XQ.st);
    let n = 0;
    for (const h of XQ.history) if (h.key === key) n++;
    return n + 1;
  }

  function xiangqiUndo() {
    if (!XQ.history.length) return;
    const steps = XQ.vsAI && XQ.history.length >= 2 ? 2 : 1;
    for (let k = 0; k < steps && XQ.history.length; k++) {
      const h = XQ.history.pop();
      XQ.moves.pop();
      XQ.st.bd = dec(h.bd);
      XQ.st.turn = h.turn;
      XQ.st.half = h.half || 0;
    }
    XQ.selected = -1; XQ.targets = []; XQ.lastMove = null;
    over = false; resultText = ''; recorded = false;
    xiangqiRender();
  }

  /* ================================================================
     棋盘点击分发 / 状态栏 / 按钮
     ================================================================ */
  boardEl.addEventListener('click', (e) => {
    const cell = e.target.closest('[data-i],[data-dp]');
    if (!cell) return;
    if (kind === 'chess') chessOnSquare(+cell.dataset.dp);
    else if (kind === 'gomoku') gomokuClick(+cell.dataset.i);
    else if (kind === 'xiangqi') xiangqiClick(+cell.dataset.i);
    else if (kind === 'go') goClick(+cell.dataset.i);
  });

  function gomokuClick(i) {
    if (over || gameEl.hidden) return;
    if (mode === 'ai' && GG.vsAI && GG.turnNow !== GG.me) return;
    if (mode === 'online' && !onlineCanPlay('gomoku')) return;
    gomokuPlace(i);
  }

  function xiangqiClick(i) {
    if (over || gameEl.hidden) return;
    if (mode === 'ai' && XQ.vsAI && XQ.st.turn !== XQ.me) return;
    if (mode === 'online' && !onlineCanPlay('xiangqi')) return;
    if (XQ.selected >= 0) {
      const m = XQ.targets.find((x) => x.to === i);
      if (m) { xiangqiApply(m); return; }
    }
    const p = XQ.st.bd[i];
    if (p && p.c === XQ.st.turn) {
      XQ.selected = i;
      XQ.targets = Xiangqi.genLegal(XQ.st).filter((x) => x.from === i);
    } else {
      XQ.selected = -1;
      XQ.targets = [];
    }
    xiangqiRender();
  }

  function goClick(i) {
    if (over || gameEl.hidden) return;
    if (mode === 'ai' && GO.vsAI && GO.turn !== GO.me) return;
    if (mode === 'online' && !onlineCanPlay('go')) return;
    goPlayAt(i);
  }

  function startGame(kindKey) {
    onlineCleanup();
    gameEpoch++;
    thinking = false;
    kind = kindKey;
    mode = sel.mode === 'online' ? 'online' : sel.mode === 'local' ? 'local' : 'ai';
    over = false; resultText = ''; recorded = false;
    startTime = Date.now();
    const lvl = sel.level[kind];
    if (kind === 'chess') {
      GC.level = lvl;
      GC.me = sel.side.chess;
      chessNew();
      showGame(modeChipText());
      if (mode === 'ai' && GC.game.turn() !== GC.me) chessAiReply();
    } else if (kind === 'gomoku') {
      GG.me = +sel.side.gomoku;
      GG.vsAI = mode === 'ai';
      GG.level = lvl;
      gomokuNew({ me: GG.me, vsAI: GG.vsAI, level: GG.level });
      showGame(modeChipText());
      if (GG.vsAI && GG.me === 2) gomokuAiMove();
    } else if (kind === 'xiangqi') {
      XQ.me = sel.side.xiangqi;
      XQ.vsAI = mode === 'ai';
      XQ.level = lvl;
      xiangqiNew({ vsAI: XQ.vsAI, level: XQ.level, me: XQ.me });
      showGame(modeChipText());
      if (XQ.vsAI && XQ.me === 'b') xiangqiAiMove();
    } else if (kind === 'go') {
      GO.me = +sel.side.go;
      GO.vsAI = mode === 'ai';
      GO.level = lvl;
      goNew({ vsAI: GO.vsAI, level: GO.level, me: GO.me });
      showGame(modeChipText());
      if (GO.vsAI && GO.me === 2) goAiMove();
    } else if (kind === 'c4') {
      showC4();
    }
  }

  /* 三维四子棋：把独立页面以 ?embed=1 内嵌进来，隐藏它自己的站点出口和标题 */
  function showC4() {
    boardEl.hidden = true;
    // 连棋盘外框一起收掉，否则它继续用 flex:1 抢走高度，iframe 只剩半屏
    const boardFrame = document.querySelector('.ch-boardframe');
    if (boardFrame) boardFrame.hidden = true;
    capTopEl.hidden = true;
    capBottomEl.hidden = true;
    const emb = $('#ch-embed');
    const frame = $('#ch-embed-frame');
    if (frame.src !== new URL('c4/index.html?embed=1', location.href).href) {
      frame.src = 'c4/index.html?embed=1';
    }
    emb.hidden = false;
    showGame(KIND_LABEL.c4 + ' · 双人同屏');
  }

  function modeChipText() {
    if (mode === 'local') return KIND_LABEL[kind] + ' · 双人同屏';
    if (mode === 'online') return KIND_LABEL[kind] + ' · 联机';
    const sideName = SIDE_NAME[kind][currentMySide()];
    return KIND_LABEL[kind] + ' · 人机' + DIFF_LABELS[kind][sel.level[kind]] + ' · 执' + sideName;
  }
  function currentMySide() {
    if (kind === 'chess') return GC.me;
    if (kind === 'gomoku') return GG.me;
    if (kind === 'xiangqi') return XQ.me;
    return GO.me;
  }

  function currentTurnSide() {
    if (kind === 'chess') return GC.game.turn();
    if (kind === 'xiangqi') return XQ.st.turn;
    if (kind === 'gomoku') return GG.turnNow;
    return GO.turn;
  }
  function onlineStatusText() {
    if (!online) return '';
    const room = online.room || {};
    const host = room.host_name || '先手';
    const guest = room.guest_name || '后手';
    if (room.status === 'waiting') return '等待对手加入 — 把房间码 ' + online.code + ' 发给对方';
    if (room.status === 'closed') return '房间已关闭';
    if (room.status === 'abandoned') return '对手已离开房间';
    if (room.status === 'finished') return room.result ? onlineResultText(room.result) : '对局结束';
    const mySide = onlineMySide(kind);
    const turn = currentTurnSide();
    const piece = SIDE_NAME[kind][turn] || '';
    if (mySide == null) return host + ' ⚔ ' + guest + ' · 观战中';
    return host + ' ⚔ ' + guest + ' · ' + (String(turn) === String(mySide) ? '你走（' + piece + '）' : '对方走（' + piece + '）');
  }

  function renderStatus() {
    let s = '';
    if (over) s = resultText;
    else if (mode === 'online') s = onlineStatusText();
    else if (kind === 'chess') {
      if (mode === 'ai') s = GC.thinking ? 'AI 思考中…' : (GC.game.turn() === GC.me ? '你的回合' : 'AI 回合');
    } else if (kind === 'gomoku') {
      s = thinking ? 'AI 思考中…' : (GG.vsAI ? (GG.turnNow === GG.me ? '你的回合（' + SIDE_NAME.gomoku[GG.me] + '）' : 'AI 回合') : (GG.turnNow === 1 ? '黑方回合' : '白方回合'));
    } else if (kind === 'xiangqi') {
      s = thinking ? 'AI 思考中…' : (XQ.vsAI ? (XQ.st.turn === XQ.me ? '你的回合（' + SIDE_NAME.xiangqi[XQ.me] + '）' : 'AI 回合') : (XQ.st.turn === 'r' ? '红方回合' : '黑方回合'));
    } else if (kind === 'go') {
      s = thinking ? 'AI 思考中…' : (GO.vsAI ? (GO.turn === GO.me ? '你的回合（' + SIDE_NAME.go[GO.me] + '）' : 'AI 回合') : (GO.turn === 1 ? '黑方回合' : '白方回合'));
    }
    if (!over && s && !(mode === 'online' && online && online.room?.status !== 'playing')) {
      if (kind === 'go' && GO.passes > 0) s += ` · 对方已停一手，再停一手即终局`;
      if (kind === 'chess') {
        const san = GC.game.sanHistory();
        if (san.length) s += ` · 上一步 ${san[san.length - 1]}`;
      }
      if (kind === 'gomoku' && GG.moves.length) {
        const i = GG.moves[GG.moves.length - 1];
        s += ` · 上一手 (${((i / 15) | 0) + 1},${(i % 15) + 1})`;
      }
      if (kind === 'xiangqi' && XQ.lastMove) s += ` · 上一步 (${Math.floor(XQ.lastMove.from / 9) + 1},${XQ.lastMove.from % 9 + 1})->(${Math.floor(XQ.lastMove.to / 9) + 1},${XQ.lastMove.to % 9 + 1})`;
    }
    statusEl.textContent = s;
    updateButtons();
  }

  function render() {
    if (EMBED_KINDS.includes(kind)) { updateButtons(); return; }
    if (kind === 'chess') chessRender();
    else if (kind === 'gomoku') gomokuRender();
    else if (kind === 'xiangqi') xiangqiRender();
    else if (kind === 'go') goRender();
    updateButtons();
    renderStatus();
  }

  function updateButtons() {
    const flipBtn = $('#ch-flip');
    const restartBtn = $('#ch-restart');
    const undoBtn = $('#ch-undo');
    const resignBtn = $('#ch-resign');
    // 内嵌棋种自己带一整套操作按钮（悔棋/提示/重开/全屏），顶栏只留退出与日夜
    if (EMBED_KINDS.includes(kind)) {
      flipBtn.hidden = true;
      restartBtn.hidden = true;
      undoBtn.hidden = true;
      resignBtn.hidden = true;
      $('#ch-pass').hidden = true;
      return;
    }
    const spectating = mode === 'online' && (!online || !online.seat);
    flipBtn.hidden = kind !== 'chess';
    restartBtn.hidden = mode === 'online';
    undoBtn.hidden = mode === 'online'; // 联机禁悔棋；人机撤两步、双人同屏撤一步
    resignBtn.hidden = mode === 'local' || spectating;
    $('#ch-pass').hidden = kind !== 'go' || spectating;
    const hist = kind === 'chess' ? GC.game.moveCount()
      : kind === 'gomoku' ? GG.history.length
        : kind === 'xiangqi' ? XQ.history.length
          : kind === 'go' ? GO.history.length : 0;
    undoBtn.disabled = thinking || GC.thinking || over || !hist;
    resignBtn.disabled = over;
    // 停一手只在轮到自己时可用（观战/等待/对方回合都灰掉）
    const passBtn = $('#ch-pass');
    if (passBtn) {
      passBtn.disabled = over || (mode === 'online' ? !onlineCanPlay('go') : (mode === 'ai' ? GO.turn !== GO.me : false));
    }
  }

  function endGame(text) {
    over = true;
    resultText = text;
    freezeClock();
    showDialog('对局结束', text);
    renderStatus();
  }

  /* ---------- 战绩上报（人机 / 联机；双人同屏不记） ---------- */
  function recordGame(result) {
    if (recorded || mode === 'local' || !result) return;
    recorded = true;
    const seconds = Math.floor((Date.now() - startTime) / 1000);
    let movesN = 0;
    if (kind === 'chess') movesN = GC.game.moveCount();
    else if (kind === 'gomoku') movesN = GG.moves.length;
    else if (kind === 'xiangqi') movesN = XQ.moves.length;
    else if (kind === 'go') movesN = GO.moves.filter((x) => x >= 0).length;
    let side = currentMySide();
    let difficulty = mode === 'online' ? 'online' : String(sel.level[kind]);
    if (mode === 'online' && online?.seat) side = sideOf(kind, online.seat);
    recordResult(kind, result, difficulty, String(side), movesN, seconds);
  }
  async function recordResult(kindKey, result, difficulty, side, moves, seconds) {
    if (!cloudSb) return;
    try {
      await cloudSb.from('chess_results').insert({
        kind: kindKey,
        name: myName() || '游客',
        result,
        difficulty,
        side,
        moves: Math.min(moves, 9999),
        seconds: Math.min(seconds, 86399),
        user_id: cloudUser?.id || null,
      });
    } catch (e) {
      console.warn('[棋] 战绩上报失败：', e?.message || e);
    }
  }

  /* ---------- 按钮动作 ---------- */
  $('#ch-exit').addEventListener('click', () => {
    onlineLeave();
    onlineCleanup();
    kind = null;
    showLauncher();
    refreshLb();
  });
  $('#ch-undo').addEventListener('click', () => {
    if (mode === 'online' || thinking || GC.thinking || over) return;
    if (kind === 'chess') {
      if (!GC.game.moveCount()) return;
      GC.game.undo();
      if (mode === 'ai' && GC.game.turn() !== GC.me && GC.game.moveCount()) GC.game.undo();
      GC.selected = -1; GC.selMoves = []; GC.selPiece = null;
      GC.thinking = false;
      over = false; resultText = ''; recorded = false;
      chessRender();
      renderStatus();
    } else if (kind === 'gomoku') gomokuUndo();
    else if (kind === 'xiangqi') xiangqiUndo();
    else if (kind === 'go') goUndo();
  });
  $('#ch-resign').addEventListener('click', () => {
    if (over) return;
    if (mode === 'ai') {
      recordGame('loss');
      endGame('你认输了 —— AI 获胜');
    } else if (mode === 'online' && online && online.seat) {
      const winnerSeat = online.seat === 'first' ? 'second' : 'first';
      onlineMarkFinished(winnerSeat);
      endGame('你认输了 —— 对方胜');
    } else if (mode === 'local') {
      const loserName = kind === 'chess' ? (GC.game.turn() === 'w' ? '白方' : '黑方')
        : kind === 'gomoku' ? (GG.turnNow === 1 ? '黑方' : '白方')
          : kind === 'xiangqi' ? (XQ.st.turn === 'r' ? '红方' : '黑方')
            : (GO.turn === 1 ? '黑方' : '白方');
      endGame(loserName + '认输 —— ' + (loserName === '白方' ? '黑方' : loserName === '黑方' ? '白方' : loserName === '红方' ? '黑方' : '红方') + '胜');
    }
  });
  $('#ch-pass').addEventListener('click', () => { if (kind === 'go' && !over) goPass(false); });
  $('#ch-restart')?.addEventListener('click', () => { if (kind && mode !== 'online') startGame(kind); });
  $('#ch-flip').addEventListener('click', () => { if (kind === 'chess') { flipped = !flipped; chessRender(); } });
  $('#ch-fs').addEventListener('click', async () => {
    const api = gameEl.requestFullscreen || gameEl.webkitRequestFullscreen;
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      const p = exit.call(document);
      if (p && p.then) { p.then(renderFs).catch(renderFs); }
      setTimeout(renderFs, 120);
    } else if (api) {
      try {
        await Promise.race([
          api.call(gameEl),
          new Promise((_, rej) => setTimeout(() => rej(new Error('fs-timeout')), 800)),
        ]);
        setTimeout(renderFs, 60);
      } catch { /* 拒绝即忽略：对局视图本已铺满 */ }
    }
  });
  function renderFs() { fitBoard(); }
  document.addEventListener('fullscreenchange', () => { renderFs(); });

  /* ---------- 日 / 夜 ---------- */
  const themeBtn = $('#ch-theme');
  function renderTheme() {
    if (themeBtn) {
      const light = document.documentElement.dataset.theme === 'light';
      themeBtn.textContent = light ? '🌙' : '☀';
      themeBtn.title = light ? '切换到雨夜' : '切换到夏日';
    }
  }
  themeBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    store.set('site-theme', next);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = next === 'light' ? '#faf8f5' : '#0a0a0b';
    renderTheme();
  });
  renderTheme();

  /* ---------- 尺寸 ---------- */
  /* 棋盘尺寸：取棋盘框（顶栏 / 吃子条之外）的可用宽高较小者。
     旧实现让顶栏也吃 --skw（由 100vh 推出）的宽度，横屏手机上顶栏被压成 220px、
     换行成 194px 高，棋盘只剩 200px，底部还被 overflow:hidden 裁掉。 */
  function fitBoard() {
    if (gameEl.hidden) return;
    const frame = boardEl.parentElement;
    if (!frame) return;
    const gcs = getComputedStyle(gameEl);
    const fcs = getComputedStyle(frame);
    const gPadX = (parseFloat(gcs.paddingLeft) || 0) + (parseFloat(gcs.paddingRight) || 0);
    const gPadY = (parseFloat(gcs.paddingTop) || 0) + (parseFloat(gcs.paddingBottom) || 0);
    const fPadX = (parseFloat(fcs.paddingLeft) || 0) + (parseFloat(fcs.paddingRight) || 0);
    const fPadY = (parseFloat(fcs.paddingTop) || 0) + (parseFloat(fcs.paddingBottom) || 0);
    const gap = parseFloat(gcs.rowGap) || 0;
    const kids = [...gameEl.children].filter((el) => getComputedStyle(el).display !== 'none');
    const topbar = gameEl.querySelector('.ch-topbar');
    const strips = kids.filter((el) => el.classList.contains('ch-capstrip'));
    let usedH = gPadY + gap * Math.max(0, kids.length - 1);
    if (topbar) usedH += topbar.offsetHeight;
    for (const s of strips) usedH += s.offsetHeight;
    const availW = Math.max(0, gameEl.clientWidth - gPadX - fPadX);
    const availH = Math.max(0, gameEl.clientHeight - usedH - fPadY);
    const ratio = kind === 'xiangqi' ? 9 / 10 : 1; // 宽 / 高
    const w = Math.min(availW, availH * ratio);
    if (!(w > 0)) return;
    const wq = Math.floor(w);
    const hq = Math.round(wq / ratio);
    // 木框贴着棋盘收窄，不再整屏拉出一大块空木纹
    frame.style.width = (wq + fPadX) + 'px';
    boardEl.style.width = wq + 'px';
    boardEl.style.height = hq + 'px';
    boardEl.style.setProperty('--ch-piece', (wq / 8 * 0.74).toFixed(1) + 'px');
    boardEl.style.setProperty('--gk-stone', (wq / 15 * 0.72).toFixed(1) + 'px');
    boardEl.style.setProperty('--xq-piece', (Math.min(wq, hq * 9 / 10) / 9 * 0.82).toFixed(1) + 'px');
    boardEl.style.setProperty('--go-stone', (wq / 19 * 0.92).toFixed(1) + 'px');
  }
  let fitRaf = 0;
  function scheduleFit() {
    if (fitRaf) return;
    fitRaf = requestAnimationFrame(() => { fitRaf = 0; fitBoard(); });
  }
  window.addEventListener('resize', scheduleFit);
  window.addEventListener('orientationchange', scheduleFit);
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(scheduleFit);
    ro.observe(boardEl.parentElement);
    ro.observe(document.querySelector('.ch-topbar'));
  }

  /* ================================================================
     联机（四棋通用 board_rooms）
     state 为局面真相：chess={fen}，xiangqi={bd,turn,half}，
     gomoku={bd}，go={bd,turn,ko,passes,caps}。moves 为着法列表。
     ================================================================ */
  const roomInitialState = (k) => ({
    chess: () => ({ fen: START_FEN }),
    xiangqi: () => { const st = Xiangqi.initState(); return { bd: enc(st.bd), turn: st.turn, half: 0 }; },
    gomoku: () => ({ bd: Array.from(Gomoku.emptyBoard()) }),
    go: () => ({ bd: Array.from(Go.emptyBoard()), turn: 1, ko: -1, passes: 0, caps: { 1: 0, 2: 0 } }),
  })[k]();

  function localRoomState(k) {
    let state;
    if (k === 'chess') state = { fen: GC.game.fen() };
    else if (k === 'xiangqi') state = { bd: enc(XQ.st.bd), turn: XQ.st.turn, half: XQ.st.half || 0 };
    else if (k === 'gomoku') state = { bd: Array.from(GG.bd), turn: GG.turnNow };
    else state = { bd: Array.from(GO.bd), turn: GO.turn, ko: GO.ko, passes: GO.passes, caps: { ...GO.caps } };
    return online ? { ...state, rev: online.rev || 0 } : state;
  }
  function localRoomMoves(k) {
    if (k === 'chess') return GC.game.sanHistory();
    if (k === 'xiangqi') return XQ.moves.slice();
    if (k === 'gomoku') return GG.moves.slice();
    return GO.moves.slice();
  }

  /* 把云端局面接到本地（含 lastMove / 回合推导） */
  function adoptRoomState(k, state, moves) {
    if (k === 'chess') {
      if (state?.fen && GC.game.fen() !== state.fen) {
        GC.game.load(state.fen);
        GC.selected = -1; GC.selMoves = []; GC.selPiece = null;
      }
    } else if (k === 'xiangqi') {
      if (state?.bd) {
        const bd = dec(state.bd);
        if (JSON.stringify(enc(XQ.st.bd)) !== JSON.stringify(state.bd) || XQ.st.turn !== state.turn) {
          XQ.st.bd = bd;
          XQ.st.turn = state.turn || 'r';
          XQ.st.half = state.half || 0;
          XQ.selected = -1; XQ.targets = [];
        }
      }
      XQ.moves = Array.isArray(moves) ? moves.slice() : [];
      XQ.lastMove = movesTail(moves);
    } else if (k === 'gomoku') {
      // 着法列表必须整份接住：只接 bd 的话，本地 moves 只剩自己走的几步，
      // 再推上去时对方按 moves.length 推回合就会算反（五子棋曾因此串回合）。
      GG.moves = Array.isArray(moves) ? moves.slice() : [];
      if (state?.bd) {
        const bd = Int8Array.from(state.bd);
        const changed = !GG.bd || bd.length !== GG.bd.length || bd.some((v, j) => v !== GG.bd[j]);
        if (changed) GG.bd = bd;
        if (changed || state.turn) {
          GG.turnNow = state.turn || (GG.moves.length % 2 ? 2 : 1);
        }
      }
      const tail = movesTail(moves);
      GG.lastIdx = tail != null && tail >= 0 ? tail : null;
    } else if (k === 'go') {
      if (state?.bd) {
        const bd = Int8Array.from(state.bd);
        const bdDiff = !GO.bd || bd.length !== GO.bd.length || bd.some((v, j) => v !== GO.bd[j]);
        // 停一手不改棋盘：回合或停着数变了也要接住
        if (bdDiff || GO.turn !== (state.turn || 1) || GO.passes !== (state.passes || 0)) {
          GO.bd = bd;
          GO.turn = state.turn || 1;
          GO.ko = state.ko ?? -1;
          GO.passes = state.passes || 0;
          GO.caps = { 1: state.caps?.[1] || 0, 2: state.caps?.[2] || 0 };
        }
      }
      GO.moves = Array.isArray(moves) ? moves.slice() : [];
      const tail = movesTail(moves);
      GO.lastIdx = tail != null && tail >= 0 ? tail : null;
    }
  }
  function movesTail(moves) {
    if (!moves || !moves.length) return null;
    const t = moves[moves.length - 1];
    if (typeof t === 'number') return t;
    if (typeof t === 'object') return { from: t.f, to: t.t };
    return null;
  }

  function sideOf(k, seat) {
    const first = { chess: 'w', xiangqi: 'r', gomoku: 1, go: 1 }[k];
    return seat === 'first' ? first : oppSide(k, first);
  }

  /* 联机权限：观战（seat=null）、等待开局、非自己回合都不允许落子 */
  function onlineCanPlay(k) {
    if (!online || !online.seat || online.room?.status !== 'playing') return false;
    const s = sideOf(k, online.seat);
    if (k === 'chess') return GC.game.turn() === s;
    if (k === 'xiangqi') return XQ.st.turn === s;
    if (k === 'gomoku') return GG.turnNow === s;
    return GO.turn === s;
  }
  function onlineMySide(k) {
    return online && online.seat ? sideOf(k, online.seat) : null;
  }

  async function waitCloud() {
    if (cloudSb) return true;
    await Promise.race([cloudReady, new Promise((r) => setTimeout(r, 4000))]);
    return Boolean(cloudSb);
  }

  let creating = false;
  async function createRoom() {
    if (!(await waitCloud())) { showDialog('联机不可用', '云端未连接，检查网络后再试。'); return; }
    if (creating) return;
    const k = sel.kind;
    const name = await ensureName();
    const mySeatSide = sel.side[k];
    const firstSide = { chess: 'w', xiangqi: 'r', gomoku: 1, go: 1 }[k];
    const iAmFirst = String(mySeatSide) === String(firstSide);
    creating = true;
    if (createBtn) createBtn.disabled = true;
    try {
      const hostSeat = iAmFirst ? 'first' : 'second';
      const { data, error } = await cloudSb.rpc('board_room_chess_create', {
        p_kind: k,
        p_host_name: name,
        p_host_side: String(mySeatSide),
        p_host_seat: hostSeat,
        p_state: roomInitialState(k),
        p_moves: [],
      });
      if (error || !data?.room || !data?.token) {
        showDialog('创建失败', error?.message || '云端没有返回房间凭证，请稍后再试。');
        return;
      }
      rememberAuth(data.room.code, data.seat, data.token, data.role);
      startBoardOnline(data.room.code, data.seat, data.room, data.token);
    } finally {
      creating = false;
      if (createBtn) createBtn.disabled = false;
    }
  }

  async function joinRoom() {
    if (!(await waitCloud())) { showDialog('联机不可用', '云端未连接，检查网络后再试。'); return; }
    if (creating) return;
    const code = ($('#ch-code-input').value || '').trim().toUpperCase();
    if (!code) { showDialog('先输入房间码', '房间码在对方对局顶栏显示。'); return; }

    // 本标签页此前建房/入座留下的凭证：向服务端恢复，不信任 console 里手改的座位。
    const saved = recalledAuth(code);
    if (saved?.token) {
      const { data: restored, error: restoreError } = await cloudSb.rpc('board_room_chess_snapshot', {
        p_code: code, p_token: saved.token,
      });
      if (!restoreError && restored?.room) {
        startBoardOnline(code, restored.seat || null, restored.room, saved.token);
        return;
      }
      forgetAuth(code);
    }

    const name = await ensureName();
    const { data, error } = await cloudSb.rpc('board_room_chess_join', { p_code: code, p_name: name });
    if (error) { showDialog('加入失败', error.message); return; }
    if (!data?.room) { showDialog('房间不存在', '检查一下房间码？'); return; }
    const room = data.room;
    if (room.status === 'closed' || room.status === 'abandoned') {
      showDialog(room.status === 'closed' ? '房间已关闭' : '对手已离开房间',
        '请让对方重新创建一张牌桌。');
      return;
    }
    if (!data.token) { showDialog('加入失败', '云端没有返回房间凭证，请刷新后重试。'); return; }
    rememberAuth(code, data.seat, data.token, data.role);

    if (room.status === 'finished' && !data.seat) {
      showDialog('这局已经结束', (body) => {
        const p = document.createElement('p');
        p.className = 'ch-dialog-note';
        p.textContent = '对局已经结束，你可以进去看看终局，或者回启动器开新局。';
        body.appendChild(p);
        const foot = document.createElement('div');
        foot.className = 'ch-actions';
        const ok = document.createElement('button');
        ok.className = 'ch-btn primary'; ok.type = 'button'; ok.textContent = '看终局';
        ok.addEventListener('click', () => { closeDialog(); startBoardOnline(code, null, room, data.token); });
        foot.appendChild(ok); body.appendChild(foot);
      });
      return;
    }
    if (data.seat) { startBoardOnline(code, data.seat, room, data.token); return; }

    // 已经有两个棋手（或座位被抢）→ 观战，明确告知，不要让人以为自己在下棋
    showDialog('以观战身份进入', (body) => {
      const p = document.createElement('p');
      p.className = 'ch-dialog-note';
      p.textContent = '房间里已经有两名棋手：' + (room.host_name || '先手') + ' vs ' + (room.guest_name || '后手') + '。走子会同步，你只能看，不能落子。';
      body.appendChild(p);
      const foot = document.createElement('div');
      foot.className = 'ch-actions';
      const ok = document.createElement('button');
      ok.className = 'ch-btn primary'; ok.type = 'button'; ok.textContent = '开始观战';
      ok.addEventListener('click', () => { closeDialog(); startBoardOnline(code, null, room, data.token); });
      foot.appendChild(ok); body.appendChild(foot);
    });
  }

  /* 每房间凭证只保存在本标签页；服务端只存哈希，无法从前端伪造座位。 */
  function authKey(code) { return 'ch-auth2-' + code; }
  function rememberAuth(code, seat, token, role) {
    if (!code || !token) return;
    try { sessionStorage.setItem(authKey(code), JSON.stringify({ seat, token, role })); } catch { /* 静默 */ }
  }
  function recalledAuth(code) {
    try {
      const data = JSON.parse(sessionStorage.getItem(authKey(code)) || 'null');
      return data?.token ? data : null;
    } catch { return null; }
  }
  function forgetAuth(code) {
    try { sessionStorage.removeItem(authKey(code)); } catch { /* 静默 */ }
  }

  function startBoardOnline(code, seat, room, token) {
    onlineCleanup();
    gameEpoch++;
    kind = room.kind;
    mode = 'online';
    over = false; resultText = ''; recorded = false;
    flipped = seat === 'second';
    startTime = Date.now();
    online = {
      code, kind, seat, token, poll: null, room, finishedShown: false,
      rev: Number(room.revision ?? room.state?.rev) || 0,
      pushing: false,
      pendingPush: false,
    };
    thinking = false;
    const mySide = seat ? sideOf(kind, seat) : null;
    if (kind === 'chess') {
      GC.game = new ChessGame();
      GC.selected = -1; GC.selMoves = []; GC.selPiece = null; GC.thinking = false;
      chessBuild();
    } else if (kind === 'xiangqi') {
      // 联机必须关掉 AI：否则上一局人机的 vsAI / me 残留，会自动替对手走子
      XQ.vsAI = false; XQ.me = mySide || 'r';
      XQ.st = Xiangqi.initState(); XQ.history = []; XQ.moves = [];
      XQ.selected = -1; XQ.targets = []; XQ.lastMove = null;
      xiangqiBuild();
    } else if (kind === 'gomoku') {
      GG.vsAI = false; GG.me = mySide || 1;
      GG.bd = Gomoku.emptyBoard(); GG.history = []; GG.moves = [];
      GG.lastIdx = null; GG.winLine = null; GG.turnNow = 1;
      gomokuBuild();
    } else if (kind === 'go') {
      GO.vsAI = false; GO.me = mySide || 1;
      GO.bd = Go.emptyBoard(); GO.history = []; GO.moves = [];
      GO.turn = 1; GO.ko = -1; GO.passes = 0; GO.caps = { 1: 0, 2: 0 }; GO.lastIdx = null;
      goBuild();
    }
    adoptRoomState(kind, room.state, room.moves);
    showGame(KIND_LABEL[kind] + ' · 联机 · ' + (seat ? (seat === 'first' ? '先手' : '后手') : '观战'));
    roomChip.hidden = false;
    roomChip.textContent = '房间 ' + code;
    if (cloudSb && token) {
      const session = online;
      online.poll = setInterval(async () => {
        if (!cloudSb || document.hidden || online !== session) return;
        const { data, error } = await cloudSb.rpc('board_room_chess_snapshot', {
          p_code: code, p_token: token,
        });
        if (!error && data?.room) onlineOnRoom(data.room);
      }, 2000);
    }
    render();
  }

  function onlineOnRoom(room) {
    if (!online || gameEl.hidden || kind !== online.kind) return;
    const incomingRev = Number(room.revision ?? room.state?.rev) || 0;
    if (incomingRev < (online.rev || 0)) return;
    online.rev = Math.max(online.rev || 0, incomingRev);
    online.room = room;
    adoptRoomState(kind, room.state, room.moves);
    const status = kind === 'chess' ? GC.game.status() : null;
    if ((room.status === 'closed' || room.status === 'abandoned') && !over) {
      over = true;
      if (!online.finishedShown) {
        online.finishedShown = true;
        endGame(room.status === 'closed' ? '房间已关闭' : '对手离开了房间');
      }
      render();
      return;
    }
    if (room.status === 'finished' && !over) {
      over = true;
      if (!online.finishedShown) {
        online.finishedShown = true;
        endGame(onlineResultText(room.result));
      }
      // 对方标记的终局也要上报我自己的战绩
      if (online.seat && !recorded && room.result) {
        recorded = true;
        recordResult(online.kind, room.result === 'draw' ? 'draw' : room.result === online.seat ? 'win' : 'loss',
          'online', String(sideOf(online.kind, online.seat)), 0, Math.floor((Date.now() - startTime) / 1000));
      }
    } else if (status && status.over && !over && !online.finishedShown) {
      online.finishedShown = true;
      endGame(room.result ? onlineResultText(room.result) : chessStatusText(status));
    }
    render();
  }

  function onlineResultText(r) {
    if (!r) return '对局结束';
    const host = online.room?.host_name || '先手';
    const guest = online.room?.guest_name || '后手';
    const firstLabel = { chess: '白', xiangqi: '红', gomoku: '黑', go: '黑' }[kind];
    if (r === 'draw') return '和棋 🤝';
    const winnerName = r === 'first' ? `${host}（${firstLabel}）` : `${guest}（${oppSideName(kind, firstLabel)}）`;
    return `${winnerName} 获胜 🎉`;
  }
  function oppSideName(k, s) {
    return ({ 白: '黑', 黑: '白', 红: '黑' })[s] || s;
  }

  function onlinePush() {
    // 观战者（没有座位）绝不写局面：否则点一下棋盘就会改掉对局真相
    if (!online || !cloudSb || !online.token || over || !online.seat) return;
    if (online.room?.status !== 'playing') return;
    online.pendingPush = true;
    if (!online.pushing) flushOnlinePush();
  }

  async function flushOnlinePush() {
    const session = online;
    if (!session || !cloudSb || !session.token || session.pushing || !session.pendingPush) return;
    session.pushing = true;
    session.pendingPush = false;
    const expectedRevision = session.rev || 0;
    const state = localRoomState(session.kind);
    const moves = localRoomMoves(session.kind);
    const { data, error } = await cloudSb.rpc('board_room_chess_move', {
      p_code: session.code,
      p_token: session.token,
      p_expected_revision: expectedRevision,
      p_state: state,
      p_moves: moves,
    });
    if (online !== session) return;
    session.pushing = false;
    if (error) {
      console.warn('[棋] 走子同步失败：', error.message);
      if (/revision|not in play|not this player/i.test(error.message || '')) {
        const { data: fresh } = await cloudSb.rpc('board_room_chess_snapshot', {
          p_code: session.code, p_token: session.token,
        });
        if (online === session && fresh?.room) onlineOnRoom(fresh.room);
        return;
      }
      session.pendingPush = true;
      setTimeout(() => {
        if (online === session && session.pendingPush) flushOnlinePush();
      }, 1500);
      return;
    }
    const nextRev = Number(data?.revision ?? data?.state?.rev) || 0;
    if (session.pendingPush) {
      session.rev = Math.max(session.rev || 0, nextRev);
      flushOnlinePush();
      return;
    }
    if (data) onlineOnRoom(data);
  }

  function onlineMarkFinished(result) {
    if (!online || !cloudSb || !online.token || !result || !online.seat) return;
    if (online.room && online.room.status === 'finished') return;
    online.pendingPush = false;
    online.room = { ...(online.room || {}), status: 'finished', result };
    cloudSb.rpc('board_room_chess_finish', {
      p_code: online.code,
      p_token: online.token,
      p_result: result,
      p_state: localRoomState(online.kind),
      p_moves: localRoomMoves(online.kind),
    }).then(({ data, error }) => {
      if (error) console.warn('[棋] 终局同步失败：', error.message);
      else if (data && online) onlineOnRoom(data);
    });
    // 上报自己的战绩
    if (online.seat && !recorded) {
      recorded = true;
      recordResult(online.kind, result === 'draw' ? 'draw' : result === online.seat ? 'win' : 'loss', 'online', String(sideOf(online.kind, online.seat)), 0, Math.floor((Date.now() - startTime) / 1000));
    }
  }

  /* 主动退出：告诉云端这张桌子散了，免得对方一直等 */
  function onlineLeave() {
    if (!online || !cloudSb || !online.token || !online.seat) return;
    const st = online.room?.status;
    if (st !== 'waiting' && st !== 'playing') return;
    cloudSb.rpc('board_room_chess_leave', {
      p_code: online.code,
      p_token: online.token,
    }).then(({ error }) => {
      if (error) console.warn('[棋] 退出房间同步失败：', error.message);
    });
  }

  function onlineCleanup() {
    if (online) {
      if (online.poll) clearInterval(online.poll);
      online = null;
    }
    roomChip.hidden = true;
  }

  function genCode() {
    const abc = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    let s = '';
    for (let i = 0; i < 12; i++) s += abc[(Math.random() * abc.length) | 0];
    return s;
  }

  /* ================================================================
     启动器
     ================================================================ */
  const sel = store.get('ch-sel-v2', null) || {
    kind: 'chess', mode: 'ai',
    side: { chess: 'w', xiangqi: 'r', gomoku: 1, go: 1 },
    level: { chess: 2, xiangqi: 2, gomoku: 1, go: 1 },
  };
  if (!sel.side || !sel.level) { sel.side = { chess: 'w', xiangqi: 'r', gomoku: 1, go: 1 }; sel.level = { chess: 2, xiangqi: 2, gomoku: 1, go: 1 }; }

  const DIFF_CHIPS = {
    chess: [['0', '新手'], ['1', '业余'], ['2', '棋手'], ['3', '大师']],
    xiangqi: [['0', '入门'], ['1', '初级'], ['2', '中级'], ['3', '高级']],
    gomoku: [['0', '简单'], ['1', '中等'], ['2', '困难']],
    go: [['0', '简单'], ['1', '中等'], ['2', '困难']],
  };
  const diffWrap = $('#sel-diff');
  const diffWrapBox = $('#sel-diff-wrap');
  const sideWrap = $('#sel-side-wrap');
  const sideLabel = $('#sel-side-label');
  const onlineWrap = $('#sel-online-wrap');
  const startBtn = $('#ch-start');
  const createBtn = $('#ch-create');
  const joinBtn = $('#ch-join');

  function renderSel() {
    const isC4 = sel.kind === 'c4';
    // 三维四子棋只做双人同屏：选它时把模式拉回来，并把另外两项置灰
    if (isC4 && sel.mode !== 'local') sel.mode = 'local';
    for (const b of document.querySelectorAll('#sel-kind .ch-chip')) b.classList.toggle('on', b.dataset.v === sel.kind);
    for (const b of document.querySelectorAll('#sel-mode .ch-chip')) {
      b.classList.toggle('on', b.dataset.v === sel.mode);
      const locked = isC4 && b.dataset.v !== 'local';
      b.disabled = locked;
      b.title = locked ? '三维四子棋暂不支持该模式' : '';
    }
    const isAi = sel.mode === 'ai';
    const isOnline = sel.mode === 'online';
    const c4Tip = $('#c4-tip');
    if (c4Tip) c4Tip.hidden = !isC4;
    // 难度只对人机有意义；双人同屏不需要执子（两边同一个屏幕）；联机的「我执」= 我的座位
    diffWrapBox.hidden = !isAi;
    sideWrap.hidden = sel.mode === 'local';
    onlineWrap.hidden = !isOnline;
    startBtn.hidden = isOnline;
    startBtn.textContent = isC4 ? '开始对弈 →' : sel.mode === 'local' ? '开始双人同屏 →' : '开始对弈 →';
    sideLabel.textContent = isOnline ? '我执（对方执另一边）' : '我执';
    if (createBtn && SIDE_NAME[sel.kind]) {
      const sideName = SIDE_NAME[sel.kind][sel.side[sel.kind]];
      createBtn.textContent = '✚ 创建房间（我执' + sideName + '）';
    }
    if (joinBtn) joinBtn.disabled = false;
    // 执子 chips（四棋都有）
    const sideDiv = $('#sel-side');
    sideDiv.textContent = '';
    for (const [v, label] of Object.entries(SIDE_LABELS[sel.kind] || {})) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ch-chip' + (String(sel.side[sel.kind]) === v ? ' on' : '');
      b.dataset.v = v;
      b.textContent = label;
      b.addEventListener('click', () => {
        sel.side[sel.kind] = sel.kind === 'chess' || sel.kind === 'xiangqi' ? v : +v;
        store.set('ch-sel-v2', sel);
        renderSel();
      });
      sideDiv.appendChild(b);
    }
    // 难度 chips
    diffWrap.textContent = '';
    for (const [v, label] of DIFF_CHIPS[sel.kind] || []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ch-chip' + (String(sel.level[sel.kind]) === v ? ' on' : '');
      b.dataset.v = v;
      b.textContent = label;
      b.addEventListener('click', () => {
        sel.level[sel.kind] = +v;
        store.set('ch-sel-v2', sel);
        renderSel();
      });
      diffWrap.appendChild(b);
    }
    store.set('ch-sel-v2', sel);
  }
  for (const b of document.querySelectorAll('#sel-kind .ch-chip')) {
    b.addEventListener('click', () => { sel.kind = b.dataset.v; renderSel(); });
  }
  for (const b of document.querySelectorAll('#sel-mode .ch-chip')) {
    b.addEventListener('click', () => { sel.mode = b.dataset.v; renderSel(); });
  }

  $('#ch-start').addEventListener('click', async () => {
    if (sel.mode === 'online') { await createRoom(); return; }
    startGame(sel.kind);
  });

  // 联机房间控件
  $('#ch-create').addEventListener('click', createRoom);
  $('#ch-join').addEventListener('click', joinRoom);
  $('#ch-code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(); });
  roomChip.addEventListener('click', async () => {
    if (!online) return;
    try {
      await navigator.clipboard.writeText(online.code);
      roomChip.textContent = '已复制 ' + online.code;
      setTimeout(() => { roomChip.textContent = '房间 ' + online.code; }, 1200);
    } catch { /* 剪贴板不可用则忽略 */ }
  });

  /* ================================================================
     排行榜（chess_results + get_chess_leaderboard RPC）
     ================================================================ */
  const lbModal = $('#ch-lb');
  let lbTab = 'chess';
  function lbRenderTabs() {
    const tabs = $('#lb-tabs');
    tabs.textContent = '';
    for (const k of KINDS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ch-chip' + (lbTab === k ? ' on' : '');
      b.textContent = KIND_LABEL[k];
      b.addEventListener('click', () => { lbTab = k; lbRenderTabs(); refreshLb(); });
      tabs.appendChild(b);
    }
  }
  async function refreshLb() {
    const body = $('#lb-body');
    const note = $('#lb-note');
    if (!body) return;
    if (!cloudSb) {
      body.innerHTML = '<p class="ch-lb-empty">云端未连接，暂时拿不到排行榜。</p>';
      if (note) note.textContent = '';
      return;
    }
    body.innerHTML = '<p class="ch-lb-empty">加载中…</p>';
    const { data, error } = await cloudSb.rpc('get_chess_leaderboard', { p_kind: lbTab });
    if (error) {
      body.innerHTML = '<p class="ch-lb-empty">排行榜暂不可用（' + (error.message || '数据库未更新') + '）。</p>';
      if (note) note.textContent = '';
      return;
    }
    if (!data || !data.length) {
      body.innerHTML = '<p class="ch-lb-empty">还没有人上榜 —— 打完一局人机或联机就能上榜。</p>';
      if (note) note.textContent = '';
      return;
    }
    const meName = myName();
    const rows = data.map((r, i) => {
      const rate = r.games > 0 ? Math.round((r.wins / r.games) * 100) : 0;
      const me = meName && r.name === meName ? ' class="me"' : '';
      return `<tr${me}><td>${i + 1}</td><td>${escapeHtml(r.name)}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td>${rate}%</td></tr>`;
    }).join('');
    body.innerHTML = `<table class="ch-lb-table"><thead><tr><th>#</th><th>昵称</th><th>胜</th><th>平</th><th>负</th><th>胜率</th></tr></thead><tbody>${rows}</tbody></table>`;
    if (note) note.textContent = `按胜场排序 · ${KIND_LABEL[lbTab]}共 ${data.reduce((a, r) => a + r.games, 0)} 局`;
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const lbBtn = $('#ch-lb-btn');
  if (lbBtn) lbBtn.addEventListener('click', () => { lbModal.hidden = false; lbRenderTabs(); refreshLb(); });
  const lbClose = $('#lb-close');
  if (lbClose) lbClose.addEventListener('click', () => { lbModal.hidden = true; });
  if (lbModal) lbModal.addEventListener('click', (e) => { if (e.target === lbModal) lbModal.hidden = true; });

  /* ---------- 键盘 ---------- */
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (!modalEl().hidden || (lbModal && !lbModal.hidden)) {
      if (e.key === 'Escape' || e.key === 'Enter') { closeDialog(); if (lbModal) lbModal.hidden = true; }
      return;
    }
    if (gameEl.hidden) return;
    if (kind !== 'chess') {
      if (e.key === 'Escape') {
        if (document.fullscreenElement || document.webkitFullscreenElement) return;
        $('#ch-exit').click();
      }
      return;
    }
    const step = { ArrowUp: -8, ArrowDown: 8, ArrowLeft: -1, ArrowRight: 1 };
    if (e.key in step) {
      e.preventDefault();
      const curDisp = GC.kbCursor >= 0 ? GC.kbCursor : (flipped ? 63 : 56);
      const nextDisp = curDisp + step[e.key];
      if (nextDisp < 0 || nextDisp > 63) return;
      if ((step[e.key] === -1 || step[e.key] === 1) && (nextDisp >> 3) !== (curDisp >> 3)) return;
      GC.kbCursor = nextDisp;
      boardEl.children[nextDisp]?.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (GC.kbCursor < 0) GC.kbCursor = flipped ? 63 : 56;
      chessOnSquare(GC.kbCursor);
    } else if (e.key === 'Escape') {
      if (document.fullscreenElement || document.webkitFullscreenElement) return;
      $('#ch-exit').click();
    }
  });

  /* ---------- 启动 ---------- */
  let cloudReadyResolve = null;
  const cloudReady = new Promise((r) => { cloudReadyResolve = r; });
  async function initCloud() {
    if (!isConfigured()) { cloudReadyResolve(); return; }
    try {
      const sb = await getSupabase();
      if (!sb) return;
      cloudSb = sb;
      cloudReadyResolve();
      const { data } = await sb.auth.getSession();
      cloudUser = data?.session?.user ? {
        id: data.session.user.id,
        name: data.session.user.user_metadata?.display_name || data.session.user.email?.split('@')[0] || '用户',
      } : null;
    } catch { /* 静默 */ }
    finally { cloudReadyResolve(); }
  }
  /* 深链接：/tools/chess/?kind=c4 直接选中对应棋类（旧 connect4 地址跳转过来用） */
  (function applyKindParam() {
    const want = new URLSearchParams(location.search).get('kind');
    if (!want || !KIND_LABEL[want]) return;
    sel.kind = want;
    if (EMBED_KINDS.includes(want)) sel.mode = 'local';
    store.set('ch-sel-v2', sel);
  })();

  renderSel();
  initCloud();
})();
