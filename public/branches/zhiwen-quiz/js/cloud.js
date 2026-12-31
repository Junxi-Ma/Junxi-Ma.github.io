import { getSupabase, isConfigured } from "../../../assets/js/supabase.js";
import {
	SYNC_SCHEMA_VERSION,
	SYNC_TABLE,
	applyBankPayload,
	applyProgressSlice,
	captureProgressSlice,
	extractBankPayload,
	friendlyAuthError,
	mergeBankPayload,
	mergeProgressSlices,
	payloadProgressCount,
} from "./sync-core.js";
import { loadSnapshot as defaultLoadSnapshot, saveSnapshot as defaultSaveSnapshot } from "./store.js";

const OWNER_KEY = "zhiwen-quiz-progress-owner-v1";
const GUEST_SNAPSHOT = "zhiwen-progress:guest";
const accountSnapshotKey = (userId) => `zhiwen-progress:account:${userId}`;
export const AUTO_SYNC_INTERVAL_MS = 3 * 60 * 1000;

function emptySlice() {
	return captureProgressSlice({});
}

function isoOrEmpty(value) {
	const parsed = Date.parse(String(value || ""));
	return Number.isFinite(parsed) ? String(value) : "";
}

export function createCloudController(options = {}) {
	const getState = options.getState;
	if (typeof getState !== "function") throw new Error("createCloudController requires getState()");
	const persistLocal = options.persistLocal || (async () => {});
	const onChange = options.onChange || (() => {});
	const notify = options.notify || (() => {});
	const configuredFlag = options.configured;
	const supabaseProvider = options.supabaseProvider || getSupabase;
	const snapshotStore = options.snapshotStore || {
		load: defaultLoadSnapshot,
		save: defaultSaveSnapshot,
	};
	const storage = options.storage || globalThis.localStorage;
	const auth = options.auth || null;
	const autoSyncIntervalMs = Math.max(
		50,
		Number(options.autoSyncIntervalMs) || AUTO_SYNC_INTERVAL_MS,
	);

	const runtime = {
		configured: configuredFlag === undefined ? isConfigured() : Boolean(configuredFlag),
		sb: null,
		user: null,
		activeFor: "",
		activeForOwner: "",
		syncing: false,
		needsSync: false,
		lastSyncAt: 0,
		lastAttemptAt: 0,
		lastError: "",
		lastOutcome: null,
		syncPromise: null,
		activationPromise: null,
		activatingFor: "",
		deactivationPromise: null,
		syncTimer: 0,
		intervalTimer: 0,
		initialized: false,
	};

	const getOwner = () => {
		try {
			return String(storage?.getItem(OWNER_KEY) || "");
		} catch {
			return "";
		}
	};
	const setOwner = (owner) => {
		try {
			if (owner) storage?.setItem(OWNER_KEY, String(owner));
			else storage?.removeItem(OWNER_KEY);
		} catch {
			/* Owner hint is best effort; snapshots still isolate progress. */
		}
	};
	const emit = (event = {}) => {
		onChange({
			...event,
			status: controller.getStatus(),
		});
	};
	const clearTimers = () => {
		if (runtime.syncTimer) globalThis.clearTimeout?.(runtime.syncTimer);
		runtime.syncTimer = 0;
	};
	const snapshotSave = async (key, slice) => {
		try {
			await snapshotStore.save(key, slice);
		} catch {
			/* Cloud sync remains available even if an offline cache write fails. */
		}
	};
	const snapshotLoad = async (key) => {
		try {
			return await snapshotStore.load(key);
		} catch {
			return null;
		}
	};
	async function saveCurrentOwnerSnapshot() {
		const owner = runtime.activeFor || getOwner();
		if (!owner) {
			await snapshotSave(GUEST_SNAPSHOT, captureProgressSlice(getState()));
			return;
		}
		await snapshotSave(accountSnapshotKey(owner), captureProgressSlice(getState()));
	}

	async function activateUser(user, { reason = "login", initial = false } = {}) {
		if (!user?.id) return { ok: false, reason: "missing-user" };
		if (
			runtime.user?.id === user.id &&
			runtime.activeFor === user.id &&
			!runtime.activationPromise
		) {
			emit({ reason: "already-active", applied: false });
			return { ok: true, already: true };
		}
		if (runtime.activatingFor === user.id && runtime.activationPromise) {
			return runtime.activationPromise;
		}
		runtime.activatingFor = user.id;
		runtime.activationPromise = (async () => {
			const state = getState();
			const owner = getOwner();
			const activeOwner = runtime.activeFor || (runtime.user && owner === runtime.user.id ? owner : "");
			const previousOwner = activeOwner || owner;
			const previousSlice = captureProgressSlice(state);
			if (previousOwner && previousOwner !== user.id) {
				await snapshotSave(accountSnapshotKey(previousOwner), previousSlice);
			} else if (!previousOwner) {
				await snapshotSave(GUEST_SNAPSHOT, previousSlice);
			}

			const cached = await snapshotLoad(accountSnapshotKey(user.id));
			let candidate;
			if (owner === user.id) {
				candidate = cached
					? mergeProgressSlices(previousSlice, cached).slice
					: previousSlice;
			} else if (!owner) {
				const fromGuest = previousSlice;
				candidate = cached
					? mergeProgressSlices(cached, fromGuest).slice
					: fromGuest;
			} else {
				candidate = cached ? captureProgressSlice(cached) : emptySlice();
			}

			runtime.user = user;
			applyProgressSlice(state, candidate);
			setOwner(user.id);
			runtime.activeForOwner = owner;
			await snapshotSave(accountSnapshotKey(user.id), captureProgressSlice(state));
			await persistLocal();
			emit({ reason, applied: true });
			const result = await runCloudSync({
				reason: initial ? "initial" : reason,
				wait: true,
				force: true,
			});
			runtime.activeFor = user.id;
			emit({ reason: "activated", applied: true });
			return result;
		})().finally(() => {
			if (runtime.activatingFor === user.id) {
				runtime.activatingFor = "";
				runtime.activationPromise = null;
			}
		});
		return runtime.activationPromise;
	}

	async function deactivate({ announce = false } = {}) {
		if (runtime.deactivationPromise) return runtime.deactivationPromise;
		runtime.deactivationPromise = (async () => {
			clearTimers();
			const owner = runtime.activeFor || runtime.user?.id || getOwner();
			if (owner) await snapshotSave(accountSnapshotKey(owner), captureProgressSlice(getState()));
			runtime.user = null;
			runtime.activeFor = "";
			runtime.activeForOwner = "";
			runtime.lastError = "";
			runtime.lastSyncAt = 0;
			runtime.lastAttemptAt = 0;
			runtime.lastOutcome = null;
			runtime.needsSync = false;
			const guest = await snapshotLoad(GUEST_SNAPSHOT);
			applyProgressSlice(getState(), guest || emptySlice());
			setOwner("");
			await persistLocal();
			emit({ reason: "signed-out", applied: true });
			if (announce) notify("已退出登录，本机保留游客进度。", "ok");
			return { ok: true };
		})().finally(() => {
			runtime.deactivationPromise = null;
		});
		return runtime.deactivationPromise;
	}

	async function runCloudSync({ reason = "auto", wait = false, force = false } = {}) {
		if (!runtime.configured || !runtime.sb || !runtime.user?.id) {
			return { ok: false, reason: "signed-out" };
		}
		if (runtime.syncPromise) {
			runtime.needsSync = true;
			if (!wait) return { ok: false, reason: "busy" };
			try {
				await runtime.syncPromise;
			} catch {
				/* Retry once below. */
			}
			return runCloudSync({ reason, wait: false, force });
		}
		if (!force && syncDueIn() > 0) {
			runtime.needsSync = true;
			return { ok: false, reason: "throttled" };
		}
		clearTimers();
		runtime.lastAttemptAt = Date.now();
		const userId = runtime.user.id;
		const sb = runtime.sb;
		runtime.syncing = true;
		runtime.needsSync = false;
		runtime.lastError = "";
		emit({ reason: "syncing", applied: false });

		const work = (async () => {
			try {
				const { data, error } = await sb
					.from(SYNC_TABLE)
					.select("bank_id,payload,schema_version,updated_at")
					.eq("user_id", userId);
				if (error) throw error;
				if (runtime.user?.id !== userId) return { ok: false, reason: "account-changed" };

				const state = getState();
				const remoteByBank = new Map();
				for (const row of Array.isArray(data) ? data : []) {
					if (row?.bank_id) remoteByBank.set(String(row.bank_id), row);
				}
				const syncedAt = new Date().toISOString();
				const upserts = [];
				const outcomes = {};
				let applied = false;

				for (const bank of state.banks || []) {
					const bankId = String(bank.id || "");
					if (!bankId) continue;
					const remote = remoteByBank.get(bankId);
					if (
						remote &&
						Number(remote.schema_version || 0) > SYNC_SCHEMA_VERSION
					) {
						outcomes[bankId] = {
							winner: "remote",
							reason: "newer-schema",
							changedLocal: false,
							changedRemote: false,
						};
						continue;
					}
					const localPayload = extractBankPayload(state, bankId);
					const merged = mergeBankPayload(localPayload, remote?.payload);
					if (merged.changedLocal) {
						applyBankPayload(state, bankId, merged.payload);
						applied = true;
					}
					outcomes[bankId] = {
						winner: merged.winner,
						reason: merged.reason,
						changedLocal: merged.changedLocal,
						changedRemote: merged.changedRemote,
					};
					if (merged.changedRemote || !remote) {
						upserts.push({
							user_id: userId,
							bank_id: bankId,
							payload: merged.payload,
							schema_version: SYNC_SCHEMA_VERSION,
							progress_count: payloadProgressCount(merged.payload),
							updated_at: syncedAt,
						});
					}
				}

				if (upserts.length) {
					const { error: upsertError } = await sb
						.from(SYNC_TABLE)
						.upsert(upserts, { onConflict: "user_id,bank_id" });
					if (upsertError) throw upsertError;
				}
				if (runtime.user?.id !== userId) return { ok: false, reason: "account-changed" };

				state.cloudMeta ||= {
					resetAt: "",
					bankResetAt: {},
					bankHistoryResetAt: {},
					syncedAt: "",
				};
				state.cloudMeta.bankResetAt ||= {};
				state.cloudMeta.bankHistoryResetAt ||= {};
				state.cloudMeta.syncedAt = syncedAt;
				await snapshotSave(accountSnapshotKey(userId), captureProgressSlice(state));
				await persistLocal();
				const syncTime = Date.parse(syncedAt) || Date.now();
				runtime.lastSyncAt = syncTime;
				runtime.lastOutcome = {
					at: syncTime,
					applied,
					outcomes,
					upserted: upserts.map((row) => row.bank_id),
				};
				runtime.lastError = "";
				emit({ reason, applied, outcomes });
				return { ok: true, applied, outcomes, at: syncTime };
			} catch (error) {
				const message = friendlyAuthError(error);
				if (runtime.user?.id === userId) runtime.lastError = message;
				if (reason === "manual") notify(`同步失败：${message}`, "danger");
				emit({ reason: "error", applied: false });
				return { ok: false, reason: "error", error: message };
			}
		})();

		runtime.syncPromise = work;
		try {
			return await work;
		} finally {
			if (runtime.syncPromise === work) {
				runtime.syncPromise = null;
				runtime.syncing = false;
				emit({ reason: "idle", applied: false });
				if (runtime.user && runtime.needsSync) {
					runtime.needsSync = false;
					scheduleSync();
				}
			}
		}
	}

	function syncDueIn(now = Date.now()) {
		const lastAttempt = Math.max(runtime.lastSyncAt, runtime.lastAttemptAt);
		if (!lastAttempt) return 0;
		return Math.max(0, lastAttempt + autoSyncIntervalMs - now);
	}

	function scheduleSync() {
		if (!runtime.configured || !runtime.sb || !runtime.user?.id) return;
		runtime.needsSync = true;
		if (runtime.syncing || runtime.syncTimer) return;
		runtime.syncTimer = globalThis.setTimeout?.(() => {
			runtime.syncTimer = 0;
			void runCloudSync({ reason: "auto" });
		}, syncDueIn());
	}

	let initializePromise = null;

	function initialize() {
		if (initializePromise) return initializePromise;
		if (runtime.initialized) return Promise.resolve(controller.getStatus());
		runtime.initialized = true;
		initializePromise = (async () => {
			if (!runtime.configured) {
				emit({ reason: "local-only", applied: false });
				return controller.getStatus();
			}
			try {
				const sb = auth?.client || (await supabaseProvider());
				if (!sb) {
					runtime.lastError = "云端客户端加载失败，本机记录仍可离线使用。";
					emit({ reason: "client-error", applied: false });
					initializePromise = null;
					runtime.initialized = false;
					return controller.getStatus();
				}
				runtime.sb = sb;
				if (sb.auth?.onAuthStateChange) {
					sb.auth.onAuthStateChange((event, session) => {
						if (event === "INITIAL_SESSION") return;
						const user = session?.user || null;
						if (!user) {
							if (runtime.user || runtime.activeFor) void deactivate({ announce: false });
							return;
						}
						if (runtime.activeFor !== user.id) {
							void activateUser(user, { reason: event.toLowerCase() });
						}
					});
				}
				const { data, error } = await sb.auth.getSession();
				if (error) throw error;
				const user = data?.session?.user || null;
				if (user) await activateUser(user, { reason: "session", initial: true });
				else emit({ reason: "signed-out", applied: false });
				if (globalThis.window && !runtime.intervalTimer) {
					runtime.intervalTimer = globalThis.setInterval?.(() => {
						if (runtime.user && !runtime.syncing && syncDueIn() <= 0) {
							void runCloudSync({ reason: "poll" });
						}
					}, autoSyncIntervalMs);
					globalThis.window.addEventListener?.("focus", () => {
						if (runtime.user && !runtime.syncing && syncDueIn() <= 0) {
							void runCloudSync({ reason: "focus" });
						}
					});
				}
			} catch (error) {
				runtime.lastError = friendlyAuthError(error);
				emit({ reason: "init-error", applied: false });
				initializePromise = null;
				runtime.initialized = false;
			}
			return controller.getStatus();
		})();
		return initializePromise;
	}

	async function signIn(email, password) {
		await initialize();
		if (!runtime.sb) return { ok: false, error: "云端客户端暂不可用。" };
		const { data, error } = await runtime.sb.auth.signInWithPassword({
			email: String(email || "").trim(),
			password: String(password || ""),
		});
		if (error) return { ok: false, error: friendlyAuthError(error) };
		const user = data?.session?.user || data?.user;
		if (!user) return { ok: false, error: "登录成功但没有取得账号信息，请稍后重试。" };
		const result = await activateUser(user, { reason: "login" });
		return {
			ok: runtime.user?.id === user.id,
			syncOk: Boolean(result?.ok),
			error: result?.ok ? "" : result?.error || "云端首次同步失败，本机记录已保留。",
		};
	}

	async function signUp({ email, password, displayName = "" }) {
		await initialize();
		if (!runtime.sb) return { ok: false, error: "云端客户端暂不可用。" };
		const { data, error } = await runtime.sb.auth.signUp({
			email: String(email || "").trim(),
			password: String(password || ""),
			options: displayName ? { data: { display_name: displayName } } : {},
		});
		if (error) return { ok: false, error: friendlyAuthError(error) };
		if (!data?.session) {
			return {
				ok: true,
				needsConfirmation: true,
				message: "注册成功，请先到邮箱点击确认链接，再回来登录同步。",
			};
		}
		const result = await activateUser(data.session.user || data.user, { reason: "register" });
		return {
			ok: runtime.user?.id === data.session.user?.id,
			syncOk: Boolean(result?.ok),
			error: result?.ok ? "" : result?.error || "云端首次同步失败，本机记录已保留。",
		};
	}

	async function signOut() {
		await initialize();
		if (!runtime.sb) return { ok: false, error: "云端客户端暂不可用。" };
		const { error } = await runtime.sb.auth.signOut();
		if (error) return { ok: false, error: friendlyAuthError(error) };
		await deactivate({ announce: false });
		notify("已退出登录，本机保留游客进度。", "ok");
		return { ok: true };
	}

	async function syncNow(reason = "manual") {
		await initialize();
		if (!runtime.user) return { ok: false, reason: "signed-out" };
		return runCloudSync({ reason, wait: true, force: true });
	}

	async function deleteBank(bankId) {
		if (!runtime.user?.id || !runtime.sb || !bankId) return false;
		try {
			const { error } = await runtime.sb
				.from(SYNC_TABLE)
				.delete()
				.eq("user_id", runtime.user.id)
				.eq("bank_id", String(bankId));
			return !error;
		} catch {
			return false;
		}
	}

	const controller = {
		initialize,
		signIn,
		signUp,
		signOut,
		syncNow,
		scheduleSync,
		deleteBank,
		getStatus() {
			return {
				configured: runtime.configured,
				signedIn: Boolean(runtime.user?.id),
				user: runtime.user
					? {
							id: runtime.user.id,
							email: runtime.user.email || "",
							displayName:
								runtime.user.user_metadata?.display_name ||
								runtime.user.email?.split("@")[0] ||
								"已登录",
						}
					: null,
				syncing: runtime.syncing,
				lastSyncAt: runtime.lastSyncAt,
				lastError: runtime.lastError,
				lastOutcome: runtime.lastOutcome,
				pendingSync: Boolean(runtime.needsSync || runtime.syncTimer),
				autoSyncIntervalMs,
			};
		},
	};
	return controller;
}
