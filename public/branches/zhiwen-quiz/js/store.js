import { normalizeBank } from "./parser.js";

const DB_NAME = "zhiwen-quiz-studio";
const DB_VERSION = 1;
const KV_STORE = "kv";
const STATE_KEY = "app-state";
const LOCAL_KEY = "zhiwen-quiz-state-v1";
const SNAPSHOT_PREFIX = "snapshot:";
const SNAPSHOT_LOCAL_PREFIX = "zhiwen-quiz-snapshot:";
const SEED_FETCH_TIMEOUT_MS = 12_000;

export const SEED_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const RETIRED_SEED_BANK_IDS = ["military-topography"];
const RETIRED_SEED_ID_SET = new Set(RETIRED_SEED_BANK_IDS);

function cloneValue(value) {
	return typeof structuredClone === "function"
		? structuredClone(value)
		: JSON.parse(JSON.stringify(value));
}

export const DEFAULT_SETTINGS = {
	theme: "cinnabar",
	background: "mountain",
	customBackground: "",
	font: "serif",
	fontSize: 25,
	lineHeight: 1.9,
	density: "comfortable",
	motion: true,
	autoNext: false,
	shuffleOptions: false,
	manualWritten: false,
	leftCollapsed: false,
	keyHints: true,
};

export function createDefaultState() {
	return {
		version: 1,
		activeBankId: "",
		banks: [],
		progress: {},
		daily: {},
		history: [],
		examDrafts: {},
		deletedSeedBanks: {},
		cloudMeta: {
			resetAt: "",
			bankResetAt: {},
			bankHistoryResetAt: {},
			syncedAt: "",
		},
		settings: { ...DEFAULT_SETTINGS },
		seedVersion: 0,
		seedCheckedAt: 0,
	};
}

function openDb() {
	return new Promise((resolve, reject) => {
		if (!globalThis.indexedDB) {
			reject(new Error("IndexedDB unavailable"));
			return;
		}
		const request = indexedDB.open(DB_NAME, DB_VERSION);
		request.onupgradeneeded = () => {
			const db = request.result;
			if (!db.objectStoreNames.contains(KV_STORE)) db.createObjectStore(KV_STORE);
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error || new Error("IndexedDB open failed"));
	});
}

async function idbGet(key) {
	const db = await openDb();
	return new Promise((resolve, reject) => {
		const tx = db.transaction(KV_STORE, "readonly");
		const request = tx.objectStore(KV_STORE).get(key);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
		tx.oncomplete = () => db.close();
		tx.onerror = () => {
			db.close();
			reject(tx.error);
		};
	});
}

async function idbPut(key, value) {
	const db = await openDb();
	return new Promise((resolve, reject) => {
		const tx = db.transaction(KV_STORE, "readwrite");
		tx.objectStore(KV_STORE).put(value, key);
		tx.oncomplete = () => {
			db.close();
			resolve();
		};
		tx.onerror = () => {
			const error = tx.error;
			db.close();
			reject(error);
		};
		tx.onabort = () => {
			const error = tx.error || new Error("IndexedDB transaction aborted");
			db.close();
			reject(error);
		};
	});
}

function readLocalState() {
	try {
		const raw = localStorage.getItem(LOCAL_KEY);
		return raw ? JSON.parse(raw) : null;
	} catch {
		return null;
	}
}

function writeLocalState(state) {
	try {
		const serialized = JSON.stringify(state);
		if (serialized.length <= 4_200_000) {
			localStorage.setItem(LOCAL_KEY, serialized);
			return true;
		}
	} catch {
		/* The primary store remains IndexedDB. */
	}
	return false;
}

function isRetiredSeedBank(bank) {
	if (!bank) return false;
	const builtIn = Boolean(bank.builtIn || bank.sourceMeta?.type === "builtin");
	if (!builtIn) return false;
	const id = String(bank.id || "");
	const seedFile = String(bank.sourceMeta?.seedFile || "");
	return RETIRED_SEED_ID_SET.has(id) || /military-topography\.json$/i.test(seedFile);
}

export function retireObsoleteSeedBanks(state) {
	if (!state || typeof state !== "object") return false;
	let changed = false;
	const retiredBanks = Array.isArray(state.banks) ? state.banks.filter(isRetiredSeedBank) : [];
	const retiredIds = new Set(retiredBanks.map((bank) => bank.id));

	if (retiredBanks.length) {
		state.banks = state.banks.filter((bank) => !retiredIds.has(bank.id));
		changed = true;
	}

	if (state.deletedSeedBanks && typeof state.deletedSeedBanks === "object") {
		for (const [key, entry] of Object.entries(state.deletedSeedBanks)) {
			const id = String(entry?.id || key || "");
			const seedFile = String(entry?.seedFile || "");
			if (
				retiredIds.has(id) ||
				RETIRED_SEED_ID_SET.has(id) ||
				/military-topography\.json$/i.test(seedFile)
			) {
				delete state.deletedSeedBanks[key];
				changed = true;
			}
		}
	}

	if (!retiredIds.size) return changed;

	for (const id of retiredIds) {
		for (const key of Object.keys(state.progress || {})) {
			if (key.startsWith(`${id}::`)) delete state.progress[key];
		}
		for (const day of Object.values(state.daily || {})) {
			if (!day || typeof day !== "object") continue;
			for (const key of Object.keys(day)) {
				if (key === id || key.startsWith(`${id}::`)) delete day[key];
			}
		}
		for (const draftId of Object.keys(state.examDrafts || {})) {
			if (state.examDrafts[draftId]?.bankId === id) delete state.examDrafts[draftId];
		}
		if (Array.isArray(state.history)) {
			const next = state.history.filter((item) => item?.bankId !== id);
			if (next.length !== state.history.length) {
				state.history = next;
				changed = true;
			}
		}
		if (state.cloudMeta?.bankResetAt) delete state.cloudMeta.bankResetAt[id];
		if (state.cloudMeta?.bankHistoryResetAt) delete state.cloudMeta.bankHistoryResetAt[id];
	}

	if (!state.activeBankId || retiredIds.has(state.activeBankId)) {
		state.activeBankId = state.banks[0]?.id || "";
		changed = true;
	}
	return changed;
}

function migrateState(input) {
	const defaults = createDefaultState();
	const state = input && typeof input === "object" ? input : {};
	const legacyDeleted = Boolean(state.deletedBanks && typeof state.deletedBanks === "object");
	const deletedSeedBanks =
		state.deletedSeedBanks && typeof state.deletedSeedBanks === "object"
			? { ...state.deletedSeedBanks }
			: {};
	if (state.deletedBanks && typeof state.deletedBanks === "object") {
		for (const [id, entry] of Object.entries(state.deletedBanks)) {
			const bank = entry?.bank;
			const isSeed = Boolean(
				entry?.builtIn || bank?.builtIn || bank?.sourceMeta?.type === "builtin",
			);
			if (!isSeed || deletedSeedBanks[id]) continue;
			deletedSeedBanks[id] = {
				id: bank?.id || id,
				name: bank?.name || id,
				seedFile: bank?.sourceMeta?.seedFile || "",
				deletedAt: entry?.deletedAt || "",
			};
		}
	}
	const { deletedBanks: _legacyDeletedBanks, ...stateRest } = state;
	const merged = {
		...defaults,
		...stateRest,
		settings: { ...DEFAULT_SETTINGS, ...(state.settings || {}) },
		progress: state.progress && typeof state.progress === "object" ? state.progress : {},
		daily: state.daily && typeof state.daily === "object" ? state.daily : {},
		history: Array.isArray(state.history) ? state.history.slice(0, 200) : [],
		examDrafts:
			state.examDrafts && typeof state.examDrafts === "object" ? state.examDrafts : {},
		deletedSeedBanks,
		cloudMeta:
			state.cloudMeta && typeof state.cloudMeta === "object"
				? {
						resetAt: String(state.cloudMeta.resetAt || ""),
						bankResetAt:
							state.cloudMeta.bankResetAt && typeof state.cloudMeta.bankResetAt === "object"
								? state.cloudMeta.bankResetAt
								: {},
						bankHistoryResetAt:
							state.cloudMeta.bankHistoryResetAt &&
							typeof state.cloudMeta.bankHistoryResetAt === "object"
								? state.cloudMeta.bankHistoryResetAt
								: {},
						syncedAt: String(state.cloudMeta.syncedAt || ""),
					}
				: defaults.cloudMeta,
		banks: Array.isArray(state.banks)
			? state.banks.map((bank) => normalizeBank(bank, { id: bank.id }))
			: [],
		seedCheckedAt: Number(state.seedCheckedAt) || 0,
	};

	if (!merged.activeBankId && merged.banks[0]) merged.activeBankId = merged.banks[0].id;
	if (
		merged.activeBankId &&
		!merged.banks.some((bank) => bank.id === merged.activeBankId) &&
		merged.banks[0]
	) {
		merged.activeBankId = merged.banks[0].id;
	}
	const retiredChanged = retireObsoleteSeedBanks(merged);
	return {
		state: merged,
		migrated: legacyDeleted || retiredChanged,
	};
}

export async function loadState() {
	let stored = null;
	let storage = "indexeddb";
	let localBackup = null;
	try {
		stored = await idbGet(STATE_KEY);
		localBackup = readLocalState();
		const storedBanks = Array.isArray(stored?.banks) ? stored.banks.length : 0;
		const localBanks = Array.isArray(localBackup?.banks) ? localBackup.banks.length : 0;
		if (!stored || (storedBanks === 0 && localBanks > 0)) {
			if (localBackup) {
				stored = localBackup;
				storage = "localstorage";
			}
		}
	} catch {
		storage = "localstorage";
		stored = readLocalState();
	}
	const migrated = migrateState(stored);
	return {
		state: migrated.state,
		storage,
		hadStoredState: Boolean(stored),
		migrated: Boolean(stored && migrated.migrated),
	};
}

let saveChain = Promise.resolve();
let lastWriteAt = 0;

export function persistState(state) {
	const snapshot = cloneValue(state);
	const localOk = writeLocalState(snapshot);
	saveChain = saveChain
		.catch(() => {})
		.then(async () => {
			try {
				await idbPut(STATE_KEY, snapshot);
				lastWriteAt = Date.now();
				return { ok: true, backend: "indexeddb", localBackup: localOk };
			} catch {
				lastWriteAt = Date.now();
				return { ok: localOk, backend: "localstorage", localBackup: localOk };
			}
		});
	return saveChain;
}

export async function clearStoredState() {
	try {
		await idbPut(STATE_KEY, createDefaultState());
	} catch {
		/* ignore */
	}
	try {
		for (let index = localStorage.length - 1; index >= 0; index -= 1) {
			const key = localStorage.key(index) || "";
			if (
				key === LOCAL_KEY ||
				key === "zhiwen-quiz-progress-owner-v1" ||
				key.startsWith("zhiwen-progress:") ||
				key.startsWith(SNAPSHOT_LOCAL_PREFIX)
			) {
				localStorage.removeItem(key);
			}
		}
	} catch {
		/* ignore */
	}
}

export async function loadSnapshot(key) {
	const normalized = String(key || "").trim();
	if (!normalized) return null;
	try {
		const stored = await idbGet(`${SNAPSHOT_PREFIX}${normalized}`);
		if (stored !== undefined && stored !== null) return stored;
	} catch {
		/* Fall through to localStorage snapshot. */
	}
	try {
		const raw = localStorage.getItem(`${SNAPSHOT_LOCAL_PREFIX}${normalized}`);
		return raw ? JSON.parse(raw) : null;
	} catch {
		return null;
	}
}

export async function saveSnapshot(key, value) {
	const normalized = String(key || "").trim();
	if (!normalized) return false;
	const snapshot =
		typeof structuredClone === "function"
			? structuredClone(value)
			: JSON.parse(JSON.stringify(value));
	let saved = false;
	try {
		await idbPut(`${SNAPSHOT_PREFIX}${normalized}`, snapshot);
		saved = true;
	} catch {
		/* Fall through to localStorage snapshot. */
	}
	try {
		const serialized = JSON.stringify(snapshot);
		if (serialized.length <= 2_000_000) {
			localStorage.setItem(`${SNAPSHOT_LOCAL_PREFIX}${normalized}`, serialized);
			saved = true;
		} else {
			localStorage.removeItem(`${SNAPSHOT_LOCAL_PREFIX}${normalized}`);
		}
	} catch {
		/* IndexedDB remains the authoritative snapshot store when available. */
	}
	return saved;
}

export function progressKey(bankId, questionId) {
	return `${bankId}::${questionId}`;
}

export function getProgress(state, bankId, questionId) {
	return (
		state.progress[progressKey(bankId, questionId)] || {
			status: "",
			attempts: 0,
			correct: 0,
			wrong: 0,
			favorite: false,
			note: "",
			lastAt: "",
		}
	);
}

export function updateProgress(state, bankId, questionId, patch) {
	const key = progressKey(bankId, questionId);
	const previous = getProgress(state, bankId, questionId);
	state.progress[key] = {
		...previous,
		...patch,
		updatedAt: new Date().toISOString(),
	};
	return state.progress[key];
}

function mergeSeedQuestionMetadata(existing, incoming, previousVersion) {
	const merged = { ...existing };
	// v3 only restores missing rubrics. Preserve local corrections and deleted questions.
	if (incoming.keywords && !existing.keywords && existing.type === incoming.type &&
		existing.stem === incoming.stem && existing.answerText === incoming.answerText) {
		merged.keywords = cloneValue(incoming.keywords);
	}
	if (previousVersion >= 2) return merged;
	for (const key of [
		"category",
		"categoryNo",
		"sources",
		"origin",
		"examRefs",
		"tags",
	]) {
		if (incoming[key] !== undefined) {
			merged[key] = cloneValue(incoming[key]);
		}
	}
	return merged;
}

export function shouldCheckSeedBanks(state, now = Date.now()) {
	if (!state?.banks?.length) return true;
	const checkedAt = Number(state.seedCheckedAt) || 0;
	return !checkedAt || now < checkedAt || now - checkedAt >= SEED_CHECK_INTERVAL_MS;
}

export async function ensureSeedBanks(
	state,
	manifestUrl = "./data/banks-index.json",
	options = {},
) {
	let changed = false;
	const requestedTimeout = Number(options.timeoutMs ?? SEED_FETCH_TIMEOUT_MS);
	const timeoutMs = Number.isFinite(requestedTimeout)
		? Math.max(0, requestedTimeout)
		: SEED_FETCH_TIMEOUT_MS;
	const abortController =
		timeoutMs > 0 && typeof AbortController !== "undefined" ? new AbortController() : null;
	const timeoutId = abortController
		? setTimeout(() => abortController.abort(), timeoutMs)
		: 0;
	const requestInit = {
		cache: "no-cache",
		...(abortController ? { signal: abortController.signal } : {}),
	};
	try {
		const response = await fetch(manifestUrl, requestInit);
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const manifest = await response.json();
		const version = Number(manifest.version) || 1;
		const entries = Array.isArray(manifest.banks) ? manifest.banks : [];
		if (retireObsoleteSeedBanks(state)) changed = true;
		for (const entry of entries) {
			const fileUrl = new URL(entry.file, new URL(manifestUrl, location.href)).href;
			const deletedSeed = Object.values(state.deletedSeedBanks || {}).find(
				(item) => item?.id === entry.id || item?.seedFile === entry.file,
			);
			if (deletedSeed) continue;
			const existing = state.banks.find(
				(bank) => bank.id === entry.id || bank.sourceMeta?.seedFile === entry.file,
			);
			const seeded =
				existing &&
				(existing.builtIn ||
					existing.sourceMeta?.type === "builtin" ||
					existing.sourceMeta?.seedFile === entry.file);
			if (existing && !seeded) continue;
			if (
				existing &&
				Number(existing.sourceMeta?.seedVersion) >= version
			) {
				continue;
			}
			const rawResponse = await fetch(fileUrl, requestInit);
			if (!rawResponse.ok) throw new Error(`题库文件载入失败：HTTP ${rawResponse.status}`);
			const raw = await rawResponse.json();
			const rawId = raw.id || `seed-${entry.file.replace(/\W+/g, "-")}`;
			if (!existing && state.banks.some((bank) => bank.id === rawId)) continue;
			const incoming = normalizeBank(raw, { id: rawId });
			incoming.builtIn = true;
			incoming.sourceMeta = {
				...(incoming.sourceMeta || {}),
				type: "builtin",
				seedFile: entry.file,
				seedVersion: version,
			};
			if (existing) {
				const incomingById = new Map(
					incoming.questions.map((question) => [question.id, question]),
				);
				const questions = existing.questions.map((question) => {
					const fresh = incomingById.get(question.id);
					if (!fresh) return question;
					incomingById.delete(question.id);
					return mergeSeedQuestionMetadata(question, fresh, existing.sourceMeta?.seedVersion);
				});
				if (!(existing.sourceMeta?.seedVersion >= 2)) questions.push(...incomingById.values());
				const updated = {
					...existing,
					builtIn: true,
					icon: existing.icon || incoming.icon,
					color: existing.color || incoming.color,
					questions,
					sourceMeta: {
						...(existing.sourceMeta || {}),
						...incoming.sourceMeta,
					},
				};
				state.banks[state.banks.indexOf(existing)] = updated;
			} else {
				state.banks.push(incoming);
			}
			changed = true;
		}
		if ((state.seedVersion || 0) < version) {
			state.seedVersion = version;
			changed = true;
		}
		if (!state.activeBankId || !state.banks.some((bank) => bank.id === state.activeBankId)) {
			state.activeBankId = state.banks[0]?.id || "";
			changed = true;
		}
		state.seedCheckedAt = Date.now();
	} catch (error) {
		if (!state.banks.length) {
			if (error?.name === "AbortError") {
				throw new Error("内置题库载入超时，请检查网络后重试。");
			}
			throw error;
		}
		console.warn("[知问] 内置题库同步失败，继续使用本地副本：", error);
	} finally {
		if (timeoutId) clearTimeout(timeoutId);
	}
	return changed;
}

export async function restoreSeedBank(
	state,
	bankId,
	manifestUrl = "./data/banks-index.json",
	options = {},
) {
	const deleted = state.deletedSeedBanks?.[bankId];
	if (!deleted) throw new Error("未找到已删除的内置题库记录。");
	const targetId = deleted.id || bankId;
	const existing = state.banks.find((bank) => bank.id === targetId);
	if (existing) {
		delete state.deletedSeedBanks[bankId];
		return existing;
	}
	const backup = { ...deleted };
	delete state.deletedSeedBanks[bankId];
	try {
		await ensureSeedBanks(state, manifestUrl, options);
		const restored = state.banks.find((bank) => bank.id === targetId);
		if (!restored) throw new Error("未找到可恢复的内置题库文件。");
		return restored;
	} catch (error) {
		state.deletedSeedBanks[bankId] = backup;
		throw error;
	}
}

export function activeBank(state) {
	return state.banks.find((bank) => bank.id === state.activeBankId) || state.banks[0] || null;
}

export function bankStats(bank, state) {
	const result = {
		total: bank?.questions?.length || 0,
		mastered: 0,
		wrong: 0,
		review: 0,
		favorite: 0,
		attempts: 0,
		correct: 0,
		accuracy: null,
	};
	if (!bank) return result;
	for (const question of bank.questions) {
		const progress = getProgress(state, bank.id, question.id);
		if (progress.status === "correct") result.mastered += 1;
		else if (progress.status === "wrong") result.wrong += 1;
		else if (progress.status === "review") result.review += 1;
		if (progress.favorite) result.favorite += 1;
		result.attempts += Number(progress.attempts) || 0;
		result.correct += Number(progress.correct) || 0;
	}
	result.accuracy = result.attempts ? Math.round((result.correct / result.attempts) * 100) : null;
	return result;
}

export function todayStats(state, bankId = "") {
	const today = new Date();
	const dayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
	const day = state.daily?.[dayKey] || {};
	const keys = Object.keys(day).filter((key) => !bankId || key === bankId || key.startsWith(`${bankId}::`));
	const result = { answered: 0, correct: 0, wrong: 0, accuracy: null };
	for (const key of keys) {
		result.answered += Number(day[key]?.answered) || 0;
		result.correct += Number(day[key]?.correct) || 0;
	}
	result.wrong = Math.max(0, result.answered - result.correct);
	result.accuracy = result.answered
		? Math.round((result.correct / result.answered) * 100)
		: null;
	return result;
}

export function addHistory(state, record) {
	state.history.unshift({
		id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
		createdAt: new Date().toISOString(),
		...record,
	});
	state.history = state.history.slice(0, 200);
}
