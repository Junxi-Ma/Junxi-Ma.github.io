/* ============================================================
   random-picker — 随机选择器
   六个场景共用一套「抽样 + 揭晓」的骨架：
     · 随机数   —— 区间内取样，可选去重 / 排序
     · 转盘     —— Canvas 画扇区，CSS 旋转停在指针下
     · 抽签     —— 名单里抽人，可记已抽、不重复
     · 抛硬币   —— 3D 翻面 + 正反统计
     · 掷骰子   —— D4…D20，六面画点阵
     · 洗牌     —— Fisher-Yates 打乱列表

   随机源优先用 Web Crypto（无模偏差的拒绝采样），拿不到时退回
   Math.random。所有计算在本机完成，不发起任何网络请求。
   ============================================================ */
(() => {
  'use strict';

  /* ============================================================
     0 · 基础设施
     ============================================================ */

  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const cryptoObj = window.crypto || window.msCrypto;
  const hasCrypto = !!(cryptoObj && typeof cryptoObj.getRandomValues === 'function');
  const rndBuf = hasCrypto ? new Uint32Array(2) : null;
  const TWO32 = 4294967296;
  const TWO53 = 9007199254740992;

  /**
   * [min, max] 闭区间内的整数，两端概率相同。
   * 有 Web Crypto 时用拒绝采样：直接对 2^32 取模会让区间不能整除
   * 2^32 时前面的数概率略高，抽签场景放大到几万次才看得出来，
   * 但既然能一次做对就不留这个尾巴。
   */
  function randInt(min, max) {
    const range = max - min + 1;
    if (range <= 1) return min;
    if (!hasCrypto || !Number.isSafeInteger(range) || range > TWO53) {
      return min + Math.floor(Math.random() * range);
    }
    const space = range <= TWO32 ? TWO32 : TWO53;
    const limit = space - (space % range);
    let x;
    do {
      cryptoObj.getRandomValues(rndBuf);
      x = space === TWO32
        ? rndBuf[0]
        : (rndBuf[0] & 0x1fffff) * TWO32 + rndBuf[1];
    } while (x >= limit);
    return min + (x % range);
  }

  /** 真正取模（JS 的 % 对负数返回负值，转盘角度要用这个） */
  const mod = (n, m) => ((n % m) + m) % m;

  /** 一行一个，也可以逗号 / 顿号 / 分号分隔；重复项按第一次出现的顺序保留 */
  function parseList(text) {
    const seen = new Set();
    const out = [];
    text
      .split(/[\n\r,，、;；]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((s) => {
        if (seen.has(s)) return;
        seen.add(s);
        out.push(s);
      });
    return out;
  }

  /**
   * 转盘条目：选项后面可以用 * 跟权重，例如「火锅*3」。
   * 不写权重按 1 算；同名选项的权重累加。
   * 返回 [{ text, weight }]，weight 恒为正数。
   */
  function parseWheelItems(text) {
    const map = new Map();
    text
      .split(/[\n\r,，、;；]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((raw) => {
        let name = raw;
        let weight = 1;
        const m = raw.match(/^(.+?)\s*[*×]\s*(\d+(?:\.\d+)?)$/);
        if (m) {
          name = m[1].trim();
          const w = Number(m[2]);
          if (Number.isFinite(w) && w > 0) weight = Math.min(999, w);
        }
        if (!name) return;
        map.set(name, (map.get(name) || 0) + weight);
      });
    return [...map.entries()].map(([t, weight]) => ({ text: t, weight }));
  }

  /** 权重显示：整数不带小数点，小数留一位 */
  const fmtWeight = (w) => (Number.isInteger(w) ? String(w) : String(Math.round(w * 10) / 10));

  function debounce(fn, ms) {
    let t = 0;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  function flash(btn, text, ms = 1400) {
    if (!btn) return;
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = text;
    clearTimeout(btn._flash);
    btn._flash = setTimeout(() => {
      btn.textContent = btn.dataset.label;
    }, ms);
  }

  async function copyText(text, btn) {
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
    }
    flash(btn, ok ? '已复制 ✓' : '复制失败');
    return ok;
  }

  function bindEnter(el, fn) {
    if (!el) return;
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        fn();
      }
    });
  }

  /** 让一个容器像按钮一样：可点、可回车、可空格 */
  function bindActivate(el, fn) {
    if (!el) return;
    el.addEventListener('click', fn);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fn();
      }
    });
  }

  /* ============================================================
     1 · 状态与持久化
     只存输入和抽签进度；不存结果 —— 结果没有留下来展示的必要，
     而且「刷新后还能看到上次的数字」反而会让人以为那是新抽的。
     ============================================================ */

  const STORE_KEY = 'randpicker:v1';

  const DEFAULTS = {
    tab: 'number',
    num: { min: 1, max: 100, count: 1, unique: false, sort: false },
    wheel: { items: '火锅*3\n烧烤*2\n日料*2\n面馆\n食堂\n点外卖' },
    draw: { items: '张一鸣\n李思远\n王浩然\n陈晓\n刘洋', done: [], noRepeat: true },
    coin: { head: '正', tail: '反', heads: 0, tails: 0 },
    dice: { count: 2, sides: 6 },
    shuffle: { items: '打扫卫生\n倒垃圾\n擦桌子\n拖地' },
  };

  function loadState() {
    let raw = {};
    try {
      raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null') || {};
    } catch {
      raw = {};
    }
    const merged = {
      tab: typeof raw.tab === 'string' ? raw.tab : DEFAULTS.tab,
      num: { ...DEFAULTS.num, ...(raw.num || {}) },
      wheel: { ...DEFAULTS.wheel, ...(raw.wheel || {}) },
      draw: { ...DEFAULTS.draw, ...(raw.draw || {}) },
      coin: { ...DEFAULTS.coin, ...(raw.coin || {}) },
      dice: { ...DEFAULTS.dice, ...(raw.dice || {}) },
      shuffle: { ...DEFAULTS.shuffle, ...(raw.shuffle || {}) },
    };
    if (!Array.isArray(merged.draw.done)) merged.draw.done = [];
    if (typeof merged.coin.heads !== 'number' || merged.coin.heads < 0) merged.coin.heads = 0;
    if (typeof merged.coin.tails !== 'number' || merged.coin.tails < 0) merged.coin.tails = 0;
    return merged;
  }

  const state = loadState();

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch {
      /* 隐私模式下 localStorage 可能直接抛错，功能不受影响 */
    }
  }

  /* ============================================================
     2 · 场景切换
     ============================================================ */

  const tabs = Array.from(document.querySelectorAll('.rp-tab'));
  const panels = Array.from(document.querySelectorAll('.rp-panel'));

  function setTab(name, opts = {}) {
    if (!tabs.some((t) => t.dataset.panel === name)) name = 'number';

    tabs.forEach((tab) => {
      const on = tab.dataset.panel === name;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
      if (on && opts.focus) tab.focus();
    });

    panels.forEach((panel) => {
      panel.hidden = panel.id !== `panel-${name}`;
    });

    state.tab = name;
    save();

    /* 面板从 display:none 恢复后 clientWidth 才有值，必须下一帧画。
       包一层箭头函数：直接把 layoutWheel 交给 rAF 会把时间戳塞进
       force 参数，白白多画一次。 */
    if (name === 'wheel') requestAnimationFrame(() => layoutWheel());
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => setTab(tab.dataset.panel));
    tab.addEventListener('keydown', (e) => {
      const i = tabs.indexOf(tab);
      let next = -1;
      if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = tabs.length - 1;
      else return;
      e.preventDefault();
      setTab(tabs[next].dataset.panel, { focus: true });
    });
  });

  /* ============================================================
     3 · 01 随机数
     ============================================================ */

  const numEls = {
    min: $('num-min'),
    max: $('num-max'),
    count: $('num-count'),
    unique: $('num-unique'),
    sort: $('num-sort'),
    go: $('num-go'),
    copy: $('num-copy'),
    result: $('num-result'),
    meta: $('num-meta'),
    note: $('num-note'),
  };

  const NUM_NOTE = '整数，含两端。回车也能生成。';
  let lastNumbers = [];
  let numTimer = 0;

  function readNumForm() {
    const toInt = (el) => {
      const raw = el.value.trim();
      return raw === '' ? NaN : Math.round(Number(raw));
    };
    return {
      min: toInt(numEls.min),
      max: toInt(numEls.max),
      count: toInt(numEls.count),
      unique: numEls.unique.checked,
      sort: numEls.sort.checked,
    };
  }

  function validateNum(cfg) {
    if (!Number.isFinite(cfg.min) || !Number.isFinite(cfg.max)) return '最小值和最大值都要填整数';
    if (!Number.isFinite(cfg.count) || cfg.count < 1) return '生成个数至少为 1';
    if (cfg.count > 100) return '一次最多生成 100 个';
    if (cfg.min > cfg.max) return '最小值不能大于最大值';
    if (!Number.isSafeInteger(cfg.min) || !Number.isSafeInteger(cfg.max)) {
      return '数值超出可处理范围，换个常规大小';
    }
    if (cfg.unique && cfg.count > cfg.max - cfg.min + 1) {
      return `不重复的话最多只能取 ${cfg.max - cfg.min + 1} 个`;
    }
    return '';
  }

  function sampleNumbers(cfg) {
    const { min, max, count, unique } = cfg;
    const range = max - min + 1;

    if (!unique) {
      const out = [];
      for (let i = 0; i < count; i++) out.push(randInt(min, max));
      return out;
    }

    /* 区间不大时洗一副牌再取前 k 张；极大区间改用 Set 碰撞采样，
       避免为了一次抽号建一个上亿长度的数组 */
    if (range <= 200000) {
      const pool = new Array(range);
      for (let i = 0; i < range; i++) pool[i] = min + i;
      for (let i = 0; i < count; i++) {
        const j = i + randInt(0, range - 1 - i);
        const t = pool[i];
        pool[i] = pool[j];
        pool[j] = t;
      }
      return pool.slice(0, count);
    }

    const set = new Set();
    while (set.size < count) set.add(randInt(min, max));
    return Array.from(set);
  }

  function renderNumbers(values, rolling) {
    const box = numEls.result;
    box.replaceChildren();
    box.classList.toggle('is-many', values.length > 4);
    box.classList.toggle('is-rolling', !!rolling);
    for (const v of values) {
      const span = document.createElement('span');
      span.className = 'rp-num';
      span.textContent = v;
      box.appendChild(span);
    }
  }

  function finishNumbers(values, cfg) {
    lastNumbers = values;
    const span = cfg.max - cfg.min + 1;
    numEls.meta.textContent = `${cfg.min} – ${cfg.max}（共 ${span} 个整数）· ${
      cfg.unique ? '不重复' : '可重复'
    } · ${cfg.sort ? '已排序' : '随机顺序'}`;
  }

  function generateNumbers() {
    const cfg = readNumForm();
    const err = validateNum(cfg);
    if (err) {
      numEls.note.textContent = err;
      numEls.note.classList.add('is-err');
      return;
    }
    numEls.note.textContent = NUM_NOTE;
    numEls.note.classList.remove('is-err');

    const values = sampleNumbers(cfg);
    const final = cfg.sort ? values.slice().sort((a, b) => a - b) : values;
    const spin = () => randInt(cfg.min, cfg.max);

    clearInterval(numTimer);

    if (reduceMotion.matches) {
      renderNumbers(final, false);
      finishNumbers(final, cfg);
      state.num = cfg;
      save();
      return;
    }

    /* 先滚几帧，让「刚掷出来」这件事有个交代，最后定格在真实结果 */
    let ticks = 0;
    renderNumbers(final.map(spin), true);
    numTimer = setInterval(() => {
      ticks += 1;
      if (ticks >= 8) {
        clearInterval(numTimer);
        renderNumbers(final, false);
        finishNumbers(final, cfg);
        state.num = cfg;
        save();
        return;
      }
      renderNumbers(final.map(spin), true);
    }, 48);
  }

  function fillNumberForm() {
    const n = state.num;
    numEls.min.value = String(n.min);
    numEls.max.value = String(n.max);
    numEls.count.value = String(n.count);
    numEls.unique.checked = !!n.unique;
    numEls.sort.checked = !!n.sort;
  }

  function syncNumForm() {
    const cfg = readNumForm();
    numEls.note.textContent = NUM_NOTE;
    numEls.note.classList.remove('is-err');
    if (Number.isFinite(cfg.min) && Number.isFinite(cfg.max) && cfg.min <= cfg.max) {
      state.num = cfg;
      save();
    }
  }

  numEls.go.addEventListener('click', generateNumbers);
  numEls.copy.addEventListener('click', () => {
    if (!lastNumbers.length) {
      numEls.note.textContent = '先生成再复制';
      numEls.note.classList.add('is-err');
      return;
    }
    copyText(lastNumbers.join(' '), numEls.copy);
  });
  [numEls.min, numEls.max, numEls.count].forEach((el) => {
    el.addEventListener('input', syncNumForm);
    bindEnter(el, generateNumbers);
  });
  [numEls.unique, numEls.sort].forEach((el) => el.addEventListener('change', syncNumForm));

  /* ============================================================
     4 · 02 转盘
     ============================================================ */

  const wheelEls = {
    items: $('wheel-items'),
    go: $('wheel-go'),
    reset: $('wheel-reset'),
    note: $('wheel-note'),
    result: $('wheel-result'),
    stage: $('wheel-stage'),
    canvas: $('wheel-canvas'),
  };

  const WHEEL_DEFAULT = DEFAULTS.wheel.items;
  const WHEEL_MAX = 24;
  const WHEEL_MAX_PX = 420;
  /* 扇区色相在主色附近的偏移。原先用正弦摆动，块数能被 4 整除时
     第 0 块和第 2 块会算出同一个色相 + 同一个明度，两块颜色完全一样；
     改成固定步进表，相邻永远不同色。 */
  const WHEEL_HUE_STEPS = [-40, 12, 32, -18, 40, -8, 20, -30];

  let wheelList = [];
  let wheelRot = 0;
  let wheelSpinning = false;
  let wheelTimer = 0;

  function cssHue() {
    const h = Number(getComputedStyle(root).getPropertyValue('--hue'));
    return Number.isFinite(h) && h > 0 ? h : 165;
  }

  /** 按可用宽度裁字，超长加省略号 */
  function fitText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    let s = text;
    while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
    return `${s}…`;
  }

  /** 每块占的弧度：权重 / 总权重 × 2π */
  function wheelSpans() {
    const total = wheelList.reduce((s, it) => s + it.weight, 0) || 1;
    return wheelList.map((it) => (it.weight / total) * Math.PI * 2);
  }

  function drawWheel(size, dpr) {
    const ctx = wheelEls.canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const R = size / 2 - 8;
    const n = wheelList.length;
    const hue = cssHue();
    const dark = root.classList.contains('dark');

    if (!n) {
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.setLineDash([6, 8]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = dark ? 'rgba(255,255,255,.16)' : 'rgba(20,30,26,.16)';
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    }

    /* 起点退半格，让第 0 块的中心正对指针（静止时不压线）；
       后面每块的跨度按权重算，权重大的扇区自然更宽。 */
    const spans = wheelSpans();
    const starts = new Array(n);
    let angle = -Math.PI / 2 - spans[0] / 2;
    for (let i = 0; i < n; i++) {
      starts[i] = angle;
      angle += spans[i];
    }

    /* 扇区：色相在主色 ±52° 里来回摆，明度奇偶交替。
       同一色系不会花，明度差保证相邻两块分得开。 */
    for (let i = 0; i < n; i++) {
      const a0 = starts[i];
      const h = hue + WHEEL_HUE_STEPS[i % WHEEL_HUE_STEPS.length];
      const l = dark ? (i % 2 ? 0.44 : 0.58) : (i % 2 ? 0.68 : 0.82);
      const s = dark ? 46 : 56;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, a0, a0 + spans[i]);
      ctx.closePath();
      ctx.fillStyle = `hsl(${h.toFixed(1)} ${s}% ${(l * 100).toFixed(1)}%)`;
      ctx.fill();
      ctx.strokeStyle = dark ? 'rgba(10,18,16,.45)' : 'rgba(255,255,255,.6)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    /* 文字沿半径朝外贴边放，转动时跟着扇区走，像真转盘 */
    const fs = Math.max(11, Math.min(17, R * 0.085));
    ctx.font = `600 ${fs}px ui-sans-serif, system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < n; i++) {
      /* 权重落差大时会出现很窄的扇区，字放进去必然压到邻块，
         宁可只在结果里报名字，也不画一团糊字 */
      if (spans[i] * (R - 46) < fs * 1.2) continue;

      const mid = starts[i] + spans[i] / 2;
      const l = dark ? (i % 2 ? 0.44 : 0.58) : (i % 2 ? 0.68 : 0.82);
      const label = fitText(ctx, wheelList[i].text, R * 0.6);

      /* 左半圈的扇区照原角度画，汉字会上下颠倒；整块多转 180°
         并改成左对齐，字就还是正着的（正上/正下两块是竖排，属正常）。 */
      const midDeg = mod((mid * 180) / Math.PI, 360);
      const flip = midDeg > 90 && midDeg < 270;

      ctx.fillStyle = l > 0.62 ? 'rgba(12,26,21,.84)' : 'rgba(255,255,255,.94)';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(flip ? mid + Math.PI : mid);
      ctx.textAlign = flip ? 'left' : 'right';
      ctx.fillText(label, flip ? -(R - 14) : R - 14, 0);
      ctx.restore();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = dark ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.92)';
    ctx.stroke();
  }

  /**
   * 画布尺寸与设备像素对齐后重绘。
   * force：尺寸没变也要重画（换选项、换主题时画的内容变了）。
   * 不带 force 只给 ResizeObserver 用，否则「设置尺寸 → 触发观察者
   * → 再设置尺寸」会来回抖。
   */
  function layoutWheel(force) {
    const canvas = wheelEls.canvas;
    const stage = wheelEls.stage;
    const avail = stage.clientWidth;
    if (!avail || avail < 60) return;

    const size = Math.round(Math.min(avail, WHEEL_MAX_PX));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(size * dpr);
    if (!force && canvas.width === px && canvas.height === px && canvas.clientWidth === size) return;

    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    canvas.width = px;
    canvas.height = px;
    drawWheel(size, dpr);
  }

  function resetWheel() {
    clearTimeout(wheelTimer);
    wheelSpinning = false;
    wheelRot = 0;
    /* 先把过渡关掉再归零，否则上一次 3.6s 的缓动会拿来做复位，
       换选项时转盘会慢慢飘回去 */
    wheelEls.canvas.style.transitionDuration = '0ms';
    wheelEls.canvas.style.transform = 'rotate(0deg)';
    wheelEls.go.disabled = false;
    wheelEls.result.classList.remove('is-win');
    wheelEls.result.textContent = '按「转一下」开始';
  }

  function refreshWheelList() {
    let list = parseWheelItems(wheelEls.items.value);
    if (list.length > WHEEL_MAX) {
      list = list.slice(0, WHEEL_MAX);
      wheelEls.note.textContent = `最多 ${WHEEL_MAX} 个选项，超出的不参与转动`;
      wheelEls.note.classList.add('is-err');
    } else if (list.length < 2) {
      wheelEls.note.textContent = list.length ? '至少要有 2 个选项才能转' : '先填几个选项';
      wheelEls.note.classList.remove('is-err');
    } else {
      const total = list.reduce((s, it) => s + it.weight, 0);
      const uniform = list.every((it) => it.weight === list[0].weight);
      wheelEls.note.textContent = uniform
        ? `${list.length} 个选项，权重相同（各占 1/${list.length}）`
        : `${list.length} 个选项 · 合计权重 ${fmtWeight(total)}，扇区按权重分配`;
      wheelEls.note.classList.remove('is-err');
    }
    wheelList = list;
    resetWheel();
    layoutWheel(true);
  }

  /**
   * 按权重抽一块：权重越大，落在它区间里的概率越高。
   * 取 32 位随机数换算成 [0,1)，再乘以总权重累减 —— 步长足够细，
   * 小数权重也不会被吃掉。
   */
  function pickWeightedIndex() {
    const total = wheelList.reduce((s, it) => s + it.weight, 0) || 1;
    let r = (randInt(0, 0xffffffff) / 4294967296) * total;
    for (let i = 0; i < wheelList.length; i++) {
      r -= wheelList[i].weight;
      if (r < 0) return i;
    }
    return wheelList.length - 1;
  }

  function spinWheel() {
    if (wheelSpinning) return;
    if (wheelList.length < 2) {
      wheelEls.result.classList.remove('is-win');
      wheelEls.result.textContent = wheelList.length ? '至少要有 2 个选项' : '先填几个选项';
      return;
    }

    wheelSpinning = true;
    wheelEls.go.disabled = true;
    wheelEls.result.classList.remove('is-win');
    wheelEls.result.textContent = '转动中…';

    const n = wheelList.length;
    const spans = wheelSpans();
    const idx = pickWeightedIndex();

    /* 第 idx 块的中心相对正上方偏了多少：绘制起点退了半格，
       偏移里就带着 -spans[0]/2。指针固定在正上方，把盘子转到
       -offset 就对准了。 */
    let offset = -spans[0] / 2;
    for (let i = 0; i < idx; i++) offset += spans[i];
    offset += spans[idx] / 2;

    const offsetDeg = (offset * 180) / Math.PI;
    const spanDeg = (spans[idx] * 180) / Math.PI;
    /* 在扇区内部随机落点，既不会压线，也不总是正中 */
    const jitter = (Math.random() - 0.5) * spanDeg * 0.62;
    const targetMod = mod(-offsetDeg + jitter, 360);
    const curMod = mod(wheelRot, 360);
    const delta = mod(targetMod - curMod, 360);

    const reduce = reduceMotion.matches;
    const dur = reduce ? 0 : 3600;
    wheelRot += (reduce ? 0 : 4) * 360 + delta;

    wheelEls.canvas.style.transitionDuration = `${dur}ms`;
    wheelEls.canvas.style.transform = `rotate(${wheelRot}deg)`;

    const settle = () => {
      wheelSpinning = false;
      wheelEls.go.disabled = false;
      wheelEls.result.textContent = wheelList[idx].text;
      wheelEls.result.classList.add('is-win');
      state.wheel.items = wheelEls.items.value;
      save();
    };

    clearTimeout(wheelTimer);
    if (dur === 0) settle();
    else wheelTimer = setTimeout(settle, dur + 90);
  }

  const onWheelInput = debounce(() => {
    state.wheel.items = wheelEls.items.value;
    save();
    refreshWheelList();
  }, 160);

  wheelEls.items.addEventListener('input', onWheelInput);
  wheelEls.go.addEventListener('click', spinWheel);
  wheelEls.stage.addEventListener('click', spinWheel);
  wheelEls.reset.addEventListener('click', () => {
    wheelEls.items.value = WHEEL_DEFAULT;
    state.wheel.items = WHEEL_DEFAULT;
    save();
    refreshWheelList();
  });

  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => {
      if (!$('panel-wheel').hidden) layoutWheel();
    });
    ro.observe(wheelEls.stage);
  }

  /* ============================================================
     5 · 03 抽签
     ============================================================ */

  const drawEls = {
    items: $('draw-items'),
    noRepeat: $('draw-norepeat'),
    go: $('draw-go'),
    reset: $('draw-reset'),
    note: $('draw-note'),
    result: $('draw-result'),
    meta: $('draw-meta'),
    history: $('draw-history'),
  };

  let drawTimer = 0;
  let drawRunning = false;

  function renderDrawHistory(done) {
    drawEls.history.replaceChildren();
    done.forEach((name, i) => {
      const chip = document.createElement('span');
      chip.className = 'rp-chip';
      const idx = document.createElement('b');
      idx.textContent = String(i + 1).padStart(2, '0');
      chip.append(idx, document.createTextNode(name));
      drawEls.history.appendChild(chip);
    });
  }

  function updateDrawMeta() {
    const items = parseList(drawEls.items.value);

    /* 名单换了以后，把已经不在名单里的名字从「已抽」里剔掉，
       否则会一直占着名额又永远抽不到 */
    const kept = state.draw.done.filter((x) => items.includes(x));
    if (kept.length !== state.draw.done.length) {
      state.draw.done = kept;
      save();
    }

    const noRepeat = drawEls.noRepeat.checked;
    const left = noRepeat ? items.length - kept.length : items.length;

    drawEls.meta.textContent = items.length
      ? `名单 ${items.length} 个 · 剩 ${Math.max(0, left)} 个${
          noRepeat ? ` · 已抽 ${kept.length}` : ' · 每次都可能重复'
        }`
      : '名单是空的';

    drawEls.note.textContent = noRepeat
      ? '抽过的会从池子里移走；点「重置已抽」可以从头再来一轮。'
      : '每次都从整份名单里抽，可能连续抽到同一个。';

    renderDrawHistory(kept);
  }

  function drawOne() {
    if (drawRunning) return;

    const items = parseList(drawEls.items.value);
    if (!items.length) {
      drawEls.result.textContent = '先填名单';
      drawEls.result.classList.remove('is-win', 'is-rolling');
      return;
    }

    const noRepeat = drawEls.noRepeat.checked;
    const done = new Set(state.draw.done);
    const pool = noRepeat ? items.filter((x) => !done.has(x)) : items;

    if (!pool.length) {
      drawEls.result.textContent = '都抽完了';
      drawEls.result.classList.remove('is-win', 'is-rolling');
      drawEls.meta.textContent = '点「重置已抽」再来一轮';
      return;
    }

    const chosen = pool[randInt(0, pool.length - 1)];
    drawRunning = true;
    drawEls.go.disabled = true;
    drawEls.result.classList.remove('is-win');
    drawEls.result.classList.add('is-rolling');

    const reduce = reduceMotion.matches;
    const dur = reduce ? 0 : 1000;
    const t0 = performance.now();

    const tick = () => {
      if (performance.now() - t0 >= dur) {
        drawEls.result.textContent = chosen;
        drawEls.result.classList.remove('is-rolling');
        drawEls.result.classList.add('is-win');
        drawRunning = false;
        drawEls.go.disabled = false;
        if (noRepeat) {
          state.draw.done.push(chosen);
          save();
        }
        updateDrawMeta();
        return;
      }
      drawEls.result.textContent = pool[randInt(0, pool.length - 1)];
      drawTimer = setTimeout(tick, 55);
    };
    tick();
  }

  function resetDraw() {
    clearTimeout(drawTimer);
    state.draw.done = [];
    save();
    drawRunning = false;
    drawEls.go.disabled = false;
    drawEls.result.textContent = '—';
    drawEls.result.classList.remove('is-win', 'is-rolling');
    updateDrawMeta();
  }

  const onDrawInput = debounce(() => {
    state.draw.items = drawEls.items.value;
    save();
    updateDrawMeta();
  }, 160);

  drawEls.items.addEventListener('input', onDrawInput);
  drawEls.noRepeat.addEventListener('change', () => {
    state.draw.noRepeat = drawEls.noRepeat.checked;
    save();
    updateDrawMeta();
  });
  drawEls.go.addEventListener('click', drawOne);
  drawEls.reset.addEventListener('click', resetDraw);

  /* ============================================================
     6 · 04 抛硬币
     ============================================================ */

  const coinEls = {
    head: $('coin-head'),
    tail: $('coin-tail'),
    go: $('coin-go'),
    ten: $('coin-ten'),
    coin: $('coin'),
    faceHead: $('coin-face-head'),
    faceTail: $('coin-face-tail'),
    headCount: $('coin-head-count'),
    tailCount: $('coin-tail-count'),
    total: $('coin-total'),
    last: $('coin-last'),
  };

  let coinRot = 0;
  let coinFlipping = false;
  let coinRecent = [];
  let coinTimer = 0;
  let coinGeneration = 0;

  const headText = () => coinEls.head.value.trim() || '正';
  const tailText = () => coinEls.tail.value.trim() || '反';

  function updateCoinFaces() {
    const h = headText();
    const t = tailText();
    coinEls.faceHead.textContent = h;
    coinEls.faceTail.textContent = t;
    coinEls.faceHead.classList.toggle('is-long', h.length > 2);
    coinEls.faceTail.classList.toggle('is-long', t.length > 2);
    coinEls.headCount.nextElementSibling.textContent = h;
    coinEls.tailCount.nextElementSibling.textContent = t;
  }

  function renderCoinStats() {
    const total = state.coin.heads + state.coin.tails;
    coinEls.headCount.textContent = String(state.coin.heads);
    coinEls.tailCount.textContent = String(state.coin.tails);
    coinEls.total.textContent = String(total);
    if (!total) {
      coinEls.last.textContent = '还没抛过';
      return;
    }
    const hp = ((state.coin.heads / total) * 100).toFixed(1);
    const tp = (100 - Number(hp)).toFixed(1);
    const recent = coinRecent.length ? ` · 最近 ${coinRecent.length} 次：${coinRecent.join(' ')}` : '';
    coinEls.last.textContent = `${headText()} ${hp}% · ${tailText()} ${tp}%${recent}`;
  }

  function noteFlip(isHeads) {
    if (isHeads) state.coin.heads += 1;
    else state.coin.tails += 1;
    coinRecent.push(isHeads ? headText() : tailText());
    if (coinRecent.length > 10) coinRecent.shift();
    save();
    renderCoinStats();
  }

  /** 从当前角度转到指定面，顺带多转几圈；返回新的累计角度 */
  function coinTarget(isHeads, turns) {
    const targetMod = isHeads ? 0 : 180;
    const delta = mod(targetMod - mod(coinRot, 360), 360);
    return coinRot + turns * 360 + delta;
  }

  function applyCoinRot(rot, dur) {
    coinEls.coin.style.transitionDuration = `${dur}ms`;
    coinEls.coin.style.transform = `rotateY(${rot}deg)`;
  }

  function throwCoin() {
    if (coinFlipping) return;
    coinFlipping = true;
    coinEls.go.disabled = true;
    coinEls.ten.disabled = true;

    const isHeads = randInt(0, 1) === 0;
    const reduce = reduceMotion.matches;
    const dur = reduce ? 0 : 2100;

    coinRot = coinTarget(isHeads, reduce ? 0 : 3);
    applyCoinRot(coinRot, dur);

    const generation = ++coinGeneration;
    clearTimeout(coinTimer);
    coinTimer = setTimeout(() => {
      if (generation !== coinGeneration) return;
      coinTimer = 0;
      coinFlipping = false;
      coinEls.go.disabled = false;
      coinEls.ten.disabled = false;
      noteFlip(isHeads);
    }, dur + 60);
  }

  function throwCoinBatch(n) {
    if (coinFlipping) return;
    let lastHeads = false;
    for (let i = 0; i < n; i++) {
      const h = randInt(0, 1) === 0;
      lastHeads = h;
      noteFlip(h);
    }
    /* 快速模式不做逐次翻转，但硬币要停在最后那一次的结果上，
       免得统计是「反多」而硬币却停在正面 */
    coinRot = coinTarget(lastHeads, 1);
    applyCoinRot(coinRot, reduceMotion.matches ? 0 : 520);
  }

  coinEls.go.addEventListener('click', throwCoin);
  coinEls.ten.addEventListener('click', () => throwCoinBatch(10));
  /* 点硬币本身也能抛 */
  bindActivate(coinEls.coin, throwCoin);
  [coinEls.head, coinEls.tail].forEach((el) => {
    el.addEventListener('input', () => {
      updateCoinFaces();
      renderCoinStats();
      state.coin.head = coinEls.head.value;
      state.coin.tail = coinEls.tail.value;
      save();
    });
  });

  /* ============================================================
     7 · 05 掷骰子
     ============================================================ */

  const diceEls = {
    count: $('dice-count'),
    sides: $('dice-sides'),
    go: $('dice-go'),
    view: $('dice-view'),
    meta: $('dice-meta'),
  };

  /* 3×3 里 1..9 的位置，对应标准骰子点位 */
  const PIPS = {
    1: [5],
    2: [1, 9],
    3: [1, 5, 9],
    4: [1, 3, 7, 9],
    5: [1, 3, 5, 7, 9],
    6: [1, 3, 4, 6, 7, 9],
  };

  let diceRolling = false;
  let diceValues = [];
  let diceTimer = 0;
  let diceGeneration = 0;

  function renderDice(values, rolling) {
    const sides = Number(diceEls.sides.value);
    const box = diceEls.view;
    box.replaceChildren();

    for (const v of values) {
      const die = document.createElement('div');
      die.className = 'rp-die';
      if (rolling) die.classList.add('is-rolling');

      if (sides === 6) {
        const on = new Set(PIPS[v] || []);
        for (let c = 1; c <= 9; c++) {
          const cell = document.createElement('span');
          cell.className = 'rp-die__cell' + (on.has(c) ? ' is-on' : '');
          die.appendChild(cell);
        }
      } else {
        die.classList.add('rp-die--num');
        die.textContent = String(v);
      }
      box.appendChild(die);
    }
  }

  function rollDice() {
    if (diceRolling) return;
    const count = Number(diceEls.count.value);
    const sides = Number(diceEls.sides.value);
    const make = () => Array.from({ length: count }, () => randInt(1, sides));

    diceRolling = true;
    diceEls.go.disabled = true;
    const generation = ++diceGeneration;
    clearTimeout(diceTimer);

    const reduce = reduceMotion.matches;
    const dur = reduce ? 0 : 620;
    const t0 = performance.now();

    renderDice(make(), !reduce);

    const finish = (finals) => {
      if (generation !== diceGeneration) return;
      diceTimer = 0;
      diceValues = finals;
      renderDice(finals, false);
      const sum = finals.reduce((a, b) => a + b, 0);
      diceEls.meta.textContent = `D${sides} × ${count} · 合计 ${sum}${
        count > 1 ? ` · 平均 ${(sum / count).toFixed(2)}` : ''
      }`;
      diceRolling = false;
      diceEls.go.disabled = false;
      state.dice = { count, sides };
      save();
    };

    if (reduce) {
      finish(make());
      return;
    }

    const tick = () => {
      if (generation !== diceGeneration) return;
      if (performance.now() - t0 >= dur) {
        finish(make());
        return;
      }
      renderDice(make(), true);
      diceTimer = setTimeout(tick, 65);
    };
    tick();
  }

  diceEls.go.addEventListener('click', rollDice);
  bindActivate(diceEls.view, rollDice);
  bindEnter(diceEls.count, rollDice);
  bindEnter(diceEls.sides, rollDice);

  const onDiceSetting = () => {
    diceGeneration++;
    clearTimeout(diceTimer);
    diceTimer = 0;
    diceRolling = false;
    diceEls.go.disabled = false;
    state.dice = { count: Number(diceEls.count.value), sides: Number(diceEls.sides.value) };
    save();
    diceValues = diceValues.map((v) => Math.min(v, state.dice.sides));
    if (diceValues.length !== state.dice.count) {
      diceValues = Array.from({ length: state.dice.count }, () => randInt(1, state.dice.sides));
    }
    renderDice(diceValues, false);
    diceEls.meta.textContent = `D${state.dice.sides} × ${state.dice.count}`;
  };
  diceEls.count.addEventListener('change', onDiceSetting);
  diceEls.sides.addEventListener('change', onDiceSetting);

  /* ============================================================
     8 · 06 洗牌
     ============================================================ */

  const shuffleEls = {
    items: $('shuffle-items'),
    go: $('shuffle-go'),
    copy: $('shuffle-copy'),
    note: $('shuffle-note'),
    result: $('shuffle-result'),
  };

  let shuffleOut = [];

  const SHUFFLE_NOTE = '每一项都有相同的概率落在任意位置。';

  function renderShuffle(list) {
    shuffleEls.result.replaceChildren();
    if (!list.length) {
      const li = document.createElement('li');
      li.className = 'rp-empty';
      li.textContent = '还没有打乱';
      shuffleEls.result.appendChild(li);
      return;
    }
    list.forEach((text, i) => {
      const li = document.createElement('li');
      li.style.setProperty('--i', String(i));
      li.textContent = text;
      shuffleEls.result.appendChild(li);
    });
  }

  /** Fisher-Yates：从后往前，每一项与它前面（含自己）的随机一项交换 */
  function shuffleOnce(items) {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = randInt(0, i);
      const t = out[i];
      out[i] = out[j];
      out[j] = t;
    }
    return out;
  }

  const sameOrder = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  function doShuffle() {
    const items = parseList(shuffleEls.items.value);
    if (items.length < 2) {
      shuffleEls.note.textContent = items.length ? '至少要有 2 项才谈得上顺序' : '先填几个条目';
      shuffleEls.note.classList.add('is-err');
      return;
    }
    shuffleEls.note.textContent = SHUFFLE_NOTE;
    shuffleEls.note.classList.remove('is-err');

    /* 只有两三件事的时候，连着抽到同一个顺序并不稀奇，
       但那看起来就像按钮没生效，所以和上一次一样就再洗一遍 */
    let out = shuffleOnce(items);
    for (let attempt = 0; attempt < 2 && sameOrder(out, shuffleOut); attempt++) {
      out = shuffleOnce(items);
    }

    shuffleOut = out;
    renderShuffle(out);
    state.shuffle.items = shuffleEls.items.value;
    save();
  }

  shuffleEls.go.addEventListener('click', doShuffle);
  shuffleEls.copy.addEventListener('click', () => {
    if (!shuffleOut.length) {
      shuffleEls.note.textContent = '先打乱再复制';
      shuffleEls.note.classList.add('is-err');
      return;
    }
    copyText(shuffleOut.map((x, i) => `${i + 1}. ${x}`).join('\n'), shuffleEls.copy);
  });
  shuffleEls.items.addEventListener(
    'input',
    debounce(() => {
      state.shuffle.items = shuffleEls.items.value;
      save();
    }, 200)
  );

  /* ============================================================
     9 · 清除结果
     只清当前展示的结果，输入框和设置都留着，想再抽一次直接点。
     ============================================================ */

  function setEmpty(box, text) {
    box.replaceChildren();
    const span = document.createElement('span');
    span.className = 'rp-empty';
    span.textContent = text;
    box.appendChild(span);
  }

  function clearResult(name) {
    if (name === 'number') {
      clearInterval(numTimer);
      lastNumbers = [];
      numEls.result.classList.remove('is-many', 'is-rolling');
      setEmpty(numEls.result, '还没有生成');
      numEls.meta.textContent = '';
      numEls.note.textContent = NUM_NOTE;
      numEls.note.classList.remove('is-err');
      return;
    }

    if (name === 'wheel') {
      clearTimeout(wheelTimer);
      wheelSpinning = false;
      wheelEls.go.disabled = false;
      /* 正在转的时候清除，直接把过渡掐掉，别让它自己飘到某个扇区 */
      wheelEls.canvas.style.transitionDuration = '0ms';
      wheelEls.result.classList.remove('is-win');
      wheelEls.result.textContent = '按「转一下」开始';
      return;
    }

    if (name === 'draw') {
      clearTimeout(drawTimer);
      drawRunning = false;
      drawEls.go.disabled = false;
      drawEls.result.classList.remove('is-win', 'is-rolling');
      drawEls.result.textContent = '—';
      return;
    }

    if (name === 'coin') {
      coinGeneration++;
      clearTimeout(coinTimer);
      coinTimer = 0;
      coinFlipping = false;
      coinEls.go.disabled = false;
      coinEls.ten.disabled = false;
      state.coin.heads = 0;
      state.coin.tails = 0;
      coinRecent = [];
      coinRot = 0;
      applyCoinRot(0, 0);
      save();
      renderCoinStats();
      return;
    }

    if (name === 'dice') {
      diceGeneration++;
      clearTimeout(diceTimer);
      diceTimer = 0;
      diceRolling = false;
      diceEls.go.disabled = false;
      diceValues = [];
      renderDice([], false);
      setEmpty(diceEls.view, '还没有掷');
      diceEls.meta.textContent = '';
      return;
    }

    if (name === 'shuffle') {
      shuffleOut = [];
      renderShuffle([]);
      shuffleEls.note.textContent = SHUFFLE_NOTE;
      shuffleEls.note.classList.remove('is-err');
    }
  }

  document.querySelectorAll('.rp-clear').forEach((btn) => {
    btn.addEventListener('click', () => clearResult(btn.dataset.clear));
  });

  /* ============================================================
     10 · 初始化
     ============================================================ */

  function init() {
    fillNumberForm();

    wheelEls.items.value = state.wheel.items;
    refreshWheelList();

    drawEls.items.value = state.draw.items;
    drawEls.noRepeat.checked = state.draw.noRepeat !== false;

    coinEls.head.value = state.coin.head;
    coinEls.tail.value = state.coin.tail;
    updateCoinFaces();
    renderCoinStats();

    diceEls.count.value = String(state.dice.count);
    diceEls.sides.value = String(state.dice.sides);
    diceValues = Array.from({ length: state.dice.count }, () => randInt(1, state.dice.sides));
    renderDice(diceValues, false);
    diceEls.meta.textContent = `D${state.dice.sides} × ${state.dice.count}`;

    shuffleEls.items.value = state.shuffle.items;
    renderShuffle([]);

    updateDrawMeta();
    setTab(state.tab);
  }

  /* 主题切换后转盘的配色要重画（浅色/深色的扇区明度不同） */
  window.addEventListener('rp:theme', () => {
    if (!$('panel-wheel').hidden) layoutWheel(true);
  });

  init();
})();
