/* ============================================================
   指令坦克 · 棋盘渲染与事件播放
   ------------------------------------------------------------
   只负责"把状态画出来"和"把事件播出来"，不参与任何规则判定。
   app.js 把 resolveTurn 产出的 steps 交给 play()，播完回调。
   ============================================================ */

/* 两套配色：站点深色时是墨绿战场，浅色时翻成纸面战场。
   棋盘是画出来的，读不到 CSS 变量，只能在这里跟着主题换一份。 */
const PALETTES = {
	dark: {
		bg: '#0e1613',
		cell: '#16211d',
		grid: '#2c3c36',
		gridStrong: '#3a4d46',
		wall: '#42584f',
		wallTop: '#5f7d71',
		wallDot: '#7a9a8d',
		conv: '#243430',
		convArrow: '#6d9184',
		mine: '#25221c',
		mineRing: '#f07f75',
		prio: '#62e5c5',
		delay: '#f3bb66',
		energy: '#8fb8ff',
		crate: '#8a6a46',
		crateDark: '#6b5134',
		crateLine: '#c9a87c',
		a: '#62e5c5',
		aDark: '#217a66',
		b: '#f3bb66',
		bDark: '#8a6526',
		beam: '#b6fff0',
		beamCore: '#ffffff',
		danger: '#ff807d',
		prioBase: '#1d332c',
		delayBase: '#2b271b',
		energyBase: '#1c2938',
		exitBase: '#1b3331',
		exit: '#7de3c8',
		plantMine: '#ffc46b',
		enemy: '#e8827c',
		enemyDark: '#8f3d38',
		enemyGlow: 'rgba(232,130,124,.22)',
		mirror: 'rgba(127,227,200,.55)',
		dim: 'rgba(231,238,233,.42)',
		shadow: 'rgba(0,0,0,.4)',
		letterStroke: 'rgba(7,13,11,.85)',
	},
	light: {
		bg: '#e4ebe7',
		cell: '#f8fbf9',
		grid: '#c8d7d0',
		gridStrong: '#9fb4ac',
		wall: '#a9bab2',
		wallTop: '#c9d7d0',
		wallDot: '#82a096',
		conv: '#e3ede7',
		convArrow: '#437365',
		mine: '#f1e8e1',
		mineRing: '#d4594f',
		prio: '#0d8f72',
		delay: '#c07f14',
		energy: '#3f6fb8',
		crate: '#d9bb90',
		crateDark: '#c9a877',
		crateLine: '#8a6a45',
		a: '#0d8f72',
		aDark: '#a5e0cd',
		b: '#b47a14',
		bDark: '#f2d6a2',
		beam: '#0d8f72',
		beamCore: '#ffffff',
		danger: '#c4453f',
		prioBase: '#dcefe8',
		delayBase: '#f5ecd8',
		energyBase: '#e2e9f6',
		exitBase: '#d6efE7',
		exit: '#0d8f72',
		plantMine: '#a86a10',
		enemy: '#c4453f',
		enemyDark: '#f0b8b5',
		enemyGlow: 'rgba(196,69,63,.16)',
		mirror: 'rgba(13,143,114,.6)',
		dim: 'rgba(22,33,29,.45)',
		shadow: 'rgba(36,54,47,.16)',
		letterStroke: 'rgba(255,255,255,.9)',
	},
};

const currentTheme = () => (document.documentElement.classList.contains('dark') ? 'dark' : 'light');
let C = PALETTES[currentTheme()];

const DUR = {
	TURN: 130,
	MOVE: 165,
	PUSH: 165,
	PUSH_CRATE: 165,
	CONVEYOR: 165,
	BUMP: 190,
	BEAM: 250,
	MINE_BOOM: 300,
	HIT: 170,
	SHIELD_BREAK: 220,
	DEATH: 340,
	ENERGY_GAIN: 150,
	PURCHASE: 150,
	CRATE_REMOVED: 150,
	BRACE: 140,
	BRACE_SAVE: 170,
	MINE_PLANT: 170,
	MINE_FADE: 120,
	REACH: 320,
	GAME_OVER: 420,
};

const easeOut = (t) => 1 - (1 - t) ** 3;
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);

function roundRect(ctx, x, y, w, h, r) {
	// 布局极端缩小时 w/h 可能算出非正数，半径必须夹到 0，否则 arcTo 直接抛 IndexSizeError
	const rr = Math.max(0, Math.min(r, w / 2, h / 2));
	ctx.beginPath();
	ctx.moveTo(x + rr, y);
	ctx.arcTo(x + w, y, x + w, y + h, rr);
	ctx.arcTo(x + w, y + h, x, y + h, rr);
	ctx.arcTo(x, y + h, x, y, rr);
	ctx.arcTo(x, y, x + w, y, rr);
	ctx.closePath();
}

export function createBoard(canvas) {
	const ctx = canvas.getContext('2d');
	let cw = 0;
	let ch = 0;
	let cell = 0;
	let ox = 0;
	let oy = 0;

	let vis = null;
	let anims = new Map(); // key → { fx, fy, tx, ty, t0, dur }
	const effects = []; // 一次性特效：beam / boom / float / flash
	let queue = [];
	let qIndex = 0;
	let playing = false;
	let playStart = 0;
	let playSpeed = 1;
	let onDone = null;
	let raf = 0;
	let lastNow = 0;
	let drawCursor = null;
	let previewPath = null;
	let previewFoes = null;
	// 预览里这一步要埋的雷：还没真的落地，但得让玩家看见它会出现在哪
	let ghostMines = new Set();
	let playOptions = null;

	/* ---------- 尺寸 ---------- */

	function resize() {
		const rect = canvas.getBoundingClientRect();
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		cw = Math.max(rect.width, 1);
		ch = Math.max(rect.height, 1);
		canvas.width = Math.round(cw * dpr);
		canvas.height = Math.round(ch * dpr);
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		if (vis) layout();
	}

	function layout() {
		const w = vis.w;
		const h = vis.h;
		const pad = Math.max(8, Math.min(cw, ch) * 0.022);
		// 首帧或窗口被压到极窄时，可用区域会小于内边距，这里兜个底免得格子算成 0
		const availW = Math.max(24, cw - pad * 2);
		const availH = Math.max(24, ch - pad * 2);
		cell = Math.max(1, Math.min(availW / w, availH / h));
		ox = (cw - cell * w) / 2;
		oy = (ch - cell * h) / 2;
	}

	const cx = (x) => ox + x * cell + cell / 2;
	const cy = (y) => oy + y * cell + cell / 2;

	/* ---------- 状态对齐 ---------- */

	function syncFromState(state) {
		vis = {
			w: state.w,
			h: state.h,
			tiles: state.tiles,
			minesUsed: new Set(state.minesUsed),
			planted: new Set(state.planted || []),
			tanks: state.tanks.map((t) => ({
				id: t.id,
				x: t.x,
				y: t.y,
				dir: t.dir,
				hp: t.hp,
				shield: t.shield,
				energy: t.energy,
				side: t.side ?? t.id,
				kind: t.kind || 'player',
				brace: !!t.brace,
				dead: t.hp <= 0,
				hurtAt: 0,
			})),
			crates: state.crates.map((c) => ({ id: c.id, x: c.x, y: c.y })),
			turn: state.turn,
			outcome: state.outcome,
		};
		anims.clear();
		effects.length = 0;
		layout();
	}

	/* ---------- 事件 ---------- */

	function tankOf(id) {
		return vis.tanks[id];
	}

	function moveAnim(key, ent, tx, ty, now) {
		anims.set(key, { fx: ent.x, fy: ent.y, tx, ty, t0: now, dur: 150 });
		ent.x = tx;
		ent.y = ty;
	}

	function applyEvent(ev, now) {
		switch (ev.t) {
			case 'MOVE':
			case 'PUSH':
			case 'CONVEYOR': {
				const ent = ev.t === 'MOVE' ? tankOf(ev.seat) : resolveEnt(ev.kind, ev.ref);
				if (!ent) break;
				moveAnim(entKey(ev), ent, ev.to[0], ev.to[1], now);
				break;
			}
			case 'PUSH_CRATE': {
				const ent = vis.crates.find((c) => c.id === ev.ref);
				if (!ent) break;
				moveAnim(`crate${ev.ref}`, ent, ev.to[0], ev.to[1], now);
				break;
			}
			case 'TURN': {
				const tk = tankOf(ev.seat);
				if (tk) tk.dir = ev.to;
				break;
			}
			case 'BEAM': {
				if (!playOptions?.lessMotion) effects.push({ kind: 'beam', path: ev.path, seat: ev.seat, t0: now, dur: 330 });
				break;
			}
			case 'MINE_BOOM': {
				vis.minesUsed.add(ev.y * vis.w + ev.x);
				if (!playOptions?.lessMotion) effects.push({ kind: 'boom', x: ev.x, y: ev.y, t0: now, dur: 520 });
				break;
			}
			case 'HIT': {
				const tk = tankOf(ev.seat);
				if (tk) {
					tk.hp = ev.hp;
					tk.hurtAt = now;
					if (playOptions?.lessMotion) break;
					effects.push({ kind: 'float', x: tk.x, y: tk.y, text: `-${ev.amount}`, t0: now, dur: 780, color: C.danger });
				}
				break;
			}
			case 'SHIELD_BREAK': {
				const tk = tankOf(ev.seat);
				if (tk) {
					tk.shield = false;
					if (!playOptions?.lessMotion) effects.push({ kind: 'ring', x: tk.x, y: tk.y, t0: now, dur: 380, color: C.energy });
				}
				break;
			}
			case 'DEATH': {
				const tk = tankOf(ev.seat);
				if (tk) {
					tk.dead = true;
					if (!playOptions?.lessMotion) effects.push({ kind: 'boom', x: tk.x, y: tk.y, t0: now, dur: 460, small: true });
				}
				break;
			}
			case 'ENERGY_GAIN': {
				const tk = tankOf(ev.seat);
				if (tk) {
					tk.energy = ev.total;
					if (!playOptions?.lessMotion) effects.push({ kind: 'float', x: tk.x, y: tk.y, text: '+1', t0: now, dur: 700, color: C.energy });
				}
				break;
			}
			case 'PURCHASE': {
				const tk = tankOf(ev.seat);
				if (tk) {
					tk.energy = ev.energy;
					if (ev.shield) {
						tk.shield = true;
						if (!playOptions?.lessMotion) effects.push({ kind: 'ring', x: tk.x, y: tk.y, t0: now, dur: 420, color: C.energy });
					}
				}
				break;
			}
			case 'CRATE_REMOVED': {
				const i = vis.crates.findIndex((c) => c.id === ev.ref);
				if (i >= 0) {
					effects.push({ kind: 'ring', x: vis.crates[i].x, y: vis.crates[i].y, t0: now, dur: 320, color: C.crateLine });
					vis.crates.splice(i, 1);
				}
				break;
			}
			case 'BUMP': {
				const tk = tankOf(ev.seat);
				if (tk) effects.push({ kind: 'ring', x: ev.x, y: ev.y, t0: now, dur: 300, color: C.dim });
				break;
			}
			case 'GAME_OVER': {
				vis.outcome = { winner: ev.winner, reason: ev.reason };
				break;
			}
			case 'BRACE': {
				const tk = tankOf(ev.seat);
				if (tk) {
					tk.brace = true;
					if (!playOptions?.lessMotion) effects.push({ kind: 'ring', x: tk.x, y: tk.y, t0: now, dur: 320, color: C.energy });
				}
				break;
			}
			case 'BRACE_SAVE': {
				const tk = tankOf(ev.seat);
				if (tk && !playOptions?.lessMotion) {
					effects.push({ kind: 'float', x: tk.x, y: tk.y, text: '挡', t0: now, dur: 620, color: C.energy });
				}
				break;
			}
			case 'MINE_PLANT': {
				vis.planted.add(ev.y * vis.w + ev.x);
				if (!playOptions?.lessMotion) effects.push({ kind: 'ring', x: ev.x, y: ev.y, t0: now, dur: 340, color: C.plantMine });
				break;
			}
			case 'MINE_FADE': {
				vis.planted.delete(ev.y * vis.w + ev.x);
				break;
			}
			case 'REACH': {
				if (!playOptions?.lessMotion) effects.push({ kind: 'ring', x: ev.x, y: ev.y, t0: now, dur: 520, color: C.exit });
				break;
			}
			default:
				break;
		}
	}

	function entKey(ev) {
		if (ev.t === 'MOVE') return `tank${ev.seat}`;
		return ev.kind === 'tank' ? `tank${ev.ref}` : `crate${ev.ref}`;
	}

	function resolveEnt(kind, id) {
		return kind === 'tank' ? tankOf(id) : vis.crates.find((c) => c.id === id);
	}

	/* ---------- 播放 ---------- */

	/** 把 steps 摊平成一条时间轴，逐条播 */
	function play(steps, opts = {}) {
		stop();
		if (!vis) return;
		// 开播前把预览线收掉，否则会跟着动画一起走
		previewPath = null;
		previewFoes = null;
		ghostMines = new Set();
		queue = [];
		let t = 0;
		for (const step of steps) {
			for (const ev of step.ev) {
				if (ev.t === 'GAME_OVER') continue;
				if (ev.t === '__frame') {
					queue.push({ ev, at: t });
					t += 180;
					continue;
				}
				const dur = DUR[ev.t] || 120;
				queue.push({ ev, at: t });
				t += dur;
			}
			queue.push({ ev: { t: '__stepEnd', n: step.n }, at: t });
			t += 60;
		}
		// 末尾补一帧终局
		const last = steps[steps.length - 1];
		if (last?.ev.some((e) => e.t === 'GAME_OVER')) {
			queue.push({ ev: last.ev.find((e) => e.t === 'GAME_OVER'), at: t });
		}
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (reduced) {
			// 只留帧标记：事件的时间戳必须重排，否则保留了动画的累计时长，看起来像卡住
			queue = queue.filter(({ ev }) => ev.t === '__frame' || ev.t === '__stepEnd' || ev.t === 'GAME_OVER');
			let reflow = 0;
			for (const item of queue) {
				item.at = reflow;
				reflow += item.ev.t === '__frame' ? 120 : 60;
			}
		}
		qIndex = 0;
		playing = true;
		playStart = performance.now();
		playSpeed = opts.speed ?? 1;
		playOptions = { ...opts, lessMotion: reduced };
		onDone = opts.onDone || null;
		lastNow = playStart;
		loop();
	}

	function stop() {
		playing = false;
		onDone = null;
		playOptions = null;
		anims.clear();
		effects.length = 0;
		if (raf) cancelAnimationFrame(raf);
		raf = 0;
	}

	function setSpeed(speed) {
		const next = Math.max(1, speed);
		if (playing && playOptions) {
			const elapsed = (performance.now() - playStart) * playSpeed;
			playStart = performance.now() - elapsed / next;
		}
		playSpeed = next;
		if (playOptions) playOptions.speed = next;
	}

	function skip() {
		if (!playing) return;
		// 把剩余事件全部立即应用
		const now = performance.now();
		while (qIndex < queue.length) {
			const item = queue[qIndex++];
			if (item.ev.t === '__frame') playOptions?.onStep?.(item.ev.snapshot, item.ev.step);
			else if (item.ev.t !== '__stepEnd') applyEvent(item.ev, now);
		}
		playing = false;
		playOptions = null;
		const cb = onDone;
		onDone = null;
		if (raf) cancelAnimationFrame(raf);
		raf = 0;
		draw(now);
		if (cb) cb();
	}

	function loop() {
		raf = requestAnimationFrame(loop);
		const now = performance.now();
		lastNow = now;
		if (!playing) {
			draw(now);
			return;
		}
		const elapsed = (now - playStart) * playSpeed;
		while (qIndex < queue.length && queue[qIndex].at <= elapsed) {
			const item = queue[qIndex++];
			if (item.ev.t === '__frame') playOptions?.onStep?.(item.ev.snapshot, item.ev.step);
			else if (item.ev.t !== '__stepEnd') applyEvent(item.ev, now);
		}
		draw(now);
		if (qIndex >= queue.length) {
			// 等最后一帧动画收尾
			const tail = (now - playStart) * playSpeed - queue[queue.length - 1].at;
			if (tail > 380) {
				playing = false;
				playOptions = null;
				const cb = onDone;
				onDone = null;
				if (cb) setTimeout(cb, 0);
			}
		}
	}

	/* ---------- 绘制 ---------- */

	function renderPos(key, ent) {
		const a = anims.get(key);
		if (!a) return { x: ent.x, y: ent.y };
		const p = clamp01((lastNow - a.t0) / a.dur);
		if (p >= 1) {
			anims.delete(key);
			return { x: ent.x, y: ent.y };
		}
		const e = easeOut(p);
		return { x: a.fx + (a.tx - a.fx) * e, y: a.fy + (a.ty - a.fy) * e };
	}

	function drawTiles() {
		const w = vis.w;
		for (let y = 0; y < vis.h; y++) {
			for (let x = 0; x < w; x++) {
				const tl = vis.tiles[y * w + x];
				const px = ox + x * cell;
				const py = oy + y * cell;
				const idx = y * w + x;
				// 地雷有两个来源：地图上画的，和玩家自己埋的
				const planted = vis.planted.has(idx) || ghostMines.has(idx);
				const isMine = tl.t === 'MINE' || planted;
				const used = isMine && vis.minesUsed.has(idx);

				// 底色
				let base = C.cell;
				if (tl.t === 'WALL') base = C.wall;
				else if (tl.t === 'CONVEYOR') base = C.conv;
				else if (isMine) base = C.mine;
				else if (tl.t === 'PRIORITY') base = C.prioBase;
				else if (tl.t === 'DELAY') base = C.delayBase;
				else if (tl.t === 'ENERGY') base = C.energyBase;
				else if (tl.t === 'EXIT') base = C.exitBase;
				ctx.fillStyle = base;
				ctx.fillRect(px, py, cell, cell);

				if (tl.t === 'WALL') {
					ctx.fillStyle = C.wallTop;
					ctx.fillRect(px, py, cell, Math.max(1.5, cell * 0.06));
					ctx.fillStyle = C.wallDot;
					ctx.globalAlpha = 0.35;
					const r = Math.max(1, cell * 0.035);
					ctx.fillRect(px + cell * 0.14, py + cell * 0.22, r, r);
					ctx.fillRect(px + cell * 0.82, py + cell * 0.78, r, r);
					ctx.globalAlpha = 1;
				} else if (tl.t === 'MIRROR_A' || tl.t === 'MIRROR_B') {
					const a = tl.t === 'MIRROR_A' ? 1 : -1;
					ctx.strokeStyle = C.mirror;
					ctx.lineWidth = Math.max(1.5, cell * 0.055);
					ctx.beginPath();
					if (a > 0) {
						ctx.moveTo(px + cell * 0.16, py + cell * 0.84);
						ctx.lineTo(px + cell * 0.84, py + cell * 0.16);
					} else {
						ctx.moveTo(px + cell * 0.16, py + cell * 0.16);
						ctx.lineTo(px + cell * 0.84, py + cell * 0.84);
					}
					ctx.stroke();
				} else if (tl.t === 'CONVEYOR') {
					ctx.save();
					ctx.translate(px + cell / 2, py + cell / 2);
					ctx.rotate((tl.dir * Math.PI) / 2);
					ctx.strokeStyle = C.convArrow;
					ctx.lineWidth = Math.max(1.2, cell * 0.045);
					ctx.beginPath();
					ctx.moveTo(-cell * 0.2, -cell * 0.16);
					ctx.lineTo(0, cell * 0.1);
					ctx.lineTo(cell * 0.2, -cell * 0.16);
					ctx.stroke();
					ctx.restore();
				} else if (isMine && !used) {
					// 自己埋的雷画虚线圈，和地图上原有的区分开
					ctx.strokeStyle = planted ? C.plantMine : C.mineRing;
					ctx.globalAlpha = 0.85;
					ctx.lineWidth = Math.max(1.4, cell * 0.05);
					if (planted) ctx.setLineDash([Math.max(2, cell * 0.1), Math.max(2, cell * 0.08)]);
					ctx.beginPath();
					ctx.arc(px + cell / 2, py + cell / 2, cell * 0.2, 0, Math.PI * 2);
					ctx.stroke();
					ctx.setLineDash([]);
					ctx.fillStyle = planted ? C.plantMine : C.mineRing;
					ctx.beginPath();
					ctx.arc(px + cell / 2, py + cell / 2, cell * 0.065, 0, Math.PI * 2);
					ctx.fill();
					ctx.globalAlpha = 1;
				} else if (tl.t === 'EXIT') {
					// 出口：一个双线方框，走进去就算过
					const inset = cell * 0.24;
					ctx.strokeStyle = C.exit;
					ctx.lineWidth = Math.max(1.6, cell * 0.06);
					ctx.strokeRect(px + inset, py + inset, cell - inset * 2, cell - inset * 2);
					ctx.globalAlpha = 0.45;
					ctx.lineWidth = Math.max(1, cell * 0.03);
					const inset2 = cell * 0.36;
					ctx.strokeRect(px + inset2, py + inset2, cell - inset2 * 2, cell - inset2 * 2);
					ctx.globalAlpha = 1;
				} else if (tl.t === 'PRIORITY') {
					ctx.fillStyle = C.prio;
					ctx.globalAlpha = 0.9;
					ctx.beginPath();
					ctx.moveTo(px + cell * 0.62, py + cell * 0.14);
					ctx.lineTo(px + cell * 0.86, py + cell * 0.14);
					ctx.lineTo(px + cell * 0.86, py + cell * 0.38);
					ctx.closePath();
					ctx.fill();
					ctx.globalAlpha = 1;
				} else if (tl.t === 'DELAY') {
					ctx.fillStyle = C.delay;
					ctx.globalAlpha = 0.85;
					ctx.fillRect(px + cell * 0.14, py + cell * 0.62, cell * 0.24, cell * 0.24);
					ctx.globalAlpha = 1;
				} else if (tl.t === 'ENERGY') {
					ctx.strokeStyle = C.energy;
					ctx.globalAlpha = 0.8;
					ctx.lineWidth = Math.max(1.2, cell * 0.045);
					const c = cell * 0.17;
					ctx.beginPath();
					ctx.moveTo(px + cell / 2, py + cell / 2 - c);
					ctx.lineTo(px + cell / 2 + c, py + cell / 2);
					ctx.lineTo(px + cell / 2, py + cell / 2 + c);
					ctx.lineTo(px + cell / 2 - c, py + cell / 2);
					ctx.closePath();
					ctx.stroke();
					ctx.globalAlpha = 1;
				}
			}
		}
		// 网格线
		ctx.strokeStyle = C.grid;
		ctx.lineWidth = 1;
		ctx.beginPath();
		for (let x = 0; x <= w; x++) {
			const gx = Math.round(ox + x * cell) + 0.5;
			ctx.moveTo(gx, oy);
			ctx.lineTo(gx, oy + vis.h * cell);
		}
		for (let y = 0; y <= vis.h; y++) {
			const gy = Math.round(oy + y * cell) + 0.5;
			ctx.moveTo(ox, gy);
			ctx.lineTo(ox + w * cell, gy);
		}
		ctx.stroke();
	}

	function drawCrates() {
		for (const cr of vis.crates) {
			const p = renderPos(`crate${cr.id}`, cr);
			const px = ox + p.x * cell;
			const py = oy + p.y * cell;
			const m = cell * 0.16;
			ctx.save();
			ctx.shadowColor = C.shadow;
			ctx.shadowBlur = cell * 0.12;
			ctx.shadowOffsetY = cell * 0.05;
			ctx.fillStyle = C.crate;
			roundRect(ctx, px + m, py + m, cell - m * 2, cell - m * 2, cell * 0.14);
			ctx.fill();
			ctx.restore();
			ctx.strokeStyle = C.crateDark;
			ctx.lineWidth = Math.max(1, cell * 0.04);
			roundRect(ctx, px + m, py + m, cell - m * 2, cell - m * 2, cell * 0.14);
			ctx.stroke();
			ctx.strokeStyle = C.crateLine;
			ctx.globalAlpha = 0.55;
			ctx.lineWidth = Math.max(1, cell * 0.035);
			ctx.beginPath();
			ctx.moveTo(px + m + cell * 0.14, py + m + cell * 0.14);
			ctx.lineTo(px + cell - m - cell * 0.14, py + cell - m - cell * 0.14);
			ctx.moveTo(px + cell - m - cell * 0.14, py + m + cell * 0.14);
			ctx.lineTo(px + m + cell * 0.14, py + cell - m - cell * 0.14);
			ctx.stroke();
			ctx.globalAlpha = 1;
		}
	}

	function drawTanks(now) {
		for (const tk of vis.tanks) {
			const p = renderPos(`tank${tk.id}`, tk);
			const px = ox + p.x * cell;
			const py = oy + p.y * cell;
			const isA = tk.side === 0;
			const isEnemy = tk.kind !== 'player';
			const main = isEnemy ? C.enemy : isA ? C.a : C.b;
			const dark = isEnemy ? C.enemyDark : isA ? C.aDark : C.bDark;

			if (tk.dead) {
				ctx.save();
				ctx.globalAlpha = 0.28;
				ctx.strokeStyle = main;
				ctx.lineWidth = Math.max(1.5, cell * 0.05);
				const cx0 = px + cell / 2;
				const cy0 = py + cell / 2;
				const r = cell * 0.28;
				ctx.beginPath();
				ctx.moveTo(cx0 - r, cy0 - r);
				ctx.lineTo(cx0 + r, cy0 + r);
				ctx.moveTo(cx0 + r, cy0 - r);
				ctx.lineTo(cx0 - r, cy0 + r);
				ctx.stroke();
				ctx.restore();
				continue;
			}

			const hurt = tk.hurtAt ? Math.max(0, 1 - (now - tk.hurtAt) / 260) : 0;
			const shake = hurt > 0 ? Math.sin(now / 22) * cell * 0.07 * hurt : 0;

			ctx.save();
			ctx.translate(px + cell / 2 + shake, py + cell / 2);
			ctx.rotate((tk.dir * Math.PI) / 2);

			const bodyW = cell * 0.72;
			const bodyH = cell * 0.62;

			// 车身投影
			ctx.fillStyle = C.shadow;
			roundRect(ctx, -bodyW / 2 + cell * 0.03, -bodyH / 2 + cell * 0.06, bodyW, bodyH, cell * 0.12);
			ctx.fill();

			// 车身
			ctx.fillStyle = dark;
			roundRect(ctx, -bodyW / 2, -bodyH / 2, bodyW, bodyH, cell * 0.12);
			ctx.fill();
			ctx.strokeStyle = main;
			ctx.lineWidth = Math.max(1.4, cell * 0.05);
			roundRect(ctx, -bodyW / 2, -bodyH / 2, bodyW, bodyH, cell * 0.12);
			ctx.stroke();

			// 履带
			ctx.fillStyle = main;
			ctx.globalAlpha = 0.5;
			ctx.fillRect(-bodyW / 2, -bodyH / 2 - cell * 0.02, cell * 0.1, bodyH + cell * 0.04);
			ctx.fillRect(bodyW / 2 - cell * 0.1, -bodyH / 2 - cell * 0.02, cell * 0.1, bodyH + cell * 0.04);
			ctx.globalAlpha = 1;

			// 炮管
			ctx.strokeStyle = main;
			ctx.lineWidth = Math.max(2.5, cell * 0.13);
			ctx.lineCap = 'round';
			ctx.beginPath();
			ctx.moveTo(0, 0);
			ctx.lineTo(0, -cell * 0.5);
			ctx.stroke();
			ctx.lineCap = 'butt';

			// 炮口：朝哪边一眼能看出来
			ctx.fillStyle = main;
			ctx.beginPath();
			ctx.arc(0, -cell * 0.5, Math.max(1.6, cell * 0.1), 0, Math.PI * 2);
			ctx.fill();

			// 炮塔
			ctx.fillStyle = main;
			ctx.beginPath();
			ctx.arc(0, 0, cell * 0.13, 0, Math.PI * 2);
			ctx.fill();

			// 受击高亮
			if (hurt > 0) {
				ctx.globalAlpha = hurt * 0.65;
				ctx.fillStyle = C.danger;
				roundRect(ctx, -bodyW / 2, -bodyH / 2, bodyW, bodyH, cell * 0.12);
				ctx.fill();
				ctx.globalAlpha = 1;
			}
			ctx.restore();

			// 护盾
			if (tk.shield) {
				ctx.save();
				ctx.strokeStyle = C.energy;
				ctx.globalAlpha = 0.72;
				ctx.lineWidth = Math.max(1.2, cell * 0.04);
				ctx.beginPath();
				ctx.arc(px + cell / 2, py + cell / 2, cell * 0.42, 0, Math.PI * 2);
				ctx.stroke();
				ctx.globalAlpha = 0.14;
				ctx.fillStyle = C.energy;
				ctx.fill();
				ctx.restore();
			}

			// 阵营字母：敌我用不同字母，描一圈深色，压在棋盘底色上也读得清
			const glyph = isEnemy ? (tk.kind === 'turret' ? 'T' : tk.kind === 'patrol' ? 'P' : 'H') : isA ? 'A' : 'B';
			ctx.font = `700 ${Math.round(cell * 0.32)}px ui-monospace, Consolas, monospace`;
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.lineWidth = Math.max(2.4, cell * 0.09);
			ctx.strokeStyle = C.letterStroke;
			ctx.strokeText(glyph, px + cell * 0.24, py + cell * 0.76);
			ctx.fillStyle = main;
			ctx.globalAlpha = 0.92;
			ctx.fillText(glyph, px + cell * 0.24, py + cell * 0.76);
			ctx.globalAlpha = 1;

			// 炮台：底座画一圈实心环，一眼看出它不会挪窝
			if (tk.kind === 'turret') {
				ctx.strokeStyle = main;
				ctx.globalAlpha = 0.5;
				ctx.lineWidth = Math.max(1.2, cell * 0.04);
				ctx.beginPath();
				ctx.arc(px + cell / 2, py + cell / 2, cell * 0.44, 0, Math.PI * 2);
				ctx.stroke();
				ctx.globalAlpha = 1;
			}

			// 架炮：四角挂四个小直角，表示这一步它是架起来的
			if (tk.brace) {
				ctx.strokeStyle = C.energy;
				ctx.globalAlpha = 0.85;
				ctx.lineWidth = Math.max(1.6, cell * 0.055);
				const r0 = cell * 0.3;
				const c0x = px + cell / 2;
				const c0y = py + cell / 2;
				for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
					ctx.beginPath();
					ctx.moveTo(c0x + sx * r0, c0y + sy * r0 * 0.62);
					ctx.lineTo(c0x + sx * r0, c0y + sy * r0);
					ctx.lineTo(c0x + sx * r0 * 0.62, c0y + sy * r0);
					ctx.stroke();
				}
				ctx.globalAlpha = 1;
			}
		}
	}

	function drawEffects(now) {
		for (let i = effects.length - 1; i >= 0; i--) {
			const fx = effects[i];
			const p = clamp01((now - fx.t0) / fx.dur);
			if (p >= 1) {
				effects.splice(i, 1);
				continue;
			}
			if (fx.kind === 'beam') {
				// 0–55% 延伸，55–100% 淡出
				const stretch = p < 0.55 ? p / 0.55 : 1;
				const alpha = p < 0.55 ? 1 : 1 - (p - 0.55) / 0.45;
				const pts = fx.path;
				const n = Math.max(2, Math.round(pts.length * Math.max(stretch, 0.08)));
				ctx.save();
				ctx.globalAlpha = alpha;
				ctx.strokeStyle = fx.seat === 0 ? C.beam : '#ffe3a8';
				ctx.shadowColor = ctx.strokeStyle;
				ctx.shadowBlur = cell * 0.5;
				ctx.lineWidth = Math.max(1.6, cell * 0.07);
				ctx.lineCap = 'round';
				ctx.lineJoin = 'round';
				ctx.beginPath();
				for (let k = 0; k < n; k++) {
					const pt = pts[k];
					if (k === 0) ctx.moveTo(cx(pt.x), cy(pt.y));
					else ctx.lineTo(cx(pt.x), cy(pt.y));
				}
				ctx.stroke();
				ctx.globalAlpha = alpha * 0.9;
				ctx.strokeStyle = C.beamCore;
				ctx.lineWidth = Math.max(0.8, cell * 0.025);
				ctx.stroke();
				ctx.restore();
			} else if (fx.kind === 'boom') {
				const e = easeOut(p);
				const r = cell * (fx.small ? 0.5 : 1.35) * e;
				ctx.save();
				ctx.globalAlpha = 1 - p;
				ctx.strokeStyle = C.danger;
				ctx.lineWidth = Math.max(1.5, cell * 0.07 * (1 - p));
				ctx.beginPath();
				ctx.arc(cx(fx.x), cy(fx.y), r, 0, Math.PI * 2);
				ctx.stroke();
				ctx.globalAlpha = (1 - p) * 0.35;
				ctx.fillStyle = C.danger;
				ctx.beginPath();
				ctx.arc(cx(fx.x), cy(fx.y), r * 0.7, 0, Math.PI * 2);
				ctx.fill();
				ctx.restore();
			} else if (fx.kind === 'ring') {
				const e = easeOut(p);
				ctx.save();
				ctx.globalAlpha = 1 - p;
				ctx.strokeStyle = fx.color;
				ctx.lineWidth = Math.max(1.2, cell * 0.05);
				ctx.beginPath();
				ctx.arc(cx(fx.x), cy(fx.y), cell * 0.2 + cell * 0.6 * e, 0, Math.PI * 2);
				ctx.stroke();
				ctx.restore();
			} else if (fx.kind === 'float') {
				ctx.save();
				ctx.globalAlpha = 1 - p;
				ctx.fillStyle = fx.color;
				ctx.font = `700 ${Math.round(cell * 0.42)}px ui-monospace, Consolas, monospace`;
				ctx.textAlign = 'center';
				ctx.textBaseline = 'middle';
				ctx.shadowColor = 'rgba(0,0,0,.8)';
				ctx.shadowBlur = 6;
				ctx.fillText(fx.text, cx(fx.x), cy(fx.y) - cell * 0.5 - cell * 0.7 * easeOut(p));
				ctx.restore();
			}
		}
	}

	function draw(now) {
		lastNow = now;
		if (!vis) return;
		ctx.clearRect(0, 0, cw, ch);
		// 底板
		ctx.fillStyle = C.bg;
		ctx.fillRect(0, 0, cw, ch);
		ctx.save();
		roundRect(ctx, ox, oy, cell * vis.w, cell * vis.h, Math.max(4, cell * 0.1));
		ctx.clip();
		drawTiles();
		drawCrates();
		drawTanks(now);
		ctx.restore();
		drawEffects(now);
		// 外框
		ctx.strokeStyle = C.gridStrong;
		ctx.lineWidth = 1.5;
		roundRect(ctx, ox + 0.5, oy + 0.5, cell * vis.w - 1, cell * vis.h - 1, Math.max(4, cell * 0.1));
		ctx.stroke();
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			for (const fx of effects) {
				if (fx.kind === 'beam') {
					ctx.strokeStyle = fx.seat === 0 ? C.beam : '#ffe3a8';
					ctx.lineWidth = Math.max(1.6, cell * 0.07);
					ctx.beginPath();
					fx.path.forEach((point, i) => i ? ctx.lineTo(cx(point.x), cy(point.y)) : ctx.moveTo(cx(point.x), cy(point.y)));
					ctx.stroke();
				} else if (fx.kind === 'boom' || fx.kind === 'ring') {
					ctx.strokeStyle = fx.kind === 'ring' ? fx.color : C.danger;
					ctx.lineWidth = Math.max(2, cell * 0.06);
					ctx.beginPath();
					ctx.arc(cx(fx.x), cy(fx.y), cell * 0.35, 0, Math.PI * 2);
					ctx.stroke();
				}
			}
		}
		if (previewPath?.length > 1) {
			ctx.save();
			ctx.strokeStyle = '#fff1ad';
			ctx.lineWidth = Math.max(2, cell * 0.075);
			ctx.setLineDash([Math.max(3, cell * 0.14), Math.max(3, cell * 0.1)]);
			ctx.beginPath();
			previewPath.forEach((point, i) => i ? ctx.lineTo(cx(point.x), cy(point.y)) : ctx.moveTo(cx(point.x), cy(point.y)));
			ctx.stroke();
			ctx.restore();
		}
		// 敌人的这一步：虚线换成红的，画完在落点上点一个圈
		if (previewFoes?.length) {
			ctx.save();
			ctx.strokeStyle = 'rgba(232,130,124,.85)';
			ctx.lineWidth = Math.max(1.6, cell * 0.055);
			ctx.setLineDash([Math.max(2, cell * 0.1), Math.max(3, cell * 0.12)]);
			for (const path of previewFoes) {
				if (path.length < 2) continue;
				ctx.beginPath();
				path.forEach((point, i) => i ? ctx.lineTo(cx(point.x), cy(point.y)) : ctx.moveTo(cx(point.x), cy(point.y)));
				ctx.stroke();
			}
			ctx.setLineDash([]);
			for (const path of previewFoes) {
				const last = path[path.length - 1];
				if (!last) continue;
				ctx.beginPath();
				ctx.arc(cx(last.x), cy(last.y), cell * 0.34, 0, Math.PI * 2);
				ctx.stroke();
			}
			ctx.restore();
		}
		if (drawCursor && drawCursor.x >= 0 && drawCursor.y >= 0 && drawCursor.x < vis.w && drawCursor.y < vis.h) {
			ctx.strokeStyle = '#fff1ad';
			ctx.lineWidth = Math.max(2, cell * 0.07);
			ctx.strokeRect(ox + drawCursor.x * cell + 2, oy + drawCursor.y * cell + 2, cell - 4, cell - 4);
		}
	}

	/* ---------- 对外 ---------- */

	const ro = new ResizeObserver(() => {
		resize();
		draw(performance.now());
	});
	ro.observe(canvas);

	// 站点切换深浅色时棋盘要跟着换一份配色，否则浅色页面上会杵着一块黑
	// 工作台和主棋盘是两个实例，共享模块级的 C，所以这里不做“切过就跳过”的判断，
	// 各自重绘一次最省事，也避免后建的那个实例读不到新调色板。
	const themeWatch = new MutationObserver(() => {
		C = PALETTES[currentTheme()];
		draw(performance.now());
	});
	themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

	return {
		setState(state) {
			syncFromState(state);
			drawCursor = null;
			previewPath = null;
			previewFoes = null;
			ghostMines = new Set();
			resize();
			draw(performance.now());
		},
		setCursor(point) {
			drawCursor = point ? { x: point.x, y: point.y } : null;
			draw(performance.now());
		},
		setPreview(path) {
			previewPath = path?.map((point) => ({ x: point.x ?? point[0], y: point.y ?? point[1] })) || null;
			draw(performance.now());
		},
		/** 关卡里敌人的这一步走哪儿：和玩家那条黄色虚线一起画，换成红的 */
		setFoePreview(paths) {
			previewFoes = (paths || [])
				.map((path) => (path || []).map((point) => ({ x: point.x ?? point[0], y: point.y ?? point[1] })))
				.filter((path) => path.length > 1);
			draw(performance.now());
		},
		/** 预览里这一步要埋的雷：先画个虚线圈占位 */
		setGhostMines(points) {
			ghostMines = new Set((points || []).map((p) => (p.y ?? p[1]) * vis.w + (p.x ?? p[0])));
			draw(performance.now());
		},
		setSpeed,
		isPlaying() { return playing; },
		draw,
		/** 把屏幕坐标换成格子坐标，编辑器点格子用 */
		hitTest(clientX, clientY) {
			if (!vis || cell <= 0) return null;
			const rect = canvas.getBoundingClientRect();
			if (!rect.width || !rect.height) return null;
			const px = ((clientX - rect.left) / rect.width) * cw;
			const py = ((clientY - rect.top) / rect.height) * ch;
			const gx = Math.floor((px - ox) / cell);
			const gy = Math.floor((py - oy) / cell);
			if (gx < 0 || gy < 0 || gx >= vis.w || gy >= vis.h) return null;
			return { x: gx, y: gy };
		},
		play,
		skip,
		stop,
		setSpeed,
		isPlaying() { return playing; },
	};
}
