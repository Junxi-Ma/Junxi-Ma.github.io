/* ============================================================
   指令坦克 M1 回归测试
   跑法：node scripts/command-tank/test-core.mjs
   覆盖技术文档 §8 的用例。任何规则改动都必须让这些用例继续通过。

   摆位说明：createMatch 会校验出生点距离和地块，所以测试先用一对
   合法出生点建局，再用 place 把坦克挪到用例需要的位置。
   ============================================================ */

import assert from 'node:assert/strict';
import {
	BALANCE,
	chooseAiPlan,
	createMatch,
	enumeratePlans,
	normalizePlan,
	parseMap,
	reflect,
	resolveTurn,
} from '../../public/tools/command-tank/core.js';
import { MAPS } from '../../public/tools/command-tank/maps.js';

let passed = 0;
const failures = [];

function test(name, fn) {
	try {
		fn();
		passed += 1;
	} catch (err) {
		failures.push({ name, err });
	}
}

/* ---------- 脚手架 ---------- */

const BLANK8 = [
	'WWWWWWWW',
	'W......W',
	'W......W',
	'W......W',
	'W......W',
	'W......W',
	'W......W',
	'WWWWWWWW',
];

const DEFAULT_SPAWNS = [
	{ x: 1, y: 6, dir: 1 },
	{ x: 6, y: 1, dir: 3 },
];

/** place: [A 的摆位, B 的摆位]，建局后再挪 */
function mk(rows, opts = {}) {
	const s = createMatch({
		v: 1,
		name: 't',
		w: rows[0].length,
		h: rows.length,
		rows,
		spawns: opts.spawns || DEFAULT_SPAWNS,
		crates: opts.crates || [],
		rules: {
			hp: opts.hp ?? 3,
			first: opts.first ?? 0,
			turnLimit: opts.turnLimit ?? 30,
			banned: opts.banned || [],
			energy: opts.energy !== false,
		},
	});
	if (opts.place) {
		opts.place.forEach((p, i) => {
			if (!p) return;
			s.tanks[i].x = p.x;
			s.tanks[i].y = p.y;
			if (p.dir !== undefined) s.tanks[i].dir = p.dir;
		});
	}
	return s;
}

function planOf(state, seat, cmds, buys = {}) {
	const res = normalizePlan(state, seat, { commands: cmds, ...buys });
	if (!res.ok) throw new Error(`计划被拒：${res.error}`);
	return res.plan;
}

function run(state, cmdsA, cmdsB, buys = {}) {
	return resolveTurn(state, [planOf(state, 0, cmdsA, buys.a), planOf(state, 1, cmdsB, buys.b)]);
}

const pos = (t) => [t.x, t.y];
const cratePos = (s) => s.crates.map((c) => [c.x, c.y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const flatten = (res) => res.steps.flatMap((st) => st.ev);

/* ============================================================
   地图
   ============================================================ */

test('官方地图全部通过校验', () => {
	assert.ok(MAPS.length >= 3, '至少要三张图');
	for (const m of MAPS) {
		const parsed = parseMap(m);
		assert.deepEqual(parsed.errors, [], `${m.name}: ${parsed.errors.join('；')}`);
	}
});

test('坏地图会被拒绝', () => {
	const bad = {
		v: 1,
		name: 'bad',
		w: 8,
		h: 8,
		rows: [
			'WWWWWWWW',
			'W..X..WW',
			'W......W',
			'W......W',
			'W......W',
			'W......W',
			'W......W',
			'WWWWWWWW',
		],
		spawns: [
			{ x: 1, y: 1, dir: 1 },
			{ x: 2, y: 1, dir: 3 },
		],
		crates: [],
		rules: { hp: 3 },
	};
	const parsed = parseMap(bad);
	assert.equal(parsed.ok, false);
	assert.ok(parsed.errors.some((e) => e.includes('4 格')), '应报出生点太近');

	const shortRow = parseMap({ ...bad, rows: bad.rows.map((row, i) => (i === 1 ? 'W..X..W' : row)) });
	assert.ok(shortRow.errors.some((e) => e.includes('第 2 行宽度')), `应报短行，实际：${shortRow.errors.join('；')}`);

	const wrongCount = parseMap({ ...bad, rows: bad.rows.slice(0, 7) });
	assert.ok(wrongCount.errors.some((e) => e.includes('行数')), `应报行数不符，实际：${wrongCount.errors.join('；')}`);

	const badChar = parseMap({
		...bad,
		rows: bad.rows.map((row, i) => (i === 1 ? 'W.Q....W' : row)),
		spawns: [{ x: 1, y: 6, dir: 1 }, { x: 6, y: 1, dir: 3 }],
	});
	assert.ok(badChar.errors.some((e) => e.includes('未知字符')), `应报未知字符，实际：${badChar.errors.join('；')}`);
});

/* ============================================================
   R01 撞墙
   ============================================================ */

test('R01 撞墙原地扣 1 HP', () => {
	const s = mk(BLANK8, { place: [{ x: 1, y: 1, dir: 0 }] });
	const r = run(s, ['FWD'], ['WAIT']);
	assert.equal(r.nextState.tanks[0].hp, 2);
	assert.deepEqual(pos(r.nextState.tanks[0]), [1, 1]);
	assert.equal(flatten(r).filter((e) => e.t === 'HIT').length, 1);
});

test('R01b 护盾吃掉撞墙伤害', () => {
	const s = mk(BLANK8, { place: [{ x: 1, y: 1, dir: 0 }] });
	s.tanks[0].shield = true;
	const r = run(s, ['FWD'], ['WAIT']);
	assert.equal(r.nextState.tanks[0].hp, 3);
	assert.equal(r.nextState.tanks[0].shield, false);
});

/* ============================================================
   R02 / R03 推挤
   ============================================================ */

test('R02 坦克 + 两箱整体前移一格', () => {
	const s = mk(BLANK8, {
		place: [{ x: 1, y: 2, dir: 1 }, { x: 2, y: 2, dir: 1 }],
		crates: [{ x: 3, y: 2 }, { x: 4, y: 2 }],
	});
	const r = run(s, ['FWD'], ['WAIT']);
	const t = r.nextState;
	assert.deepEqual(pos(t.tanks[0]), [2, 2]);
	assert.deepEqual(pos(t.tanks[1]), [3, 2]);
	assert.deepEqual(cratePos(t), [[4, 2], [5, 2]]);
	assert.equal(t.tanks[0].hp, 3, '推挤本身不造成伤害');
	assert.equal(t.tanks[1].hp, 3);
});

test('R02b 链末端是墙：整体不动，撞到坦克则两车各扣 1', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W....W.W'; // (5,2) 是墙
	const s = mk(rows, {
		place: [{ x: 1, y: 2, dir: 1 }, { x: 2, y: 2, dir: 1 }],
		crates: [{ x: 3, y: 2 }, { x: 4, y: 2 }],
	});
	const r = run(s, ['FWD'], ['WAIT']);
	const t = r.nextState;
	assert.deepEqual(pos(t.tanks[0]), [1, 2]);
	assert.deepEqual(pos(t.tanks[1]), [2, 2]);
	assert.deepEqual(cratePos(t), [[3, 2], [4, 2]]);
	assert.equal(t.tanks[0].hp, 2);
	assert.equal(t.tanks[1].hp, 2);
});

test('R03 首个撞到箱子时只有移动者扣血', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W....W.W';
	const s = mk(rows, {
		place: [{ x: 1, y: 2, dir: 1 }, { x: 3, y: 2, dir: 1 }],
		crates: [{ x: 2, y: 2 }, { x: 4, y: 2 }],
	});
	const r = run(s, ['FWD'], ['WAIT']);
	const t = r.nextState;
	assert.deepEqual(pos(t.tanks[0]), [1, 2]);
	assert.equal(t.tanks[0].hp, 2);
	assert.equal(t.tanks[1].hp, 3, '撞的是箱子，身后的坦克不该受伤');
	assert.deepEqual(cratePos(t), [[2, 2], [4, 2]]);
});

test('R03b 三件被推物（两箱一车）仍能整体前移', () => {
	const s = mk(BLANK8, {
		place: [{ x: 1, y: 2, dir: 1 }, { x: 4, y: 2, dir: 1 }],
		crates: [{ x: 2, y: 2 }, { x: 3, y: 2 }],
	});
	const r = run(s, ['FWD'], ['WAIT']);
	const t = r.nextState;
	assert.deepEqual(pos(t.tanks[0]), [2, 2]);
	assert.deepEqual(pos(t.tanks[1]), [5, 2]);
	assert.deepEqual(cratePos(t), [[3, 2], [4, 2]]);
});

/* ============================================================
   R04 / R05 开火与同时死亡
   ============================================================ */

test('R04 双方 1 HP 对射，先手先解析、后者不再开火', () => {
	const s = mk(BLANK8, {
		hp: 1,
		first: 0,
		place: [{ x: 1, y: 3, dir: 1 }, { x: 5, y: 3, dir: 3 }],
	});
	const r = run(s, ['FIRE'], ['FIRE']);
	assert.equal(r.nextState.tanks[1].hp, 0);
	assert.equal(r.nextState.tanks[0].hp, 1);
	assert.equal(r.nextState.outcome.winner, 0);
	assert.equal(flatten(r).filter((e) => e.t === 'BEAM').length, 1, '死掉的一方不该再发激光');
});

test('R04b 抢先格把后手方提到前面', () => {
	const rows = BLANK8.slice();
	rows[3] = 'W....P.W'; // (5,3) 抢先格
	const s = mk(rows, {
		hp: 1,
		first: 0,
		place: [{ x: 1, y: 3, dir: 1 }, { x: 5, y: 3, dir: 3 }],
	});
	const r = run(s, ['FIRE'], ['FIRE']);
	assert.equal(r.nextState.outcome.winner, 1, '站在抢先格的一方先开火并取胜');
});

test('R05 同一步内双方都倒：平局', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W..W...W'; // (3,2) 是墙，B 退无可退
	const s = mk(rows, {
		hp: 1,
		place: [{ x: 1, y: 2, dir: 1 }, { x: 2, y: 2, dir: 1 }],
	});
	const r = run(s, ['FWD'], ['WAIT']);
	assert.equal(r.nextState.tanks[0].hp, 0);
	assert.equal(r.nextState.tanks[1].hp, 0);
	assert.equal(r.nextState.outcome.winner, 'draw');
});

test('R15 被推进雷区的坦克，连带推它的人一起挨炸', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W....m.W'; // (5,2) 地雷
	const s = mk(rows, {
		place: [{ x: 1, y: 2, dir: 1 }, { x: 2, y: 2, dir: 1 }],
	});
	const r = run(s, ['FWD', 'FWD', 'FWD'], ['WAIT']);
	const t = r.nextState;
	assert.deepEqual(pos(t.tanks[1]), [5, 2], 'B 被一路推进雷格');
	assert.equal(t.tanks[1].hp, 2, 'B 吃一次爆炸');
	assert.equal(t.tanks[0].hp, 2, 'A 站在相邻格也被波及');
});

/* ============================================================
   R06 地雷
   ============================================================ */

test('R06 踩雷扣 1 并消耗该雷', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W.m....W';
	const s = mk(rows, { place: [{ x: 1, y: 2, dir: 1 }] });
	const r = run(s, ['FWD'], ['WAIT']);
	assert.equal(r.nextState.tanks[0].hp, 2);
	assert.deepEqual(pos(r.nextState.tanks[0]), [2, 2]);
	assert.ok(r.nextState.minesUsed.size > 0);
});

test('R06b 相邻雷连锁，两下都算在坦克头上', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W.mm...W';
	const s = mk(rows, { place: [{ x: 1, y: 2, dir: 1 }] });
	const r = run(s, ['FWD'], ['WAIT']);
	assert.equal(r.nextState.tanks[0].hp, 1, '(2,2) 被两枚雷各命中一次');
	assert.equal(flatten(r).filter((e) => e.t === 'MINE_BOOM').length, 2);
});

test('R06c 激光点雷：雷炸死开火者', () => {
	const rows = BLANK8.slice();
	rows[3] = 'W..m...W';
	const s = mk(rows, {
		hp: 1,
		place: [{ x: 2, y: 3, dir: 1 }, { x: 6, y: 1, dir: 3 }],
	});
	const r = run(s, ['FIRE'], ['WAIT']);
	assert.equal(r.nextState.tanks[0].hp, 0);
	assert.equal(r.nextState.outcome.winner, 1);
});

test('R06d 同一枚雷不会被重复引爆', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W.m....W';
	const s = mk(rows, { place: [{ x: 1, y: 2, dir: 1 }] });
	const r = run(s, ['FWD', 'WAIT', 'WAIT'], ['WAIT']);
	const booms = flatten(r).filter((e) => e.t === 'MINE_BOOM');
	assert.equal(booms.length, 1);
	assert.equal(r.nextState.tanks[0].hp, 2);
});

/* ============================================================
   R07 传送带
   ============================================================ */

test('R07 传送带把坦克推一格，朝向不变', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W.>....W';
	const s = mk(rows, { place: [{ x: 2, y: 2, dir: 0 }] });
	const r = run(s, ['WAIT'], ['WAIT']);
	assert.deepEqual(pos(r.nextState.tanks[0]), [3, 2]);
	assert.equal(r.nextState.tanks[0].dir, 0, '朝向不变');
});

test('R07d 两格连续传送带上每步各推一格', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W.>>...W';
	const s = mk(rows, { place: [{ x: 2, y: 2, dir: 0 }] });
	const r = run(s, ['WAIT', 'WAIT', 'WAIT'], ['WAIT']);
	// 第 1 步从第一格带推到第二格带，第 2 步再推一格落到空地，第 3 步不动
	assert.deepEqual(pos(r.nextState.tanks[0]), [4, 2]);
});

test('R07b 传送带上没有坦克时，箱子自己走', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W.>>...W';
	const s = mk(rows, {
		place: [{ x: 1, y: 6, dir: 1 }],
		crates: [{ x: 3, y: 2 }],
	});
	const r = run(s, ['WAIT'], ['WAIT']);
	assert.deepEqual(cratePos(r.nextState), [[4, 2]]);
});

test('R07c 目标格被占就原地不动，不受伤', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W.>....W';
	const s = mk(rows, {
		place: [{ x: 2, y: 2, dir: 0 }, { x: 3, y: 2, dir: 0 }],
	});
	const r = run(s, ['WAIT'], ['WAIT']);
	assert.deepEqual(pos(r.nextState.tanks[0]), [2, 2]);
	assert.equal(r.nextState.tanks[0].hp, 3);
});

/* ============================================================
   R08 反射
   ============================================================ */

test('R08 镜面方向表', () => {
	assert.equal(reflect(1, 'MIRROR_A'), 0);
	assert.equal(reflect(0, 'MIRROR_A'), 1);
	assert.equal(reflect(3, 'MIRROR_A'), 2);
	assert.equal(reflect(2, 'MIRROR_A'), 3);
	assert.equal(reflect(1, 'MIRROR_B'), 2);
	assert.equal(reflect(2, 'MIRROR_B'), 1);
	assert.equal(reflect(0, 'MIRROR_B'), 3);
	assert.equal(reflect(3, 'MIRROR_B'), 0);
});

test('R08b 反斜镜把东向光束折向南，命中下方坦克', () => {
	const rows = BLANK8.slice();
	rows[1] = 'W..\\...W';
	const s = mk(rows, {
		place: [{ x: 1, y: 1, dir: 1 }, { x: 3, y: 3, dir: 3 }],
	});
	const r = run(s, ['FIRE'], ['WAIT']);
	assert.equal(r.nextState.tanks[1].hp, 2);
	const beam = flatten(r).find((e) => e.t === 'BEAM');
	assert.deepEqual(beam.path[beam.path.length - 1], { x: 3, y: 3 });
});

test('R08c 四面镜子围一圈，光束绕回自己时在自身格终止', () => {
	const rows = BLANK8.slice();
	rows[1] = 'W..\\...W'; // (3,1) 反斜镜
	rows[3] = 'W\\./...W'; // (1,3) 反斜镜、(3,3) 正斜镜
	const s = mk(rows, {
		place: [{ x: 1, y: 1, dir: 1 }],
	});
	const r = run(s, ['FIRE'], ['WAIT']);
	assert.equal(r.nextState.tanks[0].hp, 3, '开火者免疫自己的光路');
	const beam = flatten(r).find((e) => e.t === 'BEAM');
	const last = beam.path[beam.path.length - 1];
	assert.deepEqual(last, { x: 1, y: 1 }, '光路在自己脚下收束');
});

/* ============================================================
   R09 激光与箱子
   ============================================================ */

test('R09 第一束烧掉箱子，第二步同一束能穿过去', () => {
	const s = mk(BLANK8, {
		place: [{ x: 1, y: 2, dir: 1 }],
		crates: [{ x: 3, y: 2 }],
	});
	const r = run(s, ['FIRE', 'FIRE', 'WAIT'], ['WAIT']);
	const beams = flatten(r).filter((e) => e.t === 'BEAM');
	assert.equal(beams.length, 2);
	assert.equal(beams[0].path[beams[0].path.length - 1].x, 3, '第一束停在箱子格');
	assert.equal(beams[1].path[beams[1].path.length - 1].x, 7, '第二束打到右墙');
	assert.equal(r.nextState.crates.length, 0);
});

/* ============================================================
   R10 充能
   ============================================================ */

test('R10 充能点拿到 1 点后整两回合冷却', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W.E....W';
	let s = mk(rows, { place: [{ x: 1, y: 2, dir: 1 }] });
	let r = run(s, ['FWD'], ['WAIT']);
	assert.equal(r.nextState.tanks[0].energy, 1, '第 1 回合拿到 1 点');
	assert.equal(r.nextState.energyReady[0], s.turn + BALANCE.energyCooldown + 1);

	s = r.nextState;
	r = run(s, ['WAIT'], ['WAIT']);
	assert.equal(r.nextState.tanks[0].energy, 1, '第 2 回合冷却中');

	s = r.nextState;
	r = run(s, ['WAIT'], ['WAIT']);
	assert.equal(r.nextState.tanks[0].energy, 1, '第 3 回合仍在冷却');

	s = r.nextState;
	r = run(s, ['WAIT'], ['WAIT']);
	assert.equal(r.nextState.tanks[0].energy, 2, '第 4 回合又能拿');
});

test('R10b 能量攒满后不再增长', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W.E....W';
	const s = mk(rows, { place: [{ x: 2, y: 2, dir: 1 }] });
	s.tanks[0].energy = 3;
	const r = run(s, ['WAIT'], ['WAIT']);
	assert.equal(r.nextState.tanks[0].energy, 3);
});

/* ============================================================
   R11 购买
   ============================================================ */

test('R11 三点能量同时买护盾和第四步', () => {
	const s = mk(BLANK8, { place: [{ x: 1, y: 2, dir: 1 }] });
	s.tanks[0].energy = 3;
	const r = run(s, ['FWD', 'FWD', 'FWD', 'FWD'], ['WAIT'], {
		a: { buyShield: true, buyExtra: true },
	});
	assert.equal(r.nextState.tanks[0].energy, 0);
	assert.equal(r.nextState.tanks[0].shield, true);
	assert.equal(r.steps.length, 4);
	assert.deepEqual(pos(r.nextState.tanks[0]), [5, 2], '四步都走了');
});

test('R11b 只有一方买第四步时，另一方那一步按等待处理', () => {
	const s = mk(BLANK8, { place: [{ x: 1, y: 2, dir: 1 }, { x: 6, y: 6, dir: 3 }] });
	s.tanks[0].energy = 2;
	const r = run(s, ['FWD', 'FWD', 'FWD', 'FWD'], ['WAIT'], {
		a: { buyExtra: true },
	});
	assert.equal(r.steps.length, 4);
	assert.deepEqual(pos(r.nextState.tanks[1]), [6, 6]);
});

test('R11c 能量不足时计划被拒', () => {
	const s = mk(BLANK8, { place: [{ x: 1, y: 2, dir: 1 }] });
	const res = normalizePlan(s, 0, { commands: ['FWD'], buyExtra: true });
	assert.equal(res.ok, false);
	assert.ok(res.error.includes('能量'));
});

/* ============================================================
   R12 回合上限
   ============================================================ */

test('R12 回合上限按血量裁定', () => {
	const s = mk(BLANK8, { turnLimit: 1, place: [{ x: 1, y: 2, dir: 1 }] });
	s.tanks[1].hp = 2;
	const r = run(s, ['WAIT'], ['WAIT']);
	assert.equal(r.nextState.outcome.winner, 0);
	assert.equal(r.nextState.outcome.reason, 'turnLimit');
});

test('R12b 同血平局', () => {
	const s = mk(BLANK8, { turnLimit: 1, place: [{ x: 1, y: 2, dir: 1 }] });
	const r = run(s, ['WAIT'], ['WAIT']);
	assert.equal(r.nextState.outcome.winner, 'draw');
});

/* ============================================================
   R13 / R14 顺序与输入
   ============================================================ */

test('R13 抢先格让后手方先动，抢到中间那一格', () => {
	const rows = BLANK8.slice();
	rows[2] = 'W..P...W'; // (3,2) 抢先格
	const s = mk(rows, {
		first: 0,
		place: [{ x: 2, y: 2, dir: 1 }, { x: 4, y: 2, dir: 3 }],
	});
	const r = run(s, ['FWD'], ['FWD']);
	const t = r.nextState;
	assert.deepEqual(pos(t.tanks[1]), [3, 2], 'B 踩着抢先格先占了中间');
	assert.deepEqual(pos(t.tanks[0]), [2, 2], 'A 撞上不动（推不动就停）');
});

test('R14 非法输入一律拒绝', () => {
	const s = mk(BLANK8, { place: [{ x: 1, y: 2, dir: 1 }] });
	assert.equal(normalizePlan(s, 0, { commands: ['JUMP'] }).ok, false);
	assert.equal(normalizePlan(s, 0, { commands: ['FWD', 'FWD', 'FWD', 'FWD'] }).ok, false, '没买额外槽不能排四步');
	assert.equal(normalizePlan(s, 0, { commands: ['FWD'], buyShield: true }).ok, false, '没能量不能买盾');
	s.tanks[0].shield = true;
	s.tanks[0].energy = 1;
	assert.equal(normalizePlan(s, 0, { commands: ['FWD'], buyShield: true }).ok, false, '不能叠盾');
});

test('R14b 禁用的指令被拒，WAIT 永远可用', () => {
	const s = mk(BLANK8, { banned: ['FWD'] });
	assert.equal(normalizePlan(s, 0, { commands: ['FWD'] }).ok, false);
	assert.equal(normalizePlan(s, 0, { commands: ['WAIT', 'WAIT', 'WAIT'] }).ok, true);
});

test('R14c 空槽自动补 WAIT', () => {
	const s = mk(BLANK8);
	const res = normalizePlan(s, 0, { commands: ['FWD'] });
	assert.equal(res.ok, true);
	assert.deepEqual(res.plan.commands, ['FWD', 'WAIT', 'WAIT']);
});

test('R14d 结算不修改传入的状态', () => {
	const s = mk(BLANK8, { place: [{ x: 1, y: 2, dir: 1 }] });
	const before = JSON.stringify({
		tanks: s.tanks,
		crates: s.crates,
		turn: s.turn,
		first: s.first,
		mines: [...s.minesUsed],
	});
	run(s, ['FWD', 'FIRE'], ['FIRE', 'TURN_L']);
	assert.equal(
		JSON.stringify({ tanks: s.tanks, crates: s.crates, turn: s.turn, first: s.first, mines: [...s.minesUsed] }),
		before,
	);
});

test('R14e 同一输入重复结算得到同一结果', () => {
	const s = mk(BLANK8, {
		place: [{ x: 1, y: 2, dir: 1 }, { x: 5, y: 2, dir: 3 }],
		crates: [{ x: 3, y: 2 }],
	});
	const a = run(s, ['FIRE', 'FWD', 'TURN_R'], ['FWD', 'FIRE', 'WAIT']);
	const b = run(s, ['FIRE', 'FWD', 'TURN_R'], ['FWD', 'FIRE', 'WAIT']);
	assert.equal(JSON.stringify(a.nextState.tanks), JSON.stringify(b.nextState.tanks));
	assert.equal(JSON.stringify(a.steps), JSON.stringify(b.steps));
});

/* ============================================================
   黄金回放：固定指令序列打满一局，锁死关键帧
   ============================================================ */

test('黄金回放：回廊五回合对射，终局与血量可复现', () => {
	// 双方各自绕到中间那条横道，相向走到贴脸，然后连射，靠先手决定谁先倒下
	const seqA = [
		['FWD', 'TURN_R', 'FWD'],
		['TURN_L', 'FWD', 'FWD'],
		['FWD', 'FWD', 'FWD'],
		['FIRE', 'FIRE', 'FIRE'],
		['FIRE', 'FIRE', 'FIRE'],
	];
	const seqB = [
		['FWD', 'TURN_L', 'FWD'],
		['TURN_R', 'FWD', 'FWD'],
		['FWD', 'FWD', 'FWD'],
		['FIRE', 'FIRE', 'FIRE'],
		['FIRE', 'FIRE', 'FIRE'],
	];
	let s = createMatch(MAPS[0]);
	const frames = [];
	for (let i = 0; i < seqA.length && !s.outcome; i++) {
		const r = run(s, seqA[i], seqB[i]);
		frames.push(`${r.nextState.tanks[0].hp}:${r.nextState.tanks[1].hp}`);
		s = r.nextState;
	}
	assert.deepEqual(frames, ['5:5', '5:5', '5:5', '2:2', '1:0']);
	// 两边同一子阶段互相推挤，位置互换了两次又推回来，最后仍是面对面一格
	assert.deepEqual(pos(s.tanks[0]), [5, 6], 'A 在面对面那一格');
	assert.deepEqual(pos(s.tanks[1]), [6, 6], 'B 在相邻格');
	assert.equal(s.tanks[0].dir, 1);
	assert.equal(s.tanks[1].dir, 3);
	assert.equal(s.turn, 5);
	assert.equal(s.outcome.winner, 0);
	assert.equal(s.outcome.reason, 'hp');
});

test('黄金回放：同一序列重跑，整条事件流逐字节一致', () => {
	const play = () => {
		let s = createMatch(MAPS[0]);
		const seqA = [
			['FWD', 'TURN_R', 'FWD'],
			['TURN_L', 'FWD', 'FWD'],
			['FWD', 'FWD', 'FWD'],
			['FIRE', 'FIRE', 'FIRE'],
		];
		const seqB = [
			['FWD', 'TURN_L', 'FWD'],
			['TURN_R', 'FWD', 'FWD'],
			['FWD', 'FWD', 'FWD'],
			['FIRE', 'FIRE', 'FIRE'],
		];
		const out = [];
		for (let i = 0; i < seqA.length; i++) out.push(run(s, seqA[i], seqB[i]).steps);
		return JSON.stringify(out);
	};
	assert.equal(play(), play());
});

/* ============================================================
   人机
   ============================================================ */

test('AI 每回合都能给出合法计划并打完一局', () => {
	let s = createMatch(MAPS[0]);
	for (let turn = 0; turn < 40 && !s.outcome; turn++) {
		const a = chooseAiPlan(s, 0, { breadth: 8, replies: 4 });
		const b = chooseAiPlan(s, 1, { breadth: 8, replies: 4 });
		const pa = normalizePlan(s, 0, a);
		const pb = normalizePlan(s, 1, b);
		assert.equal(pa.ok, true, 'AI 给 A 的计划不合法');
		assert.equal(pb.ok, true, 'AI 给 B 的计划不合法');
		s = resolveTurn(s, [pa.plan, pb.plan]).nextState;
	}
	assert.ok(s.outcome, '40 回合内应该分出胜负或触顶');
});

test('枚举计划数量稳定且覆盖额外槽', () => {
	const s = mk(BLANK8);
	const base = enumeratePlans(s, 0);
	assert.equal(base.length, 216, '6 条指令的三槽全排列');
	s.tanks[0].energy = 3;
	const withEnergy = enumeratePlans(s, 0);
	assert.ok(withEnergy.length > base.length);
	assert.ok(withEnergy.some((p) => p.buyExtra && p.commands.length === 4));
});

/* ---------- 汇总 ---------- */

const total = passed + failures.length;
if (failures.length) {
	for (const { name, err } of failures) {
		console.error(`\n✗ ${name}\n  ${err.message}`);
	}
	console.error(`\n${passed}/${total} 通过，${failures.length} 失败`);
	process.exit(1);
}
console.log(`✓ ${total}/${total} 全部通过`);
