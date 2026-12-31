export const SYNC_TABLE = "military_terrain_progress";
export const SYNC_SCHEMA_VERSION = 2;

function objectValue(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function nonNegativeInt(value) {
  return Math.max(0, Math.floor(finiteNumber(value)));
}

export function progressMetrics(state) {
  const progress = objectValue(state?.progress);
  let seen = 0;
  let attempts = 0;
  let right = 0;
  let wrong = 0;
  let mastered = 0;
  let latestActivity = 0;

  for (const entry of Object.values(progress)) {
    if (!entry || typeof entry !== "object") continue;
    const entryAttempts = nonNegativeInt(entry.attempts);
    const entryRight = nonNegativeInt(entry.right);
    const entryWrong = nonNegativeInt(entry.wrong);
    if (entryAttempts > 0) {
      seen += 1;
      attempts += entryAttempts;
      right += entryRight;
      wrong += entryWrong;
    }
    latestActivity = Math.max(latestActivity, finiteNumber(entry.lastAt));
  }

  for (const entry of Object.values(objectValue(state?.wrongBook))) {
    if (!entry || typeof entry !== "object") continue;
    if (entry.mastered) mastered += 1;
    latestActivity = Math.max(
      latestActivity,
      finiteNumber(entry.lastWrongAt),
      finiteNumber(entry.masteredAt),
    );
  }

  const history = Array.isArray(state?.history) ? state.history : [];
  for (const entry of history) {
    latestActivity = Math.max(latestActivity, finiteNumber(entry?.finishedAt));
  }

  if (state?.activeSession) {
    latestActivity = Math.max(
      latestActivity,
      finiteNumber(state.activeSession.updatedAt),
    );
  }
  if (state?.lastSummary) {
    latestActivity = Math.max(
      latestActivity,
      finiteNumber(state.lastSummary.finishedAt),
    );
  }
  for (const map of [state?.slain, state?.suspicions]) {
    for (const entry of Object.values(objectValue(map))) {
      latestActivity = Math.max(latestActivity, finiteNumber(entry?.updatedAt));
    }
  }
  for (const entry of Object.values(objectValue(state?.favoriteState))) {
    latestActivity = Math.max(latestActivity, finiteNumber(entry?.updatedAt));
  }
  for (const value of Object.values(objectValue(state?.removedWrong))) {
    latestActivity = Math.max(latestActivity, finiteNumber(value));
  }
  latestActivity = Math.max(
    latestActivity,
    finiteNumber(state?.wrongClearedAt),
    finiteNumber(state?.sessionClearedAt),
  );

  return {
    seen,
    attempts,
    right,
    wrong,
    mastered,
    historyCount: history.length,
    latestActivity,
  };
}

export function compareProgress(leftMetrics, rightMetrics) {
  const keys = ["seen", "attempts", "right", "mastered", "historyCount", "latestActivity"];
  for (const key of keys) {
    const difference =
      finiteNumber(leftMetrics?.[key]) - finiteNumber(rightMetrics?.[key]);
    if (difference !== 0) return difference;
  }
  return 0;
}

function compareProgressEntries(left, right) {
  const keys = ["attempts", "right", "wrong", "lastAt"];
  for (const key of keys) {
    const difference = nonNegativeInt(left?.[key]) - nonNegativeInt(right?.[key]);
    if (difference !== 0) return difference;
  }
  return 0;
}

function compareWrongEntries(left, right) {
  const leftCount = nonNegativeInt(left?.count);
  const rightCount = nonNegativeInt(right?.count);
  if (leftCount !== rightCount) return leftCount - rightCount;

  const leftMastered = left?.mastered ? 1 : 0;
  const rightMastered = right?.mastered ? 1 : 0;
  if (leftMastered !== rightMastered) return leftMastered - rightMastered;

  const leftTime = Math.max(
    finiteNumber(left?.lastWrongAt),
    finiteNumber(left?.masteredAt),
  );
  const rightTime = Math.max(
    finiteNumber(right?.lastWrongAt),
    finiteNumber(right?.masteredAt),
  );
  return leftTime - rightTime;
}

function mergeKeyed(primaryMap, secondaryMap, compare) {
  const result = { ...objectValue(primaryMap) };
  for (const [id, secondaryEntry] of Object.entries(objectValue(secondaryMap))) {
    const primaryEntry = result[id];
    if (!primaryEntry) {
      result[id] = secondaryEntry;
      continue;
    }
    if (compare(secondaryEntry, primaryEntry) > 0) result[id] = secondaryEntry;
  }
  return result;
}

function mergeTimestamped(primaryMap, secondaryMap) {
  const result = { ...objectValue(primaryMap) };
  for (const [id, secondaryEntry] of Object.entries(objectValue(secondaryMap))) {
    const primaryEntry = result[id];
    if (!primaryEntry) {
      result[id] = secondaryEntry;
      continue;
    }
    if (finiteNumber(secondaryEntry?.updatedAt) > finiteNumber(primaryEntry?.updatedAt)) {
      result[id] = secondaryEntry;
    }
  }
  return result;
}

function mergeMaxTimestampMap(primaryMap, secondaryMap) {
  const result = { ...objectValue(primaryMap) };
  for (const [id, value] of Object.entries(objectValue(secondaryMap))) {
    result[id] = Math.max(finiteNumber(result[id]), finiteNumber(value));
  }
  return result;
}

function mergeHistory(primaryHistory, secondaryHistory, maxHistory) {
  const byId = new Map();
  for (const entry of [
    ...(Array.isArray(primaryHistory) ? primaryHistory : []),
    ...(Array.isArray(secondaryHistory) ? secondaryHistory : []),
  ]) {
    if (!entry || typeof entry !== "object") continue;
    const id = String(entry.id || "");
    const contentKey = [
      finiteNumber(entry.finishedAt),
      String(entry.title || "").trim(),
      Math.max(1, Math.floor(finiteNumber(entry.total) || 1)),
      Math.max(0, Math.floor(finiteNumber(entry.answered) || 0)),
      Math.max(0, Math.floor(finiteNumber(entry.correct) || 0)),
    ].join("|");
    const key = !id || id.startsWith("history-") ? `history:${contentKey}` : id;
    const current = byId.get(key);
    if (
      !current ||
      finiteNumber(entry.finishedAt) > finiteNumber(current.finishedAt)
    ) {
      byId.set(key, entry);
    }
  }
  return [...byId.values()]
    .sort((left, right) => finiteNumber(right.finishedAt) - finiteNumber(left.finishedAt))
    .slice(0, maxHistory);
}

function pickSummary(primarySummary, secondarySummary) {
  if (!primarySummary) return secondarySummary || null;
  if (!secondarySummary) return primarySummary;
  return finiteNumber(secondarySummary.finishedAt) >
    finiteNumber(primarySummary.finishedAt)
    ? secondarySummary
    : primarySummary;
}

function chooseActiveSession(primarySession, secondarySession) {
  if (!primarySession) return secondarySession || null;
  if (!secondarySession) return primarySession;
  return finiteNumber(secondarySession.updatedAt) >
    finiteNumber(primarySession.updatedAt)
    ? secondarySession
    : primarySession;
}

export function createStateMerger({ sanitizeState, maxHistory = 12 }) {
  return function mergeStates(localInput, remoteInput) {
    const local = sanitizeState(localInput);
    const remote = sanitizeState(remoteInput);
    const localMetrics = progressMetrics(local);
    const remoteMetrics = progressMetrics(remote);
    const localClearedAt = Math.max(0, finiteNumber(local.clearedAt));
    const remoteClearedAt = Math.max(0, finiteNumber(remote.clearedAt));

    if (localClearedAt !== remoteClearedAt) {
      const localNewer = localClearedAt > remoteClearedAt;
      const primary = localNewer ? local : remote;
      return {
        state: sanitizeState(primary),
        primary: localNewer ? "local" : "remote",
        reason: "reset",
        localMetrics,
        remoteMetrics,
      };
    }

    const comparison = compareProgress(localMetrics, remoteMetrics);
    const primary = comparison >= 0 ? local : remote;
    const secondary = comparison >= 0 ? remote : local;
    const merged = sanitizeState(primary);

    merged.clearedAt = Math.max(localClearedAt, remoteClearedAt);
    merged.progress = mergeKeyed(
      primary.progress,
      secondary.progress,
      compareProgressEntries,
    );
    merged.wrongClearedAt = Math.max(
      finiteNumber(primary.wrongClearedAt),
      finiteNumber(secondary.wrongClearedAt),
    );
    merged.removedWrong = mergeMaxTimestampMap(
      primary.removedWrong,
      secondary.removedWrong,
    );
    const mergedWrongBook = mergeKeyed(
      primary.wrongBook,
      secondary.wrongBook,
      compareWrongEntries,
    );
    for (const [id, entry] of Object.entries(mergedWrongBook)) {
      const entryTime = Math.max(
        finiteNumber(entry?.lastWrongAt),
        finiteNumber(entry?.masteredAt),
      );
      const removalTime = Math.max(
        merged.wrongClearedAt,
        finiteNumber(merged.removedWrong[id]),
      );
      if (removalTime > 0 && entryTime <= removalTime) {
        delete mergedWrongBook[id];
      }
    }
    merged.wrongBook = mergedWrongBook;
    merged.history = mergeHistory(primary.history, secondary.history, maxHistory);
    merged.favoriteState = mergeTimestamped(
      primary.favoriteState,
      secondary.favoriteState,
    );
    const favoriteIds = [
      ...new Set([
        ...(Array.isArray(primary.favorites) ? primary.favorites : []),
        ...(Array.isArray(secondary.favorites) ? secondary.favorites : []),
        ...Object.entries(merged.favoriteState)
          .filter(([, entry]) => entry?.active)
          .map(([id]) => id),
      ]),
    ];
    merged.favorites = favoriteIds.filter((id) => {
      const favorite = merged.favoriteState[id];
      return !favorite || favorite.active;
    });
    merged.lastSummary = pickSummary(primary.lastSummary, secondary.lastSummary);
    merged.sessionClearedAt = Math.max(
      finiteNumber(primary.sessionClearedAt),
      finiteNumber(secondary.sessionClearedAt),
    );
    const activeSession = chooseActiveSession(
      primary.activeSession,
      secondary.activeSession,
    );
    merged.activeSession =
      activeSession &&
      finiteNumber(activeSession.updatedAt) > merged.sessionClearedAt
        ? activeSession
        : null;
    merged.slain = mergeTimestamped(primary.slain, secondary.slain);
    merged.suspicions = mergeTimestamped(
      primary.suspicions,
      secondary.suspicions,
    );

    return {
      state: sanitizeState(merged),
      primary: comparison >= 0 ? "local" : "remote",
      reason: "progress",
      localMetrics,
      remoteMetrics,
    };
  };
}

export function friendlyAuthError(error) {
  const text = String(error?.message || error || "").trim();
  if (/Invalid login credentials/i.test(text)) return "邮箱或密码不正确。";
  if (/Email not confirmed/i.test(text)) {
    return "请先到邮箱点击确认链接，再回来登录。";
  }
  if (/already registered|user already exists/i.test(text)) {
    return "这个邮箱已经注册，请直接登录。";
  }
  if (/rate limit|too many/i.test(text)) return "操作太频繁，请稍后再试。";
  if (/at least 6|password/i.test(text)) return "密码至少 6 位。";
  if (/valid email/i.test(text)) return "邮箱格式看起来不对。";
  if (/Failed to fetch|NetworkError|Load failed/i.test(text)) {
    return "暂时连不上云端，本机记录已保留。";
  }
  return text || "操作失败，请稍后重试。";
}
