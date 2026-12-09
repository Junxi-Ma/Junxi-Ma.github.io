/* ============================================================
   指令坦克 · 官方地图
   ------------------------------------------------------------
   字符表：. 空地  W 墙  / 与 \ 两种镜面  ^ > v < 传送带
           m 地雷  P 抢先格  D 延迟格  E 充能点
   每行长度必须等于 w，各图都有 parseMap 兜底校验，写错会在开图时直接报出来。
   ============================================================ */

/** 回廊：中间一块实心墙，逼双方绕行；四角抢先格是绕路时唯一能抢的东西 */
const corridor = {
	v: 1,
	name: '回廊',
	author: 'command-tank',
	w: 12,
	h: 12,
	rows: [
		'WWWWWWWWWWWW',
		'W..........W',
		'W.P......P.W',
		'W..W....W..W',
		'W..........W',
		'W....W.....W',
		'W..........W',
		'W..W....W..W',
		'W.P......P.W',
		'W..........W',
		'W..........W',
		'WWWWWWWWWWWW',
	],
	spawns: [
		{ x: 1, y: 5, dir: 1 },
		{ x: 10, y: 5, dir: 3 },
	],
	crates: [
		{ x: 5, y: 1 },
		{ x: 6, y: 10 },
	],
	rules: { hp: 5, first: 0, turnLimit: 30, banned: [], energy: true },
};

/** 折光室：中央斜镜折开正面光束，侧廊可绕至折射线上，两排充能点仍在主路。 */
const prism = {
	v: 1,
	name: '折光室',
	author: 'command-tank',
	w: 12,
	h: 12,
	rows: [
		'WWWWWWWWWWWW',
		'W..........W',
		'W..W....W..W',
		'W......\\...W',
		'W..........W',
		'W..E.\\.WE..W',
		'W..EW.\\.E..W',
		'W..........W',
		'W...\\......W',
		'W..W....W..W',
		'W..........W',
		'WWWWWWWWWWWW',
	],
	spawns: [
		{ x: 1, y: 5, dir: 1 },
		{ x: 10, y: 6, dir: 3 },
	],
	crates: [
		{ x: 5, y: 1 },
		{ x: 6, y: 10 },
	],
	rules: { hp: 5, first: 0, turnLimit: 30, banned: [], energy: true },
};

/** 输送站：两条等长反向传送带，地雷、抢先格和充能点按中心对称布置。 */
const depot = {
	v: 1,
	name: '输送站',
	author: 'command-tank',
	w: 12,
	h: 12,
	rows: [
		'WWWWWWWWWWWW',
		'W..........W',
		'W..>>>>....W',
		'W..........W',
		'W..PE......W',
		'W..m.......W',
		'W.......m..W',
		'W......EP..W',
		'W..........W',
		'W....<<<<..W',
		'W..........W',
		'WWWWWWWWWWWW',
	],
	spawns: [
		{ x: 1, y: 5, dir: 1 },
		{ x: 10, y: 6, dir: 3 },
	],
	crates: [
		{ x: 5, y: 1 },
		{ x: 6, y: 10 },
	],
	rules: { hp: 5, first: 0, turnLimit: 30, banned: [], energy: true },
};

export const MAPS = [corridor, prism, depot];

/** 第一次进来直接开这张 */
export const DEFAULT_MAP = corridor;

/* ============================================================
   教学：三关，各教一件事。对手固定不出手，玩家只要把动作做对。
   win 只有两种判定：damage（打掉血）与 kill（打到零）。
   ============================================================ */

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

function tutoMap(name, rows, spawns, extra = {}) {
	return {
		v: 1,
		name,
		author: 'command-tank',
		w: rows[0].length,
		h: rows.length,
		rows,
		spawns,
		crates: extra.crates || [],
		rules: { hp: extra.hp ?? 5, first: 0, turnLimit: 9, banned: [], energy: false },
	};
}

export const TUTORIALS = [
	{
		id: 'aim',
		title: '先转过来',
		hint: '对手就在你正上方，可炮口朝着右边。先按一次「左转」把炮口抬到正上方，再「开火」。',
		win: 'damage',
		map: tutoMap('教学 · 对准', BLANK8, [
			{ x: 2, y: 5, dir: 1 },
			{ x: 2, y: 1, dir: 2 },
		]),
	},
	{
		id: 'crate',
		title: '箱子的脾气',
		hint: '你和对手之间塞着一个箱子。激光碰到箱子就停，同时把箱子烧掉——所以要两枪：第一枪烧箱，第二枪才打得到人。',
		win: 'damage',
		map: tutoMap(
			'教学 · 烧箱',
			BLANK8,
			[
				{ x: 1, y: 3, dir: 1 },
				{ x: 5, y: 3, dir: 3 },
			],
			{ crates: [{ x: 3, y: 3 }] },
		),
	},
	{
		id: 'mine',
		title: '借一颗雷',
		hint: '地雷不用你踩，打中它就炸。它正贴着对手，朝它开一枪，十字五格会把对手一起带走。你自己站在爆炸范围外。',
		win: 'kill',
		map: tutoMap(
			'教学 · 点雷',
			[
				'WWWWWWWWWW',
				'W........W',
				'W........W',
				'W....m...W',
				'W........W',
				'W........W',
				'W........W',
				'WWWWWWWWWW',
			],
			[
				{ x: 1, y: 3, dir: 1 },
				{ x: 5, y: 2, dir: 2 },
			],
			{ hp: 1 },
		),
	},
];
