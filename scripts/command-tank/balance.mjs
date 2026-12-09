/*
 * node scripts/command-tank/balance.mjs [三档每组局数，默认 20]
 * 地图测试使用同档老兵，分别改变起始先手和种子归属。结果仅描述这批人机对局。
 */
import assert from 'node:assert/strict';
import { AI_LEVELS, chooseAiPlan, createMatch, normalizePlan, resolveTurn } from '../../public/tools/command-tank/core.js';
import { MAPS } from '../../public/tools/command-tank/maps.js';

const count = Number(process.argv[2] ?? 20);
if (!Number.isSafeInteger(count) || count < 1) throw new Error('三档每组局数须为正整数');

// 从正常出生走完三回合，验证一面镜能实际改变光束方向并命中。
let prism = createMatch(MAPS[1]);
for (const commands of [
	[[], ['FWD', 'FWD', 'FWD']],
	[[], ['TURN_L', 'FWD', 'TURN_R']],
	[['WAIT', 'FIRE'], ['FWD', 'FWD']],
]) {
	const plans = commands.map((plan, seat) => {
		const result = normalizePlan(prism, seat, { commands: plan });
		assert.ok(result.ok, result.error);
		return result.plan;
	});
	const { nextState, steps } = resolveTurn(prism, plans);
	if (prism.turn === 3) {
		const beam = steps[1].ev.find((event) => event.t === 'BEAM' && event.seat === 0);
		assert.deepEqual(beam.path, [
			{ x: 1, y: 5 }, { x: 2, y: 5 }, { x: 3, y: 5 }, { x: 4, y: 5 },
			{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 5, y: 7 },
		]);
		assert.equal(nextState.tanks[1].hp, prism.tanks[1].hp - 1);
	}
	prism = nextState;
}
console.log('折光室单镜演示通过｜(1,5) 向东，经 (5,5) 折向南，命中 (5,7)');

function play(map, first, levels, seeds) {
	let state = createMatch({ ...map, rules: { ...map.rules, first } });
	while (!state.outcome) {
		const plans = levels.map((level, seat) => {
			const result = normalizePlan(state, seat, chooseAiPlan(state, seat, { level, seed: seeds[seat] }));
			if (!result.ok) throw new Error(`${map.name}第 ${state.turn} 回合，席位 ${seat}：${result.error}`);
			return result.plan;
		});
		state = resolveTurn(state, plans).nextState;
	}
	return state;
}

function record(summary, state, swap = false) {
	const winner = state.outcome.winner;
	if (winner === 'draw') summary.draw++;
	else summary.wins[swap ? 1 - winner : winner]++;
	summary.turns.push(state.turn);
}

function summarize({ wins, draw, turns }) {
	const avg = turns.reduce((sum, turn) => sum + turn, 0) / turns.length;
	return `${wins[0]}:${wins[1]} 平${draw}，均 ${avg.toFixed(1)} 回合（${Math.min(...turns)}–${Math.max(...turns)}）`;
}

console.log('地图复测｜老兵对老兵，每行 6 局，按 A:B 记胜场');
for (const map of MAPS) {
	for (const first of [0, 1]) {
		for (const swap of [0, 1]) {
			const summary = { wins: [0, 0], draw: 0, turns: [] };
			for (let seed = 0; seed < 6; seed++) {
				const seeds = [seed * 3 + swap, seed * 3 + 1 - swap];
				record(summary, play(map, first, ['veteran', 'veteran'], seeds));
			}
			const seedOrder = swap ? '3s+1 / 3s' : '3s / 3s+1';
			console.log(`${map.name}｜${first === 0 ? 'A' : 'B'} 先手｜种子 ${seedOrder}｜${summarize(summary)}`);
		}
	}
}

console.log(`\n档位对打｜每组 ${count} 局，沿用原脚本的地图与种子顺序，按左:右记胜场`);
for (const [left, right] of [[0, 1], [1, 2], [0, 2]]) {
	const levels = [AI_LEVELS[left], AI_LEVELS[right]];
	const summary = { wins: [0, 0], draw: 0, turns: [] };
	for (let i = 0; i < count; i++) {
		const map = MAPS[i % MAPS.length];
		const swap = i % 2 === 1;
		const seats = swap ? [levels[1], levels[0]] : levels;
		record(summary, play(map, map.rules.first, seats, [i * 2 + 1, i * 2 + 2]), swap);
	}
	console.log(`${levels.join(' vs ')}｜${summarize(summary)}`);
}
