import assert from "node:assert/strict";
import {
  friendlyAuthError,
  createStateMerger,
  progressMetrics,
  SYNC_TABLE,
} from "../public/tools/military-terrain/sync-core.js";

function baseState(overrides = {}) {
  return {
    clearedAt: 0,
    planner: { chapters: [], types: [], sources: [], mode: "random", count: 20 },
    progress: {},
    wrongBook: {},
    removedWrong: {},
    wrongClearedAt: 0,
    favorites: [],
    favoriteState: {},
    activeSession: null,
    sessionClearedAt: 0,
    lastSummary: null,
    history: [],
    slain: {},
    suspicions: {},
    ...overrides,
  };
}

function sanitizeState(raw) {
  const clean = baseState();
  for (const key of [
    "planner",
    "progress",
    "wrongBook",
    "removedWrong",
    "favoriteState",
    "slain",
    "suspicions",
  ]) {
    clean[key] =
      raw?.[key] && typeof raw[key] === "object" && !Array.isArray(raw[key])
        ? structuredClone(raw[key])
        : {};
  }
  clean.favorites = Array.isArray(raw?.favorites)
    ? [...new Set(raw.favorites)]
    : [];
  clean.history = Array.isArray(raw?.history)
    ? structuredClone(raw.history).slice(0, 12)
    : [];
  clean.activeSession = raw?.activeSession
    ? structuredClone(raw.activeSession)
    : null;
  clean.lastSummary = raw?.lastSummary ? structuredClone(raw.lastSummary) : null;
  clean.clearedAt = Number(raw?.clearedAt) || 0;
  clean.wrongClearedAt = Number(raw?.wrongClearedAt) || 0;
  clean.sessionClearedAt = Number(raw?.sessionClearedAt) || 0;
  return clean;
}

const mergeStates = createStateMerger({ sanitizeState, maxHistory: 12 });
let assertions = 0;
function check(name, fn) {
  fn();
  assertions += 1;
  console.log(`✓ ${name}`);
}

check("progress metrics prioritize coverage, attempts and accuracy", () => {
  const lower = baseState({
    progress: {
      mt1: { attempts: 2, right: 2, wrong: 0, lastAt: 900 },
    },
  });
  const higher = baseState({
    progress: {
      mt1: { attempts: 4, right: 3, wrong: 1, lastAt: 800 },
      mt2: { attempts: 1, right: 1, wrong: 0, lastAt: 700 },
    },
  });
  assert.ok(progressMetrics(higher).seen > progressMetrics(lower).seen);
  assert.equal(mergeStates(lower, higher).primary, "remote");
});

check("higher-progress base keeps rules while history from both devices survives", () => {
  const local = baseState({
    planner: { chapters: [1], types: [], sources: [], mode: "wrong", count: 10 },
    progress: {
      mt1: { attempts: 2, right: 1, wrong: 1, lastAt: 1000 },
      mt2: { attempts: 1, right: 1, wrong: 0, lastAt: 1100 },
    },
    wrongBook: {
      mt1: { count: 1, mastered: false, lastWrongAt: 900, masteredAt: 0 },
    },
    favorites: ["mt9"],
    history: [
      { id: "h-local", finishedAt: 1000, total: 2, answered: 2, correct: 1, scoreRate: 50 },
    ],
    activeSession: {
      id: "local-session",
      answers: { mt1: { correct: false } },
      elapsedMs: 30000,
      updatedAt: 1200,
    },
  });
  const remote = baseState({
    planner: { chapters: [2], types: [], sources: [], mode: "random", count: 20 },
    progress: {
      mt1: { attempts: 3, right: 2, wrong: 1, lastAt: 1300 },
      mt3: { attempts: 1, right: 1, wrong: 0, lastAt: 1400 },
      mt4: { attempts: 1, right: 0, wrong: 1, lastAt: 1500 },
    },
    wrongBook: {
      mt4: { count: 1, mastered: false, lastWrongAt: 1500, masteredAt: 0 },
    },
    favorites: ["mt8"],
    history: [
      { id: "h-remote", finishedAt: 1600, total: 3, answered: 3, correct: 2, scoreRate: 67 },
      { id: "h-old", finishedAt: 800, total: 1, answered: 1, correct: 1, scoreRate: 100 },
    ],
  });
  const result = mergeStates(local, remote);
  assert.equal(result.primary, "remote");
  assert.deepEqual(result.state.planner, remote.planner);
  assert.equal(result.state.progress.mt1.attempts, 3);
  assert.equal(result.state.progress.mt2.attempts, 1);
  assert.ok(result.state.progress.mt3);
  assert.equal(result.state.wrongBook.mt1.count, 1);
  assert.equal(result.state.wrongBook.mt4.count, 1);
  assert.deepEqual(result.state.favorites, ["mt8", "mt9"]);
  assert.deepEqual(
    result.state.history.map((entry) => entry.id),
    ["h-remote", "h-local", "h-old"],
  );
  assert.equal(result.state.activeSession.id, "local-session");
});

check("same-question conflicts use the more progressed record", () => {
  const local = baseState({
    progress: {
      mt1: { attempts: 1, right: 0, wrong: 1, lastAt: 500 },
      mt2: { attempts: 3, right: 2, wrong: 1, lastAt: 400 },
      mt3: { attempts: 1, right: 0, wrong: 1, lastAt: 450 },
    },
    wrongBook: {
      mt2: { count: 3, mastered: false, lastWrongAt: 400, masteredAt: 0 },
    },
  });
  const remote = baseState({
    progress: {
      mt1: { attempts: 3, right: 1, wrong: 2, lastAt: 300 },
      mt2: { attempts: 3, right: 3, wrong: 0, lastAt: 600 },
    },
    wrongBook: {
      mt2: { count: 2, mastered: true, lastWrongAt: 300, masteredAt: 550 },
    },
  });
  const result = mergeStates(local, remote);
  assert.equal(result.primary, "local");
  assert.equal(result.state.progress.mt1.attempts, 3);
  assert.equal(result.state.progress.mt2.right, 3);
  assert.equal(result.state.wrongBook.mt2.count, 3);
  assert.equal(result.state.wrongBook.mt2.mastered, false);
});

check("slain and suspicion edits take the latest timestamp, including restore tombstones", () => {
  const local = baseState({
    slain: {
      mt1: { active: false, updatedAt: 500 },
      mt2: { active: true, updatedAt: 700 },
    },
    suspicions: {
      mt3: { active: true, answer: ["B"], note: "改答案", updatedAt: 800 },
      mt4: { active: false, answer: [], note: "", updatedAt: 900 },
    },
  });
  const remote = baseState({
    slain: {
      mt1: { active: true, updatedAt: 400 },
      mt2: { active: false, updatedAt: 600 },
    },
    suspicions: {
      mt3: { active: true, answer: ["A"], note: "旧答案", updatedAt: 500 },
      mt4: { active: true, answer: ["C"], note: "旧存疑", updatedAt: 300 },
    },
  });
  const result = mergeStates(local, remote);
  assert.equal(result.state.slain.mt1.active, false);
  assert.equal(result.state.slain.mt2.active, true);
  assert.deepEqual(result.state.suspicions.mt3.answer, ["B"]);
  assert.equal(result.state.suspicions.mt4.active, false);
});

check("newer clearedAt wins without stale records coming back", () => {
  const stale = baseState({
    clearedAt: 1000,
    progress: { mt1: { attempts: 3, right: 2, wrong: 1, lastAt: 900 } },
    favorites: ["mt1"],
  });
  const cleared = baseState({ clearedAt: 2000 });
  const result = mergeStates(stale, cleared);
  assert.equal(result.primary, "remote");
  assert.equal(result.reason, "reset");
  assert.deepEqual(result.state.progress, {});
  assert.deepEqual(result.state.favorites, []);
});

check("wrong-book removals and favorite toggles survive sync", () => {
  const local = baseState({
    progress: {
      mt1: { attempts: 2, right: 1, wrong: 1, lastAt: 1000 },
      mt2: { attempts: 1, right: 0, wrong: 1, lastAt: 1000 },
    },
    removedWrong: { mt1: 2000 },
    favorites: ["mt3"],
    favoriteState: { mt3: { active: false, updatedAt: 3000 } },
  });
  const remote = baseState({
    progress: {
      mt1: { attempts: 2, right: 1, wrong: 1, lastAt: 1500 },
      mt2: { attempts: 1, right: 0, wrong: 1, lastAt: 1000 },
    },
    wrongBook: {
      mt1: { count: 1, mastered: false, lastWrongAt: 1500, masteredAt: 0 },
      mt2: { count: 1, mastered: false, lastWrongAt: 1000, masteredAt: 0 },
    },
    favorites: ["mt3", "mt4"],
  });
  const result = mergeStates(local, remote);
  assert.equal(result.primary, "local");
  assert.equal(result.state.wrongBook.mt1, undefined);
  assert.equal(result.state.wrongBook.mt2.count, 1);
  assert.deepEqual(result.state.favorites, ["mt4"]);
  assert.equal(result.state.favoriteState.mt3.active, false);
});

check("active sessions follow the latest edit and respect discard timestamps", () => {
  const local = baseState({
    activeSession: {
      id: "local-session",
      answers: { mt1: { correct: false } },
      elapsedMs: 20000,
      updatedAt: 5000,
    },
  });
  const remote = baseState({
    activeSession: {
      id: "remote-session",
      answers: { mt1: { correct: false }, mt2: { correct: true } },
      elapsedMs: 90000,
      updatedAt: 3000,
    },
  });
  assert.equal(mergeStates(local, remote).state.activeSession.id, "local-session");

  const discarded = baseState({
    activeSession: null,
    sessionClearedAt: 6000,
  });
  const result = mergeStates(local, discarded);
  assert.equal(result.state.activeSession, null);
});

check("sync table and auth errors stay explicit", () => {
  assert.equal(SYNC_TABLE, "military_terrain_progress");
  assert.equal(
    friendlyAuthError(new Error("Invalid login credentials")),
    "邮箱或密码不正确。",
  );
  assert.match(
    friendlyAuthError(new Error("Failed to fetch")),
    /本机记录已保留/,
  );
});

console.log(`\nmilitary sync verification: ${assertions} checks passed`);
