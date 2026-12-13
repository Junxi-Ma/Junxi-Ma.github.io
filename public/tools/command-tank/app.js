import {
	AI_BLURB, AI_LABEL, AI_LEVELS, BALANCE, CMD_ALL, CMD_GLYPH, CMD_LABEL, CMD_LIST, CMD_TIP,
	DIR_NAME, UNIT_LABEL, createMatch, enemyPlan, normalizePlan, playerUnit, resolveTurn, slotCount,
} from './core.js?v=4';
import { MAPS, TUTORIALS } from './maps.js?v=4';
import { LEVELS } from './levels.js?v=4';
import { createBoard } from './board.js?v=4';
import { createMapLab } from './lab.js?v=4';
import { recordDuel, readReplay } from './replay.js?v=4';

const $ = (id) => document.getElementById(id);
const el = Object.fromEntries([
	'board', 'board-summary', 'start-panel', 'map-pick', 'levels', 'tutorial', 'start-go', 'duel',
	'turn-context',
	'last-replay', 'lab', 'lab-open', 'lab-close', 'planner', 'slots', 'cmds', 'clear-slot',
	'buy-shield', 'buy-extra', 'budget', 'lock', 'preview', 'speed', 'turn', 'turn-max', 'first',
	'status', 'skip', 'reset', 'log', 'reveal', 'plans-a', 'plans-b', 'replay-controls',
	'replay-next', 'replay-toggle', 'modal', 'modal-title', 'modal-body', 'modal-again',
	'modal-replay', 'modal-swap', 'handoff', 'handoff-turn', 'handoff-title', 'handoff-go',
	'campaign', 'campaign-open', 'campaign-list', 'campaign-close', 'campaign-cleared',
	'intent', 'goalbar', 'hud',
].map((key) => [key, $(`ct-${key}`)]));
const board = createBoard(el.board);
const seatName = (seat) => (seat === 0 ? 'A' : 'B');
const waitPlan = { commands: ['WAIT', 'WAIT', 'WAIT'], buyShield: false, buyExtra: false };
const prefsKey = 'command-tank:v2';
const replayKey = 'command-tank:replay:v1';

function readLocal(key) {
	try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function saveLocal(key, value) {
	try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 本局仍能继续。 */ }
}

const saved = readLocal(prefsKey);
const prefs = {
	level: AI_LEVELS.includes(saved?.level) ? saved.level : 'veteran',
	preview: saved?.preview === true,
	fast: saved?.fast === true,
	lessons: Number.isInteger(saved?.lessons) && saved.lessons >= 0 && saved.lessons <= TUTORIALS.length
		? saved.lessons : 0,
	cleared: Number.isInteger(saved?.cleared) && saved.cleared >= 0 && saved.cleared <= LEVELS.length
		? saved.cleared : 0,
};
const app = {
	state: null,
	phase: 'idle',
	mode: 'match',
	matchId: 0,
	mapIndex: 0,
	custom: false,
	lesson: 0,
	levelIndex: 0,
	seat: 0,
	plan: null,
	slot: 0,
	locked: [null, null],
	duelRecord: null,
	lastReplay: readLocal(replayKey),
	replay: null,
	retry: null,
};
const lab = createMapLab({
	onPlay: (map) => startMatch(map, 'match', { custom: true }),
	onClose: () => openStartPanel(),
});
const activeTank = () => app.state.tanks[app.mode === 'duel' ? app.seat : 0];

let worker;
let pendingAi;
let aiReply;
let toastTimer;
let replayTimer;

function prepareAi() {
	if (app.mode !== 'match') return;
	const { state, matchId } = app;
	aiReply = new Promise((resolve) => {
		let timeout;
		const finish = (plan, failed = false) => {
			if (pendingAi !== finish) return;
			pendingAi = null;
			clearTimeout(timeout);
			if (failed) {
				worker?.terminate();
				worker = null;
			}
			resolve(plan);
		};
		pendingAi = finish;
		try {
			worker ??= new Worker(new URL('./ai-worker.js?v=3', import.meta.url), { type: 'module' });
			worker.onmessage = (event) => finish(event.data);
			worker.onmessageerror = () => finish(null, true);
			worker.onerror = (event) => {
				event.preventDefault();
				finish(null, true);
			};
			timeout = setTimeout(() => finish(null, true), 2500);
			worker.postMessage({ state, level: prefs.level, seed: matchId });
		} catch {
			finish(null, true);
		}
	});
}

function interruptMatch() {
	app.matchId += 1;
	board.stop();
	pendingAi?.(null, true);
	worker?.terminate();
	worker = null;
	aiReply = null;
	clearTimeout(replayTimer);
	clearTimeout(toastTimer);
}

function setOverlay(target = null) {
	for (const panel of [el.modal, el.handoff, el.lab]) panel.hidden = panel !== target;
	for (const item of [$('main'), $('tool-theme'), document.querySelector('.tool-back')]) item.inert = !!target;
	document.body.classList.toggle('ct-overlay-open', !!target);
	const focus = target?.querySelector('[data-initial-focus]');
	if (target && !target.contains(document.activeElement)) focus?.focus({ preventScroll: true });
}

function resetPlan() {
	app.plan = { commands: [null, null, null], buyShield: false, buyExtra: false };
	app.slot = 0;
}

function currentPlan() {
	return { ...app.plan, commands: app.plan.commands.map((cmd) => cmd || 'WAIT') };
}

function renderHud(state = app.state) {
	const solo = app.mode === 'level';
	for (const tank of state.tanks.slice(0, 2)) {
		const id = seatName(tank.id).toLowerCase();
		$(`ct-hp-${id}`).textContent = tank.hp;
		$(`ct-hp-${id}`).closest('.ct-pilot').classList.toggle('is-low', tank.hp <= 1);
		$(`ct-shield-${id}`).hidden = !tank.shield;
		$(`ct-energy-${id}`).textContent = `+${tank.energy}`;
		const cooldown = Math.max(0, state.energyReady[tank.id] - state.turn);
		$(`ct-cd-${id}`).hidden = !cooldown || tank.hp <= 0;
		$(`ct-cd-${id}`).textContent = `冷却 ${cooldown}`;
	}
	el.hud?.classList.toggle('is-solo', solo);
	el.turn.textContent = state.turn;
	el['turn-max'].textContent = `/ ${state.map.rules.turnLimit}`;
	el.first.textContent = solo
		? (state.tanks.filter((t) => t.side === 1 && t.hp > 0).length + ' 个敌人')
		: `先手 ${seatName(state.first)}`;
	el.board.setAttribute('aria-label', `${app.state.map.name || '战场'}，${app.state.w} × ${app.state.h}`);
	el['board-summary'].textContent = state.tanks.map((t) => {
		const who = t.side === 0 ? (solo ? '你' : 'A') : (solo ? (UNIT_LABEL[t.kind] || '敌人') : 'B');
		return `${who} ${t.hp > 0 ? `在第 ${t.y + 1} 行、第 ${t.x + 1} 列，朝${DIR_NAME[t.dir]}，${t.hp} 点血量` : '已出局'}`;
	}).join('。');
	renderIntent();
}

/**
 * 敌人这一回合打算干什么。
 * 敌人的计划只依赖回合开始的局面，所以这里列出来的就是实际会执行的，
 * 玩家可以照着它把三步推一遍——这是 2.0 里"算"的那一半。
 */
function renderIntent() {
	if (app.mode !== 'level' || !app.state || app.state.outcome) {
		el.intent.hidden = true;
		el.intent.replaceChildren();
		return;
	}
	const foes = app.state.tanks.filter((t) => t.side === 1 && t.hp > 0);
	el.intent.hidden = !foes.length;
	el.intent.replaceChildren();
	if (!foes.length) return;
	const label = document.createElement('span');
	label.className = 'ct-intent__k';
	label.textContent = '它们这一步';
	el.intent.append(label);
	for (const foe of foes) {
		const plan = enemyPlan(app.state, foe.id);
		const li = document.createElement('span');
		li.className = 'ct-intent__row';
		const tag = document.createElement('b');
		tag.className = 'ct-intent__t';
		tag.textContent = `${UNIT_LABEL[foe.kind] || '敌人'} ${foe.hp}`;
		const steps = document.createElement('span');
		steps.className = 'ct-intent__s';
		// 只写指令名不带箭头：箭头是"前进"的通用图标，摆在朝东的车身上会被读成"往上走"
		steps.textContent = plan.commands.map((cmd) => CMD_LABEL[cmd] || cmd).join(' › ');
		li.append(tag, steps);
		el.intent.append(li);
	}
}

function renderSlots(planning) {
	const count = slotCount(app.plan);
	el.slots.dataset.count = count;
	while (el.slots.children.length > count) el.slots.lastElementChild.remove();
	while (el.slots.children.length < count) {
		const li = document.createElement('li');
		li.innerHTML = '<button type="button" class="ct-slot"><span class="ct-slot__n"></span><span class="ct-slot__g" aria-hidden="true"></span><span class="ct-slot__t"></span></button>';
		el.slots.append(li);
	}
	for (let i = 0; i < count; i++) {
		const button = el.slots.children[i].firstElementChild;
		const cmd = app.plan.commands[i];
		const active = planning && i === app.slot;
		button.dataset.slot = i;
		button.disabled = !planning;
		button.classList.toggle('is-filled', !!cmd);
		button.classList.toggle('is-active', active);
		button.setAttribute('aria-pressed', active);
		button.setAttribute('aria-label', `第 ${i + 1} 槽：${cmd ? CMD_LABEL[cmd] : '空'}`);
		button.children[0].textContent = i + 1;
		button.children[1].textContent = cmd ? CMD_GLYPH[cmd] : '';
		button.children[2].textContent = cmd ? CMD_LABEL[cmd] : '空';
	}
}

function renderBuys(planning) {
	const tank = activeTank();
	const shield = app.plan.buyShield;
	const extra = app.plan.buyExtra;
	const remaining = tank.energy - (shield ? BALANCE.shieldCost : 0) - (extra ? BALANCE.extraCost : 0);
	const enabled = planning && app.state.map.rules.energy;
	const shieldButton = el['buy-shield'];
	const extraButton = el['buy-extra'];
	shieldButton.disabled = !enabled || (!shield && (tank.shield || remaining < BALANCE.shieldCost));
	shieldButton.title = app.mode === 'duel' ? `由 ${seatName(app.seat)} 购买` : '';
	extraButton.title = app.mode === 'duel' ? `由 ${seatName(app.seat)} 购买` : '';
	el['clear-slot'].disabled = !planning || !app.plan.commands[app.slot];
	el['budget'].textContent = app.state.map.rules.energy ? `剩余能量 ${remaining}` : '本图已关闭能量';
	extraButton.disabled = !enabled || (!extra && remaining < BALANCE.extraCost);
	for (const [button, selected] of [[shieldButton, shield], [extraButton, extra]]) {
		button.classList.toggle('is-on', selected);
		button.setAttribute('aria-pressed', selected);
	}
	el.budget.textContent = app.state.map.rules.energy ? `剩余能量 ${remaining}` : '本图已关闭能量';
}

function renderStatus() {
	el.status.classList.remove('is-warn');
	let status = '';
	if (app.phase === 'idle') status = '选一关开始，或者去打一局人机。';
	if (app.phase === 'plan') {
		if (app.mode === 'level') status = LEVELS[app.levelIndex]?.hint || '排三步，锁定。';
		else if (app.mode === 'tutorial') status = TUTORIALS[app.lesson].hint;
		else if (app.mode === 'duel') status = `第 ${app.state.turn} 回合 · 轮到 ${seatName(app.seat)} 编排`;
		else status = '排好指令后锁定，空槽按等待结算。';
		el['turn-context'].textContent = app.mode === 'duel'
			? `轮到 ${seatName(app.seat)} · ${app.state.first === app.seat ? '本回合先手' : '本回合后手'}`
			: app.mode === 'level'
				? `第 ${app.levelIndex + 1} 关 · ${LEVELS[app.levelIndex]?.name || ''}`
				: app.mode === 'tutorial' ? `练习 ${app.lesson + 1} / ${TUTORIALS.length}` : `本回合由 ${seatName(app.state.first)} 先动`;
	}
	if (app.phase === 'handoff') status = `请交给 ${seatName(app.seat)}。`;
	if (app.phase === 'thinking') status = app.mode === 'level' ? '敌人按脚本行动…' : '对手正在编排…';
	if (app.phase === 'anim') status = app.replay ? `回放第 ${app.state.turn} 回合` : '结算中…';
	if (app.phase === 'replay') status = `回放 · 第 ${app.state.turn} 回合待播`;
	if (app.phase === 'over') status = app.replay ? '回放已结束' : '本局已结束';
	el.status.textContent = status;
}

function toast(message) {
	clearTimeout(toastTimer);
	el.status.textContent = message;
	el.status.classList.add('is-warn');
	toastTimer = setTimeout(renderStatus, 3400);
}

function renderPreview(planning) {
	board.setPreview(null);
	board.setFoePreview(null);
	board.setGhostMines(null);
	if (!planning || !prefs.preview || !app.plan.commands.some(Boolean)) return;
	const plan = normalizePlan(app.state, app.seat, currentPlan());
	if (!plan.ok) return;
	// 关卡里把敌人也带上，预览出来的就是真正会发生的一回合
	const plans = app.mode === 'level'
		? app.state.tanks.map((t, i) => (i === app.seat ? plan.plan : enemyPlan(app.state, i)))
		: app.seat === 0 ? [plan.plan, waitPlan] : [waitPlan, plan.plan];
	const tank = activeTank();
	const path = [{ x: tank.x, y: tank.y }];
	const foePaths = new Map();
	const ghosts = [];
	for (const { ev } of resolveTurn(app.state, plans).steps) {
		for (const event of ev) {
			if (event.t === 'MINE_PLANT') {
				ghosts.push({ x: event.x, y: event.y });
				continue;
			}
			const moving = event.t === 'MOVE' || ((event.t === 'PUSH' || event.t === 'CONVEYOR') && event.kind === 'tank');
			if (!moving) continue;
			const seat = event.t === 'MOVE' ? event.seat : event.ref;
			const point = { x: event.to[0], y: event.to[1] };
			if (seat === app.seat) {
				path.push(point);
				continue;
			}
			if (!foePaths.has(seat)) {
				const from = app.state.tanks[seat];
				foePaths.set(seat, from ? [{ x: from.x, y: from.y }] : []);
			}
			foePaths.get(seat).push(point);
		}
	}
	if (path.length > 1) board.setPreview(path);
	if (foePaths.size) board.setFoePreview([...foePaths.values()]);
	if (ghosts.length) board.setGhostMines(ghosts);
}

function render() {
	const planning = app.phase === 'plan';
	const firstToLock = app.mode === 'duel' && !app.locked[1 - app.seat];
	renderHud();
	renderSlots(planning);
	renderBuys(planning);
	for (const button of el.cmds.children) {
		const cmd = button.dataset.cmd;
		const pool = app.state.map.rules.cmds || CMD_LIST;
		const open = pool.includes(cmd);
		const banned = app.state.map.rules.banned.includes(cmd);
		button.hidden = !open;
		button.disabled = !planning || banned;
		button.title = banned ? '本图禁用这条指令' : (CMD_TIP[cmd] || '');
	}
	el['clear-slot'].disabled = !planning || !app.plan.commands[app.slot];
	el['budget'].textContent = `剩余能量 ${activeTank().energy - (app.plan.buyShield ? BALANCE.shieldCost : 0) - (app.plan.buyExtra ? BALANCE.extraCost : 0)}`;
	for (const name of ['buy-shield', 'buy-extra']) el[name].dataset.owner = seatName(app.seat);
	el['clear-slot'].disabled = !planning || !app.plan.commands[app.slot];
	el.preview.disabled = !planning;
	el.lock.disabled = !planning;
	el.lock.textContent = planning
		? (firstToLock ? `锁定 · 交给 ${seatName(1 - app.seat)}` : '锁定 · 执行')
		: ({ thinking: '对手在排…', anim: '播放中…', handoff: '等待交接', over: '本局结束', replay: '回放中' })[app.phase] || '锁定 · 执行';
	el.skip.disabled = app.phase !== 'anim';
	el.reset.textContent = app.custom ? '回地图工作台'
		: app.replay ? '退出回放'
			: app.mode === 'level' ? '返回关卡表' : '换一张图';
	el['replay-controls'].hidden = !app.replay;
	el['replay-next'].disabled = app.phase !== 'replay' || !!app.replay?.auto;
	el['replay-toggle'].disabled = app.phase === 'over';
	el['replay-toggle'].textContent = app.replay?.auto ? '暂停连播' : '连续播放';
	document.body.classList.toggle('ct-in-game', app.phase !== 'idle');
	document.body.classList.toggle('ct-in-level', app.mode === 'level');
	renderStatus();
	renderPreview(planning);
}

function putCmd(cmd) {
	if (app.phase !== 'plan' || app.state.map.rules.banned.includes(cmd)) return;
	const pool = app.state.map.rules.cmds || CMD_LIST;
	if (!pool.includes(cmd)) return;
	app.plan.commands[app.slot] = cmd;
	const count = slotCount(app.plan);
	for (let i = 1; i < count; i++) {
		const index = (app.slot + i) % count;
		if (app.plan.commands[index]) continue;
		app.slot = index;
		break;
	}
	render();
	// 手机上点了第一条指令就把指令台带进来，省得玩家自己找锁定按钮
	if (narrowScreen() && app.mode === 'level') {
		el.lock.scrollIntoView({ block: 'nearest', behavior: 'instant' });
	}
}

function clearSlot() {
	if (app.phase !== 'plan') return;
	app.plan.commands[app.slot] = null;
	render();
}

function setReveal(plans) {
	el.reveal.hidden = !plans;
	for (const seat of [0, 1]) {
		const plan = plans?.[seat];
		const labels = plan ? plan.commands.map((cmd) => CMD_LABEL[cmd]) : [];
		if (plan?.buyShield) labels.push('购盾');
		if (plan?.buyExtra) labels.push('购第四步');
		el[`plans-${seatName(seat).toLowerCase()}`].textContent = labels.join(' / ');
	}
}

function logTurn(result, aiFailed = false) {
	const { nextState: state } = result;
	const counts = {};
	const hits = [];
	for (const { ev } of result.steps) {
		for (const e of ev) {
			counts[e.t] = (counts[e.t] || 0) + 1;
			if (e.t === 'HIT') hits.push(e);
		}
	}
	const line = document.createElement('li');
	const round = document.createElement('span');
	round.className = 'ct-log__turn';
	round.textContent = `R${result.resolvedTurn}`;
	const notes = [];
	if (app.mode === 'level') {
		// 关卡里"挨打"和"命中"是两件事，混在一起看不出刚才到底谁掉了血
		const mine = hits.filter((h) => h.seat === 0).length;
		const theirs = hits.length - mine;
		if (theirs) notes.push(`命中 ${theirs}`);
		if (mine) notes.push(`挨打 ${mine}`);
		if (counts.MINE_BOOM) notes.push(`地雷 ${counts.MINE_BOOM}`);
		if (counts.BRACE_SAVE) notes.push(`挡下 ${counts.BRACE_SAVE}`);
	} else {
		if (counts.HIT) notes.push(`受击 ${counts.HIT} 次`);
		if (counts.MINE_BOOM) notes.push(`地雷 ${counts.MINE_BOOM} 次`);
		if (counts.SHIELD_BREAK) notes.push(`破盾 ${counts.SHIELD_BREAK} 次`);
		if (counts.ENERGY_GAIN) notes.push(`充能 ${counts.ENERGY_GAIN} 次`);
	}
	if (aiFailed) notes.push('对手计算失败，按等待结算');
	if (app.mode === 'level') {
		const foes = state.tanks.filter((t) => t.side === 1);
		const alive = foes.filter((t) => t.hp > 0).length;
		if (state.outcome) notes.push(state.outcome.winner === 'win' ? '过关' : '没过');
		line.append(round, `你 ${state.tanks[0].hp} · 敌人剩 ${alive}/${foes.length}${notes.length ? ` · ${notes.join('，')}` : ''}`);
		el.log.prepend(line);
		return;
	}
	if (state.outcome) notes.push(state.outcome.winner === 'draw' ? '平局' : `${seatName(state.outcome.winner)} 获胜`);
	line.append(round, `A ${state.tanks[0].hp} / B ${state.tanks[1].hp}${notes.length ? ` · ${notes.join('，')}` : ''}`);
	el.log.prepend(line);
}

const narrowScreen = () => window.matchMedia('(max-width: 520px)').matches;

/** 手机竖屏一屏放不下棋盘加指令台，开局时把锁定按钮挪进视野，免得玩家先找滚动条 */
function revealPlanner() {
	el.planner.focus({ preventScroll: true });
	if (!narrowScreen()) return;
	// 关卡开局先看局面：滚到棋盘，回合条和目标条都还在视口里
	if (app.mode === 'level') {
		el.board.scrollIntoView({ block: 'start', behavior: 'instant' });
		// 上移一点点没意义，下移 16px 让目标条避开悬浮的「全部工具」按钮
		window.scrollBy(0, -16);
		return;
	}
	// 即时滚动：站点的 scroll-behavior: smooth 在这里会拖两秒，开局时不该等
	el.lock.scrollIntoView({ block: 'nearest', behavior: 'instant' });
}

function startMatch(map, mode = 'match', { lesson = 0, custom = false, focus = true } = {}) {
	interruptMatch();
	Object.assign(app, { mode, lesson, custom, phase: 'plan', state: createMatch(map), replay: null, locked: [null, null] });
	app.seat = mode === 'duel' ? app.state.first : 0;
	app.duelRecord = mode === 'duel' ? recordDuel(app.state) : null;
	resetPlan();
	setReveal(null);
	el.log.replaceChildren();
	el['start-panel'].hidden = true;
	el.goalbar.hidden = true;
	setOverlay();
	board.setState(app.state);
	render();
	// 关卡的敌人是脚本，不需要 Worker 那份推演
	if (mode !== 'level') prepareAi();
	if (focus) revealPlanner();
}

function startTutorial(index) {
	startMatch(TUTORIALS[index].map, 'tutorial', { lesson: index });
}

/* ---------------- 战役 ---------------- */

function goalText(level) {
	const goal = level.goal || {};
	if (goal.type === 'reach') return '走到出口';
	if (goal.type === 'destroy') return '打掉指定目标';
	if (goal.type === 'survive') return '撑到指定回合';
	return '清掉所有敌人';
}

function startLevel(index) {
	const at = Math.max(0, Math.min(index, LEVELS.length - 1));
	const level = LEVELS[at];
	interruptMatch();
	Object.assign(app, {
		mode: 'level',
		levelIndex: at,
		custom: false,
		lesson: 0,
		phase: 'plan',
		state: createMatch(level.map, level),
		replay: null,
		locked: [null, null],
		seat: 0,
	});
	resetPlan();
	setReveal(null);
	el.log.replaceChildren();
	el['start-panel'].hidden = true;
	el.campaign.hidden = true;
	el.goalbar.hidden = false;
	el.goalbar.textContent = `第 ${level.id} 关 · ${level.name} — 目标：${goalText(level)}，最多 ${level.map.rules.turnLimit} 回合`;
	setOverlay();
	board.setState(app.state);
	render();
	revealPlanner();
}

function renderCampaign() {
	el['campaign-list'].replaceChildren();
	el['campaign-cleared'].textContent = prefs.cleared;
	for (const [i, level] of LEVELS.entries()) {
		// 不设门槛：二十关随时可以挑，已通关的标一下
		const locked = false;
		const done = i < prefs.cleared;
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'ct-lv';
		button.dataset.index = i;
		button.disabled = locked;
		button.classList.toggle('is-done', done);
		button.classList.toggle('is-locked', locked);
		const n = document.createElement('span');
		n.className = 'ct-lv__n';
		n.textContent = level.id;
		const t = document.createElement('span');
		t.className = 'ct-lv__t';
		t.textContent = level.name;
		const s = document.createElement('span');
		s.className = 'ct-lv__s';
		s.textContent = locked ? '未解锁' : done ? '已通关' : goalText(level);
		button.append(n, t, s);
		el['campaign-list'].append(button);
	}
}

function openCampaign() {
	interruptMatch();
	app.phase = 'idle';
	app.mode = 'campaign';
	renderCampaign();
	el['start-panel'].hidden = true;
	el.campaign.hidden = false;
	el.goalbar.hidden = true;
	setOverlay(el.campaign);
	document.body.classList.remove('ct-in-game');
}

function showModal(title, body, again, swap, replay = false) {
	el['modal-title'].textContent = title;
	el['modal-body'].textContent = body;
	el['modal-again'].textContent = again;
	el['modal-again'].hidden = false;
	el['modal-swap'].textContent = swap;
	el['modal-replay'].hidden = !replay;
	setOverlay(el.modal);
}

/** 关卡的结算面板：赢了给"下一关"，输了给"再来一次" */
function showLevelModal(title, body, kind) {
	const hasNext = app.levelIndex + 1 < LEVELS.length;
	el['modal-title'].textContent = title;
	el['modal-body'].textContent = body;
	el['modal-replay'].hidden = true;
	el['modal-again'].hidden = false;
	if (kind === 'win') {
		el['modal-again'].textContent = hasNext ? '下一关' : '从头再打';
		el['modal-swap'].textContent = '返回关卡表';
	} else if (kind === 'all') {
		el['modal-again'].textContent = '再打一遍';
		el['modal-swap'].textContent = '返回关卡表';
	} else {
		el['modal-again'].textContent = '再来一次';
		el['modal-swap'].textContent = '返回关卡表';
	}
	setOverlay(el.modal);
}

function showOutcome() {
	const { winner, reason } = app.state.outcome;
	let title = '打平';
	if (winner !== 'draw') title = app.mode === 'match' ? (winner === 0 ? '你赢了' : '你输了') : `${seatName(winner)} 获胜`;
	if (app.replay) title = `回放结束 · ${title}`;
	const [a, b] = app.state.tanks;
	const reasonText = reason === 'turnLimit' ? '达到回合上限，按剩余血量判定。' : winner === 'draw' ? '双方在同一步出局。' : '一方血量归零。';
	showModal(title, `A ${a.hp} / B ${b.hp}。${reasonText}`,
		app.replay ? '再次播放' : '再来一局', app.custom ? '回地图工作台' : '返回选图', app.mode === 'duel');
}

function finishTurn(result, aiFailed) {
	app.state = result.nextState;
	resetPlan();
	logTurn(result, aiFailed);

	if (app.mode === 'level') {
		const level = LEVELS[app.levelIndex];
		const outcome = app.state.outcome;
		if (outcome) {
			app.phase = 'over';
			render();
			if (outcome.winner === 'win') {
				if (app.levelIndex + 1 > prefs.cleared) {
					prefs.cleared = Math.min(app.levelIndex + 1, LEVELS.length);
					saveLocal(prefsKey, prefs);
				}
				const last = app.levelIndex + 1 >= LEVELS.length;
				const me = playerUnit(app.state);
				const body = `用了 ${result.resolvedTurn} 回合，剩 ${me ? me.hp : 0} 点血。`
					+ (last ? '二十关打完了。' : `下一关：${LEVELS[app.levelIndex + 1].name}。`);
				showLevelModal(last ? '全部通关' : `第 ${level.id} 关 · 过了`, body, last ? 'all' : 'win');
			} else {
				const why = outcome.reason === 'turnLimit' ? '回合用完了，目标没达成。' : '你的坦克出局了。';
				showLevelModal(`第 ${level.id} 关 · 没过`, `${why}目标：${level.brief}`, 'lose');
			}
			return;
		}
		app.phase = 'plan';
		render();
		return;
	}

	if (app.mode === 'tutorial') {
		const tutorial = TUTORIALS[app.lesson];
		const events = result.steps.flatMap(({ ev }) => ev);
		const playerDied = app.state.tanks[0].hp <= 0;
		const success = !playerDied && (tutorial.id === 'aim'
			? events.some((event) => event.t === 'HIT' && event.seat === 1)
			: tutorial.id === 'crate'
				? events.some((event) => event.t === 'CRATE_REMOVED') && events.some((event) => event.t === 'HIT' && event.seat === 1)
				: events.some((event) => event.t === 'MINE_BOOM' && event.cause === 'laser' && events.some((hit) => hit.t === 'HIT' && hit.seat === 1)) && app.state.tanks[1].hp === 0);
		if (success) {
			app.phase = 'over';
			prefs.lessons = Math.max(prefs.lessons, app.lesson + 1);
			saveLocal(prefsKey, prefs);
			const last = app.lesson + 1 === TUTORIALS.length;
			render();
			showModal(last ? '三招都学会了' : '过了', last ? '去选一张图，试试刚学会的动作。' : '接着练下一招。',
				last ? '去打一局' : '下一招', last ? '从头再练' : '退出教学');
			return;
		}
		if (app.state.outcome || app.state.turn > tutorial.map.rules.turnLimit) {
			startMatch(tutorial.map, 'tutorial', { lesson: app.lesson, focus: false });
			toast(playerDied ? '坦克已出局，本关已重新开始。' : '还没完成目标，本关已重新开始。');
			return;
		}
	}

	if (app.state.outcome) {
		app.phase = 'over';
		if (app.duelRecord) {
			app.lastReplay = app.duelRecord;
			saveLocal(replayKey, app.lastReplay);
		}
		render();
		showOutcome();
		return;
	}
	app.phase = 'plan';
	app.seat = app.mode === 'duel' ? app.state.first : 0;
	app.locked = [null, null];
	render();
	prepareAi();
}

function playResult(result, onDone) {
	clearTimeout(toastTimer);
	const id = app.matchId;
	app.phase = 'anim';
	render();
	board.play(result.steps, {
		speed: prefs.fast ? 2 : 1,
		onStep: (frame) => {
			app.state = { ...app.state, ...frame };
			board.setState(app.state);
			renderHud();
		},
		onDone: () => {
			if (id !== app.matchId || app.phase !== 'anim') return;
			app.state = result.nextState;
			board.setState(app.state);
			onDone();
		},
	});
}

async function lockIn(event) {
	if (app.phase !== 'plan' || app.state.outcome || app.mode === 'replay') return;
	if (event?.key === 'Enter' && !el.planner.contains(document.activeElement) && document.activeElement !== el.lock) return;
	const { seat, state, matchId } = app;
	if (event?.type === 'keydown' && !el.planner.contains(document.activeElement)) return;
	if (app.mode === 'duel' && app.locked[seat]) return;
	const choice = normalizePlan(state, seat, currentPlan());
	if (!choice.ok) return toast(choice.error);
	if (app.mode === 'duel') {
		app.locked[seat] = choice.plan;
		if (!app.locked[1 - seat]) {
			app.seat = 1 - seat;
			resetPlan();
			app.phase = 'handoff';
			setReveal(null);
			el['handoff-turn'].textContent = state.turn;
			el['handoff-title'].textContent = `把设备交给 ${seatName(app.seat)}`;
			el['handoff-go'].textContent = `我是 ${seatName(app.seat)}，开始编排`;
			render();
			setOverlay(el.handoff);
			return;
		}
		const plans = app.locked.slice();
		const result = resolveTurn(state, plans);
		app.duelRecord.rounds.push(structuredClone(plans));
		resetPlan();
		setReveal(plans);
		playResult(result, () => finishTurn(result, false));
		return;
	}

	app.phase = 'thinking';
	render();
	// 关卡：玩家出这一份，敌人走它们自己的脚本，同一套引擎一起结算
	if (app.mode === 'level') {
		const plans = state.tanks.map((t, i) => (i === seat ? choice.plan : enemyPlan(state, i)));
		const result = resolveTurn(state, plans);
		setReveal(null);
		playResult(result, () => finishTurn(result, false));
		return;
	}
	const raw = app.mode === 'tutorial' ? waitPlan : await aiReply;
	if (app.matchId !== matchId || app.state !== state || app.phase !== 'thinking') return;
	const ai = raw ? normalizePlan(state, 1, raw) : null;
	const result = resolveTurn(state, [choice.plan, ai?.ok ? ai.plan : waitPlan]);
	playResult(result, () => finishTurn(result, !ai?.ok));
}

function scheduleReplay() {
	if (app.replay?.auto && app.phase === 'replay') {
		clearTimeout(replayTimer);
		replayTimer = setTimeout(playReplayTurn, 420);
	}
}

function playReplayTurn() {
	if (app.phase !== 'replay') return;
	const replay = app.replay;
	const { plans, result } = replay.rounds[replay.index];
	setReveal(plans);
	playResult(result, () => {
		app.state = result.nextState;
		logTurn(result);
		replay.index += 1;
		app.phase = app.state.outcome ? 'over' : 'replay';
		render();
		if (app.state.outcome) showOutcome();
		else scheduleReplay();
	});
}

function startReplay(record) {
	let replay;
	try { replay = readReplay(record); } catch (error) {
		if (!el.modal.hidden) el['modal-body'].textContent = error.message;
		else toast(error.message);
		return;
	}
	interruptMatch();
	Object.assign(app, { phase: 'replay', mode: 'replay', state: replay.initial, seat: 0,
		custom: false, replay: { ...replay, record, index: 0, auto: true } });
	resetPlan();
	setReveal(null);
	el.log.replaceChildren();
	el['start-panel'].hidden = true;
	setOverlay();
	board.setState(app.state);
	render();
	el['replay-toggle'].focus({ preventScroll: true });
	scheduleReplay();
}

function updatePickers() {
	for (const button of el['map-pick'].children) {
		const on = Number(button.dataset.index) === app.mapIndex;
		button.classList.toggle('is-on', on);
		button.setAttribute('aria-pressed', on);
	}
	for (const input of el.levels.querySelectorAll('input')) {
		input.checked = input.value === prefs.level;
		input.parentElement.classList.toggle('is-on', input.checked);
	}
	el.tutorial.textContent = prefs.lessons === TUTORIALS.length ? '重练三招' : prefs.lessons ? '继续教学' : '先学三招';
	el['last-replay'].hidden = !app.lastReplay;
}

function openStartPanel(focus = true) {
	interruptMatch();
	Object.assign(app, { phase: 'idle', mode: 'match', seat: 0, custom: false,
		state: createMatch(MAPS[app.mapIndex]), replay: null, locked: [null, null], duelRecord: null });
	resetPlan();
	setReveal(null);
	el.log.replaceChildren();
	el.campaign.hidden = true;
	el.goalbar.hidden = true;
	setOverlay();
	el['start-panel'].hidden = false;
	updatePickers();
	board.setState(app.state);
	render();
	if (focus) el['start-go'].focus({ preventScroll: true });
}

function openLab(fromLink = false) {
	if (!fromLink && location.hash.startsWith('#m=')) history.replaceState(null, '', location.pathname + location.search);
	if (fromLink && !lab.fromLocation()) return;
	interruptMatch();
	app.phase = 'idle';
	app.locked = [null, null];
	resetPlan();
	setReveal(null);
	if (!fromLink) lab.open();
	el['start-panel'].hidden = true;
	setOverlay(el.lab);
	render();
}

function exitMatch() {
	if (app.custom) openLab();
	else if (app.mode === 'level') openCampaign();
	else openStartPanel();
}

for (const cmd of CMD_ALL) {
	const button = document.createElement('button');
	button.type = 'button';
	button.className = `ct-cmd ct-cmd--${cmd.toLowerCase()}`;
	button.dataset.cmd = cmd;
	button.title = CMD_TIP[cmd] || '';
	button.innerHTML = `<span class="ct-cmd__g" aria-hidden="true">${CMD_GLYPH[cmd]}</span><span class="ct-cmd__t">${CMD_LABEL[cmd]}</span>`;
	el.cmds.append(button);
}
for (const [index, map] of MAPS.entries()) {
	const button = document.createElement('button');
	button.type = 'button';
	button.className = 'ct-map';
	button.dataset.index = index;
	button.textContent = map.name;
	el['map-pick'].append(button);
}
for (const id of AI_LEVELS) {
	const label = document.createElement('label');
	label.className = 'ct-level';
	label.innerHTML = `<input class="ct-sr-only" type="radio" name="ct-level" value="${id}"><span class="ct-level__t">${AI_LABEL[id]}</span><span class="ct-level__d">${AI_BLURB[id]}</span>`;
	el.levels.append(label);
}

el.cmds.addEventListener('click', (event) => {
	const button = event.target.closest('[data-cmd]');
	if (button) putCmd(button.dataset.cmd);
});
el.slots.addEventListener('click', (event) => {
	const button = event.target.closest('[data-slot]');
	if (!button || app.phase !== 'plan') return;
	app.slot = Number(button.dataset.slot);
	render();
	button.focus({ preventScroll: true });
});
el['clear-slot'].addEventListener('click', clearSlot);
el['buy-shield'].addEventListener('click', () => {
	if (app.phase !== 'plan') return;
	app.plan.buyShield = !app.plan.buyShield;
	render();
});
el['buy-extra'].addEventListener('click', () => {
	if (app.phase !== 'plan') return;
	app.plan.buyExtra = !app.plan.buyExtra;
	if (app.plan.buyExtra) {
		app.plan.commands.push(null);
		if (app.plan.commands.slice(0, 3).every(Boolean)) app.slot = 3;
	} else {
		const discarded = app.plan.commands.pop();
		app.slot = Math.min(app.slot, 2);
		render();
		if (discarded) toast('已取消第四步，该槽的指令已清除。');
		return;
	}
	render();
});
el.planner.addEventListener('keydown', (event) => {
	if (app.phase !== 'plan' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.isComposing) return;
	if (event.target.closest('button, input, select, textarea, [contenteditable]')) return;
	if (/^[1-9]$/.test(event.key)) {
		const pool = app.state.map.rules.cmds || CMD_LIST;
		const cmd = pool[Number(event.key) - 1];
		if (!cmd) return;
		event.preventDefault();
		putCmd(cmd);
	} else if (event.key === 'Backspace' || event.key === 'Delete') {
		event.preventDefault();
		clearSlot();
	}
});
el.lock.addEventListener('click', lockIn);
el.planner.addEventListener('keydown', (event) => {
	if (event.key !== 'Enter' || !el.planner.contains(document.activeElement) || document.activeElement.closest('button')) return;
	event.preventDefault();
	lockIn(event);
});
el.planner.addEventListener('click', (event) => {
	if (event.target === el.planner) el.planner.focus({ preventScroll: true });
});
el.reset.addEventListener('click', exitMatch);
el.skip.addEventListener('click', () => board.skip());
el.preview.checked = prefs.preview;
el.preview.addEventListener('change', () => {
	prefs.preview = el.preview.checked;
	saveLocal(prefsKey, prefs);
	renderPreview(app.phase === 'plan');
});
el.speed.checked = prefs.fast;
el.speed.addEventListener('change', () => {
	prefs.fast = el.speed.checked;
	saveLocal(prefsKey, prefs);
	board.setSpeed(prefs.fast ? 2 : 1);
});

el['map-pick'].addEventListener('click', (event) => {
	const button = event.target.closest('[data-index]');
	if (!button || app.phase !== 'idle') return;
	app.mapIndex = Number(button.dataset.index);
	app.state = createMatch(MAPS[app.mapIndex]);
	updatePickers();
	board.setState(app.state);
	render();
});
el.levels.addEventListener('change', (event) => {
	prefs.level = event.target.value;
	saveLocal(prefsKey, prefs);
	updatePickers();
});
el['start-go'].addEventListener('click', () => startMatch(MAPS[app.mapIndex]));
el.duel.addEventListener('click', () => startMatch(MAPS[app.mapIndex], 'duel'));
el.tutorial.addEventListener('click', () => startTutorial(prefs.lessons % TUTORIALS.length));
el['campaign-open'].addEventListener('click', openCampaign);
el['campaign-close'].addEventListener('click', () => openStartPanel());
el['campaign-list'].addEventListener('click', (event) => {
	const button = event.target.closest('[data-index]');
	if (!button || button.disabled) return;
	startLevel(Number(button.dataset.index));
});
el['lab-open'].addEventListener('click', () => openLab());
el['last-replay'].addEventListener('click', () => startReplay(app.lastReplay));
el['handoff-go'].addEventListener('click', () => {
	if (app.phase !== 'handoff') return;
	app.phase = 'plan';
	setOverlay();
	render();
	revealPlanner();
});
el['modal-again'].addEventListener('click', () => {
	if (app.replay) return startReplay(app.replay.record);
	if (app.mode === 'level') {
		const won = app.state?.outcome?.winner === 'win';
		const next = won ? app.levelIndex + 1 : app.levelIndex;
		startLevel(next >= LEVELS.length ? 0 : next);
		return;
	}
	if (app.mode === 'tutorial') {
		const next = app.lesson + 1;
		if (next < TUTORIALS.length) startTutorial(next);
		else openStartPanel();
		return;
	}
	startMatch(app.state.map, app.mode, { custom: app.custom });
});
el['modal-swap'].addEventListener('click', () => {
	setOverlay();
	if (app.mode === 'level') openCampaign();
	else if (app.mode === 'tutorial' && app.lesson + 1 === TUTORIALS.length) startTutorial(0);
	else exitMatch();
});
el['modal-replay'].addEventListener('click', () => startReplay(app.lastReplay));
el['replay-next'].addEventListener('click', playReplayTurn);
el['replay-toggle'].addEventListener('click', () => {
	if (!app.replay || app.phase === 'anim') return;
	app.replay.auto = !app.replay.auto;
	clearTimeout(replayTimer);
	render();
	scheduleReplay();
});

openStartPanel(false);
openLab(true);
window.addEventListener('hashchange', () => {
	if (location.hash.startsWith('#m=')) openLab(true);
	else if (app.mode === 'match' && app.custom) openStartPanel(false);
});
window.addEventListener('pagehide', () => {
	board.stop();
	pendingAi?.(null, true);
	worker?.terminate();
	worker = null;
});
