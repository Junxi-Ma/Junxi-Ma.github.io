import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
	IMPORT_TEMPLATES,
	mergeAnswerSheet,
	normalizeBank,
	parseCsvQuestions,
	parseHtmlQuestions,
	parseJsonQuestions,
	parseTextQuestions,
	stringifyQuestionsTxt,
} from "../public/branches/zhiwen-quiz/js/parser.js";
import {
	applyBankPayload,
	extractBankPayload,
	markHistoryReset,
	markProgressReset,
	mergeBankPayload,
} from "../public/branches/zhiwen-quiz/js/sync-core.js";
import {
	ensureSeedBanks,
	restoreSeedBank,
} from "../public/branches/zhiwen-quiz/js/store.js";

import { blankMatches, gradeWritten, shuffledKeys, displayOptions } from "../public/branches/zhiwen-quiz/js/study.js";

const branchRoot = path.resolve("public/branches/zhiwen-quiz");

const standard = parseTextQuestions(IMPORT_TEMPLATES.standard);
assert.deepEqual(
	standard.questions.map((question) => question.type),
	["single", "multiple", "blank", "judge", "short", "essay"],
);
assert.deepEqual(standard.questions[1].answerKeys, ["A", "B", "C"]);
assert.equal(standard.warnings.length, 0);
const choice = standard.questions[0];
const originalOptions = structuredClone(choice.options);
for (const random of [0, 0.5, 0.999]) {
	const keys = shuffledKeys(choice.options, () => random);
	assert.notDeepEqual(keys, ["A", "B", "C", "D"]);
	const shown = displayOptions(choice, keys);
	assert.deepEqual(shown.map((o) => o.label), ["A", "B", "C", "D"]);
	assert.equal(shown.find((o) => o.key === "B").text, originalOptions[1].text);
	assert.deepEqual(choice.options, originalOptions);
}
assert.equal(gradeWritten(standard.questions[4], "我会安排计划，然后回顾。").score, 100);
assert.equal(gradeWritten(standard.questions[4], "复盘").correct, false);
const rubric = { keywords: [[["甲"], ["乙"], ["丙"], ["丁"], ["戊"]]] };
assert.equal(gradeWritten(rubric, "甲乙丙丁").correct, true);
assert.equal(gradeWritten(rubric, "甲乙丙").correct, false);
assert.equal(gradeWritten({ answerText: "1.5" }, "15").correct, false);
assert.equal(blankMatches("不是工人阶级", { accepted: ["工人阶级"] }), false);
assert.equal(blankMatches("中国工人阶级。", { accepted: ["工人阶级", "中国工人阶级"] }), true);

const compact = parseTextQuestions(IMPORT_TEMPLATES.compact);
assert.equal(compact.questions.length, 4);
assert.deepEqual(compact.questions[2].blanks[0].accepted, ["实现共产主义"]);

const subjective = parseTextQuestions(IMPORT_TEMPLATES.subjective);
assert.deepEqual(
	subjective.questions.map((question) => question.type),
	["short", "essay"],
);
assert.match(subjective.questions[1].answerText, /\n/);

const csv = parseCsvQuestions(IMPORT_TEMPLATES.csv);
assert.equal(csv.questions.length, 4);
assert.equal(csv.questions[2].type, "judge");
assert.deepEqual(csv.questions[2].answerKeys, ["A"]);
assert.equal(csv.questions[3].type, "blank");

const json = parseJsonQuestions(IMPORT_TEMPLATES.json);
assert.equal(json.questions.length, 2);
assert.equal(json.questions[1].blanks.length, 2);

const html = parseHtmlQuestions(IMPORT_TEMPLATES.html, { fileName: "demo.html" });
assert.equal(html.questions.length, 3);
assert.equal(html.questions[1].type, "multiple");
assert.equal(html.profile.strategy, "embedded-json");

const legacyHtml = `<!doctype html><html><head><title>脚本题库 · 测试</title></head><body><script>
const DB=[
  {"id":0,"t":"f","p":[1],"num":1,"raw":1,"q":"中国共产党是＿的先锋队。","a":["工人阶级"],"note":"别名"},
  {"id":1,"t":"c","p":[1],"num":2,"raw":2,"q":"选择正确项","a":"B","opts":["甲","乙","丙"]},
  {"id":2,"t":"j","p":[2],"num":1,"raw":3,"q":"判断语句","a":"A","opts":["正确","错误"]},
  {"id":3,"t":"s","p":[2],"num":2,"raw":4,"q":"简答题","a":["要点一","要点二"],"keys":[[["甲","要点一"]],[["乙","要点二"]]]}
];
const aliases={1:[['中国工人阶级']]};
</script></body></html>`;
const legacy = parseHtmlQuestions(legacyHtml, { fileName: "legacy.html" });
assert.equal(legacy.questions.length, 4);
assert.equal(gradeWritten(legacy.questions[3], "甲乙").score, 100);
assert.deepEqual(
	legacy.questions.map((question) => question.type),
	["blank", "single", "judge", "short"],
);
assert.deepEqual(legacy.questions[0].blanks[0].accepted, ["工人阶级", "中国工人阶级"]);
assert.deepEqual(legacy.questions[1].answerKeys, ["B"]);
assert.deepEqual(legacy.questions[0].sources, ["原卷文字版"]);
assert.deepEqual(legacy.questions[1].sources, ["原卷文字版"]);

const structuredMilitaryHtml = `<!doctype html><html><head><title>军事地形学 · 测试</title></head><body>
<script id="bank-data" type="application/json">${JSON.stringify({
	meta: { title: "军事地形学 · 测试" },
	units: [{ no: 3, label: "三、坐标网及其应用" }],
	questions: [
		{
			id: 1,
			unit_no: 3,
			unit: "3",
			category: "3",
			stem: "坐标网测试题",
			options: [
				["A", "正确选项"],
				["B", "干扰选项"],
			],
			answer: "A",
			sources: ["2022-2023 A卷", "平台"],
		},
	],
})}</script></body></html>`;
const structuredMilitary = parseHtmlQuestions(structuredMilitaryHtml, {
	fileName: "military.html",
});
assert.equal(structuredMilitary.questions.length, 1);
assert.equal(structuredMilitary.questions[0].category, "三、坐标网及其应用");
assert.equal(structuredMilitary.questions[0].categoryNo, 3);
assert.deepEqual(structuredMilitary.questions[0].sources, ["平台题库", "2022—2023 A卷"]);

const dualBase = parseTextQuestions(IMPORT_TEMPLATES.dualQuestions);
const dualMerged = mergeAnswerSheet(dualBase.questions, IMPORT_TEMPLATES.dualAnswers);
assert.equal(dualMerged.questions.length, 3);
assert.deepEqual(dualMerged.questions[1].answerKeys, ["A", "B", "C"]);
assert.equal(dualMerged.questions[2].answerText, "民主集中制");

const party = normalizeBank(
	JSON.parse(fs.readFileSync(path.join(branchRoot, "data/party-exam.json"), "utf8")),
);
const military = normalizeBank(
	JSON.parse(fs.readFileSync(path.join(branchRoot, "data/military-topography.json"), "utf8")),
);

assert.equal(party.questions.length, 121);
assert.equal(military.questions.length, 1192);
assert.equal(military.papers.length, 5);
assert.equal(military.questions.filter((question) => question.media.length).length, 21);
assert.ok(
	party.questions.every(
		(question) =>
			question.category === "党课培训试题库" &&
			JSON.stringify(question.sources) === JSON.stringify(["原卷文字版"]),
	),
);
assert.equal(new Set(military.questions.map((question) => question.category)).size, 14);
assert.equal(
	military.questions.filter((question) => /^\d+$/.test(question.category)).length,
	0,
);
assert.ok(military.questions.every((question) => Number.isInteger(question.categoryNo)));
assert.deepEqual(military.questions[0].sources, ["辅导书", "刷题版"]);
const rawMilitarySourceLabels = new Set([
	"平台",
	"MOOC",
	"王奇胜题库",
	"王奇胜题库系统",
	"2020-2021 A卷",
	"2022-2023 A卷",
	"2022-2023 B卷",
	"2023-2024 A卷",
	"2023-2024 B卷",
]);
assert.ok(
	military.questions.every((question) =>
		question.sources.every((source) => !rawMilitarySourceLabels.has(source)),
	),
);
const manifest = JSON.parse(
	fs.readFileSync(path.join(branchRoot, "data/banks-index.json"), "utf8"),
);
assert.equal(manifest.version, 3);

for (const bank of [party, military]) {
	assert.equal(new Set(bank.questions.map((question) => question.id)).size, bank.questions.length);
	const ids = new Set(bank.questions.map((question) => question.id));
	for (const paper of bank.papers) {
		assert.ok(paper.questionIds.every((id) => ids.has(id)));
	}
	for (const question of bank.questions) {
		assert.ok(question.answerText || question.answerKeys.length, `${bank.name} #${question.number}`);
		for (const media of question.media) {
			if (media.src.startsWith("./assets/")) {
				assert.ok(fs.existsSync(path.join(branchRoot, media.src)));
			}
		}
	}
}

const exported = stringifyQuestionsTxt(party);
const roundTrip = parseTextQuestions(exported);
assert.equal(roundTrip.questions.length, party.questions.length);
const written = party.questions.filter((q) => ["short", "essay"].includes(q.type));
assert.equal(written.length, 15);
for (const q of written) {
	assert.equal(gradeWritten(q, q.answerText).score, 100);
	assert.deepEqual(roundTrip.questions.find((item) => item.stem === q.stem).keywords, q.keywords);
}
for (const q of [...military.questions, ...party.questions].filter((q) => q.type === "blank")) {
	assert.equal(q.blanks.length, q.stem.match(/_{2,}|＿+/g)?.length, q.id);
}
assert.equal(roundTrip.warnings.length, 0);
assert.equal(roundTrip.questions.filter((question) => !question.answerText).length, 0);

const synced = {
	progress: {
		"demo::q1": {
			status: "correct",
			attempts: 2,
			correct: 2,
			wrong: 0,
			favorite: false,
			note: "",
			lastAt: "2026-12-24T01:00:00.000Z",
			updatedAt: "2026-12-24T01:00:00.000Z",
			answerAt: "2026-12-24T01:00:00.000Z",
			statusAt: "2026-12-24T01:00:00.000Z",
		},
	},
	daily: { "2026-12-24": { demo: { answered: 2, correct: 2 } } },
	history: [],
	cloudMeta: {},
};
const remote = {
	progress: {
		q1: {
			status: "wrong",
			attempts: 1,
			correct: 0,
			wrong: 1,
			favorite: true,
			note: "云端笔记",
			lastAt: "2026-12-24T01:30:00.000Z",
			updatedAt: "2026-12-24T02:10:00.000Z",
			answerAt: "2026-12-24T01:30:00.000Z",
			statusAt: "2026-12-24T01:30:00.000Z",
			favoriteAt: "2026-12-24T02:10:00.000Z",
			noteAt: "2026-12-24T02:10:00.000Z",
		},
		q2: {
			status: "correct",
			attempts: 1,
			correct: 1,
			wrong: 0,
			lastAt: "2026-12-24T02:00:00.000Z",
			updatedAt: "2026-12-24T02:00:00.000Z",
		},
	},
	daily: { "2026-12-24": { demo: { answered: 1, correct: 0 } } },
	history: [],
};
const mergedSync = mergeBankPayload(extractBankPayload(synced, "demo"), remote);
assert.equal(mergedSync.payload.progress.q1.favorite, true);
assert.equal(mergedSync.payload.progress.q1.note, "云端笔记");
assert.equal(mergedSync.payload.progress.q1.attempts, 1);
assert.ok(mergedSync.payload.progress.q2);
assert.equal(mergedSync.payload.daily["2026-12-24"].answered, 2);
assert.equal(mergedSync.payload.daily["2026-12-24"].correct, 2);
applyBankPayload(synced, "demo", mergedSync.payload);
assert.ok(synced.progress["demo::q2"]);

const reset = structuredClone(synced);
markProgressReset(reset, ["demo"], "2026-12-24T03:00:00.000Z");
reset.progress = {};
reset.daily = {};
reset.history = [];
const resetResult = mergeBankPayload(extractBankPayload(reset, "demo"), mergedSync.payload);
assert.equal(resetResult.reason, "reset");
assert.equal(Object.keys(resetResult.payload.progress).length, 0);

const historyReset = structuredClone(synced);
markHistoryReset(historyReset, ["demo"], "2026-12-24T04:00:00.000Z");
historyReset.daily = {};
historyReset.history = [];
const historyResult = mergeBankPayload(
	mergedSync.payload,
	extractBankPayload(historyReset, "demo"),
);
assert.equal(historyResult.payload.historyResetAt, "2026-12-24T04:00:00.000Z");
assert.equal(Object.keys(historyResult.payload.daily).length, 0);

const oldSeedState = {
	activeBankId: "military-topography",
	seedVersion: 1,
	banks: [
		{
			id: "military-topography",
			name: "军事地形学",
			subject: "军事地形学",
			builtIn: true,
			sourceMeta: { type: "builtin", seedFile: "./military.json", seedVersion: 1 },
			questions: [
				{
					id: "q1",
					stem: "用户修改后的题干",
					category: "3",
					categoryNo: null,
					sources: ["平台", "原卷第2页"],
				},
			],
			papers: [],
		},
	],
	progress: { "military-topography::q1": { note: "保留我的笔记" } },
};
const originalFetch = globalThis.fetch;
const originalLocation = globalThis.location;
globalThis.location = { href: "https://seed.test/branches/zhiwen-quiz/" };
globalThis.fetch = async (url) => {
	const body = String(url).includes("banks-index")
		? {
				version: 2,
				banks: [
					{
						id: "military-topography",
						file: "./military.json",
					},
				],
			}
		: {
				id: "military-topography",
				name: "军事地形学",
				subject: "军事地形学",
				questions: [
					{
						id: "q1",
						number: 1,
						type: "single",
						stem: "题库新版题干",
						options: [
							{ key: "A", text: "甲" },
							{ key: "B", text: "乙" },
						],
						answerKeys: ["A"],
						categoryNo: 3,
						category: "3",
						sources: ["平台"],
					},
					{
						id: "q2",
						number: 2,
						type: "short",
						stem: "新增题目",
						answerText: "新增答案",
						categoryNo: 3,
						category: "三、坐标网及其应用",
						sources: ["MOOC"],
					},
				],
				papers: [],
			};
	return new Response(JSON.stringify(body), {
		status: 200,
		headers: { "Content-Type": "application/json" },
	});
};
try {
	assert.equal(
		await ensureSeedBanks(
			oldSeedState,
			"https://seed.test/branches/zhiwen-quiz/data/banks-index.json",
		),
		true,
	);
	const migrated = oldSeedState.banks[0];
	assert.equal(migrated.sourceMeta.seedVersion, 2);
	assert.equal(migrated.questions.length, 2);
	assert.equal(migrated.questions[0].stem, "用户修改后的题干");
	assert.equal(migrated.questions[0].category, "三、坐标网及其应用");
	assert.equal(migrated.questions[0].categoryNo, 3);
	assert.deepEqual(migrated.questions[0].sources, ["平台题库"]);
	assert.deepEqual(migrated.questions[1].sources, ["MOOC题库"]);
	assert.equal(oldSeedState.progress["military-topography::q1"].note, "保留我的笔记");
	assert.equal(oldSeedState.seedVersion, 2);

	const prior = structuredClone(party);
	prior.sourceMeta.seedVersion = 2;
	prior.questions = prior.questions.filter((q) => q.id !== "party-1");
	for (const q of prior.questions) delete q.keywords;
	prior.questions.at(-1).answerText = "自定义答案";
	const local = { banks: [prior], activeBankId: prior.id, seedVersion: 2 };
	globalThis.fetch = async (url) => ({
		ok: true,
		json: async () => String(url).includes("banks-index")
			? { version: 3, banks: [{ id: prior.id, file: "./party-exam.json" }] }
			: party,
	});
	await ensureSeedBanks(local);
	const updated = local.banks[0].questions;
	assert.equal(updated.length, 120);
	assert.equal(updated.at(-1).answerText, "自定义答案");
	assert.equal(updated.at(-1).keywords, undefined);
	assert.deepEqual(updated.at(-2).keywords, party.questions.at(-2).keywords);

	let archivedSeedFetched = false;
	let serveArchivedSeed = false;
	const archivedState = {
		activeBankId: "",
		seedVersion: 2,
		banks: [],
		deletedSeedBanks: {
			"party-exam": {
				id: "party-exam",
				name: "入党考试题库",
				seedFile: "./party.json",
				deletedAt: "2026-12-24T05:00:00.000Z",
			},
		},
	};
	globalThis.fetch = async (url) => {
		if (String(url).includes("banks-index")) {
			return new Response(
				JSON.stringify({
					version: 2,
					banks: [{ id: "party-exam", file: "./party.json" }],
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		}
		archivedSeedFetched = true;
		if (!serveArchivedSeed) return new Response("{}", { status: 404 });
		return new Response(
			JSON.stringify({
				id: "party-exam",
				name: "入党考试题库",
				subject: "党课学习",
				questions: [
					{
						id: "party-1",
						number: 1,
						type: "short",
						stem: "恢复后的内置题",
						answerText: "答案",
						category: "党课培训试题库",
						sources: ["原卷文字版"],
					},
				],
				papers: [],
			}),
			{ status: 200, headers: { "Content-Type": "application/json" } },
		);
	};
	await ensureSeedBanks(
		archivedState,
		"https://seed.test/branches/zhiwen-quiz/data/banks-index.json",
	);
	assert.equal(archivedSeedFetched, false);
	assert.equal(archivedState.banks.length, 0);
	serveArchivedSeed = true;
	const restoredSeed = await restoreSeedBank(
		archivedState,
		"party-exam",
		"https://seed.test/branches/zhiwen-quiz/data/banks-index.json",
	);
	assert.equal(archivedSeedFetched, true);
	assert.equal(restoredSeed.id, "party-exam");
	assert.equal(archivedState.banks.length, 1);
	assert.equal(Object.keys(archivedState.deletedSeedBanks).length, 0);
} finally {
	globalThis.fetch = originalFetch;
	if (originalLocation === undefined) delete globalThis.location;
	else globalThis.location = originalLocation;
}

console.log(
	`知问题库测试通过：${standard.questions.length + compact.questions.length + subjective.questions.length + csv.questions.length + json.questions.length + html.questions.length} 道模板样本，${party.questions.length + military.questions.length} 道内置题，${military.papers.length} 套整卷，HTML 与同步合并校验通过。`,
);
