export const SYNC_TABLE = "quiz_studio_progress";
export const SYNC_SCHEMA_VERSION = 1;

const STATUS_VALUES = new Set(["", "correct", "wrong", "review"]);
const MAX_HISTORY = 80;

function plainObject(value) {
	return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function clone(value) {
	if (value === undefined) return undefined;
	return typeof structuredClone === "function"
		? structuredClone(value)
		: JSON.parse(JSON.stringify(value));
}

function nonNegativeInt(value) {
	const number = Number(value);
	return Number.isFinite(number) ? Math.max(0, Math.floor(number)) : 0;
}

function timestamp(value) {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	const parsed = Date.parse(String(value || ""));
	return Number.isFinite(parsed) ? parsed : 0;
}

function timestampString(value) {
	const parsed = timestamp(value);
	return parsed > 0 ? new Date(parsed).toISOString() : "";
}

function latestTimestamp(...values) {
	let result = "";
	let best = 0;
	for (const value of values) {
		const parsed = timestamp(value);
		if (parsed > best) {
			best = parsed;
			result = new Date(parsed).toISOString();
		}
	}
	return result;
}

function stableJson(value) {
	if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
	if (value && typeof value === "object") {
		return `{${Object.keys(value)
			.sort()
			.map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
			.join(",")}}`;
	}
	return JSON.stringify(value);
}

function sanitizeProgressEntry(input) {
	const raw = plainObject(input);
	const entry = {
		status: STATUS_VALUES.has(raw.status) ? raw.status : "",
		attempts: nonNegativeInt(raw.attempts),
		correct: nonNegativeInt(raw.correct),
		wrong: nonNegativeInt(raw.wrong),
		favorite: Boolean(raw.favorite),
		note: String(raw.note || "").slice(0, 3000),
		lastMode: String(raw.lastMode || "").slice(0, 32),
		lastAt: timestampString(raw.lastAt),
		updatedAt: timestampString(raw.updatedAt),
		answerAt: timestampString(raw.answerAt),
		statusAt: timestampString(raw.statusAt),
		favoriteAt: timestampString(raw.favoriteAt),
		noteAt: timestampString(raw.noteAt),
	};
	if (entry.correct > entry.attempts) entry.correct = entry.attempts;
	if (entry.wrong > entry.attempts) entry.wrong = entry.attempts;
	return entry;
}

function sanitizeDaily(input) {
	const result = {};
	for (const [day, raw] of Object.entries(plainObject(input))) {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
		const source = plainObject(raw);
		const answered = nonNegativeInt(source.answered);
		const correct = Math.min(answered, nonNegativeInt(source.correct));
		if (answered || correct) result[day] = { answered, correct };
	}
	return result;
}

function sanitizeHistoryEntry(input) {
	const raw = plainObject(input);
	const id = String(raw.id || "").slice(0, 120);
	if (!id) return null;
	return {
		id,
		bankId: String(raw.bankId || "").slice(0, 160),
		bankName: String(raw.bankName || "").slice(0, 200),
		type: String(raw.type || "exam").slice(0, 24),
		title: String(raw.title || "").slice(0, 300),
		total: nonNegativeInt(raw.total),
		answered: nonNegativeInt(raw.answered),
		correct: nonNegativeInt(raw.correct),
		objectiveTotal: nonNegativeInt(raw.objectiveTotal),
		accuracy:
			raw.accuracy === null || raw.accuracy === undefined || raw.accuracy === ""
				? null
				: Math.max(0, Math.min(100, Number(raw.accuracy) || 0)),
		durationSec: nonNegativeInt(raw.durationSec),
		score: raw.score === null || raw.score === undefined ? null : Number(raw.score) || 0,
		createdAt: timestampString(raw.createdAt),
	};
}

function sanitizeHistory(input) {
	const byId = new Map();
	for (const item of Array.isArray(input) ? input : []) {
		const entry = sanitizeHistoryEntry(item);
		if (!entry) continue;
		const current = byId.get(entry.id);
		if (!current || timestamp(entry.createdAt) > timestamp(current.createdAt)) {
			byId.set(entry.id, entry);
		}
	}
	return [...byId.values()]
		.sort((left, right) => timestamp(right.createdAt) - timestamp(left.createdAt))
		.slice(0, MAX_HISTORY);
}

function sanitizeCloudMeta(input) {
	const raw = plainObject(input);
	const bankResetAt = {};
	const bankHistoryResetAt = {};
	for (const [bankId, value] of Object.entries(plainObject(raw.bankResetAt))) {
		const cleanId = String(bankId || "").slice(0, 160);
		const stamp = timestampString(value);
		if (cleanId && stamp) bankResetAt[cleanId] = stamp;
	}
	for (const [bankId, value] of Object.entries(plainObject(raw.bankHistoryResetAt))) {
		const cleanId = String(bankId || "").slice(0, 160);
		const stamp = timestampString(value);
		if (cleanId && stamp) bankHistoryResetAt[cleanId] = stamp;
	}
	return {
		resetAt: timestampString(raw.resetAt),
		bankResetAt,
		bankHistoryResetAt,
		syncedAt: timestampString(raw.syncedAt),
	};
}

function sanitizeBankPayload(input) {
	const raw = plainObject(input);
	const progress = {};
	for (const [questionId, value] of Object.entries(plainObject(raw.progress))) {
		const cleanId = String(questionId || "").slice(0, 180);
		if (cleanId) progress[cleanId] = sanitizeProgressEntry(value);
	}
	return {
		schemaVersion: SYNC_SCHEMA_VERSION,
		resetAt: timestampString(raw.resetAt),
		historyResetAt: timestampString(raw.historyResetAt),
		progress,
		daily: sanitizeDaily(raw.daily),
		history: sanitizeHistory(raw.history),
	};
}

function compareReset(left, right) {
	return timestamp(left.resetAt) - timestamp(right.resetAt);
}

function chooseByTime(left, right, leftTime, rightTime, onTie) {
	if (leftTime > rightTime) return left;
	if (rightTime > leftTime) return right;
	return onTie(left, right);
}

function mergeProgressEntry(leftInput, rightInput) {
	const left = sanitizeProgressEntry(leftInput);
	const right = sanitizeProgressEntry(rightInput);
	const leftAnswer = timestamp(left.answerAt || left.lastAt || left.updatedAt);
	const rightAnswer = timestamp(right.answerAt || right.lastAt || right.updatedAt);
	const answerSource = chooseByTime(left, right, leftAnswer, rightAnswer, (a, b) => {
		if (a.attempts !== b.attempts) return a.attempts > b.attempts ? a : b;
		if (a.correct !== b.correct) return a.correct > b.correct ? a : b;
		return (a.updatedAt || "") >= (b.updatedAt || "") ? a : b;
	});
	const leftStatus = timestamp(left.statusAt || left.answerAt || left.lastAt || left.updatedAt);
	const rightStatus = timestamp(right.statusAt || right.answerAt || right.lastAt || right.updatedAt);
	const statusSource = chooseByTime(left, right, leftStatus, rightStatus, (a, b) =>
		String(a.status) >= String(b.status) ? a : b,
	);
	const leftFavorite = timestamp(left.favoriteAt || left.updatedAt || left.lastAt);
	const rightFavorite = timestamp(right.favoriteAt || right.updatedAt || right.lastAt);
	const favoriteSource = chooseByTime(left, right, leftFavorite, rightFavorite, (a, b) =>
		a.favorite ? a : b,
	);
	const leftNote = timestamp(left.noteAt || left.updatedAt || left.lastAt);
	const rightNote = timestamp(right.noteAt || right.updatedAt || right.lastAt);
	const noteSource = chooseByTime(left, right, leftNote, rightNote, (a, b) => {
		if (a.note.length !== b.note.length) return a.note.length > b.note.length ? a : b;
		return a.note >= b.note ? a : b;
	});
	const modeSource =
		timestamp(left.updatedAt || left.lastAt) >= timestamp(right.updatedAt || right.lastAt)
			? left
			: right;
	return sanitizeProgressEntry({
		status: statusSource.status,
		attempts: answerSource.attempts,
		correct: answerSource.correct,
		wrong: answerSource.wrong,
		favorite: favoriteSource.favorite,
		note: noteSource.note,
		lastMode: modeSource.lastMode,
		lastAt: latestTimestamp(left.lastAt, right.lastAt),
		updatedAt: latestTimestamp(left.updatedAt, right.updatedAt),
		answerAt: latestTimestamp(left.answerAt, right.answerAt),
		statusAt: latestTimestamp(left.statusAt, right.statusAt),
		favoriteAt: latestTimestamp(left.favoriteAt, right.favoriteAt),
		noteAt: latestTimestamp(left.noteAt, right.noteAt),
	});
}

function mergeDaily(leftInput, rightInput) {
	const left = sanitizeDaily(leftInput);
	const right = sanitizeDaily(rightInput);
	const result = {};
	for (const day of new Set([...Object.keys(left), ...Object.keys(right)])) {
		const a = left[day] || { answered: 0, correct: 0 };
		const b = right[day] || { answered: 0, correct: 0 };
		const answered = Math.max(a.answered, b.answered);
		const correct = Math.min(answered, Math.max(a.correct, b.correct));
		if (answered || correct) result[day] = { answered, correct };
	}
	return result;
}

export function mergeBankPayload(localInput, remoteInput) {
	const local = sanitizeBankPayload(localInput);
	const remote = sanitizeBankPayload(remoteInput);
	const resetCompare = compareReset(local, remote);
	if (resetCompare !== 0) {
		const winner = resetCompare > 0 ? local : remote;
		const payload = clone(winner);
		return {
			payload,
			winner: resetCompare > 0 ? "local" : "remote",
			reason: "reset",
			changedLocal: stableJson(payload) !== stableJson(local),
			changedRemote: stableJson(payload) !== stableJson(remote),
		};
	}
	const localProgress = local.progress;
	const remoteProgress = remote.progress;
	const progress = {};
	for (const questionId of new Set([
		...Object.keys(localProgress),
		...Object.keys(remoteProgress),
	])) {
		progress[questionId] = mergeProgressEntry(
			localProgress[questionId],
			remoteProgress[questionId],
		);
	}
	const historyCompare = timestamp(local.historyResetAt) - timestamp(remote.historyResetAt);
	const historyWinner =
		historyCompare > 0 ? local : historyCompare < 0 ? remote : null;
	const payload = sanitizeBankPayload({
		schemaVersion: SYNC_SCHEMA_VERSION,
		resetAt: latestTimestamp(local.resetAt, remote.resetAt),
		historyResetAt: latestTimestamp(local.historyResetAt, remote.historyResetAt),
		progress,
		daily: historyWinner
			? clone(historyWinner.daily)
			: mergeDaily(local.daily, remote.daily),
		history: historyWinner
			? clone(historyWinner.history)
			: sanitizeHistory([...local.history, ...remote.history]),
	});
	const changedLocal = stableJson(payload) !== stableJson(local);
	const changedRemote = stableJson(payload) !== stableJson(remote);
	return {
		payload,
		winner: changedLocal ? "remote" : "local",
		reason: "merge",
		changedLocal,
		changedRemote,
	};
}

function bankIdsFromSlice(sliceInput) {
	const slice = plainObject(sliceInput);
	const ids = new Set(Object.keys(sanitizeCloudMeta(slice.cloudMeta).bankResetAt));
	for (const key of Object.keys(plainObject(slice.progress))) {
		const split = key.indexOf("::");
		if (split > 0) ids.add(key.slice(0, split));
	}
	for (const day of Object.values(plainObject(slice.daily))) {
		for (const bankId of Object.keys(plainObject(day))) ids.add(bankId);
	}
	for (const item of Array.isArray(slice.history) ? slice.history : []) {
		if (item?.bankId) ids.add(String(item.bankId));
	}
	return [...ids].filter(Boolean);
}

function extractFromSlice(sliceInput, bankId) {
	const slice = plainObject(sliceInput);
	const progress = {};
	const prefix = `${bankId}::`;
	for (const [key, entry] of Object.entries(plainObject(slice.progress))) {
		if (key.startsWith(prefix)) progress[key.slice(prefix.length)] = entry;
	}
	const daily = {};
	for (const [day, banks] of Object.entries(plainObject(slice.daily))) {
		const row = plainObject(banks)[bankId];
		if (row) daily[day] = row;
	}
	const history = (Array.isArray(slice.history) ? slice.history : []).filter(
		(item) => String(item?.bankId || "") === bankId,
	);
	const meta = sanitizeCloudMeta(slice.cloudMeta);
	return sanitizeBankPayload({
		resetAt: meta.bankResetAt[bankId] || "",
		historyResetAt: meta.bankHistoryResetAt[bankId] || "",
		progress,
		daily,
		history,
	});
}

function applyToSlice(slice, bankId, payloadInput) {
	const payload = sanitizeBankPayload(payloadInput);
	const prefix = `${bankId}::`;
	for (const key of Object.keys(slice.progress)) {
		if (key.startsWith(prefix)) delete slice.progress[key];
	}
	for (const [questionId, entry] of Object.entries(payload.progress)) {
		slice.progress[`${bankId}::${questionId}`] = entry;
	}
	for (const day of Object.keys(slice.daily)) {
		if (slice.daily[day]) delete slice.daily[day][bankId];
		if (slice.daily[day] && !Object.keys(slice.daily[day]).length) delete slice.daily[day];
	}
	for (const [day, row] of Object.entries(payload.daily)) {
		slice.daily[day] ||= {};
		slice.daily[day][bankId] = { ...row };
	}
	slice.history = slice.history.filter((item) => String(item?.bankId || "") !== bankId);
	slice.history.push(...payload.history);
	slice.history = sanitizeHistory(slice.history);
	slice.cloudMeta.bankResetAt[bankId] = payload.resetAt;
	slice.cloudMeta.bankHistoryResetAt[bankId] = payload.historyResetAt;
}

export function captureProgressSlice(stateInput) {
	const state = plainObject(stateInput);
	const progress = {};
	for (const [key, value] of Object.entries(plainObject(state.progress))) {
		progress[key] = sanitizeProgressEntry(value);
	}
	const daily = {};
	for (const [day, banks] of Object.entries(plainObject(state.daily))) {
		const cleanBanks = {};
		for (const [bankId, row] of Object.entries(plainObject(banks))) {
			const clean = sanitizeDaily({ "2000-01-01": row })["2000-01-01"];
			if (clean) cleanBanks[bankId] = clean;
		}
		if (Object.keys(cleanBanks).length) daily[day] = cleanBanks;
	}
	return {
		progress,
		daily,
		history: sanitizeHistory(state.history),
		examDrafts: clone(plainObject(state.examDrafts)),
		cloudMeta: sanitizeCloudMeta(state.cloudMeta),
	};
}

export function applyProgressSlice(state, sliceInput) {
	const slice = clone(sliceInput);
	state.progress = plainObject(slice.progress);
	state.daily = plainObject(slice.daily);
	state.history = sanitizeHistory(slice.history);
	if (slice.examDrafts !== undefined) state.examDrafts = plainObject(slice.examDrafts);
	state.cloudMeta = sanitizeCloudMeta(slice.cloudMeta);
	return state;
}

export function extractBankPayload(stateInput, bankId) {
	const state = plainObject(stateInput);
	return extractFromSlice(state, bankId);
}

export function applyBankPayload(state, bankId, payloadInput) {
	const slice = captureProgressSlice(state);
	applyToSlice(slice, bankId, payloadInput);
	applyProgressSlice(state, slice);
	return state;
}

export function mergeProgressSlices(localInput, remoteInput) {
	const local = captureProgressSlice(localInput);
	const remote = captureProgressSlice(remoteInput);
	const ids = new Set([...bankIdsFromSlice(local), ...bankIdsFromSlice(remote)]);
	const result = {
		progress: {},
		daily: {},
		history: [],
		examDrafts: {},
		cloudMeta: {
			resetAt: latestTimestamp(local.cloudMeta.resetAt, remote.cloudMeta.resetAt),
			bankResetAt: {},
			bankHistoryResetAt: {},
			syncedAt: latestTimestamp(local.cloudMeta.syncedAt, remote.cloudMeta.syncedAt),
		},
	};
	const mergedBanks = {};
	let changedLocal = false;
	let changedRemote = false;
	let resetWins = 0;
	for (const bankId of ids) {
		const merged = mergeBankPayload(
			extractFromSlice(local, bankId),
			extractFromSlice(remote, bankId),
		);
		applyToSlice(result, bankId, merged.payload);
		mergedBanks[bankId] = {
			winner: merged.winner,
			reason: merged.reason,
			changedLocal: merged.changedLocal,
			changedRemote: merged.changedRemote,
		};
		changedLocal ||= merged.changedLocal;
		changedRemote ||= merged.changedRemote;
		if (merged.reason === "reset") resetWins += 1;
	}
	for (const drafts of [local.examDrafts, remote.examDrafts]) {
		for (const [examId, draft] of Object.entries(drafts)) {
			const current = result.examDrafts[examId];
			if (!current || timestamp(draft?.startedAt) > timestamp(current?.startedAt)) {
				result.examDrafts[examId] = clone(draft);
			}
		}
	}
	result.cloudMeta.resetAt = latestTimestamp(
		...Object.values(result.cloudMeta.bankResetAt),
		local.cloudMeta.resetAt,
		remote.cloudMeta.resetAt,
	);
	return {
		slice: result,
		winner: changedLocal ? "remote" : "local",
		reason: resetWins ? "reset" : "merge",
		changedLocal,
		changedRemote,
		mergedBanks,
	};
}

export function markProgressReset(state, bankIds, at = new Date().toISOString()) {
	const stamp = timestampString(at) || new Date().toISOString();
	state.cloudMeta ||= sanitizeCloudMeta({});
	state.cloudMeta.bankResetAt ||= {};
	for (const bankId of bankIds || state.banks?.map((bank) => bank.id) || []) {
		if (bankId) state.cloudMeta.bankResetAt[String(bankId)] = stamp;
	}
	state.cloudMeta.resetAt = stamp;
	return state;
}

export function markHistoryReset(state, bankIds, at = new Date().toISOString()) {
	const stamp = timestampString(at) || new Date().toISOString();
	state.cloudMeta ||= sanitizeCloudMeta({});
	state.cloudMeta.bankHistoryResetAt ||= {};
	for (const bankId of bankIds || state.banks?.map((bank) => bank.id) || []) {
		if (bankId) state.cloudMeta.bankHistoryResetAt[String(bankId)] = stamp;
	}
	return state;
}

export function payloadProgressCount(payloadInput) {
	const payload = sanitizeBankPayload(payloadInput);
	return Object.values(payload.progress).filter(
		(entry) =>
			entry.attempts > 0 ||
			entry.status ||
			entry.favorite ||
			entry.note,
	).length;
}

export function progressMetrics(stateInput) {
	const state = plainObject(stateInput);
	const progress = Object.values(plainObject(state.progress)).map(sanitizeProgressEntry);
	let attempts = 0;
	let correct = 0;
	let wrong = 0;
	let mastered = 0;
	let review = 0;
	let favorites = 0;
	let notes = 0;
	let covered = 0;
	let latestAt = "";
	for (const entry of progress) {
		attempts += entry.attempts;
		correct += Math.min(entry.correct, entry.attempts);
		wrong += Math.min(entry.wrong, entry.attempts);
		if (entry.status === "correct") mastered += 1;
		if (entry.status === "wrong" || entry.status === "review") review += 1;
		if (entry.favorite) favorites += 1;
		if (entry.note) notes += 1;
		if (entry.attempts > 0 || entry.status || entry.favorite || entry.note) covered += 1;
		latestAt = latestTimestamp(latestAt, entry.updatedAt, entry.lastAt);
	}
	const history = Array.isArray(state.history) ? state.history : [];
	const exams = history.filter((item) => item?.type === "exam").length;
	for (const item of history) latestAt = latestTimestamp(latestAt, item?.createdAt);
	return {
		covered,
		attempts,
		correct,
		wrong,
		mastered,
		review,
		favorites,
		notes,
		exams,
		latestAt,
	};
}

export function friendlyAuthError(error) {
	const text = String(error?.message || error || "").trim();
	if (/Invalid login credentials/i.test(text)) return "邮箱或密码不正确。";
	if (/Email not confirmed/i.test(text)) return "请先到邮箱点击确认链接，再回来登录。";
	if (/already registered|user already exists/i.test(text)) return "这个邮箱已经注册，请直接登录。";
	if (/rate limit|too many/i.test(text)) return "操作太频繁，请稍后再试。";
	if (/at least 6|password/i.test(text)) return "密码至少 6 位。";
	if (/valid email/i.test(text)) return "邮箱格式看起来不对。";
	if (/Failed to fetch|NetworkError|Load failed|fetch/i.test(text)) {
		return "暂时连不上云端，本机学习记录已保留。";
	}
	if (/relation .* does not exist|Could not find the table|schema cache/i.test(text)) {
		return "云端同步表尚未建立，请先在 Supabase 执行最新迁移；本机记录已保留。";
	}
	return text || "操作失败，请稍后重试。";
}
