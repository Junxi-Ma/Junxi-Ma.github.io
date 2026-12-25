import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const [partyFile, outputRoot] = process.argv.slice(2);
const SEED_VERSION = 4;

if (!partyFile || !outputRoot) {
	console.error(
		"Usage: node scripts/generate-quiz-seeds.mjs <party.html> <branch-output-dir>",
	);
	process.exit(1);
}

const dataDir = path.join(outputRoot, "data");
const assetDir = path.join(outputRoot, "assets");

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(assetDir, { recursive: true });

function extractBalanced(source, startChar, open = "[", close = "]") {
	const start = source.indexOf(open, startChar);
	if (start < 0) throw new Error(`Unable to find ${open} at ${startChar}`);

	let depth = 0;
	let inString = false;
	let escaped = false;

	for (let i = start; i < source.length; i += 1) {
		const char = source[i];
		if (inString) {
			if (escaped) escaped = false;
			else if (char === "\\") escaped = true;
			else if (char === '"') inString = false;
			continue;
		}
		if (char === '"') {
			inString = true;
			continue;
		}
		if (char === open) depth += 1;
		if (char === close) {
			depth -= 1;
			if (depth === 0) return source.slice(start, i + 1);
		}
	}

	throw new Error(`Unbalanced ${open}${close}`);
}

function letter(index) {
	return String.fromCharCode(65 + index);
}

function compactText(value) {
	return String(value ?? "")
		.replace(/\r\n?/g, "\n")
		.replace(/[ \t]+\n/g, "\n")
		.trim();
}

function toChoiceKeys(value) {
	return [...new Set(String(value ?? "").toUpperCase().match(/[A-H]/g) ?? [])];
}

function parseParty(source) {
	const scripts = [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
	const script = scripts.at(-1)?.[1] ?? "";
	const dbAt = script.indexOf("const DB=");
	if (dbAt < 0) throw new Error("Party seed: const DB not found");
	const rawQuestions = JSON.parse(extractBalanced(script, dbAt));

	let aliases = {};
	const aliasAt = script.indexOf("const aliases=");
	if (aliasAt >= 0) {
		const literal = extractBalanced(script, aliasAt, "{", "}");
		aliases = Function(`"use strict"; return (${literal});`)();
	}

	const questions = rawQuestions.map((item) => {
		const keys = typeof item.a === "string" ? toChoiceKeys(item.a) : [];
		const options =
			item.t === "c" || item.t === "j"
				? (item.opts ?? []).map((text, index) => ({
						key: letter(index),
						text: String(text),
					}))
				: [];
		let type = "short";
		if (item.t === "f") type = "blank";
		else if (item.t === "c") type = keys.length > 1 ? "multiple" : "single";
		else if (item.t === "j") type = "judge";
		else if (item.t === "e") type = "essay";

		const answers = Array.isArray(item.a) ? item.a.map(String) : [];
		const accepted = answers.map((answer, index) => [
			answer,
			...(aliases[item.num]?.[index] ?? []),
		]);
		const pages = item.p ?? [];
		const pageTags = pages.map((page) => `原卷第${page}页`);

		let answerText = "";
		if (item.t === "c" || item.t === "j") {
			answerText = keys
				.map((key) => {
					const found = options.find((option) => option.key === key);
					return found ? `${key}. ${found.text}` : key;
				})
				.join("；");
		} else {
			answerText = answers.join(item.t === "f" ? "；" : "\n");
		}

		return {
			id: `party-${item.id + 1}`,
			number: item.num,
			rawNumber: item.raw,
			type,
			originalType: item.t,
			stem: compactText(item.q),
			options,
			answerKeys: keys,
			answerText,
			...(["s", "e"].includes(item.t) ? { keywords: item.keys } : {}),
			blanks:
				item.t === "f"
					? accepted.map((group) => ({
							accepted: [...new Set(group.map(compactText).filter(Boolean))],
						}))
					: [],
			explanation: "",
			note: compactText(item.note ?? ""),
			category: "党课培训试题库",
			categoryNo: null,
			sources: ["原卷文字版"],
			media: [],
			tags: [...new Set([pageTags.join(" · "), keys.length > 1 ? "多选" : ""].filter(Boolean))],
		};
	});

	let knob = 2166136261;
	const text = JSON.stringify(questions);
	for (let i = 0; i < text.length; i += 1) {
		knob ^= text.charCodeAt(i);
		knob = Math.imul(knob, 16777619);
	}

	return {
		id: "party-exam",
		name: "入党考试题库",
		description:
			"党课培训原卷文字版，含填空、选择、判断、简答与论述题，支持逐空背诵、关键词判分和原卷校对说明。",
		subject: "党课学习",
		icon: "book-open-check",
		color: "#aa3027",
		builtIn: true,
		createdAt: "2026-12-24T00:00:00.000Z",
		updatedAt: "2026-12-24T00:00:00.000Z",
		sourceMeta: {
			type: "builtin",
			sourceName: "入党考试题库 · 知行学堂",
			checksum: `fnv1a-${(knob >>> 0).toString(16)}`,
			note: "保留原卷题号、页面归属、等价答案与校对说明。",
		},
		questions,
		papers: [],
	};
}

const partySource = fs.readFileSync(partyFile, "utf8");

const landscapeMatch = partySource.match(
	/\.scene\{[^}]*background-image:url\((['"]?)(data:image\/webp;base64,[^)'"]+)\1\)/,
);
if (landscapeMatch) {
	const bytes = Buffer.from(landscapeMatch[2].split(",")[1], "base64");
	await sharp(bytes)
		.resize({ width: 2200, withoutEnlargement: true })
		.webp({ quality: 82, effort: 6 })
		.toFile(path.join(assetDir, "ink-landscape.webp"));
}

const party = parseParty(partySource);

fs.writeFileSync(
	path.join(dataDir, "party-exam.json"),
	`${JSON.stringify(party, null, 2)}\n`,
);
fs.writeFileSync(
	path.join(dataDir, "banks-index.json"),
	`${JSON.stringify(
		{
			version: SEED_VERSION,
			banks: [
				{
					id: party.id,
					file: "./party-exam.json",
					name: party.name,
					subject: party.subject,
					icon: party.icon,
					color: party.color,
					questionCount: party.questions.length,
				},
			],
		},
		null,
		2,
	)}\n`,
);

console.log(
	JSON.stringify(
		{
			party: party.questions.length,
			landscape: Boolean(landscapeMatch),
		},
		null,
		2,
	),
);
