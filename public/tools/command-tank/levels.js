/* ============================================================
   指令坦克 · 关卡战役
   ------------------------------------------------------------
   每一关都是同一套引擎上的一个局面：敌人按写死的脚本行动，
   三步之内怎么走、朝哪儿开火，玩家都能自己推出来。
   所以这里不设计"猜"，只设计"算"。

   地图字符：. 地板  W 墙  / \ 镜面  ^ > v < 传送带
             m 地雷  P 抢先  D 拖延  E 充能  X 出口
   单位：{ x, y, dir, side, kind, hp?, sweep?, axis?, from?, to?, label? }

   炮台固定计划 [WAIT, FIRE, WAIT]，sweep 的改成 [TURN_R, WAIT, FIRE]
   巡逻车沿 axis 在 [from, to] 之间来回，直线够得着就开一枪
   猎手每步朝你靠近，同轴且畅通时开火
   ============================================================ */

const BASE = ['FWD', 'BACK', 'TURN_L', 'TURN_R', 'FIRE', 'WAIT'];
const withDash = [...BASE, 'DASH'];
const withMine = [...BASE, 'MINE'];
const withBrace = [...BASE, 'BRACE'];

/** 空房间：四周一圈墙，中间全地板 */
function open(w, h) {
	const rows = [];
	for (let y = 0; y < h; y++) {
		if (y === 0 || y === h - 1) rows.push('W'.repeat(w));
		else rows.push('W' + '.'.repeat(w - 2) + 'W');
	}
	return rows;
}

/** 把空房间某一行改成指定内容（行号含首尾墙） */
function patched(w, h, edits) {
	const rows = open(w, h);
	for (const [y, text] of Object.entries(edits)) rows[y] = text;
	return rows;
}

export const LEVELS = [
	/* ================= 第一章 · 三条指令 ================= */
	{
		id: 1,
		name: '开火',
		brief: '正对面停着一座炮台。它不会挪窝。',
		hint: '点「开火」填进第一个槽，再点「锁定」。三步都会依次执行。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 9,
			h: 7,
			rows: open(9, 7),
			units: [
				{ x: 1, y: 3, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 6, y: 3, dir: 3, side: 1, kind: 'turret', hp: 1 },
			],
			rules: { hp: 4, turnLimit: 3, cmds: BASE },
		},
	},
	{
		id: 2,
		name: '转身',
		brief: '炮台在你背后，而你背后就是墙。',
		hint: '转 180° 要两下（左转左转，或者右转右转）。第三步再开火。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 9,
			h: 8,
			rows: open(9, 8),
			units: [
				{ x: 1, y: 1, dir: 0, side: 0, kind: 'player', label: '你' },
				{ x: 1, y: 5, dir: 0, side: 1, kind: 'turret', hp: 1 },
			],
			rules: { hp: 4, turnLimit: 3, cmds: BASE },
		},
	},
	{
		id: 3,
		name: '先烧箱子',
		brief: '你和炮台中间隔着一个箱子。激光碰到箱子就停。',
		hint: '第一枪打箱子，第二枪才轮到炮台。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 9,
			h: 7,
			rows: open(9, 7),
			units: [
				{ x: 1, y: 3, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 6, y: 3, dir: 3, side: 1, kind: 'turret', hp: 1 },
			],
			crates: [{ x: 4, y: 3 }],
			rules: { hp: 4, turnLimit: 3, cmds: BASE },
		},
	},
	{
		id: 4,
		name: '借一面镜子',
		brief: '直线上什么都没有。光打在这面镜子上会拐弯。',
		hint: '镜子在你正前方，光打到它之后朝北走——北边正好是一座炮台。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 9,
			h: 9,
			rows: patched(9, 9, { 4: 'W.../...W' }),
			units: [
				{ x: 1, y: 4, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 4, y: 1, dir: 2, side: 1, kind: 'turret', hp: 1 },
			],
			rules: { hp: 4, turnLimit: 3, cmds: BASE },
		},
	},
	{
		id: 5,
		name: '两发两座',
		brief: '同一条线上排着两座炮台。一枪只停在前一座上。',
		hint: '开火开火，两枪清两座。它们每回合第二步开一次火。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 9,
			h: 7,
			rows: open(9, 7),
			units: [
				{ x: 1, y: 3, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 4, y: 3, dir: 3, side: 1, kind: 'turret', hp: 1 },
				{ x: 7, y: 3, dir: 3, side: 1, kind: 'turret', hp: 1 },
			],
			rules: { hp: 5, turnLimit: 4, cmds: BASE },
		},
	},
	{
		id: 6,
		name: '绕到侧面',
		brief: '炮台对着北边那条线。你站在南边。',
		hint: '「朝前走」只能朝你面朝的方向走。要换行先转身。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 9,
			h: 9,
			rows: patched(9, 9, { 4: 'W...W...W', 5: 'W...W...W' }),
			units: [
				{ x: 1, y: 6, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 4, y: 1, dir: 2, side: 1, kind: 'turret', hp: 2 },
			],
			rules: { hp: 4, turnLimit: 5, cmds: BASE },
		},
	},

	/* ================= 第二章 · 会动的东西 ================= */
	{
		id: 7,
		name: '巡逻车',
		brief: '这条线上一辆巡逻车来回跑。它撞见你就会开火。',
		hint: '它每回合走三格，走到端点掉头。等它走到你能瞄的地方再开枪。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 11,
			h: 9,
			rows: open(11, 9),
			units: [
				{ x: 1, y: 4, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 2, y: 7, dir: 1, side: 1, kind: 'patrol', hp: 1, axis: 'x', from: 2, to: 8 },
			],
			rules: { hp: 4, turnLimit: 6, cmds: BASE },
		},
	},
	{
		id: 8,
		name: '埋一颗',
		brief: '猎手比你快半步。它只会朝你走。',
		hint: '「布雷」埋在你脚下，谁踩上去谁炸——包括追你的那个。埋完往旁边让一格。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 11,
			h: 9,
			rows: open(11, 9),
			units: [
				{ x: 5, y: 2, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 9, y: 2, dir: 3, side: 1, kind: 'hunter', hp: 2 },
			],
			rules: { hp: 5, turnLimit: 5, cmds: withMine },
		},
	},
	{
		id: 9,
		name: '猎手',
		brief: '这东西会朝你走。走到同一条线上，它就开火。',
		hint: '它每回合最多一发。别和它待在一条线上，绕到侧面去。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 11,
			h: 9,
			rows: patched(11, 9, { 4: 'W....W....W', 5: 'W....W....W' }),
			units: [
				{ x: 1, y: 1, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 9, y: 7, dir: 0, side: 1, kind: 'hunter', hp: 2 },
			],
			rules: { hp: 5, turnLimit: 6, cmds: BASE },
		},
	},
	{
		id: 10,
		name: '冲刺',
		brief: '出口在四格开外。你一步只能走一格，三条指令走不到。',
		hint: '「冲刺」一步连走两格。两下正好四格。',
		goal: { type: 'reach' },
		map: {
			v: 1,
			w: 11,
			h: 7,
			rows: patched(11, 7, { 3: 'W....X....W' }),
			units: [
				{ x: 1, y: 3, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 9, y: 1, dir: 3, side: 1, kind: 'turret', hp: 2 },
			],
			rules: { hp: 3, turnLimit: 1, cmds: withDash },
		},
	},
	{
		id: 11,
		name: '站住挨一下',
		brief: '两座炮台从两个方向封住你。躲不掉的那一步，就架起来。',
		hint: '「架炮」那一步挨打减 1，开火多 1。选一步架、一步开火。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 11,
			h: 7,
			rows: open(11, 7),
			units: [
				{ x: 5, y: 3, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 9, y: 3, dir: 3, side: 1, kind: 'turret', hp: 2 },
				{ x: 5, y: 1, dir: 2, side: 1, kind: 'turret', hp: 1 },
			],
			rules: { hp: 3, turnLimit: 4, cmds: withBrace },
		},
	},
	{
		id: 12,
		name: '扫射炮台',
		brief: '这座炮台每回合顺时针转 90°，然后在第三步开火。',
		hint: '先看它转了几次，再决定这一步走不走。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 11,
			h: 7,
			rows: open(11, 7),
			units: [
				{ x: 1, y: 1, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 9, y: 5, dir: 0, side: 1, kind: 'turret', hp: 3, sweep: true },
			],
			rules: { hp: 5, turnLimit: 6, cmds: withDash },
		},
	},

	/* ================= 第三章 · 借地形 ================= */
	{
		id: 13,
		name: '光路',
		brief: '两面镜子把光折成一个直角。炮台在折过来的那一头上。',
		hint: '光遇 `\\` 往南拐，遇 `/` 往西拐。一次开火可以连着折两次。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 11,
			h: 9,
			rows: patched(11, 9, { 1: 'W........\\W', 7: 'W../......W' }),
			units: [
				{ x: 1, y: 1, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 2, y: 7, dir: 0, side: 1, kind: 'turret', hp: 2 },
			],
			rules: { hp: 4, turnLimit: 4, cmds: BASE },
		},
	},
	{
		id: 14,
		name: '踩雷的巡逻车',
		brief: '地上已经有几颗雷。巡逻车不知道它们在哪——你知道。',
		hint: '开枪点着雷也能引爆。雷是十字五格。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 11,
			h: 9,
			rows: patched(11, 9, { 4: 'W..m...m..W' }),
			units: [
				{ x: 1, y: 1, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 3, y: 4, dir: 1, side: 1, kind: 'patrol', hp: 2, axis: 'x', from: 2, to: 8 },
			],
			rules: { hp: 5, turnLimit: 6, cmds: withMine },
		},
	},
	{
		id: 15,
		name: '出口',
		brief: '这一关不是杀光，是走到右下角那个出口。',
		hint: '出口就是地上那个方框。走上去就算过，中途别被打死。',
		goal: { type: 'reach' },
		map: {
			v: 1,
			w: 11,
			h: 9,
			rows: patched(11, 9, { 7: 'W........XW' }),
			units: [
				{ x: 1, y: 1, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 9, y: 1, dir: 3, side: 1, kind: 'turret', hp: 2 },
				{ x: 5, y: 5, dir: 0, side: 1, kind: 'hunter', hp: 2 },
			],
			rules: { hp: 4, turnLimit: 6, cmds: withDash },
		},
	},
	{
		id: 16,
		name: '传送带',
		brief: '带子会把你往前推一格。逆着走，你会被推回去。',
		hint: '站在带子上，每走一步都会被带子再挪一格。顺着它走得更快。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 11,
			h: 7,
			rows: patched(11, 7, { 3: 'W..>>>....W', 4: 'W..>>>....W' }),
			units: [
				{ x: 1, y: 4, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 9, y: 1, dir: 3, side: 1, kind: 'turret', hp: 2 },
			],
			rules: { hp: 4, turnLimit: 5, cmds: BASE },
		},
	},
	{
		id: 17,
		name: '谁先动',
		brief: '抢先格让你这一步先动，拖延格让你后动。',
		hint: '同样一条线上谁会先开枪，只看脚下那格。抢在它前面。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 11,
			h: 7,
			rows: patched(11, 7, { 3: 'W.P.....D.W' }),
			units: [
				{ x: 2, y: 3, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 8, y: 3, dir: 3, side: 1, kind: 'turret', hp: 2 },
			],
			rules: { hp: 2, turnLimit: 4, cmds: withBrace },
		},
	},

	/* ================= 第四章 · 合战 ================= */
	{
		id: 18,
		name: '三面',
		brief: '三座炮台，三个方向。你只有三条指令。',
		hint: '先打掉最要命的那个，剩下的用走位拖一回合。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 11,
			h: 11,
			rows: open(11, 11),
			units: [
				{ x: 5, y: 5, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 9, y: 5, dir: 3, side: 1, kind: 'turret', hp: 2 },
				{ x: 1, y: 5, dir: 1, side: 1, kind: 'turret', hp: 1 },
				{ x: 5, y: 1, dir: 2, side: 1, kind: 'turret', hp: 1 },
			],
			rules: { hp: 4, turnLimit: 6, cmds: withBrace },
		},
	},
	{
		id: 19,
		name: '镜厅',
		brief: '满屋子镜子。光在里面转圈，也可能转回来打你自己。',
		hint: '开火之前先用「行动预览」看一眼光路。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 13,
			h: 11,
			rows: patched(13, 11, {
				2: 'W./......\\..W',
				5: 'W....m......W',
				8: 'W..\\......./W',
			}),
			units: [
				{ x: 1, y: 5, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 10, y: 2, dir: 3, side: 1, kind: 'turret', hp: 2 },
				{ x: 10, y: 8, dir: 1, side: 1, kind: 'turret', hp: 2 },
			],
			rules: { hp: 5, turnLimit: 8, cmds: withBrace },
		},
	},
	{
		id: 20,
		name: '终局',
		brief: '猎手、巡逻车、炮台，各来一个。走错一步就没了。',
		hint: '猎手会追你，巡逻车来回跑。先解决追得最快的那个。',
		goal: { type: 'eliminate' },
		map: {
			v: 1,
			w: 13,
			h: 11,
			rows: patched(13, 11, {
				1: 'W...........W',
				9: 'W...........W',
			}),
			units: [
				{ x: 1, y: 5, dir: 1, side: 0, kind: 'player', label: '你' },
				{ x: 6, y: 1, dir: 2, side: 1, kind: 'turret', hp: 1 },
				{ x: 11, y: 2, dir: 2, side: 1, kind: 'patrol', hp: 1, axis: 'y', from: 2, to: 8 },
				{ x: 11, y: 9, dir: 3, side: 1, kind: 'hunter', hp: 1 },
			],
			rules: { hp: 6, turnLimit: 9, cmds: [...BASE, 'DASH', 'MINE', 'BRACE'] },
		},
	},
];

/** 关卡里解锁了什么，用来做"本关新增"的提示 */
export function levelUnlocks(level) {
	return level.map.rules?.cmds?.filter((c) => c === 'DASH' || c === 'MINE' || c === 'BRACE') || [];
}

export const LEVEL_COUNT = LEVELS.length;
