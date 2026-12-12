/* ============================================================
   指令坦克 · 规则引擎
   ------------------------------------------------------------
   铁律：本文件不出现 document / window / canvas / fetch / Date.now / Math.random。
   所有函数都是纯的（或者只改传进来的、由 resolveTurn 新建的状态副本），
   这样 AI、Worker、回放、以后的服务端结算都能直接复用同一份代码。

   坐标 (x, y)，左上角 (0,0)，x 向右、y 向下。
   朝向 0/1/2/3 = 北/东/南/西，顺时针递增。
   ============================================================ */

export const RULES_VERSION = 2;

export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];
export const DIR_NAME = ['北', '东', '南', '西'];

/** 对战用的基础指令：AI 枚举就是在这六个上做笛卡尔积，别往里加东西 */
export const CMD_LIST = ['FWD', 'BACK', 'TURN_L', 'TURN_R', 'FIRE', 'WAIT'];
/** 关卡模式额外开放的指令，靠地图 rules.cmds 逐关解锁 */
export const EXTRA_CMDS = ['DASH', 'MINE', 'BRACE'];
/** 全部指令，只用于校验与字典 */
export const CMD_ALL = [...CMD_LIST, ...EXTRA_CMDS];
export const CMD_LABEL = {
	FWD: '前进',
	BACK: '后退',
	TURN_L: '左转',
	TURN_R: '右转',
	FIRE: '开火',
	WAIT: '等待',
	DASH: '冲刺',
	MINE: '布雷',
	BRACE: '架炮',
};
export const CMD_GLYPH = {
	FWD: '↑',
	BACK: '↓',
	TURN_L: '↺',
	TURN_R: '↻',
	FIRE: '✳',
	WAIT: '·',
	DASH: '⇈',
	MINE: '◉',
	BRACE: '⌂',
};
export const CMD_TIP = {
	FWD: '朝前走一格',
	BACK: '朝后倒一格',
	TURN_L: '逆时针转 90°',
	TURN_R: '顺时针转 90°',
	FIRE: '激光直射',
	WAIT: '原地不动',
	DASH: '连走两格，撞到就停',
	MINE: '在脚下埋一颗雷，谁踩上去谁炸',
	BRACE: '本步挨打减 1，开火多 1 点伤害',
};

/* 地图字符 → 地块 */
const CHAR_TILE = {
	'.': 'FLOOR',
	W: 'WALL',
	'/': 'MIRROR_A',
	'\\': 'MIRROR_B',
	'^': 'CONVEYOR',
	'>': 'CONVEYOR',
	v: 'CONVEYOR',
	'<': 'CONVEYOR',
	m: 'MINE',
	P: 'PRIORITY',
	D: 'DELAY',
	E: 'ENERGY',
	X: 'EXIT',
};
const CONVEYOR_DIR = { '^': 0, '>': 1, v: 2, '<': 3 };

/** 地图字符 → 地块对象；编辑器逐格重绘时也要用同一张表，免得两处对不上 */
export function tileFromChar(ch) {
	const t = CHAR_TILE[ch];
	if (!t) return null;
	return t === 'CONVEYOR' ? { t, dir: CONVEYOR_DIR[ch] } : { t };
}

/** 编辑器工具栏用的字符清单，顺序即显示顺序 */
export const TILE_CHARS = ['.', 'W', '/', '\\', '^', '>', 'v', '<', 'm', 'P', 'D', 'E'];

/* 数值全部集中在这里，别散到各处 */
export const BALANCE = {
	hp: 3,
	turnLimit: 30,
	energyMax: 3,
	energyCooldown: 2, // 占位整轮数：消耗回合 R 之后，R+1、R+2 冷却，R+3 起可用
	shieldCost: 1,
	extraCost: 2,
	shieldMax: 1,
	bounceMax: 3,
	pushMax: 3,
	sizeMin: 8,
	sizeMax: 16,
	dashMax: 2, // 冲刺一次最多走两格
	braceArmor: 1, // 架炮本步减伤
	bracePower: 1, // 架炮本步开火加伤
	mineMax: 6, // 玩家自己埋的雷上限，超了最老的一颗失效
};

/* ---------- 单位类型 ----------
   关卡里的敌人和玩家共用一套坦克结构，这样推挤、激光、地雷、传送带
   全部走同一条结算路径，不用为"敌人"再写一份物理。 */

export const UNIT = {
	PLAYER: 'player',
	TURRET: 'turret', // 炮台：不动，按朝向开火；sweep 的每回合转 90°
	PATROL: 'patrol', // 巡逻：沿一条直线来回走，走到头掉头
	HUNTER: 'hunter', // 猎手：每步朝玩家靠近，够得着就开火
};

export const UNIT_LABEL = {
	player: '我方',
	turret: '炮台',
	patrol: '巡逻车',
	hunter: '猎手',
};

/** 敌人每回合固定三步，和玩家一样走同一套阶段 */
const ENEMY_STEPS = 3;

/* ---------- 小工具 ---------- */

const inBounds = (s, x, y) => x >= 0 && y >= 0 && x < s.w && y < s.h;
const idxOf = (s, x, y) => y * s.w + x;

/** 墙与镜面都不可通行 */
export function isSolid(tile) {
	return tile.t === 'WALL' || tile.t === 'MIRROR_A' || tile.t === 'MIRROR_B';
}

export function tileAt(s, x, y) {
	return s.tiles[idxOf(s, x, y)];
}

export function tankAt(s, x, y) {
	for (const t of s.tanks) if (t.hp > 0 && t.x === x && t.y === y) return t;
	return null;
}

export function crateAt(s, x, y) {
	for (const c of s.crates) if (c.x === x && c.y === y) return c;
	return null;
}

/** 反射：`/` 北↔东、南↔西；`\` 北↔西、南↔东 */
export function reflect(dir, kind) {
	if (kind === 'MIRROR_A') return dir === 0 ? 1 : dir === 1 ? 0 : dir === 2 ? 3 : 2;
	return dir === 0 ? 3 : dir === 3 ? 0 : dir === 2 ? 1 : 2;
}

/* ---------- 地图解析与校验 ---------- */

/**
 * 解析地图定义，返回 { ok, tiles, errors, warnings }。
 * tiles 是共享的只读数组，元素 { t, dir? }。
 */
export function parseMap(def) {
	const errors = [];
	const warnings = [];
	if (!def || typeof def !== 'object' || Array.isArray(def)) return { ok: false, tiles: [], errors: ['地图必须是对象'], warnings };
	const w = def.w;
	const h = def.h;
	const dimensionsValid = Number.isInteger(w) && Number.isInteger(h)
		&& w >= BALANCE.sizeMin && w <= BALANCE.sizeMax
		&& h >= BALANCE.sizeMin && h <= BALANCE.sizeMax;
	if (def.v !== 1) errors.push('地图版本必须是 1');
	if (!Number.isInteger(w) || w < BALANCE.sizeMin || w > BALANCE.sizeMax) errors.push(`宽度要在 ${BALANCE.sizeMin}–${BALANCE.sizeMax} 且为整数`);
	if (!Number.isInteger(h) || h < BALANCE.sizeMin || h > BALANCE.sizeMax) errors.push(`高度要在 ${BALANCE.sizeMin}–${BALANCE.sizeMax} 且为整数`);
	if (typeof def.name !== 'string' || !def.name.trim() || def.name.length > 40) errors.push('地图名称须为 1–40 个字符');
	if (!Array.isArray(def.rows)) errors.push('rows 必须是数组');
	if (!Array.isArray(def.spawns)) errors.push('spawns 必须是数组');
	if (def.crates !== undefined && !Array.isArray(def.crates)) errors.push('crates 必须是数组');
	if (!def.rules || typeof def.rules !== 'object' || Array.isArray(def.rules)) errors.push('rules 必须是对象');
	const rows = Array.isArray(def.rows) ? def.rows : [];
	const spawns = Array.isArray(def.spawns) ? def.spawns : [];
	const crates = Array.isArray(def.crates) ? def.crates : [];
	const rules = def.rules && typeof def.rules === 'object' && !Array.isArray(def.rules) ? def.rules : {};
	if (dimensionsValid && rows.length !== h) errors.push(`行数应为 ${h}，实际 ${rows.length}`);
	let inputSize = Infinity;
	try { inputSize = new TextEncoder().encode(JSON.stringify(def)).byteLength; } catch {}
	if (inputSize > 16384) errors.push('地图 JSON 超过 16 KiB');
	if (!dimensionsValid || errors.length) return { ok: false, tiles: [], errors, warnings };

	const tiles = [];
	for (let y = 0; y < h; y++) {
		const row = rows[y];
		if (typeof row !== 'string') { errors.push(`第 ${y + 1} 行必须是字符串`); continue; }
		if (row.length !== w) { errors.push(`第 ${y + 1} 行宽度应为 ${w}，实际 ${row.length}`); continue; }
		for (let x = 0; x < w; x++) {
			const ch = row[x];
			const t = CHAR_TILE[ch];
			if (!t) errors.push(`第 ${y + 1} 行第 ${x + 1} 列有未知字符「${ch}」`);
			tiles.push(t === 'CONVEYOR' ? { t, dir: CONVEYOR_DIR[ch] } : { t: t || 'FLOOR' });
		}
	}
	if (tiles.length !== w * h) return { ok: false, tiles, errors, warnings };

	if (spawns.length !== 2) errors.push('出生点必须恰好 2 个');
	for (const [i, sp] of spawns.entries()) {
		if (!sp || typeof sp !== 'object' || !Number.isInteger(sp.x) || !Number.isInteger(sp.y)) { errors.push(`出生点 ${i} 坐标非法`); continue; }
		if (!inBounds({ w, h }, sp.x, sp.y)) { errors.push(`出生点 ${i} 在地图外`); continue; }
		const tl = tiles[idxOf({ w, h }, sp.x, sp.y)];
		if (isSolid(tl) || tl.t === 'MINE' || tl.t === 'CONVEYOR' || tl.t === 'ENERGY') errors.push(`出生点 ${i} 落在不可用的地块上`);
		if (sp.dir !== undefined && (!Number.isInteger(sp.dir) || sp.dir < 0 || sp.dir > 3)) errors.push(`出生点 ${i} 朝向非法`);
	}
	if (spawns.length === 2 && spawns.every((sp) => Number.isInteger(sp?.x) && Number.isInteger(sp?.y))) {
		if (spawns[0].x === spawns[1].x && spawns[0].y === spawns[1].y) errors.push('两个出生点不能重叠');
		const d = Math.abs(spawns[0].x - spawns[1].x) + Math.abs(spawns[0].y - spawns[1].y);
		if (d < 4) errors.push('两个出生点至少要隔 4 格（曼哈顿距离）');
	}

	if (crates.length > 2) errors.push('箱子最多 2 个');
	const seen = new Set();
	for (const [i, c] of crates.entries()) {
		if (!c || typeof c !== 'object' || !Number.isInteger(c.x) || !Number.isInteger(c.y) || !inBounds({ w, h }, c.x, c.y)) { errors.push(`箱子 ${i} 坐标非法`); continue; }
		const k = `${c.x},${c.y}`;
		if (seen.has(k)) errors.push(`箱子 ${i} 与其他重叠`);
		seen.add(k);
		const tl = tiles[idxOf({ w, h }, c.x, c.y)];
		if (isSolid(tl) || tl.t === 'MINE') errors.push(`箱子 ${i} 不能放在墙、镜面或地雷上`);
		if (tl.t === 'ENERGY') warnings.push(`箱子 ${i} 压在充能点上，占位挡住收益`);
		for (const sp of spawns) if (sp && sp.x === c.x && sp.y === c.y) errors.push(`箱子 ${i} 与出生点重叠`);
	}

	if (rules.hp !== undefined && (!Number.isInteger(rules.hp) || rules.hp < 1 || rules.hp > 5)) errors.push('HP 要在 1–5');
	if (rules.first !== undefined && rules.first !== 0 && rules.first !== 1) errors.push('先手只能是 0 或 1');
	if (rules.turnLimit !== undefined && (!Number.isInteger(rules.turnLimit) || rules.turnLimit < 1 || rules.turnLimit > 30)) errors.push('回合上限要在 1–30');
	if (rules.energy !== undefined && typeof rules.energy !== 'boolean') errors.push('energy 必须是布尔值');
	if (rules.banned !== undefined) {
		if (!Array.isArray(rules.banned)) errors.push('banned 必须是数组');
		else for (const b of rules.banned) if (!CMD_LIST.includes(b) || b === 'WAIT') errors.push(`禁用指令非法：${b}`);
	}
	if (rules.energy === false && tiles.some((t) => t.t === 'ENERGY')) errors.push('关闭能量时不能放充能点');

	if (spawns.length === 2 && errors.length === 0) {
		const seenCell = new Set();
		const start = idxOf({ w, h }, spawns[0].x, spawns[0].y);
		const goal = idxOf({ w, h }, spawns[1].x, spawns[1].y);
		const stack = [start];
		seenCell.add(start);
		while (stack.length) {
			const cur = stack.pop();
			const cx = cur % w;
			const cy = (cur / w) | 0;
			for (let d = 0; d < 4; d++) {
				const nx = cx + DX[d], ny = cy + DY[d];
				if (!inBounds({ w, h }, nx, ny)) continue;
				const ni = idxOf({ w, h }, nx, ny);
				if (!seenCell.has(ni) && !isSolid(tiles[ni])) { seenCell.add(ni); stack.push(ni); }
			}
		}
		if (!seenCell.has(goal)) errors.push('两个出生点之间走不通');
	}

	const interact = tiles.filter((t) => t.t !== 'FLOOR' && t.t !== 'WALL').length;
	if (interact < 3) warnings.push('可交互地块少于 3 个，这张图大概只剩对射');
	for (const [i, sp] of spawns.entries()) {
		if (sp?.dir === undefined || !Number.isInteger(sp.dir) || !inBounds({ w, h }, sp.x, sp.y)) continue;
		const nx = sp.x + DX[sp.dir], ny = sp.y + DY[sp.dir];
		if (inBounds({ w, h }, nx, ny) && isSolid(tiles[idxOf({ w, h }, nx, ny)])) warnings.push(`出生点 ${i} 正对着墙，开局会自己撞一下`);
	}
	return { ok: errors.length === 0, tiles, errors, warnings };
}

/* ---------- 关卡解析（多单位） ---------- */

/**
 * 关卡地图：一个玩家席位加若干敌人。
 * 格子、箱子走 parseMap 那套字符表，差别只在出生点数量和单位类型。
 * 敌人和玩家共用坦克结构，所以推挤、激光、地雷、传送带全走同一条结算路径。
 */
export function parseLevel(def) {
	const errors = [];
	const warnings = [];
	if (!def || typeof def !== 'object' || Array.isArray(def)) return { ok: false, tiles: [], errors: ['地图必须是对象'], warnings };
	const w = def.w;
	const h = def.h;
	// 关卡比对战自由些：小房间可以小到 5×5，大一点的合战到 20×20
	const dimensionsValid = Number.isInteger(w) && Number.isInteger(h)
		&& w >= 5 && w <= 20
		&& h >= 5 && h <= 20;
	if (def.v !== 1) errors.push('地图版本必须是 1');
	if (!dimensionsValid) errors.push('尺寸要在 5–20 之间且为整数');
	if (!Array.isArray(def.rows)) errors.push('rows 必须是数组');
	if (!Array.isArray(def.units)) errors.push('units 必须是数组');
	if (!def.rules || typeof def.rules !== 'object' || Array.isArray(def.rules)) errors.push('rules 必须是对象');
	if (!dimensionsValid || !Array.isArray(def.rows)) return { ok: false, tiles: [], errors, warnings };
	const rows = def.rows;
	if (rows.length !== h) errors.push(`行数应为 ${h}，实际 ${rows.length}`);

	const tiles = [];
	let badRow = false;
	for (let y = 0; y < h; y++) {
		const row = rows[y];
		if (typeof row !== 'string') { errors.push(`第 ${y + 1} 行必须是字符串`); badRow = true; continue; }
		if (row.length !== w) { errors.push(`第 ${y + 1} 行宽度应为 ${w}，实际 ${row.length}`); badRow = true; continue; }
		for (let x = 0; x < w; x++) {
			const ch = row[x];
			const t = CHAR_TILE[ch];
			if (!t) { errors.push(`第 ${y + 1} 行第 ${x + 1} 列有未知字符「${ch}」`); badRow = true; }
			tiles.push(t === 'CONVEYOR' ? { t, dir: CONVEYOR_DIR[ch] } : { t: t || 'FLOOR' });
		}
	}
	if (badRow || tiles.length !== w * h) return { ok: false, tiles, errors, warnings };

	const units = def.units;
	if (units.length > 8) errors.push('单位最多 8 个');
	const occupied = new Set();
	let players = 0;
	let foes = 0;
	const kinds = Object.values(UNIT);
	for (const [i, u] of units.entries()) {
		if (!u || typeof u !== 'object' || Array.isArray(u)) { errors.push(`单位 ${i} 格式非法`); continue; }
		if (!Number.isInteger(u.x) || !Number.isInteger(u.y) || !inBounds({ w, h }, u.x, u.y)) { errors.push(`单位 ${i} 坐标非法`); continue; }
		const tl = tiles[idxOf({ w, h }, u.x, u.y)];
		if (isSolid(tl)) errors.push(`单位 ${i} 站在墙或镜面上`);
		if (tl.t === 'CONVEYOR') errors.push(`单位 ${i} 站在传送带上，开局就会被带走`);
		const key = `${u.x},${u.y}`;
		if (occupied.has(key)) errors.push(`单位 ${i} 与其他单位重叠`);
		occupied.add(key);
		const kind = u.kind ?? UNIT.PLAYER;
		if (!kinds.includes(kind)) errors.push(`单位 ${i} 类型未知：${kind}`);
		if (u.side !== 0 && u.side !== 1) errors.push(`单位 ${i} 的 side 只能是 0 或 1`);
		if (kind === UNIT.PLAYER) {
			players += 1;
			if (u.side === 1) errors.push(`单位 ${i} 是我方，side 不能是 1`);
		} else {
			foes += 1;
			if (u.side !== 1) errors.push(`单位 ${i} 是敌人，side 必须是 1`);
		}
		if (u.dir !== undefined && (!Number.isInteger(u.dir) || u.dir < 0 || u.dir > 3)) errors.push(`单位 ${i} 朝向非法`);
		if (u.hp !== undefined && (!Number.isInteger(u.hp) || u.hp < 1 || u.hp > 9)) errors.push(`单位 ${i} 血量要在 1–9`);
		if (kind === UNIT.PATROL) {
			if (u.axis !== 'x' && u.axis !== 'y') errors.push(`单位 ${i} 是巡逻车，axis 只能是 x 或 y`);
			if (!Number.isInteger(u.from) || !Number.isInteger(u.to)) errors.push(`单位 ${i} 是巡逻车，要给整数 from / to`);
		}
	}
	if (players !== 1) errors.push('关卡必须有且只有一个我方单位');
	if (foes < 1) errors.push('关卡至少要有一个敌人');

	const crates = Array.isArray(def.crates) ? def.crates : [];
	if (crates.length > 4) errors.push('箱子最多 4 个');
	const seenCrate = new Set();
	for (const [i, c] of crates.entries()) {
		if (!c || typeof c !== 'object' || !Number.isInteger(c.x) || !Number.isInteger(c.y) || !inBounds({ w, h }, c.x, c.y)) { errors.push(`箱子 ${i} 坐标非法`); continue; }
		const k = `${c.x},${c.y}`;
		if (seenCrate.has(k) || occupied.has(k)) errors.push(`箱子 ${i} 与其他东西重叠`);
		seenCrate.add(k);
		const tl = tiles[idxOf({ w, h }, c.x, c.y)];
		if (isSolid(tl) || tl.t === 'MINE') errors.push(`箱子 ${i} 不能放在墙、镜面或地雷上`);
	}

	const rules = def.rules;
	if (rules.hp !== undefined && (!Number.isInteger(rules.hp) || rules.hp < 1 || rules.hp > 9)) errors.push('HP 要在 1–9');
	if (rules.turnLimit !== undefined && (!Number.isInteger(rules.turnLimit) || rules.turnLimit < 1 || rules.turnLimit > 40)) errors.push('回合上限要在 1–40');
	if (rules.first !== undefined && rules.first !== 0 && rules.first !== 1) errors.push('先手只能是 0 或 1');
	if (rules.cmds !== undefined) {
		if (!Array.isArray(rules.cmds)) errors.push('cmds 必须是数组');
		else for (const c of rules.cmds) if (!CMD_ALL.includes(c)) errors.push(`指令非法：${c}`);
	}
	if (rules.energy === false && tiles.some((t) => t.t === 'ENERGY')) errors.push('关闭能量时不能放充能点');

	if (!errors.length) {
		// 玩家至少要够得着每个敌人：连不上的关卡是无解的
		const seen = new Set();
		const start = units.findIndex((u) => (u.kind ?? UNIT.PLAYER) === UNIT.PLAYER);
		const p = units[start];
		const stack = [idxOf({ w, h }, p.x, p.y)];
		seen.add(stack[0]);
		while (stack.length) {
			const cur = stack.pop();
			const cx = cur % w;
			const cy = (cur / w) | 0;
			for (let d = 0; d < 4; d++) {
				const nx = cx + DX[d];
				const ny = cy + DY[d];
				if (!inBounds({ w, h }, nx, ny)) continue;
				const ni = idxOf({ w, h }, nx, ny);
				if (!seen.has(ni) && !isSolid(tiles[ni])) { seen.add(ni); stack.push(ni); }
			}
		}
		for (const [i, u] of units.entries()) {
			if ((u.kind ?? UNIT.PLAYER) === UNIT.PLAYER) continue;
			if (!seen.has(idxOf({ w, h }, u.x, u.y))) errors.push(`敌人 ${i} 从我方出发走不到，这一关无解`);
		}
	}

	return { ok: errors.length === 0, tiles, errors, warnings };
}

/* ---------- 建局 ---------- */

/**
 * 从地图定义建一个可结算的初始状态。
 * tiles 与 map 共享只读，其余字段每局新建。
 * 传了 level（关卡元数据）或地图自带 units，就走关卡那套解析。
 */
export function createMatch(def, level = null) {
	const isLevel = !!level || Array.isArray(def.units);
	const parsed = isLevel ? parseLevel(def) : parseMap(def);
	if (!parsed.ok) {
		const err = new Error(`地图不可用：${parsed.errors.join('；')}`);
		err.errors = parsed.errors;
		throw err;
	}
	const w = def.w;
	const h = def.h;
	const rules = {
		hp: def.rules?.hp ?? BALANCE.hp,
		first: def.rules?.first ?? 0,
		turnLimit: def.rules?.turnLimit ?? (isLevel ? 12 : BALANCE.turnLimit),
		banned: Array.isArray(def.rules?.banned) ? def.rules.banned.slice() : [],
		energy: def.rules?.energy !== false,
		cmds: Array.isArray(def.rules?.cmds)
			? def.rules.cmds.slice()
			: (isLevel ? [...CMD_ALL] : CMD_LIST.slice()),
	};
	const map = {
		...def,
		spawns: (def.spawns || []).map((sp, i) => ({ ...sp, dir: sp.dir ?? (i === 0 ? 1 : 3) })),
		units: isLevel ? def.units.map((u) => ({ ...u })) : [],
		crates: (def.crates || []).map((crate) => ({ ...crate })),
		rules,
	};
	const tanks = isLevel
		? def.units.map((u, i) => ({
			id: i,
			x: u.x,
			y: u.y,
			dir: u.dir ?? 1,
			hp: u.hp ?? rules.hp,
			shield: false,
			energy: 0,
			side: u.side ?? 0,
			kind: u.kind ?? UNIT.PLAYER,
			brain: brainOf(u),
			brace: false,
			label: u.label ?? '',
		}))
		: def.spawns.map((sp, i) => ({
			id: i,
			x: sp.x,
			y: sp.y,
			dir: sp.dir ?? (i === 0 ? 1 : 3),
			hp: rules.hp,
			shield: false,
			energy: 0,
			side: i,
			kind: UNIT.PLAYER,
			brain: null,
			brace: false,
			label: '',
		}));
	return {
		rulesVersion: RULES_VERSION,
		map,
		level: level ? normalizeLevel(level) : null,
		w,
		h,
		tiles: parsed.tiles,
		tanks,
		crates: (def.crates || []).map((c, i) => ({ id: i, x: c.x, y: c.y })),
		minesUsed: new Set(),
		planted: [], // 玩家自己埋的雷，[idx]，按埋的顺序，超上限丢最老的
		energyReady: tanks.map(() => 0),
		turn: 1,
		first: rules.first,
		outcome: null,
	};
}

/** 敌人行为参数深拷贝，cloneState 每回合都要用 */
function brainOf(u) {
	const kind = u.kind ?? UNIT.PLAYER;
	if (kind === UNIT.TURRET) return { kind, sweep: !!u.sweep };
	if (kind === UNIT.PATROL) return { kind, axis: u.axis, from: u.from, to: u.to, at: u.from, step: u.from < u.to ? 1 : -1 };
	if (kind === UNIT.HUNTER) return { kind };
	return null;
}

/** 关卡元数据只留结算要用的部分，避免把整份关卡塞进每一帧快照 */
function normalizeLevel(level) {
	return {
		id: level.id ?? 0,
		name: level.name ?? '',
		brief: level.brief ?? '',
		goal: level.goal ?? { type: 'eliminate' },
	};
}

export function cloneState(s) {
	return {
		rulesVersion: s.rulesVersion,
		map: s.map,
		level: s.level,
		w: s.w,
		h: s.h,
		tiles: s.tiles,
		tanks: s.tanks.map((t) => ({ ...t, brain: t.brain ? { ...t.brain } : null })),
		crates: s.crates.map((c) => ({ ...c })),
		minesUsed: new Set(s.minesUsed),
		planted: s.planted.slice(),
		energyReady: s.energyReady.slice(),
		turn: s.turn,
		first: s.first,
		outcome: s.outcome ? { ...s.outcome } : null,
	};
}

export function snapshotOf(s) {
	return {
		turn: s.turn,
		first: s.first,
		tanks: s.tanks.map((t) => ({ ...t, brain: t.brain ? { ...t.brain } : null })),
		crates: s.crates.map((c) => ({ ...c })),
		minesUsed: [...s.minesUsed],
		planted: s.planted.slice(),
		energyReady: s.energyReady.slice(),
		outcome: s.outcome ? { ...s.outcome } : null,
	};
}

/* ---------- 计划校验 ---------- */

/** 槽位数：买了额外槽是 4，否则 3 */
export function slotCount(plan) {
	return 3 + (plan?.buyExtra ? 1 : 0);
}

/**
 * 规范并校验一份计划。成功返回 { ok: true, plan }，失败返回 { ok: false, error }。
 * 空槽补 WAIT；超出的槽位按错误处理（不静默丢弃，免得掩盖前端 bug）。
 */
export function normalizePlan(state, seat, raw) {
	const tank = state.tanks[seat];
	if (!tank) return { ok: false, error: '没有这个席位' };
	const rules = state.map.rules || {};
	const banned = state.map.rules?.banned || [];
	const pool = Array.isArray(rules.cmds) && rules.cmds.length ? rules.cmds : CMD_LIST;
	const buyShield = !!raw?.buyShield;
	const buyExtra = !!raw?.buyExtra;
	const slots = 3 + (buyExtra ? 1 : 0);

	const given = Array.isArray(raw?.commands) ? raw.commands : [];
	if (given.length > slots) return { ok: false, error: `本回合最多 ${slots} 条指令` };

	const cmds = given.slice();
	while (cmds.length < slots) cmds.push('WAIT');

	for (const c of cmds) {
		if (!CMD_ALL.includes(c)) return { ok: false, error: `未知指令「${c}」` };
		if (pool && !pool.includes(c)) return { ok: false, error: `本关还没解锁「${CMD_LABEL[c]}」` };
		if (c !== 'WAIT' && banned.includes(c)) return { ok: false, error: `本图禁用「${CMD_LABEL[c]}」` };
	}

	if (tank.hp <= 0) {
		if (cmds.some((c) => c !== 'WAIT')) return { ok: false, error: '已经出局，不能再行动' };
		return { ok: true, plan: { commands: cmds, buyShield: false, buyExtra: false } };
	}

	const cost = (buyShield ? BALANCE.shieldCost : 0) + (buyExtra ? BALANCE.extraCost : 0);
	if (cost > tank.energy) return { ok: false, error: `能量不够（需要 ${cost}，现有 ${tank.energy}）` };
	if (buyShield && tank.shield) return { ok: false, error: '已经有护盾了' };
	if (rules.energy === false && (buyShield || buyExtra)) return { ok: false, error: '本图关闭了能量' };

	return { ok: true, plan: { commands: cmds, buyShield, buyExtra } };
}

/* ---------- 结算 ---------- */

function initiative(s, tank) {
	const t = tileAt(s, tank.x, tank.y);
	if (t.t === 'PRIORITY') return 1;
	if (t.t === 'DELAY') return -1;
	return 0;
}

/** 同一子阶段内的行动顺序：优先格先动，同分本轮先手在前 */
function orderTanks(s, list) {
	return list
		.map((tk, i) => ({ tk, i }))
		.sort((a, b) => {
			const d = initiative(s, b.tk) - initiative(s, a.tk);
			if (d) return d;
			const fa = a.tk.side === s.first ? 0 : 1;
			const fb = b.tk.side === s.first ? 0 : 1;
			if (fa !== fb) return fa - fb;
			return a.i - b.i;
		})
		.map((o) => o.tk);
}

function damage(s, tank, source, ev, extra = 0) {
	if (tank.hp <= 0) return;
	if (tank.shield) {
		tank.shield = false;
		ev.push({ t: 'SHIELD_BREAK', seat: tank.id });
		return;
	}
	// 架炮：这一步挨打减伤，本步结束统一清零
	let amount = 1 + extra;
	if (tank.brace) {
		amount = Math.max(0, amount - BALANCE.braceArmor);
		ev.push({ t: 'BRACE_SAVE', seat: tank.id });
		if (amount === 0) return;
	}
	tank.hp -= amount;
	ev.push({ t: 'HIT', seat: tank.id, amount, source, hp: tank.hp });
	if (tank.hp <= 0) {
		tank.hp = 0;
		ev.push({ t: 'DEATH', seat: tank.id });
	}
}

/** 这一步这个席位要执行什么；席位没有计划就当等待（出局、或敌人没生成） */
function cmdAt(cmds, id, step) {
	return cmds[id]?.[step] ?? 'WAIT';
}

/** 这一格有没有一颗活雷：地图上画的，或者玩家自己埋的 */
function hasMine(s, x, y) {
	const idx = idxOf(s, x, y);
	if (s.minesUsed.has(idx)) return false;
	if (s.tiles[idx].t === 'MINE') return true;
	return s.planted.includes(idx);
}

/** 落点登记：站上去的地雷稍后统一引爆，哪怕随后又被推走 */
function noteTile(s, x, y, pending) {
	const idx = idxOf(s, x, y);
	if (hasMine(s, x, y)) pending.add(idx);
}

/** 在自己脚下埋一颗雷。埋的瞬间不炸自己——踩上去才算数。 */
function plantMine(s, tank, ev) {
	const idx = idxOf(s, tank.x, tank.y);
	if (s.tiles[idx].t === 'MINE') {
		ev.push({ t: 'BUMP', seat: tank.id, x: tank.x, y: tank.y, kind: 'mine' });
		return;
	}
	if (s.planted.includes(idx)) {
		ev.push({ t: 'BUMP', seat: tank.id, x: tank.x, y: tank.y, kind: 'mine' });
		return;
	}
	s.planted.push(idx);
	ev.push({ t: 'MINE_PLANT', seat: tank.id, x: tank.x, y: tank.y });
	while (s.planted.length > BALANCE.mineMax) {
		const gone = s.planted.shift();
		ev.push({ t: 'MINE_FADE', x: gone % s.w, y: (gone / s.w) | 0 });
	}
}

function moveEntity(ent, x, y) {
	ent.x = x;
	ent.y = y;
}

/** 从 (x,y) 出发收集一条推挤链。返回 { ok, chain, reason } */
function planPush(s, x, y, dir) {
	const chain = [];
	let cx = x;
	let cy = y;
	for (;;) {
		if (!inBounds(s, cx, cy)) return { ok: false, chain, reason: 'edge' };
		if (isSolid(tileAt(s, cx, cy))) return { ok: false, chain, reason: 'wall' };
		const tk = tankAt(s, cx, cy);
		const cr = tk ? null : crateAt(s, cx, cy);
		if (!tk && !cr) return { ok: true, chain };
		if (chain.length >= BALANCE.pushMax) return { ok: false, chain, reason: 'long' };
		chain.push(tk ? { kind: 'tank', ref: tk } : { kind: 'crate', ref: cr });
		cx += DX[dir];
		cy += DY[dir];
	}
}

/** 主动走一格：撞墙自伤；撞箱子推箱；撞坦克推坦克；推不动按首个撞到的东西结算 */
function stepMove(s, tank, dir, ev, pending) {
	const nx = tank.x + DX[dir];
	const ny = tank.y + DY[dir];
	if (!inBounds(s, nx, ny) || isSolid(tileAt(s, nx, ny))) {
		ev.push({ t: 'BUMP', seat: tank.id, x: nx, y: ny, kind: 'wall' });
		damage(s, tank, 'BUMP_WALL', ev);
		return;
	}
	const plan = planPush(s, nx, ny, dir);
	if (!plan.ok) {
		const head = plan.chain[0];
		ev.push({ t: 'BUMP', seat: tank.id, x: nx, y: ny, kind: head ? head.kind : 'wall' });
		if (head && head.kind === 'tank') damage(s, head.ref, 'BUMP_TANK', ev);
		damage(s, tank, head && head.kind === 'tank' ? 'BUMP_TANK' : 'BUMP_BLOCK', ev);
		return;
	}
	// 从末端往前挪，避免覆盖
	for (let i = plan.chain.length - 1; i >= 0; i--) {
		const item = plan.chain[i];
		const tx = item.ref.x + DX[dir];
		const ty = item.ref.y + DY[dir];
		ev.push({
			t: item.kind === 'tank' ? 'PUSH' : 'PUSH_CRATE',
			kind: item.kind,
			ref: item.ref.id,
			from: [item.ref.x, item.ref.y],
			to: [tx, ty],
		});
		moveEntity(item.ref, tx, ty);
		noteTile(s, tx, ty, pending);
	}
	moveEntity(tank, nx, ny);
	ev.push({
		t: 'MOVE',
		seat: tank.id,
		from: [tank.x - DX[dir], tank.y - DY[dir]],
		to: [nx, ny],
		push: plan.chain.length > 0,
	});
	noteTile(s, nx, ny, pending);
}

/* ---------- 各阶段 ---------- */

function phaseTurn(s, step, cmds, ev) {
	const alive = s.tanks.filter((t) => t.hp > 0);
	for (const tk of orderTanks(s, alive)) {
		if (tk.hp <= 0) continue;
		const c = cmdAt(cmds, tk.id, step);
		if (c === 'BRACE') {
			tk.brace = true;
			ev.push({ t: 'BRACE', seat: tk.id });
			continue;
		}
		if (c !== 'TURN_L' && c !== 'TURN_R') continue;
		const from = tk.dir;
		tk.dir = c === 'TURN_L' ? (tk.dir + 3) % 4 : (tk.dir + 1) % 4;
		ev.push({ t: 'TURN', seat: tk.id, from, to: tk.dir });
	}
}

function phaseMove(s, step, cmds, ev, pending) {
	const alive = s.tanks.filter((t) => t.hp > 0);
	for (const tk of orderTanks(s, alive)) {
		if (tk.hp <= 0) continue;
		const c = cmdAt(cmds, tk.id, step);
		if (c === 'FWD') stepMove(s, tk, tk.dir, ev, pending);
		else if (c === 'BACK') stepMove(s, tk, (tk.dir + 2) % 4, ev, pending);
		else if (c === 'DASH') {
			// 冲刺两格：第一格撞了墙（掉血就是撞了）就停下，不再走第二格
			const hp0 = tk.hp;
			stepMove(s, tk, tk.dir, ev, pending);
			if (tk.hp > 0 && tk.hp === hp0) stepMove(s, tk, tk.dir, ev, pending);
		} else if (c === 'MINE') plantMine(s, tk, ev);
	}
}

function phaseConveyor(s, ev, pending) {
	// 快照：这一步开头站在带上的才动，被带过来的下步再说
	const movers = [];
	for (const tk of s.tanks) {
		if (tk.hp <= 0) continue;
		const tl = tileAt(s, tk.x, tk.y);
		if (tl.t === 'CONVEYOR') movers.push({ kind: 'tank', ref: tk, prio: initiative(s, tk) });
	}
	for (const c of s.crates) {
		const tl = tileAt(s, c.x, c.y);
		if (tl.t === 'CONVEYOR') movers.push({ kind: 'crate', ref: c, prio: -99 });
	}
	if (!movers.length) return;
	movers.sort((a, b) => {
		if (a.kind !== b.kind) return a.kind === 'tank' ? -1 : 1;
		if (b.prio !== a.prio) return b.prio - a.prio;
		if (a.kind === 'tank') {
			const fa = a.ref.side === s.first ? 0 : 1;
			const fb = b.ref.side === s.first ? 0 : 1;
			if (fa !== fb) return fa - fb;
			return a.ref.id - b.ref.id;
		}
		return a.ref.id - b.ref.id;
	});
	for (const m of movers) {
		// 用当前所在格重新读带子方向：可能刚被另一条带推走
		const tl = tileAt(s, m.ref.x, m.ref.y);
		if (tl.t !== 'CONVEYOR') continue;
		const nx = m.ref.x + DX[tl.dir];
		const ny = m.ref.y + DY[tl.dir];
		if (!inBounds(s, nx, ny)) continue;
		if (isSolid(tileAt(s, nx, ny))) continue;
		if (tankAt(s, nx, ny) || crateAt(s, nx, ny)) continue;
		ev.push({
			t: 'CONVEYOR',
			kind: m.kind,
			ref: m.ref.id,
			from: [m.ref.x, m.ref.y],
			to: [nx, ny],
		});
		moveEntity(m.ref, nx, ny);
		noteTile(s, nx, ny, pending);
	}
}

function detonate(s, idx, ev, queue, cause = 'contact') {
	if (s.minesUsed.has(idx)) return;
	s.minesUsed.add(idx);
	const x = idx % s.w;
	const y = (idx / s.w) | 0;
	ev.push({ t: 'MINE_BOOM', x, y, cause });
	for (const [dx, dy] of [
		[0, 0],
		[0, -1],
		[1, 0],
		[0, 1],
		[-1, 0],
	]) {
		const nx = x + dx;
		const ny = y + dy;
		if (!inBounds(s, nx, ny)) continue;
		const tk = tankAt(s, nx, ny);
		if (tk) damage(s, tk, 'MINE', ev);
		const cr = crateAt(s, nx, ny);
		if (cr) {
			ev.push({ t: 'CRATE_REMOVED', ref: cr.id, x: cr.x, y: cr.y });
			s.crates = s.crates.filter((c) => c !== cr);
		}
		const ni = idxOf(s, nx, ny);
		if (hasMine(s, nx, ny) && !s.minesUsed.has(ni)) queue.push(ni);
	}
}

function phaseMine(s, ev, pending) {
	if (!pending.size) return;
	const queue = [...pending].sort((a, b) => {
		const ay = (a / s.w) | 0;
		const by = (b / s.w) | 0;
		if (ay !== by) return ay - by;
		return (a % s.w) - (b % s.w);
	});
	pending.clear();
	while (queue.length) {
		detonate(s, queue.shift(), ev, queue, pending.cause || 'contact');
	}
}

function phaseEnergy(s, ev) {
	if (s.map.rules?.energy === false) return;
	for (const tk of s.tanks) {
		if (tk.hp <= 0) continue;
		if (tk.energy >= BALANCE.energyMax) continue;
		if (s.turn < s.energyReady[tk.id]) continue;
		if (tileAt(s, tk.x, tk.y).t !== 'ENERGY') continue;
		tk.energy += 1;
		s.energyReady[tk.id] = s.turn + BALANCE.energyCooldown + 1;
		ev.push({ t: 'ENERGY_GAIN', seat: tk.id, total: tk.energy });
	}
}

/** 追踪一束光：只算路径，效果由调用方在 BEAM 事件之后再施加 */
export function traceRay(s, tank) {
	let x = tank.x;
	let y = tank.y;
	let dir = tank.dir;
	const path = [{ x, y }];
	const seen = new Set();
	let bounces = 0;
	let hit = null;
	for (;;) {
		x += DX[dir];
		y += DY[dir];
		if (!inBounds(s, x, y)) break;
		if (x === tank.x && y === tank.y) {
			path.push({ x, y });
			break;
		}
		const key = `${x}|${y}|${dir}`;
		if (seen.has(key)) break;
		seen.add(key);

		const tl = tileAt(s, x, y);
		if (tl.t === 'WALL') {
			path.push({ x, y });
			break;
		}
		if (tl.t === 'MIRROR_A' || tl.t === 'MIRROR_B') {
			path.push({ x, y });
			if (bounces >= BALANCE.bounceMax) break;
			dir = reflect(dir, tl.t);
			bounces += 1;
			continue;
		}
		const cr = crateAt(s, x, y);
		if (cr) {
			hit = { kind: 'crate', ref: cr };
			path.push({ x, y });
			break;
		}
		const mi = idxOf(s, x, y);
		if (hasMine(s, x, y)) {
			hit = { kind: 'mine', idx: mi };
			path.push({ x, y });
			break;
		}
		const tk = tankAt(s, x, y);
		if (tk && tk.id !== tank.id) {
			hit = { kind: 'tank', ref: tk };
			path.push({ x, y });
			break;
		}
		path.push({ x, y });
	}
	return { path, hit };
}

function phaseFire(s, step, cmds, ev, pending) {
	for (const tk of orderTanks(s, s.tanks.filter((t) => t.hp > 0))) {
		if (tk.hp <= 0) continue;
		if (cmdAt(cmds, tk.id, step) !== 'FIRE') continue;
		const { path, hit } = traceRay(s, tk);
		ev.push({ t: 'BEAM', seat: tk.id, path });
		if (hit) {
			if (hit.kind === 'mine') pending.cause = 'laser';
			if (hit.kind === 'crate') {
				ev.push({ t: 'CRATE_REMOVED', ref: hit.ref.id, x: hit.ref.x, y: hit.ref.y });
				s.crates = s.crates.filter((c) => c !== hit.ref);
			} else if (hit.kind === 'mine') {
				pending.add(hit.idx);
			} else {
				damage(s, hit.ref, 'LASER', ev, tk.brace ? BALANCE.bracePower : 0);
			}
		}
		// 光束点着的雷当束就炸，不等下一步
		if (pending.size) phaseMine(s, ev, pending);
	}
}

/**
 * 关卡判定：玩家倒下就败，目标达成就胜。
 * 每步都查一次，所以撞墙把自己撞死也会立刻结束，不会拖着往下走。
 */
function settleLevel(s, ev) {
	const me = s.tanks.find((t) => t.side === 0);
	const foes = s.tanks.filter((t) => t.side === 1 && t.hp > 0);
	const goal = s.level.goal || { type: 'eliminate' };
	if (!me || me.hp <= 0) {
		s.outcome = { winner: 'fail', reason: 'hp' };
		ev.push({ t: 'GAME_OVER', winner: 'fail', reason: 'hp' });
		return true;
	}
	const win = (reason) => {
		s.outcome = { winner: 'win', reason };
		ev.push({ t: 'GAME_OVER', winner: 'win', reason });
		return true;
	};
	if (goal.type === 'reach') {
		if (tileAt(s, me.x, me.y).t === 'EXIT') {
			ev.push({ t: 'REACH', seat: me.id, x: me.x, y: me.y });
			return win('reach');
		}
		return false;
	}
	if (goal.type === 'destroy') {
		const targets = Array.isArray(goal.targets) && goal.targets.length ? goal.targets : s.tanks.filter((t) => t.side === 1).map((t) => t.id);
		if (targets.every((id) => (s.tanks[id]?.hp ?? 0) <= 0)) return win('destroy');
		return false;
	}
	if (foes.length === 0) return win('eliminate');
	return false;
}

/** 步末：任何一方倒下就定胜负；双方都倒算平局 */
function settle(s, ev) {
	if (s.level) return settleLevel(s, ev);
	const a = s.tanks[0].hp > 0;
	const b = s.tanks[1].hp > 0;
	if (a && b) return false;
	if (!a && !b) s.outcome = { winner: 'draw', reason: 'hp' };
	else s.outcome = { winner: a ? 0 : 1, reason: 'hp' };
	ev.push({ t: 'GAME_OVER', winner: s.outcome.winner, reason: 'hp' });
	return true;
}

/** 回合上限：本回合全部跑完还没分出胜负，比血量 */
function settleByTurnLimit(s, ev) {
	if (s.turn < s.map.rules.turnLimit) return false;
	if (s.level) {
		// 关卡超时就是没打完，不看血量，直接算没过
		s.outcome = { winner: 'fail', reason: 'turnLimit' };
		ev.push({ t: 'GAME_OVER', winner: 'fail', reason: 'turnLimit' });
		return true;
	}
	const hpA = s.tanks[0].hp;
	const hpB = s.tanks[1].hp;
	if (hpA === hpB) s.outcome = { winner: 'draw', reason: 'turnLimit' };
	else s.outcome = { winner: hpA > hpB ? 0 : 1, reason: 'turnLimit' };
	ev.push({ t: 'GAME_OVER', winner: s.outcome.winner, reason: 'turnLimit' });
	return true;
}

function applyBuys(s, plans, ev) {
	for (let seat = 0; seat < s.tanks.length; seat++) {
		const p = plans[seat];
		const tk = s.tanks[seat];
		if (!p || tk.hp <= 0) continue;
		const cost = (p.buyShield ? BALANCE.shieldCost : 0) + (p.buyExtra ? BALANCE.extraCost : 0);
		if (cost <= 0) continue;
		tk.energy -= cost;
		if (p.buyShield) tk.shield = true;
		ev.push({ t: 'PURCHASE', seat, shield: !!p.buyShield, extra: !!p.buyExtra, energy: tk.energy });
	}
}

/**
 * 结算一回合。
 * @param state 回合开始时的状态（不会被修改）
 * @param plans 每个席位一份计划（顺序 = state.tanks 顺序），都需要先过 normalizePlan
 * @returns { resolvedTurn, steps, nextState }
 */
export function resolveTurn(state, plans) {
	const s = cloneState(state);
	const steps = [];
	const cmds = plans.map((p) => (Array.isArray(p?.commands) ? p.commands : []));
	const stepCount = Math.max(3, ...cmds.map((c) => c.length));

	for (let step = 0; step < stepCount; step++) {
		const ev = [];
		const pending = new Set();
		if (step === 0) applyBuys(s, plans, ev);
		phaseTurn(s, step, cmds, ev);
		phaseMove(s, step, cmds, ev, pending);
		phaseConveyor(s, ev, pending);
		phaseMine(s, ev, pending);
		phaseEnergy(s, ev);
		phaseFire(s, step, cmds, ev, pending);
		const over = settle(s, ev);
		// 架炮只管本步，跑完这一步就撤
		for (const tk of s.tanks) tk.brace = false;
		ev.unshift({ t: '__frame', step, snapshot: snapshotOf(s) });
		steps.push({ n: step, ev });
		if (over) break;
	}

	if (!s.outcome) {
		const lastEv = steps[steps.length - 1]?.ev || [];
		if (settleByTurnLimit(s, lastEv)) {
			// 终局，不再推进回合
		} else {
			s.turn += 1;
			s.first = 1 - s.first;
		}
	}

	return { resolvedTurn: state.turn, steps, nextState: s };
}

/* ---------- 敌人 ----------
   敌人的计划每回合现算，只依赖回合开始时的局面：
   同样的局面一定推出同样的三步，玩家可以自己把三步推一遍。
   这是 2.0 的核心——把"猜对手"换成"算敌人"。 */

const turnCmd = (from, to) => ((from + 1) % 4 === to ? 'TURN_R' : 'TURN_L');

function walkable(s, x, y) {
	if (!inBounds(s, x, y)) return false;
	if (isSolid(tileAt(s, x, y))) return false;
	if (tankAt(s, x, y) || crateAt(s, x, y)) return false;
	return true;
}

function simApply(cmd, sim) {
	if (cmd === 'TURN_L') sim.dir = (sim.dir + 3) % 4;
	else if (cmd === 'TURN_R') sim.dir = (sim.dir + 1) % 4;
	else if (cmd === 'FWD') { sim.x += DX[sim.dir]; sim.y += DY[sim.dir]; }
}

/** 朝目标格迈一步：差得多的轴优先，撞墙就改成转身 */
function stepToward(s, sim, tx, ty) {
	const dx = tx - sim.x;
	const dy = ty - sim.y;
	if (dx === 0 && dy === 0) return 'WAIT';
	const wantX = dx > 0 ? 1 : 3;
	const wantY = dy > 0 ? 2 : 0;
	const first = Math.abs(dx) >= Math.abs(dy) ? (dx !== 0 ? wantX : wantY) : (dy !== 0 ? wantY : wantX);
	if (sim.dir === first) {
		return walkable(s, sim.x + DX[first], sim.y + DY[first]) ? 'FWD' : 'WAIT';
	}
	return turnCmd(sim.dir, first);
}

/** 直线之间有没有东西挡着：墙、镜面、箱子、雷 */
function blocked(s, x, y) {
	if (isSolid(tileAt(s, x, y))) return true;
	if (crateAt(s, x, y) || hasMine(s, x, y)) return true;
	return false;
}

function clearLine(s, x1, y1, x2, y2) {
	if (x1 === x2) {
		const lo = Math.min(y1, y2);
		const hi = Math.max(y1, y2);
		for (let y = lo + 1; y < hi; y++) if (blocked(s, x1, y)) return false;
		return true;
	}
	if (y1 === y2) {
		const lo = Math.min(x1, x2);
		const hi = Math.max(x1, x2);
		for (let x = lo + 1; x < hi; x++) if (blocked(s, x, y1)) return false;
		return true;
	}
	return false;
}

/** 我方站位；关卡里只有一个 */
export function playerUnit(state) {
	return state.tanks.find((t) => t.side === 0 && t.hp > 0) || state.tanks.find((t) => t.side === 0) || null;
}

function planPatrol(s, tank, brain) {
	const out = [];
	const sim = { x: tank.x, y: tank.y, dir: tank.dir };
	let step = brain.step || 1;
	let fired = false;
	const dirOf = (st) => (brain.axis === 'x' ? (st > 0 ? 1 : 3) : (st > 0 ? 2 : 0));
	const foe = playerUnit(s);
	for (let i = 0; i < ENEMY_STEPS; i++) {
		// 直线够得着就先开一枪（每回合只一发），打完继续巡逻
		if (foe && !fired && clearLine(s, sim.x, sim.y, foe.x, foe.y)) {
			const want = sim.x === foe.x ? (foe.y > sim.y ? 2 : 0) : (foe.x > sim.x ? 1 : 3);
			if (sim.dir === want) {
				out.push('FIRE');
				fired = true;
				continue;
			}
			const c = turnCmd(sim.dir, want);
			out.push(c);
			simApply(c, sim);
			continue;
		}
		const pos = brain.axis === 'x' ? sim.x : sim.y;
		if (pos >= brain.to) step = -1;
		if (pos <= brain.from) step = 1;
		const want = dirOf(step);
		if (sim.dir !== want) {
			const c = turnCmd(sim.dir, want);
			out.push(c);
			simApply(c, sim);
			continue;
		}
		const nx = sim.x + DX[want];
		const ny = sim.y + DY[want];
		const np = brain.axis === 'x' ? nx : ny;
		if (np > brain.to || np < brain.from || !walkable(s, nx, ny)) {
			step = -step;
			const c = turnCmd(sim.dir, dirOf(step));
			out.push(c);
			simApply(c, sim);
			continue;
		}
		out.push('FWD');
		simApply('FWD', sim);
	}
	return out;
}

function planHunter(s, tank) {
	const out = [];
	const sim = { x: tank.x, y: tank.y, dir: tank.dir };
	const foe = playerUnit(s);
	if (!foe) return ['WAIT', 'WAIT', 'WAIT'];
	let fired = false;
	for (let i = 0; i < ENEMY_STEPS; i++) {
		// 同一条线上、中间没东西挡：这一步就开火，别走位（每回合一发）
		if (!fired && clearLine(s, sim.x, sim.y, foe.x, foe.y)) {
			const want = sim.x === foe.x ? (foe.y > sim.y ? 2 : 0) : (foe.x > sim.x ? 1 : 3);
			if (sim.dir === want) {
				out.push('FIRE');
				fired = true;
				continue;
			}
			const c = turnCmd(sim.dir, want);
			out.push(c);
			simApply(c, sim);
			continue;
		}
		const c = stepToward(s, sim, foe.x, foe.y);
		out.push(c);
		simApply(c, sim);
	}
	return out;
}

/**
 * 某个敌人这一回合的三步。炮台不动，巡逻车来回走，猎手贴身。
 * 计划只依赖回合起始状态，所以玩家能把这三步推出来。
 */
export function enemyPlan(state, seat) {
	const tank = state.tanks[seat];
	if (!tank || tank.hp <= 0) return { commands: ['WAIT', 'WAIT', 'WAIT'], buyShield: false, buyExtra: false };
	const brain = tank.brain || { kind: UNIT.HUNTER };
	let commands;
	if (brain.kind === UNIT.TURRET) commands = brain.sweep ? ['TURN_R', 'WAIT', 'FIRE'] : ['WAIT', 'FIRE', 'WAIT'];
	else if (brain.kind === UNIT.PATROL) commands = planPatrol(state, tank, brain);
	else commands = planHunter(state, tank);
	return { commands, buyShield: false, buyExtra: false };
}

/** 整局的敌人计划表，按 tanks 的顺序；我方席位给 null（由玩家填） */
export function autoPlans(state) {
	return state.tanks.map((t, i) => (t.side === 0 ? null : enemyPlan(state, i)));
}

/** 敌人这三步要干什么，给界面做预告用 */
export function enemyIntent(state, seat) {
	const plan = enemyPlan(state, seat);
	return { seat, commands: plan.commands };
}

/* ---------- 人机：轻量贪心（M2 先用，M3 换 Worker 版） ---------- */

/** 固定顺序地枚举合法计划，保证同局面每次输出的候选表一致 */
export function enumeratePlans(state, seat, opts = {}) {
	const tank = state.tanks[seat];
	if (!tank || tank.hp <= 0) {
		return [{ commands: ['WAIT', 'WAIT', 'WAIT'], buyShield: false, buyExtra: false }];
	}
	const banned = state.map.rules?.banned || [];
	const pool = CMD_LIST.filter((c) => c === 'WAIT' || !banned.includes(c));
	const energy = state.map.rules?.energy !== false;
	const canShield = energy && !tank.shield && tank.energy >= BALANCE.shieldCost;
	const canExtra = energy && tank.energy >= BALANCE.extraCost;
	const out = [];

	const push = (commands, buyShield, buyExtra) => {
		const res = normalizePlan(state, seat, { commands, buyShield, buyExtra });
		if (res.ok) out.push(res.plan);
	};

	for (const a of pool) for (const b of pool) for (const c of pool) push([a, b, c], false, false);
	if (opts.threeOnly) return out;
	if (canExtra) {
		for (const a of pool) for (const b of pool) for (const c of pool) for (const d of pool) push([a, b, c, d], false, true);
	}
	if (canShield) {
		for (const a of pool) for (const b of pool) for (const c of pool) push([a, b, c], true, false);
		if (canExtra) {
			for (const a of pool) for (const b of pool) for (const c of pool) for (const d of pool) {
				push([a, b, c, d], true, true);
			}
		}
	}
	return out;
}

function manhattan(a, b) {
	return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/**
 * 走路距离（绕过墙和镜面，忽略坦克和箱子）。
 * 用模块级缓冲复用数组，只为省掉每回合上千次分配；结果与分配无关，仍然是确定的。
 * ponytail: 单缓冲不可重入，将来要在 Worker 里并行评估再改成按调用分配。
 */
let _distBuf = new Int16Array(256);

function pathDist(s, from, to) {
	const n = s.w * s.h;
	if (_distBuf.length < n) _distBuf = new Int16Array(n);
	const dist = _distBuf;
	dist.fill(-1, 0, n);
	const start = from.y * s.w + from.x;
	const goal = to.y * s.w + to.x;
	if (start === goal) return 0;
	dist[start] = 0;
	const q = [start];
	for (let i = 0; i < q.length; i++) {
		const cur = q[i];
		const cx = cur % s.w;
		const cy = (cur / s.w) | 0;
		for (let d = 0; d < 4; d++) {
			const nx = cx + DX[d];
			const ny = cy + DY[d];
			if (nx < 0 || ny < 0 || nx >= s.w || ny >= s.h) continue;
			const ni = ny * s.w + nx;
			if (dist[ni] >= 0) continue;
			const tl = s.tiles[ni];
			if (tl.t === 'WALL' || tl.t === 'MIRROR_A' || tl.t === 'MIRROR_B') continue;
			dist[ni] = dist[cur] + 1;
			if (ni === goal) return dist[ni];
			q.push(ni);
		}
	}
	return 99;
}

/** 现在开一枪能不能直接打到对手 */
function canHit(s, seat) {
	const me = s.tanks[seat];
	const foe = s.tanks[1 - seat];
	if (me.hp <= 0 || foe.hp <= 0) return false;
	const { hit } = traceRay(s, me);
	return !!hit && hit.kind === 'tank' && hit.ref.id === foe.id;
}

/** 朝向是不是大致对着对手 */
function towardFoe(s, seat) {
	const me = s.tanks[seat];
	const foe = s.tanks[1 - seat];
	const dx = foe.x - me.x;
	const dy = foe.y - me.y;
	const want = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
	return me.dir === want;
}

function aliveFacing(s, seat) {
	const me = s.tanks[seat];
	const foe = s.tanks[1 - seat];
	if (me.hp <= 0) return false;
	if (me.dir === 0 && me.y > foe.y && me.x === foe.x) return true;
	if (me.dir === 1 && me.x < foe.x && me.y === foe.y) return true;
	if (me.dir === 2 && me.y < foe.y && me.x === foe.x) return true;
	if (me.dir === 3 && me.x > foe.x && me.y === foe.y) return true;
	return false;
}

function scoreState(s, seat) {
	const me = s.tanks[seat];
	const foe = s.tanks[1 - seat];
	if (s.outcome) {
		if (s.outcome.winner === 'draw') return 0;
		return s.outcome.winner === seat ? 1000 : -1000;
	}
	let v = (me.hp - foe.hp) * 40 + (me.energy - foe.energy) * 5;
	if (me.shield) v += 12;
	if (foe.shield) v -= 12;

	const d = pathDist(s, me, foe);
	// 越近压力越大。贴脸不但不该罚，反而是能撞出去的位置
	// 后期再收紧一次：拖到十几回合还各走各的，这局就没意思了
	const urgency = s.turn > 14 ? 2.4 : 1;
	v += (14 - d) * 1.5 * urgency;
	if (d === 1 && towardFoe(s, seat)) v += 4;
	if (me.x === foe.x || me.y === foe.y) v += 2; // 同一条线上，下一枪就有可能够到

	if (canHit(s, seat)) v += 17;
	if (canHit(s, 1 - seat)) v -= 21;
	if (towardFoe(s, seat)) v += 3;
	if (aliveFacing(s, 1 - seat)) v -= 4;

	return v;
}

/**
 * 选一个计划。
 * 先看"对手全等待"给每个候选打分，取前若干再用对手的代表性计划复核，避免被单一假设带偏。
 */
/* ---------- 人机：三档 ---------- */

export const AI_LEVELS = ['rookie', 'veteran', 'ace'];
export const AI_LABEL = { rookie: '新兵', veteran: '老兵', ace: '王牌' };
export const AI_BLURB = {
	rookie: '只看眼前',
	veteran: '会算你怎么走',
	ace: '算得更多',
};

/**
 * 三档不是同一套参数微调：
 * - rookie 不做对手推演（replies 0），候选少，还有概率乱走
 * - veteran 会按对手的利害排出它最可能做的事
 * - ace 候选更多、抖动更小，评分更看重最坏情况而不是平均
 */
const AI_CFG = {
	rookie: { breadth: 16, replies: 2, jitter: 2.2, blunder: 0.12, weight: [2, 1], extraSample: 0 },
	veteran: { breadth: 28, replies: 8, jitter: 1.2, blunder: 0, weight: [2, 1], extraSample: 150 },
	ace: { breadth: 36, replies: 12, jitter: 1.0, blunder: 0, weight: [2, 1], extraSample: 260 },
};

/** 确定性的伪随机数，不用 Math.random，回放才能复现 */
function hash01(n) {
	let x = n >>> 0;
	x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
	x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
	return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/**
 * 选一个计划。
 * 先看"对手全等待"给每个候选打分，取前若干再用对手的代表性计划复核，避免被单一假设带偏。
 * opts: level / seed / breadth / replies / jitter / blunder
 */
export function chooseAiPlan(state, seat, opts = {}) {
	const cfg = AI_CFG[opts.level] ?? AI_CFG.veteran;
	const breadth = opts.breadth ?? cfg.breadth;
	const replies = opts.replies ?? cfg.replies;
	const jitter = opts.jitter ?? cfg.jitter;
	const blunder = opts.blunder ?? cfg.blunder;
	const seed = opts.seed ?? 0;
	const [wAvg, wWorst] = cfg.weight;
	const foeSeat = 1 - seat;
	const own = enumeratePlans(state, seat);
	if (own.length === 1) return own[0];
	const waitPlan = { commands: ['WAIT', 'WAIT', 'WAIT'], buyShield: false, buyExtra: false };

	// 新兵偶尔干脆不算，随手挑一个合法计划就交
	if (blunder > 0 && hash01(seed * 7919 + state.turn * 104729 + seat * 15486071) < blunder) {
		const loose = enumeratePlans(state, seat, { threeOnly: true });
		return loose[Math.floor(hash01(seed + state.turn * 31 + seat * 977) * loose.length) % loose.length];
	}

	// 自己的候选：三槽全枚举，额外槽的按固定步长抽样（全枚举太慢，收益也边际）
	const base = own.filter((p) => p.commands.length === 3);
	const extra = own.filter((p) => p.commands.length === 4);
	const picked = base.slice();
	if (extra.length && cfg.extraSample > 0) {
		const stride = Math.max(1, Math.ceil(extra.length / cfg.extraSample));
		for (let i = 0; i < extra.length; i += stride) picked.push(extra[i]);
	}

	// 先用"对手等待"粗筛，把候选收敛到少数几个
	const cards = picked.map((p, i) => {
		const r = resolveTurn(state, seat === 0 ? [p, waitPlan] : [waitPlan, p]);
		return { p, i, v: scoreState(r.nextState, seat) };
	});
	cards.sort((a, b) => b.v - a.v || a.i - b.i);
	const head = cards.slice(0, breadth);

	// 对手的候选：用同一套引擎按它自己的利害排序，而不是几个写死的套路。
	// 新兵不做这一步，它默认对手会站着不动。
	let pool = [waitPlan];
	if (replies > 0) {
		const foeAll = enumeratePlans(state, foeSeat, { threeOnly: true });
		const foeCards = foeAll.map((p, i) => {
			const r = resolveTurn(state, foeSeat === 0 ? [p, waitPlan] : [waitPlan, p]);
			return { p, i, v: scoreState(r.nextState, foeSeat) };
		});
		foeCards.sort((a, b) => b.v - a.v || a.i - b.i);
		const top = foeCards.slice(0, replies).map((c) => c.p);
		if (top.length) pool = top;
	}

	let best = head[0];
	let bestScore = -Infinity;
	const scored = [];
	for (const cand of head) {
		let sum = 0;
		let worst = Infinity;
		for (const reply of pool) {
			const r = resolveTurn(state, seat === 0 ? [cand.p, reply] : [reply, cand.p]);
			const v = scoreState(r.nextState, seat);
			sum += v;
			if (v < worst) worst = v;
		}
		const score = (sum / Math.max(pool.length, 1)) * wAvg + worst * wWorst;
		scored.push({ p: cand.p, score });
		if (score > bestScore) {
			bestScore = score;
			best = cand;
		}
	}

	// 两边都按同一套评估算，在完全对称的地图上会走出镜像路径、永远碰不上。
	// 在分数接近的几个候选里按局面与席位做个确定性挑选，把这个死循环打散。
	scored.sort((a, b) => b.score - a.score);
	const contenders = scored.filter((x) => x.score >= bestScore - jitter).slice(0, 4);
	const pick = contenders[Math.floor(hash01(seed * 1103515245 + state.turn * 2654435761 + seat * 12345 + 977) * contenders.length) % contenders.length];
	return pick?.p ?? best.p;
}
