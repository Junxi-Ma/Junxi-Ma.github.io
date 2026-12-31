import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
	BANK_ICON_NAMES,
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
assert.deepEqual(
	standard.questions.map((question) => question.category),
	["党史基础", "政治理论", "党章基础", "学习方法", "学习方法", "综合应用"],
);
assert.deepEqual(standard.questions[0].sources, ["示例题库"]);
assert.deepEqual(standard.questions[0].tags, ["基础", "必背"]);
assert.equal(standard.questions[2].blanks.length, 2);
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
assert.deepEqual(
	compact.questions.slice(0, 3).map((question) => question.category),
	["党政基础", "政治理论", "党章基础"],
);
assert.deepEqual(compact.questions[2].blanks[0].accepted, ["实现共产主义"]);

const textAnswerRegression = parseTextQuestions(
	`1. [单选题] 计算机的核心部件是？
A. RAM
B. CPU
C. SSD
答案：CPU`,
);
assert.deepEqual(textAnswerRegression.questions[0].answerKeys, ["B"]);

const numberedAnswerRegression = parseTextQuestions(
	`1. [简答题] 制定计划有哪些步骤？
答案：
1. 明确目标
2. 拆解任务
3. 定期复盘`,
);
assert.equal(numberedAnswerRegression.questions.length, 1);
assert.match(numberedAnswerRegression.questions[0].answerText, /定期复盘/);

const duplicateIdBank = normalizeBank({
	id: "duplicate-id-bank",
	name: "重复 ID 测试",
	questions: [
		{ id: "same", type: "single", stem: "题目一", options: ["A", "B"], answer: "A" },
		{ id: "same", type: "single", stem: "题目二", options: ["A", "B"], answer: "B" },
	],
});
assert.equal(new Set(duplicateIdBank.questions.map((question) => question.id)).size, 2);

const subjective = parseTextQuestions(IMPORT_TEMPLATES.subjective);
assert.deepEqual(
	subjective.questions.map((question) => question.type),
	["short", "essay"],
);
assert.match(subjective.questions[1].answerText, /\n/);
assert.deepEqual(
	subjective.questions.map((question) => question.category),
	["学习方法", "综合应用"],
);

const categoryRegression = parseTextQuestions(
	`# 注释行应被忽略
1. [单选题] 第一题
A. 选项一
B. 选项二
答案：A
分类：大气探测发展史

2. [单选题] 第二题
A. 选项一
B. 选项二
答案：B
分类：云的观测

## 分类：综合章节
3. [单选题] 第三题
A. 选项一
B. 选项二
答案：A

4. [单选题] 第四题
A. 选项一
B. 选项二
答案：B
分类：高空探测`,
	{ category: "页面默认分类" },
);
assert.deepEqual(
	categoryRegression.questions.map((question) => question.category),
	["大气探测发展史", "云的观测", "综合章节", "高空探测"],
);
const defaultCategoryFallback = parseTextQuestions(
	"1. [单选题] 未写分类的题目\nA. 甲\nB. 乙\n答案：A",
	{ category: "页面默认分类" },
);
assert.equal(defaultCategoryFallback.questions[0].category, "页面默认分类");

const sectionCategoryRegression = parseTextQuestions(
	`# 注释中的 3.4 不应影响分类
## 分类：1.1 全导数与局地导数
1. [单选题] 第一章第一题
A. 甲
B. 乙
答案：A

2. [单选题] 第一章第二题
A. 甲
B. 乙
答案：B
分类：单题覆盖分类

## 分类：2.1 速度环流与环流定理
3. [单选题] 第二章第一题
A. 甲
B. 乙
答案：A

## 分类：3.4 大气行星边界层
4. [单选题] 第三章第一题
A. 甲
B. 乙
答案：B`,
	{ category: "页面默认分类" },
);
assert.deepEqual(
	sectionCategoryRegression.questions.map((question) => question.category),
	[
		"1.1 全导数与局地导数",
		"单题覆盖分类",
		"2.1 速度环流与环流定理",
		"3.4 大气行星边界层",
	],
);

const csv = parseCsvQuestions(IMPORT_TEMPLATES.csv);
assert.equal(csv.questions.length, 5);
assert.equal(csv.questions[2].type, "judge");
assert.deepEqual(csv.questions[2].answerKeys, ["A"]);
assert.equal(csv.questions[3].type, "blank");
assert.equal(csv.questions[0].category, "党史基础");
assert.deepEqual(csv.questions[0].tags, ["基础", "必背"]);
assert.equal(csv.questions[4].type, "short");
assert.equal(csv.questions[4].category, "学习方法");
assert.equal(csv.questions[4].keywords.length, 2);
assert.match(csv.questions[4].note, /示例备注/);

const json = parseJsonQuestions(IMPORT_TEMPLATES.json);
assert.equal(json.questions.length, 3);
assert.equal(json.questions[1].blanks.length, 2);
assert.deepEqual(json.questions[1].blanks[0].accepted, ["下划线", "空格线"]);
assert.equal(json.questions[2].category, "学习方法");
assert.equal(json.questions[2].keywords.length, 4);
assert.deepEqual(json.questions[2].tags, ["主观题", "示例"]);
assert.match(json.questions[2].note, /keywords/);

const pastedCategorySample = parseTextQuestions(
	`1. [单选题] 第一题
A. 甲
B. 乙
答案：A
分类：大气探测发展史

2. [单选题] 第二题
A. 甲
B. 乙
答案：B
分类：云的观测

3. [单选题] 第三题
A. 甲
B. 乙
答案：A
分类：高空探测`,
);
assert.deepEqual(
	pastedCategorySample.questions.map((question) => question.category),
	["大气探测发展史", "云的观测", "高空探测"],
);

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

assert.equal(party.questions.length, 121);
assert.equal(party.icon, "book-open-check");
assert.equal(party.color, "#aa3027");
assert.ok(BANK_ICON_NAMES.includes(party.icon));
assert.ok(
	party.questions.every(
		(question) =>
			question.category === "党课培训试题库" &&
			JSON.stringify(question.sources) === JSON.stringify(["原卷文字版"]),
	),
);
const appearanceBank = normalizeBank({
	id: "appearance-test",
	name: "外观测试",
	icon: "scale",
	color: "#2F68A3",
	questions: [],
});
assert.equal(appearanceBank.icon, "scale");
assert.equal(appearanceBank.color, "#2f68a3");
const safeAppearanceBank = normalizeBank({
	id: "appearance-fallback",
	name: "外观回退",
	icon: "not-a-lucide-icon",
	color: "url(javascript:alert(1))",
	questions: [],
});
assert.equal(safeAppearanceBank.icon, "book-open-check");
assert.equal(safeAppearanceBank.color, "");
const manifest = JSON.parse(
	fs.readFileSync(path.join(branchRoot, "data/banks-index.json"), "utf8"),
);
assert.equal(manifest.version, 4);
assert.deepEqual(manifest.banks.map((bank) => bank.id), ["party-exam"]);
assert.equal(manifest.banks[0].color, "#aa3027");
assert.equal(fs.existsSync(path.join(branchRoot, "data/military-topography.json")), false);

for (const bank of [party]) {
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
for (const q of party.questions.filter((q) => q.type === "blank")) {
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

const originalFetch = globalThis.fetch;
const originalLocation = globalThis.location;
globalThis.location = { href: "https://seed.test/branches/zhiwen-quiz/" };
try {
	const prior = structuredClone(party);
	prior.sourceMeta.seedVersion = 2;
	prior.questions = prior.questions.filter((q) => q.id !== "party-1");
	for (const q of prior.questions) delete q.keywords;
	prior.questions.at(-1).answerText = "自定义答案";
	const local = {
		banks: [prior],
		activeBankId: prior.id,
		seedVersion: 2,
		deletedSeedBanks: {},
		progress: {},
		daily: {},
		history: [],
		examDrafts: {},
		cloudMeta: {},
	};
	globalThis.fetch = async (url) =>
		new Response(
			JSON.stringify(
				String(url).includes("banks-index")
					? { version: 4, banks: [{ id: prior.id, file: "./party-exam.json" }] }
					: party,
			),
			{ status: 200, headers: { "Content-Type": "application/json" } },
		);
	assert.equal(
		await ensureSeedBanks(
			local,
			"https://seed.test/branches/zhiwen-quiz/data/banks-index.json",
		),
		true,
	);
	const updated = local.banks[0].questions;
	assert.equal(updated.length, 120);
	assert.equal(updated.at(-1).answerText, "自定义答案");
	assert.equal(updated.at(-1).keywords, undefined);
	assert.deepEqual(updated.at(-2).keywords, party.questions.at(-2).keywords);
	assert.equal(local.seedVersion, 4);
	assert.equal(local.banks[0].sourceMeta.seedVersion, 4);
	assert.equal(local.banks[0].color, "#aa3027");
	assert.ok(local.seedCheckedAt > 0);

	const retiredMilitary = normalizeBank({
		id: "military-topography",
		name: "军事地形学",
		subject: "军事地形学",
		builtIn: true,
		sourceMeta: {
			type: "builtin",
			seedFile: "./military-topography.json",
			seedVersion: 3,
		},
		questions: [
			{
				id: "mil-1",
				number: 1,
				type: "single",
				stem: "旧军事内置题",
				options: [
					{ key: "A", text: "甲" },
					{ key: "B", text: "乙" },
				],
				answerKeys: ["A"],
			},
		],
		papers: [],
	});
	const customBank = normalizeBank({
		id: "custom-bank",
		name: "自建题库",
		builtIn: false,
		sourceMeta: { type: "manual" },
		questions: [
			{
				id: "custom-q1",
				number: 1,
				type: "judge",
				stem: "保留自建题库",
				options: [
					{ key: "A", text: "正确" },
					{ key: "B", text: "错误" },
				],
				answerKeys: ["A"],
			},
		],
		papers: [],
	});
	const retirableState = {
		banks: [retiredMilitary, customBank],
		activeBankId: "military-topography",
		seedVersion: 3,
		deletedSeedBanks: {
			"military-topography": {
				id: "military-topography",
				seedFile: "./military-topography.json",
				deletedAt: "2026-12-24T05:00:00.000Z",
			},
		},
		progress: {
			"military-topography::mil-1": { note: "将被清理" },
			"custom-bank::custom-q1": { note: "保留自建进度" },
		},
		daily: {
			"2026-12-24": {
				"military-topography": { answered: 1, correct: 1 },
				"military-topography::mil-1": { answered: 1, correct: 0 },
				"custom-bank": { answered: 2, correct: 2 },
			},
		},
		history: [
			{ bankId: "military-topography", title: "旧记录" },
			{ bankId: "custom-bank", title: "保留记录" },
		],
		examDrafts: {
			retired: { bankId: "military-topography" },
			custom: { bankId: "custom-bank" },
		},
		cloudMeta: {
			bankResetAt: {
				"military-topography": "2026-12-24T05:00:00.000Z",
				"custom-bank": "keep",
			},
			bankHistoryResetAt: {
				"military-topography": "2026-12-24T05:00:00.000Z",
				"custom-bank": "keep",
			},
		},
	};
	globalThis.fetch = async (url) =>
		new Response(
			JSON.stringify(
				String(url).includes("banks-index")
					? { version: 4, banks: [{ id: party.id, file: "./party-exam.json" }] }
					: party,
			),
			{ status: 200, headers: { "Content-Type": "application/json" } },
		);
	await ensureSeedBanks(
		retirableState,
		"https://seed.test/branches/zhiwen-quiz/data/banks-index.json",
	);
	assert.deepEqual(
		retirableState.banks.map((bank) => bank.id).sort(),
		["custom-bank", "party-exam"],
	);
	assert.equal(retirableState.activeBankId, "custom-bank");
	assert.equal(retirableState.seedVersion, 4);
	assert.equal(retirableState.progress["military-topography::mil-1"], undefined);
	assert.ok(retirableState.progress["custom-bank::custom-q1"]);
	assert.deepEqual(retirableState.daily["2026-12-24"], {
		"custom-bank": { answered: 2, correct: 2 },
	});
	assert.deepEqual(retirableState.history, [
		{ bankId: "custom-bank", title: "保留记录" },
	]);
	assert.equal(retirableState.examDrafts.retired, undefined);
	assert.ok(retirableState.examDrafts.custom);
	assert.equal(Object.keys(retirableState.deletedSeedBanks).length, 0);
	assert.equal(retirableState.cloudMeta.bankResetAt["military-topography"], undefined);
	assert.equal(retirableState.cloudMeta.bankResetAt["custom-bank"], "keep");

	const customSameId = normalizeBank({
		...customBank,
		id: "military-topography",
		name: "我的军事笔记",
		builtIn: false,
		sourceMeta: { type: "manual" },
	});
	const customSameIdState = {
		banks: [customSameId],
		activeBankId: customSameId.id,
		seedVersion: 4,
		deletedSeedBanks: {},
		progress: {},
		daily: {},
		history: [],
		examDrafts: {},
		cloudMeta: {},
	};
	await ensureSeedBanks(
		customSameIdState,
		"https://seed.test/branches/zhiwen-quiz/data/banks-index.json",
	);
	assert.ok(
		customSameIdState.banks.some(
			(bank) => bank.id === "military-topography" && !bank.builtIn,
		),
	);

	let archivedSeedFetched = false;
	let serveArchivedSeed = false;
	const archivedState = {
		activeBankId: "",
		seedVersion: 4,
		banks: [],
		deletedSeedBanks: {
			"party-exam": {
				id: "party-exam",
				name: "入党考试题库",
				seedFile: "./party-exam.json",
				deletedAt: "2026-12-24T05:00:00.000Z",
			},
		},
	};
	globalThis.fetch = async (url) => {
		if (String(url).includes("banks-index")) {
			return new Response(
				JSON.stringify({
					version: 4,
					banks: [{ id: "party-exam", file: "./party-exam.json" }],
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

	const noBankState = {
		banks: [],
		activeBankId: "",
		seedVersion: 0,
		deletedSeedBanks: {},
		progress: {},
		daily: {},
		history: [],
		examDrafts: {},
		cloudMeta: {},
	};
	globalThis.fetch = (_url, init) =>
		new Promise((_resolve, reject) => {
			const abort = () => {
				const error = new Error("aborted");
				error.name = "AbortError";
				reject(error);
			};
			if (init?.signal?.aborted) abort();
			else init?.signal?.addEventListener("abort", abort, { once: true });
		});
	await assert.rejects(
		() =>
			ensureSeedBanks(
				noBankState,
				"https://seed.test/branches/zhiwen-quiz/data/banks-index.json",
				{ timeoutMs: 20 },
			),
		/超时/,
	);
} finally {
	globalThis.fetch = originalFetch;
	if (originalLocation === undefined) delete globalThis.location;
	else globalThis.location = originalLocation;
}

console.log(
	`知问题库测试通过：${standard.questions.length + compact.questions.length + subjective.questions.length + csv.questions.length + json.questions.length + html.questions.length} 道模板样本，${party.questions.length} 道内置题，题库外观、旧内置库清理与同步合并校验通过。`,
);
