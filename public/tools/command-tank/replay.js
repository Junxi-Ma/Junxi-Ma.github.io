import { CMD_LIST, RULES_VERSION, createMatch, normalizePlan, resolveTurn, slotCount } from './core.js?v=3';

export function recordDuel(state) {
	return { rulesVersion: state.rulesVersion, map: structuredClone(state.map), first: state.first, rounds: [] };
}

export function readReplay(record) {
	if (record?.rulesVersion !== RULES_VERSION) throw new Error('这局回放的规则版本不兼容');
	const initial = createMatch(record.map);
	if (record.first !== initial.first || !Array.isArray(record.rounds) ||
		!record.rounds.length || record.rounds.length > initial.map.rules.turnLimit) {
		throw new Error('初始先手或回合数不正确');
	}

	let state = initial;
	const rounds = record.rounds.map((round, i) => {
		if (state.outcome || !Array.isArray(round) || round.length !== 2) {
			throw new Error(`第 ${i + 1} 回合的记录不完整或超出终局`);
		}
		const plans = round.map((plan, seat) => {
			const label = `第 ${i + 1} 回合 ${seat === 0 ? 'A' : 'B'}`;
			if (typeof plan?.buyShield !== 'boolean' || typeof plan.buyExtra !== 'boolean' ||
				!Array.isArray(plan.commands) || plan.commands.length !== slotCount(plan) ||
				!Array.from(plan.commands).every((cmd) => CMD_LIST.includes(cmd))) {
				throw new Error(`${label} 的指令或购买记录非法`);
			}
			const parsed = normalizePlan(state, seat, plan);
			if (!parsed.ok) throw new Error(`${label}：${parsed.error}`);
			return parsed.plan;
		});
		const result = resolveTurn(state, plans);
		state = result.nextState;
		return { plans, result };
	});
	if (!state.outcome) throw new Error('记录在终局前中断');
	return { initial, rounds };
}
