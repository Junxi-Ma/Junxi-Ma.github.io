export const TYPE_LABELS = {
	single: "单选题",
	multiple: "多选题",
	judge: "判断题",
	blank: "填空题",
	short: "简答题",
	essay: "论述题",
};

export const TYPE_ORDER = ["single", "multiple", "judge", "blank", "short", "essay"];

export const BANK_ICON_NAMES = [
	"book-open-check",
	"graduation-cap",
	"landmark",
	"scale",
	"map",
	"languages",
	"calculator",
	"microscope",
	"flask-conical",
	"code-2",
	"briefcase-business",
	"globe-2",
	"activity",
	"shield-check",
	"palette",
	"music",
];

const BANK_ICON_SET = new Set(BANK_ICON_NAMES);

function normalizeBankIcon(value, fallback = "book-open-check") {
	const icon = cleanText(value);
	if (BANK_ICON_SET.has(icon)) return icon;
	const fallbackIcon = cleanText(fallback);
	return BANK_ICON_SET.has(fallbackIcon) ? fallbackIcon : "book-open-check";
}

function normalizeBankColor(value, fallback = "") {
	const color = cleanText(value).toLowerCase();
	if (/^#[0-9a-f]{6}$/.test(color)) return color;
	const fallbackColor = cleanText(fallback).toLowerCase();
	return /^#[0-9a-f]{6}$/.test(fallbackColor) ? fallbackColor : "";
}

export const MILITARY_UNIT_LABELS = [
	"一、绪论",
	"二、军用地图基础",
	"三、坐标网及其应用",
	"四、地物符号",
	"五、地貌的表示",
	"六、地貌的识别",
	"七、地貌的判读",
	"八、方位角与偏角",
	"九、地图分幅与编号",
	"十、海图",
	"十一、现地用图",
	"十二、简易沙盘制作",
	"十三、军队标号",
	"十四、高新技术（遥感·航空·数字地图）",
];

const MILITARY_SOURCE_KEYS = [
	"平台",
	"辅导书",
	"刷题版",
	"课堂习题1",
	"王奇胜题库",
	"王奇胜题库系统",
	"王奇胜试题库",
	"MOOC",
	"选择题试卷第一套",
	"高新技术专题",
	"2020-2021 A卷",
	"2022-2023 A卷",
	"2022-2023 B卷",
	"2023-2024 A卷",
	"2023-2024 B卷",
];

const MILITARY_SOURCE_LABELS = {
	平台: "平台题库",
	王奇胜题库: "王奇胜题库（Word）",
	王奇胜题库系统: "王奇胜题库系统（PDF）",
	王奇胜试题库: "王奇胜试题库",
	MOOC: "MOOC题库",
	"2020-2021 A卷": "2020—2021 A卷",
	"2022-2023 A卷": "2022—2023 A卷",
	"2022-2023 B卷": "2022—2023 B卷",
	"2023-2024 A卷": "2023—2024 A卷",
	"2023-2024 B卷": "2023—2024 B卷",
};

const MILITARY_SOURCE_RANK = new Map();
for (const [index, key] of MILITARY_SOURCE_KEYS.entries()) {
	MILITARY_SOURCE_RANK.set(key, index);
	MILITARY_SOURCE_RANK.set(MILITARY_SOURCE_LABELS[key] || key, index);
}

export function sortSourceList(input) {
	const values = Array.isArray(input)
		? input
		: typeof input === "string"
			? input.split(/[、,，;；]+/)
			: [];
	return [...new Set(values.map(cleanText).filter(Boolean))].sort((a, b) => {
		const aRank = MILITARY_SOURCE_RANK.get(a);
		const bRank = MILITARY_SOURCE_RANK.get(b);
		if (aRank !== undefined || bRank !== undefined) {
			return (aRank ?? Number.MAX_SAFE_INTEGER) - (bRank ?? Number.MAX_SAFE_INTEGER);
		}
		return a.localeCompare(b, "zh-CN");
	});
}

export function normalizeMilitarySources(input) {
	const values = Array.isArray(input)
		? input
		: typeof input === "string"
			? input.split(/[、,，;；]+/)
			: [];
	const labels = [...new Set(values.map(cleanText).filter(Boolean))].map(
		(value) => MILITARY_SOURCE_LABELS[value] || value,
	);
	return sortSourceList(labels);
}

const TYPE_ALIASES = new Map([
	["single", "single"],
	["单选", "single"],
	["单选题", "single"],
	["单项选择题", "single"],
	["choice", "single"],
	["radio", "single"],
	["multiple", "multiple"],
	["multi", "multiple"],
	["多选", "multiple"],
	["多选题", "multiple"],
	["多项选择题", "multiple"],
	["checkbox", "multiple"],
	["judge", "judge"],
	["tf", "judge"],
	["truefalse", "judge"],
	["判断", "judge"],
	["判断题", "judge"],
	["blank", "blank"],
	["fill", "blank"],
	["fillblank", "blank"],
	["填空", "blank"],
	["填空题", "blank"],
	["short", "short"],
	["qa", "short"],
	["简答", "short"],
	["简答题", "short"],
	["问答题", "short"],
	["essay", "essay"],
	["subjective", "essay"],
	["论述", "essay"],
	["论述题", "essay"],
	["综合题", "essay"],
	["综合计算", "essay"],
	["主观题", "essay"],
]);

const FIELD_RE =
	/^(?:【?(答案|正确答案|参考答案|解析|答案解析|分析|详解|备注|校对|更正|说明|分类|章节|单元|来源|标签|关键词|题型)】?)\s*[:：]\s*(.*)$/i;
const QUESTION_RE =
	/^\s*(?:第\s*)?(\d+)\s*(?:题)?\s*[.．、)）]\s*(.*)$/;
const TYPE_PREFIX_RE =
	/^\s*[【\[]?\s*(单选题?|多选题?|判断题?|填空题?|简答题?|论述题?|综合题?|主观题)\s*[】\]]?\s*/;
const OPTION_MARK_RE = /(?:^|[\s　])([A-Ha-hＡ-Ｈ])[.．、:：)）]\s*/g;
const BLANK_MARK_RE = /_{2,}|＿+|_{3,}/g;

export function makeId(prefix = "id") {
	if (globalThis.crypto?.randomUUID) return `${prefix}_${crypto.randomUUID()}`;
	return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function stableHash(value) {
	const text = String(value ?? "");
	let a = 0x811c9dc5;
	let b = 0x9e3779b9;
	for (let i = 0; i < text.length; i += 1) {
		const code = text.charCodeAt(i);
		a ^= code;
		a = Math.imul(a, 0x01000193);
		b ^= code + i;
		b = Math.imul(b, 0x85ebca6b);
		b ^= b >>> 13;
	}
	return `${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0).toString(16).padStart(8, "0")}`;
}

export function stableId(prefix, value) {
	return `${prefix}-${stableHash(value)}`;
}

function cleanText(value) {
	return String(value ?? "")
		.replace(/\u00a0/g, " ")
		.replace(/\r\n?/g, "\n")
		.replace(/[ \t]+\n/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

function normalizeKey(value) {
	return String(value ?? "")
		.trim()
		.replaceAll("Ａ", "A")
		.replaceAll("Ｂ", "B")
		.replaceAll("Ｃ", "C")
		.replaceAll("Ｄ", "D")
		.replaceAll("Ｅ", "E")
		.replaceAll("Ｆ", "F")
		.replaceAll("Ｇ", "G")
		.replaceAll("Ｈ", "H")
		.toUpperCase();
}

function normalizeType(value, fallback = "") {
	const raw = String(value ?? "")
		.trim()
		.toLowerCase()
		.replace(/[\s_-]+/g, "");
	return TYPE_ALIASES.get(raw) || fallback;
}

function getAnswerKeys(raw, options) {
	const source =
		raw.answerKeys ?? raw.correctKeys ?? raw.keys ?? raw.correct ?? raw.answer ?? raw.a;
	let values = [];
	if (Array.isArray(source)) values = source.flatMap((item) => String(item).split(/[,\s，、/|]+/));
	else if (source !== undefined && source !== null) values = String(source).split(/[,\s，、/|]+/);

	values = values.map(normalizeKey).filter(Boolean);
	const optionKeys = new Set(options.map((option) => option.key));
	if (!optionKeys.size) return [];

	const matched = [];
	for (const value of values) {
		const option = options.find(
			(item) => normalizeKey(cleanText(item.text)) === value,
		);
		if (option) {
			matched.push(option.key);
			continue;
		}
		if (/^[A-H]+$/.test(value)) {
			for (const char of value) {
				if (optionKeys.has(char)) matched.push(char);
			}
		}
	}

	let keys = [...new Set(matched)];
	if (!keys.length && typeof source === "string") {
		const text = source.trim().toLowerCase();
		if (["正确", "对", "true", "t", "√", "yes", "是"].includes(text)) {
			const found = options.find((option) => /正确|对|true|√|是/i.test(option.text));
			if (found) keys = [found.key];
		} else if (["错误", "错", "false", "f", "×", "否"].includes(text)) {
			const found = options.find((option) => /错误|错|false|×|否/i.test(option.text));
			if (found) keys = [found.key];
		}
	}
	return keys.sort();
}

function parseOptions(rawOptions) {
	const options = [];
	const push = (key, text) => {
		const cleanKey = normalizeKey(key);
		const clean = cleanText(text);
		if (/^[A-H]$/.test(cleanKey) && clean) options.push({ key: cleanKey, text: clean });
	};

	if (Array.isArray(rawOptions)) {
		rawOptions.forEach((item, index) => {
			if (Array.isArray(item)) {
				push(item[0] || String.fromCharCode(65 + index), item[1] ?? item[0]);
			} else if (item && typeof item === "object") {
				const key =
					item.key ?? item.label ?? item.letter ?? item.value ?? String.fromCharCode(65 + index);
				const text = item.text ?? item.content ?? item.title ?? item.value ?? item.label ?? "";
				const match = String(key).match(/^\s*([A-HＡ-Ｈ])[.．、:：)）]\s*(.*)$/i);
				if (match) push(match[1], match[2] || text);
				else push(key, text);
			} else {
				const line = String(item ?? "").trim();
				const match = line.match(/^([A-HＡ-Ｈa-h])[.．、:：)）]\s*(.+)$/);
				if (match) push(match[1], match[2]);
				else push(String.fromCharCode(65 + index), line);
			}
		});
	} else if (rawOptions && typeof rawOptions === "object") {
		for (const [key, text] of Object.entries(rawOptions)) push(key, text);
	} else if (typeof rawOptions === "string" && rawOptions.trim()) {
		const lines = rawOptions
			.split(/\n+/)
			.map((line) => line.trim())
			.filter(Boolean);
		lines.forEach((line, index) => {
			const match = line.match(/^([A-HＡ-Ｈ])[.．、:：)）]\s*(.+)$/);
			if (match) push(match[1], match[2]);
			else push(String.fromCharCode(65 + index), line);
		});
	}

	return options
		.filter((option, index, all) => all.findIndex((entry) => entry.key === option.key) === index)
		.sort((a, b) => a.key.localeCompare(b.key));
}

function inferType(raw, options, answerKeys) {
	const explicit = normalizeType(
		raw.type ?? raw.kind ?? raw.typeLabel ?? raw.questionType ?? raw["题型"],
	);
	if (explicit) return explicit;
	if (options.length) {
		const judge =
			options.length === 2 &&
			options.every((option) => /正确|错误|对|错|true|false|√|×/i.test(option.text));
		if (judge) return "judge";
		return answerKeys.length > 1 ? "multiple" : "single";
	}
	const stem = String(raw.stem ?? raw.question ?? raw.q ?? "");
	return (stem.match(BLANK_MARK_RE) || []).length ? "blank" : "short";
}

function normalizeStringList(value) {
	if (Array.isArray(value)) return value.map(cleanText).filter(Boolean);
	if (typeof value === "string") {
		return value
			.split(/[；;\n|]+/)
			.map(cleanText)
			.filter(Boolean);
	}
	return [];
}

function normalizeBlanks(raw, answerText, stem = raw.stem) {
	const source = raw.blanks ?? raw.blankAnswers ?? raw.acceptedAnswers;
	const groups = [];
	if (Array.isArray(source)) {
		for (const item of source) {
			if (Array.isArray(item)) {
				groups.push({ accepted: item.map(cleanText).filter(Boolean) });
			} else if (item && typeof item === "object") {
				const values = Array.isArray(item.accepted)
					? item.accepted
					: item.answers ?? item.values ?? [item.answer ?? item.value];
				groups.push({ accepted: normalizeStringList(values) });
			} else if (cleanText(item)) {
				groups.push({ accepted: [cleanText(item)] });
			}
		}
	} else if (typeof source === "string") {
		groups.push(
			...source
				.split(/[|｜\n]+/)
				.map(cleanText)
				.filter(Boolean)
				.map((value) => ({ accepted: [value] })),
		);
	}

	if (!groups.length && answerText) {
		groups.push(
			...answerText
				.split(/[|｜\n；;]+/)
				.map(cleanText)
				.filter(Boolean)
				.map((value) => ({ accepted: [value] })),
		);
	}
	// Older imports sometimes hold all answers as one enumeration.
	// Only split an unambiguous one-to-one match. Preserve synonyms and single blanks.
	if (groups.length === 1 && groups[0].accepted.length === 1) {
		const count = String(stem || "").match(/_{2,}|＿+/g)?.length || 0;
		const parts = groups[0].accepted[0].split("、").map(cleanText);
		if (count > 1 && parts.length === count && parts.every(Boolean))
			return parts.map((answer) => ({ accepted: [answer] }));
	}
	return groups.filter((group) => group.accepted.length);
}

function normalizeMedia(raw, figures) {
	const media = [];
	const add = (item) => {
		if (!item) return;
		if (typeof item === "string") {
			const src = figures?.[item] || item;
			if (src) media.push({ type: "image", src, alt: "" });
			return;
		}
		if (typeof item === "object") {
			const src = figures?.[item.src] || item.src || item.url || item.data || "";
			if (src)
				media.push({
					type: item.type || "image",
					src,
					alt: cleanText(item.alt ?? item.caption ?? ""),
				});
		}
	};
	if (Array.isArray(raw.media)) raw.media.forEach(add);
	else if (raw.media) add(raw.media);
	if (raw.figure) add(raw.figure);
	if (raw.image) add(raw.image);
	return media;
}

// One row per answer point, one group per required term, alternatives within a group.
export function parseKeywords(input) {
	const rows = typeof input === "string" ? input.split(/[|｜\n]/) : input;
	if (!Array.isArray(rows)) return [];
	return rows.map((row) => {
		const terms = typeof row === "string" ? row.split(/[、,，;；]/) : row;
		if (!Array.isArray(terms)) return [];
		return terms.map((term) => {
			const variants = typeof term === "string" ? term.split("/") : term;
			return Array.isArray(variants) ? variants.map(cleanText).filter(Boolean) : [];
		}).filter((variants) => variants.length);
	});
}

export function formatKeywords(rows = []) {
	return rows.map((row) => row.map((variants) => variants.join("/")).join("、")).join("|");
}

export function normalizeQuestion(rawInput, index = 0, defaults = {}) {
	const raw = rawInput && typeof rawInput === "object" ? rawInput : { stem: rawInput };
	let options = parseOptions(raw.options ?? raw.opts ?? raw.choices ?? raw["选项"]);
	let stem = cleanText(raw.stem ?? raw.question ?? raw.q ?? raw.title ?? raw.content ?? "");
	const rawAnswer = raw.answerKeys ?? raw.correct ?? raw.answerText ?? raw.answer_text ?? raw.answer ?? raw.a;
	let answerKeys = getAnswerKeys(raw, options);
	const type = inferType(raw, options, answerKeys);
	if (type === "judge" && !options.length) {
		options = [
			{ key: "A", text: "正确" },
			{ key: "B", text: "错误" },
		];
		answerKeys = getAnswerKeys(raw, options);
	}
	let answerText = cleanText(
		raw.answerText ??
			raw.answer_text ??
			(Array.isArray(raw.answer)
				? raw.answer.join(type === "blank" ? "；" : "\n")
				: typeof raw.answer === "string"
					? raw.answer
					: ""),
	);
	if (!answerText && typeof raw.answer === "string") answerText = cleanText(raw.answer);

	if (!answerText && answerKeys.length && options.length) {
		answerText = answerKeys
			.map((key) => {
				const found = options.find((option) => option.key === key);
				return found ? `${key}. ${found.text}` : key;
			})
			.join("；");
	}
	if (!answerText && Array.isArray(raw.a) && type !== "single" && type !== "multiple") {
		answerText = raw.a.map(cleanText).filter(Boolean).join("\n");
	}
	if (!answerText && typeof raw.a === "string" && !options.length) answerText = cleanText(raw.a);

	if (!stem && answerText && typeof raw.q === "string") stem = cleanText(raw.q);
	const blanks =
		type === "blank"
			? normalizeBlanks(raw, answerText, stem)
			: Array.isArray(raw.blanks) && raw.blanks.length
				? normalizeBlanks(raw, answerText, stem)
				: [];

	const rawNumber = raw.number ?? raw.num ?? raw.no ?? raw.index;
	const parsedNumber = Number.parseInt(String(rawNumber ?? ""), 10);
	const number = Number.isFinite(parsedNumber) && parsedNumber > 0 ? parsedNumber : index + 1;
	const categoryCandidates = [
		raw.category,
		raw.unit,
		raw.chapter,
		raw.topic,
		raw["分类"],
		raw["章节"],
		defaults.category,
	]
		.map(cleanText)
		.filter(Boolean);
	const category =
		categoryCandidates.find((value) => !/^\d+$/.test(value)) || categoryCandidates[0] || "";
	const sourcesValue = raw.sources ?? raw.source ?? raw["来源"];
	const sources = Array.isArray(sourcesValue)
		? sourcesValue.map(cleanText).filter(Boolean)
		: cleanText(sourcesValue)
				.split(/[、,，;；]+/)
				.map(cleanText)
				.filter(Boolean);
	const tagsValue = raw.tags ?? raw["标签"];
	const tags = Array.isArray(tagsValue)
		? tagsValue.map(cleanText).filter(Boolean)
		: cleanText(tagsValue)
				.split(/[、,，;；|｜\n]+/)
				.map(cleanText)
				.filter(Boolean);

	return {
		id: raw.id !== undefined && raw.id !== null ? String(raw.id) : makeId("q"),
		number,
		rawNumber:
			raw.rawNumber !== undefined && raw.rawNumber !== null ? Number(raw.rawNumber) : number,
		type,
		originalType: cleanText(raw.originalType ?? raw.original_type ?? raw.typeLabel ?? TYPE_LABELS[type]),
		stem,
		options,
		answerKeys: options.length ? answerKeys : [],
		answerText,
		...(["short", "essay"].includes(type) && raw.keywords
			? { keywords: parseKeywords(raw.keywords) } : {}),
		blanks,
		explanation: cleanText(
			raw.explanation ?? raw.analysis ?? raw.analyze ?? raw.solution ?? raw["解析"] ?? "",
		),
		note: cleanText(raw.note ?? raw.remark ?? raw.comment ?? raw["备注"] ?? raw["校对"] ?? ""),
		category,
		categoryNo: (() => {
			const value = raw.categoryNo ?? raw.unit_no ?? raw.chapterNo ?? raw.sectionNo;
			if (value === undefined || value === null || value === "") return null;
			const number = Number(value);
			return Number.isFinite(number) ? number : null;
		})(),
		sources,
		media: normalizeMedia(raw, defaults.figures),
		tags,
		...(raw.needsMap !== undefined || raw.needs_map !== undefined
			? { needsMap: Boolean(raw.needsMap ?? raw.needs_map) }
			: {}),
		...(raw.corrected !== undefined ? { corrected: Boolean(raw.corrected) } : {}),
		...(raw.origin ? { origin: cleanText(raw.origin) } : {}),
		...(Array.isArray(raw.examRefs) ? { examRefs: raw.examRefs } : {}),
	};
}

export function normalizeBank(rawInput, defaults = {}) {
	const raw =
		Array.isArray(rawInput) ? { questions: rawInput } : rawInput && typeof rawInput === "object" ? rawInput : {};
	const figures = raw.figures && typeof raw.figures === "object" ? raw.figures : defaults.figures;
	const questionInput = Array.isArray(raw.questions)
		? raw.questions
		: Array.isArray(raw.data)
			? raw.data
			: Array.isArray(raw.items)
				? raw.items
				: Array.isArray(rawInput)
					? rawInput
					: [];

	const questions = questionInput
		.map((question, index) => normalizeQuestion(question, index, { ...defaults, figures }))
		.filter((question) => question.stem);
	const seenQuestionIds = new Map();
	for (const question of questions) {
		const baseId = question.id || makeId("q");
		let nextId = baseId;
		let suffix = 2;
		while (seenQuestionIds.has(nextId)) nextId = `${baseId}-${suffix++}`;
		question.id = nextId;
		seenQuestionIds.set(nextId, true);
	}
	for (const question of questions) {
		if (question.sources.some((source) => /^原卷第\d+页$/.test(source))) {
			const cleaned = question.sources.filter((source) => !/^原卷第\d+页$/.test(source));
			question.sources = cleaned.length ? cleaned : ["原卷文字版"];
		}
	}
	const isMilitaryBank =
		String(raw.id || "") === "military-topography" ||
		/军事地形学/.test(
			cleanText(
				[
					raw.subject,
					raw.name,
					raw.title,
					raw.meta?.subject,
					raw.meta?.title,
					defaults.subject,
					defaults.name,
				].join(" "),
			),
		) ||
		questionInput.some(
			(item) =>
				item &&
				typeof item === "object" &&
				(Object.hasOwn(item, "unit_no") || Object.hasOwn(item, "exam_refs")),
		);
	if (isMilitaryBank) {
		for (const question of questions) {
			const numericCategory = /^\d+$/.test(question.category)
				? Number(question.category)
				: null;
			const categoryNo =
				Number.isFinite(question.categoryNo) && question.categoryNo > 0
					? question.categoryNo
					: numericCategory || MILITARY_UNIT_LABELS.indexOf(question.category) + 1;
			if (categoryNo > 0 && MILITARY_UNIT_LABELS[categoryNo - 1]) {
				question.category = MILITARY_UNIT_LABELS[categoryNo - 1];
				question.categoryNo = categoryNo;
			}
			if (question.sources.length) {
				question.sources = normalizeMilitarySources(question.sources);
			}
		}
	}

	const questionIds = new Set(questions.map((question) => question.id));
	const papers = (Array.isArray(raw.papers) ? raw.papers : [])
		.map((paper, index) => ({
			id: paper.id ? String(paper.id) : makeId("paper"),
			title: cleanText(paper.title ?? paper.name ?? `模拟卷 ${index + 1}`),
			description: cleanText(paper.description ?? paper.note ?? paper.subtitle ?? ""),
			durationMin: Math.max(1, Number(paper.durationMin ?? paper.duration ?? 90) || 90),
			fullScore: Math.max(1, Number(paper.fullScore ?? paper.full_score ?? paper.score ?? 100) || 100),
			questionIds: (Array.isArray(paper.questionIds) ? paper.questionIds : Array.isArray(paper.ids) ? paper.ids : [])
				.map(String)
				.filter((id) => questionIds.has(id)),
		}))
		.filter((paper) => paper.questionIds.length);

	const meta = raw.meta && typeof raw.meta === "object" ? raw.meta : {};
	const now = new Date().toISOString();
	const name = cleanText(
		raw.name ?? raw.title ?? meta.title ?? defaults.name ?? "未命名题库",
	);

	return {
		id: raw.id !== undefined && raw.id !== null ? String(raw.id) : defaults.id || makeId("bank"),
		name,
		description: cleanText(
			raw.description ?? meta.description ?? meta.sourceNote ?? defaults.description ?? "",
		),
		subject: cleanText(raw.subject ?? raw.groupName ?? meta.subject ?? defaults.subject ?? ""),
		icon: normalizeBankIcon(raw.icon ?? defaults.icon, defaults.icon),
		color: normalizeBankColor(raw.color ?? defaults.color, defaults.color),
		builtIn: Boolean(raw.builtIn),
		createdAt: raw.createdAt || now,
		updatedAt: raw.updatedAt || now,
		sourceMeta:
			raw.sourceMeta && typeof raw.sourceMeta === "object"
				? raw.sourceMeta
				: { type: defaults.sourceType || "import", ...(defaults.sourceMeta || {}) },
		questions,
		papers,
	};
}

function stripTypePrefix(text) {
	const match = text.match(TYPE_PREFIX_RE);
	if (!match) return { text, type: "" };
	return {
		type: normalizeType(match[1]),
		text: text.slice(match[0].length).trim(),
	};
}

function looksLikeQuestionStart(line) {
	const trimmed = line.trim();
	if (!trimmed || FIELD_RE.test(trimmed)) return false;
	if (/^[A-HＡ-Ｈ][.．、:：)）]\s*/.test(trimmed)) return false;
	if (QUESTION_RE.test(trimmed)) return true;
	if (TYPE_PREFIX_RE.test(trimmed)) {
		const rest = stripTypePrefix(trimmed).text;
		return QUESTION_RE.test(rest) || rest.length > 0;
	}
	return false;
}

function parseOptionLine(line) {
	const marks = [...line.matchAll(OPTION_MARK_RE)];
	if (!marks.length) return [];
	const first = marks[0];
	if (first.index !== 0 && line.slice(0, first.index).trim()) return [];
	const options = [];
	for (let i = 0; i < marks.length; i += 1) {
		const mark = marks[i];
		const start = mark.index + mark[0].length;
		const end = i + 1 < marks.length ? marks[i + 1].index : line.length;
		const text = cleanText(line.slice(start, end));
		if (text) options.push({ key: normalizeKey(mark[1]), text });
	}
	return options;
}

function stripLeadingNumber(text) {
	return text.replace(/^\s*\d+\s*[.．、)）]\s*/, "").trim();
}

function parseBlock(block) {
	const raw = {
		number: block.number,
		type: block.type || undefined,
		stemParts: [],
		options: [],
		answerText: "",
		explanation: "",
		note: "",
		category: "",
		sources: [],
		tags: [],
	};
	let field = "stem";

	for (const inputLine of block.lines) {
		const line = inputLine.trim();
		if (!line) {
			if (field === "explanation" || field === "answer" || field === "note") field += "Next";
			continue;
		}
		if (field.endsWith("Next")) field = field.slice(0, -4);
		const fieldMatch = line.match(FIELD_RE);
		if (fieldMatch) {
			const key = fieldMatch[1];
			const value = cleanText(fieldMatch[2]);
			if (/^(答案|正确答案|参考答案)$/.test(key)) {
				raw.answerText = [raw.answerText, value].filter(Boolean).join("\n");
				field = "answerNext";
			} else if (/^(解析|答案解析|分析|详解)$/.test(key)) {
				raw.explanation = [raw.explanation, value].filter(Boolean).join("\n");
				field = "explanation";
			} else if (/^(备注|校对|更正|说明)$/.test(key)) {
				raw.note = [raw.note, value].filter(Boolean).join("\n");
				field = "note";
			} else if (/^(分类|章节|单元)$/.test(key)) {
				raw.category = value;
				field = "other";
			} else if (key === "来源") {
				raw.sources = value.split(/[、,，;；]+/).map(cleanText).filter(Boolean);
				field = "other";
			} else if (key === "关键词") {
				raw.keywords = value;
				field = "other";
			} else if (key === "标签") {
				raw.tags = value.split(/[、,，;；]+/).map(cleanText).filter(Boolean);
				field = "other";
			} else if (key === "题型") {
				raw.type = normalizeType(value, raw.type);
				field = "stem";
			}
			continue;
		}

		const options = parseOptionLine(line);
		if (options.length) {
			const existing = new Map(raw.options.map((option) => [option.key, option]));
			for (const option of options) existing.set(option.key, option);
			raw.options = [...existing.values()].sort((a, b) => a.key.localeCompare(b.key));
			field = "options";
			continue;
		}

		if (field === "stem") raw.stemParts.push(line);
		else if (field === "answerNext" || field === "answer")
			raw.answerText = [raw.answerText, line].filter(Boolean).join("\n");
		else if (field === "explanation") raw.explanation = [raw.explanation, line].filter(Boolean).join("\n");
		else if (field === "explanationNext")
			raw.explanation = [raw.explanation, line].filter(Boolean).join("\n");
		else if (field === "note") raw.note = [raw.note, line].filter(Boolean).join("\n");
		else if (field === "noteNext") raw.note = [raw.note, line].filter(Boolean).join("\n");
		else if (field === "options") {
			const last = raw.options.at(-1);
			if (last) last.text = cleanText(`${last.text}\n${line}`);
		}
	}

	const stem = cleanText(raw.stemParts.join("\n"));
	const answerText = cleanText(raw.answerText);
	const hasOptionAnswer = /^[A-HＡ-Ｈ](?:[\s,，、/]*[A-HＡ-Ｈ])*$/.test(
		answerText.replace(/^答案\s*[:：]\s*/, "").trim(),
	);
	const answerKeys = raw.options.length
		? getAnswerKeys({ answer: hasOptionAnswer ? answerText : "" }, raw.options)
		: [];
	const hasBlankMarkers = Boolean(stem.match(BLANK_MARK_RE));
	let type = raw.type;
	if (!type) {
		if (raw.options.length) type = answerKeys.length > 1 ? "multiple" : "single";
		else if (hasBlankMarkers) type = "blank";
		else type = "short";
	}
	if (type === "judge" && !raw.options.length) {
		raw.options = [
			{ key: "A", text: "正确" },
			{ key: "B", text: "错误" },
		];
	}

	const normalizedAnswerKeys = raw.options.length
		? getAnswerKeys({ answer: answerText }, raw.options)
		: [];
	return normalizeQuestion(
		{
			...raw,
			stem,
			answerText: raw.options.length && normalizedAnswerKeys.length
				? normalizedAnswerKeys
						.map((key) => {
							const found = raw.options.find((option) => option.key === key);
							return found ? `${key}. ${found.text}` : key;
						})
						.join("；")
				: answerText,
			answerKeys: normalizedAnswerKeys,
			type,
		},
		Math.max(0, (block.number || 1) - 1),
	);
}

export function parseTextQuestions(source, options = {}) {
	const text = String(source ?? "")
		.replace(/^\uFEFF/, "")
		.replace(/\r\n?/g, "\n");
	const lines = text.split("\n");
	const blocks = [];
	let current = null;
	let sectionType = "";
	let sectionCategory = "";
	let previousBlank = false;

	const flush = () => {
		if (!current) return;
		if (current.lines.some((line) => line.trim())) blocks.push(current);
		current = null;
	};

	for (const rawLine of lines) {
		const line = rawLine.trimEnd();
		const trimmed = line.trim();
		if (!trimmed) {
			if (current) current.lines.push(line);
			previousBlank = true;
			continue;
		}
		const explicitSectionCategory = trimmed.match(
			/^##\s*(?:章节|分类|单元)\s*[:：]\s*(.+)$/,
		);
		if (explicitSectionCategory) {
			flush();
			sectionCategory = explicitSectionCategory[1].trim();
			continue;
		}
		if (/^#/.test(trimmed) || trimmed.startsWith("//")) continue;

		const heading = trimmed.match(/^[一二三四五六七八九十\d]+\s*[、.．]\s*(单选题|多选题|判断题|填空题|简答题|论述题|综合题)\s*$/);
		if (heading) {
			flush();
			sectionType = normalizeType(heading[1]);
			continue;
		}
		const bareType = trimmed.match(/^[【\[]?(单选题?|多选题?|判断题?|填空题?|简答题?|论述题?|综合题?|主观题)[】\]]?$/);
		if (bareType) {
			flush();
			sectionType = normalizeType(bareType[1]);
			continue;
		}
		const categoryHeading = trimmed.match(/^[【\[]?(?:章节|分类|单元)[】\]]?\s*[:：]\s*(.+)$/);
		if (categoryHeading && !current) {
			sectionCategory = categoryHeading[1].trim();
			continue;
		}

		if (current) {
			const fieldHeader = trimmed.match(FIELD_RE);
			if (fieldHeader) {
				const key = fieldHeader[1];
				if (/^(答案|正确答案|参考答案)$/.test(key)) current.field = "answer";
				else if (/^(解析|答案解析|分析|详解)$/.test(key)) current.field = "explanation";
				else if (/^(备注|校对|更正|说明)$/.test(key)) current.field = "note";
				else if (key === "题型") current.field = "stem";
				else if (/^(分类|章节|单元|来源|关键词|标签)$/.test(key)) current.field = "other";
			}
		}
		const answerListContinuation =
			current &&
			!previousBlank &&
			["answer", "explanation", "note"].includes(current.field) &&
			/^\d+\s*[.、．]/.test(trimmed);

		if (looksLikeQuestionStart(trimmed) && !answerListContinuation) {
			flush();
			let rest = trimmed;
			let type = sectionType;
			const prefix = stripTypePrefix(rest);
			if (prefix.type) {
				type = prefix.type;
				rest = prefix.text;
			}
			const numberMatch = rest.match(QUESTION_RE);
			let number = blocks.length + 1;
			if (numberMatch) {
				number = Number(numberMatch[1]);
				rest = numberMatch[2];
			}
			const embedded = stripTypePrefix(rest);
			if (embedded.type) {
				type = embedded.type;
				rest = embedded.text;
			}
			current = {
				number,
				type: options.defaultType || type,
				category: sectionCategory,
				field: "stem",
				lines: [rest],
			};
			previousBlank = false;
			continue;
		}

		if (!current) {
			if (trimmed) {
				current = {
					number: blocks.length + 1,
					type: options.defaultType || sectionType,
					category: sectionCategory,
					field: "stem",
					lines: [trimmed],
				};
			}
			previousBlank = false;
			continue;
		}
		current.lines.push(line);
		previousBlank = false;
	}
	flush();

	const questions = [];
	const warnings = [];
	for (const block of blocks) {
		const question = parseBlock({
			...block,
			type: options.defaultType || block.type,
		});
		if (block.category && !question.category) question.category = block.category;
		if (options.category && !question.category) question.category = options.category;
		if (options.sourceName && !question.sources.length) question.sources = [options.sourceName];
		if (!question.stem) {
			warnings.push(`第 ${block.number} 题未识别到题干，已跳过。`);
			continue;
		}
		if (!question.answerText) warnings.push(`第 ${block.number} 题缺少答案。`);
		if (question.options.length && !question.answerKeys.length)
			warnings.push(`第 ${block.number} 题未识别到有效选项答案。`);
		questions.push(question);
	}
	if (!questions.length) warnings.push("没有识别到题目，请检查题号、选项和答案格式。");

	return {
		questions,
		warnings,
		profile: {
			format: "text",
			blocks: blocks.length,
			recognized: questions.length,
		},
	};
}

function tryParseJson(source) {
	const clean = String(source ?? "")
		.replace(/^\uFEFF/, "")
		.trim();
	if (!clean) throw new Error("JSON 内容为空。");
	try {
		return JSON.parse(clean);
	} catch (error) {
		throw new Error(`JSON 语法错误：${error.message}`);
	}
}

export function parseJsonQuestions(source, options = {}) {
	const parsed = typeof source === "string" ? tryParseJson(source) : source;
	const warnings = [];
	let questions = [];
	let bankRaw = null;

	if (Array.isArray(parsed)) {
		questions = parsed;
		bankRaw = { questions: parsed };
	} else if (parsed && typeof parsed === "object") {
		if (Array.isArray(parsed.questions)) {
			questions = parsed.questions;
			bankRaw = parsed;
		} else if (Array.isArray(parsed.items)) {
			questions = parsed.items;
			bankRaw = { ...parsed, questions: parsed.items };
		} else if (Array.isArray(parsed.banks)) {
			questions = parsed.banks.flatMap((bank) => bank.questions || []);
			bankRaw = {
				name: parsed.banks.length === 1 ? parsed.banks[0].name : "合并导入题库",
				questions,
			};
		} else if (parsed.data && Array.isArray(parsed.data.questions)) {
			questions = parsed.data.questions;
			bankRaw = parsed.data;
		} else {
			throw new Error("JSON 中未找到 questions / items / banks 题库数组。");
		}
	}

	const preliminary = normalizeBank(bankRaw || { questions }, {
		name: options.bankName || parsed?.name || parsed?.title || "JSON 导入题库",
		category: options.category,
		sourceType: "json",
	});
	if (!preliminary.questions.length) warnings.push("JSON 中没有有效题目。");
	const missingAnswers = preliminary.questions.filter((question) => !question.answerText).length;
	if (missingAnswers) warnings.push(`${missingAnswers} 道题没有答案，可在导入后逐题补充。`);

	return {
		questions: preliminary.questions,
		papers: preliminary.papers,
		bankMeta: preliminary,
		warnings,
		profile: { format: "json", recognized: preliminary.questions.length },
	};
}

export function parseDelimited(source, delimiter) {
	const rows = [];
	let row = [];
	let value = "";
	let quoted = false;
	for (let i = 0; i < source.length; i += 1) {
		const char = source[i];
		if (quoted) {
			if (char === '"') {
				if (source[i + 1] === '"') {
					value += '"';
					i += 1;
				} else quoted = false;
			} else value += char;
			continue;
		}
		if (char === '"') {
			quoted = true;
		} else if (char === delimiter) {
			row.push(value);
			value = "";
		} else if (char === "\n") {
			row.push(value);
			rows.push(row);
			row = [];
			value = "";
		} else if (char !== "\r") {
			value += char;
		}
	}
	if (value || row.length) {
		row.push(value);
		rows.push(row);
	}
	return rows;
}

export function detectDelimiter(source) {
	const first = String(source ?? "")
		.split(/\r?\n/)
		.filter((line) => {
			const trimmed = line.trim();
			return (
				trimmed &&
				trimmed !== "#" &&
				!trimmed.startsWith("# ") &&
				!trimmed.startsWith("// ")
			);
		})
		.slice(0, 4)
		.join("\n");
	const counts = {
		"\t": (first.match(/\t/g) || []).length,
		",": (first.match(/,/g) || []).length,
		";": (first.match(/;/g) || []).length,
	};
	return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || ",";
}

function headerIndex(headers, candidates) {
	return headers.findIndex((header) => candidates.includes(header));
}

function cleanHeader(value) {
	return String(value ?? "")
		.trim()
		.toLowerCase()
		.replace(/[\s_-]+/g, "");
}

export function questionsFromMatrix(rows, options = {}) {
	const dataRows = Array.isArray(rows)
		? rows.filter((row) => {
				if (!Array.isArray(row) || !row.some((cell) => String(cell ?? "").trim())) return false;
				const first = cleanText(row[0]);
				return (
					first !== "#" &&
					!first.startsWith("# ") &&
					!first.startsWith("// ")
				);
			})
		: [];
	if (dataRows.length < 2) throw new Error("表格至少需要表头和一行题目。");
	const headers = dataRows[0].map(cleanHeader);
	const find = (candidates) => headerIndex(headers, candidates.map(cleanHeader));
	const stemIndex = find(["题干", "题目", "问题", "stem", "question", "q"]);
	if (stemIndex < 0) {
		throw new Error("表格缺少“题干 / 题目 / stem / question”列。");
	}
	const typeIndex = find(["题型", "类型", "type", "kind"]);
	const answerIndex = find(["答案", "正确答案", "参考答案", "answer", "answerkeys", "correct"]);
	const analysisIndex = find(["解析", "答案解析", "analysis", "explanation"]);
	const noteIndex = find(["备注", "校对", "说明", "note", "remark"]);
	const categoryIndex = find(["分类", "章节", "单元", "category", "unit", "chapter"]);
	const sourceIndex = find(["来源", "source", "sources"]);
	const tagIndex = find(["标签", "tag", "tags"]);
	const keywordIndex = find(["关键词", "评分关键词", "keyword", "keywords"]);
	const numberIndex = find(["题号", "序号", "number", "num", "no"]);
	const optionIndexes = [];
	for (let index = 0; index < headers.length; index += 1) {
		const header = headers[index];
		const match =
			header.match(/^(?:选项|option)?([a-h])$/) ||
			header.match(/^(?:选项|option)([1-8])$/);
		if (match) {
			const token = match[1];
			const key = /^\d$/.test(token) ? String.fromCharCode(64 + Number(token)) : token.toUpperCase();
			optionIndexes.push({ key, index });
		}
	}
	optionIndexes.sort((a, b) => a.key.localeCompare(b.key));
	if (!optionIndexes.length) {
		for (let index = 0; index < Math.min(6, headers.length); index += 1) {
			const header = headers[index];
			if (/^(?:a|b|c|d|e|f)[.．、)]$/.test(header)) {
				optionIndexes.push({ key: header[0].toUpperCase(), index });
			}
		}
	}

	const questions = [];
	const warnings = [];
	dataRows.slice(1).forEach((row, rowIndex) => {
		if (!row.some((cell) => String(cell ?? "").trim())) return;
		const stem = cleanText(row[stemIndex]);
		if (!stem) return;
		const options = optionIndexes
			.map(({ key, index }) => ({ key, text: cleanText(row[index]) }))
			.filter((option) => option.text);
		const answer = cleanText(row[answerIndex]);
		const raw = {
			number: Number(row[numberIndex]) || rowIndex + 1,
			type: typeIndex >= 0 ? row[typeIndex] : options.length ? undefined : "short",
			stem,
			options,
			answer,
			answerText: !options.length ? answer : "",
			explanation: analysisIndex >= 0 ? row[analysisIndex] : "",
			note: noteIndex >= 0 ? row[noteIndex] : "",
			category: categoryIndex >= 0 ? row[categoryIndex] : options.category || "",
			sources: sourceIndex >= 0 ? row[sourceIndex] : "",
				tags: tagIndex >= 0 ? row[tagIndex] : "",
				keywords: keywordIndex >= 0 ? row[keywordIndex] : "",
		};
		const question = normalizeQuestion(raw, rowIndex, options);
		if (options.length && !question.answerKeys.length)
			warnings.push(`第 ${rowIndex + 2} 行没有识别到有效答案。`);
		if (!question.answerText && !question.answerKeys.length)
			warnings.push(`第 ${question.number} 题缺少答案。`);
		questions.push(question);
	});
	if (!questions.length) warnings.push("表格中没有有效数据行。");
	return { questions, warnings, profile: { format: "table", recognized: questions.length } };
}

export function parseCsvQuestions(source, options = {}) {
	const clean = String(source ?? "").replace(/^\uFEFF/, "");
	const delimiter = options.delimiter || detectDelimiter(clean);
	const rows = parseDelimited(clean, delimiter);
	return questionsFromMatrix(rows, options);
}

function parseJsLiteralAt(source, start = 0) {
	const text = String(source ?? "");
	let index = start;
	const fail = (message) => {
		throw new Error(`${message}（位置 ${index}）`);
	};
	const skip = () => {
		while (index < text.length) {
			if (/\s/.test(text[index])) {
				index += 1;
			} else if (text.startsWith("//", index)) {
				const end = text.indexOf("\n", index + 2);
				index = end < 0 ? text.length : end + 1;
			} else if (text.startsWith("/*", index)) {
				const end = text.indexOf("*/", index + 2);
				if (end < 0) fail("注释未闭合");
				index = end + 2;
			} else {
				break;
			}
		}
	};
	const parseString = () => {
		const quote = text[index];
		index += 1;
		let result = "";
		while (index < text.length) {
			const char = text[index];
			index += 1;
			if (char === quote) return result;
			if (char !== "\\") {
				result += char;
				continue;
			}
			if (index >= text.length) fail("字符串转义未结束");
			const escaped = text[index];
			index += 1;
			const simple = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", 0: "\0" };
			if (Object.prototype.hasOwnProperty.call(simple, escaped)) {
				result += simple[escaped];
			} else if (escaped === "\n") {
				/* line continuation */
			} else if (escaped === "x") {
				const hex = text.slice(index, index + 2);
				if (!/^[0-9a-f]{2}$/i.test(hex)) fail("无效的十六进制转义");
				result += String.fromCharCode(Number.parseInt(hex, 16));
				index += 2;
			} else if (escaped === "u") {
				if (text[index] === "{") {
					const end = text.indexOf("}", index + 1);
					if (end < 0) fail("Unicode 转义未闭合");
					const hex = text.slice(index + 1, end);
					if (!/^[0-9a-f]{1,6}$/i.test(hex)) fail("无效的 Unicode 转义");
					result += String.fromCodePoint(Number.parseInt(hex, 16));
					index = end + 1;
				} else {
					const hex = text.slice(index, index + 4);
					if (!/^[0-9a-f]{4}$/i.test(hex)) fail("无效的 Unicode 转义");
					result += String.fromCharCode(Number.parseInt(hex, 16));
					index += 4;
				}
			} else {
				result += escaped;
			}
		}
		return fail("字符串未闭合");
	};
	const parseIdentifier = () => {
		const match = text.slice(index).match(/^[A-Za-z_$][\w$]*/);
		if (!match) fail("缺少标识符");
		index += match[0].length;
		return match[0];
	};
	const parseValue = (depth = 0) => {
		if (depth > 80) fail("嵌套层级过深");
		skip();
		const char = text[index];
		if (char === '"' || char === "'" || char === "`") {
			if (char === "`" && text.slice(index).includes("${")) fail("不支持模板字符串插值");
			return parseString();
		}
		if (char === "[") {
			index += 1;
			const result = [];
			skip();
			while (index < text.length && text[index] !== "]") {
				result.push(parseValue(depth + 1));
				skip();
				if (text[index] === ",") {
					index += 1;
					skip();
					continue;
				}
				if (text[index] !== "]") fail("数组缺少逗号");
			}
			if (text[index] !== "]") fail("数组未闭合");
			index += 1;
			return result;
		}
		if (char === "{") {
			index += 1;
			const result = {};
			skip();
			while (index < text.length && text[index] !== "}") {
				skip();
				let key;
				if (text[index] === '"' || text[index] === "'") key = parseString();
				else {
					const keyMatch = text.slice(index).match(/^-?(?:\d+(?:\.\d+)?|[A-Za-z_$][\w$]*)/);
					if (!keyMatch) fail("对象键名无效");
					key = keyMatch[0];
					index += key.length;
				}
				skip();
				if (text[index] !== ":") fail("对象键缺少冒号");
				index += 1;
				result[key] = parseValue(depth + 1);
				skip();
				if (text[index] === ",") {
					index += 1;
					skip();
					continue;
				}
				if (text[index] !== "}") fail("对象缺少逗号");
			}
			if (text[index] !== "}") fail("对象未闭合");
			index += 1;
			return result;
		}
		const numberMatch = text.slice(index).match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i);
		if (numberMatch) {
			index += numberMatch[0].length;
			return Number(numberMatch[0]);
		}
		const identifier = parseIdentifier();
		if (identifier === "true") return true;
		if (identifier === "false") return false;
		if (identifier === "null") return null;
		if (identifier === "undefined") return undefined;
		return fail(`不支持的表达式 ${identifier}`);
	};
	skip();
	const value = parseValue();
	return { value, end: index };
}

function extractNamedLiteral(script, names) {
	const wanted = Array.isArray(names) ? names : [names];
	for (const name of wanted) {
		const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		const patterns = [
			new RegExp(`(?:const|let|var)\\s+${escaped}\\s*=`),
			new RegExp(`(?:window\\.)?${escaped}\\s*=`),
		];
		for (const pattern of patterns) {
			const match = pattern.exec(script);
			if (!match) continue;
			try {
				const parsed = parseJsLiteralAt(script, match.index + match[0].length);
				return { name, value: parsed.value };
			} catch {
				/* Try the next candidate or name. */
			}
		}
	}
	return null;
}

function decodeHtmlText(value) {
	return String(value ?? "")
		.replace(/<[^>]+>/g, " ")
		.replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
		.replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Number(number)))
		.replace(/&nbsp;/gi, " ")
		.replace(/&amp;/gi, "&")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&quot;/gi, '"')
		.replace(/&#39;|&apos;/gi, "'")
		.replace(/\s+/g, " ")
		.trim();
}

function htmlTitle(source) {
	const matched = String(source ?? "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
	const title = decodeHtmlText(matched?.[1] || "");
	return title.split(/\s+[·|—-]\s+/)[0]?.trim() || title;
}

function legacyHtmlQuestions(items, extras, options) {
	const aliases = extras.aliases && typeof extras.aliases === "object" ? extras.aliases : {};
	const questions = [];
	for (let index = 0; index < items.length; index += 1) {
		const item = items[index];
		if (!item || typeof item !== "object") continue;
		if (item.t && item.q !== undefined) {
			const keys = getAnswerKeys(item, parseOptions(item.opts));
			const optionsList = parseOptions(item.opts);
			const aliasesForNumber = [
				...(aliases[item.num] || []),
				...(item.raw !== item.num ? aliases[item.raw] || [] : []),
			];
			let type = "short";
			if (item.t === "f") type = "blank";
			else if (item.t === "c") type = keys.length > 1 ? "multiple" : "single";
			else if (item.t === "j") type = "judge";
			else if (item.t === "e") type = "essay";
			const answers = Array.isArray(item.a) ? item.a.map(String) : [];
			const pages = Array.isArray(item.p) ? item.p : item.p ? [item.p] : [];
			const answerText =
				optionsList.length && keys.length
					? keys
							.map((key) => {
								const found = optionsList.find((option) => option.key === key);
								return found ? `${key}. ${found.text}` : key;
							})
							.join("；")
					: answers.join(type === "blank" ? "；" : "\n");
			questions.push(
				normalizeQuestion(
					{
						id: item.id !== undefined ? String(item.id) : undefined,
						number: item.num ?? index + 1,
						rawNumber: item.raw ?? item.num ?? index + 1,
						type,
						originalType: item.t,
						keywords: item.keys,
						stem: item.q,
						options: optionsList,
						answerKeys: keys,
						answerText,
						blanks:
							type === "blank"
								? answers.map((answer, blankIndex) => ({
										accepted: [
											...new Set(
												[answer, ...(aliasesForNumber[blankIndex] || [])]
													.map(cleanText)
													.filter(Boolean),
											),
										],
									}))
								: [],
						explanation: item.explanation ?? item.analysis ?? "",
						note: item.note ?? item.remark ?? "",
						category: item.category ?? options.category ?? "",
						sources: Array.isArray(item.sources)
							? item.sources
							: item.source
								? [item.source]
								: ["原卷文字版"],
						media: normalizeMedia(item, extras.figures),
						tags: pages.map((page) => `原卷第${page}页`),
					},
					index,
				),
			);
		} else if (item.stem !== undefined || item.question !== undefined || item.q !== undefined) {
			questions.push(normalizeQuestion(item, index, options));
		}
	}
	return questions;
}

function htmlBlockText(doc) {
	const chunks = [];
	const skipped = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "CANVAS", "NAV", "HEADER", "FOOTER", "FORM", "BUTTON"]);
	const blocks = new Set(["P", "DIV", "SECTION", "ARTICLE", "LI", "TR", "H1", "H2", "H3", "H4", "H5", "H6", "DT", "DD", "BLOCKQUOTE", "PRE"]);
	const walk = (node) => {
		if (node.nodeType === 3) {
			chunks.push(node.nodeValue || "");
			return;
		}
		if (node.nodeType !== 1) return;
		const name = String(node.nodeName || "").toUpperCase();
		if (skipped.has(name)) return;
		if (name === "BR") {
			chunks.push("\n");
			return;
		}
		if (name === "TD" || name === "TH") chunks.push("\t");
		if (blocks.has(name)) chunks.push("\n");
		for (const child of node.childNodes) walk(child);
		if (blocks.has(name)) chunks.push("\n");
	};
	if (doc.body) walk(doc.body);
	return cleanText(chunks.join("")).replace(/[ \t]+\n/g, "\n");
}

function questionsFromHtmlData(raw, options, strategy, title, warnings) {
	const sourceName = options.fileName || options.bankName || title || "HTML 导入题库";
	let bankInput = raw;
	if (Array.isArray(raw)) bankInput = { questions: raw };
	else if (raw && typeof raw === "object" && !Array.isArray(raw.questions) && Array.isArray(raw.data)) {
		bankInput = { ...raw, questions: raw.data };
	}
	if (bankInput?.meta?.papers && !Array.isArray(bankInput.papers)) {
		bankInput = {
			...bankInput,
			papers: bankInput.meta.papers.map((paper, index) => ({
				id: paper.id || `paper-${index + 1}`,
				title: paper.title || `试卷 ${index + 1}`,
				description: [paper.subtitle, paper.note].filter(Boolean).join(" · "),
				durationMin: paper.durationMin || paper.duration || 90,
				fullScore: paper.fullScore || paper.full_score || 100,
				questionIds: paper.questionIds || paper.ids || [],
			})),
		};
	}
	const legacy = Array.isArray(bankInput?.questions)
		? bankInput.questions.some((item) => item && typeof item === "object" && item.t && item.q !== undefined)
		: false;
	if (legacy) {
		const legacyOptions = {
			...options,
			category:
				options.category ||
				(/入党考试|党课培训/.test(`${title} ${options.fileName || ""} ${options.bankName || ""}`)
					? "党课培训试题库"
					: ""),
		};
		const questions = legacyHtmlQuestions(
			bankInput.questions,
			options.extras || {},
			legacyOptions,
		);
		const bank = normalizeBank(
			{
				id: options.bankId || `html-${stableHash(sourceName)}`,
				name: options.bankName || title || options.fileName?.replace(/\.html?$/i, "") || "HTML 导入题库",
				description: options.description || `从 HTML 页面读取的题库（${strategy}）。`,
				subject: options.subject || title || "综合学习",
				icon: "book-open-check",
				sourceMeta: { format: "html", strategy, fileName: options.fileName || "" },
				questions,
				papers: [],
			},
			{ id: options.bankId },
		);
		if (!bank.questions.length) warnings.push("HTML 内嵌题库中没有识别到有效题目。");
		return bank;
	}
	const bank = normalizeBank(
		{
			...(Array.isArray(bankInput) ? { questions: bankInput } : bankInput),
			id: options.bankId || bankInput?.id || `html-${stableHash(sourceName)}`,
			name: options.bankName || bankInput?.name || title || options.fileName?.replace(/\.html?$/i, "") || "HTML 导入题库",
			description:
				options.description ||
				bankInput?.description ||
				bankInput?.meta?.description ||
				`从 HTML 页面读取的题库（${strategy}）。`,
			subject: options.subject || bankInput?.subject || bankInput?.meta?.subject || title || "综合学习",
			icon: bankInput?.icon || "book-open-check",
			sourceMeta: { ...(bankInput?.sourceMeta || {}), format: "html", strategy, fileName: options.fileName || "" },
		},
		{ id: options.bankId, figures: bankInput?.figures },
	);
	if (!bank.questions.length) warnings.push("HTML 内嵌题库中没有识别到有效题目。");
	return bank;
}

export function parseHtmlQuestions(source, options = {}) {
	const html = String(source ?? "").replace(/^\uFEFF/, "");
	const warnings = [];
	const title = htmlTitle(html);
	const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
	let strategy = "";
	let bank = null;

	for (const match of scripts) {
		const attrs = match[1] || "";
		const body = match[2]?.trim() || "";
		if (!body) continue;
		const isJson =
			/type\s*=\s*["'][^"']*json/i.test(attrs) ||
			/id\s*=\s*["'][^"']*(?:bank|question|quiz|data)[^"']*["']/i.test(attrs);
		if (isJson) {
			let parsed;
			try {
				parsed = JSON.parse(body);
			} catch {
				try {
					parsed = parseJsLiteralAt(body).value;
				} catch {
					continue;
				}
			}
			if (
				Array.isArray(parsed) ||
				(parsed && typeof parsed === "object" && (Array.isArray(parsed.questions) || Array.isArray(parsed.items)))
			) {
				const candidate = questionsFromHtmlData(
					parsed,
					{ ...options, extras: {} },
					"embedded-json",
					title,
					warnings,
				);
				if (candidate.questions.length) {
					bank = candidate;
					strategy = "embedded-json";
					break;
				}
			}
		}

		const names = ["DB", "QUESTIONS", "QUESTION_BANK", "QUIZ_BANK", "questionBank", "quizData", "bankData", "DATA"];
		const extracted = extractNamedLiteral(body, names);
		if (extracted) {
			const value = extracted.value;
			const candidate = questionsFromHtmlData(
				value,
				{
					...options,
					extras: {
						aliases: extractNamedLiteral(body, ["aliases", "ALIASES"])?.value || {},
						refs: extractNamedLiteral(body, ["REFS"])?.value || {},
					},
				},
				`script-${extracted.name}`,
				title,
				warnings,
			);
			if (candidate.questions.length) {
				bank = candidate;
				strategy = `script-${extracted.name}`;
				break;
			}
		}
	}

	if (!bank && typeof DOMParser !== "undefined") {
		try {
			const doc = new DOMParser().parseFromString(html, "text/html");
			const text = htmlBlockText(doc);
			if (text) {
				const parsed = parseTextQuestions(text, {
					...options,
					sourceName: options.fileName || options.bankName || title || "HTML 页面",
				});
				if (parsed.questions.length) {
					strategy = "visible-text";
					bank = normalizeBank(
						{
							id: options.bankId || `html-${stableHash(options.fileName || text)}`,
							name:
								options.bankName ||
								title ||
								options.fileName?.replace(/\.html?$/i, "") ||
								"HTML 导入题库",
							description: options.description || "从 HTML 页面可见题目文字解析。",
							subject: options.subject || title || "综合学习",
							icon: "book-open-check",
							sourceMeta: { format: "html", strategy, fileName: options.fileName || "" },
							questions: parsed.questions,
							papers: [],
						},
						{ id: options.bankId },
					);
					warnings.push(...parsed.warnings);
				}
			}
		} catch {
			/* Fall through to the readable error below. */
		}
	}

	if (!bank?.questions?.length) {
		const error = new Error(
			"没有在 HTML 中识别到题库。支持内嵌 bank-data JSON、常见 DB 题目数组，或含题号/选项/答案的可见文字页面。",
		);
		error.warnings = warnings;
		throw error;
	}
	warnings.unshift("HTML 中的脚本不会执行，只读取静态题库数据或可见题目文字。");
	const questions = bank.questions.map((question) => ({
		...question,
		sources: question.sources.length ? question.sources : [options.fileName || "HTML 导入"],
	}));
	return {
		questions,
		papers: bank.papers,
		bankMeta: { ...bank, questions },
		warnings,
		profile: { format: "html", strategy, recognized: questions.length },
	};
}

function parseXml(source, label) {
	if (typeof DOMParser === "undefined") throw new Error("当前环境不支持 XML 解析。");
	const doc = new DOMParser().parseFromString(source, "application/xml");
	if (doc.querySelector("parsererror")) throw new Error(`${label} 文件结构损坏。`);
	return doc;
}

function localName(element) {
	return element.localName || element.nodeName.split(":").at(-1);
}

export async function extractDocxText(file) {
	const { strFromU8, unzipSync } = await import("../vendor/fflate.mjs");
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (bytes.byteLength > 30 * 1024 * 1024) {
		throw new Error("DOCX 文件超过 30 MB，请拆分或压缩后再导入。");
	}
	const archive = unzipSync(bytes);
	const entries = Object.values(archive);
	const totalBytes = entries.reduce((sum, entry) => sum + (entry?.byteLength || 0), 0);
	if (entries.length > 5000 || totalBytes > 80 * 1024 * 1024) {
		throw new Error("DOCX 内部内容过大或结构异常，已拒绝解压以避免浏览器内存不足。");
	}
	const documentBytes = archive["word/document.xml"];
	if (!documentBytes) throw new Error("未找到 word/document.xml，可能不是有效的 DOCX 文件。");
	const doc = parseXml(strFromU8(documentBytes), "DOCX");
	const body = [...doc.documentElement.children].find((node) => localName(node) === "body");
	if (!body) throw new Error("DOCX 正文为空。");
	const lines = [];

	const paragraphText = (paragraph) => {
		const chunks = [];
		const walk = (node) => {
			const name = localName(node);
			if (name === "t") chunks.push(node.textContent || "");
			else if (name === "tab") chunks.push("\t");
			else if (name === "br" || name === "cr") chunks.push("\n");
			else for (const child of node.children || []) walk(child);
		};
		walk(paragraph);
		return cleanText(chunks.join("")).replace(/\n+/g, " ");
	};

	const writeBlock = (node) => {
		const name = localName(node);
		if (name === "p") {
			const text = paragraphText(node);
			if (text) lines.push(text);
			return;
		}
		if (name === "tbl") {
			const rows = [...node.children].filter((child) => localName(child) === "tr");
			for (const row of rows) {
				const cells = [...row.children]
					.filter((child) => localName(child) === "tc")
					.map((cell) =>
						[...cell.children]
							.filter((child) => localName(child) === "p")
							.map(paragraphText)
							.filter(Boolean)
							.join(" "),
					);
				if (cells.length) lines.push(cells.join("\t"));
			}
			return;
		}
		for (const child of node.children || []) writeBlock(child);
	};

	for (const child of body.children) writeBlock(child);
	return lines.join("\n");
}

function xlsxCellText(cell, sharedStrings) {
	const type = cell.getAttribute("t");
	if (type === "inlineStr") {
		return [...cell.getElementsByTagName("*")]
			.filter((node) => localName(node) === "t")
			.map((node) => node.textContent || "")
			.join("");
	}
	const valueNode = [...cell.children].find((node) => localName(node) === "v");
	const value = valueNode?.textContent ?? "";
	if (type === "s") return sharedStrings[Number(value)] ?? "";
	return value;
}

function columnNumber(reference) {
	const letters = String(reference || "").match(/[A-Z]+/i)?.[0]?.toUpperCase() || "A";
	let value = 0;
	for (const char of letters) value = value * 26 + char.charCodeAt(0) - 64;
	return Math.max(0, value - 1);
}

export async function extractXlsxRows(file) {
	const { strFromU8, unzipSync } = await import("../vendor/fflate.mjs");
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (bytes.byteLength > 30 * 1024 * 1024) {
		throw new Error("XLSX 文件超过 30 MB，请拆分或压缩后再导入。");
	}
	const archive = unzipSync(bytes);
	const entries = Object.values(archive);
	const totalBytes = entries.reduce((sum, entry) => sum + (entry?.byteLength || 0), 0);
	if (entries.length > 5000 || totalBytes > 80 * 1024 * 1024) {
		throw new Error("XLSX 内部内容过大或结构异常，已拒绝解压以避免浏览器内存不足。");
	}
	const sheetEntry =
		Object.keys(archive)
			.filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
			.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0] ||
		Object.keys(archive).find((name) => name === "xl/worksheets/sheet1.xml");
	if (!sheetEntry) throw new Error("未找到工作表，可能不是有效的 XLSX 文件。");

	let sharedStrings = [];
	if (archive["xl/sharedStrings.xml"]) {
		const sharedDoc = parseXml(strFromU8(archive["xl/sharedStrings.xml"]), "XLSX sharedStrings");
		sharedStrings = [...sharedDoc.getElementsByTagName("*")]
			.filter((node) => localName(node) === "si")
			.map((item) =>
				[...item.getElementsByTagName("*")]
					.filter((node) => localName(node) === "t")
					.map((node) => node.textContent || "")
					.join(""),
			);
	}

	const sheetDoc = parseXml(strFromU8(archive[sheetEntry]), "XLSX sheet");
	const rows = [];
	for (const rowNode of [...sheetDoc.getElementsByTagName("*")].filter(
		(node) => localName(node) === "row",
	)) {
		const row = [];
		let sequential = 0;
		for (const cell of [...rowNode.children].filter((node) => localName(node) === "c")) {
			const index = cell.getAttribute("r") ? columnNumber(cell.getAttribute("r")) : sequential;
			row[index] = xlsxCellText(cell, sharedStrings);
			sequential = index + 1;
		}
		rows.push(Array.from(row, (cell) => cell ?? ""));
	}
	return rows;
}

export async function parseImportFile(file, options = {}) {
	const name = String(file?.name || "文件");
	const lower = name.toLowerCase();
	if (lower.endsWith(".doc") || lower.endsWith(".xls"))
		throw new Error("旧版 .doc / .xls 暂不支持，请先另存为 .docx / .xlsx 或 CSV。");
	if (lower.endsWith(".pdf"))
		throw new Error("当前轻量导入不直接解析 PDF，请复制文字或先转换为 DOCX / TXT。");
	if (lower.endsWith(".docx")) {
		const text = await extractDocxText(file);
		const parsed = parseTextQuestions(text, { ...options, sourceName: name });
		return { ...parsed, extractedText: text, profile: { ...parsed.profile, format: "docx" } };
	}
	if (lower.endsWith(".xlsx")) {
		const rows = await extractXlsxRows(file);
		const parsed = questionsFromMatrix(rows, options);
		return { ...parsed, rows, profile: { ...parsed.profile, format: "xlsx" } };
	}

	const text = await file.text();
	if (lower.endsWith(".html") || lower.endsWith(".htm")) {
		const parsed = parseHtmlQuestions(text, {
			...options,
			fileName: name,
			bankName: options.bankName || htmlTitle(text) || name.replace(/\.html?$/i, ""),
		});
		return { ...parsed, extractedText: text };
	}
	if (lower.endsWith(".json")) {
		const parsed = parseJsonQuestions(text, { ...options, bankName: options.bankName || name.replace(/\.json$/i, "") });
		return { ...parsed, extractedText: text };
	}
	if (lower.endsWith(".csv") || lower.endsWith(".tsv")) {
		const parsed = parseCsvQuestions(text, {
			...options,
			delimiter: lower.endsWith(".tsv") ? "\t" : undefined,
		});
		return { ...parsed, extractedText: text };
	}
	if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".text")) {
		const parsed = parseTextQuestions(text, { ...options, sourceName: name });
		return { ...parsed, extractedText: text, profile: { ...parsed.profile, format: "txt" } };
	}
	throw new Error("暂不支持此文件格式；可导入 HTML、TXT、JSON、CSV、TSV、DOCX 或 XLSX。");
}

export function parseAnswerSheet(source) {
	const cleaned = String(source ?? "")
		.replace(/^\uFEFF/, "")
		.replace(/\r\n?/g, "\n");
	const matches = [
		...cleaned.matchAll(/(?:^|\n)\s*(?:第\s*)?(\d+)\s*(?:题)?\s*[.．、:：)）]\s*(?:答案\s*[:：]?\s*)?([^\n]+)/g),
	];
	const answers = new Map();
	for (const match of matches) {
		const number = Number(match[1]);
		const value = cleanText(match[2]).replace(/^答案\s*[:：]\s*/, "");
		if (number > 0 && value) answers.set(number, value);
	}
	if (answers.size === 1 && matches.length === 1) {
		const global = [
			...cleaned.matchAll(/(\d+)\s*[.．、:：)）]\s*(?:答案\s*[:：]?\s*)?([A-HＡ-Ｈ](?:[\s,，、/]*[A-HＡ-Ｈ])*)/gi),
		];
		for (const match of global) answers.set(Number(match[1]), match[2].trim());
	}
	return answers;
}

export function mergeAnswerSheet(questions, answerSource) {
	const answerMap = parseAnswerSheet(answerSource);
	const orderedAnswers = [...answerMap.entries()].sort((a, b) => a[0] - b[0]).map((entry) => entry[1]);
	const warnings = [];
	const merged = questions.map((question, index) => {
		const answer = answerMap.get(question.number) ?? orderedAnswers[index] ?? "";
		if (!answer) {
			warnings.push(`第 ${question.number} 题未找到对应答案。`);
			return question;
		}
		const keys = question.options.length
			? getAnswerKeys({ answer }, question.options)
			: [];
		const type =
			question.options.length && keys.length
				? keys.length > 1
					? "multiple"
					: "single"
				: question.type;
		const answerText =
			question.options.length && keys.length
				? keys
						.map((key) => {
							const found = question.options.find((option) => option.key === key);
							return found ? `${key}. ${found.text}` : key;
						})
						.join("；")
				: answer;
		return normalizeQuestion(
			{
				...question,
				type,
				answerKeys: keys,
				answerText,
				blanks: type === "blank" ? normalizeBlanks({}, answerText) : question.blanks,
			},
			index,
		);
	});
	return { questions: merged, warnings, matched: answerMap.size };
}

export function stringifyQuestionsTxt(bank, includeAnswers = true) {
	const lines = [`# ${bank.name}`, ""];
	const typeIndex = new Map(TYPE_ORDER.map((type, index) => [type, index]));
	const questions = [...bank.questions].sort(
		(a, b) => (typeIndex.get(a.type) ?? 99) - (typeIndex.get(b.type) ?? 99) || a.number - b.number,
	);
	for (const question of questions) {
		lines.push(
			`${question.number}. [${TYPE_LABELS[question.type] || "题目"}] ${question.stem.replace(/\s*\n+\s*/g, " ")}`,
		);
		for (const option of question.options)
			lines.push(`${option.key}. ${option.text.replace(/\s*\n+\s*/g, " ")}`);
		if (includeAnswers && question.answerText) {
			const compactKeys =
				question.answerKeys.length && ["single", "multiple", "judge"].includes(question.type)
					? question.answerKeys.join("")
					: "";
			lines.push(`答案：${compactKeys || question.answerText.replace(/\n/g, "|")}`);
		}
		if (includeAnswers && question.keywords?.length) lines.push(`关键词：${formatKeywords(question.keywords)}`);
		if (includeAnswers && question.explanation) lines.push(`解析：${question.explanation.replace(/\n/g, " ")}`);
		if (includeAnswers && question.note) lines.push(`备注：${question.note.replace(/\n/g, " ")}`);
		if (question.category) lines.push(`分类：${question.category}`);
		if (question.sources.length) lines.push(`来源：${question.sources.join("、")}`);
		if (question.tags?.length) lines.push(`标签：${question.tags.join("、")}`);
		lines.push("");
	}
	return lines.join("\n").trim();
}

export const IMPORT_TEMPLATES = {
	standard: `# ============================================================
# 知问题库 · 标准 TXT 导入模板
# ============================================================
# 以 # 开头的行都是注释，导入时会自动忽略。
#
# 一题的基本结构：
#   1. [题型] 题干
#   A. 选项内容
#   B. 选项内容
#   答案：必填
#   解析：可选，可多行
#   关键词：可选，仅简答题、论述题用于自动估分
#   分类：可选，每道题所属的章节或知识点
#   来源：可选，多个值用顿号隔开
#   标签：可选，多个值用顿号隔开
#   备注：可选，校对说明或记忆提示
#
# 填写规则：
#   题型：单选题 / 多选题 / 判断题 / 填空题 / 简答题 / 论述题
#   单选答案：A；多选答案：ABC；判断答案：A/B 或 正确/错误
#   判断题可省略 A、B 选项，直接写“答案：正确”或“答案：错误”
#   多空填空题：每个 ____ 对应一个答案，多个空用 | 分隔
#   简答、论述答案：写一行，或在“答案：”后换行分点写
#   关键词：| 分隔不同要点，顿号表示同一要点中都要答到，/ 分隔同义词
#           例：目标、计划|复盘/回顾
#   分类优先级：单题“分类：” > 批量“## 分类：” > 页面上的“默认分类”
#           单题分类写在题目末尾；批量分类写在题目开始前，单独一行“## 分类：章节名”
#   来源/标签示例：来源：2026期末考试；标签：基础、易错
#
# ---------- 示例 1：单选题（展示全部可选字段） ----------
1. [单选题] 中国共产党成立的时间是？
A. 1920年7月
B. 1921年7月
C. 1922年7月
D. 1949年10月
答案：B
解析：中国共产党第一次全国代表大会于1921年7月召开。
分类：党史基础
来源：示例题库
标签：基础、必背

# ---------- 示例 2：多选题 ----------
2. [多选题] 下列哪些属于题干要求的内容？
A. 第一个要点
B. 第二个要点
C. 第三个要点
D. 无关内容
答案：ABC
解析：说明正确选项的依据。
分类：政治理论
标签：多选、易错

# ---------- 示例 3：填空题 ----------
# 题干里有两个 ____，答案就要按顺序给两个空，用 | 分隔。
3. [填空题] 党的根本组织原则是____，最高理想和最终目标是____。
答案：民主集中制|实现共产主义
解析：按题干顺序填写每个空。
分类：党章基础

# ---------- 示例 4：判断题 ----------
# 也可以删掉 A、B 两行，直接写“答案：正确”或“答案：错误”。
4. [判断题] 学习需要持续复习。
A. 正确
B. 错误
答案：A
解析：间隔复习有助于形成长期记忆。
分类：学习方法

# ---------- 示例 5：简答题 ----------
5. [简答题] 如何安排复习？
答案：制定计划|定期复盘
关键词：计划|复盘/回顾
解析：关键词用于自动估分，可按要点分条背诵。
分类：学习方法
来源：示例题库

# ---------- 示例 6：论述题 ----------
# “答案：”后可以换行分点书写。下面没有单题“分类：”，
# 因此会使用上面的批量分类“综合应用”。
## 分类：综合应用
6. [论述题] 结合经历谈谈如何改进学习方法。
答案：
第一，先确定目标，再制定可执行的计划。
第二，通过练习发现问题，联系实际检验理解。
第三，最后复盘改进，针对薄弱点持续巩固。
关键词：学习目标|联系实际、练习/检验|复盘/回顾
解析：答案和关键词都可以按要点多行书写。
备注：备注、解析、分类、来源、标签都可以按需省略。`,
	compact: `# 紧凑模板：适合从聊天记录、笔记或短文本快速整理。
# 只保留题号、题型、题干、选项和答案；“分类：”“解析：”写在题目末尾即可。
# 多选写 ABC，多个空用 | 分隔；以 # 开头的行都是注释，导入时忽略。
1.党的根本宗旨是什么？
A.全心全意为人民服务
B.追求个人利益
答案:A
解析:党的根本宗旨是全心全意为人民服务。
分类:党政基础
2.【多选】下列属于四项基本原则的有？
A.坚持社会主义道路
B.坚持人民民主专政
C.坚持中国共产党的领导
D.以上都不是
答案:ABC
分类:政治理论
3.【填空】党的最高理想和最终目标是____。
答案:实现共产主义
分类:党章基础
4.【判断】预备党员没有表决权、选举权和被选举权。
答案:正确
解析:预备党员同样享有表决权、选举权和被选举权。`,
	subjective: `# 主观题模板：简答与论述按要点写参考答案。
# 答案可以写一行，也可以在“答案：”后换行分点写。
# 关键词：| 分隔不同要点，顿号分隔同一要点中的必答词，/ 分隔同义词。
# 分类、来源、备注都是可选字段，按需添加或删除。
1. [简答题] 简述制定学习计划时应考虑的因素。
答案：目标范围|时间安排|薄弱环节|复盘周期
关键词：目标|时间|薄弱环节|复盘/回顾
分类：学习方法

2. [论述题] 结合自身实际，谈谈如何把理论学习转化为实际行动。
答案：
第一，明确学习目标，制定可执行的计划。
第二，联系实际，在学习与工作中检验理解。
第三，定期复盘，针对薄弱点持续改进。
关键词：学习目标|联系实际、检验/实践|复盘/回顾
分类：综合应用
备注：可在这里补充评分标准或校对说明。`,
	dualQuestions: `# 题目卷模板：题号必须与答案卷对应。
# 每题可以写题干、选项，以及可选的解析、分类、来源、标签。
1. 中国共产党成立于哪一年？
A. 1920年
B. 1921年
C. 1922年
D. 1949年
分类：党史基础

2. 下列哪些属于题干要求的内容？
A. 第一项
B. 第二项
C. 第三项
D. 第四项
分类：政治理论

3. 党的根本组织原则是____。
分类：党章基础`,
	dualAnswers: `# 答案卷模板：一行一题，题号与题目卷一一对应。
# 支持 B、ABC、民主集中制等答案；以 # 开头的行是注释。
1. B
2. ABC
3. 民主集中制`,
	json: JSON.stringify(
		{
			_comment: [
				"以下说明字段导入时会忽略；JSON 文件本身不支持 // 注释，所以放在 _comment 中。",
				"必填字段：id、number、type、stem、answerText 或 options/answerKeys。",
				"type 可写 single、multiple、judge、blank、short、essay。",
				"category 是单题分类，优先级高于页面上的“默认分类”。",
				"sources、tags 可写字符串或数组；tags 多个值推荐用数组。",
				"keywords 用于简答和论述，可写字符串（写法同 TXT）或关键词数组。",
				"blanks 用于填空题，每个空对象的 accepted 数组表示等价答案。",
				"note 可写校对、记忆提示等备注；media 可放题目配图。",
			],
			id: "demo-bank",
			name: "JSON 示例题库",
			description: "可直接导入或继续扩展的规范化题库。",
			subject: "通用示例",
			questions: [
				{
					id: "demo-1",
					number: 1,
					type: "single",
					stem: "示例单选题的题干是什么？",
					options: [
						{ key: "A", text: "正确选项" },
						{ key: "B", text: "干扰项一" },
						{ key: "C", text: "干扰项二" },
					],
					answerKeys: ["A"],
					answerText: "A. 正确选项",
					explanation: "在解析中说明判断依据。",
					category: "示例章节",
					sources: ["JSON 模板"],
					tags: ["基础", "示例"],
					note: "备注字段用于记录校对或记忆提示。",
				},
				{
					id: "demo-2",
					number: 2,
					type: "blank",
					stem: "填空题用____标记空格，多个空可以用分隔符分别给出答案。",
					answerKeys: [],
					answerText: "下划线|分隔符",
					blanks: [
						{ accepted: ["下划线", "空格线"] },
						{ accepted: ["分隔符"] },
					],
					explanation: "每个空格可包含多个等价答案。",
					category: "示例章节",
					sources: ["JSON 模板"],
					tags: ["填空题"],
				},
				{
					id: "demo-3",
					number: 3,
					type: "short",
					stem: "简述安排复习时应考虑哪些因素。",
					options: [],
					answerKeys: [],
					answerText:
						"制定明确目标。\n安排固定时间。\n识别薄弱环节。\n定期复盘。",
					keywords: "目标|时间安排|薄弱环节|复盘/回顾",
					explanation: "关键词用于自动估分，同义表达用斜杠分隔。",
					category: "学习方法",
					sources: ["JSON 模板"],
					tags: ["主观题", "示例"],
					note: "keywords 也可写成二维数组，字符串写法更适合手工编辑。",
				},
			],
			papers: [],
		},
		null,
		2,
	),
	html: `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>HTML 示例题库</title>
</head>
<body>
  <h1>HTML 示例题库</h1>
  <p>把下面的 quiz-bank-data 替换成自己的题库 JSON，或直接使用带题号、选项、答案的可见 HTML 文本。每题可填写题干、题型、选项、答案、解析、分类、来源、标签和备注；脚本不会被执行。</p>
  <script id="quiz-bank-data" type="application/json">
${JSON.stringify(
	{
		name: "HTML 示例题库",
		description: "可直接上传 HTML 文件导入的题库示例。",
		subject: "综合示例",
		questions: [
			{
				id: "html-demo-1",
				number: 1,
				type: "single",
				stem: "HTML 文件中的单选题会怎样进入题库？",
				options: [
					{ key: "A", text: "先进入可核对预览，再确认入库" },
					{ key: "B", text: "不检查直接覆盖旧题库" },
					{ key: "C", text: "上传到第三方解析服务" },
				],
				answerKeys: ["A"],
				answerText: "A. 先进入可核对预览，再确认入库",
				explanation: "HTML 文件只作为题库来源读取，仍需预览和确认。",
				category: "HTML 导入",
				sources: ["HTML 示例"],
			},
			{
				id: "html-demo-2",
				number: 2,
				type: "multiple",
				stem: "HTML 题库支持哪些内容？",
				options: [
					{ key: "A", text: "题干与选项" },
					{ key: "B", text: "答案与解析" },
					{ key: "C", text: "分类与来源" },
					{ key: "D", text: "需要执行的脚本" },
				],
				answerKeys: ["A", "B", "C"],
				answerText: "A. 题干与选项；B. 答案与解析；C. 分类与来源",
				explanation: "导入器不会执行 HTML 中的脚本。",
				category: "HTML 导入",
				sources: ["HTML 示例"],
			},
			{
				id: "html-demo-3",
				number: 3,
				type: "blank",
				stem: "同一份 HTML 在登录后的不同设备上导入，题库 ID 会保持____。",
				answerKeys: [],
				answerText: "一致",
				blanks: [{ accepted: ["一致", "相同"] }],
				explanation: "稳定 ID 让登录用户的各科进度能够跨设备对齐。",
				category: "HTML 导入",
				sources: ["HTML 示例"],
			},
		],
		papers: [],
	},
	null,
	2,
)}
  </script>
</body>
</html>`,
	csv: `# 知问题库 · CSV / Excel 导入模板
# 第一行是表头，下面一行一题；以 # 开头的说明行导入时会自动忽略。
# 每行都可以单独填写“分类”“来源”“标签”“关键词”“备注”。
# 单选/多选/判断可在“答案”列写字母或“正确/错误”；多个空用 | 分隔。
# 关键词仅用于简答/论述：| 分隔要点，顿号表示并列，/ 分隔同义词。
题号,题型,题干,A,B,C,D,答案,解析,分类,来源,标签,关键词,备注
1,单选题,示例单选题的题干是什么？,正确选项,干扰项一,干扰项二,,A,在解析中说明判断依据。,党史基础,示例题库,基础、必背,,可在备注中写校对说明。
2,多选题,下列哪些属于正确选项？,第一项,第二项,第三项,第四项,ABC,逐项核对答案。,政治理论,示例题库,多选、易错,,
3,判断题,学习需要持续复习。,,,,,正确,判断说明。,学习方法,示例题库,,,
4,填空题,党的根本组织原则是____。,,,,,民主集中制,填写完整表述。,党章基础,示例题库,,,
5,简答题,如何安排复习？,,,,,制定计划|定期复盘,按要点作答。,学习方法,示例题库,主观题,计划|复盘/回顾,示例备注`,
};

export function templateFilename(kind) {
	return (
		{
			standard: "知问题库-标准TXT模板.txt",
			compact: "知问题库-紧凑TXT模板.txt",
			subjective: "知问题库-主观题TXT模板.txt",
			dualQuestions: "知问题库-双文件题目模板.txt",
			dualAnswers: "知问题库-双文件答案模板.txt",
			json: "知问题库-JSON模板.json",
			html: "知问题库-HTML题库模板.html",
			csv: "知问题库-表格模板.csv",
		}[kind] || "知问题库-模板.txt"
	);
}
