import { blankMatches, displayOptions, gradeWritten, shuffledKeys } from "./study.js";
import {
	BANK_ICON_NAMES,
	formatKeywords,
	parseKeywords,
	IMPORT_TEMPLATES,
	TYPE_LABELS,
	TYPE_ORDER,
	extractDocxText,
	makeId,
	mergeAnswerSheet,
	normalizeBank,
	normalizeQuestion,
	parseCsvQuestions,
	parseHtmlQuestions,
	parseImportFile,
	parseJsonQuestions,
	parseTextQuestions,
	stableId,
	stableHash,
	sortSourceList,
	stringifyQuestionsTxt,
	templateFilename,
} from "./parser.js";
import {
	DEFAULT_SETTINGS,
	activeBank,
	addHistory,
	bankStats,
	clearStoredState,
	ensureSeedBanks,
	getProgress,
	loadState,
	persistState,
	restoreSeedBank,
	shouldCheckSeedBanks,
	todayStats,
	updateProgress,
} from "./store.js";
import { createCloudController } from "./cloud.js";
import {
	markHistoryReset,
	markProgressReset,
	progressMetrics,
} from "./sync-core.js";

const app = document.querySelector("#app");
const desktopStudy = window.matchMedia("(min-width: 1121px)");

function hasDockedRail() {
	return desktopStudy.matches && !ui.study.focus;
}
const modal = document.querySelector("#modal");
const modalBody = document.querySelector("#modal-body");
const toastLayer = document.querySelector("#toast-layer");

function cloneValue(value) {
	return typeof structuredClone === "function"
		? structuredClone(value)
		: JSON.parse(JSON.stringify(value));
}

const THEMES = [
	{
		id: "cinnabar",
		name: "宣纸朱砂",
		note: "暖白纸面 · 朱砂红 · 松烟绿",
		colors: ["#f6f3ec", "#aa3027", "#315b4b", "#252722"],
	},
	{
		id: "pine",
		name: "松烟墨绿",
		note: "深松绿 · 米白纸 · 琥珀点色",
		colors: ["#eef1e9", "#285746", "#be8a38", "#1d2d26"],
	},
	{
		id: "night",
		name: "玄墨夜读",
		note: "暮黑 · 朱砂亮色 · 青瓷绿",
		colors: ["#141713", "#e06b5b", "#7fc7a5", "#eee9dd"],
	},
	{
		id: "ocean",
		name: "海盐晴空",
		note: "雾蓝底 · 深海蓝 · 珊瑚红",
		colors: ["#f1f6f8", "#17516a", "#df6658", "#1f2b31"],
	},
	{
		id: "sakura",
		name: "樱雾晨读",
		note: "浅樱粉 · 梅子红 · 青黛绿",
		colors: ["#faf2f1", "#7c354e", "#2d7867", "#30272a"],
	},
	{
		id: "mono",
		name: "铅印黑白",
		note: "新闻纸 · 墨黑 · 钴蓝批注",
		colors: ["#f4f4f0", "#1f2326", "#285ea8", "#252728"],
	},
];

const BACKGROUNDS = [
	{ id: "mountain", name: "水墨山峦", note: "默认 · 页首山水长卷" },
	{ id: "paper", name: "素纸纤维", note: "安静、克制的纸张底纹" },
	{ id: "contour", name: "等高线", note: "地图感 · 适合理科与地理" },
	{ id: "grid", name: "方格笔记", note: "淡网格 · 清晰有条理" },
	{ id: "plain", name: "纯色留白", note: "零纹理 · 专注阅读" },
	{ id: "custom", name: "自定义背景", note: "上传本地图片，仅保存在本机" },
];

const FONT_OPTIONS = {
	serif: {
		label: "宋体",
		value: 'SimSun,"宋体","Songti SC","STSong","Noto Serif CJK SC",serif',
	},
	sans: {
		label: "微软雅黑",
		value: 'var(--font-ui)',
	},
	zhongsong: { label: "华文中宋", value: "var(--font-zhongsong)" },
	fang: { label: "仿宋", value: 'FangSong,"仿宋","STFangsong","华文仿宋",serif' },
	kai: {
		label: "楷体 · 舒展",
		value: '"KaiTi","STKaiti","Kaiti SC","LXGW WenKai",serif',
	},
	mono: {
		label: "等宽 · 技术",
		value: '"Cascadia Code","JetBrains Mono","SFMono-Regular",Consolas,"Microsoft YaHei",monospace',
	},
};

const BANK_ICON_LABELS = {
	"book-open-check": "学习",
	"graduation-cap": "考试",
	landmark: "政治",
	scale: "法规",
	map: "地理",
	languages: "语言",
	calculator: "数学",
	microscope: "科学",
	"flask-conical": "化学",
	"code-2": "编程",
	"briefcase-business": "职业",
	"globe-2": "综合",
	activity: "医学",
	"shield-check": "安全",
	palette: "艺术",
	music: "音乐",
};

const BANK_ICON_OPTIONS = BANK_ICON_NAMES.map((name) => ({
	id: name,
	label: BANK_ICON_LABELS[name] || "题库",
}));

const BANK_COLORS = [
	{ id: "cinnabar", name: "朱砂", value: "#aa3027" },
	{ id: "amber", name: "琥珀", value: "#a36a1c" },
	{ id: "pine", name: "松绿", value: "#2f6b59" },
	{ id: "ocean", name: "海蓝", value: "#2f68a3" },
	{ id: "plum", name: "梅红", value: "#8a476b" },
	{ id: "clay", name: "赭石", value: "#9a5332" },
	{ id: "teal", name: "青黛", value: "#2f7479" },
	{ id: "ink", name: "墨灰", value: "#505a65" },
];

const DEFAULT_BANK_ICON = "book-open-check";
const DEFAULT_BANK_COLOR = BANK_COLORS[0].value;

let state = null;
let ui = null;
let saveTimer = 0;
let examTimer = 0;
let lastRenderedRoute = "";
let pendingConfirm = null;
let cloud = null;
const accountUi = {
	mode: "login",
	busy: false,
	message: "",
	messageKind: "",
	email: "",
	nickname: "",
};

function createUi() {
	return {
		study: {
			bankId: "",
			mode: "study",
			order: "normal",
			filter: { category: "all", type: "all", source: "all", query: "" },
			orderIds: [],
			index: 0,
			drafts: {},
			answers: {},
			optionOrders: {},
			reveals: {},
			examId: "",
			leftOpen: false,
			rightOpen: false,
			focus: false,
			paletteView: "grid",
		},
		import: {
			tab: "text",
			text: "",
			dualQuestions: "",
			dualAnswers: "",
			sourceText: "",
			fileName: "",
			profile: null,
			preview: null,
			target: "new",
			bankName: "",
			subject: "",
			description: "",
			category: "",
			sourceType: "text",
			busy: false,
			backupMode: false,
		},
		editor: {
			bankId: "",
			questionId: "",
			form: null,
			issues: [],
			lastSavedAt: "",
			search: "",
		},
		library: {
			query: "",
			filter: "all",
		},
		modal: {
			type: "",
			payload: null,
		},
		activeRoute: "dashboard",
	};
}

function $(selector, root = document) {
	return root.querySelector(selector);
}

function $$(selector, root = document) {
	return [...root.querySelectorAll(selector)];
}

function esc(value) {
	return String(value ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#039;");
}

function attr(value) {
	return esc(value).replaceAll("\n", " ");
}

function icon(name, size = 18, extra = "") {
	const px = Math.max(12, Math.min(36, Number(size) || 18));
	return `<i data-lucide="${esc(name)}" class="icon icon-${px} ${extra}" aria-hidden="true"></i>`;
}

function normalizeBankIconChoice(value) {
	return BANK_ICON_NAMES.includes(value) ? value : DEFAULT_BANK_ICON;
}

function normalizeBankColorChoice(value) {
	const color = String(value || "").toLowerCase();
	return /^#[0-9a-f]{6}$/.test(color) ? color : DEFAULT_BANK_COLOR;
}

function selectedBankColor(bank) {
	const color = String(bank?.color || "").toLowerCase();
	return BANK_COLORS.some((item) => item.value === color) ? color : DEFAULT_BANK_COLOR;
}

function bankAccentValue(bank) {
	const color = String(bank?.color || "").toLowerCase();
	return /^#[0-9a-f]{6}$/.test(color) ? color : "var(--accent)";
}

function bankStylePickerHtml(bank, { title = "新题库" } = {}) {
	const selectedIcon = normalizeBankIconChoice(bank?.icon);
	const selectedColor = selectedBankColor(bank);
	const selectedColorLabel =
		BANK_COLORS.find((item) => item.value === selectedColor)?.name || "朱砂";
	return `
		<div class="bank-style-picker" data-bank-style-picker style="--bank-accent:${attr(selectedColor)}">
			<input type="hidden" data-bank-style-icon value="${attr(selectedIcon)}">
			<input type="hidden" data-bank-style-color value="${attr(selectedColor)}">
			<div class="bank-style-preview">
				<span class="bank-style-preview-icon" data-bank-style-preview>${icon(selectedIcon, 27)}</span>
				<div>
					<b data-bank-style-preview-name>${esc(bank?.name || title)}</b>
					<small>图标与颜色会显示在题库卡片和首页。</small>
				</div>
			</div>
			<div class="bank-style-section">
				<div class="bank-style-label"><span>题库图标</span><small>选择适合科目的识别符号</small></div>
				<div class="bank-icon-picker" role="group" aria-label="选择题库图标">
					${BANK_ICON_OPTIONS.map(
						(item) => `<button type="button" class="${item.id === selectedIcon ? "active" : ""}" data-action="bank-pick-icon" data-icon="${attr(item.id)}" aria-pressed="${item.id === selectedIcon}" title="${attr(item.label)}">
							${icon(item.id, 18)}<span>${esc(item.label)}</span>
						</button>`,
					).join("")}
				</div>
			</div>
			<div class="bank-style-section">
				<div class="bank-style-label"><span>主题色</span><small data-bank-color-label>${esc(selectedColorLabel)}</small></div>
				<div class="bank-color-picker" role="group" aria-label="选择题库颜色">
					${BANK_COLORS.map(
						(item) => `<button type="button" class="${item.value === selectedColor ? "active" : ""}" data-action="bank-pick-color" data-color="${attr(item.value)}" aria-pressed="${item.value === selectedColor}" title="${esc(item.name)}" style="--swatch:${attr(item.value)}">
							<i></i><span>${esc(item.name)}</span>
						</button>`,
					).join("")}
				</div>
			</div>
		</div>
	`;
}

function refreshIcons(root = document) {
	if (window.lucide?.createIcons) {
		window.lucide.createIcons({
			root,
			attrs: { "stroke-width": 1.8, "aria-hidden": "true" },
		});
	}
}

function formatDate(value, withTime = false) {
	if (!value) return "—";
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "—";
	const options = withTime
		? { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }
		: { year: "numeric", month: "2-digit", day: "2-digit" };
	return new Intl.DateTimeFormat("zh-CN", options).format(date);
}

function formatDuration(seconds) {
	const total = Math.max(0, Math.round(Number(seconds) || 0));
	if (total < 60) return `${total} 秒`;
	const mins = Math.floor(total / 60);
	if (mins < 60) return `${mins} 分 ${total % 60} 秒`;
	return `${Math.floor(mins / 60)} 小时 ${mins % 60} 分`;
}

function dayKey(date = new Date()) {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function percent(value, total) {
	if (!total) return 0;
	return Math.max(0, Math.min(100, Math.round((value / total) * 100)));
}

function normalizedText(value) {
	return String(value ?? "")
		.toLowerCase()
		.replace(/[\s\u3000]+/g, "")
		.replace(/[，。！？、；：,.!?;:"'“”‘’（）()【】[\]<>《》|｜/\\_＿—-]+/g, "");
}

function toast(message, type = "ok") {
	if (type === "ok") toastLayer.querySelector(".toast-ok")?.remove();
	while (toastLayer.children.length >= 3) toastLayer.firstElementChild?.remove();
	const node = document.createElement("div");
	node.className = `toast toast-${type}`;
	node.innerHTML = `${icon(type === "danger" ? "circle-alert" : type === "warn" ? "info" : "circle-check", 18)}<span>${esc(message)}</span>`;
	toastLayer.append(node);
	refreshIcons(node);
	requestAnimationFrame(() => node.classList.add("show"));
	setTimeout(() => {
		node.classList.remove("show");
		setTimeout(() => node.remove(), 220);
	}, type === "ok" ? 1600 : 3200);
}

function setSaveState(label, mode = "saved") {
	const target = $("#save-state");
	if (!target) return;
	target.dataset.mode = mode;
	target.innerHTML =
		mode === "saving"
			? `${icon("loader-circle", 14, "spin")}<span>${esc(label)}</span>`
			: `${icon(mode === "error" ? "circle-alert" : "cloud-check", 14)}<span>${esc(label)}</span>`;
	refreshIcons(target);
}

function scheduleSave(delay = 260) {
	setSaveState("正在保存", "saving");
	clearTimeout(saveTimer);
	saveTimer = setTimeout(async () => {
		try {
			const result = await persistState(state);
			setSaveState(
				result.backend === "indexeddb" ? "已保存到本机" : "已保存到浏览器",
				result.ok ? "saved" : "error",
			);
			cloud?.scheduleSync();
		} catch {
			setSaveState("保存失败", "error");
			toast("保存失败，请先导出备份。", "danger");
		}
	}, delay);
}

async function flushSave() {
	clearTimeout(saveTimer);
	try {
		const result = await persistState(state);
		if (!result.ok) throw new Error("persist-failed");
		setSaveState(result.backend === "indexeddb" ? "已保存到本机" : "已保存到浏览器", "saved");
	} catch {
		setSaveState("保存失败", "error");
	}
}

function applySettings() {
	const settings = { ...DEFAULT_SETTINGS, ...(state?.settings || {}) };
	const root = document.documentElement;
	root.dataset.theme = settings.theme || "cinnabar";
	root.dataset.bg = settings.background || "mountain";
	root.dataset.density = settings.density || "comfortable";
	root.style.setProperty("--question-font", FONT_OPTIONS[settings.font]?.value || FONT_OPTIONS.serif.value);
	root.style.setProperty("--question-size", `${Math.max(18, Math.min(36, Number(settings.fontSize) || 25))}px`);
	root.style.setProperty("--question-leading", String(Math.max(1.5, Math.min(2.4, Number(settings.lineHeight) || 1.9))));
	root.dataset.motion = settings.motion ? "1" : "0";
	if (settings.customBackground) {
		root.style.setProperty("--custom-bg", `url("${settings.customBackground.replaceAll('"', '\\"')}")`);
	} else {
		root.style.removeProperty("--custom-bg");
	}
	try {
		localStorage.setItem(
			"zhiwen-quiz-theme",
			JSON.stringify({
				theme: settings.theme,
				background: settings.background,
				density: settings.density,
			}),
		);
	} catch {
		/* Theme preload is best effort. */
	}
}

function parseHash() {
	const raw = location.hash.replace(/^#\/?/, "") || "dashboard";
	const [pathPart, queryPart = ""] = raw.split("?");
	const parts = pathPart.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
	return {
		name: parts[0] || "dashboard",
		parts: parts.slice(1),
		params: new URLSearchParams(queryPart),
	};
}

function navigate(path, options = {}) {
	const target = `#/${String(path).replace(/^#?\/?/, "")}`;
	if (location.hash === target) {
		handleRoute();
		return;
	}
	if (options.replace) history.replaceState(null, "", target);
	else location.hash = target;
	if (options.replace) handleRoute();
}

function resetStudyForBank(bankId) {
	ui.study.bankId = bankId;
	ui.study.examId = "";
	ui.study.orderIds = [];
	ui.study.order = "normal";
	ui.study.filter = { category: "all", type: "all", source: "all", query: "" };
	ui.study.drafts = {};
	ui.study.answers = {};
	ui.study.optionOrders = {};
	ui.study.reveals = {};
	ui.study.index = 0;
	ui.study.leftOpen = false;
	ui.study.rightOpen = false;
	ui.study.focus = false;
}

function selectBank(bankId, options = {}) {
	const bank = state.banks.find((item) => item.id === bankId);
	if (!bank) return;
	const changed = state.activeBankId !== bankId;
	state.activeBankId = bankId;
	if (changed || options.reset) resetStudyForBank(bankId);
	scheduleSave();
	if (options.navigate !== false) {
		if (options.route) navigate(options.route);
		else if (ui.activeRoute === "editor") navigate(`editor/${encodeURIComponent(bankId)}`);
		else render();
	} else render();
}

function studyBank() {
	return state.banks.find((bank) => bank.id === state.activeBankId) || state.banks[0] || null;
}

function sourceList(bank) {
	const set = new Set();
	for (const question of bank?.questions || []) {
		for (const source of question.sources || []) if (source) set.add(source);
	}
	return sortSourceList([...set]);
}

function categoryList(bank) {
	const map = new Map();
	for (const question of bank?.questions || []) {
		const key = question.category || "未分类";
		map.set(key, (map.get(key) || 0) + 1);
	}
	return [...map.entries()].sort((a, b) => {
		const aNo = bank.questions.find((q) => (q.category || "未分类") === a[0])?.categoryNo;
		const bNo = bank.questions.find((q) => (q.category || "未分类") === b[0])?.categoryNo;
		if (Number.isFinite(aNo) && Number.isFinite(bNo)) return aNo - bNo;
		return a[0].localeCompare(b[0], "zh-CN");
	});
}

function typeList(bank) {
	const set = new Set((bank?.questions || []).map((question) => question.type));
	return TYPE_ORDER.filter((type) => set.has(type)).map((type) => ({
		type,
		count: bank.questions.filter((question) => question.type === type).length,
	}));
}

function questionMatchesFilter(question, filter) {
	if (filter.category && filter.category !== "all") {
		if ((question.category || "未分类") !== filter.category) return false;
	}
	if (filter.type && filter.type !== "all" && question.type !== filter.type) return false;
	if (filter.source && filter.source !== "all" && !(question.sources || []).includes(filter.source))
		return false;
	if (filter.query) {
		const key = normalizedText(filter.query);
		const haystack = [
			question.stem,
			...(question.options || []).flatMap((option) => [option.key, option.text]),
			question.answerText,
			question.explanation,
			question.note,
			question.category,
			...(question.sources || []),
			String(question.number),
		]
			.map(normalizedText)
			.join("|");
		if (!haystack.includes(key)) return false;
	}
	return true;
}

function activeExamDraft() {
	if (ui.study.mode !== "exam" || !ui.study.examId) return null;
	return state.examDrafts[ui.study.examId] || null;
}

function buildStudyOrder(options = {}) {
	const bank = studyBank();
	if (!bank) {
		ui.study.orderIds = [];
		ui.study.index = 0;
		return;
	}
	if (ui.study.bankId !== bank.id) {
		resetStudyForBank(bank.id);
	}
	const previousCurrent = options.keepCurrent ? currentQuestion()?.id : "";
	const mode = ui.study.mode;
	const exam = activeExamDraft();
	let list = [];

	if (mode === "exam") {
		if (exam && exam.status === "active") {
			list = exam.questionIds
				.map((id) => bank.questions.find((question) => question.id === id))
				.filter(Boolean);
		}
	} else {
		list = bank.questions.filter((question) => {
			if (mode === "wrong" && !["wrong", "review"].includes(getProgress(state, bank.id, question.id).status))
				return false;
			if (mode === "favorite" && !getProgress(state, bank.id, question.id).favorite) return false;
			return questionMatchesFilter(question, ui.study.filter);
		});
	}

	if (ui.study.order === "random" && mode !== "exam" && list.length > 1) {
		const copy = [...list];
		for (let i = copy.length - 1; i > 0; i -= 1) {
			const j = Math.floor(Math.random() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		list = copy;
	}
	ui.study.orderIds = list.map((question) => question.id);
	if (previousCurrent) {
		const found = ui.study.orderIds.indexOf(previousCurrent);
		ui.study.index = found >= 0 ? found : 0;
	} else {
		ui.study.index = Math.min(ui.study.index, Math.max(0, ui.study.orderIds.length - 1));
	}
}

function currentQuestion() {
	const bank = studyBank();
	const id = ui.study.orderIds[ui.study.index];
	return bank?.questions.find((question) => question.id === id) || null;
}

function questionById(bank, id) {
	return bank?.questions.find((question) => question.id === id) || null;
}

function getDraft(question) {
	const exam = activeExamDraft();
	if (exam) {
		exam.answers[question.id] ||= { selected: [], blanks: [], text: "", touched: false };
		return exam.answers[question.id];
	}
	if (ui.study.mode === "study") {
		const reveal = revealRecord(question);
		reveal.draft ||= { selected: [], blanks: [], text: "" };
		return reveal.draft;
	}
	ui.study.drafts[question.id] ||= { selected: [], blanks: [], text: "" };
	return ui.study.drafts[question.id];
}

function answerRecord(question) {
	if (ui.study.mode === "study" || ui.study.mode === "exam") return null;
	return ui.study.answers[question.id] || null;
}

function revealRecord(question) {
	ui.study.reveals[question.id] ||= {
		options: false,
		gaps: [],
		allGaps: false,
		points: 0,
	};
	return ui.study.reveals[question.id];
}

function referenceParts(question) {
	const text = String(question.answerText || "").trim();
	if (!text) return [];
	let parts = [];
	if (/[\n|｜]/.test(text)) parts = text.split(/[\n|｜]+/);
	else if (
		question.type === "short" &&
		text.includes("；") &&
		text.split("；").filter((part) => part.trim().length >= 3).length >= 2
	) {
		parts = text.split("；");
	} else parts = [text];
	return parts.map((part) => part.trim()).filter(Boolean);
}

function studyOptions(question) {
	if (!state.settings.shuffleOptions || ui.study.mode === "exam" ||
		!["single", "multiple"].includes(question.type)) return question.options;
	const orders = ui.study.optionOrders;
	orders[question.id] ??= shuffledKeys(question.options);
	return displayOptions(question, orders[question.id]);
}

function answerDisplay(question, options = question.options) {
	if (question.options.length && question.answerKeys.length) {
		return options
			.filter((option) => question.answerKeys.includes(option.key))
			.map((option) => `${option.label || option.key}. ${option.text}`)
			.join("；");
	}
	return question.answerText || "暂未填写参考答案";
}

function answerLine(question) {
	const options = studyOptions(question);
	const answers = options.filter((option) => question.answerKeys.includes(option.key));
	const content = answers.length
		? answers.map(({ key, label, text }) =>
			question.type === "judge" ? esc(text) : `<b>${esc(label || key)}.</b> ${esc(text)}`
		).join("；")
		: esc(answerDisplay(question, options));
	return `<div class="answer-line"><span>正确答案</span><p>${content}</p></div>`;
}

function beginExam(bank, config) {
	const count = Math.min(bank.questions.length, Math.max(1, Number(config.count) || bank.questions.length));
	let pool = [...bank.questions];
	if (config.paper) {
		pool = config.paper.questionIds
			.map((id) => questionById(bank, id))
			.filter(Boolean);
	} else if (config.shuffle !== false) {
		for (let i = pool.length - 1; i > 0; i -= 1) {
			const j = Math.floor(Math.random() * (i + 1));
			[pool[i], pool[j]] = [pool[j], pool[i]];
		}
		pool = pool.slice(0, count);
	} else if (count < pool.length) {
		pool = pool.slice(0, count);
	}
	if (!pool.length) {
		toast("题库中没有可用于组卷的题目。", "warn");
		return;
	}
	const durationMin = Math.max(1, Number(config.durationMin) || 45);
	const now = Date.now();
	const id = makeId("exam");
	const draft = {
		id,
		bankId: bank.id,
		paperId: config.paper?.id || "",
		title: config.paper?.title || config.title || `${bank.name} · 模拟考试`,
		description: config.paper?.description || `自组模拟卷 · ${pool.length} 题`,
		durationMin,
		fullScore: config.paper?.fullScore || Math.max(100, pool.length * 2),
		questionIds: pool.map((question) => question.id),
		startedAt: new Date(now).toISOString(),
		endsAt: new Date(now + durationMin * 60 * 1000).toISOString(),
		status: "active",
		answers: {},
		result: null,
	};
	state.examDrafts[id] = draft;
	ui.study.mode = "exam";
	ui.study.examId = id;
	ui.study.index = 0;
	ui.study.order = "normal";
	ui.study.reviewingExam = false;
	ui.study.leftOpen = false;
	ui.study.rightOpen = false;
	ui.study.filter = { category: "all", type: "all", source: "all", query: "" };
	buildStudyOrder();
	scheduleSave(0);
	if (ui.activeRoute !== "study") navigate("study");
	else render();
}

function startExamMode() {
	const bank = studyBank();
	if (!bank) return;
	ui.study.mode = "exam";
	ui.study.leftOpen = ui.study.rightOpen = false;
	ui.study.examId = "";
	ui.study.index = 0;
	ui.study.focus = false;
	buildStudyOrder();
	if (ui.activeRoute !== "study") navigate("study");
	else render();
}

function finishExam(draft, automatic = false) {
	if (!draft || draft.status !== "active") return;
	const bank = state.banks.find((item) => item.id === draft.bankId);
	if (!bank) return;
	let objectiveTotal = 0;
	let objectiveCorrect = 0;
	let answered = 0;
	let subjectiveCount = 0;
	let subjectiveAttempted = 0;
	const details = [];

	for (const question of draft.questionIds.map((id) => questionById(bank, id)).filter(Boolean)) {
		const response = draft.answers[question.id] || { selected: [], blanks: [], text: "" };
		const objective = question.options.length > 0 || question.type === "blank";
		if (objective) objectiveTotal += 1;
		else subjectiveCount += 1;
		const touched =
			response.selected?.length ||
			response.blanks?.some((value) => String(value || "").trim()) ||
			String(response.text || "").trim();
		if (touched) answered += 1;
		if (objective) {
			const correct = question.type === "blank"
				? Boolean(touched && blankGroups(question).length && blankGroups(question).every((group, i) => blankMatches(response.blanks?.[i], group)))
				: objectiveCorrectness(question, response.selected || []);
			if (touched) {
				if (correct) objectiveCorrect += 1;
				recordObjectiveAnswer(bank, question, correct, "exam", true);
			}
			details.push({ questionId: question.id, correct, touched: Boolean(touched) });
		} else {
			if (touched) subjectiveAttempted += 1;
			details.push({ questionId: question.id, correct: null, touched: Boolean(touched) });
		}
	}

	const objectiveScore = objectiveTotal
		? Math.round((objectiveCorrect / objectiveTotal) * (draft.fullScore || 100))
		: 0;
	draft.status = "submitted";
	ui.study.focus = false;
	draft.submittedAt = new Date().toISOString();
	draft.result = {
		objectiveTotal,
		objectiveCorrect,
		subjectiveCount,
		subjectiveAttempted,
		answered,
		total: draft.questionIds.length,
		objectiveScore,
		automatic,
		details,
		durationSec: Math.max(
			0,
			Math.round(
				(new Date(draft.submittedAt).getTime() - new Date(draft.startedAt).getTime()) / 1000,
			),
		),
	};
	addHistory(state, {
		bankId: bank.id,
		bankName: bank.name,
		type: "exam",
		title: draft.title,
		total: draft.questionIds.length,
		answered,
		correct: objectiveCorrect,
		objectiveTotal,
		accuracy: objectiveTotal ? Math.round((objectiveCorrect / objectiveTotal) * 100) : null,
		durationSec: draft.result.durationSec,
		score: objectiveScore,
	});
	scheduleSave(0);
	toast(automatic ? "考试时间已到，试卷已自动提交。" : "试卷已提交并记入学习记录。", automatic ? "warn" : "ok");
	renderStudy();
}

function objectiveCorrectness(question, selected) {
	const actual = [...new Set(selected)].sort().join("");
	const expected = [...new Set(question.answerKeys)].sort().join("");
	return Boolean(expected) && actual === expected;
}

function incrementDaily(bankId, correct) {
	const key = dayKey();
	state.daily ||= {};
	state.daily[key] ||= {};
	state.daily[key][bankId] ||= { answered: 0, correct: 0 };
	state.daily[key][bankId].answered += 1;
	if (correct) state.daily[key][bankId].correct += 1;
}

function recordObjectiveAnswer(bank, question, correct, mode = "practice", countDaily = true) {
	const previous = getProgress(state, bank.id, question.id);
	const now = new Date().toISOString();
	updateProgress(state, bank.id, question.id, {
		attempts: (Number(previous.attempts) || 0) + 1,
		correct: (Number(previous.correct) || 0) + (correct ? 1 : 0),
		wrong: (Number(previous.wrong) || 0) + (correct ? 0 : 1),
		status: correct ? "correct" : "wrong",
		lastAt: now,
		answerAt: now,
		statusAt: now,
		lastMode: mode,
	});
	if (countDaily) incrementDaily(bank.id, correct);
}

function cloudStatusView() {
	const status = cloud?.getStatus?.() || {
		configured: false,
		signedIn: false,
		syncing: false,
		lastSyncAt: 0,
		lastError: "",
		user: null,
	};
	if (!status.configured) {
		return {
			...status,
			tone: "local",
			icon: "cloud-off",
			label: "本机模式",
			title: "云端同步未配置，学习记录保存在本机",
		};
	}
	if (!status.signedIn) {
		return {
			...status,
			tone: "guest",
			icon: "cloud",
			label: "登录同步",
			title: "登录后自动合并并同步各科学习进度",
		};
	}
	if (status.syncing) {
		return {
			...status,
			tone: "syncing",
			icon: "refresh-cw",
			label: "正在同步",
			title: "正在与云端合并学习进度",
		};
	}
	if (status.lastError) {
		return {
			...status,
			tone: "error",
			icon: "triangle-alert",
			label: "同步异常",
			title: `${status.user?.displayName || "已登录"} · 云端同步失败，本机记录已保留`,
		};
	}
	if (status.pendingSync) {
		const minutes = Math.max(
			1,
			Math.round((Number(status.autoSyncIntervalMs) || 180_000) / 60_000),
		);
		return {
			...status,
			tone: "synced",
			icon: "cloud",
			label: "待自动同步",
			title: `${status.user?.displayName || "已登录"} · 本地更改已保存，每 ${minutes} 分钟自动同步一次`,
		};
	}
	if (status.lastSyncAt) {
		return {
			...status,
			tone: "synced",
			icon: "cloud-check",
			label: "云端已同步",
			title: `${status.user?.displayName || "已登录"} · 上次同步 ${formatDate(new Date(status.lastSyncAt), true)}`,
		};
	}
	return {
		...status,
		tone: "signed-in",
		icon: "cloud",
		label: "等待同步",
		title: `${status.user?.displayName || "已登录"} · 等待首次同步`,
	};
}

function openAccountModal(options = {}) {
	accountUi.mode = options.mode || "login";
	accountUi.busy = false;
	accountUi.message = "";
	accountUi.messageKind = "";
	void cloud?.initialize();
	if (accountUi.mode === "login") accountUi.nickname = "";
	openModal("account");
}

function topbarHtml() {
	const bankOptions = state.banks
		.map(
			(bank) =>
				`<option value="${attr(bank.id)}" ${bank.id === state.activeBankId ? "selected" : ""}>${esc(bank.name)}</option>`,
		)
		.join("");
	const navItems = [
		["dashboard", "layout-dashboard", "总览"],
		["study", "book-open-check", "练习"],
		["library", "library-big", "题库"],
		["import", "file-up", "导入"],
		["records", "chart-no-axes-combined", "记录"],
	];
	const current = parseHash().name;
	const cloudView = cloudStatusView();
	const darkBrand = state.settings.theme === "night";
	const brandWide = darkBrand
		? "./assets/brand/zhiwen-dark.webp"
		: "./assets/brand/zhiwen-light.webp";
	const brandCompact = darkBrand
		? "./assets/brand/zhiwen-mark-dark.webp"
		: "./assets/brand/zhiwen-mark-light.webp";
	const resolveNav = (key) => {
		if (key === "study" && ["study", "review"].includes(current)) return true;
		return current === key;
	};
	return `
		<a class="brand" href="#/dashboard" aria-label="知问题库首页">
			<picture class="brand-picture">
				<source media="(max-width: 560px)" srcset="${attr(brandCompact)}">
				<img class="brand-image" src="${attr(brandWide)}" width="196" height="44" alt="知问题库" draggable="false">
			</picture>
		</a>
		<nav class="main-nav" aria-label="主导航">
			${navItems
				.map(
					([key, ico, label]) =>
						`<a href="#/${key}" class="${resolveNav(key) ? "active" : ""}">${icon(ico, 17)}<span>${label}</span></a>`,
				)
				.join("")}
		</nav>
		<div class="topbar-actions">
			<a class="branch-return-btn" href="/branches/" title="返回分支列表" aria-label="返回分支">
				${icon("arrow-left", 16)}<span>返回分支</span>
			</a>
			<label class="bank-switcher">
				${icon("graduation-cap", 16)}
				<select id="top-bank-select" aria-label="切换当前题库">${bankOptions}</select>
				${icon("chevron-down", 14)}
			</label>
			<button class="account-pill" type="button" data-action="open-account" data-tone="${attr(cloudView.tone)}" title="${attr(cloudView.title)}" aria-label="${attr(cloudView.title)}">
				${icon(cloudView.icon, 16, cloudView.syncing ? "spin" : "")}
				<span class="account-label">${esc(cloudView.label)}</span>
			</button>
			<button class="top-icon-btn" type="button" data-action="open-search" title="全库搜索（Ctrl K）" aria-label="搜索">
				${icon("search", 18)}
			</button>
			<button class="top-icon-btn top-theme-btn" type="button" data-action="open-theme" title="外观" aria-label="外观">
				${icon("palette", 18)}
			</button>
			<a class="top-icon-btn" href="#/settings" title="设置与备份" aria-label="设置与备份">${icon("settings-2", 18)}</a>
		</div>
		<span id="save-state" class="save-state" data-mode="saved">${icon("cloud-check", 14)}<span>本机保存</span></span>
	`;
}

function renderTopbar() {
	const bar = $("#topbar");
	if (!bar) return;
	bar.innerHTML = topbarHtml();
	refreshIcons(bar);
	const bottom = $("#mobile-bottom-nav");
	if (bottom) {
		refreshIcons(bottom);
		const current = parseHash().name;
		$$("[data-mobile-nav]", bottom).forEach((link) => {
			const target = link.dataset.mobileNav;
			link.classList.toggle("active", target === current || (target === "study" && current === "review"));
		});
	}
}

function dashHeroHtml(bank, stats) {
	const pct = percent(stats.mastered, stats.total);
	const bankIcon = normalizeBankIconChoice(bank.icon);
	return `
		<section class="dash-hero" style="--bank-accent:${attr(bankAccentValue(bank))}">
			<img class="dash-hero-art" src="./assets/ink-landscape.webp" alt="" aria-hidden="true" decoding="async" fetchpriority="high">
			<div class="dash-hero-copy">
				<div class="hero-context">
					<span>${icon(bankIcon, 16)} ${esc(bank.subject || "综合学习")}</span>
					<i></i>
					<span>${bank.builtIn ? "内置题库" : "自建题库"}</span>
				</div>
				<h1>${esc(bank.name)}</h1>
				<p>${esc(bank.description || "先把概念背准，再用练习检验，最后用整卷考试查漏补缺。")}</p>
				<div class="hero-actions">
					<button class="btn btn-primary" type="button" data-action="start-mode" data-mode="study">${icon("book-open-check", 18)}继续背题</button>
					<button class="btn btn-secondary" type="button" data-action="start-mode" data-mode="practice">${icon("square-pen", 17)}开始刷题</button>
					<a class="btn btn-ghost" href="#/import">${icon("file-up", 17)}导入新题库</a>
				</div>
				<div class="hero-progress">
					<div class="hero-progress-label"><span>当前科目掌握进度</span><b>${stats.mastered} / ${stats.total}</b></div>
					<div class="progress-track"><i style="width:${pct}%"></i></div>
				</div>
			</div>
			<div class="hero-seal" aria-hidden="true"><span>知</span><span>问</span></div>
		</section>
	`;
}

function statBandHtml(stats, today) {
	const items = [
		{ icon: "badge-check", label: "已掌握", value: stats.mastered, note: `${percent(stats.mastered, stats.total)}%`, tone: "green" },
		{ icon: "rotate-ccw", label: "待复习", value: stats.review + stats.wrong, note: `${stats.wrong} 道错题`, tone: "red" },
		{ icon: "star", label: "收藏重点", value: stats.favorite, note: "随时集中回看", tone: "gold" },
		{ icon: "activity", label: "今日已答", value: today.answered, note: today.accuracy == null ? "开始今天第一题" : `正确率 ${today.accuracy}%`, tone: "blue" },
	];
	return `<section class="stat-band" aria-label="学习概览">${items
		.map(
			(item) =>
				`<div class="stat-item tone-${item.tone}"><span class="stat-icon">${icon(item.icon, 19)}</span><div><small>${item.label}</small><b>${item.value}</b><p>${item.note}</p></div></div>`,
		)
		.join("")}</section>`;
}

function modeRowHtml(mode, ico, title, desc, count) {
	return `
		<button class="mode-row" type="button" data-action="start-mode" data-mode="${mode}">
			<span class="mode-row-icon">${icon(ico, 20)}</span>
			<span class="mode-row-copy"><b>${title}</b><small>${desc}</small></span>
			<span class="mode-row-count">${count}</span>
			${icon("chevron-right", 17)}
		</button>
	`;
}

function recentProgressHtml(bank) {
	const entries = bank.questions
		.map((question) => ({
			question,
			progress: getProgress(state, bank.id, question.id),
		}))
		.filter(({ progress }) => progress.updatedAt || progress.lastAt)
		.sort(
			(a, b) =>
				new Date(b.progress.lastAt || b.progress.updatedAt).getTime() -
				new Date(a.progress.lastAt || a.progress.updatedAt).getTime(),
		)
		.slice(0, 5);
	if (!entries.length) {
		return `
			<div class="empty-compact">
				<span>${icon("notebook-pen", 28)}</span>
				<b>还没有答题记录</b>
				<p>从一道题开始，系统会自动统计掌握、错题与收藏。</p>
				<button class="btn btn-primary btn-small" type="button" data-action="start-mode" data-mode="study">开始第一轮</button>
			</div>
		`;
	}
	return `<div class="recent-list">${entries
		.map(({ question, progress }) => {
			const status =
				progress.status === "correct"
					? { cls: "ok", text: "已掌握" }
					: progress.status === "wrong"
						? { cls: "bad", text: "待巩固" }
						: { cls: "wait", text: "待复习" };
			return `<button class="recent-row" type="button" data-action="practice-question" data-question-id="${attr(question.id)}">
				<span class="recent-status ${status.cls}">${icon(progress.status === "correct" ? "check" : "rotate-ccw", 15)}</span>
				<span class="recent-copy"><b>${esc(question.stem)}</b><small>${TYPE_LABELS[question.type]} · 原题 ${question.number}</small></span>
				<span class="recent-meta"><em class="${status.cls}">${status.text}</em><small>${formatDate(progress.lastAt || progress.updatedAt, true)}</small></span>
			</button>`;
		})
		.join("")}</div>`;
}

function papersHtml(bank) {
	if (!bank.papers?.length) {
		return `
			<div class="empty-compact compact">
				<span>${icon("file-plus-2", 26)}</span>
				<b>暂无预设整卷</b>
				<p>可直接自组一份限时模拟考试。</p>
				<button class="btn btn-secondary btn-small" type="button" data-action="open-exam-builder">${icon("timer", 16)}自组模拟卷</button>
			</div>
		`;
	}
	return `<div class="paper-quick-list">${bank.papers
		.map(
			(paper, index) => `<button class="paper-quick-row" type="button" data-action="start-paper" data-paper-id="${attr(paper.id)}">
				<span class="paper-number">${String(index + 1).padStart(2, "0")}</span>
				<span class="paper-quick-copy"><b>${esc(paper.title)}</b><small>${paper.questionIds.length} 题 · ${paper.durationMin} 分钟 · ${paper.fullScore} 分</small></span>
				${icon("arrow-up-right", 16)}
			</button>`,
		)
		.join("")}<button class="text-action-btn" type="button" data-action="open-exam-builder">${icon("plus", 15)}再组一份自拟卷</button></div>`;
}

function renderDashboard() {
	const bank = studyBank();
	if (!bank) {
		app.innerHTML = renderEmptyState("还没有题库", "导入第一份题库后即可开始练习。", "file-up", "导入题库", "navigate", "import");
		refreshIcons(app);
		return;
	}
	const stats = bankStats(bank, state);
	const today = todayStats(state, bank.id);
	const papersCount = bank.papers?.length || 0;
	app.innerHTML = `
		<section class="view view-dashboard">
			${dashHeroHtml(bank, stats)}
			${statBandHtml(stats, today)}
			<div class="dashboard-grid">
				<div class="dashboard-main">
					<div class="section-title-row">
						<div><span class="section-icon">${icon("compass", 18)}</span><div><h2>选择学习方式</h2><p>背题建立准确记忆，刷题检验理解，考试训练节奏。</p></div></div>
						<a class="text-link" href="#/library">管理题库 ${icon("arrow-right", 15)}</a>
					</div>
					<div class="mode-list">
						${modeRowHtml("study", "book-open-check", "背题模式", "点击空格或逐条揭晓，按自己的节奏建立记忆。", stats.total)}
						${modeRowHtml("practice", "square-pen", "顺序刷题", "客观题自动判分，简答与论述可按关键词核对。", stats.total)}
						${modeRowHtml("wrong", "circle-alert", "错题本", "答错与标记待复习的题集中重现，掌握后自动移出。", stats.wrong + stats.review)}
						${modeRowHtml("favorite", "star", "我的收藏", "把反复混淆、重点易考的内容收进同一处。", stats.favorite)}
						${modeRowHtml("exam", "timer", "考试模式", papersCount ? "在真题卷或自组卷中训练时间分配与答题节奏。" : "按题量、时长自组模拟考试，交卷后自动统计。", papersCount || "自组")}
					</div>
				</div>
				<div class="dashboard-side">
					<section class="side-section">
						<div class="section-title-row compact">
							<div><span class="section-icon">${icon("history", 18)}</span><div><h2>最近学习</h2><p>${stats.attempts ? `累计作答 ${stats.attempts} 次 · 正确率 ${stats.accuracy ?? "—"}%` : "进度会随每次作答自动更新"}</p></div></div>
						</div>
						${recentProgressHtml(bank)}
					</section>
					<section class="side-section">
						<div class="section-title-row compact">
							<div><span class="section-icon">${icon("files", 18)}</span><div><h2>整卷训练</h2><p>${papersCount ? `${papersCount} 套预设试卷可直接开考` : "没有预设卷时也可自拟"}</p></div></div>
						</div>
						${papersHtml(bank)}
					</section>
				</div>
			</div>
		</section>
	`;
	refreshIcons(app);
}

function renderEmptyState(title, text, ico = "inbox", actionLabel = "", action = "", arg = "") {
	return `
		<section class="empty-page">
			<div class="empty-visual">${icon(ico, 38)}</div>
			<h1>${esc(title)}</h1>
			<p>${esc(text)}</p>
			${actionLabel ? `<button class="btn btn-primary" type="button" data-action="${attr(action)}" data-arg="${attr(arg)}">${esc(actionLabel)}</button>` : ""}
		</section>
	`;
}

function filterSelectHtml(id, label, value, options, allLabel) {
	return `
		<label class="rail-field">
			<span>${label}</span>
			<select data-study-filter="${id}">
				<option value="all">${allLabel}</option>
				${options
					.map(
						([optionValue, text, count]) =>
							`<option value="${attr(optionValue)}" ${optionValue === value ? "selected" : ""}>${esc(text)}${count != null ? ` · ${count}` : ""}</option>`,
					)
					.join("")}
			</select>
		</label>
	`;
}

function renderStudyLeft(bank, stats, modeCounts) {
	const filter = ui.study.filter;
	const categories = categoryList(bank);
	const types = typeList(bank);
	const sources = sourceList(bank);
	const sourceCounts = new Map(sources.map((source) => [source, 0]));
	for (const question of bank.questions) {
		for (const source of question.sources || []) {
			if (sourceCounts.has(source)) sourceCounts.set(source, sourceCounts.get(source) + 1);
		}
	}
	const modeItems = [
		["study", "book-open-check", "背题", stats.total],
		["practice", "square-pen", "刷题", stats.total],
		["wrong", "circle-alert", "错题本", modeCounts.wrong],
		["favorite", "star", "收藏夹", stats.favorite],
		["exam", "timer", "考试模式", bank.papers?.length || "自组"],
	];
	return `
		<div class="rail-heading">
			<b>练习范围</b>
			${hasDockedRail()
				? `<button class="rail-close collapse-left" type="button" data-action="toggle-left-rail" title="收起左栏" aria-label="收起左栏" aria-expanded="true">${icon("panel-left-close", 18)}收起</button>`
				: `<button class="rail-close" type="button" data-action="close-rails" aria-label="关闭范围栏">${icon("x", 18)}</button>`}
		</div>
		<nav class="mode-nav" aria-label="学习模式">
			${modeItems
				.map(
					([mode, ico, label, count]) =>
						`<button type="button" class="${ui.study.mode === mode ? "active" : ""}" data-action="set-study-mode" data-mode="${mode}">${icon(ico, 17)}<span>${label}</span><em>${count}</em></button>`,
				)
				.join("")}
		</nav>
		${
			ui.study.mode === "exam"
				? renderExamRail(bank)
				: `
				<div class="rail-section-title"><span>筛选范围</span><button type="button" data-action="study-reset-filter">重置</button></div>
				${filterSelectHtml("category", "章节 / 分类", filter.category, categories.map(([name, count]) => [name, name, count]), `全部分类 · ${bank.questions.length}`)}
				${filterSelectHtml("type", "题型", filter.type, types.map((item) => [item.type, TYPE_LABELS[item.type], item.count]), "全部题型")}
				${sources.length > 1 ? filterSelectHtml("source", "来源", filter.source, sources.map((source) => [source, source, sourceCounts.get(source)]), "全部来源") : ""}
				<label class="rail-field search-field">
					<span>本轮搜索</span>
					<div>${icon("search", 15)}<input type="search" data-study-query value="${attr(filter.query)}" placeholder="题干、选项、解析…"></div>
				</label>
				<div class="rail-order">
					<span>出题顺序</span>
					<div class="mini-seg">
						<button type="button" class="${ui.study.order === "normal" ? "active" : ""}" data-action="study-order" data-order="normal">顺序</button>
						<button type="button" class="${ui.study.order === "random" ? "active" : ""}" data-action="study-order" data-order="random">${icon("shuffle", 14)}随机</button>
					</div>
				</div>
				${hasDockedRail() ? `<p class="rail-summary">本轮共 <b>${ui.study.orderIds.length}</b> 题</p>`
					: `<button class="btn btn-primary rail-wide-btn" type="button" data-action="close-rails">查看 ${ui.study.orderIds.length} 道题</button>`}
			`
		}
	`;
}

function renderExamRail(bank) {
	const papers = bank.papers || [];
	return `
		<div class="rail-section-title"><span>选择试卷</span><em>${papers.length} 套预设</em></div>
		<div class="exam-rail-list">
			${papers
				.map(
					(paper, index) => `<button type="button" data-action="start-paper" data-paper-id="${attr(paper.id)}">
						<span>${String(index + 1).padStart(2, "0")}</span>
						<div><b>${esc(paper.title)}</b><small>${paper.questionIds.length} 题 · ${paper.durationMin} 分钟 · ${paper.fullScore} 分</small></div>
					</button>`,
				)
				.join("")}
		</div>
		<button class="btn btn-secondary rail-wide-btn" type="button" data-action="open-exam-builder">${icon("wand-sparkles", 16)}自组一份模拟卷</button>
		<div class="rail-tip">${icon("info", 15)}<span>选择、判断、填空自动计分。简答和论述在交卷后核对，不计入卷面分。</span></div>
	`;
}

function blankGroups(question) {
	let groups = Array.isArray(question.blanks) ? question.blanks.filter((group) => group?.accepted?.length) : [];
	if (!groups.length && question.answerText) {
		groups = String(question.answerText)
			.split(/[|｜\n；;]+/)
			.map((answer) => ({ accepted: [answer.trim()] }))
			.filter((group) => group.accepted[0]);
	}
	return groups;
}

function renderStemWithBlanks(question, submitted) {
	const groups = blankGroups(question);
	const draft = getDraft(question);
	const practice = ui.study.mode !== "study";
	const reveal = revealRecord(question);
	const parts = question.stem.split(/(_{2,}|＿+|_{3,})/g);
	const markerCount = parts.filter((part) => /^(_{2,}|＿+|_{3,})$/.test(part)).length;

	if (!markerCount) {
		const list = groups
			.map((group, index) => {
				if (practice) {
					const value = draft.blanks?.[index] || "";
					const hit = submitted ? blankMatches(value, group) : null;
					return `<label class="standalone-blank ${hit === true ? "hit" : hit === false ? "miss" : ""}"><span>第 ${index + 1} 空</span><input data-study-blank="${index}" value="${attr(value)}" autocomplete="off" ${submitted ? "disabled" : ""}><em>${hit === false ? `参考答案：${esc(group.accepted[0])}` : ""}</em></label>`;
				}
				const shown = reveal.allGaps || reveal.gaps.includes(index);
				return `<button class="standalone-blank gap-btn ${shown ? "shown" : ""}" type="button" data-action="study-gap" data-gap="${index}" ${ui.study.mode === "exam" ? "disabled" : ""}><span>第 ${index + 1} 空</span><b>${shown ? esc(group.accepted[0]) : "点击揭晓"}</b></button>`;
			})
			.join("");
		return `<div class="q-stem blank-stem">${esc(question.stem)}</div><div class="standalone-blanks">${list}</div>`;
	}

	let gapIndex = 0;
	return `<div class="q-stem blank-stem">${parts
		.map((part) => {
			if (!/^(_{2,}|＿+|_{3,})$/.test(part)) return esc(part);
			const index = gapIndex;
			gapIndex += 1;
			const group = groups[index] || { accepted: [`答案 ${index + 1}`] };
			if (practice) {
				const value = draft.blanks?.[index] || "";
				const hit = submitted ? blankMatches(value, group) : null;
				return `<span class="inline-gap ${hit === true ? "hit" : hit === false ? "miss" : ""}"><input data-study-blank="${index}" value="${attr(value)}" aria-label="第 ${index + 1} 空" autocomplete="off" ${submitted ? "disabled" : ""}></span>`;
			}
			const shown = reveal.allGaps || reveal.gaps.includes(index);
			return `<button class="inline-gap gap-btn ${shown ? "shown" : ""}" type="button" data-action="study-gap" data-gap="${index}" aria-expanded="${shown}"><span>${shown ? esc(group.accepted[0]) : index + 1}</span></button>`;
		})
		.join("")}</div>`;
}

function renderOptions(question, submittedView) {
	if (!question.options.length) return "";
	const draft = getDraft(question);
	const selected = draft.selected || [];
	const inStudy = ui.study.mode === "study";
	const reveal = revealRecord(question);
	const revealed = inStudy && reveal.options;
	const locked = !inStudy && submittedView;
	const showResult = locked || revealed;

	return `<div class="options ${question.type === "judge" ? "judge-options" : ""} ${question.type === "multiple" ? "multi-options" : ""}">
		${studyOptions(question)
			.map((option) => {
				const isSelected = selected.includes(option.key);
				const isCorrect = question.answerKeys.includes(option.key);
				const cls = [
					"option-btn",
					isSelected ? "selected" : "",
					showResult && isCorrect ? "correct" : "",
					showResult && isSelected && !isCorrect ? "wrong" : "",
				]
					.filter(Boolean)
					.join(" ");
				let trailing = "";
				if (showResult && isCorrect) trailing = icon("check", 17);
				else if (showResult && isSelected && !isCorrect) trailing = icon("x", 17);
				else if (isSelected) trailing = icon(question.type === "multiple" ? "check" : "circle-dot", 16);
				return `<button class="${cls}" type="button" data-action="study-option" data-key="${attr(option.key)}" aria-pressed="${isSelected}" ${locked ? "disabled" : ""}>
					<span class="option-letter">${esc(option.label || option.key)}</span>
					<span class="option-text">${esc(option.text)}</span>
					<span class="option-trail">${trailing}</span>
				</button>`;
			})
			.join("")}
	</div>`;
}

function renderMedia(question) {
	if (!question.media?.length) return "";
	return `<div class="q-media-grid">${question.media
		.map(
			(media) => `<figure class="q-media"><button type="button" data-action="zoom-image" data-src="${attr(media.src)}" data-alt="${attr(media.alt || "题目配图")}" aria-label="放大题目配图"><img src="${attr(media.src)}" alt="${attr(media.alt || "题目配图")}" loading="lazy"></button></figure>`,
		)
		.join("")}</div>`;
}

function referenceTipHtml(question) {
	const rows = [];
	if (question.explanation) rows.push(`<p><b>解析</b>${esc(question.explanation)}</p>`);
	if (question.note) rows.push(`<p><b>校对说明</b>${esc(question.note)}</p>`);
	return rows.length ? `<div class="reference-tip">${rows.join("")}</div>` : "";
}

function renderReferenceInline(question) {
	const inStudy = ui.study.mode === "study";
	const exam = activeExamDraft();
	const mode = ui.study.mode;
	const record = answerRecord(question);
	const drafts = getDraft(question);

	if (question.type !== "short" && question.type !== "essay") return "";

	const parts = referenceParts(question);
	const submittedHere = exam ? exam.status === "submitted" : Boolean(record?.submitted);
	const answerBox = submittedHere && !inStudy
		? `<details class="written-response"><summary>我的作答 · ${String(drafts.text || "").length} 字</summary><p>${esc(drafts.text || "未作答")}</p></details>`
		: mode !== "study"
			? `<div class="subjective-answer-box">
				<textarea data-study-text rows="${question.type === "essay" ? 8 : 5}" placeholder="写下你的答案、关键词或作答提纲…">${esc(drafts.text || "")}</textarea>
				<div><span>${icon("key-round", 14)}${exam ? "交卷后对照参考答案" : !state.settings.manualWritten && question.keywords?.flat().length ? "关键词覆盖达 80% 计为掌握，可改判" : "提交后对照参考答案自评"}</span><span id="study-char-count">${String(drafts.text || "").length} 字</span></div>
			</div>`
			: "";

	if (!parts.length || (!inStudy && !submittedHere)) return answerBox;

	const reveal = revealRecord(question);
	const shownCount = inStudy ? Math.min(reveal.points, parts.length) : parts.length;
	const allShown = shownCount >= parts.length;
	const points = parts
		.slice(0, shownCount)
		.map(
			(part, index) =>
				`<li><span class="reference-index" aria-hidden="true">${String(index + 1).padStart(2, "0")}</span><p>${esc(part)}</p></li>`,
		)
		.join("");
	const controls = inStudy
		? `<div class="reference-actions">
				<button type="button" data-action="study-reveal-all" aria-expanded="${allShown}">${icon(allShown ? "eye-off" : "eye", 16)}${allShown ? "全部收起" : "全部展开"}</button>
			</div>`
		: "";
	const nextControl =
		inStudy && !allShown
			? `<button class="reference-next" type="button" data-action="study-reveal-next">${icon("plus", 17)}揭晓第 ${shownCount + 1} 条</button>
				${shownCount ? `<button class="reference-undo" type="button" data-action="study-hide-last">收起上一条</button>` : ""}`
			: "";

	return `${answerBox}
		<section class="reference-block ${shownCount ? "has-content" : ""}" aria-label="参考答案">
			<div class="reference-head">
				<div><b>参考答案</b><span>${shownCount} / ${parts.length} 条</span></div>
				${controls}
			</div>
			${points ? `<ol class="reference-points">${points}</ol>` : ""}
			${nextControl}
			${allShown ? referenceTipHtml(question) : ""}
		</section>`;
}

function keywordFeedback(grade, advisory = false) {
	if (!grade?.terms) return "";
	return `<div class="keyword-feedback">
		<p>命中 ${grade.hits} / ${grade.terms.length} 个关键词，${advisory ? "仅供自评参考。" : "覆盖率达到 80% 计为掌握。请自行核对语义。"}</p>
		${grade.terms.map(({ label, hit }) => `<span class="${hit ? "hit" : "miss"}">${icon(hit ? "check" : "minus", 14)}${esc(label)}</span>`).join("")}
	</div>`;
}

function originalLabels(question) {
	if (!question.explanation && !question.note) return "";
	const options = studyOptions(question);
	if (!options[0]?.label) return "";
	return `<p class="original-labels">原题字母对照（原题 → 当前）　${question.options.map(({ key }) =>
		`${esc(key)} → ${esc(options.find((o) => o.key === key)?.label)}`).join("　")}</p>`;
}

function renderFeedback(question) {
	const record = answerRecord(question);
	const exam = activeExamDraft();
	if (exam) {
		if (exam.status !== "submitted") return "";
		const detail = exam.result?.details?.find((item) => item.questionId === question.id);
		if (!detail) return "";
		if (detail.correct === null) {
			const assessment = `<div class="self-grade-row">
				<span>${detail.manualGrade === undefined ? "对照答案标记" : detail.manualGrade ? "已标记为掌握" : "已加入待复习"}</span>
				<button type="button" class="grade-btn good ${detail.manualGrade === true ? "active" : ""}" data-action="exam-grade" data-mark="correct">已掌握</button>
				<button type="button" class="grade-btn bad ${detail.manualGrade === false ? "active" : ""}" data-action="exam-grade" data-mark="review">待复习</button>
			</div>`;
			const grade = detail.touched && question.type !== "blank" ? gradeWritten(question, getDraft(question).text) : null;
			if (grade?.terms) return `<div class="feedback neutral"><b>关键词覆盖 ${grade.score}% · 不计入卷面分</b>${keywordFeedback(grade, true)}${assessment}</div>`;
			return `<div class="feedback neutral"><div class="feedback-head">${icon("notebook-pen", 19)}<div><b>主观题参考答案</b><span>${detail.touched ? "已作答，答题要点如下" : "本题未作答，答题要点如下"}</span></div></div>${assessment}</div>`;
		}
		return `<div class="feedback ${detail.correct ? "success" : "error"}"><div class="feedback-head">${icon(detail.correct ? "circle-check" : "circle-x", 19)}<div><b>${detail.correct ? "回答正确" : detail.touched ? "回答错误" : "本题未作答"}</b><span>${detail.correct ? "客观题自动判分" : detail.touched ? "已计入错题本" : "未作答不计入错题本"}</span></div></div>${answerLine(question)}${question.explanation ? `<div class="explain-box"><b>解析</b><p>${esc(question.explanation)}</p></div>` : ""}${question.note ? `<div class="note-box"><b>校对说明</b><p>${esc(question.note)}</p></div>` : ""}</div>`;
	}

	const inStudy = ui.study.mode === "study";
	if (inStudy) {
		if (!question.options.length && question.type !== "blank") return "";
		const reveal = revealRecord(question);
		let show = false;
		if (question.options.length) show = reveal.options;
		else if (question.type === "blank") show = reveal.allGaps || reveal.gaps.length === blankGroups(question).length;
		if (!show) return "";
		const body = [
			question.type === "blank"
				? `<div class="answer-line answer-line-complete"><span>完整答案</span><p>${esc(answerDisplay(question, studyOptions(question)))}</p></div>`
				: "",
			originalLabels(question),
			question.explanation ? `<div class="explain-box"><b>解析</b><p>${esc(question.explanation)}</p></div>` : "",
			question.note ? `<div class="note-box"><b>校对说明</b><p>${esc(question.note)}</p></div>` : "",
		].join("");
		return body ? `<div class="feedback study-feedback">${body}</div>` : "";
	}

	if (!record?.submitted) return "";
	const correct = Boolean(record.correct);
	const written = ["short", "essay"].includes(question.type);
	const grade = record.grade;
	if (record.manual) {
		return `<div class="feedback neutral">
			<b>${grade?.terms ? `关键词覆盖 ${grade.score}% · 自评` : "对照参考答案自评"}</b>
			${keywordFeedback(grade, true)}
			<div class="self-grade-row">
				<span>${record.correct === null ? "尚未标记" : record.correct ? "已标记为掌握" : "已加入待复习"}</span>
				<button type="button" class="grade-btn good ${record.correct === true ? "active" : ""}" data-action="study-self-grade" data-mark="correct">已掌握</button>
				<button type="button" class="grade-btn bad ${record.correct === false ? "active" : ""}" data-action="study-self-grade" data-mark="review">待复习</button>
				<button type="button" class="text-action-btn" data-action="study-retry">重做</button>
			</div>
		</div>`;
	}
	const heading = grade?.terms ? `关键词覆盖 ${grade.score}%`
		: grade?.exact ? (grade.correct ? "与参考答案一致" : "与参考答案不完全一致")
		: record.hits ? `答对 ${record.hits.filter(Boolean).length} / ${record.hits.length} 空`
		: correct ? "回答正确" : "回答错误";
	let breakdown = correct ? "已标记为掌握" : "已加入错题本";
	if (record.changed) breakdown = `已改判为${correct ? "掌握" : "未掌握"}`;
	if (grade?.exact) breakdown += " · 未设关键词，请核对语义";
	if (!correct && question.type === "multiple") {
		const selected = getDraft(question).selected;
		const errors = studyOptions(question).flatMap(({ key, label }) => {
			if (selected.includes(key) === question.answerKeys.includes(key)) return [];
			return [`${selected.includes(key) ? "错选" : "漏选"} ${label || key}`];
		});
		if (errors.length) breakdown += ` · ${errors.join("、")}`;
	}
	return `
		<div class="feedback ${correct ? "success" : "error"}">
			<div class="feedback-head">
				${icon(correct ? "circle-check" : "circle-x", 19)}
				<div><b>${heading}</b><span>${esc(breakdown)}</span></div>
			</div>
			${written ? keywordFeedback(grade) : `${answerLine(question)}${originalLabels(question)}${referenceTipHtml(question)}`}
			<div class="feedback-actions">
				<button type="button" class="btn btn-ghost btn-small" data-action="study-retry">${icon("refresh-cw", 15)}重做本题</button>
				<button type="button" class="text-action-btn" data-action="study-override">${icon("scale", 15)}${correct ? "改判为未掌握" : "改判为已掌握"}</button>
			</div>
		</div>
	`;
}

function renderPrivateNote(question, submitted) {
	const bank = studyBank();
	if (!bank) return "";
	const progress = getProgress(state, bank.id, question.id);
	const text = String(progress.note || "").trim();
	if (!text) return "";
	const exam = activeExamDraft();
	if (exam && exam.status !== "submitted") return "";
	if (ui.study.mode !== "study" && !submitted) return "";
	return `
		<section class="private-note-block" aria-label="我的笔记">
			<div class="private-note-head">
				<span>${icon("notebook-pen", 15)}<b>我的笔记</b></span>
				<button type="button" data-action="study-note">${icon("pencil-line", 14)}编辑</button>
			</div>
			<p>${esc(text)}</p>
		</section>
	`;
}

function renderQuestionCard(question) {
	const bank = studyBank();
	const progress = getProgress(state, bank.id, question.id);
	const record = answerRecord(question);
	const exam = activeExamDraft();
	const submittedView = exam ? exam.status === "submitted" : Boolean(record?.submitted);
	const inStudy = ui.study.mode === "study";
	const reveal = revealRecord(question);
	const types = TYPE_LABELS[question.type] || "题目";
	const isSubjective = question.type === "short" || question.type === "essay";
	const referenceHtml = renderReferenceInline(question);
	const feedbackHtml = renderFeedback(question);
	const privateNoteHtml = renderPrivateNote(question, submittedView);
	let stemHtml = "";
	if (question.type === "blank") stemHtml = renderStemWithBlanks(question, submittedView);
	else if (question.type === "short" || question.type === "essay")
		stemHtml = `<div class="q-stem subjective-stem">${esc(question.stem)}</div>`;
	else stemHtml = `<div class="q-stem">${esc(question.stem)}</div>`;

	let content = `
		<div class="question-meta">
			<div class="meta-left">
				<span class="type-tag type-${question.type}">${types}</span>
				<span class="q-position"><b>${ui.study.index + 1}</b><i>/</i>${ui.study.orderIds.length}</span>
				${studyOptions(question)[0]?.label ? `<span class="shuffle-indicator" title="解析中的选项字母以原题为准">${icon("shuffle", 14)}选项乱序</span>` : ""}
				${question.needsMap ? `<span class="meta-chip warn">${icon("map", 14)}需地图</span>` : ""}
				${question.corrected ? `<span class="meta-chip ok">${icon("badge-check", 14)}已订正</span>` : ""}
			</div>
			<div class="meta-tools">
				<button type="button" class="${progress.note ? "noted" : ""}" data-action="study-note" title="${progress.note ? "编辑笔记" : "写笔记"}" aria-pressed="${Boolean(progress.note)}">${icon("notebook-pen", 17)}<span>笔记</span></button>
				<button type="button" class="${progress.favorite ? "active gold" : ""}" data-action="study-favorite" title="${progress.favorite ? "取消收藏" : "收藏"}" aria-pressed="${progress.favorite}">${icon("star", 17)}<span>${progress.favorite ? "已收藏" : "收藏"}</span></button>
				<button type="button" data-action="study-edit" title="编辑本题">${icon("pencil-line", 17)}<span>订正</span></button>
			</div>
		</div>
		${question.category || question.sources?.length ? `<details class="q-source">
			<summary>${icon("book-marked", 14)}${esc(question.category || question.sources[0])}${icon("chevron-down", 14)}</summary>
			<div>${esc([...(question.sources || []), ...(question.tags || [])].join(" · ") || "暂无来源标注")}</div>
		</details>` : ""}
		${renderMedia(question)}
		${stemHtml}
		${renderOptions(question, submittedView)}
		${inStudy && question.type === "blank" ? `<div class="study-recall">
			<span>${icon("mouse-pointer-click", 16)}点击空白逐空揭晓</span>
			<button type="button" data-action="study-reveal-all">${reveal.gaps.length === blankGroups(question).length ? "全部收起" : "显示全部"}</button>
		</div>` : ""}
		${
			inStudy && question.options.length
				? `<div class="study-recall">
					${reveal.options ? answerLine(question) : `<span>${icon("mouse-pointer-click", 16)}可先试选，不计入成绩</span>`}
					<button type="button" data-action="study-reveal-next">${icon(reveal.options ? "eye-off" : "eye", 16)}${reveal.options ? "隐藏答案" : "查看答案"}</button>
				</div>`
				: ""
		}
		${isSubjective && !inStudy && submittedView ? `${feedbackHtml}${referenceHtml}` : `${referenceHtml}${feedbackHtml}`}
		${privateNoteHtml}
	`;

	if (!exam && !inStudy && !record?.submitted) {
		content += `<div class="answer-actions">
			<button class="btn btn-primary" type="button" data-action="study-submit" ${draftHasAnswer(getDraft(question)) ? "" : "disabled"}>${icon("circle-check-big", 18)}提交答案</button>
			<button class="btn btn-ghost" type="button" data-action="study-dont-know">${icon("eye", 17)}不会，看答案</button>
			${question.type === "multiple" ? "<span>多选题需选全</span>" : ""}
		</div>`;
	}

	return `<div class="reading-area">${content}</div>`;
}

function draftHasAnswer(response) {
	if (!response) return false;
	return Boolean(
		response.selected?.length ||
			response.blanks?.some((value) => String(value || "").trim()) ||
			String(response.text || "").trim(),
	);
}

function syncSubmitButtonState() {
	const question = currentQuestion();
	const button = $('[data-action="study-submit"]');
	if (!question || !button || button.closest(".sheet-footer")) return;
	const draft = getDraft(question);
	button.disabled = !draftHasAnswer(draft);
}

function renderQuestionFooter(question) {
	const index = ui.study.index;
	const total = ui.study.orderIds.length;
	const bank = studyBank();
	const progress = getProgress(state, bank.id, question.id);
	const exam = activeExamDraft();
	const inStudy = ui.study.mode === "study";
	const last = index >= total - 1;

	return `
		<div class="sheet-footer">
			<button class="btn btn-secondary" type="button" data-action="study-prev" ${index <= 0 ? "disabled" : ""}>${icon("arrow-left", 17)}上一题</button>
			<div class="footer-center">
				${
					inStudy
						? `<button class="mark-btn review ${progress.status === "review" ? "active" : ""}" type="button" data-action="study-mark" data-mark="review">${icon("rotate-ccw", 17)}待复习</button>
							<button class="mark-btn master ${progress.status === "correct" ? "active" : ""}" type="button" data-action="study-mark" data-mark="correct">${icon("circle-check", 17)}已掌握</button>`
						: exam
							? `<span class="footer-hint">${exam.status === "submitted" ? "试卷回顾" : draftHasAnswer(exam.answers?.[question.id]) ? "已作答，可回改" : "作答后可回改"}</span>`
							: `<span class="footer-hint">本轮 ${index + 1} / ${total}</span>`
				}
			</div>
			${
				exam?.status === "active" && last
					? `<button class="btn btn-primary submit-exam-btn" type="button" data-action="study-next">${icon("send", 17)}提交试卷</button>`
					: `<button class="btn btn-primary" type="button" data-action="study-next">${last ? (exam ? "返回成绩" : "完成本轮") : "下一题"}${icon("arrow-right", 17)}</button>`
			}
		</div>
	`;
}

function railControl() {
	const filtered = Object.values(ui.study.filter).some((value) => value && value !== "all");
	if (hasDockedRail()) return state.settings.leftCollapsed
		? `<button class="rail-trigger ${filtered ? "active" : ""}" type="button" data-action="toggle-left-rail" aria-expanded="false" title="展开左栏">${icon("panel-left-open", 17)}<span>展开左栏</span></button>`
		: "";
	return `<button type="button" class="rail-trigger ${filtered ? "active" : ""}" title="筛选范围" data-action="open-left-rail">${icon("list-filter", 16)}<span>范围</span></button>`;
}

function renderStudyToolbar() {
	const exam = activeExamDraft();
	const inStudy = ui.study.mode === "study";
	return `
		<div class="sheet-toolbar">
			<div class="study-tabs" role="group" aria-label="学习方式">
				${
					exam
						? `<span class="exam-mode-pill">${icon("timer", 16)}${exam.status === "submitted" ? "试卷回顾" : "限时考试"}</span>`
						: `<button type="button" class="${inStudy ? "active" : ""}" data-action="set-study-mode" data-mode="study">${icon("book-open-check", 17)}背题</button>
								<button type="button" class="${!inStudy && ["practice", "wrong", "favorite"].includes(ui.study.mode) ? "active" : ""}" data-action="set-study-mode" data-mode="practice">${icon("square-pen", 17)}刷题</button>`
				}
			</div>
			<div class="toolbar-actions">
				<button type="button" data-action="study-font" title="调整字体与字号" aria-label="调整字体与字号">${icon("type", 17)}<span>字号</span></button>
				${!exam ? `<button type="button" data-action="study-order" data-order="${ui.study.order === "normal" ? "random" : "normal"}" title="切换出题顺序">${icon(ui.study.order === "normal" ? "list-ordered" : "shuffle", 16)}<span>${ui.study.order === "normal" ? "顺序" : "随机"}</span></button>` : ""}
				<button type="button" data-action="study-focus" class="${ui.study.focus ? "active" : ""}" title="${ui.study.focus ? "退出专注 (Esc)" : "专注模式"}" aria-pressed="${ui.study.focus}">${icon(ui.study.focus ? "minimize-2" : "maximize-2", 16)}<span>${ui.study.focus ? "退出专注" : "专注"}</span></button>
				${railControl()}
				<button type="button" class="mobile-only rail-trigger" title="题目导航" data-action="open-right-rail">${icon("layout-grid", 16)}<span>题号</span></button>
			</div>
		</div>
	`;
}

function renderAnswerSheet(bank) {
	const typeTabs = [
		["blank", "填空"],
		["single", "选择"],
		["judge", "判断"],
		["short", "简答"],
		["essay", "论述"],
	];
	const typeGroup = (type) => (type === "multiple" ? "single" : type);
	const counts = { todo: 0, ok: 0, bad: 0, answered: 0, fav: 0 };
	const typeCounts = Object.fromEntries(typeTabs.map(([id]) => [id, 0]));
	const exam = activeExamDraft();
	const byId = new Map(bank.questions.map((q) => [q.id, q]));
	const detailById = new Map((exam?.result?.details || []).map((item) => [item.questionId, item]));
	const items = ui.study.orderIds
		.map((id, index) => {
			const question = byId.get(id);
			if (!question) return null;
			const progress = getProgress(state, bank.id, id);
			const record = answerRecord(question);
			let status = "todo";
			if (exam) {
				if (exam.status === "submitted") {
					const detail = detailById.get(id);
					status = detail?.correct === true ? "ok" : detail?.correct === false ? "bad" : "answered";
				} else if (draftHasAnswer(exam.answers?.[id])) {
					status = "answered";
				}
			} else if (record?.submitted) {
				status = record.correct === true ? "ok" : record.correct === false ? "bad" : "answered";
			} else if (progress.status === "correct") status = "ok";
			else if (progress.status === "wrong" || progress.status === "review") status = "bad";
			if (status === "todo") counts.todo += 1;
			else if (status === "ok") counts.ok += 1;
			else if (status === "bad") counts.bad += 1;
			else counts.answered += 1;
			if (progress.favorite) counts.fav += 1;
			const group = typeGroup(question.type);
			if (group in typeCounts) typeCounts[group] += 1;
			return { id, index, question, progress, status };
		})
		.filter(Boolean);
	const currentGroup = typeGroup(currentQuestion()?.type || "");
	const grid = ui.study.paletteView !== "list";
	const buttons = items
		.filter(({ question }) => exam || ui.study.order === "random" || typeGroup(question.type) === currentGroup)
		.map(({ index, question, progress, status }) => {
			const current = index === ui.study.index;
			const favorite = progress.favorite;
			if (grid) {
				return `<button class="palette-btn ${status} ${current ? "current" : ""}" type="button" data-action="study-jump" data-index="${index}" title="第 ${index + 1} 题${favorite ? " · 已收藏" : ""}" aria-label="第 ${index + 1} 题${favorite ? "，已收藏" : ""}" ${current ? 'aria-current="true"' : ""}>${index + 1}${favorite ? '<i class="palette-fav" aria-hidden="true"></i>' : ""}</button>`;
			}
			const summary = question.stem.replace(/\s+/g, " ").trim();
			return `<button class="palette-btn palette-row ${status} ${current ? "current" : ""}" type="button" data-action="study-jump" data-index="${index}" title="${attr(summary)}" aria-label="第 ${index + 1} 题${favorite ? "，已收藏" : ""}" ${current ? 'aria-current="true"' : ""}>
				<span class="palette-number">${index + 1}</span>
				<span class="palette-row-text">${esc(summary)}</span>
				${favorite ? icon("star", 14, "palette-star") : ""}
			</button>`;
		})
		.join("");
	const summaryItems = exam
		? [
				["未作答", counts.todo],
				["已作答", items.length - counts.todo],
				["收藏", counts.fav],
			]
		: [
				["已掌握", counts.ok],
				["待复习", counts.bad],
				["收藏", counts.fav],
			];
	const legendItems =
		exam?.status === "submitted"
			? [
					["ok", "正确"],
					["bad", "错误"],
					["answered", "主观题"],
					["fav", "收藏"],
				]
			: exam
				? [
						["todo", "未作答"],
						["answered", "已作答"],
						["fav", "收藏"],
					]
				: [
						["todo", "未标记"],
						["ok", "已掌握"],
						["bad", "待复习"],
						["fav", "收藏"],
					];
	return `
		<div class="answer-head">
			<div class="answer-head-title">
				${icon("layout-grid", 19)}
				<div><b>题目导航</b></div>
			</div>
			<div class="palette-head-actions">
				<button class="palette-view-btn" type="button" data-action="study-palette-view" data-view="${grid ? "list" : "grid"}" title="${grid ? "切换为题目列表" : "切换为题号网格"}" aria-label="${grid ? "切换为题目列表" : "切换为题号网格"}">${icon(grid ? "list" : "layout-grid", 17)}</button>
				<button class="rail-close mobile-only" type="button" data-action="close-rails" aria-label="关闭题目导航">${icon("x", 18)}</button>
			</div>
		</div>
		<div class="palette-summary">
			${summaryItems.map(([label, value]) => `<span>${label} <b>${value}</b></span>`).join("")}
		</div>
		<div class="palette-types" role="group" aria-label="按题型定位">
			${typeTabs.filter(([id]) => typeCounts[id])
				.map(
					([id, label]) => `<button type="button" class="${currentGroup === id ? "active" : ""}" data-action="study-jump-type" data-type="${id}" aria-pressed="${currentGroup === id}" ${typeCounts[id] ? "" : "disabled"} title="${label}题 · ${typeCounts[id]} 题">${label}</button>`,
				)
				.join("")}
		</div>
		<div class="palette-grid ${grid ? "" : "is-list"} ${items.length >= 1000 ? "large-bank" : ""}">${buttons || `<div class="palette-empty">当前范围没有题目</div>`}</div>
		<div class="palette-legend">
			${legendItems.map(([tone, label]) => `<span><i class="legend-dot ${tone}"></i>${label}</span>`).join("")}
		</div>
		${
			exam?.status === "active"
				? `<button class="btn btn-primary rail-wide-btn exam-submit-rail" type="button" data-action="exam-submit">${icon("send", 16)}提交试卷</button>`
				: ""
		}
	`;
}

function renderExamLanding(bank) {
	const papers = bank.papers || [];
	return `
		<div class="exam-landing">
			<div class="exam-landing-head">
				<span class="eyebrow-icon">${icon("timer", 22)}</span>
				<div><h2>选择一套试卷开始考试</h2><p>${papers.length ? "整卷按原有顺序作答，限时结束后自动交卷。" : "当前题库未预设整卷，可直接自组一份模拟考试。"}</p></div>
			</div>
			<div class="exam-paper-grid">
				${papers
					.map(
						(paper, index) => `<button class="exam-paper-card" type="button" data-action="start-paper" data-paper-id="${attr(paper.id)}">
							<span class="paper-card-index">${String(index + 1).padStart(2, "0")}</span>
							<b>${esc(paper.title)}</b>
							<p>${esc(paper.description || "按原卷顺序完成整卷训练。")}</p>
							<div><span>${icon("list-checks", 15)}${paper.questionIds.length} 题</span><span>${icon("clock-3", 15)}${paper.durationMin} 分钟</span><span>${icon("award", 15)}${paper.fullScore} 分</span></div>
							<em>开始考试 ${icon("arrow-right", 15)}</em>
						</button>`,
					)
					.join("")}
				<button class="exam-paper-card custom" type="button" data-action="open-exam-builder">
					<span class="paper-card-index">${icon("wand-sparkles", 22)}</span>
					<b>自组模拟卷</b>
					<p>自选题量、考试时长，从当前题库随机抽题。</p>
					<div><span>${icon("shuffle", 15)}随机抽题</span><span>${icon("sliders-horizontal", 15)}自由配置</span></div>
					<em>配置试卷 ${icon("arrow-right", 15)}</em>
				</button>
			</div>
			<div class="exam-rules">
				<b>考试说明</b>
				<p>选择、判断和填空自动计分。简答和论述在交卷后核对，可标记掌握情况，不计入卷面分。</p>
			</div>
		</div>
	`;
}

function renderExamResult(draft) {
	const result = draft.result;
	if (!result) return "";
	return `
		<div class="exam-result">
			<div class="result-hero">
				<div class="result-ring" style="--pct:${result.objectiveTotal ? Math.round((result.objectiveCorrect / result.objectiveTotal) * 100) : 0}">
					<b>${result.objectiveScore}</b><span>/ ${draft.fullScore} 分</span>
				</div>
				<div class="result-copy">
					<span>${result.automatic ? "时间到 · 自动交卷" : "试卷已提交"}</span>
					<h2>${esc(draft.title)}</h2>
					<p>客观题答对 <b>${result.objectiveCorrect}</b> / ${result.objectiveTotal} 题，作答 ${result.answered} / ${result.total} 题，用时 ${formatDuration(result.durationSec)}。</p>
					<div class="result-actions">
						<button class="btn btn-primary" type="button" data-action="exam-review">${icon("list-checks", 17)}逐题回看</button>
						<button class="btn btn-secondary" type="button" data-action="start-paper" data-paper-id="${attr(draft.paperId)}">${icon("rotate-ccw", 16)}${draft.paperId ? "再考一次" : "重新组卷"}</button>
						<button class="btn btn-ghost" type="button" data-action="exam-exit">${icon("library-big", 16)}返回题库</button>
					</div>
				</div>
			</div>
			<div class="result-metrics">
				<div><span>${icon("target", 18)}</span><b>${result.objectiveTotal ? Math.round((result.objectiveCorrect / result.objectiveTotal) * 100) : 0}%</b><small>客观题正确率</small></div>
				<div><span>${icon("circle-x", 18)}</span><b>${Math.max(0, result.objectiveTotal - result.objectiveCorrect)}</b><small>客观题失分</small></div>
				<div><span>${icon("notebook-pen", 18)}</span><b>${result.subjectiveAttempted} / ${result.subjectiveCount}</b><small>主观题作答</small></div>
				<div><span>${icon("clock-3", 18)}</span><b>${formatDuration(result.durationSec)}</b><small>本次用时</small></div>
			</div>
			<div class="result-details">
				<h3>逐题结果</h3>
				<div class="result-detail-grid">
					${result.details
						.map((detail, index) => {
							const status =
								detail.manualGrade !== undefined ? (detail.manualGrade ? ["ok", "自评掌握"] : ["bad", "待复习"])
								: detail.correct === true
									? ["ok", "正确"]
									: detail.correct === false
										? ["bad", "错误"]
										: ["neutral", "参考答案"];
							return `<button type="button" data-action="study-jump" data-index="${index}"><span class="${status[0]}">${index + 1}</span><div><b>${status[1]}</b><small>${detail.touched ? "已作答" : "未作答"}</small></div></button>`;
						})
						.join("")}
				</div>
			</div>
		</div>
	`;
}

function lastStudyQuestion(bank) {
	try {
		return localStorage.getItem(`zhiwen:last-study:${bank.id}`);
	} catch {
		return null;
	}
}

function questionSheet(question) {
	return `${renderStudyToolbar()}${renderQuestionCard(question)}${renderQuestionFooter(question)}`;
}

function rememberStudyQuestion(bank, question) {
	if (!question || ui.study.mode !== "study" || lastStudyQuestion(bank) === question.id) return;
	try {
		localStorage.setItem(`zhiwen:last-study:${bank.id}`, question.id);
	} catch { /* Browser storage may be unavailable. */ }
}

function renderStudy() {
	const bank = studyBank();
	if (!bank) {
		renderDashboard();
		return;
	}
	if (ui.study.bankId !== bank.id) resetStudyForBank(bank.id);
	if (ui.study.mode !== "exam" && activeExamDraft()) ui.study.examId = "";

	const stats = bankStats(bank, state);
	const modeCounts = { wrong: stats.wrong + stats.review };

	const exam = activeExamDraft();
	if (ui.study.mode !== "exam" && !ui.study.orderIds.length && !Object.values(ui.study.filter).some((value) => value && value !== "all")) {
		buildStudyOrder();
	}

	const question = currentQuestion();
	if (!question) ui.study.focus = false;
	rememberStudyQuestion(bank, question);
	const leftOffset = $(".left-rail")?.scrollTop || 0;
	const rightOffset = $(".right-rail")?.scrollTop || 0;
	const previousGrid = $(".palette-grid");
	const previousOffset = previousGrid?.scrollTop || 0;
	let sheet = "";
	if (ui.study.mode === "exam" && !exam) {
		sheet = renderExamLanding(bank);
	} else if (ui.study.mode === "exam" && exam?.status === "submitted" && !ui.study.reviewingExam) {
		sheet = renderExamResult(exam);
	} else if (!question) {
		sheet = `
			<div class="study-empty">
				<span>${icon(ui.study.mode === "wrong" ? "circle-check-big" : ui.study.mode === "favorite" ? "star" : "search-x", 34)}</span>
				<h2>${ui.study.mode === "wrong" ? "当前没有错题" : ui.study.mode === "favorite" ? "还没有收藏题目" : "没有符合筛选条件的题目"}</h2>
				<p>${ui.study.mode === "wrong" ? "刷题中答错的题会自动进入这里；背题标记待复习的题也会保留。" : ui.study.mode === "favorite" ? "在题目右上角点亮星标，重点内容会集中在这里。" : "放宽章节、题型、来源或搜索关键词后再试。"}</p>
				<div><button class="btn btn-primary" type="button" data-action="set-study-mode" data-mode="study">去背题</button>${railControl()}<button class="btn btn-secondary" type="button" data-action="study-reset-filter">重置筛选</button></div>
			</div>
		`;
	} else {
		sheet = questionSheet(question);
	}

	const examActive = exam?.status === "active";
	const timer = examActive ? Math.max(0, Math.floor((new Date(exam.endsAt).getTime() - Date.now()) / 1000)) : 0;
	const timerText = `${String(Math.floor(timer / 60)).padStart(2, "0")}:${String(timer % 60).padStart(2, "0")}`;
	const showRightRail = !(ui.study.mode === "exam" && !exam);
	const docked = hasDockedRail() && !state.settings.leftCollapsed;
	if (ui.study.mode === "exam" && (!exam || (exam.status === "submitted" && !ui.study.reviewingExam))) {
		const control = railControl();
		if (control) sheet = `<div class="toolbar-actions exam-rail-access">${control}</div>${sheet}`;
	}

	app.innerHTML = `
		<section class="view view-study mode-${ui.study.mode} ${ui.study.focus ? "focus-mode" : ""} ${docked ? "with-left" : ""}">
			<header class="study-page-head ${examActive ? "exam-live" : ""}">
				<div class="study-title-block">
					<div>
						<h1>${esc(exam?.title || bank.name)}</h1>
						<div class="study-progress"><span>已掌握 <b>${stats.mastered}</b> / ${stats.total} 题</span>
							<div class="progress-track small"><i style="width:${percent(stats.mastered, stats.total)}%"></i></div>
							<span>${percent(stats.mastered, stats.total)}%</span>
						</div>
					</div>
				</div>
				${
					examActive
						? `<div class="exam-clock" id="exam-clock" data-ends="${attr(exam.endsAt)}"><span>${icon("timer", 17)}剩余时间</span><b id="exam-timer">${timerText}</b><button type="button" data-action="exam-submit">${icon("send", 15)}交卷</button></div>`
						: `<div class="study-head-actions">
								${[["wrong", "circle-alert", "错题本"], ["favorite", "star", "收藏夹"], ["exam", "timer", "考试"]].map(([mode, ico, label]) =>
									`<button type="button" class="${ui.study.mode === mode ? "active" : ""}" data-action="set-study-mode" data-mode="${mode}">${icon(ico, 16)}${label}</button>`).join("")}
							</div>`
				}
			</header>
			<div class="study-layout ${showRightRail ? "" : "no-right"}">
				${docked || ui.study.leftOpen ? `<aside class="study-rail left-rail ${docked ? "docked" : "open"}" aria-label="练习范围">${renderStudyLeft(bank, stats, modeCounts)}</aside>` : ""}
				<article class="paper-sheet" id="paper-sheet">${sheet}</article>
				${showRightRail ? `<aside class="study-rail right-rail ${ui.study.rightOpen ? "open" : ""}" aria-label="答题卡">${renderAnswerSheet(bank)}</aside>` : ""}
			</div>
			<div class="rail-overlay ${ui.study.leftOpen || ui.study.rightOpen ? "show" : ""}" data-action="close-rails"></div>
			${
				state.settings.keyHints !== false
					? `<div class="shortcut-hints">
							<span><kbd>←</kbd><kbd>→</kbd> 切换题目</span>
							<span><kbd>Space</kbd> ${ui.study.mode === "study" ? "逐条揭晓" : "提交 / 下一题"}</span>
							<span><kbd>${question?.options.some((o) => o.key === "F") ? "Shift + F" : "F"}</kbd> 收藏</span>
							<span><kbd>Ctrl</kbd><kbd>K</kbd> 全库搜索</span>
						</div>`
					: ""
			}
		</section>
	`;
	refreshIcons(app);
	if ($(".left-rail")) $(".left-rail").scrollTop = leftOffset;
	if ($(".right-rail")) $(".right-rail").scrollTop = rightOffset;
	const grid = $(".palette-grid");
	const current = $(".palette-btn.current");
	if (grid && current) {
		grid.scrollTop = previousOffset;
		const bounds = grid.getBoundingClientRect();
		const item = current.getBoundingClientRect();
		if (item.top < bounds.top || item.bottom > bounds.bottom)
			grid.scrollTop += item.top - bounds.top - (bounds.height - item.height) / 2;
	}
	if (examActive) ensureExamTimer();
}

function ensureExamTimer() {
	clearInterval(examTimer);
	const clock = $("#exam-clock");
	if (!clock) return;
	const ends = new Date(clock.dataset.ends).getTime();
	examTimer = setInterval(() => {
		const remaining = Math.max(0, Math.floor((ends - Date.now()) / 1000));
		const target = $("#exam-timer");
		if (target)
			target.textContent = `${String(Math.floor(remaining / 60)).padStart(2, "0")}:${String(remaining % 60).padStart(2, "0")}`;
		if (remaining <= 0) {
			clearInterval(examTimer);
			const draft = activeExamDraft();
			if (draft?.status === "active") finishExam(draft, true);
		}
	}, 500);
}

function renderLibrary() {
	const query = ui.library.query.trim().toLowerCase();
	const matchesLibrary = (bank) => {
		const builtIn = Boolean(bank.builtIn || bank.sourceMeta?.type === "builtin");
		if (ui.library.filter === "builtin" && !builtIn) return false;
		if (ui.library.filter === "custom" && builtIn) return false;
		if (!query) return true;
		return [bank.name, bank.description, bank.subject, ...(bank.questions.map((q) => q.stem).slice(0, 30))]
			.join(" ")
			.toLowerCase()
			.includes(query);
	};
	const banks = state.banks.filter(matchesLibrary);
	const totalQuestions = state.banks.reduce((sum, bank) => sum + bank.questions.length, 0);
	const totalMastered = state.banks.reduce((sum, bank) => sum + bankStats(bank, state).mastered, 0);
	const cloudView = cloudStatusView();

	app.innerHTML = `
		<section class="view view-library">
			<header class="page-head">
				<div>
					<h1>我的题库</h1>
					<p>集中管理所有科目的题目、章节、整卷与学习进度。</p>
				</div>
				<div class="page-head-actions">
					<button class="btn btn-secondary" type="button" data-action="new-bank">${icon("folder-plus", 17)}新建空白题库</button>
					<a class="btn btn-primary" href="#/import">${icon("file-up", 17)}导入题库</a>
				</div>
			</header>
			<div class="library-overview">
				<div><span>${icon("library-big", 18)}</span><p><small>题库总数</small><b>${state.banks.length}</b></p></div>
				<div><span>${icon("list-checks", 18)}</span><p><small>题目总量</small><b>${totalQuestions}</b></p></div>
				<div><span>${icon("badge-check", 18)}</span><p><small>累计掌握</small><b>${totalMastered}</b></p></div>
				<div><span>${icon(cloudView.icon, 18)}</span><p><small>云端状态</small><b>${cloudView.signedIn ? "多端同步" : "本机离线"}</b></p></div>
			</div>
			<div class="library-toolbar">
				<label class="search-box">${icon("search", 17)}<input type="search" id="library-search" value="${attr(ui.library.query)}" placeholder="搜索题库、科目或题干片段"><kbd>Ctrl K</kbd></label>
				<div class="filter-pills" role="group" aria-label="题库类型">
					${[
						["all", "全部"],
						["builtin", "内置"],
						["custom", "自建"],
					]
						.map(
							([value, label]) =>
								`<button type="button" class="${ui.library.filter === value ? "active" : ""}" data-action="library-filter" data-filter="${value}">${label}</button>`,
						)
						.join("")}
				</div>
			</div>
			${
				banks.length
					? `<div class="bank-grid">${banks
							.map((bank) => renderBankCard(bank))
							.join("")}</div>`
					: renderEmptyState("没有匹配的题库", "调整搜索词或筛选条件，或导入一份新题库。", "folder-search", "导入题库", "navigate", "import")
			}
		</section>
	`;
	refreshIcons(app);
}

function renderBankCard(bank) {
	const stats = bankStats(bank, state);
	const isBuiltIn = Boolean(bank.builtIn || bank.sourceMeta?.type === "builtin");
	const isActive = state.activeBankId === bank.id;
	const pct = percent(stats.mastered, stats.total);
	const typeCounts = typeList(bank).slice(0, 4);
	const bankIcon = normalizeBankIconChoice(bank.icon);
	return `
		<article class="bank-card ${isActive ? "active-bank" : ""}" data-bank-card="${attr(bank.id)}" style="--bank-accent:${attr(bankAccentValue(bank))}">
			<div class="bank-card-top">
				<span class="bank-icon">${icon(bankIcon, 23)}</span>
				<div class="bank-card-title">
					<div><h2>${esc(bank.name)}</h2>${isActive ? `<span class="current-bank-tag">当前题库</span>` : ""}</div>
					<p>${esc(bank.subject || "综合科目")} · ${isBuiltIn ? "内置题库" : "我的题库"}</p>
				</div>
				<button class="icon-link" type="button" data-action="bank-appearance" data-bank-id="${attr(bank.id)}" title="题库图标与配色" aria-label="题库图标与配色">${icon("palette", 17)}</button>
				<button class="icon-link" type="button" data-action="bank-info" data-bank-id="${attr(bank.id)}" title="题库详情" aria-label="题库详情">${icon("info", 17)}</button>
			</div>
			<p class="bank-desc">${esc(bank.description || "尚未填写题库简介。可在编辑器中逐题修订，也可以继续追加导入。")}</p>
			<div class="bank-type-row">${typeCounts.map((item) => `<span>${TYPE_LABELS[item.type]} <b>${item.count}</b></span>`).join("")}${bank.papers?.length ? `<span>整卷 <b>${bank.papers.length}</b></span>` : ""}</div>
			<div class="bank-progress-row">
				<div><span>掌握进度</span><b>${stats.mastered} / ${stats.total}</b></div>
				<div class="progress-track"><i style="width:${pct}%"></i></div>
			</div>
			<div class="bank-mini-stats">
				<span><b>${stats.total}</b>题目</span>
				<span><b>${stats.accuracy == null ? "—" : `${stats.accuracy}%`}</b>正确率</span>
				<span><b>${stats.wrong + stats.review}</b>待复习</span>
				<span><b>${stats.favorite}</b>收藏</span>
			</div>
			<div class="bank-card-actions">
				<button class="btn btn-primary btn-small" type="button" data-action="bank-study" data-bank-id="${attr(bank.id)}">${isActive ? "继续学习" : "开始学习"}${icon("arrow-right", 15)}</button>
				<button class="btn btn-secondary btn-small" type="button" data-action="bank-edit" data-bank-id="${attr(bank.id)}">${icon("pencil-line", 15)}编辑</button>
				<button class="icon-btn-small" type="button" data-action="bank-export" data-bank-id="${attr(bank.id)}" title="导出 JSON">${icon("download", 16)}</button>
				<button class="icon-btn-small" type="button" data-action="bank-export-txt" data-bank-id="${attr(bank.id)}" title="导出 TXT">${icon("file-text", 16)}</button>
				<button class="icon-btn-small" type="button" data-action="bank-duplicate" data-bank-id="${attr(bank.id)}" title="复制题库">${icon("copy", 16)}</button>
				<button class="icon-btn-small danger" type="button" data-action="bank-delete" data-bank-id="${attr(bank.id)}" title="删除题库">${icon("trash-2", 16)}</button>
			</div>
		</article>
	`;
}

const IMPORT_SIDEBAR_TEMPLATES = [
	{
		key: "standard",
		title: "标准文本模板",
		note: "包含六种题型，逐项说明题干、选项、答案、解析、关键词、分类、来源、标签和备注怎么写。",
		tag: "TXT",
	},
	{
		key: "compact",
		title: "紧凑题库模板",
		note: "只保留题号、题型、题干、选项、答案和可选分类，适合从聊天记录或短文本快速整理。",
		tag: "TXT",
	},
	{
		key: "subjective",
		title: "简答与论述",
		note: "演示多行参考答案，以及“| 分要点、顿号并列、/ 分隔同义词”的关键词写法。",
		tag: "TXT",
	},
	{
		key: "dualQuestions",
		title: "题目卷 + 答案卷",
		note: "题目与答案分成两份文件，按题号匹配；题目文件也可以写解析、分类和来源。",
		tag: "双文件",
		dualPair: ["dualQuestions", "dualAnswers"],
	},
	{
		key: "csv",
		title: "Excel / CSV 表头模板",
		note: "一行一题，列名对应题干、题型、选项、答案、解析、分类、来源、标签、关键词和备注。",
		tag: "CSV",
	},
	{
		key: "json",
		title: "规范 JSON 模板",
		note: "附字段说明，覆盖单题分类、多空等价答案、关键词、标签、备注、配图和整卷。",
		tag: "JSON",
	},
	{
		key: "html",
		title: "HTML 题库页面",
		note: "支持上传题库 HTML，读取内嵌 JSON、常见题目数组或可见题目文字；脚本不会执行。",
		tag: "HTML",
	},
];

function templateCard(item) {
	return `<div class="template-card">
		<div class="template-card-head"><span>${esc(item.tag)}</span><b>${esc(item.title)}</b></div>
		<p>${esc(item.note)}</p>
		<div class="template-actions">
			<button type="button" data-action="import-template" data-template="${item.key}">${icon("wand-sparkles", 15)}填入示例</button>
			${(item.dualPair || [item.key]).map((key) => `<button type="button" data-action="import-download-template" data-template="${key}">${icon("download", 15)}下载${item.dualPair ? (key === "dualQuestions" ? "题目" : "答案") : "模板"}</button>`).join("")}
		</div>
	</div>`;
}

const IMPORT_FIELD_GUIDE = [
	{
		field: "题号 + [题型] + 题干",
		required: "必填",
		help: "每题从“1. [单选题] 题干”开始，题与题之间空一行。",
	},
	{
		field: "选项",
		required: "选择 / 判断题",
		help: "A. 内容、B. 内容……；判断题可省略，答案直接写“正确 / 错误”。",
	},
	{
		field: "答案",
		required: "必填",
		help: "单选写 A；多选写 ABC；多个空用 | 分隔；简答、论述可换行分点。",
	},
	{
		field: "关键词",
		required: "主观题可选",
		help: "| 分隔不同要点，顿号表示并列必答词，/ 分隔同义词。",
	},
	{
		field: "分类",
		required: "可选",
		help: "单题写“分类：xxx”；批量写“## 分类：xxx”。单题优先级最高。",
	},
	{
		field: "来源 / 标签",
		required: "可选",
		help: "多个值用顿号隔开，例如“来源：期末试卷”“标签：基础、易错”。",
	},
	{
		field: "解析 / 备注",
		required: "可选",
		help: "可写多行；“解析”说明答案依据，“备注”适合校对说明或记忆提示。",
	},
];

function importGuide(tab) {
	if (tab === "backup") return "";
	const mainKey = tab === "dual" ? "dualQuestions" : "standard";
	const main = IMPORT_SIDEBAR_TEMPLATES.find((item) => item.key === mainKey);
	const fieldRows = IMPORT_FIELD_GUIDE.map(
		(item) =>
			`<tr><td>${esc(item.field)}</td><td>${esc(item.required)}</td><td>${esc(item.help)}</td></tr>`,
	).join("");
	const quickGuide =
		tab === "dual"
			? `<pre># 题目卷
1. 一周有几天？
A. 五天
B. 七天
分类：生活常识

# 答案卷
1. B
2. ABC
3. 民主集中制</pre>
		<ul>
			<li>题目卷按题号编号，可写题干、选项、解析、分类、来源和标签。</li>
			<li>答案卷一行一题，写 B、ABC 或“民主集中制”等答案。</li>
			<li>题号优先匹配；没有题号时按先后顺序合并。</li>
		</ul>`
			: `<pre># 以 # 开头的行是注释，导入时忽略
1. [单选题] 一周有几天？
A. 五天
B. 七天
答案：B
解析：按题意判断（可选）
分类：生活常识
来源：课程讲义（可选）
标签：基础、必背（可选）</pre>
		<ul>
			<li>单选写 A，多选写 ABC；判断题可写 A/B 或“正确 / 错误”。</li>
			<li>多空填空用 | 分隔；简答、论述参考答案可换行分点。</li>
			<li>分类优先级：单题“分类：” &gt; 批量“## 分类：” &gt; 页面“默认分类”。</li>
			<li>主观题关键词格式：“目标、计划|复盘/回顾”。</li>
		</ul>`;
	return `<aside class="template-side">
		<div class="template-side-head"><h2>${tab === "dual" ? "按题号合并" : "第一次导入"}</h2>
			<p>${tab === "dual" ? "题目与答案分成两份文件，题号要一一对应。" : "已有文件可直接上传；自己整理时，建议先下载带注释的标准模板。"} </p>
		</div>
		${templateCard(main)}
		<div class="format-cheatsheet">
			<b>${icon(tab === "dual" ? "files" : "file-text", 16)}${tab === "dual" ? "双文件这样写" : "一题这样写"}</b>
			${quickGuide}
			<details class="field-reference" open>
				<summary>完整字段说明</summary>
				<table class="field-table">
					<thead><tr><th>字段</th><th>是否必填</th><th>填写方法</th></tr></thead>
					<tbody>${fieldRows}</tbody>
				</table>
			</details>
		</div>
		${tab !== "dual" ? `<details class="more-templates"><summary>其他格式与分卷模板</summary>
			<div class="template-list">${IMPORT_SIDEBAR_TEMPLATES.slice(1).map(templateCard).join("")}</div>
		</details>` : ""}
	</aside>`;
}

function renderImport() {
	const imp = ui.import;
	const tab = imp.tab;
	const existingOptions = state.banks
		.map((bank) => `<option value="${attr(bank.id)}" ${imp.target === bank.id ? "selected" : ""}>追加到：${esc(bank.name)}</option>`)
		.join("");

	app.innerHTML = `
		<section class="view view-import">
			<header class="page-head">
				<div>
					<h1>导入题库</h1>
					<p>粘贴内容或上传文件，核对预览后再入库。</p>
				</div>
				<div class="page-head-actions"><a class="btn btn-secondary" href="#/library">${icon("library-big", 17)}返回题库</a></div>
			</header>
			<div class="import-layout ${tab === "backup" ? "backup-layout" : ""}">
				<section class="import-workbench">
					<div class="import-tabs" role="tablist" aria-label="导入方式">
						${[
							["text", "text-cursor-input", "粘贴文本"],
							["file", "file-up", "上传文件"],
							["dual", "files", "题目 + 答案"],
							["backup", "archive-restore", "备份恢复"],
						]
							.map(
								([value, ico, label]) =>
									`<button type="button" class="${tab === value ? "active" : ""}" data-action="import-tab" data-tab="${value}">${icon(ico, 17)}${label}</button>`,
							)
							.join("")}
					</div>
					${
						tab === "text"
							? `<div class="import-pane">
								<div class="import-pane-head"><div><h2>粘贴题目与答案</h2><p>自动识别文本、表格、JSON 和 HTML。</p></div><div class="paste-tools"><button class="text-action-btn" type="button" data-action="import-template" data-template="standard">填入示例</button><button class="text-action-btn" type="button" data-action="import-clear-text">清空</button></div></div>
								<textarea id="import-text" class="import-editor" spellcheck="false" placeholder="1. [单选题] 一周有几天？&#10;A. 五天&#10;B. 七天&#10;答案：B&#10;&#10;2. [填空题] 一小时有____分钟。&#10;答案：60">${esc(imp.text)}</textarea>
								<div class="import-pane-actions"><button class="btn btn-primary" type="button" data-action="import-parse-text">${icon("scan-text", 17)}解析为题目预览</button><span>${icon("shield-check", 15)}内容只在本机浏览器处理</span></div>
							</div>`
							: tab === "file"
								? `<div class="import-pane">
									<div class="import-pane-head"><div><h2>上传题库文件</h2><p>支持 .html、.htm、.txt、.md、.json、.csv、.tsv、.docx、.xlsx；HTML 脚本不会执行，旧版 .doc/.xls/PDF 请先转换。</p></div></div>
									<label class="file-drop ${imp.fileName ? "has-file" : ""}" for="import-file">
										<span>${icon(imp.fileName ? "file-check-2" : "cloud-upload", 34)}</span>
										<b>${imp.fileName ? esc(imp.fileName) : "选择文件或拖到这里"}</b>
										<small>${imp.fileName ? "文件已在本机解析；可重新选择其他文件" : "单个文件建议不超过 30 MB，图片型 PDF 需先转成文字"}</small>
										<input id="import-file" type="file" accept=".html,.htm,.txt,.md,.json,.csv,.tsv,.docx,.xlsx" hidden>
									</label>
									${imp.sourceText && imp.fileName ? `<details class="extracted-text"><summary>查看本次提取的原始文本</summary><pre>${esc(imp.sourceText.slice(0, 20000))}${imp.sourceText.length > 20000 ? "\n…" : ""}</pre></details>` : ""}
									<div class="import-pane-actions"><button class="btn btn-primary" type="button" data-action="import-parse-file" ${imp.fileName ? "" : "disabled"}>${icon("scan-text", 17)}解析为题目预览</button><span>${icon("shield-check", 15)}文件不会上传到服务器</span></div>
								</div>`
								: tab === "dual"
									? `<div class="import-pane">
										<div class="import-pane-head"><div><h2>题目文件 + 答案文件</h2><p>适合题目与答案分卷的资料。系统优先按题号匹配，未标题号时按顺序合并。</p></div></div>
										<div class="dual-files">
											<label><span>题目文件（可选）</span><input id="import-dual-questions-file" type="file" accept=".txt,.md,.docx"><em>${esc(imp.dualQuestionFile || "未选择")}</em></label>
											<label><span>答案文件（可选）</span><input id="import-dual-answers-file" type="file" accept=".txt,.md,.docx"><em>${esc(imp.dualAnswerFile || "未选择")}</em></label>
										</div>
										<div class="dual-editors">
											<label><span>题目文本</span><textarea id="import-dual-questions" class="import-editor" placeholder="1. 题干…&#10;A. 选项一&#10;B. 选项二">${esc(imp.dualQuestions)}</textarea></label>
											<label><span>答案文本</span><textarea id="import-dual-answers" class="import-editor" placeholder="1. B&#10;2. ACD&#10;3. 民主集中制">${esc(imp.dualAnswers)}</textarea></label>
										</div>
										<div class="import-pane-actions"><button class="btn btn-primary" type="button" data-action="import-parse-dual">${icon("combine", 17)}合并并生成预览</button><button class="text-action-btn" type="button" data-action="import-clear-dual">清空双文件</button></div>
									</div>`
									: `<div class="import-pane backup-pane">
										<div class="import-pane-head"><div><h2>恢复完整备份</h2><p>读取由“知问题库”导出的 JSON 备份，恢复题库、进度、错题、收藏、笔记和外观设置。</p></div></div>
										<label class="file-drop" for="import-backup-file">
											<span>${icon("archive-restore", 34)}</span>
											<b>选择完整备份 JSON</b>
											<small>恢复会替换当前全部本地数据，选择文件后还会再次确认</small>
											<input id="import-backup-file" type="file" accept=".json,application/json" hidden>
										</label>
										<div class="backup-options-note">${icon("triangle-alert", 17)}<p>只想追加一个科目时，请不要用完整备份恢复；返回“上传文件”选择单个题库 JSON 即可。</p></div>
									</div>`
					}
					${
						tab !== "backup"
							? `<div class="import-meta">
								<h2>保存到哪里</h2>
								<div class="form-grid four">
									<label><span>入库方式</span><select id="import-target"><option value="new" ${imp.target === "new" ? "selected" : ""}>创建新题库</option>${existingOptions}</select></label>
									<label><span>题库名称</span><input id="import-bank-name" value="${attr(imp.bankName)}" placeholder="例如：党务知识强化题库" ${imp.target !== "new" ? "disabled" : ""}></label>
									<label><span>科目 / 分组（可选）</span><input id="import-subject" value="${attr(imp.subject)}" placeholder="例如：党课学习" ${imp.target !== "new" ? "disabled" : ""}></label>
									<label><span>默认分类（可选）</span><input id="import-category" value="${attr(imp.category)}" placeholder="只给未写分类的题兜底，可留空"></label>
								</div>
								<label class="full-field"><span>题库简介</span><input id="import-description" value="${attr(imp.description)}" placeholder="说明资料来源、适用考试或复习范围" ${imp.target !== "new" ? "disabled" : ""}></label>
							</div>`
							: ""
					}
				</section>
				${importGuide(tab)}
			</div>
			${renderImportPreview()}
		</section>
	`;
	refreshIcons(app);
}

function renderImportPreview() {
	const preview = ui.import.preview;
	if (!preview) {
		return `
			<section class="import-preview empty-preview">
				<div class="preview-empty-icon">${icon("list-checks", 28)}</div>
				<div><h2>解析预览会出现在这里</h2><p>可先查看题型统计、缺答案提示和逐题内容，确认无误后再写入题库。</p></div>
			</section>
		`;
	}
	const questions = preview.questions || [];
	const typeCounts = {};
	for (const question of questions) typeCounts[question.type] = (typeCounts[question.type] || 0) + 1;
	const categoryCounts = {};
	for (const question of questions) {
		const name = question.category || "未分类";
		categoryCounts[name] = (categoryCounts[name] || 0) + 1;
	}
	const categories = Object.entries(categoryCounts).sort(
		(a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN"),
	);
	const visibleCategories = categories.slice(0, 24);
	const remainingCategories = categories.length - visibleCategories.length;
	const targetBank =
		ui.import.target === "new" ? null : state.banks.find((bank) => bank.id === ui.import.target);
	const candidateBankId = ui.import.target === "new" ? candidateImportBankId() : "";
	const sameSourceBank =
		ui.import.target === "new"
			? state.banks.find((bank) => bank.id === candidateBankId) || null
			: null;
	const comparisonBank = targetBank || sameSourceBank;
	const duplicateCount = comparisonBank
		? questions.filter((question) => {
				const normalized = normalizedText(question.stem);
				return comparisonBank.questions.some((existing) => normalizedText(existing.stem) === normalized);
			}).length
		: 0;
	const confirmLabel = sameSourceBank
		? `确认更新“${sameSourceBank.name}”`
		: `确认导入 ${questions.length} 题`;
	return `
		<section class="import-preview" data-import-bank-id="${attr(candidateBankId)}" data-same-source="${attr(sameSourceBank?.id || "")}">
			<div class="preview-head">
				<div><span class="preview-mark">${icon("scan-eye", 21)}</span><div><h2>解析预览</h2><p>${ui.import.fileName ? `${esc(ui.import.fileName)} · ` : ""}识别到 <b>${questions.length}</b> 道题${preview.papers?.length ? `、${preview.papers.length} 套整卷` : ""}${preview.profile?.format ? ` · 格式 ${esc(preview.profile.format.toUpperCase())}` : ""}${preview.profile?.strategy ? ` · ${esc(preview.profile.strategy)}` : ""}</p></div></div>
				<div class="preview-actions">
					<button class="btn btn-ghost btn-small" type="button" data-action="import-clear-preview">${icon("x", 15)}清除预览</button>
					<button class="btn btn-primary" type="button" data-action="import-confirm" ${questions.length ? "" : "disabled"}>${icon("badge-check", 17)}${esc(confirmLabel)}</button>
				</div>
			</div>
			<div class="preview-stats">
				${TYPE_ORDER.filter((type) => typeCounts[type])
					.map((type) => `<span><i class="type-dot type-${type}"></i>${TYPE_LABELS[type]} <b>${typeCounts[type]}</b></span>`)
					.join("")}
				${preview.warnings?.length ? `<span class="warning-stat">${icon("triangle-alert", 15)}提示 <b>${preview.warnings.length}</b></span>` : ""}
				${duplicateCount ? `<span class="warning-stat">${icon("copy", 15)}目标题库已有重复题干 <b>${duplicateCount}</b></span>` : ""}
				${sameSourceBank ? `<span class="warning-stat">${icon("cloud-check", 15)}同源题库已存在，导入会更新内容并保留稳定 ID 与云端进度</span>` : ""}
			</div>
				${
					categories.length
						? `<div class="preview-category-band">
							<b>${icon("book-marked", 14)}分类分布</b>
							<div class="preview-category-chips">
								${visibleCategories
									.map(
										([name, count]) =>
											`<span class="${name === "未分类" ? "warning" : ""}">${esc(name)} <b>${count}</b></span>`,
									)
									.join("")}
								${remainingCategories ? `<span class="more">另 ${remainingCategories} 类</span>` : ""}
							</div>
						</div>`
						: ""
				}
			${
				preview.warnings?.length
					? `<details class="preview-warnings" open><summary>${icon("triangle-alert", 16)}查看解析提示（${preview.warnings.length}）</summary><ul>${preview.warnings.map((warning) => `<li>${esc(warning)}</li>`).join("")}</ul></details>`
					: ""
			}
			<div class="preview-question-list">
				${questions
					.map(
						(question, index) => `<article class="preview-question-card" data-preview-card="${index}">
							<div class="preview-q-head">
								<div><span class="preview-index">${index + 1}</span><span class="type-tag type-${question.type}">${TYPE_LABELS[question.type]}</span>${question.category ? `<span class="meta-chip">${esc(question.category)}</span>` : ""}${question.answerText || question.answerKeys.length ? "" : `<span class="issue-chip">${icon("circle-alert", 13)}缺少答案</span>`}</div>
								<button type="button" class="icon-btn-small danger" data-action="import-remove-preview" data-index="${index}" title="移除本题">${icon("trash-2", 15)}</button>
							</div>
							<h3>${esc(question.stem)}</h3>
							${question.options?.length ? `<div class="preview-options">${question.options.map((option) => `<span class="${question.answerKeys.includes(option.key) ? "correct" : ""}"><b>${esc(option.key)}</b>${esc(option.text)}</span>`).join("")}</div>` : ""}
							${question.answerText || question.answerKeys.length ? `<div class="preview-answer"><span>答案</span><p>${esc(answerDisplay(question))}</p></div>` : ""}
							${question.explanation ? `<p class="preview-explanation"><b>解析</b>${esc(question.explanation)}</p>` : ""}
								${question.keywords?.length ? `<p class="preview-explanation"><b>关键词</b>${esc(formatKeywords(question.keywords))}</p>` : ""}
								${question.note ? `<p class="preview-explanation"><b>备注</b>${esc(question.note)}</p>` : ""}
								${
									question.sources?.length || question.tags?.length
										? `<div class="preview-meta-row">
											${question.sources?.length ? `<span><b>来源</b>${esc(question.sources.join("、"))}</span>` : ""}
											${question.tags?.length ? `<span><b>标签</b>${esc(question.tags.join("、"))}</span>` : ""}
										</div>`
										: ""
								}
						</article>`,
					)
					.join("")}
			</div>
			<div class="preview-foot">
				<p>${icon("pencil-line", 15)}${
					sameSourceBank
						? `检测到同一来源已入库为“${esc(sameSourceBank.name)}”：确认后将更新题目内容，保留稳定题库/题目 ID，使各设备进度继续对齐。`
						: ui.import.target === "new"
							? "确认后会自动进入题目编辑器，可继续逐题订正答案、解析与分类。稳定 ID 让同一份文件在不同设备上对应同一科进度。"
							: `将追加 ${questions.length} 道题到“${esc(targetBank?.name || "")}”，重复题干不会被自动删除。`
				}</p>
				<button class="btn btn-primary" type="button" data-action="import-confirm" ${questions.length ? "" : "disabled"}>${icon("badge-check", 17)}${esc(confirmLabel)}</button>
			</div>
		</section>
	`;
}

function loadEditorForm(bankId, questionId, force = false) {
	const bank = state.banks.find((item) => item.id === bankId);
	if (!bank) return false;
	let question = questionById(bank, questionId);
	if (!question) {
		if (!bank.questions.length) {
			const created = normalizeQuestion(
				{ id: makeId("q"), number: 1, type: "single", stem: "", options: [], answerText: "" },
				0,
			);
			bank.questions.push(created);
			question = created;
			scheduleSave();
		} else {
			question = bank.questions[0];
		}
	}
	if (
		force ||
		ui.editor.bankId !== bank.id ||
		ui.editor.questionId !== question.id ||
		!ui.editor.form
	) {
		ui.editor.bankId = bank.id;
		ui.editor.questionId = question.id;
		ui.editor.form = cloneValue(question);
		ui.editor.issues = validateQuestion(ui.editor.form, bank);
		ui.editor.savedNotice = "";
	}
	return true;
}

function validateQuestion(question, bank) {
	const issues = [];
	if (!String(question.stem || "").trim()) issues.push("题干不能为空。");
	if (!Number.isFinite(Number(question.number)) || Number(question.number) < 1)
		issues.push("题号需为大于 0 的数字。");
	if (
		bank?.questions?.some(
			(other) => other.id !== question.id && Number(other.number) === Number(question.number),
		)
	) {
		issues.push("题号与本题库中的其他题目重复。");
	}
	if (question.options?.length) {
		if (question.options.length < 2) issues.push("选择题至少需要两个选项。");
		if (question.options.some((option) => !String(option.text || "").trim()))
			issues.push("存在空白选项。");
		if (!question.answerKeys?.length) issues.push("请至少勾选一个正确选项。");
		if (
			["single", "judge"].includes(question.type) &&
			question.answerKeys?.length > 1
		)
			issues.push(`${TYPE_LABELS[question.type]}只能设置一个正确选项。`);
		if (question.answerKeys?.some((key) => !question.options.some((option) => option.key === key)))
			issues.push("答案中包含不存在的选项。");
	} else if (question.type !== "blank" && question.type !== "short" && question.type !== "essay") {
		issues.push("当前题型需要选项与正确答案。");
	}
	if (question.type === "blank") {
		if (!question.blanks?.some((blank) => blank.accepted?.some((value) => String(value).trim())))
			issues.push("填空题至少需要一组有效答案。");
	}
	if (["short", "essay"].includes(question.type) && !String(question.answerText || "").trim())
		issues.push("主观题需要填写参考答案。");
	return issues;
}

function editorFormHtml(bank, question) {
	const issues = validateQuestion(question, bank);
	const optionRows = question.options?.length
		? question.options
		: [];
	const availableKeys = "ABCDEFGH".split("");
	const usedKeys = new Set(optionRows.map((option) => option.key));
	const nextKey = availableKeys.find((key) => !usedKeys.has(key)) || "";
	const isObjective = ["single", "multiple", "judge"].includes(question.type);
	return `
		<div class="editor-form-head">
			<div><span class="type-tag type-${question.type}">${TYPE_LABELS[question.type] || "题目"}</span><h2>${question.stem ? esc(question.stem.slice(0, 42)) : "新建空白题目"}</h2></div>
			<div class="editor-save-status ${issues.length ? "has-issues" : "is-complete"}" id="editor-save-status">${issues.length ? `${icon("circle-alert", 15)}${issues.length} 项待补全` : `${icon("circle-check", 15)}内容完整`}</div>
		</div>
		<div class="editor-field-grid top-grid">
			<label><span>原题号 / 题号</span><input type="number" min="1" data-editor-number value="${attr(question.number)}"></label>
			<label><span>题型</span><select data-editor-type>
				${TYPE_ORDER.map((type) => `<option value="${type}" ${question.type === type ? "selected" : ""}>${TYPE_LABELS[type]}</option>`).join("")}
			</select></label>
			<label><span>章节 / 分类</span><input data-editor-category value="${attr(question.category || "")}" placeholder="例如：党史基础"></label>
			<label><span>来源（逗号分隔）</span><input data-editor-sources value="${attr((question.sources || []).join("，"))}" placeholder="例如：2024期末，课堂习题"></label>
		</div>
		<label class="editor-field"><span>题干 <em>${question.type === "blank" ? "用 ____ 标记每个空" : "支持多行文本与公式符号"}</em></span><textarea data-editor-stem rows="4" placeholder="输入完整题干…">${esc(question.stem)}</textarea></label>
		${
			isObjective
				? `<section class="editor-options">
					<div class="editor-subhead"><div><h3>选项与正确答案</h3><p>${question.type === "multiple" ? "多选可勾选多个答案" : "单选 / 判断只保留一个答案"}</p></div><button class="text-action-btn" type="button" data-action="editor-add-option" ${nextKey ? "" : "disabled"}>${icon("plus", 15)}添加选项 ${nextKey}</button></div>
					<div class="editor-option-list">
						${optionRows
							.map(
								(option, index) => `<div class="editor-option-row ${question.answerKeys.includes(option.key) ? "is-answer" : ""}">
									<label class="editor-answer-toggle"><input type="checkbox" data-editor-answer-key value="${attr(option.key)}" ${question.answerKeys.includes(option.key) ? "checked" : ""}><span>${esc(option.key)}</span></label>
									<input data-editor-option-text="${index}" value="${attr(option.text)}" placeholder="选项 ${esc(option.key)} 内容">
									<button type="button" class="icon-btn-small danger" data-action="editor-remove-option" data-index="${index}" title="删除选项" ${optionRows.length <= 2 ? "disabled" : ""}>${icon("x", 15)}</button>
								</div>`,
							)
							.join("")}
					</div>
					${question.type === "judge" && !optionRows.some((option) => /正确|对|true/i.test(option.text)) ? `<button class="text-action-btn" type="button" data-action="editor-judge-defaults">${icon("list-restart", 15)}恢复“正确 / 错误”标准选项</button>` : ""}
				</section>`
				: ""
		}
		${
			question.type === "blank"
				? `<section class="editor-blanks">
					<div class="editor-subhead"><div><h3>逐空答案</h3><p>同一空的等价表述用 <code>|</code> 分隔，例如：中国工人阶级 | 工人阶级</p></div><button class="text-action-btn" type="button" data-action="editor-add-blank">${icon("plus", 15)}增加一空</button></div>
					<div class="editor-blank-list">
						${(question.blanks?.length ? question.blanks : [{ accepted: [] }])
							.map(
								(blank, index) => `<div class="editor-blank-row"><span>第 ${index + 1} 空</span><input data-editor-blank="${index}" value="${attr((blank.accepted || []).join(" | "))}" placeholder="答案或等价答案，用 | 分隔"><button type="button" class="icon-btn-small danger" data-action="editor-remove-blank" data-index="${index}" ${(question.blanks?.length || 0) <= 1 ? "disabled" : ""}>${icon("x", 15)}</button></div>`,
							)
							.join("")}
					</div>
				</section>`
				: ""
		}
		${["short", "essay"].includes(question.type) ? `<label class="editor-field"><span>评分关键词 <em>可选。用顿号分词，斜杠分隔同义词，竖线分隔要点</em></span><textarea data-editor-keywords rows="2" placeholder="目标、时间安排|复盘/回顾">${esc(formatKeywords(question.keywords))}</textarea></label>` : ""}
		<label class="editor-field"><span>${isObjective ? "答案展示文本" : "参考答案"} <em>${["short", "essay"].includes(question.type) ? "每行一条要点，背题时可逐条揭晓" : ""}</em></span><textarea data-editor-answer-text rows="${["short", "essay"].includes(question.type) ? 6 : 2}" placeholder="${isObjective ? "例如：A. 正确选项内容" : "输入完整参考答案…"}">${esc(question.answerText || "")}</textarea></label>
		<div class="editor-field-grid two-grid">
			<label class="editor-field"><span>解析</span><textarea data-editor-explanation rows="5" placeholder="说明正确答案的依据、干扰项为何错误或解题步骤…">${esc(question.explanation || "")}</textarea></label>
			<label class="editor-field"><span>备注 / 校对说明</span><textarea data-editor-note rows="5" placeholder="记录勘误、教材差异或记忆方法；背题揭晓后显示。">${esc(question.note || "")}</textarea></label>
		</div>
		<section class="editor-media">
			<div class="editor-subhead"><div><h3>题目配图</h3><p>可添加图片地址或上传本地图片；图表、地图、题图均会显示在题干上方。</p></div><label class="text-action-btn upload-link">${icon("image-plus", 15)}上传本地图片<input type="file" id="editor-image-file" accept="image/*" hidden></label></div>
			<div class="editor-media-add"><input id="editor-image-url" placeholder="粘贴图片 URL"><button type="button" class="btn btn-ghost btn-small" data-action="editor-add-media-url">${icon("link", 15)}添加地址</button></div>
			${question.media?.length ? `<div class="editor-media-list">${question.media.map((media, index) => `<div class="editor-media-item"><img src="${attr(media.src)}" alt="${attr(media.alt || "")}"><input data-editor-media-alt="${index}" value="${attr(media.alt || "")}" placeholder="图片说明（可选）"><button type="button" class="icon-btn-small danger" data-action="editor-remove-media" data-index="${index}">${icon("trash-2", 15)}</button></div>`).join("")}</div>` : ""}
		</section>
		<label class="editor-field"><span>标签 <em>用逗号分隔</em></span><input data-editor-tags value="${attr((question.tags || []).join("，"))}" placeholder="例如：易混，重点，需地图"></label>
		<div class="editor-issues" id="editor-issues">${issues.length ? `<b>${icon("triangle-alert", 16)}保存前请检查</b><ul>${issues.map((issue) => `<li>${esc(issue)}</li>`).join("")}</ul>` : `<span>${icon("badge-check", 16)}此题信息完整，可直接用于背题、刷题与组卷。</span>`}</div>
		<div class="editor-form-actions">
			<button class="btn btn-primary" type="button" data-action="editor-save">${icon("save", 17)}保存并落盘</button>
			<button class="btn btn-secondary" type="button" data-action="editor-preview-current">${icon("eye", 17)}在背题中打开</button>
			<button class="btn btn-ghost danger-text" type="button" data-action="editor-delete-question">${icon("trash-2", 16)}删除本题</button>
			<span>${icon("cloud-check", 14)}输入时自动保存到本机</span>
		</div>
	`;
}

function renderEditor() {
	const bank = state.banks.find((item) => item.id === ui.editor.bankId);
	if (!bank) {
		navigate("library", { replace: true });
		return;
	}
	const search = ui.editor.search.trim().toLowerCase();
	const questions = bank.questions.filter((question) => {
		if (!search) return true;
		return [question.stem, question.category, question.number, ...(question.sources || [])]
			.join(" ")
			.toLowerCase()
			.includes(search);
	});
	const form = ui.editor.form;
	app.innerHTML = `
		<section class="view view-editor">
			<header class="page-head editor-page-head">
				<div>
					<button class="back-link" type="button" data-action="navigate" data-route="library">${icon("arrow-left", 15)}返回题库</button>
					<h1>${esc(bank.name)}</h1>
					<p>直接修改题干、选项、答案、解析与配图；每次输入都会自动保存，可随时回到背题验证。</p>
				</div>
				<div class="page-head-actions">
					<span class="editor-count">${bank.questions.length} 题</span>
					<button class="btn btn-ghost" type="button" data-action="bank-appearance" data-bank-id="${attr(bank.id)}">${icon("palette", 17)}题库外观</button>
					<button class="btn btn-secondary" type="button" data-action="editor-add-question">${icon("file-plus-2", 17)}新增题目</button>
					<button class="btn btn-primary" type="button" data-action="editor-save">${icon("save", 17)}保存</button>
				</div>
			</header>
			<div class="editor-layout">
				<aside class="editor-side">
					<label class="search-box compact">${icon("search", 16)}<input type="search" id="editor-search" value="${attr(ui.editor.search)}" placeholder="搜索题号、题干、分类"></label>
					<div class="editor-list-meta"><span>题目列表</span><em>${questions.length} / ${bank.questions.length}</em></div>
					<div class="editor-question-list">
						${questions.length ? questions.map((question) => {
							const issues = validateQuestion(question, bank);
							const active = question.id === ui.editor.questionId;
							return `<button class="editor-question-item ${active ? "active" : ""}" type="button" data-action="editor-select" data-question-id="${attr(question.id)}"><span class="editor-q-number">${question.number || "—"}</span><div><b>${esc(question.stem || "未填写题干")}</b><small>${TYPE_LABELS[question.type] || "题目"}${question.category ? ` · ${esc(question.category)}` : ""}</small></div>${issues.length ? `<i class="issue-dot" title="${issues.length} 项待补全"></i>` : `<i class="ok-dot" title="内容完整"></i>`}</button>`;
						}).join("") : `<div class="editor-list-empty">没有符合条件的题目。</div>`}
					</div>
				</aside>
				<main class="editor-main">
					<div class="editor-form-card">${form ? editorFormHtml(bank, form) : `<div class="editor-list-empty">请选择一道题开始编辑。</div>`}</div>
				</main>
			</div>
		</section>
	`;
	refreshIcons(app);
}

function readingControls(settings) {
	return `<div class="reading-settings-grid">
		<div class="font-picks">
			<span>题目字体</span>
			${Object.entries(FONT_OPTIONS)
				.map(
					([key, font]) => `<button type="button" class="${settings.font === key ? "active" : ""}" data-action="setting-font" data-font="${key}" style="font-family:${attr(font.value)}"><b>知</b><span>${esc(font.label)}</span></button>`,
				)
				.join("")}
		</div>
		<div class="range-setting"><label><span>题目字号 <b id="font-size-value">${settings.fontSize}px</b></span><input type="range" min="19" max="34" step="1" value="${settings.fontSize}" data-setting-range="fontSize"></label><label><span>行高 <b id="line-height-value">${settings.lineHeight}</b></span><input type="range" min="1.6" max="2.2" step="0.05" value="${settings.lineHeight}" data-setting-range="lineHeight"></label></div>
	</div>
	<div class="reading-sample"><div class="q-stem">学而时习之，不亦说乎？</div><span class="option-text">温故而知新，可以为师矣。</span></div>`;
}

function renderSettings() {
	const settings = { ...DEFAULT_SETTINGS, ...state.settings };
	const cloudView = cloudStatusView();
	const deletedSeeds = Object.values(state.deletedSeedBanks || {})
		.filter(
			(entry) =>
				entry?.id && !state.banks.some((bank) => bank.id === entry.id),
		)
		.sort((a, b) => String(b.deletedAt || "").localeCompare(String(a.deletedAt || "")));
	app.innerHTML = `
		<section class="view view-settings">
			<header class="page-head">
				<div><h1>外观与设置</h1><p>风格立即生效；外观偏好保存在本机，登录后各科学习进度会同步到账号。</p></div>
				<div class="page-head-actions"><a class="btn btn-secondary" href="#/study">${icon("book-open-check", 17)}回到学习</a></div>
			</header>
			<div class="settings-layout">
				<main class="settings-main">
					<section class="settings-section">
						<div class="settings-section-head"><div><span>${icon("palette", 20)}</span><div><h2>主题配色</h2><p>六套完整界面配色，同时覆盖背景、卡片、文字、解析与答题状态。</p></div></div><em>当前：${esc(THEMES.find((item) => item.id === settings.theme)?.name || "宣纸朱砂")}</em></div>
						<div class="theme-gallery">
							${THEMES.map(
								(theme) => `<button class="theme-card ${settings.theme === theme.id ? "active" : ""}" type="button" data-action="setting-theme" data-theme="${theme.id}" style="--c1:${theme.colors[0]};--c2:${theme.colors[1]};--c3:${theme.colors[2]};--c4:${theme.colors[3]}">
									<span class="theme-preview"><i></i><i></i><i></i><i></i><b>Aa</b></span>
									<strong>${esc(theme.name)}</strong>
									<small>${esc(theme.note)}</small>
									${settings.theme === theme.id ? `<em>${icon("check", 14)}使用中</em>` : ""}
								</button>`,
							).join("")}
						</div>
					</section>
					<section class="settings-section">
						<div class="settings-section-head"><div><span>${icon("image", 20)}</span><div><h2>背景样式</h2><p>山水长卷用于页首与总览；其余选项影响整页环境背景。自定义图片会自动加柔化遮罩以保证文字可读。</p></div></div><em>当前：${esc(BACKGROUNDS.find((item) => item.id === settings.background)?.name || "水墨山峦")}</em></div>
						<div class="background-gallery">
							${BACKGROUNDS.map(
								(item) => `<button class="background-card bg-${item.id} ${settings.background === item.id ? "active" : ""}" type="button" data-action="setting-background" data-background="${item.id}">
									<span class="bg-preview"><i></i><b>知问</b></span>
									<strong>${esc(item.name)}</strong><small>${esc(item.note)}</small>
									${settings.background === item.id ? `<em>${icon("check", 14)}使用中</em>` : ""}
								</button>`,
							).join("")}
						</div>
						<label class="custom-bg-upload ${settings.background === "custom" ? "active" : ""}"><span>${icon("upload", 17)}${settings.customBackground ? "更换自定义背景" : "上传自定义背景（JPG / PNG / WebP，建议 1920px 以上）"}</span><input id="custom-bg-file" type="file" accept="image/jpeg,image/png,image/webp"></label>
					</section>
					<section class="settings-section">
						<div class="settings-section-head"><div><span>${icon("type", 20)}</span><div><h2>阅读体验</h2><p>题干、选项、作答和参考答案同步调整。缺少相应字体时使用设备的替代字体。</p></div></div></div>
						${readingControls(settings)}
						<div class="preference-switches">
							${renderSwitch("density", "紧凑布局", "减少留白，一屏显示更多题目", settings.density === "compact", "toggle-density")}
							${renderSwitch("manualWritten", "主观题手动自评", "开启后关键词仅供参考，自评不计入正确率。未设关键词的题始终自评。", Boolean(settings.manualWritten), "toggle-manual-written")}
							${renderSwitch("autoNext", "答对后自动下一题", "答对且无解析和校对说明的客观题自动前进", Boolean(settings.autoNext), "toggle-auto-next")}
							${renderSwitch("shuffleOptions", "选项随机排序", "背题、刷题时重排单选和多选，考试保留原序", Boolean(settings.shuffleOptions), "toggle-shuffle-options")}
							${renderSwitch("keyHints", "显示快捷键提示", "在题目下方显示方向键、空格与收藏快捷键", settings.keyHints !== false, "toggle-key-hints")}
							${renderSwitch("motion", "界面过渡动效", "保留弹窗、抽屉与状态切换的轻量过渡", settings.motion !== false, "toggle-motion")}
						</div>
					</section>
				</main>
				<aside class="settings-side">
					<section class="cloud-card" data-tone="${attr(cloudView.tone)}">
						<span class="cloud-card-icon">${icon(cloudView.icon, 23, cloudView.syncing ? "spin" : "")}</span>
						<h2>${cloudView.signedIn ? "多端同步已开启" : "登录同步各科进度"}</h2>
						<p>${cloudView.signedIn ? `${esc(cloudView.user?.displayName || "已登录")} · ${esc(cloudView.label)}。错题、收藏、笔记和考试记录会按科目合并。` : "登录后，本机进度会自动合并到账号；换设备登录即可继续各科复习。"}</p>
						<button class="btn ${cloudView.signedIn ? "btn-secondary" : "btn-primary"}" type="button" data-action="open-account">${icon("cloud", 17)}${cloudView.signedIn ? "账号与同步状态" : "登录并开启同步"}</button>
					</section>
					<section class="data-card">
						<span class="data-card-icon">${icon("database-backup", 24)}</span>
						<h2>数据与备份</h2>
						<p>题库正文保存在当前浏览器；登录后各科学习进度会同步到账号。更换设备、清理浏览器数据或迁移题库前，也建议导出完整备份。</p>
						<div class="data-actions">
							<button class="btn btn-primary" type="button" data-action="backup-export">${icon("download", 17)}导出完整备份</button>
							<label class="btn btn-secondary file-button">${icon("upload", 17)}导入备份 JSON<input id="settings-backup-file" type="file" accept=".json,application/json" hidden></label>
							<button class="btn btn-ghost" type="button" data-action="records-export">${icon("file-json", 17)}导出学习记录</button>
						</div>
						<div class="data-summary">
							<div><b>${state.banks.length}</b><span>题库</span></div>
							<div><b>${state.banks.reduce((sum, bank) => sum + bank.questions.length, 0)}</b><span>题目</span></div>
							<div><b>${state.history.length}</b><span>场记录</span></div>
						</div>
					</section>
					<section class="settings-restore-card">
						<h2>${icon("archive-restore", 18)}内置题库恢复</h2>
						<p>删除的内置题库不会显示在题库列表中，可在这里重新下载并恢复。</p>
						${
							deletedSeeds.length
								? `<div class="deleted-seed-list">${deletedSeeds
										.map(
											(entry) => `<div class="deleted-seed-row">
												<div><b>${esc(entry.name || entry.id)}</b><small>删除于 ${formatDate(entry.deletedAt, true)}</small></div>
												<button type="button" data-action="seed-bank-restore" data-bank-id="${attr(entry.id)}">${icon("archive-restore", 15)}恢复</button>
											</div>`,
										)
										.join("")}</div>`
								: `<div class="deleted-seed-empty">${icon("badge-check", 15)}<span>当前没有已删除的内置题库</span></div>`
						}
					</section>
					<section class="danger-card">
						<h2>${icon("triangle-alert", 18)}重置与清理</h2>
						<p>清空进度会保留题库和收藏，并在登录状态下同步清空云端进度；彻底重置会删除当前浏览器中的全部题库与记录。</p>
						<button type="button" data-action="clear-progress">${icon("eraser", 16)}清空答题进度（保留收藏）</button>
						<button type="button" class="danger" data-action="reset-all">${icon("trash-2", 16)}彻底重置并恢复内置题库</button>
					</section>
					<section class="privacy-card">
						<b>${icon("shield-check", 17)}本地优先</b>
						<p>上传的 HTML / Word / Excel 等文件只在浏览器本地解析，不会上传；登录后仅同步各科学习进度。除主动访问的外部题图 URL 外，不发送题库正文。</p>
					</section>
				</aside>
			</div>
		</section>
	`;
	refreshIcons(app);
}

function renderSwitch(key, title, note, checked, action) {
	return `
		<button class="switch-row ${checked ? "on" : ""}" type="button" role="switch" aria-checked="${checked}" data-action="${action}">
			<span><b>${esc(title)}</b><small>${esc(note)}</small></span>
			<i><em></em></i>
		</button>
	`;
}

function lastDays(count = 7) {
	const days = [];
	const now = new Date();
	for (let i = count - 1; i >= 0; i -= 1) {
		const date = new Date(now);
		date.setDate(now.getDate() - i);
		const key = dayKey(date);
		const day = state.daily?.[key] || {};
		const answered = Object.values(day).reduce((sum, item) => sum + (Number(item.answered) || 0), 0);
		const correct = Object.values(day).reduce((sum, item) => sum + (Number(item.correct) || 0), 0);
		days.push({ key, date, answered, correct, label: `${date.getMonth() + 1}/${date.getDate()}` });
	}
	return days;
}

function renderRecords() {
	const allStats = state.banks.reduce(
		(acc, bank) => {
			const stats = bankStats(bank, state);
			acc.total += stats.total;
			acc.mastered += stats.mastered;
			acc.wrong += stats.wrong + stats.review;
			acc.attempts += stats.attempts;
			acc.correct += stats.correct;
			return acc;
		},
		{ total: 0, mastered: 0, wrong: 0, attempts: 0, correct: 0 },
	);
	const accuracy = allStats.attempts ? Math.round((allStats.correct / allStats.attempts) * 100) : null;
	const days = lastDays(7);
	const maxAnswered = Math.max(1, ...days.map((day) => day.answered));
	const today = todayStats(state);
	const history = state.history || [];
	app.innerHTML = `
		<section class="view view-records">
			<header class="page-head">
				<div><h1>学习记录</h1><p>从每日作答到整卷考试，回看正确率、薄弱环节和时间分配。</p></div>
				<div class="page-head-actions"><button class="btn btn-secondary" type="button" data-action="records-export">${icon("file-json", 17)}导出记录</button><a class="btn btn-primary" href="#/study">${icon("book-open-check", 17)}继续学习</a></div>
			</header>
			<div class="record-metrics">
				<div><span>${icon("activity", 20)}</span><p><small>今日作答</small><b>${today.answered}</b><em>${today.accuracy == null ? "还没有今日数据" : `今日正确率 ${today.accuracy}%`}</em></p></div>
				<div><span>${icon("target", 20)}</span><p><small>累计正确率</small><b>${accuracy == null ? "—" : `${accuracy}%`}</b><em>共作答 ${allStats.attempts} 次</em></p></div>
				<div><span>${icon("badge-check", 20)}</span><p><small>已掌握题目</small><b>${allStats.mastered}</b><em>覆盖 ${percent(allStats.mastered, allStats.total)}% 题库</em></p></div>
				<div><span>${icon("clipboard-check", 20)}</span><p><small>整卷记录</small><b>${history.filter((item) => item.type === "exam").length}</b><em>${allStats.wrong} 道待复习</em></p></div>
			</div>
			<div class="records-grid">
				<section class="weekly-card">
					<div class="section-title-row compact"><div><span class="section-icon">${icon("chart-column-increasing", 18)}</span><div><h2>近 7 天作答</h2><p>每日新增作答次数与正确率</p></div></div><span class="record-total">${days.reduce((sum, day) => sum + day.answered, 0)} 次</span></div>
					<div class="weekly-chart">
						${days
							.map(
								(day) => `<div class="chart-column"><div class="chart-bar-wrap"><i style="height:${Math.max(4, Math.round((day.answered / maxAnswered) * 100))}%"><span>${day.answered || ""}</span></i></div><b>${day.label}</b><small>${day.answered && day.correct != null ? `${Math.round((day.correct / day.answered) * 100)}%` : "—"}</small></div>`,
							)
							.join("")}
					</div>
					<div class="weekly-note">${icon("info", 15)}柱高表示当日作答次数，下方百分比显示当日作答正确率。</div>
				</section>
				<section class="subject-stats-card">
					<div class="section-title-row compact"><div><span class="section-icon">${icon("library-big", 18)}</span><div><h2>分科进度</h2><p>各题库掌握情况</p></div></div></div>
					<div class="subject-stat-list">
						${state.banks
							.map((bank) => {
								const stats = bankStats(bank, state);
								return `<button type="button" data-action="records-open-bank" data-bank-id="${attr(bank.id)}"><span class="subject-stat-icon">${icon(bank.icon || "book-open-check", 18)}</span><div><b>${esc(bank.name)}</b><div class="progress-track"><i style="width:${percent(stats.mastered, stats.total)}%"></i></div><small>${stats.mastered} / ${stats.total} 已掌握 · ${stats.wrong + stats.review} 道待复习</small></div><strong>${percent(stats.mastered, stats.total)}%</strong></button>`;
							})
							.join("")}
					</div>
				</section>
			</div>
			<section class="history-card">
				<div class="section-title-row compact"><div><span class="section-icon">${icon("history", 18)}</span><div><h2>考试与学习记录</h2><p>完成整卷考试后自动归档，最多保留最近 200 条。</p></div></div><button class="text-action-btn" type="button" data-action="records-clear">${icon("eraser", 15)}清空记录</button></div>
				${
					history.length
						? `<div class="history-table-wrap"><table class="history-table"><thead><tr><th>时间</th><th>题库 / 试卷</th><th>类型</th><th>作答</th><th>正确率</th><th>自动得分</th><th>用时</th><th></th></tr></thead><tbody>${history
								.map(
									(item) => `<tr><td>${formatDate(item.createdAt, true)}</td><td><b>${esc(item.title || item.bankName || "学习记录")}</b><small>${esc(item.bankName || "")}</small></td><td><span class="history-type">${item.type === "exam" ? "整卷考试" : "练习"}</span></td><td>${item.answered ?? 0} / ${item.total ?? 0}</td><td>${item.accuracy == null ? "—" : `${item.accuracy}%`}</td><td>${item.score == null ? "—" : item.score}</td><td>${formatDuration(item.durationSec)}</td><td><button class="icon-btn-small" type="button" data-action="records-open-bank" data-bank-id="${attr(item.bankId)}" title="打开题库">${icon("arrow-up-right", 15)}</button></td></tr>`,
								)
								.join("")}</tbody></table></div>`
						: `<div class="history-empty"><span>${icon("clipboard-list", 28)}</span><b>还没有整卷记录</b><p>完成一次限时考试后，得分、正确率与用时就会出现在这里。</p><button class="btn btn-secondary btn-small" type="button" data-action="start-mode" data-mode="exam">${icon("timer", 16)}去组一套卷</button></div>`
				}
			</section>
		</section>
	`;
	refreshIcons(app);
}

function modalShell(title, subtitle, body, footer = "") {
	return `
		<div class="modal-card">
			<header class="modal-head">
				<div><h2>${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ""}</div>
				<button type="button" class="icon-btn" data-action="modal-close" aria-label="关闭">${icon("x", 19)}</button>
			</header>
			<div class="modal-content">${body}</div>
			${footer ? `<footer class="modal-foot">${footer}</footer>` : ""}
		</div>
	`;
}

function openModal(type, payload = {}) {
	ui.modal = { type, payload };
	renderModal();
	if (!modal.open) modal.showModal();
	refreshIcons(modal);
}

function closeModal() {
	if (modal.open) modal.close();
	ui.modal = { type: "", payload: null };
	pendingConfirm = null;
}

function accountModalHtml() {
	const status = cloudStatusView();
	if (!status.configured) {
		return modalShell(
			"账号与同步",
			"当前站点未配置云端服务",
			`<div class="account-offline-card">
				<span>${icon("cloud-off", 28)}</span>
				<div><b>学习记录仅保存在本机</b><p>题库、错题、收藏、笔记和考试记录仍可通过完整备份迁移；配置 Supabase 后即可启用登录与多端同步。</p></div>
			</div>`,
			`<button type="button" class="btn btn-primary" data-action="modal-close">知道了</button>`,
		);
	}
	if (status.signedIn) {
		const metrics = progressMetrics(state);
		const displayName = status.user?.displayName || "已登录用户";
		const initial = String(displayName || "知").slice(0, 1).toUpperCase();
		const syncLabel = status.syncing
			? "正在同步各科进度…"
			: status.lastError
				? "同步失败，本机记录已保留"
				: status.lastSyncAt
					? `上次同步：${formatDate(new Date(status.lastSyncAt), true)}`
					: "等待首次同步";
		return modalShell(
			"账号与多端同步",
			"登录后按科目合并并同步掌握状态、错题、收藏、笔记与考试记录",
			`<div class="account-identity">
				<span class="account-avatar">${esc(initial)}</span>
				<div><b>${esc(displayName)}</b><small>${esc(status.user?.email || "")}</small></div>
				<em class="${status.lastError ? "error" : status.syncing ? "syncing" : "ok"}">${icon(status.lastError ? "triangle-alert" : status.syncing ? "refresh-cw" : "cloud-check", 14, status.syncing ? "spin" : "")}${status.lastError ? "同步异常" : status.syncing ? "同步中" : "云端同步"}</em>
			</div>
			<div class="account-metrics">
				<div><b>${state.banks.length}</b><span>同步科目</span></div>
				<div><b>${metrics.covered}</b><span>已学习题目</span></div>
				<div><b>${metrics.mastered}</b><span>已掌握</span></div>
				<div><b>${metrics.favorites}</b><span>收藏</span></div>
			</div>
			<div class="account-sync-box ${status.lastError ? "has-error" : ""}">
				${icon(status.lastError ? "triangle-alert" : "info", 18)}
				<div><b>${esc(syncLabel)}</b><p>${esc(status.lastError || "每科进度独立同步；同一份 HTML / JSON 题库会得到稳定 ID，在不同设备分别导入后也能对齐学习记录。")}</p></div>
			</div>
			<p class="account-local-note">${icon("hard-drive", 15)}题库正文、自定义背景和未登录状态只保存在当前浏览器；云端仅保存各科学习进度数据。</p>`,
			`<button type="button" class="btn btn-ghost" data-action="account-signout">${icon("log-out", 16)}退出登录</button>
			<button type="button" class="btn btn-primary" data-action="account-sync-now" ${status.syncing ? "disabled" : ""}>${icon("refresh-cw", 16, status.syncing ? "spin" : "")}${status.syncing ? "同步中…" : "立即同步"}</button>`,
		);
	}
	const registering = accountUi.mode === "register";
	return modalShell(
		registering ? "创建账号" : "登录并同步",
		"使用站点账号登录；每台设备上的本机进度会先与云端合并，再持续同步",
		`<div class="account-auth-tabs" role="tablist" aria-label="登录或注册">
			<button type="button" class="${!registering ? "active" : ""}" data-action="account-auth-mode" data-mode="login">登录</button>
			<button type="button" class="${registering ? "active" : ""}" data-action="account-auth-mode" data-mode="register">注册</button>
		</div>
		<form id="account-form" class="account-form" novalidate>
			${
				registering
					? `<label><span>昵称（可选）</span><input id="account-nickname" name="nickname" maxlength="24" autocomplete="nickname" value="${attr(accountUi.nickname)}" placeholder="怎么称呼你"></label>`
					: ""
			}
			<label><span>邮箱</span><input id="account-email" name="email" type="email" autocomplete="email" value="${attr(accountUi.email)}" placeholder="you@example.com" required></label>
			<label><span>密码</span><input id="account-password" name="password" type="password" minlength="6" autocomplete="${registering ? "new-password" : "current-password"}" placeholder="至少 6 位" required></label>
			<p id="account-message" class="account-message ${accountUi.messageKind}" role="alert">${esc(accountUi.message)}</p>
			<p class="account-privacy">${icon("shield-check", 15)}登录后按要求同步各科学习进度；上传的 HTML、Word 等题库文件只在浏览器本地解析，不会发送到云端。</p>
		</form>`,
		`<button type="button" class="btn btn-ghost" data-action="modal-close">暂不登录</button>
		<button class="btn btn-primary" id="account-submit" type="submit" form="account-form" ${accountUi.busy ? "disabled" : ""}>${icon(registering ? "user-plus" : "log-in", 16)}${accountUi.busy ? (registering ? "正在注册…" : "正在登录…") : registering ? "注册并同步" : "登录并同步"}</button>`,
	);
}

function setAccountMessage(message = "", kind = "") {
	accountUi.message = message;
	accountUi.messageKind = kind;
	const node = $("#account-message");
	if (!node) return;
	node.className = `account-message ${kind}`.trim();
	node.textContent = message;
}

function setAccountBusy(busy) {
	accountUi.busy = Boolean(busy);
	const button = $("#account-submit");
	if (!button) return;
	button.disabled = accountUi.busy;
	const registering = accountUi.mode === "register";
	button.innerHTML = `${icon(registering ? "user-plus" : "log-in", 16)}${accountUi.busy ? (registering ? "正在注册…" : "正在登录…") : registering ? "注册并同步" : "登录并同步"}`;
	refreshIcons(button);
}

function cloudSyncOutcomeText(result) {
	if (!result?.ok) return result?.error || "云端同步未完成，本机记录已保留。";
	return result.applied
		? "已合并云端学习进度，各科记录保持一致。"
		: "本机各科学习进度已同步到云端。";
}

function renderModal() {
	const { type, payload } = ui.modal;
	let html = "";
	if (type === "account") {
		html = accountModalHtml();
	} else if (type === "search") {
		html = modalShell(
			"搜索全部题库",
			"查找题干、选项、答案、解析、笔记或来源",
			`<div class="modal-search"><label>${icon("search", 18)}<input id="global-search-input" type="search" value="${attr(payload.query || "")}" placeholder="输入关键词，例如：民主集中制、坐标量读…" autocomplete="off"><kbd>Esc</kbd></label></div><div id="global-search-results" class="global-search-results"></div>`,
		);
	} else if (type === "theme") {
		html = modalShell(
			"快速切换外观",
			"主题和背景会立即生效，详细字号与阅读设置可在设置页调整",
			`<div class="quick-theme-grid">${THEMES.map(
				(theme) => `<button type="button" class="${state.settings.theme === theme.id ? "active" : ""}" data-action="setting-theme" data-theme="${theme.id}" style="--c1:${theme.colors[0]};--c2:${theme.colors[1]};--c3:${theme.colors[2]};--c4:${theme.colors[3]}"><span><i></i><i></i><i></i><i></i></span><b>${esc(theme.name)}</b><small>${esc(theme.note)}</small></button>`,
			).join("")}</div>
			<h3 class="modal-section-title">背景</h3>
			<div class="quick-bg-row">${BACKGROUNDS.filter((item) => item.id !== "custom").map((item) => `<button type="button" class="${state.settings.background === item.id ? "active" : ""} bg-${item.id}" data-action="setting-background" data-background="${item.id}"><i></i><span>${esc(item.name)}</span></button>`).join("")}</div>`,
			`<a class="btn btn-secondary" href="#/settings" data-action="modal-link-close">${icon("settings-2", 16)}打开完整外观设置</a><span></span>`,
		);
	} else if (type === "note") {
		const bank = state.banks.find((item) => item.id === payload.bankId);
		const question = questionById(bank, payload.questionId);
		const progress = getProgress(state, payload.bankId, payload.questionId);
		html = modalShell(
			"学习笔记",
			`记录这道题的易混点、口诀或错因 · 原题 ${question?.number || ""}`,
			`<div class="note-question-preview">${icon("quote", 18)}<p>${esc(question?.stem || "")}</p></div><label class="modal-textarea-field"><span>我的笔记</span><textarea id="note-textarea" rows="8" maxlength="3000" placeholder="例如：容易把“工人阶级”与“中国工人阶级”混淆；两种表述都判对。">${esc(progress.note || "")}</textarea></label>`,
			`<button type="button" class="btn btn-ghost" data-action="modal-close">取消</button><button type="button" class="btn btn-primary" data-action="note-save">${icon("save", 16)}保存笔记</button>`,
		);
	} else if (type === "study-font") {
		html = modalShell("阅读设置", "题干、选项和答案同步调整，立即生效", readingControls(state.settings),
			`<button class="btn btn-primary" type="button" data-action="modal-close">完成</button>`);
	} else if (type === "confirm") {
		html = modalShell(
			payload.title || "确认操作",
			payload.subtitle || "",
			`<div class="confirm-message ${payload.danger ? "danger" : ""}"><span>${icon(payload.danger ? "triangle-alert" : "circle-help", 24)}</span><p>${esc(payload.message || "")}</p></div>`,
			`<button type="button" class="btn btn-ghost" data-action="modal-close">${esc(payload.cancelLabel || "取消")}</button><button type="button" class="btn ${payload.danger ? "btn-danger" : "btn-primary"}" data-action="confirm-accept">${esc(payload.confirmLabel || "确认")}</button>`,
		);
	} else if (type === "exam-builder") {
		const bank = bankForPayload(payload);
		const total = bank?.questions.length || 0;
		html = modalShell(
			"自组模拟卷",
			`从“${bank?.name || "当前题库"}”随机抽题，时限到达后自动交卷`,
			`<div class="exam-builder-form">
				<label><span>抽取题量</span><select id="exam-builder-count"><option value="${Math.min(20, total)}">20 题（快速检测）</option><option value="${Math.min(50, total)}" selected>50 题（推荐）</option><option value="${Math.min(100, total)}">100 题（强化）</option><option value="${total}">全部 ${total} 题</option></select></label>
				<label><span>考试时长</span><select id="exam-builder-duration"><option value="20">20 分钟</option><option value="45" selected>45 分钟</option><option value="60">60 分钟</option><option value="90">90 分钟</option></select></label>
				<label><span>试卷名称</span><input id="exam-builder-title" value="${attr(bank?.name || "综合")} · 自组模拟卷"></label>
			</div><div class="exam-builder-note">${icon("info", 16)}<p>题库题量不足所选数量时会按实际题量生成；优先保证题目覆盖，不因题型失衡中断组卷。</p></div>`,
			`<button type="button" class="btn btn-ghost" data-action="modal-close">取消</button><button type="button" class="btn btn-primary" data-action="exam-builder-start">${icon("timer", 17)}开始考试</button>`,
		);
	} else if (type === "new-bank") {
		html = modalShell(
			"新建空白题库",
			"创建后直接进入题目编辑器，可以逐题添加或继续导入",
			`<div class="stack-form"><label><span>题库名称</span><input id="new-bank-name" placeholder="例如：安全规程月度考试"></label><label><span>科目 / 分组</span><input id="new-bank-subject" placeholder="例如：安全培训"></label><label><span>简介</span><textarea id="new-bank-description" rows="3" placeholder="说明题库范围与适用考试"></textarea></label></div>
			${bankStylePickerHtml({}, { title: "新题库" })}`,
			`<button type="button" class="btn btn-ghost" data-action="modal-close">取消</button><button type="button" class="btn btn-primary" data-action="new-bank-create">${icon("folder-plus", 16)}创建并编辑</button>`,
		);
	} else if (type === "bank-appearance") {
		const bank = state.banks.find((item) => item.id === payload.bankId);
		html = bank
			? modalShell(
					"题库外观",
					"选择题库图标与主题色，题库卡片、编辑器与首页会同步更新",
					bankStylePickerHtml(bank),
					`<button type="button" class="btn btn-ghost" data-action="modal-close">取消</button><button type="button" class="btn btn-primary" data-action="bank-appearance-save" data-bank-id="${attr(bank.id)}">${icon("check", 16)}应用外观</button>`,
				)
			: modalShell("题库外观", "", "<p>题库不存在。</p>");
	} else if (type === "bank-info") {
		const bank = state.banks.find((item) => item.id === payload.bankId);
		if (!bank) {
			html = modalShell("题库详情", "", "<p>题库不存在。</p>");
		} else {
			const stats = bankStats(bank, state);
			const categories = categoryList(bank);
			html = modalShell(
				bank.name,
				`${bank.subject || "综合科目"} · ${bank.builtIn ? "内置题库" : "自建 / 导入题库"}`,
				`<p class="bank-info-desc">${esc(bank.description || "暂无简介")}</p>
				<div class="bank-info-stats"><div><b>${stats.total}</b><span>题目</span></div><div><b>${stats.mastered}</b><span>已掌握</span></div><div><b>${stats.accuracy == null ? "—" : `${stats.accuracy}%`}</b><span>正确率</span></div><div><b>${bank.papers?.length || 0}</b><span>整卷</span></div></div>
				<div class="bank-info-meta"><p><b>来源说明</b><span>${esc(bank.sourceMeta?.sourceName || (bank.builtIn ? "站点内置" : "本地导入"))}</span></p><p><b>更新时间</b><span>${formatDate(bank.updatedAt, true)}</span></p><p><b>题目 ID</b><span>${esc(bank.id)}</span></p></div>
				<h3 class="modal-section-title">章节分布</h3>
				<div class="category-distribution">${categories.map(([name, count]) => `<span><b>${esc(name)}</b><em>${count}</em></span>`).join("")}</div>`,
				`<button type="button" class="btn btn-ghost" data-action="modal-close">关闭</button><button type="button" class="btn btn-secondary" data-action="bank-appearance" data-bank-id="${attr(bank.id)}">${icon("palette", 16)}题库外观</button><button type="button" class="btn btn-primary" data-action="bank-info-edit" data-bank-id="${attr(bank.id)}">${icon("pencil-line", 16)}进入编辑</button>`,
			);
		}
	} else if (type === "image") {
		html = modalShell(
			payload.alt || "题目配图",
			"点击图片以外区域或按 Esc 关闭",
			`<div class="image-zoom-wrap"><img src="${attr(payload.src)}" alt="${attr(payload.alt || "题目配图")}"></div>`,
		);
	} else if (type === "summary") {
		const bank = bankForPayload(payload);
		const stats = bankStats(bank, state);
		html = modalShell(
			"本轮学习小结",
			bank?.name || "当前题库",
			`<div class="summary-grid"><div><b>${stats.mastered}</b><span>已掌握</span></div><div><b>${stats.wrong + stats.review}</b><span>待复习</span></div><div><b>${stats.favorite}</b><span>收藏</span></div><div><b>${stats.accuracy == null ? "—" : `${stats.accuracy}%`}</b><span>累计正确率</span></div></div><p class="summary-note">${icon("lightbulb", 17)}下一轮优先处理错题本与待复习题；临近考试时用整卷模式训练时间分配。</p>`,
			`<button type="button" class="btn btn-secondary" data-action="summary-open-wrong">${icon("circle-alert", 16)}复习错题</button><button type="button" class="btn btn-primary" data-action="modal-close">完成本轮</button>`,
		);
	} else if (type === "help") {
		html = modalShell(
			"使用说明",
			"背题、刷题、考试与数据保存",
			`<div class="help-grid">
				<div><h3>${icon("book-open-check", 18)}背题</h3><p>点击填空、选项或“全部显示”查看答案。简答与论述逐条揭晓，底部可标记“待复习”或“已掌握”；自评不计入客观题正确率。</p></div>
				<div><h3>${icon("square-pen", 18)}刷题</h3><p>选择题提交后即时判分，答错进入错题本；多选需与正确答案完全一致。填空按等价答案忽略空格与标点判分；简答和论述按关键词覆盖率估分，提交后可改判。未设置关键词时对照答案手动自评。</p></div>
				<div><h3>${icon("timer", 18)}考试</h3><p>选择内置真题卷或自组模拟卷，剩余时间到会自动交卷。客观题自动计分，主观题交卷后显示参考答案。</p></div>
				<div><h3>${icon("database", 18)}数据</h3><p>题库正文保存在浏览器 IndexedDB；登录后各科进度、错题、收藏、笔记与考试记录会按科同步到账号，不同设备自动合并。清理站点数据前，仍建议导出完整备份。</p></div>
				<div><h3>${icon("keyboard", 18)}快捷键</h3><p><kbd>←</kbd><kbd>→</kbd> 切题，<kbd>Space</kbd> 揭晓/提交，<kbd>Enter</kbd> 下一题，<kbd>F</kbd> 收藏，<kbd>A—H</kbd> 选择选项，<kbd>Ctrl K</kbd> 全库搜索。</p></div>
			</div>`,
			`<button type="button" class="btn btn-primary" data-action="modal-close">知道了</button>`,
		);
	}
	modalBody.innerHTML = html;
	refreshIcons(modalBody);
	if (type === "search") {
		renderSearchResults(payload.query || "");
		setTimeout(() => $("#global-search-input")?.focus(), 30);
	}
}

function bankForPayload(payload) {
	return (
		state.banks.find((bank) => bank.id === (payload.bankId || state.activeBankId)) ||
		state.banks[0] ||
		null
	);
}

function searchAllBanks(query) {
	const q = normalizedText(query);
	if (!q) return [];
	const results = [];
	for (const bank of state.banks) {
		for (const question of bank.questions) {
			const haystack = [
				question.stem,
				...(question.options || []).flatMap((option) => [option.key, option.text]),
				question.answerText,
				question.explanation,
				question.note,
				question.category,
				...(question.sources || []),
				String(question.number),
			]
				.map(normalizedText)
				.join("|");
			if (haystack.includes(q)) results.push({ bank, question });
			if (results.length >= 80) return results;
		}
	}
	return results;
}

function renderSearchResults(query) {
	const container = $("#global-search-results");
	if (!container) return;
	const results = searchAllBanks(query);
	if (!query.trim()) {
		container.innerHTML = `<div class="search-hint"><span>${icon("search", 28)}</span><b>输入关键词开始搜索</b><p>可同时检索题干、选项、参考答案、解析、笔记与来源，最多显示 80 条结果。</p><div>${["民主集中制", "地形图", "坐标", "正确"].map((word) => `<button type="button" data-search-suggestion="${attr(word)}">${esc(word)}</button>`).join("")}</div></div>`;
	} else if (!results.length) {
		container.innerHTML = `<div class="search-hint"><span>${icon("search-x", 28)}</span><b>没有找到“${esc(query)}”</b><p>尝试更短的关键词，或检查题库是否已导入。</p></div>`;
	} else {
		container.innerHTML = `<div class="search-count">找到 ${results.length} 条相关题目${results.length >= 80 ? "（仅显示前 80 条）" : ""}</div>${results
			.map(
				({ bank, question }) => `<button class="search-result-row" type="button" data-action="search-jump" data-bank-id="${attr(bank.id)}" data-question-id="${attr(question.id)}"><span class="search-result-type type-${question.type}">${TYPE_LABELS[question.type]}</span><div><b>${esc(question.stem)}</b><small>${esc(bank.name)} · 原题 ${question.number} · ${esc(question.category || "未分类")}</small><p>${esc((question.explanation || question.answerText || "").replace(/\s+/g, " ").slice(0, 96))}</p></div>${icon("arrow-up-right", 16)}</button>`,
			)
			.join("")}`;
	}
	refreshIcons(container);
}

function renderCurrentView() {
	const route = parseHash();
	ui.activeRoute = route.name;
	const known = ["dashboard", "study", "library", "import", "editor", "settings", "records"];
	if (!known.includes(route.name)) {
		navigate("dashboard", { replace: true });
		return;
	}
	if (route.name === "editor") {
		const bankId = route.parts[0] || state.activeBankId;
		const bank = state.banks.find((item) => item.id === bankId);
		if (!bank) {
			navigate("library", { replace: true });
			return;
		}
		state.activeBankId = bank.id;
		const questionId = route.parts[1] || bank.questions[0]?.id || "";
		loadEditorForm(bank.id, questionId, lastRenderedRoute !== `editor:${bank.id}:${questionId}`);
	} else if (route.name === "study") {
		if (!ui.study.orderIds.length && ui.study.mode !== "exam") buildStudyOrder({ keepCurrent: false });
	}
	clearInterval(examTimer);
	const renderers = {
		dashboard: renderDashboard,
		study: renderStudy,
		library: renderLibrary,
		import: renderImport,
		editor: renderEditor,
		settings: renderSettings,
		records: renderRecords,
	};
	renderers[route.name]();
	lastRenderedRoute = `${route.name}:${route.parts.join(":")}`;
	window.scrollTo({ top: 0, behavior: "instant" });
}

function render() {
	applySettings();
	renderTopbar();
	renderCurrentView();
}

function handleRoute() {
	render();
}

function setStudyMode(mode) {
	if (mode === "exam") {
		startExamMode();
		return;
	}
	const bank = studyBank();
	if (!bank) return;
	if (ui.study.bankId !== bank.id) resetStudyForBank(bank.id);
	if (ui.activeRoute === "study" && ["study", "practice"].includes(mode) &&
		["study", "practice"].includes(ui.study.mode) && currentQuestion()) {
		if (ui.study.mode !== mode) {
			ui.study.mode = mode;
			ui.study.reveals = {};
		}
		ui.study.leftOpen = ui.study.rightOpen = false;
		renderStudy();
		return;
	}
	ui.study.filter = { category: "all", type: "all", source: "all", query: "" };
	ui.study.mode = mode;
	ui.study.examId = "";
	ui.study.index = 0;
	ui.study.drafts = {};
	ui.study.answers = {};
	ui.study.optionOrders = {};
	ui.study.reveals = {};
	ui.study.leftOpen = false;
	ui.study.rightOpen = false;
	buildStudyOrder();
	if (ui.activeRoute !== "study") navigate("study");
	else renderStudy();
}

function startMode(mode, bankId = state.activeBankId) {
	const bank = state.banks.find((item) => item.id === bankId);
	if (!bank) return;
	if (state.activeBankId !== bank.id) {
		state.activeBankId = bank.id;
		resetStudyForBank(bank.id);
	}
	if (mode === "study") {
		const last = lastStudyQuestion(bank);
		if (last && questionById(bank, last)) return openQuestionInStudy(bank.id, last);
	}
	setStudyMode(mode);
}

function openQuestionInStudy(bankId, questionId, mode = "study") {
	const bank = state.banks.find((item) => item.id === bankId);
	if (!bank) return;
	state.activeBankId = bankId;
	resetStudyForBank(bankId);
	ui.study.mode = mode;
	ui.study.order = "normal";
	ui.study.filter = { category: "all", type: "all", source: "all", query: "" };
	ui.study.orderIds = bank.questions.map((question) => question.id);
	const index = ui.study.orderIds.indexOf(questionId);
	ui.study.index = index >= 0 ? index : 0;
	scheduleSave(0);
	navigate("study");
}

function selectOption(key) {
	const question = currentQuestion();
	if (!question || !question.options.length) return;
	const exam = activeExamDraft();
	if (exam?.status === "submitted") return;
	const record = answerRecord(question);
	if (!exam && record?.submitted) return;
	const draft = getDraft(question);
	const multi = question.type === "multiple";
	if (multi) {
		draft.selected = draft.selected.includes(key)
			? draft.selected.filter((item) => item !== key)
			: [...draft.selected, key].sort();
	} else {
		draft.selected = [key];
	}
	if (exam) {
		draft.touched = draftHasAnswer(draft);
		scheduleSave(350);
	}
	if (ui.study.mode === "study") revealRecord(question).options = !multi;
	renderStudy();
	if (ui.study.mode === "study" && !multi) keepAnswerVisible();
}

function submitCurrentQuestion() {
	const bank = studyBank();
	const question = currentQuestion();
	if (!bank || !question) return;
	const exam = activeExamDraft();
	if (exam) {
		nextQuestion();
		return;
	}
	if (ui.study.mode === "study") {
		revealNext();
		return;
	}
	const record = answerRecord(question);
	if (record?.submitted) {
		nextQuestion();
		return;
	}
	const draft = getDraft(question);
	if (!draftHasAnswer(draft)) return;
	let result;
	if (question.options.length) {
		if (question.answerKeys.length) result = { correct: objectiveCorrectness(question, draft.selected) };
	} else if (question.type === "blank") {
		const hits = blankGroups(question).map((group, index) => blankMatches(draft.blanks[index], group));
		if (hits.length) result = { correct: hits.every(Boolean), hits };
	} else {
		const grade = gradeWritten(question, draft.text);
		if (grade) result = state.settings.manualWritten || grade.exact
			? { correct: null, manual: true, grade }
			: { correct: grade.correct, grade };
	}
	if (!result) return toast("这道题缺少答案，请先在订正中补充。", "warn");
	saveAttempt(bank, question, result);
}

function saveAttempt(bank, question, result) {
	if (!result.manual) recordObjectiveAnswer(bank, question, result.correct, ui.study.mode);
	const answer = { submitted: true, day: dayKey(), ...result };
	ui.study.answers[question.id] = answer;
	scheduleSave(80);
	renderStudy();
	const feedback = $(".reading-area .feedback");
	if (feedback && feedback.getBoundingClientRect().top > innerHeight - 160)
		feedback.scrollIntoView({ block: "start", behavior: state.settings.motion ? "smooth" : "instant" });
	if (answer.correct && state.settings.autoNext && !answer.grade && !question.explanation && !question.note) {
		setTimeout(() => {
			if (!modal.open && ui.activeRoute === "study" && state.settings.autoNext && answer.correct &&
				currentQuestion()?.id === question.id && answerRecord(question) === answer) nextQuestion();
		}, 800);
	}
}

function overrideCurrentObjective() {
	const bank = studyBank();
	const question = currentQuestion();
	const answer = answerRecord(question);
	if (!bank || !question || !answer?.submitted || answer.manual) return;
	const newCorrect = !answer.correct;
	const previous = getProgress(state, bank.id, question.id);
	const now = new Date().toISOString();
	updateProgress(state, bank.id, question.id, {
		status: newCorrect ? "correct" : "wrong",
		correct: Math.max(0, (Number(previous.correct) || 0) + (newCorrect ? 1 : -1)),
		wrong: Math.max(0, (Number(previous.wrong) || 0) + (newCorrect ? -1 : 1)),
		answerAt: now,
		lastAt: now,
		statusAt: now,
	});
	const daily = state.daily?.[answer.day]?.[bank.id];
	if (daily) daily.correct = Math.min(daily.answered, Math.max(0, daily.correct + (newCorrect ? 1 : -1)));
	answer.correct = newCorrect;
	answer.changed = !answer.changed;
	scheduleSave(80);
	renderStudy();
	toast(newCorrect ? "已改判为掌握。" : "已改判为未掌握，并加入错题本。", "ok");
}

function toggleMark(mark) {
	const bank = studyBank();
	const question = currentQuestion();
	if (!bank || !question) return;
	const progress = getProgress(state, bank.id, question.id);
	const status = progress.status === mark ? "" : mark;
	const now = new Date().toISOString();
	updateProgress(state, bank.id, question.id, {
		status,
		statusAt: now,
		lastAt: status ? now : progress.lastAt,
		lastMode: "study",
	});
	scheduleSave(80);
	renderStudy();
	toast(
		status === "correct" ? "已标记为掌握。" : status === "review" ? "已加入待复习。" : "已取消标记。",
		"ok",
	);
}

function toggleFavoriteCurrent() {
	const bank = studyBank();
	const question = currentQuestion();
	if (!bank || !question) return;
	const progress = getProgress(state, bank.id, question.id);
	const now = new Date().toISOString();
	updateProgress(state, bank.id, question.id, {
		favorite: !progress.favorite,
		favoriteAt: now,
		updatedAt: now,
	});
	scheduleSave(80);
	if (ui.study.mode === "favorite" && progress.favorite) {
		buildStudyOrder({ keepCurrent: false });
	}
	renderStudy();
	toast(progress.favorite ? "已取消收藏。" : "已收藏本题。", "ok");
}

function keepAnswerVisible() {
	const line = $(".study-recall .answer-line");
	const footer = $(".sheet-footer");
	if (!line || !footer) return;
	const bounds = line.getBoundingClientRect();
	const bottom = Math.min(innerHeight, footer.getBoundingClientRect().top) - 12;
	if (bounds.bottom <= bottom) return;
	const top = ($("#topbar")?.offsetHeight || 0) + 12;
	const distance = Math.min(bounds.bottom - bottom, bounds.top - top);
	if (distance > 0) window.scrollBy({ top: distance, behavior: "instant" });
}

function revealNext() {
	const question = currentQuestion();
	if (!question || ui.study.mode !== "study") return;
	const isSubjective = question.type === "short" || question.type === "essay";
	const reveal = revealRecord(question);
	if (question.options.length) {
		reveal.options = !reveal.options;
		if (!reveal.options) getDraft(question).selected = [];
	} else if (question.type === "blank") {
		const groups = blankGroups(question);
		if (reveal.allGaps || reveal.gaps.length >= groups.length) {
			reveal.gaps = [];
			reveal.allGaps = false;
		} else {
			const next = groups.findIndex((_, index) => !reveal.gaps.includes(index));
			if (next >= 0) reveal.gaps.push(next);
		}
	} else {
		const parts = referenceParts(question);
		reveal.points = reveal.points >= parts.length ? 0 : reveal.points + 1;
	}
	renderStudy();
	if (reveal.options) keepAnswerVisible();
	if (isSubjective) {
		requestAnimationFrame(() => {
			const target = $(".reference-next") || $(".reference-tip");
			if (target && target.getBoundingClientRect().bottom > window.innerHeight - 24) {
				target.scrollIntoView({ block: "end", behavior: "auto" });
			}
		});
	}
}

function hideLastReferencePoint() {
	const question = currentQuestion();
	if (!question || ui.study.mode !== "study") return;
	const reveal = revealRecord(question);
	if (reveal.points > 0) reveal.points -= 1;
	renderStudy();
}

function revealAll() {
	const question = currentQuestion();
	if (!question || ui.study.mode !== "study") return;
	const reveal = revealRecord(question);
	if (question.options.length) reveal.options = !reveal.options;
	else if (question.type === "blank") {
		const groups = blankGroups(question);
		reveal.allGaps = reveal.gaps.length !== groups.length;
		reveal.gaps = reveal.allGaps ? groups.map((_, index) => index) : [];
	} else {
		const parts = referenceParts(question);
		reveal.points = reveal.points >= parts.length ? 0 : parts.length;
	}
	renderStudy();
}

function toggleGap(index) {
	const question = currentQuestion();
	if (!question || ui.study.mode !== "study") return;
	const reveal = revealRecord(question);
	if (reveal.gaps.includes(index)) reveal.gaps = reveal.gaps.filter((item) => item !== index);
	else reveal.gaps.push(index);
	reveal.allGaps = false;
	renderStudy();
}

function nextQuestion() {
	if (!ui.study.orderIds.length) return;
	const exam = activeExamDraft();
	if (ui.study.index >= ui.study.orderIds.length - 1) {
		if (exam?.status === "active") {
			confirmExamSubmit();
			return;
		}
		if (exam?.status === "submitted") {
			ui.study.reviewingExam = false;
			ui.study.index = 0;
			renderStudy();
			return;
		}
		openModal("summary", { bankId: state.activeBankId });
		return;
	}
	ui.study.index += 1;
	renderStudy();
	scrollSheetTop();
}

function prevQuestion() {
	if (ui.study.index <= 0) return;
	ui.study.index -= 1;
	renderStudy();
	scrollSheetTop();
}

function jumpQuestion(index, paletteButton = null) {
	if (!Number.isFinite(index) || index < 0 || index >= ui.study.orderIds.length) return;
	const sheet = $("#paper-sheet");
	const current = $(".palette-btn.current");
	const next = questionById(studyBank(), ui.study.orderIds[index]);
	if (!next) return;
	if (activeExamDraft()?.status === "submitted") ui.study.reviewingExam = true;
	ui.study.index = index;

	// A desktop jump should not replace either scroller or move the clicked button.
	if (paletteButton && !ui.study.rightOpen && current && sheet?.querySelector(".reading-area")) {
		current.classList.remove("current");
		current.removeAttribute("aria-current");
		paletteButton.classList.add("current");
		paletteButton.setAttribute("aria-current", "true");
		const group = next.type === "multiple" ? "single" : next.type;
		for (const tab of $$(".palette-types button")) {
			tab.classList.toggle("active", tab.dataset.type === group);
			tab.setAttribute("aria-pressed", String(tab.dataset.type === group));
		}
		sheet.innerHTML = questionSheet(next);
		refreshIcons(sheet);
		rememberStudyQuestion(studyBank(), next);
		scrollSheetTop();
		return;
	}
	ui.study.leftOpen = false;
	ui.study.rightOpen = false;
	renderStudy();
	scrollSheetTop();
}

function scrollSheetTop() {
	const sheet = $("#paper-sheet");
	if (!sheet) return;
	const top = sheet.getBoundingClientRect().top - ($("#topbar")?.offsetHeight || 0) - 12;
	if (top < 0) window.scrollTo({ top: Math.max(0, window.scrollY + top), behavior: "instant" });
}

function confirmExamSubmit() {
	const exam = activeExamDraft();
	if (!exam || exam.status !== "active") return;
	const answered = Object.values(exam.answers || {}).filter(draftHasAnswer).length;
	openModal("confirm", {
		title: "提交试卷",
		subtitle: exam.title,
		message: `当前已作答 ${answered} / ${exam.questionIds.length} 题。交卷后不能修改答案。未作答的客观题不得分，简答与论述单独核对。`,
		confirmLabel: "确认交卷",
		onConfirm: () => finishExam(exam, false),
	});
}

function buildBackupPayload() {
	return {
		kind: "zhiwen-quiz-backup",
		version: 1,
		app: "知问题库",
		exportedAt: new Date().toISOString(),
		state,
	};
}

function downloadFile(filename, content, type = "application/json;charset=utf-8") {
	const blob = content instanceof Blob ? content : new Blob([content], { type });
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function exportBackup() {
	downloadFile(
		`知问题库-完整备份-${dayKey()}.json`,
		JSON.stringify(buildBackupPayload(), null, 2),
	);
	toast("已导出完整备份。", "ok");
}

function exportBankJson(bank) {
	const payload = {
		...bank,
		builtIn: false,
		sourceMeta: { ...(bank.sourceMeta || {}), exportedFrom: "知问题库", exportedAt: new Date().toISOString() },
	};
	downloadFile(`${bank.name}-题库.json`, JSON.stringify(payload, null, 2));
	toast(`已导出“${bank.name}”题库 JSON。`, "ok");
}

function exportBankTxt(bank) {
	downloadFile(`${bank.name}-题库.txt`, stringifyQuestionsTxt(bank, true), "text/plain;charset=utf-8");
	toast(`已导出“${bank.name}”TXT 题库（含答案）。`, "ok");
}

let backupFileInput = null;

function requestBackupFile() {
	const input = $("#settings-backup-file") || $("#import-backup-file");
	if (input) {
		input.value = "";
		input.click();
		return;
	}
	if (!backupFileInput) {
		backupFileInput = document.createElement("input");
		backupFileInput.type = "file";
		backupFileInput.accept = ".json,application/json";
		backupFileInput.hidden = true;
		document.body.append(backupFileInput);
		backupFileInput.addEventListener("change", handleBackupFile);
	}
	backupFileInput.value = "";
	backupFileInput.click();
}

async function handleBackupFile(event) {
	const file = event.target.files?.[0];
	if (!file) return;
	try {
		const parsed = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
		if (parsed?.kind !== "zhiwen-quiz-backup" || !parsed.state)
			throw new Error("这不是知问题库导出的完整备份文件。");
		prepareBackupRestore(parsed.state, parsed.exportedAt);
	} catch (error) {
		toast(error.message || "备份文件无法读取。", "danger");
	}
	event.target.value = "";
}

function normalizeRestoredState(raw) {
	if (!raw || !Array.isArray(raw.banks)) throw new Error("备份中缺少题库数据。");
	return {
		version: 1,
		activeBankId: String(raw.activeBankId || raw.banks[0]?.id || ""),
		banks: raw.banks.map((bank) => normalizeBank(bank, { id: bank.id })),
		progress: raw.progress && typeof raw.progress === "object" ? raw.progress : {},
		daily: raw.daily && typeof raw.daily === "object" ? raw.daily : {},
		history: Array.isArray(raw.history) ? raw.history.slice(0, 200) : [],
		examDrafts: raw.examDrafts && typeof raw.examDrafts === "object" ? raw.examDrafts : {},
		deletedSeedBanks:
			raw.deletedSeedBanks && typeof raw.deletedSeedBanks === "object"
				? raw.deletedSeedBanks
				: {},
		cloudMeta: raw.cloudMeta && typeof raw.cloudMeta === "object" ? raw.cloudMeta : {},
		settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
		seedVersion: Number(raw.seedVersion) || 0,
	};
}

function prepareBackupRestore(rawState, exportedAt) {
	let restored;
	try {
		restored = normalizeRestoredState(rawState);
	} catch (error) {
		toast(error.message || "备份内容无效。", "danger");
		return;
	}
	openModal("confirm", {
		title: "恢复完整备份",
		subtitle: `导出时间：${formatDate(exportedAt, true)}`,
		message: `将用备份中的 ${restored.banks.length} 个题库、${restored.banks.reduce((sum, bank) => sum + bank.questions.length, 0)} 道题、学习进度与外观设置替换当前本地数据。此操作无法撤销，建议先导出当前备份。`,
		danger: true,
		confirmLabel: "覆盖并恢复",
		onConfirm: () => {
			state = restored;
			applySettings();
			resetStudyForBank(state.activeBankId);
			ui = { ...createUi(), ...ui, study: createUi().study, import: createUi().import, editor: createUi().editor };
			buildStudyOrder();
			scheduleSave(0);
			toast("备份已恢复。", "ok");
			navigate("dashboard");
		},
	});
}

function loadTemplate(kind, confirmed = false) {
	const text = IMPORT_TEMPLATES[kind];
	if (!text) return;
	readImportMeta();
	const hasContent = kind === "dualQuestions"
		? ui.import.dualQuestions.trim() || ui.import.dualAnswers.trim()
		: ui.import.text.trim();
	if (hasContent && !confirmed) {
		openModal("confirm", {
			title: "替换现有内容？",
			message: "填入示例会替换输入框中的内容，并清除当前预览。已保存的题库不受影响。",
			confirmLabel: "替换为示例",
			onConfirm: () => loadTemplate(kind, true),
		});
		return;
	}
	if (kind === "dualQuestions" || kind === "dualAnswers") {
		ui.import.tab = "dual";
		if (kind === "dualQuestions") {
			ui.import.dualQuestionFile = ui.import.dualAnswerFile = "";
			ui.import.dualQuestions = text;
			ui.import.dualAnswers = IMPORT_TEMPLATES.dualAnswers;
		} else {
			ui.import.dualAnswers = text;
		}
	} else if (
		kind === "html" ||
		kind === "csv" ||
		kind === "json" ||
		kind === "standard" ||
		kind === "compact" ||
		kind === "subjective"
	) {
		ui.import.tab = "text";
		ui.import.text = text;
		ui.import.sourceText = text;
		ui.import.fileName = "";
	} else {
		ui.import.tab = "text";
		ui.import.text = text;
	}
	ui.import.preview = null;
	renderImport();
	$("#import-text, #import-dual-questions")?.focus();
	toast("示例已填入，可直接修改或预览。", "ok");
}

function readImportMeta(form = true) {
	if (!form || !$("#import-target")) return;
	const value = (selector) => $(selector)?.value?.trim() ?? "";
	ui.import.target = value("#import-target") || "new";
	ui.import.bankName = value("#import-bank-name");
	ui.import.subject = value("#import-subject");
	ui.import.category = value("#import-category");
	ui.import.description = value("#import-description");
}

function setImportPreview(result, fileName = "") {
	ui.import.preview = {
		questions: result.questions || [],
		warnings: result.warnings || [],
		profile: result.profile || null,
		papers: result.papers || result.bankMeta?.papers || [],
	};
	ui.import.profile = result.profile || null;
	ui.import.fileName = fileName || ui.import.fileName;
	if (result.bankMeta) {
		ui.import.target = ui.import.target || "new";
		if (!ui.import.bankName) ui.import.bankName = result.bankMeta.name || "";
		if (!ui.import.subject) ui.import.subject = result.bankMeta.subject || "";
		if (!ui.import.description) ui.import.description = result.bankMeta.description || "";
	} else if (!ui.import.bankName && fileName) {
		ui.import.bankName = fileName.replace(/\.[^.]+$/, "");
	}
	renderImport();
	$(".import-preview")?.scrollIntoView({ block: "start", behavior: "auto" });
	const count = ui.import.preview.questions.length;
	toast(count ? `解析完成：识别到 ${count} 道题，请核对预览。` : "未识别到有效题目，请检查格式。", count ? "ok" : "warn");
}

async function parseImportText() {
	readImportMeta();
	const text = $("#import-text")?.value || ui.import.text;
	ui.import.text = text;
	ui.import.sourceText = text;
	if (!text.trim()) {
		toast("请先粘贴题库文本或填入模板。", "warn");
		return;
	}
	try {
		const trimmed = text.trim();
		let result;
		if (
			/<(?:!doctype|html|head|body|script|div|section|article|main|ol|ul|table)\b/i.test(
				trimmed.slice(0, 2400),
			)
		) {
			result = parseHtmlQuestions(trimmed, {
				bankName: ui.import.bankName || "",
				fileName: ui.import.fileName || "",
				subject: ui.import.subject || "",
				description: ui.import.description || "",
				category: ui.import.category,
			});
		} else if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
			result = parseJsonQuestions(trimmed, {
				bankName: ui.import.bankName || "JSON 导入题库",
				category: ui.import.category,
			});
		} else {
			const first = trimmed.split(/\r?\n/).find((line) => line.trim()) || "";
			if ((first.includes("\t") || first.includes(",")) && /题干|题目|stem|question/i.test(first))
				result = parseCsvQuestions(trimmed, { category: ui.import.category });
			else
				result = parseTextQuestions(trimmed, {
					bankName: ui.import.bankName || "文本导入题库",
					defaultType: undefined,
					category: ui.import.category,
				});
		}
		setImportPreview(result, ui.import.fileName || (result.profile?.format === "html" ? "粘贴的HTML题库.html" : ""));
	} catch (error) {
		toast(error.message || "文本解析失败。", "danger");
		ui.import.preview = null;
		renderImport();
	}
}

async function parseImportSelectedFile() {
	const input = $("#import-file");
	const file = input?.files?.[0] || ui.import.currentFile;
	if (!file) {
		toast("请先选择一个题库文件。", "warn");
		return;
	}
	ui.import.currentFile = file;
	readImportMeta();
	ui.import.busy = true;
	renderImport();
	try {
		const defaultName = /\.html?$/i.test(file.name) ? "" : file.name.replace(/\.[^.]+$/, "");
		const result = await parseImportFile(file, {
			bankName: ui.import.bankName || defaultName,
			subject: ui.import.subject || "",
			description: ui.import.description || "",
			category: ui.import.category,
		});
		ui.import.sourceText = result.extractedText || (result.rows ? result.rows.map((row) => row.join("\t")).join("\n") : "");
		ui.import.fileName = file.name;
		ui.import.busy = false;
		setImportPreview(result, file.name);
	} catch (error) {
		ui.import.busy = false;
		renderImport();
		toast(error.message || "文件解析失败。", "danger");
	}
}

async function handleImportFileSelected(event) {
	const file = event.target.files?.[0];
	if (!file) return;
	ui.import.currentFile = file;
	ui.import.fileName = file.name;
	ui.import.preview = null;
	ui.import.sourceText = "";
	if (/\.(txt|md)$/i.test(file.name)) {
		ui.import.sourceText = await file.text();
		ui.import.text = ui.import.sourceText;
	}
	await parseImportSelectedFile();
}

function renderDualFileNames() {
	// File inputs keep their own File objects; the paths are reflected on the next render.
	$("#import-dual-questions-file")?.closest("label")?.querySelector("em");
}

async function looseTextFromFile(file) {
	if (!file) return "";
	if (/\.docx$/i.test(file.name)) return extractDocxText(file);
	return file.text();
}

async function parseDualCurrent() {
	readImportMeta();
	const qText = $("#import-dual-questions")?.value ?? ui.import.dualQuestions;
	const aText = $("#import-dual-answers")?.value ?? ui.import.dualAnswers;
	ui.import.dualQuestions = qText;
	ui.import.dualAnswers = aText;
	ui.import.sourceText = `题目文件\n${qText}\n\n答案文件\n${aText}`;
	if (!qText.trim() || !aText.trim()) {
		toast("请同时提供题目内容和答案内容。", "warn");
		return;
	}
	try {
		let baseQuestions = [];
		let warnings = [];
		if (/^\s*[\[{]/.test(qText.trim())) {
			const parsedJson = parseJsonQuestions(qText, { bankName: ui.import.bankName });
			baseQuestions = parsedJson.questions;
			warnings.push(...parsedJson.warnings);
		} else {
			const parsed = parseTextQuestions(qText, {
				bankName: ui.import.bankName,
				category: ui.import.category,
			});
			baseQuestions = parsed.questions;
			warnings.push(...parsed.warnings.filter((warning) => !warning.includes("缺少答案")));
		}
		const merged = mergeAnswerSheet(baseQuestions, aText);
		setImportPreview(
			{
				questions: merged.questions,
				warnings: [...warnings, ...merged.warnings],
				profile: { format: "dual", recognized: merged.questions.length, matched: merged.matched },
				papers: [],
			},
			ui.import.fileName,
		);
	} catch (error) {
		toast(error.message || "双文件合并失败。", "danger");
	}
}

function dedupeQuestionIds(questions, existingIds = new Set()) {
	const map = new Map();
	return questions.map((question, index) => {
		let id = String(question.id || makeId("q"));
		if (map.has(id) || existingIds.has(id)) id = makeId("q");
		map.set(question.id, id);
		existingIds.add(id);
		return {
			...question,
			id,
			number: Number(question.number) || index + 1,
		};
	});
}

function importSourceSeed() {
	const source = String(ui.import.sourceText || "").trim();
	if (source) return source;
	const questions = ui.import.preview?.questions || [];
	if (questions.length) {
		return questions
			.map(
				(question) =>
					`${question.type || ""}\n${normalizedText(question.stem)}\n${(question.options || [])
						.map((option) => `${option.key}:${normalizedText(option.text)}`)
						.join("|")}\n${normalizedText(question.answerText)}`,
			)
			.join("\n---\n");
	}
	return [ui.import.text, ui.import.dualQuestions, ui.import.dualAnswers]
		.filter(Boolean)
		.join("\n---\n");
}

function candidateImportBankId() {
	return stableId("bank", importSourceSeed());
}

function stableQuestionPlan(questionsInput, papersInput, bankId) {
	const oldToNew = new Map();
	const usedIds = new Set();
	const questions = (questionsInput || []).map((questionInput, index) => {
		const normalized = normalizeQuestion(questionInput, index);
		const baseKey = `${bankId}|${normalizedText(normalized.stem)}|${normalized.type}`;
		let id = stableId("q", baseKey);
		let salt = 0;
		while (usedIds.has(id)) {
			salt += 1;
			id = stableId("q", `${baseKey}|${salt}`);
		}
		oldToNew.set(questionInput.id, id);
		usedIds.add(id);
		return {
			...normalized,
			id,
			number: Number(normalized.number) || index + 1,
		};
	});
	const papers = (papersInput || [])
		.map((paper, index) => ({
			...paper,
			id: stableId("paper", `${bankId}|${index}|${paper.title || ""}`),
			questionIds: (paper.questionIds || [])
				.map((id) => oldToNew.get(id) || id)
				.filter((id) => usedIds.has(id)),
		}))
		.filter((paper) => paper.questionIds.length);
	return { questions, papers };
}

async function confirmImport() {
	readImportMeta();
	const preview = ui.import.preview;
	if (!preview?.questions?.length) {
		toast("预览中没有可导入的题目。", "warn");
		return;
	}
	const targetBank =
		ui.import.target !== "new" ? state.banks.find((bank) => bank.id === ui.import.target) : null;
	const candidateBankId = candidateImportBankId();
	const sameSourceBank = targetBank
		? null
		: state.banks.find((bank) => bank.id === candidateBankId) || null;
	const now = new Date().toISOString();
	let importedIds = [];
	let bank;
	let updatedSameSource = false;

	if (targetBank) {
		const existingIds = new Set(targetBank.questions.map((question) => question.id));
		const added = dedupeQuestionIds(
			preview.questions.map((question) => normalizeQuestion(question)),
			existingIds,
		);
		targetBank.questions.push(...added);
		targetBank.updatedAt = now;
		bank = targetBank;
		importedIds = added.map((question) => question.id);
	} else if (sameSourceBank) {
		const plan = stableQuestionPlan(preview.questions, preview.papers, sameSourceBank.id);
		sameSourceBank.questions = plan.questions;
		sameSourceBank.papers = plan.papers;
		if (ui.import.bankName) sameSourceBank.name = ui.import.bankName;
		if (ui.import.subject) sameSourceBank.subject = ui.import.subject;
		if (ui.import.description) sameSourceBank.description = ui.import.description;
		sameSourceBank.updatedAt = now;
		sameSourceBank.sourceMeta = {
			...(sameSourceBank.sourceMeta || {}),
			type: "import",
			format: preview.profile?.format || sameSourceBank.sourceMeta?.format || "text",
			fileName: ui.import.fileName || sameSourceBank.sourceMeta?.fileName || "",
			importedAt: now,
			strategy: preview.profile?.strategy || sameSourceBank.sourceMeta?.strategy || "",
		};
		bank = sameSourceBank;
		importedIds = plan.questions.map((question) => question.id);
		updatedSameSource = true;
	} else {
		const name = ui.import.bankName || ui.import.fileName.replace(/\.[^.]+$/, "") || "导入题库";
		const baseId = candidateBankId;
		const plan = stableQuestionPlan(preview.questions, preview.papers, baseId);
		bank = normalizeBank(
			{
				id: baseId,
				name,
				description: ui.import.description || `由 ${ui.import.fileName || preview.profile?.format?.toUpperCase() || "文本"} 导入并核对。`,
				subject: ui.import.subject || "综合学习",
				icon: "book-open-check",
				builtIn: false,
				createdAt: now,
				updatedAt: now,
				sourceMeta: {
					type: "import",
					format: preview.profile?.format || ui.import.tab,
					fileName: ui.import.fileName,
					importedAt: now,
				},
				questions: plan.questions,
				papers: plan.papers,
			},
			{ id: baseId },
		);
		state.banks.push(bank);
		importedIds = bank.questions.map((question) => question.id);
	}

	state.activeBankId = bank.id;
	resetStudyForBank(bank.id);
	ui.import = { ...createUi().import };
	buildStudyOrder();
	scheduleSave(0);
	toast(
		updatedSameSource
			? `已更新同源题库“${bank.name}”的 ${importedIds.length} 道题，原有进度 ID 保持不变。`
			: `已导入 ${importedIds.length} 道题到“${bank.name}”。`,
		"ok",
	);
	if (importedIds[0]) navigate(`editor/${encodeURIComponent(bank.id)}/${encodeURIComponent(importedIds[0])}`);
	else navigate("library");
}

function readEditorDom() {
	const form = ui.editor.form;
	if (!form) return null;
	const value = (selector) => $(selector)?.value ?? "";
	// Option keys come from DOM checkboxes when rows are present.
	const optionRows = $$(".editor-option-row").map((row) => ({
		key: row.querySelector("[data-editor-answer-key]")?.value || row.querySelector(".editor-answer-toggle span")?.textContent || "A",
		text: row.querySelector("[data-editor-option-text]")?.value || "",
	}));
	const blanks = $$("[data-editor-blank]").map((input) => ({
		accepted: input.value
			.split("|")
			.map((item) => item.trim())
			.filter(Boolean),
	}));
	const media = (form.media || []).map((item, index) => ({
		...item,
		alt: $(`[data-editor-media-alt="${index}"]`)?.value ?? item.alt ?? "",
	}));
	const answerKeys = $$("[data-editor-answer-key]:checked").map((input) => input.value);
	const type = value("[data-editor-type]") || form.type;
	return {
		...form,
		id: form.id || makeId("q"),
		number: Number(value("[data-editor-number]")) || form.number || 1,
		type,
		originalType: TYPE_LABELS[type] || form.originalType || "",
		stem: value("[data-editor-stem]"),
		options: optionRows.length ? optionRows : form.options || [],
		answerKeys,
		answerText: value("[data-editor-answer-text]"),
		keywords: ["short", "essay"].includes(type) ? parseKeywords(value("[data-editor-keywords]")) : undefined,
		blanks,
		explanation: value("[data-editor-explanation]"),
		note: value("[data-editor-note]"),
		category: value("[data-editor-category]"),
		sources: value("[data-editor-sources]")
			.split(/[，,、;；]+/)
			.map((item) => item.trim())
			.filter(Boolean),
		media,
		tags: value("[data-editor-tags]")
			.split(/[，,、;；]+/)
			.map((item) => item.trim())
			.filter(Boolean),
	};
}

function persistEditorForm(options = {}) {
	if (!ui.editor.form) return false;
	const bank = state.banks.find((item) => item.id === ui.editor.bankId);
	if (!bank) return false;
	const next = readEditorDom();
	if (!next) return false;
	const previousOptionCount = ui.editor.form.options?.length || 0;
	ui.editor.form = next;
	const index = bank.questions.findIndex((question) => question.id === ui.editor.questionId);
	if (ui.study.bankId === bank.id) {
		delete ui.study.answers[next.id];
		delete ui.study.optionOrders[next.id];
		delete ui.study.reveals[next.id];
	}
	if (index >= 0) bank.questions[index] = cloneValue(next);
	else bank.questions.push(next);
	bank.updatedAt = new Date().toISOString();
	ui.editor.issues = validateQuestion(next, bank);
	const status = $("#editor-save-status");
	if (status) {
		status.className = `editor-save-status ${ui.editor.issues.length ? "has-issues" : "is-complete"}`;
		status.innerHTML = ui.editor.issues.length
			? `${icon("circle-alert", 15)}${ui.editor.issues.length} 项待补全`
			: `${icon("circle-check", 15)}内容完整`;
	}
	const issues = $("#editor-issues");
	if (issues) {
		issues.innerHTML = ui.editor.issues.length
			? `<b>${icon("triangle-alert", 16)}保存前请检查</b><ul>${ui.editor.issues.map((issue) => `<li>${esc(issue)}</li>`).join("")}</ul>`
			: `<span>${icon("badge-check", 16)}此题信息完整，可直接用于背题、刷题与组卷。</span>`;
	}
	refreshIcons(status);
	refreshIcons(issues);
	// Keep the current list item in sync without replacing the form and losing focus.
	const listItem = $(`.editor-question-item[data-question-id="${CSS.escape(ui.editor.questionId)}"]`);
	if (listItem) {
		listItem.querySelector("b").textContent = next.stem || "未填写题干";
		listItem.querySelector("small").textContent = `${TYPE_LABELS[next.type] || "题目"}${next.category ? ` · ${next.category}` : ""}`;
		const dot = listItem.querySelector("i");
		if (dot) {
			dot.className = ui.editor.issues.length ? "issue-dot" : "ok-dot";
			dot.title = ui.editor.issues.length ? `${ui.editor.issues.length} 项待补全` : "内容完整";
		}
	}
	ui.editor.savedNotice = "正在保存…";
	scheduleSave(650);
	if (options.rerender) renderEditor();
	return true;
}

function commitEditorStructure() {
	const form = ui.editor.form;
	if (!form) return;
	const bank = state.banks.find((item) => item.id === ui.editor.bankId);
	if (!bank) return;
	const index = bank.questions.findIndex((item) => item.id === form.id);
	if (index >= 0) bank.questions[index] = cloneValue(form);
	else bank.questions.push(cloneValue(form));
	bank.updatedAt = new Date().toISOString();
	scheduleSave(0);
}

function selectEditorQuestion(questionId) {
	if (!ui.editor.questionId || ui.editor.questionId === questionId) return;
	persistEditorForm();
	const bank = state.banks.find((item) => item.id === ui.editor.bankId);
	if (!bank) return;
	const question = questionById(bank, questionId);
	if (!question) return;
	ui.editor.questionId = question.id;
	ui.editor.form = cloneValue(question);
	ui.editor.issues = validateQuestion(ui.editor.form, bank);
	history.replaceState(null, "", `#/editor/${encodeURIComponent(bank.id)}/${encodeURIComponent(question.id)}`);
	renderEditor();
	window.scrollTo({ top: 0, behavior: "auto" });
}

function addEditorQuestion() {
	persistEditorForm();
	const bank = state.banks.find((item) => item.id === ui.editor.bankId);
	if (!bank) return;
	const nextNumber = bank.questions.reduce((max, question) => Math.max(max, Number(question.number) || 0), 0) + 1;
	const question = normalizeQuestion(
		{
			id: makeId("q"),
			number: nextNumber,
			type: "single",
			stem: "",
			options: [
				{ key: "A", text: "" },
				{ key: "B", text: "" },
				{ key: "C", text: "" },
				{ key: "D", text: "" },
			],
			answerKeys: [],
			answerText: "",
		},
		nextNumber - 1,
	);
	bank.questions.push(question);
	bank.updatedAt = new Date().toISOString();
	ui.editor.questionId = question.id;
	ui.editor.form = cloneValue(question);
	ui.editor.issues = validateQuestion(question, bank);
	history.replaceState(null, "", `#/editor/${encodeURIComponent(bank.id)}/${encodeURIComponent(question.id)}`);
	scheduleSave(0);
	renderEditor();
	const stem = $("[data-editor-stem]");
	$(".editor-form-card")?.scrollIntoView({ block: "start", behavior: "auto" });
	setTimeout(() => stem?.focus(), 220);
}

function deleteEditorQuestion() {
	const bank = state.banks.find((item) => item.id === ui.editor.bankId);
	if (!bank) return;
	const question = questionById(bank, ui.editor.questionId);
	if (!question) return;
	openModal("confirm", {
		title: "删除题目",
		message: `确定从“${bank.name}”删除第 ${question.number} 题？本题的答题进度、收藏和笔记不会被自动清理，但编辑器中无法撤销。`,
		danger: true,
		confirmLabel: "删除本题",
		onConfirm: () => {
			bank.questions = bank.questions.filter((item) => item.id !== question.id);
			for (const paper of bank.papers || [])
				paper.questionIds = paper.questionIds.filter((id) => id !== question.id);
			bank.updatedAt = new Date().toISOString();
			const next = bank.questions[0];
			ui.editor.questionId = next?.id || "";
			ui.editor.form = next ? cloneValue(next) : null;
			if (next) loadEditorForm(bank.id, next.id, true);
			history.replaceState(null, "", next ? `#/editor/${encodeURIComponent(bank.id)}/${encodeURIComponent(next.id)}` : `#/editor/${encodeURIComponent(bank.id)}`);
			scheduleSave(0);
			renderEditor();
			toast("题目已删除。", "ok");
		},
	});
}

function createBlankBank(data) {
	const now = new Date().toISOString();
	const id = makeId("bank");
	const bank = normalizeBank(
		{
			id,
			name: data.name,
			subject: data.subject,
			description: data.description,
			icon: normalizeBankIconChoice(data.icon),
			color: normalizeBankColorChoice(data.color),
			builtIn: false,
			createdAt: now,
			updatedAt: now,
			sourceMeta: { type: "manual", createdAt: now },
			questions: [],
			papers: [],
		},
		{ id },
	);
	state.banks.push(bank);
	state.activeBankId = bank.id;
	resetStudyForBank(bank.id);
	scheduleSave(0);
	const question = normalizeQuestion(
		{
			id: makeId("q"),
			number: 1,
			type: "single",
			stem: "",
			options: [
				{ key: "A", text: "" },
				{ key: "B", text: "" },
				{ key: "C", text: "" },
				{ key: "D", text: "" },
			],
			answerKeys: [],
			answerText: "",
		},
		0,
	);
	bank.questions.push(question);
	ui.editor.questionId = question.id;
	ui.editor.form = cloneValue(question);
	ui.editor.issues = validateQuestion(question, bank);
	ui.editor.bankId = bank.id;
	navigate(`editor/${encodeURIComponent(bank.id)}/${encodeURIComponent(question.id)}`);
	toast("空白题库已创建。", "ok");
}

async function restoreDeletedSeedBank(bankId) {
	if (!bankId || !state.deletedSeedBanks?.[bankId]) return;
	const control = [...document.querySelectorAll('[data-action="seed-bank-restore"]')].find(
		(item) => item.dataset.bankId === bankId,
	);
	if (control) {
		control.disabled = true;
		control.innerHTML = `${icon("refresh-cw", 15, "spin")}恢复中…`;
		refreshIcons(control);
	}
	try {
		const bank = await restoreSeedBank(state, bankId);
		if (!state.activeBankId) {
			state.activeBankId = bank.id;
			resetStudyForBank(bank.id);
			buildStudyOrder();
		}
		scheduleSave(0);
		render();
		toast(`已恢复内置题库“${bank.name}”。`, "ok");
	} catch (error) {
		render();
		toast(error.message || "内置题库恢复失败，请检查网络后重试。", "danger");
	}
}

function updateBankStylePicker(kind, element) {
	const picker = element.closest("[data-bank-style-picker]");
	if (!picker) return;
	const preview = picker.querySelector("[data-bank-style-preview]");
	if (kind === "icon") {
		const nextIcon = normalizeBankIconChoice(element.dataset.icon);
		picker.querySelector("[data-bank-style-icon]").value = nextIcon;
		for (const button of picker.querySelectorAll('[data-action="bank-pick-icon"]')) {
			const active = button.dataset.icon === nextIcon;
			button.classList.toggle("active", active);
			button.setAttribute("aria-pressed", String(active));
		}
		if (preview) {
			preview.innerHTML = icon(nextIcon, 27);
			refreshIcons(preview);
		}
		return;
	}
	if (kind === "color") {
		const nextColor = normalizeBankColorChoice(element.dataset.color);
		picker.querySelector("[data-bank-style-color]").value = nextColor;
		picker.style.setProperty("--bank-accent", nextColor);
		for (const button of picker.querySelectorAll('[data-action="bank-pick-color"]')) {
			const active = button.dataset.color === nextColor;
			button.classList.toggle("active", active);
			button.setAttribute("aria-pressed", String(active));
		}
		const label = picker.querySelector("[data-bank-color-label]");
		if (label) {
			label.textContent =
				BANK_COLORS.find((item) => item.value === nextColor)?.name || "朱砂";
		}
	}
}

function handleAction(rawAction, element) {
	const [action] = rawAction.split("@");
	if (handleGenericAction(action, element)) return;
	switch (action) {
		case "navigate":
			navigate(element.dataset.route || "dashboard");
			break;
		case "start-mode":
			startMode(element.dataset.mode || "study");
			break;
		case "practice-question":
			openQuestionInStudy(state.activeBankId, element.dataset.questionId, "practice");
			break;
		case "set-study-mode":
			setStudyMode(element.dataset.mode || "study");
			break;
		case "study-option":
			selectOption(element.dataset.key);
			break;
		case "study-submit":
			submitCurrentQuestion();
			break;
		case "study-next":
			nextQuestion();
			break;
		case "study-prev":
			prevQuestion();
			break;
		case "study-jump":
			jumpQuestion(Number(element.dataset.index), element.closest(".palette-btn"));
			break;
		case "study-jump-type": {
			const group = element.dataset.type;
			const index = ui.study.orderIds.findIndex((id) => {
				const type = questionById(studyBank(), id)?.type;
				return (type === "multiple" ? "single" : type) === group;
			});
			if (index >= 0) jumpQuestion(index);
			break;
		}
		case "study-palette-view":
			ui.study.paletteView = element.dataset.view === "list" ? "list" : "grid";
			renderStudy();
			break;
		case "study-gap":
			toggleGap(Number(element.dataset.gap));
			break;
		case "study-reveal-next":
			revealNext();
			break;
		case "study-reveal-all":
			revealAll();
			break;
		case "study-hide-last":
			hideLastReferencePoint();
			break;
		case "study-mark":
			toggleMark(element.dataset.mark);
			break;
		case "study-favorite":
			toggleFavoriteCurrent();
			break;
		case "study-note":
			openModal("note", { bankId: state.activeBankId, questionId: currentQuestion()?.id });
			break;
		case "study-edit":
			if (currentQuestion()) navigate(`editor/${encodeURIComponent(state.activeBankId)}/${encodeURIComponent(currentQuestion().id)}`);
			break;
		case "study-self-grade": {
			const question = currentQuestion();
			const record = question && answerRecord(question);
			if (!record?.manual) break;
			const now = new Date().toISOString();
			record.correct = element.dataset.mark === "correct";
			updateProgress(state, studyBank().id, question.id, {
				status: record.correct ? "correct" : "review",
				lastAt: now, statusAt: now, lastMode: ui.study.mode,
			});
			scheduleSave(80);
			renderStudy();
			break;
		}
		case "study-override":
			overrideCurrentObjective();
			break;
		case "study-retry": {
			const question = currentQuestion();
			if (!question) break;
			delete ui.study.answers[question.id];
			delete ui.study.optionOrders[question.id];
			ui.study.drafts[question.id] = { selected: [], blanks: [], text: "" };
			ui.study.reveals[question.id] = { options: false, gaps: [], allGaps: false, points: 0 };
			renderStudy();
			break;
		}
		case "study-dont-know": {
			const question = currentQuestion();
			if (question && !answerRecord(question)?.submitted) {
				const manual = ["short", "essay"].includes(question.type) &&
					(state.settings.manualWritten || !question.keywords?.flat().length);
				saveAttempt(studyBank(), question, manual ? { manual: true, correct: null } : { correct: false });
			}
			break;
		}
		case "study-order":
			ui.study.order = element.dataset.order || (ui.study.order === "normal" ? "random" : "normal");
			ui.study.index = 0;
			buildStudyOrder();
			scheduleSave(150);
			renderStudy();
			break;
		case "study-reset-filter":
			ui.study.filter = { category: "all", type: "all", source: "all", query: "" };
			ui.study.index = 0;
			buildStudyOrder();
			renderStudy();
			break;
		case "study-font":
			openModal("study-font");
			break;
		case "toggle-left-rail":
			state.settings.leftCollapsed = !state.settings.leftCollapsed;
			scheduleSave(80);
			renderStudy();
			break;
		case "study-focus":
			ui.study.focus = !ui.study.focus;
			renderStudy();
			scrollSheetTop();
			break;
		case "open-left-rail":
			ui.study.leftOpen = true;
			ui.study.rightOpen = false;
			renderStudy();
			break;
		case "open-right-rail":
			ui.study.rightOpen = true;
			ui.study.leftOpen = false;
			renderStudy();
			break;
		case "close-rails":
			ui.study.leftOpen = false;
			ui.study.rightOpen = false;
			renderStudy();
			break;
		case "open-exam-builder":
			openModal("exam-builder", { bankId: state.activeBankId });
			break;
		case "start-paper": {
			const bank = studyBank();
			const paper = bank?.papers?.find((item) => item.id === element.dataset.paperId);
			if (!bank || !paper) {
				openModal("exam-builder", { bankId: bank?.id });
				break;
			}
			beginExam(bank, { paper, durationMin: paper.durationMin, title: paper.title });
			break;
		}
		case "exam-submit":
			confirmExamSubmit();
			break;
		case "exam-grade": {
			const exam = activeExamDraft();
			const question = currentQuestion();
			const detail = exam?.result?.details.find((item) => item.questionId === question?.id);
			if (exam?.status !== "submitted" || detail?.correct !== null) break;
			detail.manualGrade = element.dataset.mark === "correct";
			const now = new Date().toISOString();
			updateProgress(state, exam.bankId, question.id, {
				status: detail.manualGrade ? "correct" : "review", lastAt: now, statusAt: now, lastMode: "exam",
			});
			scheduleSave(80);
			renderStudy();
			break;
		}
		case "exam-review": {
			const draft = activeExamDraft();
			if (!draft) break;
			ui.study.reviewingExam = true;
			ui.study.index = 0;
			renderStudy();
			break;
		}
		case "exam-exit":
			ui.study.mode = "practice";
			ui.study.examId = "";
			ui.study.reviewingExam = false;
			ui.study.index = 0;
			buildStudyOrder();
			navigate("library");
			break;
		case "zoom-image":
			openModal("image", { src: element.dataset.src, alt: element.dataset.alt });
			break;
		case "library-filter":
			ui.library.filter = element.dataset.filter || "all";
			renderLibrary();
			break;
		case "bank-pick-icon":
			updateBankStylePicker("icon", element);
			break;
		case "bank-pick-color":
			updateBankStylePicker("color", element);
			break;
		case "bank-appearance":
			openModal("bank-appearance", {
				bankId: element.dataset.bankId || state.activeBankId,
			});
			break;
		case "bank-appearance-save": {
			const bank = state.banks.find((item) => item.id === element.dataset.bankId);
			const picker = element.closest(".modal-card")?.querySelector("[data-bank-style-picker]");
			if (!bank || !picker) break;
			bank.icon = normalizeBankIconChoice(
				picker.querySelector("[data-bank-style-icon]")?.value,
			);
			bank.color = normalizeBankColorChoice(
				picker.querySelector("[data-bank-style-color]")?.value,
			);
			bank.updatedAt = new Date().toISOString();
			const scrollY = window.scrollY;
			closeModal();
			scheduleSave(0);
			applySettings();
			renderTopbar();
			if (ui.activeRoute === "editor") renderEditor();
			else if (!["import"].includes(ui.activeRoute)) renderCurrentView();
			window.scrollTo({ top: scrollY, behavior: "instant" });
			toast("题库外观已更新。", "ok");
			break;
		}
		case "bank-info":
			openModal("bank-info", { bankId: element.dataset.bankId });
			break;
		case "bank-info-edit": {
			const bank = state.banks.find((item) => item.id === element.dataset.bankId);
			if (!bank) break;
			closeModal();
			state.activeBankId = bank.id;
			const q = bank.questions[0];
			navigate(q ? `editor/${encodeURIComponent(bank.id)}/${encodeURIComponent(q.id)}` : `editor/${encodeURIComponent(bank.id)}`);
			break;
		}
		case "bank-study":
			startMode("study", element.dataset.bankId);
			break;
		case "bank-edit": {
			const bank = state.banks.find((item) => item.id === element.dataset.bankId);
			if (!bank) break;
			state.activeBankId = bank.id;
			const q = bank.questions[0];
			navigate(q ? `editor/${encodeURIComponent(bank.id)}/${encodeURIComponent(q.id)}` : `editor/${encodeURIComponent(bank.id)}`);
			break;
		}
		case "bank-export": {
			const bank = state.banks.find((item) => item.id === element.dataset.bankId);
			if (bank) exportBankJson(bank);
			break;
		}
		case "bank-export-txt": {
			const bank = state.banks.find((item) => item.id === element.dataset.bankId);
			if (bank) exportBankTxt(bank);
			break;
		}
		case "bank-duplicate": {
			const source = state.banks.find((item) => item.id === element.dataset.bankId);
			if (!source) break;
			const clone = normalizeBank(cloneValue(source), { id: makeId("bank") });
			clone.id = makeId("bank");
			clone.name = `${source.name}（副本）`;
			clone.builtIn = false;
			clone.createdAt = new Date().toISOString();
			clone.updatedAt = clone.createdAt;
			clone.sourceMeta = { type: "copy", copiedFrom: source.id, copiedAt: clone.createdAt };
			const qMap = new Map();
			clone.questions = clone.questions.map((question, index) => {
				const id = makeId("q");
				qMap.set(question.id, id);
				return { ...question, id, number: index + 1 };
			});
			clone.papers = clone.papers.map((paper) => ({
				...paper,
				id: makeId("paper"),
				questionIds: paper.questionIds.map((id) => qMap.get(id)).filter(Boolean),
			}));
			state.banks.push(clone);
			scheduleSave(0);
			renderLibrary();
			toast(`已复制为“${clone.name}”。`, "ok");
			break;
		}
		case "bank-delete": {
			const bank = state.banks.find((item) => item.id === element.dataset.bankId);
			if (!bank) break;
			const isBuiltIn = Boolean(bank.builtIn || bank.sourceMeta?.type === "builtin");
			openModal("confirm", {
				title: "删除题库",
				message: isBuiltIn
					? `确定删除内置题库“${bank.name}”及其 ${bank.questions.length} 道题？该题库的收藏与进度会移除；之后可在设置页重新恢复这份内置题库。`
					: `确定删除“${bank.name}”及其 ${bank.questions.length} 道题？题库内容、收藏与学习进度将从本地永久移除，无法恢复。`,
				danger: true,
				confirmLabel: "删除题库",
				onConfirm: () => {
					if (isBuiltIn) {
						state.deletedSeedBanks ||= {};
						state.deletedSeedBanks[bank.id] = {
							id: bank.id,
							name: bank.name,
							seedFile: bank.sourceMeta?.seedFile || "",
							deletedAt: new Date().toISOString(),
						};
					}
					state.banks = state.banks.filter((item) => item.id !== bank.id);
					if (state.activeBankId === bank.id) {
						state.activeBankId = state.banks[0]?.id || "";
						resetStudyForBank(state.activeBankId);
					}
					for (const key of Object.keys(state.progress))
						if (key.startsWith(`${bank.id}::`)) delete state.progress[key];
					for (const day of Object.values(state.daily || {})) {
						if (day && typeof day === "object") delete day[bank.id];
					}
					state.history = (state.history || []).filter((item) => item.bankId !== bank.id);
					for (const draftId of Object.keys(state.examDrafts))
						if (state.examDrafts[draftId].bankId === bank.id) delete state.examDrafts[draftId];
					if (state.cloudMeta?.bankResetAt) delete state.cloudMeta.bankResetAt[bank.id];
					if (state.cloudMeta?.bankHistoryResetAt)
						delete state.cloudMeta.bankHistoryResetAt[bank.id];
					void cloud?.deleteBank(bank.id);
					scheduleSave(0);
					render();
					toast(
						isBuiltIn
							? "内置题库已删除，可在设置页恢复。"
							: "题库已删除。",
						"ok",
					);
				},
			});
			break;
		}
		case "seed-bank-restore":
			void restoreDeletedSeedBank(element.dataset.bankId);
			break;
		case "new-bank":
			openModal("new-bank");
			break;
		case "open-search":
			openModal("search", { query: "" });
			break;
		case "open-theme":
			openModal("theme");
			break;
		case "open-account":
			openAccountModal();
			break;
		case "account-auth-mode":
			accountUi.mode = element.dataset.mode === "register" ? "register" : "login";
			accountUi.message = "";
			accountUi.messageKind = "";
			renderModal();
			setTimeout(() => $("#account-email")?.focus(), 30);
			break;
		case "account-sync-now":
			if (!cloud) {
				toast("云端同步暂不可用，本机记录已保留。", "warn");
				break;
			}
			element.disabled = true;
			void cloud.syncNow("manual").then((result) => {
				if (result?.ok) toast(cloudSyncOutcomeText(result), "ok");
				if (modal.open && ui.modal.type === "account") renderModal();
			});
			break;
		case "account-signout":
			if (!cloud) break;
			element.disabled = true;
			void cloud.signOut().then((result) => {
				if (!result?.ok) {
					toast(result?.error || "退出登录失败。", "danger");
					element.disabled = false;
					return;
				}
				closeModal();
				render();
			});
			break;
		case "modal-close":
			closeModal();
			break;
		case "modal-link-close":
			closeModal();
			break;
		case "confirm-accept": {
			const callback = pendingConfirm;
			pendingConfirm = null;
			modal.close();
			ui.modal = { type: "", payload: null };
			if (typeof callback === "function") callback();
			break;
		}
		case "note-save": {
			const text = $("#note-textarea")?.value?.trim() || "";
			const payload = ui.modal.payload;
			const now = new Date().toISOString();
			updateProgress(state, payload.bankId, payload.questionId, {
				note: text,
				noteAt: now,
				updatedAt: now,
			});
			scheduleSave(80);
			closeModal();
			if (ui.activeRoute === "study") renderStudy();
			toast(text ? "笔记已保存。" : "笔记已清空。", "ok");
			break;
		}
		case "exam-builder-start": {
			const bank = bankForPayload(ui.modal.payload || {});
			closeModal();
			if (!bank) break;
			beginExam(bank, {
				count: Number($("#exam-builder-count")?.value) || 50,
				durationMin: Number($("#exam-builder-duration")?.value) || 45,
				title: $("#exam-builder-title")?.value?.trim() || `${bank.name} · 自组模拟卷`,
				shuffle: true,
			});
			break;
		}
		case "new-bank-create": {
			const name = $("#new-bank-name")?.value?.trim();
			if (!name) {
				toast("请填写题库名称。", "warn");
				break;
			}
			const data = {
				name,
				subject: $("#new-bank-subject")?.value?.trim() || "综合学习",
				description: $("#new-bank-description")?.value?.trim() || "",
					icon: $("[data-bank-style-icon]")?.value,
					color: $("[data-bank-style-color]")?.value,
			};
			closeModal();
			createBlankBank(data);
			break;
		}
		case "summary-open-wrong":
			closeModal();
			setStudyMode("wrong");
			break;
		case "search-jump":
			closeModal();
			openQuestionInStudy(element.dataset.bankId, element.dataset.questionId, "study");
			break;
		case "setting-theme":
			state.settings.theme = element.dataset.theme || "cinnabar";
			applySettings();
			scheduleSave(100);
			if (ui.activeRoute === "settings") {
				renderSettings();
				renderTopbar();
			}
			else render();
			if (modal.open && ui.modal.type === "theme") renderModal();
			toast(`已切换主题：${THEMES.find((item) => item.id === state.settings.theme)?.name || ""}`, "ok");
			break;
		case "setting-background":
			state.settings.background = element.dataset.background || "mountain";
			applySettings();
			scheduleSave(100);
			if (ui.activeRoute === "settings") renderSettings();
			else render();
			if (modal.open && ui.modal.type === "theme") renderModal();
			toast(`已切换背景：${BACKGROUNDS.find((item) => item.id === state.settings.background)?.name || ""}`, "ok");
			break;
		case "setting-font":
			state.settings.font = element.dataset.font || "serif";
			applySettings();
			scheduleSave(100);
			if (ui.modal.type === "study-font") renderModal();
			else renderSettings();
			break;
		case "toggle-density":
			state.settings.density = state.settings.density === "compact" ? "comfortable" : "compact";
			applySettings();
			scheduleSave(100);
			renderSettings();
			break;
		case "toggle-manual-written":
			state.settings.manualWritten = !state.settings.manualWritten;
			scheduleSave(100);
			renderSettings();
			break;
		case "toggle-auto-next":
			state.settings.autoNext = !state.settings.autoNext;
			scheduleSave(100);
			renderSettings();
			break;
		case "toggle-shuffle-options":
			state.settings.shuffleOptions = !state.settings.shuffleOptions;
			ui.study.optionOrders = {};
			scheduleSave(100);
			renderSettings();
			break;
		case "toggle-key-hints":
			state.settings.keyHints = state.settings.keyHints === false;
			scheduleSave(100);
			renderSettings();
			break;
		case "toggle-motion":
			state.settings.motion = state.settings.motion === false;
			applySettings();
			scheduleSave(100);
			renderSettings();
			break;
		case "backup-export":
			exportBackup();
			break;
		case "records-export": {
			const payload = {
				kind: "zhiwen-quiz-records",
				exportedAt: new Date().toISOString(),
				history: state.history,
				daily: state.daily,
				progress: state.progress,
			};
			downloadFile(`知问题库-学习记录-${dayKey()}.json`, JSON.stringify(payload, null, 2));
			toast("学习记录已导出。", "ok");
			break;
		}
		case "clear-progress":
			openModal("confirm", {
				title: "清空答题进度",
				message: "将清除全部掌握状态、错题、自评、答题次数与历史记录；收藏夹、题库和外观设置会保留。",
				danger: true,
				confirmLabel: "清空进度",
				onConfirm: () => {
					markProgressReset(
						state,
						state.banks.map((bank) => bank.id),
						new Date().toISOString(),
					);
					state.progress = {};
					state.daily = {};
					state.history = [];
					state.examDrafts = {};
					resetStudyForBank(state.activeBankId);
					scheduleSave(0);
					if (cloud?.getStatus().signedIn) void cloud.syncNow("manual");
					renderSettings();
					toast("答题进度已清空。", "ok");
				},
			});
			break;
		case "reset-all":
			openModal("confirm", {
				title: "彻底重置本地数据",
				message: "将删除当前浏览器中的全部自建/导入题库、进度、收藏、笔记、考试记录与外观设置，并重新载入内置题库。此操作无法撤销，请先导出备份。",
				danger: true,
				confirmLabel: "彻底重置",
				onConfirm: async () => {
					const resetAt = new Date().toISOString();
					await clearStoredState();
					const fresh = await loadState();
					state = fresh.state;
					ui = createUi();
					try {
						await ensureSeedBanks(state);
					} catch {
						/* The app will show the empty state if seeds are unavailable. */
					}
					markProgressReset(
						state,
						state.banks.map((bank) => bank.id),
						resetAt,
					);
					applySettings();
					buildStudyOrder();
					await persistState(state);
					navigate("dashboard");
					toast("已恢复内置题库与默认外观。", "ok");
					if (cloud?.getStatus().signedIn) void cloud.syncNow("manual");
				},
			});
			break;
		case "records-open-bank": {
			const bank = state.banks.find((item) => item.id === element.dataset.bankId);
			if (!bank) break;
			startMode("study", bank.id);
			break;
		}
		case "records-clear":
			openModal("confirm", {
				title: "清空学习记录",
				message: "将清空最近 200 条考试/学习记录与近 7 天统计，不会删除题目掌握状态和错题。",
				danger: true,
				confirmLabel: "清空记录",
				onConfirm: () => {
					markHistoryReset(
						state,
						state.banks.map((bank) => bank.id),
						new Date().toISOString(),
					);
					state.history = [];
					state.daily = {};
					scheduleSave(0);
					if (cloud?.getStatus().signedIn) void cloud.syncNow("manual");
					renderRecords();
					toast("学习记录已清空。", "ok");
				},
			});
			break;
		case "import-tab":
			readImportMeta();
			ui.import.tab = element.dataset.tab || "text";
			ui.import.preview = null;
			renderImport();
			break;
		case "import-template":
			loadTemplate(element.dataset.template);
			break;
		case "import-download-template": {
			const key = element.dataset.template;
			downloadFile(
				templateFilename(key),
				IMPORT_TEMPLATES[key] || "",
				key === "json"
					? "application/json;charset=utf-8"
					: key === "html"
						? "text/html;charset=utf-8"
						: "text/plain;charset=utf-8",
			);
			break;
		}
		case "import-clear-text":
			readImportMeta();
			ui.import.text = "";
			ui.import.sourceText = "";
			ui.import.fileName = "";
			ui.import.preview = null;
			renderImport();
			break;
		case "import-clear-dual":
			readImportMeta();
			ui.import.dualQuestionFile = ui.import.dualAnswerFile = "";
			ui.import.dualQuestions = "";
			ui.import.dualAnswers = "";
			ui.import.preview = null;
			renderImport();
			break;
		case "import-parse-text":
			parseImportText();
			break;
		case "import-parse-file":
			parseImportSelectedFile();
			break;
		case "import-parse-dual":
			parseDualCurrent();
			break;
		case "import-clear-preview":
			ui.import.preview = null;
			renderImport();
			break;
		case "import-remove-preview": {
			if (!ui.import.preview) break;
			ui.import.preview.questions.splice(Number(element.dataset.index), 1);
			renderImport();
			break;
		}
		case "import-confirm":
			confirmImport();
			break;
		case "editor-select":
			selectEditorQuestion(element.dataset.questionId);
			break;
		case "editor-add-question":
			addEditorQuestion();
			break;
		case "editor-save":
			if (persistEditorForm()) {
				flushSave();
				toast(
					ui.editor.issues.length
						? `已保存，仍有 ${ui.editor.issues.length} 项内容需要补全。`
						: "题目已保存并写入本地。",
					ui.editor.issues.length ? "warn" : "ok",
				);
			}
			break;
		case "editor-preview-current":
			if (persistEditorForm())
				openQuestionInStudy(ui.editor.bankId, ui.editor.questionId, "study");
			break;
		case "editor-delete-question":
			deleteEditorQuestion();
			break;
		case "editor-add-option":
			if (!persistEditorForm()) break;
			addEditorOption();
			break;
		case "editor-remove-option":
			if (!persistEditorForm()) break;
			removeEditorOption(Number(element.dataset.index));
			break;
		case "editor-judge-defaults":
			if (!persistEditorForm()) break;
			setJudgeDefaults();
			break;
		case "editor-toggle-answer":
			break;
		case "editor-add-blank":
			if (!persistEditorForm()) break;
			ui.editor.form.blanks.push({ accepted: [] });
			commitEditorStructure();
			renderEditor();
			break;
		case "editor-remove-blank":
			if (!persistEditorForm()) break;
			ui.editor.form.blanks.splice(Number(element.dataset.index), 1);
			if (!ui.editor.form.blanks.length) ui.editor.form.blanks.push({ accepted: [] });
			commitEditorStructure();
			renderEditor();
			break;
		case "editor-add-media-url": {
			const url = $("#editor-image-url")?.value?.trim();
			if (!url) break;
			if (!persistEditorForm()) break;
			ui.editor.form.media ||= [];
			ui.editor.form.media.push({ type: "image", src: url, alt: "" });
			commitEditorStructure();
			renderEditor();
			break;
		}
		case "editor-remove-media":
			if (!persistEditorForm()) break;
			ui.editor.form.media.splice(Number(element.dataset.index), 1);
			commitEditorStructure();
			renderEditor();
			break;
	}
}

function handleGenericAction(action, element) {
	switch (action) {
		case "navigate":
			navigate(element.dataset.route || "dashboard");
			return true;
		case "modal-close":
			closeModal();
			return true;
		case "modal-link-close":
			closeModal();
			return true;
		case "setting-theme":
		case "setting-background":
			return false;
		default:
			return false;
	}
}

function addEditorOption() {
	const form = ui.editor.form;
	const used = new Set(form.options.map((option) => option.key));
	const key = "ABCDEFGH".split("").find((item) => !used.has(item));
	if (!key) {
		toast("最多支持 8 个选项。", "warn");
		return;
	}
	form.options.push({ key, text: "" });
	form.options.sort((a, b) => a.key.localeCompare(b.key));
	commitEditorStructure();
	renderEditor();
}

function removeEditorOption(index) {
	const form = ui.editor.form;
	if (form.options.length <= 2) {
		toast("选择题至少保留两个选项。", "warn");
		return;
	}
	const removed = form.options.splice(index, 1)[0];
	form.answerKeys = (form.answerKeys || []).filter((key) => key !== removed?.key);
	commitEditorStructure();
	renderEditor();
}

function setJudgeDefaults() {
	const form = ui.editor.form;
	form.type = "judge";
	form.options = [
		{ key: "A", text: "正确" },
		{ key: "B", text: "错误" },
	];
	form.answerKeys = form.answerKeys?.filter((key) => ["A", "B"].includes(key)) || [];
	form.answerText ||= form.answerKeys[0] === "B" ? "B. 错误" : "A. 正确";
	commitEditorStructure();
	renderEditor();
}

function handleEditorTypeChange(value) {
	if (!persistEditorForm()) return;
	const form = ui.editor.form;
	form.type = value;
	if (value === "judge") {
		if (form.options.length !== 2 || !form.options.some((option) => /正确/.test(option.text))) {
			form.options = [
				{ key: "A", text: "正确" },
				{ key: "B", text: "错误" },
			];
		}
		form.answerKeys = form.answerKeys.slice(0, 1);
	} else if (["single", "multiple"].includes(value) && form.options.length < 2) {
		form.options = [
			{ key: "A", text: "" },
			{ key: "B", text: "" },
			{ key: "C", text: "" },
			{ key: "D", text: "" },
		];
	} else if (["blank", "short", "essay"].includes(value)) {
		form.options = [];
		form.answerKeys = [];
		if (value === "blank" && !form.blanks.length) form.blanks = [{ accepted: [] }];
	}
	ui.editor.form = form;
	const bank = state.banks.find((item) => item.id === ui.editor.bankId);
	const index = bank.questions.findIndex((item) => item.id === form.id);
	if (index >= 0) bank.questions[index] = cloneValue(form);
	renderEditor();
	scheduleSave(150);
}

async function handleSettingsBackupFile(event) {
	const file = event.target.files?.[0];
	if (!file) return;
	try {
		const parsed = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
		if (parsed?.kind !== "zhiwen-quiz-backup" || !parsed.state)
			throw new Error("这不是知问题库导出的完整备份文件。");
		prepareBackupRestore(parsed.state, parsed.exportedAt);
	} catch (error) {
		toast(error.message || "备份文件无法读取。", "danger");
	}
	event.target.value = "";
}

function handleCustomBackground(event) {
	const file = event.target.files?.[0];
	if (!file) return;
	if (file.size > 8 * 1024 * 1024) {
		toast("背景图片不能超过 8 MB；建议先压缩到 1920px 左右。", "warn");
		event.target.value = "";
		return;
	}
	const reader = new FileReader();
	reader.onload = () => {
		state.settings.customBackground = String(reader.result || "");
		state.settings.background = "custom";
		applySettings();
		scheduleSave(100);
		renderSettings();
		toast("自定义背景已应用并保存在本机。", "ok");
	};
	reader.onerror = () => toast("背景图片读取失败。", "danger");
	reader.readAsDataURL(file);
}

function handleEditorImage(event) {
	const file = event.target.files?.[0];
	if (!file) return;
	if (file.size > 5 * 1024 * 1024) {
		toast("单张题图建议不超过 5 MB。", "warn");
		return;
	}
	const reader = new FileReader();
	reader.onload = () => {
		if (!persistEditorForm()) return;
		ui.editor.form.media ||= [];
		ui.editor.form.media.push({
			type: "image",
			src: String(reader.result || ""),
			alt: file.name.replace(/\.[^.]+$/, ""),
		});
		const bank = state.banks.find((item) => item.id === ui.editor.bankId);
		const index = bank.questions.findIndex((item) => item.id === ui.editor.questionId);
		if (index >= 0) bank.questions[index] = cloneValue(ui.editor.form);
		scheduleSave(100);
		renderEditor();
		toast("本地图片已添加到题目。", "ok");
	};
	reader.readAsDataURL(file);
}

function handleDocumentClick(event) {
	const suggestion = event.target.closest("[data-search-suggestion]");
	if (suggestion) {
		const input = $("#global-search-input");
		const value = suggestion.dataset.searchSuggestion || "";
		if (input) input.value = value;
		ui.modal.payload.query = value;
		renderSearchResults(value);
		input?.focus();
		return;
	}
	const target = event.target.closest("[data-action]");
	if (!target || target.disabled) return;
	handleAction(target.dataset.action, target);
}

function handleDocumentInput(event) {
	const target = event.target;
	if (target.id === "new-bank-name") {
		const previewName = $("[data-bank-style-preview-name]");
		if (previewName) previewName.textContent = target.value.trim() || "新题库";
		return;
	}
	if (target.id === "account-email") {
		accountUi.email = target.value;
		accountUi.message = "";
		const message = $("#account-message");
		if (message) {
			message.textContent = "";
			message.className = "account-message";
		}
		return;
	}
	if (target.id === "account-nickname") {
		accountUi.nickname = target.value;
		return;
	}
	if (target.id === "account-password") {
		const message = $("#account-message");
		if (message) {
			message.textContent = "";
			message.className = "account-message";
		}
		return;
	}
	if (["import-text", "import-dual-questions", "import-dual-answers"].includes(target.id) && ui.import.preview) {
		ui.import.preview = null;
		$(".import-preview")?.remove();
	}
	if (target.id === "import-text") {
		ui.import.text = target.value;
		ui.import.sourceText = target.value;
		ui.import.fileName = "";
		return;
	}
	if (target.id === "library-search") {
		ui.library.query = target.value;
		clearTimeout(ui.library._timer);
		ui.library._timer = setTimeout(() => {
			renderLibrary();
			const input = $("#library-search");
			if (input) {
				input.focus();
				input.setSelectionRange(input.value.length, input.value.length);
			}
		}, 180);
		return;
	}
	if (target.id === "global-search-input") {
		ui.modal.payload.query = target.value;
		renderSearchResults(target.value);
		return;
	}
	if (target.id === "import-dual-questions") {
		ui.import.dualQuestions = target.value;
		return;
	}
	if (target.id === "import-dual-answers") {
		ui.import.dualAnswers = target.value;
		return;
	}
	if (target.matches("[data-study-query]")) {
		ui.study.filter.query = target.value;
		clearTimeout(ui.study._queryTimer);
		ui.study._queryTimer = setTimeout(() => {
			ui.study.index = 0;
			buildStudyOrder();
			renderStudy();
			const input = $("[data-study-query]");
			if (input) {
				input.focus();
				input.setSelectionRange(input.value.length, input.value.length);
			}
		}, 220);
		return;
	}
	if (target.matches("[data-study-blank]")) {
		const question = currentQuestion();
		if (!question) return;
		const draft = getDraft(question);
		const index = Number(target.dataset.studyBlank);
		draft.blanks ||= [];
		draft.blanks[index] = target.value;
		syncSubmitButtonState();
		const exam = activeExamDraft();
		if (exam) {
			draft.touched = draftHasAnswer(draft);
			scheduleSave(400);
		}
		return;
	}
	if (target.matches("[data-study-text]")) {
		const question = currentQuestion();
		if (!question) return;
		const draft = getDraft(question);
		draft.text = target.value;
		syncSubmitButtonState();
		const counter = $("#study-char-count");
		if (counter) counter.textContent = `${target.value.length} 字`;
		const exam = activeExamDraft();
		if (exam) {
			draft.touched = draftHasAnswer(draft);
			scheduleSave(450);
		}
		return;
	}
	if (target.id === "editor-search") {
		ui.editor.search = target.value;
		clearTimeout(ui.editor._searchTimer);
		ui.editor._searchTimer = setTimeout(() => {
			persistEditorForm();
			renderEditor();
			const input = $("#editor-search");
			if (input) {
				input.focus();
				input.setSelectionRange(input.value.length, input.value.length);
			}
		}, 180);
		return;
	}
	if (target.closest(".editor-form-card")) {
		persistEditorForm();
		return;
	}
	if (target.matches("[data-setting-range]")) {
		const key = target.dataset.settingRange;
		state.settings[key] = Number(target.value);
		const valueNode = key === "fontSize" ? $("#font-size-value") : $("#line-height-value");
		if (valueNode) valueNode.textContent = key === "fontSize" ? `${target.value}px` : target.value;
		applySettings();
		scheduleSave(150);
		return;
	}
	if (target.id === "exam-builder-count") return;
}

function handleDocumentChange(event) {
	const target = event.target;
	if (target.id === "top-bank-select") {
		selectBank(target.value, { navigate: false });
		return;
	}
	if (target.matches("[data-study-filter]")) {
		const key = target.dataset.studyFilter;
		ui.study.filter[key] = target.value;
		ui.study.index = 0;
		buildStudyOrder();
		renderStudy();
		return;
	}
	if (target.id === "import-target") {
		readImportMeta();
		ui.import.target = target.value;
		renderImport();
		return;
	}
	if (target.id === "import-file") {
		handleImportFileSelected(event);
		return;
	}
	if (target.id === "import-dual-questions-file") {
		const file = target.files?.[0];
		if (!file) return;
		ui.import.dualQuestionFile = file.name;
		ui.import.dualQuestionFileObj = file;
		(async () => {
			ui.import.dualQuestions = await looseTextFromFile(file);
			renderImport();
		})();
		return;
	}
	if (target.id === "import-dual-answers-file") {
		const file = target.files?.[0];
		if (!file) return;
		ui.import.dualAnswerFile = file.name;
		ui.import.dualAnswerFileObj = file;
		(async () => {
			ui.import.dualAnswers = await looseTextFromFile(file);
			renderImport();
		})();
		return;
	}
	if (target.id === "import-backup-file" || target.id === "settings-backup-file") {
		handleBackupFile(event);
		return;
	}
	if (target.id === "custom-bg-file") {
		handleCustomBackground(event);
		return;
	}
	if (target.id === "editor-image-file") {
		handleEditorImage(event);
		return;
	}
	if (target.matches("[data-editor-type]")) {
		handleEditorTypeChange(target.value);
		return;
	}
	if (target.matches("[data-editor-answer-key]")) {
		if (!persistEditorForm()) return;
		const type = ui.editor.form.type;
		if (type === "single" || type === "judge") {
			// Normalize after collecting checked keys so only the latest click remains.
			ui.editor.form.answerKeys = target.checked ? [target.value] : [];
			const bank = state.banks.find((item) => item.id === ui.editor.bankId);
			const index = bank.questions.findIndex((item) => item.id === ui.editor.questionId);
			if (index >= 0) bank.questions[index] = cloneValue(ui.editor.form);
		}
		renderEditor();
		scheduleSave(250);
		return;
	}
	if (target.matches("[data-editor-number], [data-editor-category], [data-editor-sources], [data-editor-stem], [data-editor-answer-text], [data-editor-keywords], [data-editor-explanation], [data-editor-note], [data-editor-tags], [data-editor-media-alt]")) {
		persistEditorForm();
		return;
	}
	if (target.matches("[data-editor-option-text], [data-editor-blank]")) {
		persistEditorForm();
		return;
	}
}

async function handleDocumentSubmit(event) {
	if (event.target?.id !== "account-form") return;
	event.preventDefault();
	if (accountUi.busy || !cloud) return;
	const registering = accountUi.mode === "register";
	const email = $("#account-email")?.value?.trim() || "";
	const password = $("#account-password")?.value || "";
	const nickname = $("#account-nickname")?.value?.trim() || "";
	accountUi.email = email;
	accountUi.nickname = nickname;
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
		setAccountMessage("邮箱格式看起来不对。", "error");
		$("#account-email")?.focus();
		return;
	}
	if (password.length < 6) {
		setAccountMessage("密码至少 6 位。", "error");
		$("#account-password")?.focus();
		return;
	}
	setAccountMessage(registering ? "正在创建账号并准备同步…" : "正在登录并准备同步…", "ok");
	setAccountBusy(true);
	try {
		const result = registering
			? await cloud.signUp({ email, password, displayName: nickname })
			: await cloud.signIn(email, password);
		setAccountBusy(false);
		if (!result?.ok) {
			setAccountMessage(result?.error || "操作失败，请稍后重试。", "error");
			return;
		}
		if (result.needsConfirmation) {
			accountUi.mode = "login";
			accountUi.message = result.message || "注册成功，请先到邮箱确认后再登录。";
			accountUi.messageKind = "ok";
			renderModal();
			setTimeout(() => $("#account-email")?.focus(), 30);
			return;
		}
		closeModal();
		render();
		if (result.syncOk === false) {
			toast(result.error || "登录成功，但云端首次同步失败，本机记录已保留。", "warn");
		} else {
			toast(
				registering
					? "注册成功，已登录并同步各科学习进度。"
					: "登录成功，已合并并同步各科学习进度。",
				"ok",
			);
		}
	} catch (error) {
		setAccountBusy(false);
		setAccountMessage(error?.message || "操作失败，请稍后重试。", "error");
	}
}

function handleKeydown(event) {
	const target = event.target;
	const typing =
		target instanceof HTMLElement &&
		(target.matches("input, textarea, select, [contenteditable='true']") || target.isContentEditable);
	if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
		event.preventDefault();
		if (!modal.open) openModal("search", { query: "" });
		return;
	}
	if (!modal.open && !event.isComposing && event.key === "Enter" && target.matches?.("[data-study-blank]")) {
		event.preventDefault();
		const next = $$("[data-study-blank]")[Number(target.dataset.studyBlank) + 1];
		if (next) next.focus();
		else submitCurrentQuestion();
		return;
	}
	if (modal.open || typing) {
		if (typing && event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
			if (target.matches("[data-study-text]")) {
				event.preventDefault();
				submitCurrentQuestion();
			} else if (ui.activeRoute === "editor") {
				event.preventDefault();
				persistEditorForm();
				flushSave();
				toast("题目已保存。", "ok");
			}
		}
		return;
	}
	if (ui.activeRoute !== "study") {
		if (event.key === "?") {
			event.preventDefault();
			openModal("help");
		}
		return;
	}
	if (event.key === "Escape" && (ui.study.leftOpen || ui.study.rightOpen)) {
		ui.study.leftOpen = false;
		ui.study.rightOpen = false;
		renderStudy();
		return;
	}
	if (event.key === "Escape" && ui.study.focus) {
		ui.study.focus = false;
		renderStudy();
		return;
	}
	if (ui.study.leftOpen || ui.study.rightOpen) return;
	if (!currentQuestion() || (activeExamDraft()?.status === "submitted" && !ui.study.reviewingExam)) return;
	if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
	if (event.key === "ArrowLeft") {
		event.preventDefault();
		prevQuestion();
	} else if (event.key === "ArrowRight") {
		event.preventDefault();
		nextQuestion();
	} else if (event.key === " " && !target.closest("button,a")) {
		event.preventDefault();
		if (ui.study.mode === "study") revealNext();
		else if (ui.study.mode === "exam") nextQuestion();
		else if (!answerRecord(currentQuestion())?.submitted) submitCurrentQuestion();
		else nextQuestion();
	} else if (event.key === "Enter" && !target.closest("button,a")) {
		event.preventDefault();
		if (ui.study.mode !== "study") {
			if (ui.study.mode === "exam") nextQuestion();
			else if (!answerRecord(currentQuestion())?.submitted) submitCurrentQuestion();
			else nextQuestion();
		}
	} else if (event.key.toLowerCase() === "f" &&
		(event.shiftKey || !currentQuestion().options.some((option) => option.key === "F"))) {
		event.preventDefault();
		toggleFavoriteCurrent();
	} else if (/^[a-hA-H1-8]$/.test(event.key)) {
		const question = currentQuestion();
		if (!question?.options.length) return;
		const mapped = /^[1-8]$/.test(event.key)
			? String.fromCharCode(64 + Number(event.key))
			: event.key.toUpperCase();
		const choice = studyOptions(question).find((item) => (item.label || item.key) === mapped);
		if (choice) {
			event.preventDefault();
			selectOption(choice.key);
		}
	}
}

function bindEvents() {
	desktopStudy.addEventListener("change", () => {
		if (ui.activeRoute !== "study") return;
		ui.study.leftOpen = ui.study.rightOpen = false;
		renderStudy();
	});
	document.addEventListener("dragover", (event) => {
		if (event.target.closest?.('label[for="import-file"]')) event.preventDefault();
	});
	document.addEventListener("drop", (event) => {
		if (!event.target.closest?.('label[for="import-file"]')) return;
		event.preventDefault();
		void handleImportFileSelected({ target: event.dataTransfer });
	});
	document.addEventListener("click", handleDocumentClick);
	document.addEventListener("input", handleDocumentInput);
	document.addEventListener("change", handleDocumentChange);
	document.addEventListener("submit", handleDocumentSubmit);
	document.addEventListener("keydown", handleKeydown);
	window.addEventListener("hashchange", handleRoute);
	window.addEventListener("pagehide", flushSave);
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "hidden") flushSave();
	});
	modal.addEventListener("click", (event) => {
		if (event.target === modal) closeModal();
	});
	modal.addEventListener("close", () => {
		ui.modal = { type: "", payload: null };
		pendingConfirm = null;
	});
}

function initializeCloud() {
	cloud = createCloudController({
		getState: () => state,
		persistLocal: async () => {
			const result = await persistState(state);
			setSaveState(
				result.backend === "indexeddb" ? "已保存到本机" : "已保存到浏览器",
				result.ok ? "saved" : "error",
			);
			return result;
		},
		onChange: ({ reason, applied }) => {
			renderTopbar();
			if (modal.open && ui.modal.type === "account" && !accountUi.busy) {
				renderModal();
			}
			if (
				applied &&
				ui.modal.type !== "account" &&
				ui.activeRoute !== "editor" &&
				ui.activeRoute !== "import"
			) {
				renderCurrentView();
			} else if (
				reason === "error" &&
				!modal.open &&
				ui.activeRoute === "settings"
			) {
				renderSettings();
			}
		},
		notify: (message, type) => toast(message, type),
	});
}

function scheduleIdle(task, timeout = 1200) {
	if (typeof window.requestIdleCallback === "function") {
		window.requestIdleCallback(() => task(), { timeout });
		return;
	}
	window.setTimeout(task, Math.min(timeout, 600));
}

function registerServiceWorker() {
	if (!("serviceWorker" in navigator)) return;
	const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
	if (location.protocol !== "https:" && !(location.protocol === "http:" && localHost)) return;
	const register = () => {
		navigator.serviceWorker
			.register("./sw.js", { scope: "./" })
			.catch((error) => console.warn("[知问] 离线缓存注册失败：", error));
	};
	if (document.readyState === "complete") scheduleIdle(register, 1500);
	else window.addEventListener("load", () => scheduleIdle(register, 1500), { once: true });
}

async function refreshSeedsInBackground() {
	const checkedBefore = state.seedCheckedAt;
	try {
		const changed = await ensureSeedBanks(state, "./data/banks-index.json", {
			timeoutMs: 12_000,
		});
		if (!changed && state.seedCheckedAt === checkedBefore) return;
		if (changed) {
			const scrollY = window.scrollY;
			applySettings();
			buildStudyOrder({ keepCurrent: true });
			renderTopbar();
			if (!modal.open && !["editor", "import"].includes(ui.activeRoute)) {
				renderCurrentView();
				window.scrollTo({ top: scrollY, behavior: "instant" });
			}
		}
		scheduleSave(0);
	} catch (error) {
		console.warn("[知问] 后台题库同步失败，继续使用本地副本：", error);
	}
}

async function initApp() {
	app.innerHTML = `
		<div class="app-loading">
			<span class="loading-mark">${icon("library-big", 30)}</span>
			<h1>正在打开知问题库</h1>
			<p>载入本机记录与内置题库…</p>
			<div class="loading-bar"><i></i></div>
		</div>
	`;
	refreshIcons(document);
	try {
		const loaded = await loadState();
		state = loaded.state;
		ui = createUi();
		applySettings();
		bindEvents();
		let seedChanged = false;
		const hadLocalBanks = state.banks.length > 0;
		if (!hadLocalBanks) {
			try {
				seedChanged = await ensureSeedBanks(state, "./data/banks-index.json", {
					timeoutMs: 10_000,
				});
			} catch (error) {
				console.warn("[知问] 无法载入内置题库：", error);
			}
		}
		buildStudyOrder();
		const bank = studyBank();
		if (bank) ui.study.index = Math.max(0, ui.study.orderIds.indexOf(lastStudyQuestion(bank)));
		if (seedChanged || loaded.migrated || !loaded.hadStoredState) scheduleSave(0);
		else setSaveState(loaded.storage === "indexeddb" ? "已保存到本机" : "已保存到浏览器");
		initializeCloud();
		render();
		registerServiceWorker();
		scheduleIdle(() => void cloud?.initialize(), 1200);
		if (hadLocalBanks && shouldCheckSeedBanks(state)) {
			scheduleIdle(() => void refreshSeedsInBackground(), 1800);
		}
	} catch (error) {
		console.error(error);
		app.innerHTML = `
			<section class="fatal-error">
				<span>${icon("triangle-alert", 34)}</span>
				<h1>题库载入失败</h1>
				<p>${esc(error.message || "浏览器存储不可用，或内置题库文件缺失。")}</p>
				<button class="btn btn-primary" type="button" onclick="location.reload()">${icon("refresh-cw", 17)}重新载入</button>
			</section>
		`;
		refreshIcons(app);
	}
}

// Register confirm callbacks at the modal boundary so payload stays serializable.
const originalOpenModal = openModal;
openModal = function patchedOpenModal(type, payload = {}) {
	if (type === "confirm") pendingConfirm = payload.onConfirm;
	originalOpenModal(type, payload);
};

initApp();
