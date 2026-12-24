import assert from "node:assert/strict";
import {
	AUTO_SYNC_INTERVAL_MS,
	createCloudController,
} from "../public/branches/zhiwen-quiz/js/cloud.js";
import { SYNC_TABLE, markProgressReset } from "../public/branches/zhiwen-quiz/js/sync-core.js";

function clone(value) {
	return structuredClone(value);
}

function createFakeSupabase(initialRows = []) {
	const rows = new Map(
		initialRows.map((row) => [`${row.user_id}:${row.bank_id}`, clone(row)]),
	);
	const stats = { upsertCalls: 0 };
	const auth = {
		user: null,
		listeners: [],
		async getSession() {
			return {
				data: { session: this.user ? { user: this.user } : null },
				error: null,
			};
		},
		onAuthStateChange(listener) {
			this.listeners.push(listener);
			return { data: { subscription: { unsubscribe() {} } } };
		},
		emit(event) {
			for (const listener of this.listeners) {
				listener(event, this.user ? { user: this.user } : null);
			}
		},
		async signInWithPassword({ email }) {
			const id = email.startsWith("a@") ? "user-a" : "user-b";
			this.user = {
				id,
				email,
				user_metadata: { display_name: id === "user-a" ? "甲同学" : "乙同学" },
			};
			this.emit("SIGNED_IN");
			return { data: { session: { user: this.user }, user: this.user }, error: null };
		},
		async signUp({ email, options }) {
			const id = email.startsWith("a@") ? "user-a" : "user-b";
			this.user = {
				id,
				email,
				user_metadata: { display_name: options?.data?.display_name || "" },
			};
			this.emit("SIGNED_IN");
			return { data: { session: { user: this.user }, user: this.user }, error: null };
		},
		async signOut() {
			this.user = null;
			this.emit("SIGNED_OUT");
			return { error: null };
		},
	};
	const supabase = {
		auth,
		from(table) {
			assert.equal(table, SYNC_TABLE);
			return {
				select() {
					return {
						async eq(column, value) {
							assert.equal(column, "user_id");
							return {
								data: [...rows.values()]
									.filter((row) => row.user_id === value)
									.map(clone),
								error: null,
							};
						},
					};
				},
				async upsert(inputRows) {
					stats.upsertCalls += 1;
					for (const row of inputRows) {
						rows.set(`${row.user_id}:${row.bank_id}`, clone(row));
					}
					return { error: null };
				},
				delete() {
					return {
						eq(column, value) {
							assert.equal(column, "user_id");
							return {
								async eq(nextColumn, nextValue) {
									assert.equal(nextColumn, "bank_id");
									rows.delete(`${value}:${nextValue}`);
									return { error: null };
								},
							};
						},
					};
				},
			};
		},
	};
	return { supabase, rows, auth, stats };
}

function createMemoryStorage() {
	const values = new Map();
	return {
		getItem(key) {
			return values.has(key) ? values.get(key) : null;
		},
		setItem(key, value) {
			values.set(key, String(value));
		},
		removeItem(key) {
			values.delete(key);
		},
	};
}

function progressEntry(patch = {}) {
	return {
		status: "",
		attempts: 0,
		correct: 0,
		wrong: 0,
		favorite: false,
		note: "",
		lastMode: "",
		lastAt: "",
		updatedAt: "",
		answerAt: "",
		statusAt: "",
		favoriteAt: "",
		noteAt: "",
		...patch,
	};
}

const initialRows = [
	{
		user_id: "user-a",
		bank_id: "bank-1",
		schema_version: 1,
		updated_at: "2026-12-24T02:00:00.000Z",
		progress_count: 1,
		payload: {
			schemaVersion: 1,
			resetAt: "",
			historyResetAt: "",
			progress: {
				q2: progressEntry({
					status: "correct",
					attempts: 1,
					correct: 1,
					favorite: true,
					note: "甲账号云端题",
					lastAt: "2026-12-24T02:00:00.000Z",
					updatedAt: "2026-12-24T02:00:00.000Z",
					answerAt: "2026-12-24T02:00:00.000Z",
					statusAt: "2026-12-24T02:00:00.000Z",
					favoriteAt: "2026-12-24T02:00:00.000Z",
					noteAt: "2026-12-24T02:00:00.000Z",
				}),
			},
			daily: {},
			history: [],
		},
	},
	{
		user_id: "user-b",
		bank_id: "bank-1",
		schema_version: 1,
		updated_at: "2026-12-24T02:00:00.000Z",
		progress_count: 1,
		payload: {
			schemaVersion: 1,
			resetAt: "",
			historyResetAt: "",
			progress: {
				q3: progressEntry({
					status: "review",
					attempts: 1,
					correct: 0,
					wrong: 1,
					lastAt: "2026-12-24T02:00:00.000Z",
					updatedAt: "2026-12-24T02:00:00.000Z",
					answerAt: "2026-12-24T02:00:00.000Z",
					statusAt: "2026-12-24T02:00:00.000Z",
				}),
			},
			daily: {},
			history: [],
		},
	},
];

const state = {
	banks: [{ id: "bank-1", name: "科目一" }],
	progress: {
		"bank-1::q1": progressEntry({
			status: "correct",
			attempts: 2,
			correct: 2,
			lastAt: "2026-12-24T01:00:00.000Z",
			updatedAt: "2026-12-24T01:00:00.000Z",
			answerAt: "2026-12-24T01:00:00.000Z",
			statusAt: "2026-12-24T01:00:00.000Z",
		}),
	},
	daily: { "2026-12-24": { "bank-1": { answered: 2, correct: 2 } } },
	history: [],
	examDrafts: {},
	cloudMeta: { resetAt: "", bankResetAt: {}, bankHistoryResetAt: {}, syncedAt: "" },
};

const { supabase } = createFakeSupabase(initialRows);
const storage = createMemoryStorage();
const snapshots = new Map();
let persistCount = 0;
const notices = [];

const controller = createCloudController({
	configured: true,
	getState: () => state,
	persistLocal: async () => {
		persistCount += 1;
		return { ok: true };
	},
	notify: (message, type) => notices.push({ message, type }),
	storage,
	snapshotStore: {
		async load(key) {
			return snapshots.has(key) ? clone(snapshots.get(key)) : null;
		},
		async save(key, value) {
			snapshots.set(key, clone(value));
		},
	},
	supabaseProvider: async () => supabase,
});

await controller.initialize();
assert.equal(controller.getStatus().signedIn, false);

const loginA = await controller.signIn("a@example.com", "secret1");
assert.equal(loginA.ok, true);
assert.equal(loginA.syncOk, true);
assert.equal(controller.getStatus().user.id, "user-a");
assert.ok(state.progress["bank-1::q1"]);
assert.ok(state.progress["bank-1::q2"]);
assert.equal(state.progress["bank-1::q2"].note, "甲账号云端题");
assert.ok(snapshots.get("zhiwen-progress:guest"));
assert.ok(snapshots.get("zhiwen-progress:account:user-a"));

state.progress["bank-1::q1"].note = "甲账号本地新增笔记";
state.progress["bank-1::q1"].noteAt = "2026-12-24T05:00:00.000Z";
state.progress["bank-1::q1"].updatedAt = "2026-12-24T05:00:00.000Z";
const manual = await controller.syncNow("manual");
assert.equal(manual.ok, true);
const rowA = [...(await supabase.from(SYNC_TABLE).select().eq("user_id", "user-a")).data][0];
assert.equal(rowA.payload.progress.q1.note, "甲账号本地新增笔记");
assert.ok(rowA.payload.progress.q2);

await controller.signOut();
assert.equal(controller.getStatus().signedIn, false);
assert.ok(state.progress["bank-1::q1"]);
assert.equal(state.progress["bank-1::q2"], undefined);
assert.equal(state.progress["bank-1::q1"].note, "");

const loginB = await controller.signIn("b@example.com", "secret2");
assert.equal(loginB.ok, true);
assert.equal(controller.getStatus().user.id, "user-b");
assert.ok(state.progress["bank-1::q1"]);
assert.ok(state.progress["bank-1::q3"]);
assert.equal(state.progress["bank-1::q2"], undefined);
assert.equal(state.progress["bank-1::q2"]?.note, undefined);

await controller.signOut();
assert.equal(state.progress["bank-1::q3"], undefined);
assert.ok(state.progress["bank-1::q1"]);

// Explicit clear from a signed-out guest must win after the next login and clear cloud progress.
const resetAt = new Date(Date.now() + 60_000).toISOString();
markProgressReset(state, ["bank-1"], resetAt);
state.progress = {};
state.daily = {};
state.history = [];
const loginAAfterReset = await controller.signIn("a@example.com", "secret1");
assert.equal(loginAAfterReset.ok, true);
assert.equal(Object.keys(state.progress).length, 0);
const resetRowA = [...(await supabase.from(SYNC_TABLE).select().eq("user_id", "user-a")).data][0];
assert.equal(Object.keys(resetRowA.payload.progress).length, 0);
assert.equal(resetRowA.payload.resetAt, new Date(resetAt).toISOString());

await controller.deleteBank("bank-1");
const rowsAfterDelete = (await supabase.from(SYNC_TABLE).select().eq("user_id", "user-a")).data;
assert.equal(rowsAfterDelete.length, 0);

assert.ok(persistCount >= 6);
assert.ok(notices.some((entry) => entry.message.includes("已退出登录")));

assert.equal(AUTO_SYNC_INTERVAL_MS, 180_000);
const autoState = {
	banks: [{ id: "bank-auto", questions: [{ id: "q1" }] }],
	progress: {},
	daily: {},
	history: [],
	examDrafts: {},
	cloudMeta: { resetAt: "", bankResetAt: {}, bankHistoryResetAt: {}, syncedAt: "" },
};
const autoFake = createFakeSupabase([]);
const autoSnapshots = new Map();
const autoController = createCloudController({
	configured: true,
	autoSyncIntervalMs: 120,
	getState: () => autoState,
	persistLocal: async () => ({ ok: true }),
	storage: createMemoryStorage(),
	snapshotStore: {
		async load(key) {
			return autoSnapshots.has(key) ? clone(autoSnapshots.get(key)) : null;
		},
		async save(key, value) {
			autoSnapshots.set(key, clone(value));
		},
	},
	supabaseProvider: async () => autoFake.supabase,
});
await autoController.initialize();
const autoLogin = await autoController.signIn("a@example.com", "secret");
assert.equal(autoLogin.ok, true);
const initialUpserts = autoFake.stats.upsertCalls;
autoState.progress["bank-auto::q1"] = progressEntry({
	attempts: 1,
	lastAt: "2026-12-24T06:00:00.000Z",
	updatedAt: "2026-12-24T06:00:00.000Z",
});
autoController.scheduleSync();
autoController.scheduleSync();
autoController.scheduleSync();
assert.equal(autoController.getStatus().pendingSync, true);
await new Promise((resolve) => setTimeout(resolve, 30));
assert.equal(autoFake.stats.upsertCalls, initialUpserts);
await new Promise((resolve) => setTimeout(resolve, 150));
assert.equal(autoFake.stats.upsertCalls, initialUpserts + 1);
assert.equal(autoController.getStatus().pendingSync, false);
autoState.progress["bank-auto::q1"].note = "第二次本地修改";
autoState.progress["bank-auto::q1"].noteAt = "2026-12-24T06:01:00.000Z";
autoController.scheduleSync();
await new Promise((resolve) => setTimeout(resolve, 30));
assert.equal(autoFake.stats.upsertCalls, initialUpserts + 1);
await new Promise((resolve) => setTimeout(resolve, 150));
assert.equal(autoFake.stats.upsertCalls, initialUpserts + 2);
await autoController.signOut();

console.log(
	"云端同步测试通过：游客与账号隔离、跨设备进度合并、字段级笔记/收藏、主动清空与删除题库、三分钟自动同步节流均符合预期。",
);
