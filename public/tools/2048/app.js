/* ============================================================
   纸感 2048
   tiles 数组是唯一真相，DOM 只负责画。
   走一步 = 改 tiles 里的 r/c/v（逻辑落地） → 再把位置/数字同步到 DOM。
   合并的两个动作（被吞块滑过去消失、幸存块鼓一下）只是视觉延迟，
   逻辑值在 move() 里就已经改完，所以连打不会算错。
   ============================================================ */
(function () {
  'use strict';

  var N = 4;
  var MOVE_MS = 130;      // 与 style.css 里 .gd-tile 的 transition 对齐
  var SWIPE_MIN = 22;     // 起手位移超过这个像素才算一次滑动
  var SAVE_KEY = 'game2048:v1';
  var REC_KEY = 'game2048:records:v1';

  var boardEl = document.getElementById('gd-board');
  var cellsEl = document.getElementById('gd-cells');
  var tilesEl = document.getElementById('gd-tiles');
  var scoreEl = document.getElementById('gd-score');
  var stepsEl = document.getElementById('gd-steps');
  var bestEl = document.getElementById('gd-best');
  var undoBtn = document.getElementById('gd-undo');
  var newBtn = document.getElementById('gd-new');
  var statBest = document.getElementById('gd-stat-best');
  var statMax = document.getElementById('gd-stat-max');
  var statGames = document.getElementById('gd-stat-games');
  var modalEl = document.getElementById('gd-modal');
  var cardTitle = document.getElementById('gd-card-title');
  var cardBody = document.getElementById('gd-card-body');
  var cardActions = document.getElementById('gd-card-actions');

  var tiles = [];          // { id, v, r, c, el, in, timer }
  var score = 0;
  var steps = 0;
  var won = false;
  var over = false;
  var history = [];        // 撤销栈：只存数值与坐标
  var rec = { best: 0, max: 0, games: 0 };
  var uid = 0;
  var cellSize = 0;
  var gapSize = 0;

  var dying = [];          // 待移除的被吞块：{ el, timer }
  var pointer = null;

  /* ---------------- 存储 ---------------- */

  function readJSON(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }
  function writeJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* 隐私模式 */ }
  }

  function loadRecords() {
    var raw = readJSON(REC_KEY);
    if (raw && typeof raw === 'object') {
      rec.best = Math.max(0, Number(raw.best) || 0);
      rec.max = Math.max(0, Number(raw.max) || 0);
      rec.games = Math.max(0, Number(raw.games) || 0);
    }
  }
  function saveRecords() { writeJSON(REC_KEY, rec); }

  function save() {
    writeJSON(SAVE_KEY, {
      t: tiles.map(function (t) { return [t.v, t.r, t.c]; }),
      s: score,
      n: steps,
      w: won ? 1 : 0,
      o: over ? 1 : 0
    });
  }

  function load() {
    var raw = readJSON(SAVE_KEY);
    if (!raw || !Array.isArray(raw.t) || !raw.t.length) return false;
    var list = [];
    var seen = {};
    for (var i = 0; i < raw.t.length; i++) {
      var a = raw.t[i];
      if (!Array.isArray(a) || a.length !== 3) continue;
      var v = Number(a[0]) || 0;
      var r = Math.round(Number(a[1]));
      var c = Math.round(Number(a[2]));
      if (v < 2 || r < 0 || r >= N || c < 0 || c >= N) continue;
      var key = r + ':' + c;
      if (seen[key]) continue;
      seen[key] = 1;
      list.push({ id: ++uid, v: v, r: r, c: c });
    }
    if (!list.length) return false;
    tiles = list;
    score = Math.max(0, Number(raw.s) || 0);
    steps = Math.max(0, Number(raw.n) || 0);
    won = !!raw.w;
    over = !!raw.o;
    return true;
  }

  /* ---------------- 视图 ---------------- */

  function buildCells() {
    cellsEl.innerHTML = '';
    for (var i = 0; i < N * N; i++) cellsEl.appendChild(document.createElement('i'));
  }

  function fontFor(v) {
    var len = String(v).length;
    var k = len <= 2 ? 0.44 : len === 3 ? 0.36 : len === 4 ? 0.29 : 0.235;
    return Math.max(12, Math.round(cellSize * k));
  }

  function place(t) {
    if (!t.el || !cellSize) return;
    var step = cellSize + gapSize;
    t.el.style.width = cellSize + 'px';
    t.el.style.height = cellSize + 'px';
    t.el.style.transform =
      'translate3d(' + Math.round(t.c * step) + 'px,' + Math.round(t.r * step) + 'px,0)';
  }

  function paint(t) {
    if (!t.el) return;
    t.in.textContent = String(t.v);
    t.in.dataset.v = t.v;
    t.in.style.fontSize = fontFor(t.v) + 'px';
    place(t);
  }

  function ensureEl(t, silent) {
    if (t.el) return t;
    var el = document.createElement('div');
    el.className = 'gd-tile is-fresh';
    var inner = document.createElement('div');
    inner.className = 'gd-tile__in';
    el.appendChild(inner);
    t.el = el;
    t.in = inner;
    tilesEl.appendChild(el);
    paint(t);
    if (!silent) {
      inner.classList.add('is-new');
      setTimeout(function () { inner.classList.remove('is-new'); }, 220);
    }
    // 首帧别从左上角滑过来
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { el.classList.remove('is-fresh'); });
    });
    return t;
  }

  function measure() {
    var w = boardEl.clientWidth;
    if (!w) return;
    gapSize = Math.max(7, Math.round(w * 0.026));
    boardEl.style.setProperty('--gap', gapSize + 'px');
    cellSize = (w - gapSize * (N + 1)) / N;
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i];
      if (!t.el) continue;
      t.in.style.fontSize = fontFor(t.v) + 'px';
      place(t);
    }
  }

  function updateHUD(jump) {
    scoreEl.textContent = String(score);
    stepsEl.textContent = String(steps);
    bestEl.textContent = String(rec.best);
    statBest.textContent = String(rec.best);
    statMax.textContent = rec.max ? String(rec.max) : '—';
    statGames.textContent = String(rec.games);
    undoBtn.disabled = history.length === 0;
    if (jump) {
      scoreEl.classList.remove('is-up');
      void scoreEl.offsetWidth;
      scoreEl.classList.add('is-up');
    }
  }

  /* ---------------- 棋盘逻辑 ---------------- */

  function gridOf() {
    var g = [];
    for (var r = 0; r < N; r++) {
      g.push([]);
      for (var c = 0; c < N; c++) g[r].push(null);
    }
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i];
      g[t.r][t.c] = t;
    }
    return g;
  }

  function emptyCells() {
    var g = gridOf();
    var out = [];
    for (var r = 0; r < N; r++) {
      for (var c = 0; c < N; c++) if (!g[r][c]) out.push([r, c]);
    }
    return out;
  }

  function maxTile() {
    var m = 0;
    for (var i = 0; i < tiles.length; i++) if (tiles[i].v > m) m = tiles[i].v;
    return m;
  }

  function addRandom() {
    var empty = emptyCells();
    if (!empty.length) return null;
    var pick = empty[Math.floor(Math.random() * empty.length)];
    var t = { id: ++uid, v: Math.random() < 0.9 ? 2 : 4, r: pick[0], c: pick[1] };
    tiles.push(t);
    ensureEl(t);
    return t;
  }

  function linesFor(dir) {
    var out = [];
    for (var i = 0; i < N; i++) {
      var line = [];
      for (var j = 0; j < N; j++) {
        if (dir === 'left') line.push([i, j]);
        else if (dir === 'right') line.push([i, N - 1 - j]);
        else if (dir === 'up') line.push([j, i]);
        else line.push([N - 1 - j, i]);
      }
      out.push(line);
    }
    return out;
  }

  function canMove() {
    if (tiles.length < N * N) return true;
    var g = gridOf();
    for (var r = 0; r < N; r++) {
      for (var c = 0; c < N; c++) {
        var t = g[r][c];
        if (!t) return true;
        if (c + 1 < N && g[r][c + 1] && g[r][c + 1].v === t.v) return true;
        if (r + 1 < N && g[r + 1][c] && g[r + 1][c].v === t.v) return true;
      }
    }
    return false;
  }

  function snapshot() {
    return {
      t: tiles.map(function (x) { return { v: x.v, r: x.r, c: x.c }; }),
      s: score,
      n: steps,
      w: won
    };
  }

  /* 视觉上的延迟清理：先把上次残留收干净，免得连打时旧块停在半路 */
  function clearDying() {
    for (var i = 0; i < dying.length; i++) {
      clearTimeout(dying[i].timer);
      if (dying[i].el) dying[i].el.remove();
    }
    dying.length = 0;
  }

  function pushDying(el) {
    if (!el) return;
    var item = { el: el, timer: 0 };
    item.timer = setTimeout(function () {
      el.remove();
      var i = dying.indexOf(item);
      if (i >= 0) dying.splice(i, 1);
    }, MOVE_MS + 40);
    dying.push(item);
  }

  /* 合并块的数字是延迟落屏的，连打前先把它们补上 */
  function settleValues() {
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i];
      if (t.timer) {
        clearTimeout(t.timer);
        t.timer = 0;
        paint(t);
      }
    }
  }

  function buzz(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* 忽略 */ }
  }

  /* ---------------- 走一步 ---------------- */

  function move(dir) {
    if (over) return;
    clearDying();
    settleValues();

    var before = snapshot();
    var g = gridOf();
    var lines = linesFor(dir);
    var absorbed = [];
    var merged = [];
    var moved = false;
    var gained = 0;

    for (var li = 0; li < lines.length; li++) {
      var line = lines[li];
      var seq = [];
      for (var k = 0; k < line.length; k++) {
        var cell = g[line[k][0]][line[k][1]];
        if (cell) seq.push(cell);
      }
      var slot = 0;
      var last = null;
      for (var si = 0; si < seq.length; si++) {
        var t = seq[si];
        if (last && last.merged !== true && last.v === t.v) {
          // 合到 last 所在的位置：被吞的滑过去，幸存者翻倍
          var tgt = line[slot - 1];
          if (t.r !== tgt[0] || t.c !== tgt[1]) { t.r = tgt[0]; t.c = tgt[1]; }
          absorbed.push(t);
          last.v *= 2;
          last.merged = true;
          gained += last.v;
          merged.push(last);
          moved = true;
        } else {
          var dst = line[slot];
          if (t.r !== dst[0] || t.c !== dst[1]) moved = true;
          t.r = dst[0];
          t.c = dst[1];
          t.merged = false;
          last = t;
          slot++;
        }
      }
    }

    if (!moved) {
      boardEl.classList.remove('is-bump');
      void boardEl.offsetWidth;
      boardEl.classList.add('is-bump');
      if (!over && !canMove()) {
        over = true;
        save();
        showOver();
      }
      return;
    }

    // 逻辑落地：被吞的已经不是棋子了
    for (var ai = 0; ai < absorbed.length; ai++) {
      var idx = tiles.indexOf(absorbed[ai]);
      if (idx >= 0) tiles.splice(idx, 1);
    }
    score += gained;
    steps++;
    history.push(before);
    if (history.length > 60) history.shift();

    // 活块滑到新位置（被吞的也滑，滑完再撤）
    for (var i = 0; i < tiles.length; i++) place(tiles[i]);
    for (var j = 0; j < absorbed.length; j++) {
      place(absorbed[j]);
      if (absorbed[j].el) pushDying(absorbed[j].el);
    }

    // 合并块：先滑到位，再改数字并鼓一下
    for (var m = 0; m < merged.length; m++) {
      (function (tile) {
        if (tile.timer) clearTimeout(tile.timer);
        tile.timer = setTimeout(function () {
          tile.timer = 0;
          if (!tile.el) return;
          paint(tile);
          tile.in.classList.remove('is-pop');
          void tile.in.offsetWidth;
          tile.in.classList.add('is-pop');
        }, MOVE_MS);
      })(merged[m]);
    }

    addRandom();

    var top = maxTile();
    if (top > rec.max) { rec.max = top; saveRecords(); }
    if (score > rec.best) { rec.best = score; saveRecords(); }

    updateHUD(gained > 0);
    save();
    if (gained > 0) buzz(8);

    if (!won && top >= 2048) {
      won = true;
      if (!canMove()) over = true;
      save();
      showWin();
      return;
    }
    if (!canMove()) {
      over = true;
      save();
      showOver();
    }
  }

  /* ---------------- 开新局 / 撤销 ---------------- */

  function clearBoard() {
    clearDying();
    for (var i = 0; i < tiles.length; i++) {
      if (tiles[i].timer) clearTimeout(tiles[i].timer);
      if (tiles[i].el) tiles[i].el.remove();
    }
    tiles = [];
  }

  function newGame() {
    clearBoard();
    score = 0;
    steps = 0;
    won = false;
    over = false;
    history = [];
    rec.games += 1;
    saveRecords();
    hideCard();
    addRandom();
    addRandom();
    updateHUD(false);
    save();
  }

  function undo() {
    if (!history.length) return;
    clearBoard();
    var s = history.pop();
    score = s.s;
    steps = s.n;
    won = s.w;
    over = false;
    tiles = s.t.map(function (o) {
      return { id: ++uid, v: o.v, r: o.r, c: o.c };
    });
    for (var i = 0; i < tiles.length; i++) ensureEl(tiles[i], true);
    measure();
    hideCard();
    updateHUD(false);
    save();
  }

  /* ---------------- 卡片 ---------------- */

  function hideCard() {
    modalEl.hidden = true;
    modalEl.onkeydown = null;
  }

  function showCard(title, html, actions) {
    cardTitle.textContent = title;
    cardBody.innerHTML = html;
    cardActions.innerHTML = '';
    for (var i = 0; i < actions.length; i++) {
      var a = actions[i];
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'gd-abtn' + (a.primary ? ' primary' : '');
      b.textContent = a.label;
      (function (fn) { b.addEventListener('click', fn); })(a.onClick);
      cardActions.appendChild(b);
    }
    modalEl.hidden = false;
    var buttons = cardActions.querySelectorAll('button');
    modalEl.onkeydown = function (ev) {
      if (ev.key !== 'Tab' || !buttons.length) return;
      var first = buttons[0], last = buttons[buttons.length - 1];
      if (ev.shiftKey && document.activeElement === first) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && document.activeElement === last) {
        ev.preventDefault();
        first.focus();
      }
    };
    if (buttons[0]) setTimeout(function () { buttons[0].focus(); }, 0);
  }

  function continueAfterWin() {
    hideCard();
    if (!canMove()) {
      over = true;
      save();
      showOver();
    }
  }

  function showWin() {
    showCard(
      '拼到 2048 了',
      '<p class="big">' + score + '</p><p class="muted">' + steps + ' 步拼出 2048，还能接着往上打。</p>',
      [
        { label: '继续往上打', primary: true, onClick: continueAfterWin },
        { label: '重开一局', onClick: newGame }
      ]
    );
  }

  function showOver() {
    showCard(
      '挤不动了',
      '<p class="big">' + score + '</p><p class="muted">最大块 ' + maxTile() + '，走了 ' + steps + ' 步。</p>',
      [
        { label: '撤销一步', onClick: undo },
        { label: '重开一局', primary: true, onClick: newGame }
      ]
    );
  }

  /* ---------------- 输入 ---------------- */

  function onKey(ev) {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    var tag = (ev.target && ev.target.tagName) || '';
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
    if (!modalEl.hidden) return;
    var key = (ev.key || '').toLowerCase();
    var map = {
      arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right',
      w: 'up', s: 'down', a: 'left', d: 'right'
    };
    if (map[key]) {
      ev.preventDefault();
      move(map[key]);
      return;
    }
    if (key === 'z') { ev.preventDefault(); undo(); return; }
    if (key === 'r') { ev.preventDefault(); newGame(); }
  }

  function bindPointer() {
    boardEl.addEventListener('pointerdown', function (ev) {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      pointer = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
      try { boardEl.setPointerCapture(ev.pointerId); } catch (e) { /* 老浏览器 */ }
    });

    boardEl.addEventListener('pointerup', function (ev) {
      if (!pointer || ev.pointerId !== pointer.id) return;
      var dx = ev.clientX - pointer.x;
      var dy = ev.clientY - pointer.y;
      pointer = null;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_MIN) return;
      if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 'right' : 'left');
      else move(dy > 0 ? 'down' : 'up');
    });

    boardEl.addEventListener('pointercancel', function () { pointer = null; });

    // 触摸时别让浏览器插一手（部分安卓会补发 click/滚动）
    boardEl.addEventListener('touchmove', function (ev) {
      if (ev.cancelable) ev.preventDefault();
    }, { passive: false });
  }

  /* ---------------- 启动 ---------------- */

  function init() {
    loadRecords();
    buildCells();

    var restored = load();
    if (restored && over) {
      // 上一局已经结束，回来直接开新局，别一进门就顶着结束卡片
      restored = false;
    }
    if (restored) {
      for (var i = 0; i < tiles.length; i++) ensureEl(tiles[i], true);
      var top0 = maxTile();
      if (top0 > rec.max) rec.max = top0;
      if (score > rec.best) rec.best = score;
      saveRecords();
    } else {
      tiles = [];
      score = 0;
      steps = 0;
      won = false;
      over = false;
      rec.games += 1;
      saveRecords();
      addRandom();
      addRandom();
      save();
    }

    updateHUD(false);
    measure();

    if (window.ResizeObserver) {
      new ResizeObserver(function () { measure(); }).observe(boardEl);
    } else {
      window.addEventListener('resize', measure);
    }

    if (newBtn) newBtn.addEventListener('click', newGame);
    if (undoBtn) undoBtn.addEventListener('click', undo);
    document.addEventListener('keydown', onKey);
    bindPointer();

    // 字体加载完宽度可能变一点点，再量一次
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(measure).catch(function () {});
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
