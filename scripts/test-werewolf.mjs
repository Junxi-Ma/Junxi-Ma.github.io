import assert from "node:assert/strict";
import test from "node:test";
import {
  MIN_PLAYERS,
  ROLE_DEFS,
  VOTE_ABSTAIN,
  VOTE_ABSENT,
  applyLayout,
  assignRoles,
  buildAutoTemplate,
  buildTemplate,
  cloneGame,
  computeVoteTally,
  confirmRound,
  createGame,
  createRound,
  getBuiltinTemplates,
  getRolePreset,
  hasVoteData,
  normalizeState,
  outcomeText,
  roleCountTotal,
  roundIsComplete,
  validateSetup,
  validateTemplateConfig,
} from "../public/tools/werewolf/engine.js";

test("内置桌型：经典长桌严格对应下端 1 号、两侧各 5 座、上端 12 号", () => {
	const builtins = getBuiltinTemplates();
	const long12 = builtins.find((item) => item.id === "preset-long-12");
	assert.ok(long12);
	assert.equal(long12.seats.length, 12);
	assert.deepEqual(long12.config, { left: 5, right: 5, bottom: true, top: true });

	const byNo = new Map(long12.seats.map((seat) => [seat.n, seat]));
	assert.equal(byNo.get(1).zone, "bottom");
	assert.equal(byNo.get(1).x, 360);
	assert.ok(byNo.get(1).y > byNo.get(2).y);
	for (let n = 2; n <= 6; n += 1) {
		assert.equal(byNo.get(n).zone, "left");
		assert.ok(byNo.get(n).x < 360);
		if (n > 2) assert.ok(byNo.get(n - 1).y > byNo.get(n).y);
	}
	for (let n = 7; n <= 11; n += 1) {
		assert.equal(byNo.get(n).zone, "right");
		assert.ok(byNo.get(n).x > 360);
		if (n > 7) assert.ok(byNo.get(n - 1).y > byNo.get(n).y);
	}
	assert.equal(byNo.get(12).zone, "top");
	assert.equal(byNo.get(12).x, 360);
	assert.ok(byNo.get(12).y < byNo.get(11).y);
});

test("内置圆桌、方桌、双排桌和无端长桌的座位编号完整且不重复", () => {
	const builtins = getBuiltinTemplates();
	for (const template of builtins) {
		assert.equal(new Set(template.seats.map((seat) => seat.n)).size, template.seats.length);
		assert.deepEqual(
			template.seats.map((seat) => seat.n),
			Array.from({ length: template.seats.length }, (_, index) => index + 1),
		);
	}
	const round = builtins.find((item) => item.id === "preset-round-10");
	assert.equal(round.seats[0].y, 430);
	assert.equal(round.seats[5].y, 50);

	const square = builtins.find((item) => item.id === "preset-square-8");
	assert.equal(square.seats[0].y, 420);
	assert.ok(square.seats[0].x < 360);
	assert.ok(square.seats[1].x > 360);
	assert.ok(square.seats[2].y > square.seats[3].y);
});

test("自定义桌型校验与自动桌型覆盖 4–18 人", () => {
	assert.equal(validateTemplateConfig("long", { left: 1, right: 0, bottom: false, top: false }).ok, false);
	assert.equal(validateTemplateConfig("long", { left: 9, right: 9, bottom: true, top: true }).seatCount, 12);
	assert.equal(validateTemplateConfig("square", { eachSide: 3 }).seatCount, 12);
	assert.equal(validateTemplateConfig("rows", { rows: 3, cols: 6 }).seatCount, 18);

	for (let count = MIN_PLAYERS; count <= 18; count += 1) {
		const auto = buildAutoTemplate(count);
		assert.equal(auto.seats.length, count);
		assert.equal(auto.seats.at(-1).n, count);
	}
	const custom = buildTemplate("rows", { rows: 2, cols: 5 }, "宿舍双排", "tpl-test");
	assert.equal(custom.seats.length, 10);
	assert.equal(custom.seats[0].x, 160);
	assert.equal(custom.seats[9].x, 560);
});

test("4–18 人的默认身份模板数量始终等于人数", () => {
	for (let count = MIN_PLAYERS; count <= 18; count += 1) {
		const preset = getRolePreset(count);
		const total = ROLE_DEFS.reduce((sum, role) => sum + (preset[role.id] || 0), 0);
		assert.equal(total, count, `${count} 人模板数量不匹配`);
	}
});

test("4–18 人的自动桌型座位卡片互不重叠", () => {
	for (let count = MIN_PLAYERS; count <= 18; count += 1) {
		const template = buildAutoTemplate(count);
		const dense = template.shape === "round" && template.seats.length >= 14;
		const cardWidth = dense ? 72 : 92;
		const cardHeight = dense ? 42 : 54;
		for (let i = 0; i < template.seats.length; i += 1) {
			for (let j = i + 1; j < template.seats.length; j += 1) {
				const a = template.seats[i];
				const b = template.seats[j];
				const overlaps =
					Math.abs(a.x - b.x) < cardWidth && Math.abs(a.y - b.y) < cardHeight;
				assert.equal(
					overlaps,
					false,
					`${count} 人自动桌型的 ${a.n} 号与 ${b.n} 号座位重叠`,
				);
			}
		}
	}
});

test("随机分配身份后每人一张身份牌，且数量与配置一致", () => {
	const game = createGame(1_700_000_000_000);
	assert.equal(game.players.length, 12);
	assert.equal(roleCountTotal(game.roleConfig), 12);
	game.players.forEach((player, index) => {
		player.name = `玩家${index + 1}`;
	});
	assert.equal(validateSetup(game).ok, true);

	assignRoles(game, () => 0, 1_700_000_000_100);
	assert.equal(Object.keys(game.assignments).length, 12);
	const assigned = new Map();
	for (const roleId of Object.values(game.assignments)) {
		assigned.set(roleId, (assigned.get(roleId) || 0) + 1);
	}
	for (const role of game.roleConfig) {
		assert.equal(assigned.get(role.id) || 0, role.count);
	}
	assert.equal(normalizeState({ current: game }).current.assignments && true, true);
});

test("同人数换桌型保留名单、身份和投票；人数变化则按座位保留姓名并清空进度", () => {
	const game = createGame(1_700_000_000_000);
	game.players.forEach((player, index) => {
		player.name = `玩家${index + 1}`;
	});
	assignRoles(game, () => 0);
	const originalAssignments = { ...game.assignments };
	const rows12 = getBuiltinTemplates().find((item) => item.id === "preset-rows-12");
	applyLayout(game, rows12);
	assert.deepEqual(game.assignments, originalAssignments);
	assert.equal(game.players[0].name, "玩家1");

	applyLayout(game, buildAutoTemplate(10));
	assert.equal(game.assignments, null);
	assert.equal(game.rounds.length, 0);
	assert.equal(game.players.length, 10);
	assert.equal(game.players[0].name, "玩家1");
	assert.equal(game.players[9].name, "玩家10");
	assert.equal(roleCountTotal(game.roleConfig), 10);
});

test("投票统计能识别最高票、平票、弃票、不参与和未记录", () => {
	const game = createGame(1_700_000_000_000);
	game.players.forEach((player, index) => {
		player.name = `玩家${index + 1}`;
	});
	assignRoles(game, () => 0);
	const round = createRound(game);
	const [p1, p2, p3, p4, p5, p6] = game.players;
	round.votes[p1.id] = p3.id;
	round.votes[p2.id] = p3.id;
	round.votes[p3.id] = p4.id;
	round.votes[p4.id] = p5.id;
	round.votes[p5.id] = VOTE_ABSTAIN;
	round.votes[p6.id] = VOTE_ABSENT;

	let tally = computeVoteTally(game, round);
	assert.equal(tally.ranked[0].playerId, p3.id);
	assert.equal(tally.ranked[0].count, 2);
	assert.equal(tally.outcome.type, "single");
	assert.match(outcomeText(tally), /玩家3/);
	assert.equal(tally.abstain, 1);
	assert.equal(tally.absent, 1);
	assert.equal(tally.unrecorded, 6);
	assert.equal(roundIsComplete(game, round), false);

	for (const player of game.players.slice(6)) round.votes[player.id] = VOTE_ABSTAIN;
	assert.equal(roundIsComplete(game, round), true);
	const confirmed = confirmRound(game, round.id, 1_700_000_000_200);
	assert.equal(confirmed.ok, true);
	assert.equal(round.confirmed, true);

	const tieRound = createRound(game);
	for (const player of game.players) tieRound.votes[player.id] = VOTE_ABSTAIN;
	tieRound.votes[p1.id] = p3.id;
	tieRound.votes[p2.id] = p4.id;
	tally = computeVoteTally(game, tieRound);
	assert.equal(tally.outcome.type, "tie");
	assert.deepEqual(tally.outcome.players.map((player) => player.playerId).sort(), [p3.id, p4.id].sort());
});

test("克隆与备份归一化保留归档、自定义模板和投票", () => {
	const game = createGame(1_700_000_000_000);
	game.players.forEach((player, index) => {
		player.name = `玩家${index + 1}`;
	});
	assignRoles(game, () => 0);
	const round = createRound(game);
	round.votes[game.players[0].id] = game.players[1].id;
	round.note = "测试备注";
	const cloned = cloneGame(game);
	assert.notEqual(cloned, game);
	assert.equal(cloned.rounds[0].votes[cloned.players[0].id], cloned.players[1].id);
	assert.equal(cloned.rounds[0].note, "测试备注");

	const template = buildTemplate("round", { count: 9 }, "九人圆桌", "tpl-round-9");
	const normalized = normalizeState({
		app: "werewolf-record-backup",
		version: 1,
		data: {
			current: cloned,
			archives: [{ id: "arc-1", archivedAt: 1_700_000_100_000, game: cloned }],
			customTemplates: [template],
		},
	});
	assert.equal(normalized.archives.length, 1);
	assert.equal(normalized.customTemplates[0].name, "九人圆桌");
	assert.equal(normalized.current.rounds[0].note, "测试备注");
	assert.equal(normalized.archives[0].game.assignments && true, true);
});

test("已发牌但尚未创建投票轮时也视为存在需要确认的进度", () => {
	const game = createGame(1_700_000_000_000);
	game.players.forEach((player, index) => {
		player.name = `玩家${index + 1}`;
	});
	assert.equal(hasVoteData(game), false);
	assignRoles(game, () => 0);
	assert.equal(game.rounds.length, 0);
	assert.equal(hasVoteData(game), true);
});
