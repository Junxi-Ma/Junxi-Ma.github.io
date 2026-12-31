/**
 * 狼人杀记录台 — 纯数据逻辑
 * 浏览器和 Node 测试共用，不依赖 DOM。
 */

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 18;
export const STAGE_WIDTH = 720;
export const STAGE_HEIGHT = 480;

export const VOTE_UNRECORDED = "";
export const VOTE_ABSTAIN = "__abstain__";
export const VOTE_ABSENT = "__absent__";

export const CAMP_LABELS = Object.freeze({
	wolf: "狼人阵营",
	good: "好人阵营",
	third: "第三方",
});

export const ROLE_DEFS = Object.freeze([
	{
		id: "wolf",
		name: "狼人",
		short: "狼",
		camp: "wolf",
		desc: "夜晚与同伴共同选择袭击目标，白天隐藏身份、引导投票。",
	},
	{
		id: "seer",
		name: "预言家",
		short: "预",
		camp: "good",
		desc: "每晚查验一名玩家，判断其属于好人阵营还是狼人阵营。",
	},
	{
		id: "witch",
		name: "女巫",
		short: "女",
		camp: "good",
		desc: "拥有解药和毒药，通常每晚各能使用一次，同一晚通常限用一瓶。",
	},
	{
		id: "hunter",
		name: "猎人",
		short: "猎",
		camp: "good",
		desc: "正常死亡时可以开枪带走一名玩家，被毒杀时通常不能发动技能。",
	},
	{
		id: "guard",
		name: "守卫",
		short: "守",
		camp: "good",
		desc: "每晚守护一名玩家，通常不能连续两晚守护同一人。",
	},
	{
		id: "idiot",
		name: "白痴",
		short: "白",
		camp: "good",
		desc: "被投票放逐时可翻牌免于出局，但之后失去投票权。",
	},
	{
		id: "villager",
		name: "平民",
		short: "民",
		camp: "good",
		desc: "没有夜间技能，依靠发言、逻辑与投票找出狼人。",
	},
]);

const ROLE_DEF_MAP = new Map(ROLE_DEFS.map((role) => [role.id, role]));

const ROLE_PRESETS = Object.freeze({
	4: { wolf: 1, seer: 1, witch: 1, villager: 1 },
	5: { wolf: 1, seer: 1, witch: 1, villager: 2 },
	6: { wolf: 2, seer: 1, witch: 1, villager: 2 },
	7: { wolf: 2, seer: 1, witch: 1, hunter: 1, villager: 2 },
	8: { wolf: 2, seer: 1, witch: 1, hunter: 1, villager: 3 },
	9: { wolf: 3, seer: 1, witch: 1, hunter: 1, villager: 3 },
	10: { wolf: 3, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 3 },
	11: { wolf: 3, seer: 1, witch: 1, hunter: 1, guard: 1, idiot: 1, villager: 3 },
	12: { wolf: 4, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 4 },
	13: { wolf: 4, seer: 1, witch: 1, hunter: 1, guard: 1, idiot: 1, villager: 4 },
	14: { wolf: 4, seer: 1, witch: 1, hunter: 1, guard: 1, idiot: 1, villager: 5 },
	15: { wolf: 5, seer: 1, witch: 1, hunter: 1, guard: 1, idiot: 1, villager: 5 },
	16: { wolf: 5, seer: 1, witch: 1, hunter: 1, guard: 1, idiot: 1, villager: 6 },
	17: { wolf: 5, seer: 1, witch: 1, hunter: 1, guard: 1, idiot: 1, villager: 7 },
	18: { wolf: 6, seer: 1, witch: 1, hunter: 1, guard: 1, idiot: 1, villager: 7 },
});

export function clampInt(value, min, max, fallback = min) {
	const number = Number.parseInt(value, 10);
	if (!Number.isFinite(number)) return fallback;
	return Math.min(max, Math.max(min, number));
}

export function uid(prefix = "id") {
	const cryptoApi = globalThis.crypto;
	if (cryptoApi && typeof cryptoApi.randomUUID === "function") {
		return `${prefix}-${cryptoApi.randomUUID().slice(0, 8)}`;
	}
	return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function clone(value) {
	if (typeof structuredClone === "function") return structuredClone(value);
	return JSON.parse(JSON.stringify(value));
}

function pad2(number) {
	return String(number).padStart(2, "0");
}

export function shortDate(timestamp = Date.now()) {
	const date = new Date(timestamp);
	return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatDateTime(timestamp) {
	if (!Number.isFinite(Number(timestamp))) return "—";
	const date = new Date(Number(timestamp));
	return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function getRoleDef(id) {
	return ROLE_DEF_MAP.get(id) || null;
}

export function getRolePreset(count) {
	const n = clampInt(count, MIN_PLAYERS, MAX_PLAYERS, 12);
	const preset = ROLE_PRESETS[n] || ROLE_PRESETS[12];
	const result = {};
	for (const role of ROLE_DEFS) result[role.id] = preset[role.id] || 0;
	return result;
}

function distributeY(count, bottomY = 345, topY = 115) {
	if (count <= 0) return [];
	if (count === 1) return [240];
	return Array.from(
		{ length: count },
		(_, index) => Math.round(bottomY + ((topY - bottomY) * index) / (count - 1)),
	);
}

export function validateTemplateConfig(shape, rawConfig = {}) {
	let config;
	let seatCount = 0;
	let error = "";

	if (shape === "long") {
		config = {
			left: clampInt(rawConfig.left, 0, 5, 5),
			right: clampInt(rawConfig.right, 0, 5, 5),
			bottom: rawConfig.bottom !== false,
			top: rawConfig.top !== false,
		};
		seatCount = config.left + config.right + Number(config.bottom) + Number(config.top);
		if (seatCount < MIN_PLAYERS) error = `长桌至少需要 ${MIN_PLAYERS} 个座位`;
	} else if (shape === "round") {
		config = { count: clampInt(rawConfig.count, MIN_PLAYERS, MAX_PLAYERS, 10) };
		seatCount = config.count;
	} else if (shape === "square") {
		config = { eachSide: clampInt(rawConfig.eachSide, 1, 3, 2) };
		seatCount = config.eachSide * 4;
		if (seatCount < MIN_PLAYERS) error = `方桌至少需要 ${MIN_PLAYERS} 个座位`;
	} else if (shape === "rows") {
		config = {
			rows: clampInt(rawConfig.rows, 1, 3, 2),
			cols: clampInt(rawConfig.cols, 3, 6, 6),
		};
		seatCount = config.rows * config.cols;
		if (seatCount < MIN_PLAYERS) error = `双排桌至少需要 ${MIN_PLAYERS} 个座位`;
	} else {
		config = {};
		error = "不支持的桌型";
	}

	if (!error && (seatCount < MIN_PLAYERS || seatCount > MAX_PLAYERS)) {
		error = `座位总数需在 ${MIN_PLAYERS} 到 ${MAX_PLAYERS} 之间（当前 ${seatCount}）`;
	}

	return { ok: !error, error, config, seatCount };
}

function buildLongSeats(config) {
	const seats = [];
	let seatNo = 1;
	if (config.bottom) seats.push({ n: seatNo++, x: 360, y: 432, zone: "bottom" });

	const leftYs = distributeY(config.left);
	for (const y of leftYs) seats.push({ n: seatNo++, x: 154, y, zone: "left" });

	const rightYs = distributeY(config.right);
	for (const y of rightYs) seats.push({ n: seatNo++, x: 566, y, zone: "right" });

	if (config.top) seats.push({ n: seatNo++, x: 360, y: 48, zone: "top" });
	return seats;
}

function buildRoundSeats(config) {
	const seats = [];
	for (let index = 0; index < config.count; index += 1) {
		const angle = ((90 + (index * 360) / config.count) * Math.PI) / 180;
		seats.push({
			n: index + 1,
			x: Math.round(360 + 250 * Math.cos(angle)),
			y: Math.round(240 + 190 * Math.sin(angle)),
			zone: "ring",
		});
	}
	return seats;
}

function buildSquareSeats(config) {
	const seats = [];
	let seatNo = 1;
	const size = config.eachSide;
	const push = (x, y, zone) => seats.push({ n: seatNo++, x, y, zone });

	if (size === 1) {
		push(360, 432, "bottom");
		push(590, 240, "right");
		push(360, 48, "top");
		push(130, 240, "left");
		return seats;
	}

	if (size === 2) {
		for (const x of [305, 415]) push(x, 420, "bottom");
		for (const y of [310, 170]) push(566, y, "right");
		for (const x of [415, 305]) push(x, 60, "top");
		for (const y of [170, 310]) push(154, y, "left");
		return seats;
	}

	for (const x of [264, 360, 456]) push(x, 428, "bottom");
	for (const y of [330, 240, 150]) push(586, y, "right");
	for (const x of [456, 360, 264]) push(x, 52, "top");
	for (const y of [150, 240, 330]) push(134, y, "left");
	return seats;
}

function buildRowSeats(config) {
	const seats = [];
	const rowYs = config.rows === 1 ? [240] : config.rows === 2 ? [128, 352] : [80, 240, 400];
	const startX = 360 - ((config.cols - 1) * 100) / 2;
	let seatNo = 1;
	for (const y of rowYs) {
		for (let col = 0; col < config.cols; col += 1) {
			seats.push({ n: seatNo++, x: startX + col * 100, y, zone: "row" });
		}
	}
	return seats;
}

function buildTableGeometry(shape, config) {
	if (shape === "long") {
		const hasEnds = config.bottom || config.top;
		return {
			type: "rect",
			x: 258,
			y: hasEnds ? 112 : 70,
			w: 204,
			h: hasEnds ? 256 : 340,
			rx: 34,
		};
	}
	if (shape === "round") {
		return { type: "ellipse", x: 360, y: 240, w: 224, h: 220 };
	}
	if (shape === "square") {
		return {
			type: "rect",
			x: 274,
			y: config.eachSide === 3 ? 128 : 134,
			w: 172,
			h: config.eachSide === 3 ? 224 : 212,
			rx: 26,
		};
	}
	const cols = config.cols;
	const startX = 360 - ((cols - 1) * 100) / 2;
	const rowYs = config.rows === 1 ? [240] : config.rows === 2 ? [128, 352] : [80, 240, 400];
	return {
		type: "rows",
		desks: rowYs.map((rowY) => ({
			x: startX - 42,
			y: rowY + 37,
			w: (cols - 1) * 100 + 84,
			h: 15,
		})),
	};
}

export function buildTemplate(shape, rawConfig, name = "自定义桌型", id = "custom") {
	const checked = validateTemplateConfig(shape, rawConfig);
	if (!checked.ok) throw new Error(checked.error);

	let seats;
	if (shape === "long") seats = buildLongSeats(checked.config);
	else if (shape === "round") seats = buildRoundSeats(checked.config);
	else if (shape === "square") seats = buildSquareSeats(checked.config);
	else seats = buildRowSeats(checked.config);

	return {
		id: String(id || "custom"),
		name: String(name || "自定义桌型").trim().slice(0, 24) || "自定义桌型",
		shape,
		config: checked.config,
		seats,
		table: buildTableGeometry(shape, checked.config),
	};
}

export function getBuiltinTemplates() {
	return [
		buildTemplate(
			"long",
			{ left: 5, right: 5, bottom: true, top: true },
			"经典长桌",
			"preset-long-12",
		),
		buildTemplate(
			"long",
			{ left: 5, right: 5, bottom: false, top: false },
			"无端长桌",
			"preset-long-10",
		),
		buildTemplate("round", { count: 10 }, "圆桌", "preset-round-10"),
		buildTemplate("square", { eachSide: 2 }, "方桌", "preset-square-8"),
		buildTemplate("rows", { rows: 2, cols: 6 }, "双排桌", "preset-rows-12"),
	];
}

export function buildAutoTemplate(count) {
	const n = clampInt(count, MIN_PLAYERS, MAX_PLAYERS, 12);
	if (n <= 12) {
		const sides = n - 2;
		const left = Math.ceil(sides / 2);
		const right = Math.floor(sides / 2);
		return buildTemplate(
			"long",
			{ left, right, bottom: true, top: true },
			"自由长桌",
			`auto-long-${n}`,
		);
	}
	return buildTemplate("round", { count: n }, "自由圆桌", `auto-round-${n}`);
}

export function cloneTemplate(template) {
	if (!template || typeof template !== "object") return null;
	try {
		const checked = validateTemplateConfig(template.shape, template.config);
		if (!checked.ok) return null;
		return buildTemplate(
			template.shape,
			checked.config,
			template.name || "自定义桌型",
			template.id || "custom",
		);
	} catch {
		return null;
	}
}

export function layoutSummary(template) {
	if (!template) return "";
	if (template.shape === "long") {
		const parts = [];
		if (template.config.bottom) parts.push("下端点");
		if (template.config.left) parts.push(`左侧 ${template.config.left} 座（由下到上）`);
		if (template.config.right) parts.push(`右侧 ${template.config.right} 座（由下到上）`);
		if (template.config.top) parts.push("上端点");
		return `编号顺序：${parts.join(" → ")}`;
	}
	if (template.shape === "round") return "编号顺序：最下方为 1 号，顺时针依次编号";
	if (template.shape === "square") {
		return "编号顺序：下边左侧起，顺时针绕桌依次编号";
	}
	return "编号顺序：由前往后逐排，每排从左到右";
}

export function createPlayers(count, priorPlayers = []) {
	const total = clampInt(count, MIN_PLAYERS, MAX_PLAYERS, 12);
	const priorBySeat = new Map();
	for (const player of Array.isArray(priorPlayers) ? priorPlayers : []) {
		const seat = clampInt(player?.seat, 1, total, 0);
		if (seat > 0 && !priorBySeat.has(seat)) priorBySeat.set(seat, player);
	}
	const usedIds = new Set();
	const players = [];
	for (let seat = 1; seat <= total; seat += 1) {
		const prior = priorBySeat.get(seat);
		let id = typeof prior?.id === "string" && prior.id.trim() ? prior.id.trim() : uid("p");
		if (usedIds.has(id)) id = uid("p");
		usedIds.add(id);
		players.push({
			id,
			seat,
			name: typeof prior?.name === "string" ? prior.name.slice(0, 12) : "",
		});
	}
	return players;
}

export function createRoleConfig(count, customRoles = []) {
	const preset = getRolePreset(count);
	const seen = new Set(ROLE_DEFS.map((role) => role.id));
	const config = ROLE_DEFS.map((role) => ({
		...role,
		count: preset[role.id] || 0,
		custom: false,
	}));
	for (const role of Array.isArray(customRoles) ? customRoles : []) {
		if (!role?.name || seen.has(role.id)) continue;
		const idValue = typeof role.id === "string" && role.id.trim() ? role.id.trim() : uid("role");
		if (seen.has(idValue)) continue;
		seen.add(idValue);
		config.push({
			id: idValue,
			name: String(role.name).trim().slice(0, 10) || "自定义",
			short: Array.from(String(role.name).trim())[0] || "特",
			camp: CAMP_LABELS[role.camp] ? role.camp : "third",
			desc: "自定义身份，按当前桌游规则执行技能与胜负判定。",
			count: 0,
			custom: true,
		});
	}
	return config;
}

export function createGame(now = Date.now()) {
	const layout = getBuiltinTemplates()[0];
	const count = layout.seats.length;
	return {
		v: 1,
		id: uid("game"),
		title: `${count}人局 · ${shortDate(now)}`,
		createdAt: now,
		updatedAt: now,
		layout,
		players: createPlayers(count),
		roleConfig: createRoleConfig(count),
		assignments: null,
		dealtAt: null,
		rounds: [],
		activeRoundId: null,
	};
}

export function clearGameProgress(game) {
	game.assignments = null;
	game.dealtAt = null;
	game.rounds = [];
	game.activeRoundId = null;
}

export function applyLayout(game, template, now = Date.now()) {
	const layout = cloneTemplate(template);
	if (!layout) throw new Error("桌型配置无效");
	const oldCount = game.players.length;
	const nextCount = layout.seats.length;
	game.layout = layout;
	if (oldCount !== nextCount) {
		const customRoles = game.roleConfig.filter((role) => role.custom);
		game.players = createPlayers(nextCount, game.players);
		game.roleConfig = createRoleConfig(nextCount, customRoles);
		clearGameProgress(game);
		game.title = `${nextCount}人局 · ${shortDate(game.createdAt)}`;
	}
	game.updatedAt = now;
	return game;
}

export function setPlayerCount(game, count, now = Date.now()) {
	return applyLayout(game, buildAutoTemplate(count), now);
}

export function roleCountTotal(roleConfig) {
	return (Array.isArray(roleConfig) ? roleConfig : []).reduce(
		(sum, role) => sum + clampInt(role.count, 0, MAX_PLAYERS, 0),
		0,
	);
}

export function getRoleMap(game) {
	return new Map((game.roleConfig || []).map((role) => [role.id, role]));
}

export function validateSetup(game) {
	const errors = [];
	const players = game.players || [];
	const emptySeats = players.filter((player) => !String(player.name || "").trim()).map((p) => p.seat);
	if (emptySeats.length) {
		errors.push(`还有 ${emptySeats.length} 个座位未填写姓名（${emptySeats.slice(0, 6).join("、")}${emptySeats.length > 6 ? "…" : ""}）`);
	}

	const byName = new Map();
	const duplicates = new Set();
	for (const player of players) {
		const key = String(player.name || "").trim().toLocaleLowerCase("zh-CN");
		if (!key) continue;
		if (byName.has(key)) duplicates.add(byName.get(key));
		else byName.set(key, player.seat);
	}
	if (duplicates.size) {
		errors.push(`存在重名玩家：${[...duplicates].map((seat) => `${seat}号`).join("、")}`);
	}

	const roleTotal = roleCountTotal(game.roleConfig);
	if (roleTotal !== players.length) {
		errors.push(`身份数量合计 ${roleTotal}，与 ${players.length} 个座位不一致`);
	}

	return { ok: errors.length === 0, errors };
}

function defaultRandomInt(max) {
	if (max <= 0) return 0;
	const cryptoApi = globalThis.crypto;
	if (cryptoApi && typeof cryptoApi.getRandomValues === "function") {
		const bucket = new Uint32Array(1);
		const limit = Math.floor(0x100000000 / max) * max;
		let value;
		do {
			cryptoApi.getRandomValues(bucket);
			value = bucket[0];
		} while (value >= limit);
		return value % max;
	}
	return Math.floor(Math.random() * max);
}

export function assignRoles(game, randInt = defaultRandomInt, now = Date.now()) {
	const total = roleCountTotal(game.roleConfig);
	if (total !== game.players.length) {
		throw new Error(`身份数量合计 ${total}，与 ${game.players.length} 人不同`);
	}
	const slots = [];
	for (const role of game.roleConfig) {
		for (let i = 0; i < role.count; i += 1) slots.push(role.id);
	}
	for (let index = slots.length - 1; index > 0; index -= 1) {
		const swapIndex = clampInt(randInt(index + 1), 0, index, 0);
		[slots[index], slots[swapIndex]] = [slots[swapIndex], slots[index]];
	}
	const assignments = {};
	game.players.forEach((player, index) => {
		assignments[player.id] = slots[index];
	});
	game.assignments = assignments;
	game.dealtAt = now;
	game.rounds = [];
	game.activeRoundId = null;
	game.updatedAt = now;
	return assignments;
}

export function createRound(game, now = Date.now()) {
	const no = (game.rounds || []).reduce((max, round) => Math.max(max, round.no || 0), 0) + 1;
	const votes = {};
	for (const player of game.players) votes[player.id] = VOTE_UNRECORDED;
	const round = {
		id: uid("round"),
		no,
		createdAt: now,
		confirmed: false,
		confirmedAt: null,
		note: "",
		votes,
	};
	game.rounds.push(round);
	game.activeRoundId = round.id;
	game.updatedAt = now;
	return round;
}

export function getActiveRound(game) {
	if (!Array.isArray(game.rounds) || !game.rounds.length) return null;
	return game.rounds.find((round) => round.id === game.activeRoundId) || game.rounds[game.rounds.length - 1];
}

export function roundRecordedCount(game, round) {
	return game.players.reduce((count, player) => {
		const value = round.votes?.[player.id] ?? VOTE_UNRECORDED;
		return count + (value !== VOTE_UNRECORDED ? 1 : 0);
	}, 0);
}

export function roundIsComplete(game, round) {
	return roundRecordedCount(game, round) === game.players.length;
}

export function computeVoteTally(game, round) {
	const players = game.players || [];
	const playerMap = new Map(players.map((player) => [player.id, player]));
	const counts = new Map();
	let abstain = 0;
	let absent = 0;
	let unrecorded = 0;

	for (const voter of players) {
		const raw = round?.votes?.[voter.id] ?? VOTE_UNRECORDED;
		if (raw === VOTE_UNRECORDED) {
			unrecorded += 1;
		} else if (raw === VOTE_ABSTAIN) {
			abstain += 1;
		} else if (raw === VOTE_ABSENT) {
			absent += 1;
		} else if (playerMap.has(raw)) {
			counts.set(raw, (counts.get(raw) || 0) + 1);
		} else {
			unrecorded += 1;
		}
	}

	const ranked = [...counts.entries()]
		.map(([playerId, count]) => ({ playerId, count, ...playerMap.get(playerId) }))
		.sort((a, b) => b.count - a.count || a.seat - b.seat);

	const topCount = ranked[0]?.count || 0;
	const top = topCount > 0 ? ranked.filter((item) => item.count === topCount) : [];
	let outcome;
	if (!top.length) outcome = { type: "empty", players: [], count: 0 };
	else if (top.length === 1) outcome = { type: "single", players: top, count: topCount };
	else outcome = { type: "tie", players: top, count: topCount };

	return {
		ranked,
		top,
		topCount,
		outcome,
		abstain,
		absent,
		unrecorded,
		effectiveVotes: ranked.reduce((sum, item) => sum + item.count, 0),
	};
}

export function outcomeText(tally) {
	if (!tally || tally.outcome.type === "empty") return "尚无有效票";
	const names = tally.outcome.players
		.map((player) => `${player.seat}号 ${player.name || "未命名"}`)
		.join("、");
	if (tally.outcome.type === "single") return `最高票：${names}（${tally.outcome.count} 票）`;
	return `平票：${names}（各 ${tally.outcome.count} 票）`;
}

export function confirmRound(game, roundId, now = Date.now()) {
	const round = game.rounds.find((item) => item.id === roundId);
	if (!round) return { ok: false, error: "找不到这一轮投票" };
	if (!roundIsComplete(game, round)) {
		const left = game.players.length - roundRecordedCount(game, round);
		return { ok: false, error: `还有 ${left} 人未记录投票` };
	}
	round.confirmed = true;
	round.confirmedAt = now;
	game.updatedAt = now;
	return { ok: true };
}

export function reopenRound(game, roundId, now = Date.now()) {
	const round = game.rounds.find((item) => item.id === roundId);
	if (!round) return { ok: false, error: "找不到这一轮投票" };
	round.confirmed = false;
	round.confirmedAt = null;
	game.updatedAt = now;
	return { ok: true };
}

export function resetRoundVotes(game, roundId, now = Date.now()) {
	const round = game.rounds.find((item) => item.id === roundId);
	if (!round) return;
	for (const player of game.players) round.votes[player.id] = VOTE_UNRECORDED;
	round.confirmed = false;
	round.confirmedAt = null;
	game.updatedAt = now;
}

export function hasVoteData(game) {
	return (
		Boolean(game.dealtAt) ||
		Boolean(game.assignments && Object.keys(game.assignments).length) ||
		(game.rounds || []).some(
			(round) =>
				round.confirmed ||
				String(round.note || "").trim() ||
				game.players.some(
					(player) =>
						(round.votes?.[player.id] ?? VOTE_UNRECORDED) !== VOTE_UNRECORDED,
				),
		)
	);
}

function normalizeAssignments(game, rawAssignments) {
	if (!rawAssignments || typeof rawAssignments !== "object") return null;
	const roleIds = new Set(game.roleConfig.map((role) => role.id));
	const used = new Map();
	const assignments = {};
	for (const player of game.players) {
		const roleId = rawAssignments[player.id];
		if (typeof roleId !== "string" || !roleIds.has(roleId)) return null;
		assignments[player.id] = roleId;
		used.set(roleId, (used.get(roleId) || 0) + 1);
	}
	for (const role of game.roleConfig) {
		if ((used.get(role.id) || 0) !== role.count) return null;
	}
	return assignments;
}

export function normalizeGame(raw, now = Date.now()) {
	const fallback = createGame(Number.isFinite(Number(raw?.createdAt)) ? Number(raw.createdAt) : now);
	if (!raw || typeof raw !== "object") return fallback;

	const layout = cloneTemplate(raw.layout) || fallback.layout;
	const count = layout.seats.length;
	const baseRoles = createRoleConfig(count);
	let roleConfig = baseRoles;

	if (Array.isArray(raw.roleConfig)) {
		const rawById = new Map();
		for (const role of raw.roleConfig) {
			if (role && typeof role.id === "string" && !rawById.has(role.id)) rawById.set(role.id, role);
		}
		const builtin = ROLE_DEFS.map((def) => {
			const source = rawById.get(def.id);
			const fallbackRole = baseRoles.find((role) => role.id === def.id);
			return {
				...def,
				count: clampInt(source?.count, 0, count, fallbackRole?.count || 0),
				custom: false,
			};
		});
		const custom = [];
		const seen = new Set(ROLE_DEFS.map((role) => role.id));
		for (const role of raw.roleConfig) {
			if (!role || ROLE_DEF_MAP.has(role.id) || typeof role.name !== "string") continue;
			const name = role.name.trim().slice(0, 10);
			if (!name) continue;
			const idValue = typeof role.id === "string" && role.id.trim() ? role.id.trim().slice(0, 32) : uid("role");
			if (seen.has(idValue)) continue;
			seen.add(idValue);
			custom.push({
				id: idValue,
				name,
				short: Array.from(name)[0] || "特",
				camp: CAMP_LABELS[role.camp] ? role.camp : "third",
				desc: "自定义身份，按当前桌游规则执行技能与胜负判定。",
				count: clampInt(role.count, 0, count, 0),
				custom: true,
			});
			if (custom.length >= 8) break;
		}
		roleConfig = [...builtin, ...custom];
	}

	const createdAt = clampInt(raw.createdAt, 0, Number.MAX_SAFE_INTEGER, now);
	const game = {
		v: 1,
		id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 64) : uid("game"),
		title:
			typeof raw.title === "string" && raw.title.trim()
				? raw.title.trim().slice(0, 40)
				: `${count}人局 · ${shortDate(createdAt)}`,
		createdAt,
		updatedAt: clampInt(raw.updatedAt, 0, Number.MAX_SAFE_INTEGER, now),
		layout,
		players: createPlayers(count, Array.isArray(raw.players) ? raw.players : []),
		roleConfig,
		assignments: null,
		dealtAt: null,
		rounds: [],
		activeRoundId: null,
	};

	game.assignments = normalizeAssignments(game, raw.assignments);
	if (!game.assignments) return game;

	game.dealtAt = clampInt(raw.dealtAt, 0, Number.MAX_SAFE_INTEGER, 0) || null;
	const playerIds = new Set(game.players.map((player) => player.id));
	const roundIds = new Set();
	for (const rawRound of Array.isArray(raw.rounds) ? raw.rounds.slice(0, 100) : []) {
		if (!rawRound || typeof rawRound !== "object") continue;
		let roundId =
			typeof rawRound.id === "string" && rawRound.id.trim()
				? rawRound.id.trim().slice(0, 64)
				: uid("round");
		if (roundIds.has(roundId)) roundId = uid("round");
		roundIds.add(roundId);
		const votes = {};
		for (const player of game.players) {
			const value = rawRound.votes?.[player.id];
			votes[player.id] =
				value === VOTE_ABSTAIN ||
				value === VOTE_ABSENT ||
				(typeof value === "string" && playerIds.has(value))
					? value
					: VOTE_UNRECORDED;
		}
		game.rounds.push({
			id: roundId,
			no: clampInt(rawRound.no, 1, 999, game.rounds.length + 1),
			createdAt: clampInt(rawRound.createdAt, 0, Number.MAX_SAFE_INTEGER, now),
			confirmed: Boolean(rawRound.confirmed),
			confirmedAt: rawRound.confirmed
				? clampInt(rawRound.confirmedAt, 0, Number.MAX_SAFE_INTEGER, 0) || null
				: null,
			note: typeof rawRound.note === "string" ? rawRound.note.slice(0, 120) : "",
			votes,
		});
	}
	game.rounds.sort((a, b) => a.no - b.no || a.createdAt - b.createdAt);
	for (const round of game.rounds) {
		if (round.confirmed && !roundIsComplete(game, round)) {
			round.confirmed = false;
			round.confirmedAt = null;
		}
	}
	game.activeRoundId = game.rounds.some((round) => round.id === raw.activeRoundId)
		? raw.activeRoundId
		: game.rounds.at(-1)?.id || null;
	return game;
}

export function normalizeState(raw, now = Date.now()) {
	const source = raw?.data && raw.app === "werewolf-record-backup" ? raw.data : raw;
	if (!source || typeof source !== "object") {
		return { v: 1, current: createGame(now), archives: [], customTemplates: [] };
	}

	const customTemplates = [];
	const templateIds = new Set();
	for (const candidate of Array.isArray(source.customTemplates) ? source.customTemplates.slice(0, 30) : []) {
		const template = cloneTemplate(candidate);
		if (!template) continue;
		let idValue = template.id && !template.id.startsWith("preset-") ? template.id : uid("tpl");
		if (templateIds.has(idValue)) idValue = uid("tpl");
		template.id = idValue.slice(0, 64);
		template.name = template.name.slice(0, 24) || "自定义桌型";
		templateIds.add(template.id);
		customTemplates.push(template);
	}

	const archives = [];
	const archiveIds = new Set();
	for (const item of Array.isArray(source.archives) ? source.archives.slice(0, 80) : []) {
		if (!item || typeof item !== "object") continue;
		const game = normalizeGame(item.game || item, now);
		let archiveId =
			typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 64) : uid("archive");
		if (archiveIds.has(archiveId)) archiveId = uid("archive");
		archiveIds.add(archiveId);
		archives.push({
			id: archiveId,
			archivedAt: clampInt(item.archivedAt, 0, Number.MAX_SAFE_INTEGER, game.updatedAt || now),
			game,
		});
	}

	return {
		v: 1,
		current: normalizeGame(source.current, now),
		archives,
		customTemplates,
	};
}

export function cloneGame(game) {
	return normalizeGame(clone(game));
}

export function getAssignmentRole(game, playerId) {
	const roleId = game.assignments?.[playerId];
	return roleId ? getRoleMap(game).get(roleId) || null : null;
}

export function buildReportText(game) {
	const playerMap = new Map(game.players.map((player) => [player.id, player]));
	const roleMap = getRoleMap(game);
	const lines = [
		`【狼人杀记录】${game.title}`,
		`时间：${formatDateTime(game.createdAt)}`,
		`桌型：${game.layout.name}（${game.players.length} 座）`,
		"",
		"身份记录",
	];
	for (const player of game.players) {
		const role = roleMap.get(game.assignments?.[player.id]);
		lines.push(
			`${player.seat}号 ${player.name || "未命名"} — ${role ? `${role.name}（${CAMP_LABELS[role.camp] || "自定义"}）` : "未分配"}`,
		);
	}
	if (!game.rounds.length) {
		lines.push("", "尚无投票记录");
	}
	for (const round of game.rounds) {
		lines.push("", `第 ${round.no} 轮投票（${round.confirmed ? "已确认" : "记录中"}）`);
		for (const player of game.players) {
			const value = round.votes?.[player.id] ?? VOTE_UNRECORDED;
			let target = "未记录";
			if (value === VOTE_ABSTAIN) target = "弃票";
			else if (value === VOTE_ABSENT) target = "不参与";
			else if (playerMap.has(value)) {
				const chosen = playerMap.get(value);
				target = `${chosen.seat}号 ${chosen.name || "未命名"}`;
			}
			lines.push(`${player.seat}号 ${player.name || "未命名"} → ${target}`);
		}
		lines.push(`票型：${outcomeText(computeVoteTally(game, round))}`);
		if (String(round.note || "").trim()) lines.push(`备注：${round.note.trim()}`);
	}
	return lines.join("\n");
}
