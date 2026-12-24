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

const branchRoot = path.resolve("public/branches/zhiwen-quiz");

const standard = parseTextQuestions(IMPORT_TEMPLATES.standard);
assert.deepEqual(
	standard.questions.map((question) => question.type),
	["single", "multiple", "blank", "judge"],
);
assert.deepEqual(standard.questions[1].answerKeys, ["A", "B", "C"]);
assert.equal(standard.warnings.length, 0);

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
  {"id":3,"t":"s","p":[2],"num":2,"raw":4,"q":"简答题","a":["要点一","要点二"]}
];
const aliases={1:[['中国工人阶级']]};
</script></body></html>`;
const legacy = parseHtmlQuestions(legacyHtml, { fileName: "legacy.html" });
assert.equal(legacy.questions.length, 4);
assert.deepEqual(
	legacy.questions.map((question) => question.type),
	["blank", "single", "judge", "short"],
);
assert.deepEqual(legacy.questions[0].blanks[0].accepted, ["工人阶级", "中国工人阶级"]);
assert.deepEqual(legacy.questions[1].answerKeys, ["B"]);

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

console.log(
	`知问题库测试通过：${standard.questions.length + compact.questions.length + subjective.questions.length + csv.questions.length + json.questions.length + html.questions.length} 道模板样本，${party.questions.length + military.questions.length} 道内置题，${military.papers.length} 套整卷，HTML 与同步合并校验通过。`,
);
