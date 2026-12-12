/* 关卡求解器 / 可解性验证
   用法：
     node scripts/command-tank/solve-level.mjs          跑全部关卡
     node scripts/command-tank/solve-level.mjs 3        只跑第 3 关
     node scripts/command-tank/solve-level.mjs 3 -v     打印路径

   思路：敌人行为是确定的，所以整局就是一个确定性系统。
   按回合做广度优先，每层枚举玩家的三条指令组合，去重后往下走。
   找到的第一条路径就是最短回合数。 */
import { createMatch, normalizePlan, resolveTurn, enemyPlan } from '../../public/tools/command-tank/core.js';
import { LEVELS } from '../../public/tools/command-tank/levels.js';

const LIMIT = 700; // 每层最多留这么多状态，防止状态爆炸

function comboList(pool) {
	const out = [];
	for (const a of pool) for (const b of pool) for (const c of pool) out.push([a, b, c]);
	return out;
}

function stateKey(s) {
	let out = `${s.turn}|${s.first}`;
	for (const t of s.tanks) out += `|${t.id}:${t.x},${t.y},${t.dir},${t.hp}${t.brace ? 'b' : ''}`;
	for (const c of s.crates) out += `|c${c.x},${c.y}`;
	out += `|m${[...s.minesUsed].sort((a, b) => a - b).join(',')}`;
	out += `|p${s.planted.join(',')}`;
	return out;
}

/** 一回合：玩家出 plan，敌人各自出脚本 */
function step(state, plan) {
	const plans = state.tanks.map((t, i) => (i === 0 ? plan : enemyPlan(state, i)));
	return resolveTurn(state, plans);
}

export function solveLevel(level, { verbose = false } = {}) {
	let start;
	try {
		start = createMatch(level.map, level);
	} catch (e) {
		return { ok: false, error: e.message };
	}
	const pool = level.map.rules.cmds || ['FWD', 'BACK', 'TURN_L', 'TURN_R', 'FIRE', 'WAIT'];
	const combos = comboList(pool);
	const maxTurns = level.map.rules.turnLimit || 12;
	let frontier = [{ state: start, path: [] }];
	const seen = new Set([stateKey(start)]);

	for (let turn = 1; turn <= maxTurns; turn++) {
		const next = new Map();
		for (const node of frontier) {
			for (const cmds of combos) {
				const norm = normalizePlan(node.state, 0, { commands: cmds });
				if (!norm.ok) continue;
				const r = step(node.state, norm.plan);
				const out = r.nextState.outcome;
				if (out?.winner === 'win') {
					return { ok: true, turns: turn, path: [...node.path, cmds], nodes: seen.size };
				}
				if (out) continue; // fail，这条线死了
				const key = stateKey(r.nextState);
				if (seen.has(key) || next.has(key)) continue;
				next.set(key, { state: r.nextState, path: [...node.path, cmds] });
				if (next.size > LIMIT) break;
			}
			if (next.size > LIMIT) break;
		}
		if (next.size > LIMIT) {
			const trimmed = [...next.entries()].slice(0, LIMIT);
			frontier = trimmed.map(([, v]) => v);
			if (verbose) console.log(`  ·第 ${turn} 回合状态太多（${next.size}），截到 ${LIMIT}`);
		} else {
			frontier = [...next.values()];
		}
		for (const v of frontier) seen.add(stateKey(v.state));
		if (!frontier.length) return { ok: false, error: `第 ${turn} 回合就没有活路了` };
		if (verbose) console.log(`  ·第 ${turn} 回合：${frontier.length} 个局面`);
	}
	return { ok: false, error: `${maxTurns} 回合内没解` };
}

const FMT = { FWD: '↑', BACK: '↓', TURN_L: '↺', TURN_R: '↻', FIRE: '✳', WAIT: '·', DASH: '⇈', MINE: '◉', BRACE: '⌂' };

function only() {
	const arg = process.argv.slice(2).find((a) => /^\d+$/.test(a));
	return arg ? Number(arg) : null;
}

const target = only();
const verbose = process.argv.includes('-v');
const list = target ? LEVELS.filter((l) => l.id === target) : LEVELS;
let pass = 0;

for (const level of list) {
	const t0 = Date.now();
	process.stdout.write(`… ${String(level.id).padStart(2)} ${level.name} `);
	const res = solveLevel(level, { verbose });
	const ms = Date.now() - t0;
	if (res.ok) {
		pass += 1;
		const pretty = res.path.map((turn) => turn.map((c) => FMT[c] || c).join('')).join('  ');
		process.stdout.write(`\r✓ ${String(level.id).padStart(2)} ${level.name} — ${res.turns} 回合  ${pretty}  (${ms}ms)\n`);
	} else {
		process.stdout.write(`\r✗ ${String(level.id).padStart(2)} ${level.name} — ${res.error}  (${ms}ms)\n`);
	}
}

console.log(`\n${pass}/${list.length} 关可解`);
if (pass !== list.length) process.exitCode = 1;
