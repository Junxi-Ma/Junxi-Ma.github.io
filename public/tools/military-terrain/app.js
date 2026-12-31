import { getSupabase, isConfigured } from "../../assets/js/supabase.js";
import {
  SYNC_SCHEMA_VERSION,
  SYNC_TABLE,
  createStateMerger,
  friendlyAuthError,
  progressMetrics,
} from "./sync-core.js";

(() => {
  const DATA = window.MILITARY_TERRAIN_DATA;
  if (!DATA || !Array.isArray(DATA.questions)) {
    document.body.innerHTML =
      '<main style="padding:48px;font-family:system-ui">题库数据加载失败，请刷新页面重试。</main>';
    return;
  }

  const $ = (id) => document.getElementById(id);
  const QUESTIONS = DATA.questions;
  const QUESTION_MAP = new Map(QUESTIONS.map((question) => [question.id, question]));
  const CHAPTER_MAP = new Map(DATA.chapters.map((chapter) => [chapter.id, chapter]));
  const SOURCES = DATA.sources || {};
  const SOURCE_CODES = Object.keys(SOURCES);
  const GUEST_STORE_KEY = "military-terrain:v1";
  const ACCOUNT_STORE_PREFIX = "military-terrain:user:";
  const COUNT_OPTIONS = [10, 20, 30, 50, 100, 0];
  const LIB_PAGE_SIZE = 30;
  const MAX_HISTORY = 12;
  const cloud = {
    configured: isConfigured(),
    sb: null,
    user: null,
    activeFor: null,
    activatingFor: null,
    activationPromise: null,
    syncing: false,
    syncPromise: null,
    needsSync: false,
    lastSyncAt: 0,
    lastError: "",
    lastOutcome: null,
  };

  const TYPE_LABEL = {
    single: "单选题",
    multiple: "多选题",
    judge: "判断题",
  };

  const MODE_META = {
    random: {
      label: "随机组卷",
      icon: "shuffle",
      description: "每次重新洗牌，适合快速自测和查漏补缺。",
    },
    sequential: {
      label: "顺序练习",
      icon: "list",
      description: "按章节顺序推进，默认从当前范围内的第一道未做题开始。",
    },
    wrong: {
      label: "错题重练",
      icon: "rotate",
      description: "只取错题本里尚未掌握的题，答对后自动标记为已掌握。",
    },
    unseen: {
      label: "未做题",
      icon: "spark",
      description: "只取从未作答过的题，适合先完成一轮全覆盖。",
    },
    favorite: {
      label: "收藏练习",
      icon: "star",
      description: "只取你在题库里收藏的题，集中攻克重点。",
    },
  };

  const icon = (name) =>
    `<svg class="mt-icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;

  const esc = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (char) => {
      const map = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      };
      return map[char];
    });

  const nl2br = (value) => esc(value).replace(/\n/g, "<br>");

  const pad2 = (value) => String(value).padStart(2, "0");
  const scrollToTop = () => window.scrollTo({ top: 0, behavior: "auto" });

  const arraysEqual = (a, b) =>
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((value, index) => value === b[index]);

  const uniqueSorted = (values) => [...new Set(values)].sort();

  function formatDuration(ms) {
    const totalSeconds = Math.max(0, Math.floor(Number(ms || 0) / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
    return `${pad2(minutes)}:${pad2(seconds)}`;
  }

  function formatDateTime(timestamp) {
    if (!timestamp) return "—";
    try {
      return new Intl.DateTimeFormat("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(timestamp));
    } catch {
      return new Date(timestamp).toLocaleString("zh-CN");
    }
  }

  function formatDateFile() {
    const date = new Date();
    return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
  }

  function defaultPlanner() {
    return {
      chapters: [],
      types: [],
      sources: [],
      mode: "random",
      count: 20,
    };
  }

  function defaultState() {
    return {
      clearedAt: 0,
      planner: defaultPlanner(),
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
    };
  }

  function clampIndex(value, length) {
    const number = Number(value);
    if (!Number.isFinite(number) || length <= 0) return 0;
    return Math.max(0, Math.min(length - 1, Math.floor(number)));
  }

  function sanitizePlanner(raw) {
    const planner = defaultPlanner();
    if (!raw || typeof raw !== "object") return planner;
    const validChapters = new Set(DATA.chapters.map((chapter) => chapter.id));
    const validTypes = new Set(["single", "multiple", "judge"]);
    const validSources = new Set(SOURCE_CODES);
    const validModes = new Set(Object.keys(MODE_META));

    if (Array.isArray(raw.chapters)) {
      planner.chapters = [
        ...new Set(raw.chapters.map(Number).filter((value) => validChapters.has(value))),
      ].sort((a, b) => a - b);
    }
    if (Array.isArray(raw.types)) {
      planner.types = [
        ...new Set(raw.types.filter((value) => validTypes.has(value))),
      ];
    }
    if (Array.isArray(raw.sources)) {
      planner.sources = [
        ...new Set(raw.sources.filter((value) => validSources.has(value))),
      ];
    }
    if (validModes.has(raw.mode)) planner.mode = raw.mode;
    const count = Number(raw.count);
    if (COUNT_OPTIONS.includes(count)) planner.count = count;
    return planner;
  }

  function sanitizeProgress(raw) {
    const result = {};
    if (!raw || typeof raw !== "object") return result;
    for (const [id, entry] of Object.entries(raw)) {
      if (!QUESTION_MAP.has(id) || !entry || typeof entry !== "object") continue;
      result[id] = {
        attempts: Math.max(0, Math.floor(Number(entry.attempts) || 0)),
        right: Math.max(0, Math.floor(Number(entry.right) || 0)),
        wrong: Math.max(0, Math.floor(Number(entry.wrong) || 0)),
        lastAt: Math.max(0, Number(entry.lastAt) || 0),
      };
    }
    return result;
  }

  function sanitizeWrongBook(raw) {
    const result = {};
    if (!raw || typeof raw !== "object") return result;
    for (const [id, entry] of Object.entries(raw)) {
      if (!QUESTION_MAP.has(id) || !entry || typeof entry !== "object") continue;
      result[id] = {
        count: Math.max(1, Math.floor(Number(entry.count) || 1)),
        lastWrongAt: Math.max(0, Number(entry.lastWrongAt) || 0),
        mastered: Boolean(entry.mastered),
        masteredAt: Math.max(0, Number(entry.masteredAt) || 0),
        lastAnswer: Array.isArray(entry.lastAnswer)
          ? uniqueSorted(entry.lastAnswer.filter((letter) => /^[A-F]$/.test(letter)))
          : [],
      };
    }
    return result;
  }

  function sanitizeSlain(raw) {
    const result = {};
    if (!raw || typeof raw !== "object") return result;
    for (const [id, entry] of Object.entries(raw)) {
      if (!QUESTION_MAP.has(id) || !entry || typeof entry !== "object") continue;
      result[id] = {
        active: Boolean(entry.active),
        updatedAt: Math.max(0, Number(entry.updatedAt) || 0),
      };
    }
    return result;
  }

  function sanitizeRemovedWrong(raw) {
    const result = {};
    if (!raw || typeof raw !== "object") return result;
    for (const [id, value] of Object.entries(raw)) {
      if (!QUESTION_MAP.has(id)) continue;
      const timestamp = Math.max(0, Number(value) || 0);
      if (timestamp > 0) result[id] = timestamp;
    }
    return result;
  }

  function sanitizeFavoriteState(raw) {
    const result = {};
    if (!raw || typeof raw !== "object") return result;
    for (const [id, entry] of Object.entries(raw)) {
      if (!QUESTION_MAP.has(id) || !entry || typeof entry !== "object") continue;
      result[id] = {
        active: Boolean(entry.active),
        updatedAt: Math.max(0, Number(entry.updatedAt) || 0),
      };
    }
    return result;
  }

  function sanitizeSuspicions(raw) {
    const result = {};
    if (!raw || typeof raw !== "object") return result;
    for (const [id, entry] of Object.entries(raw)) {
      const question = QUESTION_MAP.get(id);
      if (!question || !entry || typeof entry !== "object") continue;
      const updatedAt = Math.max(0, Number(entry.updatedAt) || 0);
      const answer = uniqueSorted(
        (Array.isArray(entry.answer) ? entry.answer : []).filter((letter) => {
          if (typeof letter !== "string" || !/^[A-F]$/.test(letter)) return false;
          return letter.charCodeAt(0) - 65 < question.options.length;
        }),
      );
      const active = Boolean(entry.active) && answer.length > 0;
      if (!active && !updatedAt) continue;
      result[id] = {
        active,
        answer: active ? answer : [],
        note: active
          ? String(entry.note ?? "").replace(/\r\n/g, "\n").trim().slice(0, 240)
          : "",
        updatedAt,
      };
    }
    return result;
  }

  function sanitizeSession(raw) {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.ids)) return null;
    const ids = raw.ids.filter((id) => QUESTION_MAP.has(id));
    if (!ids.length) return null;
    const idSet = new Set(ids);
    const answers = {};
    if (raw.answers && typeof raw.answers === "object") {
      for (const [id, entry] of Object.entries(raw.answers)) {
        if (!idSet.has(id) || !entry || typeof entry !== "object") continue;
        const selected = uniqueSorted(
          (Array.isArray(entry.selected) ? entry.selected : []).filter((letter) =>
            /^[A-F]$/.test(letter),
          ),
        );
        const question = QUESTION_MAP.get(id);
        const answer = uniqueSorted(
          (Array.isArray(entry.answer) ? entry.answer : []).filter((letter) => {
            if (typeof letter !== "string" || !/^[A-F]$/.test(letter)) return false;
            return letter.charCodeAt(0) - 65 < (question?.options.length || 0);
          }),
        );
        answers[id] = {
          selected,
          correct: Boolean(entry.correct),
          at: Math.max(0, Number(entry.at) || 0),
          answer: answer.length ? answer : (question?.answer || []).slice(),
          answerSource:
            answer.length && entry.answerSource === "custom" ? "custom" : "original",
        };
      }
    }
    const drafts = {};
    if (raw.drafts && typeof raw.drafts === "object") {
      for (const [id, letters] of Object.entries(raw.drafts)) {
        if (!idSet.has(id) || !Array.isArray(letters)) continue;
        const selected = uniqueSorted(letters.filter((letter) => /^[A-F]$/.test(letter)));
        if (selected.length) drafts[id] = selected;
      }
    }
    return {
      id: typeof raw.id === "string" && raw.id ? raw.id : `session-${Date.now()}`,
      title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : "练习",
      mode: Object.hasOwn(MODE_META, raw.mode) ? raw.mode : "random",
      ids,
      index: clampIndex(raw.index, ids.length),
      answers,
      drafts,
      elapsedMs: Math.max(0, Number(raw.elapsedMs) || 0),
      paused: Boolean(raw.paused),
      createdAt: Math.max(0, Number(raw.createdAt) || Date.now()),
      updatedAt: Math.max(0, Number(raw.updatedAt) || Date.now()),
    };
  }

  function sanitizeSummary(raw) {
    if (!raw || typeof raw !== "object") return null;
    const total = Math.max(0, Math.floor(Number(raw.total) || 0));
    if (!total) return null;
    const wrongIds = Array.isArray(raw.wrongIds)
      ? raw.wrongIds.filter((id) => QUESTION_MAP.has(id))
      : [];
    const unansweredIds = Array.isArray(raw.unansweredIds)
      ? raw.unansweredIds.filter((id) => QUESTION_MAP.has(id))
      : [];
    return {
      id: typeof raw.id === "string" && raw.id ? raw.id : `summary-${Date.now()}`,
      title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : "练习结果",
      finishedAt: Math.max(0, Number(raw.finishedAt) || Date.now()),
      total,
      answered: Math.max(0, Math.min(total, Math.floor(Number(raw.answered) || 0))),
      correct: Math.max(0, Math.min(total, Math.floor(Number(raw.correct) || 0))),
      wrong: Math.max(0, Math.min(total, Math.floor(Number(raw.wrong) || wrongIds.length))),
      unanswered: Math.max(
        0,
        Math.min(total, Math.floor(Number(raw.unanswered) || unansweredIds.length)),
      ),
      scoreRate: Math.max(0, Math.min(100, Math.floor(Number(raw.scoreRate) || 0))),
      elapsedMs: Math.max(0, Number(raw.elapsedMs) || 0),
      wrongIds,
      unansweredIds,
      weakChapters: Array.isArray(raw.weakChapters)
        ? raw.weakChapters
            .map((item) => ({
              id: Number(item.id),
              title: typeof item.title === "string" ? item.title : "",
              count: Math.max(1, Math.floor(Number(item.count) || 1)),
            }))
            .filter((item) => CHAPTER_MAP.has(item.id))
            .slice(0, 4)
        : [],
    };
  }

  function stableHistoryId(entry) {
    const source = [
      Math.max(0, Number(entry?.finishedAt) || 0),
      typeof entry?.title === "string" ? entry.title.trim() : "",
      Math.max(1, Math.floor(Number(entry?.total) || 1)),
      Math.max(0, Math.floor(Number(entry?.answered) || 0)),
      Math.max(0, Math.floor(Number(entry?.correct) || 0)),
    ].join("|");
    let hash = 2166136261;
    for (let i = 0; i < source.length; i++) {
      hash ^= source.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return `history-${(hash >>> 0).toString(36)}`;
  }

  function sanitizeHistory(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((entry) => entry && typeof entry === "object" && Number(entry.total) > 0)
      .map((entry) => ({
        id: typeof entry.id === "string" && entry.id ? entry.id : stableHistoryId(entry),
        title: typeof entry.title === "string" ? entry.title : "练习",
        finishedAt: Math.max(0, Number(entry.finishedAt) || Date.now()),
        total: Math.max(1, Math.floor(Number(entry.total) || 1)),
        answered: Math.max(0, Math.floor(Number(entry.answered) || 0)),
        correct: Math.max(0, Math.floor(Number(entry.correct) || 0)),
        scoreRate: Math.max(0, Math.min(100, Math.floor(Number(entry.scoreRate) || 0))),
        elapsedMs: Math.max(0, Number(entry.elapsedMs) || 0),
      }))
      .slice(0, MAX_HISTORY);
  }

  function sanitizeState(raw) {
    const base = defaultState();
    if (!raw || typeof raw !== "object") return base;
    base.clearedAt = Math.max(0, Number(raw.clearedAt) || 0);
    base.wrongClearedAt = Math.max(0, Number(raw.wrongClearedAt) || 0);
    base.sessionClearedAt = Math.max(0, Number(raw.sessionClearedAt) || 0);
    base.planner = sanitizePlanner(raw.planner);
    base.progress = sanitizeProgress(raw.progress);
    base.wrongBook = sanitizeWrongBook(raw.wrongBook);
    base.removedWrong = sanitizeRemovedWrong(raw.removedWrong);
    base.favoriteState = sanitizeFavoriteState(raw.favoriteState);
    const favoriteIds = [
      ...(Array.isArray(raw.favorites)
        ? raw.favorites.filter((id) => QUESTION_MAP.has(id))
        : []),
      ...Object.entries(base.favoriteState)
        .filter(([, entry]) => entry.active)
        .map(([id]) => id),
    ];
    base.favorites = [
      ...new Set(
        favoriteIds.filter(
          (id) => base.favoriteState[id]?.active !== false,
        ),
      ),
    ];
    base.activeSession = sanitizeSession(raw.activeSession);
    base.lastSummary = sanitizeSummary(raw.lastSummary);
    base.history = sanitizeHistory(raw.history);
    base.slain = sanitizeSlain(raw.slain);
    base.suspicions = sanitizeSuspicions(raw.suspicions);
    return base;
  }

  function loadStoredState(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return { exists: false, state: defaultState() };
      return { exists: true, state: sanitizeState(JSON.parse(raw)) };
    } catch {
      return { exists: false, state: defaultState() };
    }
  }

  let state = loadStoredState(GUEST_STORE_KEY).state;

  const runtime = {
    view: "start",
    plannerModeWithSession: false,
    runningSince: null,
    timerId: 0,
    toastTimer: 0,
    syncTimer: 0,
    authMode: "login",
    doubtId: null,
    library: {
      query: "",
      chapter: "all",
      type: "all",
      source: "all",
      sort: "chapter",
      onlyFavorite: false,
      onlyWrong: false,
      visibleCount: LIB_PAGE_SIZE,
      expanded: new Set(),
    },
    wrongFilter: "open",
  };

  const mergeStates = createStateMerger({
    sanitizeState,
    maxHistory: MAX_HISTORY,
  });

  function accountStoreKey(userId) {
    return `${ACCOUNT_STORE_PREFIX}${userId}`;
  }

  function currentStoreKey() {
    return cloud.user?.id ? accountStoreKey(cloud.user.id) : GUEST_STORE_KEY;
  }

  function persistLocalState() {
    try {
      localStorage.setItem(currentStoreKey(), JSON.stringify(state));
      return true;
    } catch {
      toast("浏览器无法保存学习记录，本次操作仍可继续。");
      return false;
    }
  }

  function saveState() {
    persistLocalState();
    scheduleCloudSync();
  }

  function toast(message) {
    const node = $("toast");
    if (!node) return;
    node.textContent = message;
    node.classList.add("is-show");
    window.clearTimeout(runtime.toastTimer);
    runtime.toastTimer = window.setTimeout(() => node.classList.remove("is-show"), 2400);
  }

  function isSlain(id) {
    return state.slain?.[id]?.active === true;
  }

  function getSuspicion(id) {
    const entry = state.suspicions?.[id];
    return entry?.active && Array.isArray(entry.answer) && entry.answer.length
      ? entry
      : null;
  }

  function customAnswerDiffers(question, letters) {
    return Array.isArray(letters) && !arraysEqual(letters, question.answer);
  }

  function answerForQuestion(question) {
    const suspicion = getSuspicion(question.id);
    if (!suspicion) {
      return { answer: question.answer.slice(), source: "original" };
    }
    return {
      answer: suspicion.answer.slice(),
      source: customAnswerDiffers(question, suspicion.answer)
        ? "custom"
        : "original",
    };
  }

  function activeFavoriteIds() {
    return state.favorites.filter((id) => QUESTION_MAP.has(id) && !isSlain(id));
  }

  function accountDisplayName(user = cloud.user) {
    if (!user) return "登录 / 注册";
    return (
      user.user_metadata?.display_name ||
      (user.email ? user.email.split("@")[0] : "") ||
      "已登录"
    );
  }

  function syncOutcomeToast(result) {
    if (!result?.ok) return "云端同步未完成，本机记录已保留";
    if (result.reason === "reset") return "已采用较新的清空记录";
    if (result.primary === "remote") {
      return "已登录，以云端更高进度为主并合并本机历史";
    }
    return "已登录，本机进度已上传并合并云端历史";
  }

  function renderCloudChrome() {
    const configured = cloud.configured;
    const signedIn = Boolean(cloud.user);
    const accountButton = $("account-btn");
    if (accountButton) {
      accountButton.hidden = !configured;
      accountButton.classList.toggle("is-signed-in", signedIn);
      accountButton.title = signedIn
        ? "查看账号与同步状态"
        : "登录并同步学习记录";
      $("account-label").textContent = signedIn
        ? accountDisplayName()
        : "登录 / 注册";
    }

    let syncText = "学习记录仅保存在本机";
    let syncClass = "";
    if (!configured) {
      syncText = "学习记录仅保存在本机";
    } else if (signedIn) {
      if (cloud.syncing) {
        syncText = "正在同步到云端…";
        syncClass = "is-syncing";
      } else if (cloud.lastError) {
        syncText = "云端同步失败 · 本机已保留";
        syncClass = "is-error";
      } else if (cloud.lastSyncAt) {
        syncText = `云端已同步 · ${formatDateTime(cloud.lastSyncAt)}`;
        syncClass = "is-synced";
      } else {
        syncText = "已登录 · 等待同步";
        syncClass = "is-syncing";
      }
    }
    const syncState = $("sync-state");
    if (syncState) syncState.className = `mt-local-state ${syncClass}`.trim();
    if ($("sync-label")) $("sync-label").textContent = syncText;

    const dataSync = $("data-sync");
    if (dataSync) {
      dataSync.hidden = !configured;
      dataSync.disabled = cloud.syncing;
      $("data-sync-label").textContent = signedIn
        ? cloud.syncing
          ? "同步中…"
          : "立即同步"
        : "登录同步";
    }

    if ($("account-dialog")?.open) renderAccountDialog();
  }

  function setAuthMessage(message, kind = "") {
    const node = $("auth-message");
    if (!node) return;
    node.textContent = message || "";
    node.classList.toggle("is-ok", kind === "ok");
  }

  function syncAuthFormChrome(clearMessage = false) {
    const registering = runtime.authMode === "register";
    $("account-kicker").textContent = registering ? "Create account" : "Account";
    $("account-title").textContent = registering ? "创建账号" : "登录同步";
    $("auth-submit").textContent = registering ? "注册并同步" : "登录并同步";
    $("auth-switch").textContent = registering
      ? "已有账号？直接登录"
      : "还没有账号？创建一个";
    $("auth-nickname-field").hidden = !registering;
    $("auth-password").autocomplete = registering
      ? "new-password"
      : "current-password";
    if (clearMessage) setAuthMessage("");
  }

  function renderAccountDialog() {
    const signedIn = Boolean(cloud.user);
    $("account-signed-out").hidden = signedIn;
    $("account-signed-in").hidden = !signedIn;
    if (!signedIn) {
      syncAuthFormChrome(false);
      return;
    }

    $("account-kicker").textContent = "Account";
    $("account-title").textContent = "账号与同步";
    $("account-name").textContent = accountDisplayName();
    $("account-email").textContent = cloud.user.email || cloud.user.id;
    const metrics = progressMetrics(state);
    $("account-sync-status").textContent = cloud.syncing
      ? "正在同步…"
      : cloud.lastError
        ? "同步失败，本机记录已保留"
        : cloud.lastSyncAt
          ? "云端已同步"
          : "等待首次同步";
    $("account-sync-detail").textContent =
      `当前进度：覆盖 ${metrics.seen} / ${QUESTIONS.length} 题 · 累计作答 ${metrics.attempts} 次 · 答对 ${metrics.right} 次。`;
    let outcome = "";
    if (cloud.lastOutcome) {
      const info = cloud.lastOutcome;
      if (info.reason === "reset") {
        outcome = "最近一次同步以较新的清空记录为准。";
      } else if (info.primary === "remote") {
        outcome =
          `最近合并以云端进度为主（云端覆盖 ${info.remoteMetrics.seen} 题，本机覆盖 ${info.localMetrics.seen} 题），双方历史已保留。`;
      } else {
        outcome =
          `最近合并以本机进度为主（本机覆盖 ${info.localMetrics.seen} 题，云端覆盖 ${info.remoteMetrics.seen} 题），双方历史已上传。`;
      }
      if (info.at) outcome += ` ${formatDateTime(info.at)}`;
    } else if (cloud.lastError) {
      outcome = cloud.lastError;
    }
    $("account-last-outcome").textContent = outcome;
    $("account-sync-now").disabled = cloud.syncing;
  }

  function openAuthDialog() {
    if (!cloud.configured) {
      toast("云端同步暂未配置，学习记录仍保存在本机");
      return;
    }
    if (!cloud.sb) {
      toast("正在连接云端，请稍后再试");
      return;
    }
    runtime.authMode = "login";
    $("auth-form").reset();
    $("auth-submit").disabled = false;
    syncAuthFormChrome(true);
    $("account-dialog").showModal();
    window.setTimeout(() => {
      try {
        $("auth-email").focus();
      } catch {}
    }, 40);
  }

  function openAccountDialog() {
    if (!cloud.user) {
      openAuthDialog();
      return;
    }
    renderAccountDialog();
    $("account-dialog").showModal();
  }

  function scheduleCloudSync(delay = 900) {
    if (!cloud.configured || !cloud.sb || !cloud.user) return;
    if (cloud.syncing) {
      cloud.needsSync = true;
      return;
    }
    window.clearTimeout(runtime.syncTimer);
    runtime.syncTimer = window.setTimeout(() => {
      runtime.syncTimer = 0;
      void runCloudSync({ reason: "auto" });
    }, delay);
  }

  async function runCloudSync({ reason = "auto", wait = false } = {}) {
    if (!cloud.configured || !cloud.sb || !cloud.user) {
      return { ok: false, reason: "signed-out" };
    }
    if (cloud.syncPromise) {
      cloud.needsSync = true;
      if (!wait) return { ok: false, reason: "busy" };
      try {
        await cloud.syncPromise;
      } catch {}
      return runCloudSync({ reason, wait: false });
    }

    const userId = cloud.user.id;
    const sb = cloud.sb;
    window.clearTimeout(runtime.syncTimer);
    runtime.syncTimer = 0;
    cloud.syncing = true;
    cloud.needsSync = false;
    cloud.lastError = "";
    renderCloudChrome();

    const work = (async () => {
      try {
        const { data, error } = await sb
          .from(SYNC_TABLE)
          .select("payload")
          .eq("user_id", userId)
          .maybeSingle();
        if (error) throw error;
        if (cloud.user?.id !== userId) {
          return { ok: false, reason: "account-changed" };
        }

        const remoteState = data?.payload
          ? sanitizeState(data.payload)
          : defaultState();
        const localState = sanitizeState(state);
        const merged = mergeStates(localState, remoteState);
        const previousSessionId = state.activeSession?.id || null;
        state = merged.state;
        if ((state.activeSession?.id || null) !== previousSessionId) {
          runtime.runningSince = null;
        }
        persistLocalState();
        renderActiveView();

        const metrics = progressMetrics(state);
        const syncedAt = new Date().toISOString();
        if (cloud.user?.id !== userId) {
          return { ok: false, reason: "account-changed" };
        }
        const { error: upsertError } = await sb.from(SYNC_TABLE).upsert(
          {
            user_id: userId,
            payload: state,
            schema_version: SYNC_SCHEMA_VERSION,
            seen_count: metrics.seen,
            attempts: metrics.attempts,
            updated_at: syncedAt,
          },
          { onConflict: "user_id" },
        );
        if (upsertError) throw upsertError;
        if (cloud.user?.id !== userId) {
          return { ok: false, reason: "account-changed" };
        }

        const syncTime = Date.parse(syncedAt) || Date.now();
        cloud.lastSyncAt = syncTime;
        cloud.lastError = "";
        cloud.lastOutcome = { ...merged, at: syncTime };
        return { ok: true, ...merged, at: syncTime };
      } catch (error) {
        const message = friendlyAuthError(error);
        if (cloud.user?.id === userId) cloud.lastError = message;
        if (reason === "manual") toast(`同步失败：${message}`);
        return { ok: false, reason: "error", error: message };
      }
    })();

    cloud.syncPromise = work;
    try {
      return await work;
    } finally {
      if (cloud.syncPromise === work) {
        cloud.syncPromise = null;
        cloud.syncing = false;
        renderCloudChrome();
        if (cloud.user) {
          if (cloud.needsSync) {
            cloud.needsSync = false;
            scheduleCloudSync(100);
          }
        }
      }
    }
  }

  function accountLocalCandidate(userId) {
    const cached = loadStoredState(accountStoreKey(userId));
    const guest = loadStoredState(GUEST_STORE_KEY);
    let candidate = cached.exists ? cached.state : defaultState();
    if (guest.exists) {
      candidate = mergeStates(candidate, guest.state).state;
    }
    return candidate;
  }

  function activateCloudUser(user) {
    if (!user || !cloud.sb) {
      return Promise.resolve({ ok: false, reason: "unavailable" });
    }
    if (
      cloud.user?.id === user.id &&
      cloud.activeFor === user.id &&
      !cloud.activationPromise
    ) {
      cloud.user = user;
      renderCloudChrome();
      return Promise.resolve({ ok: true, already: true });
    }
    if (
      cloud.activatingFor === user.id &&
      cloud.activationPromise
    ) {
      return cloud.activationPromise;
    }

    cloud.activatingFor = user.id;
    cloud.activationPromise = (async () => {
      const previousSync = cloud.syncPromise;
      if (previousSync) {
        try {
          await previousSync;
        } catch {}
      }
      checkpointTimer();
      persistLocalState();
      window.clearTimeout(runtime.syncTimer);
      runtime.syncTimer = 0;
      runtime.runningSince = null;
      runtime.plannerModeWithSession = false;
      hidePauseVeil();

      cloud.user = user;
      cloud.lastSyncAt = 0;
      cloud.lastError = "";
      cloud.lastOutcome = null;
      cloud.needsSync = false;
      state = accountLocalCandidate(user.id);
      persistLocalState();
      renderActiveView();

      const result = await runCloudSync({ reason: "login", wait: true });
      cloud.activeFor = user.id;
      renderCloudChrome();
      return result;
    })().finally(() => {
      if (cloud.activatingFor === user.id) {
        cloud.activatingFor = null;
        cloud.activationPromise = null;
      }
    });
    return cloud.activationPromise;
  }

  function handleAuthUser(user) {
    if (!user) {
      deactivateCloudUser(false);
      return Promise.resolve({ ok: true, reason: "signed-out" });
    }
    if (cloud.user?.id === user.id && cloud.activeFor === user.id) {
      cloud.user = user;
      renderCloudChrome();
      return Promise.resolve({ ok: true, already: true });
    }
    return activateCloudUser(user);
  }

  function deactivateCloudUser(announce = false) {
    window.clearTimeout(runtime.syncTimer);
    runtime.syncTimer = 0;
    if (cloud.user) {
      checkpointTimer();
      persistLocalState();
    }
    cloud.user = null;
    cloud.activeFor = null;
    cloud.activatingFor = null;
    cloud.activationPromise = null;
    cloud.lastSyncAt = 0;
    cloud.lastError = "";
    cloud.lastOutcome = null;
    cloud.needsSync = false;
    cloud.syncing = false;
    runtime.runningSince = null;
    runtime.plannerModeWithSession = false;
    hidePauseVeil();
    state = loadStoredState(GUEST_STORE_KEY).state;
    renderActiveView();
    if (announce) toast("已退出登录，本机记录仍保留");
  }

  async function initAuth() {
    cloud.configured = isConfigured();
    if (!cloud.configured) {
      renderCloudChrome();
      return;
    }
    try {
      const sb = await getSupabase();
      if (!sb) {
        cloud.lastError = "云端客户端加载失败";
        renderCloudChrome();
        return;
      }
      cloud.sb = sb;
      sb.auth.onAuthStateChange((event, session) => {
        if (event === "INITIAL_SESSION") return;
        const user = session?.user || null;
        if (event === "SIGNED_OUT" || !user) {
          deactivateCloudUser(false);
          return;
        }
        void handleAuthUser(user);
      });
      const { data, error } = await sb.auth.getSession();
      if (error) throw error;
      await handleAuthUser(data.session?.user || null);
    } catch (error) {
      cloud.lastError = friendlyAuthError(error);
      renderCloudChrome();
    }
  }

  async function signOutAccount() {
    if (!cloud.sb) return;
    const button = $("account-signout");
    button.disabled = true;
    try {
      const { error } = await cloud.sb.auth.signOut();
      if (error) throw error;
      if ($("account-dialog").open) $("account-dialog").close();
      deactivateCloudUser(true);
    } catch (error) {
      toast(`退出失败：${friendlyAuthError(error)}`);
    } finally {
      button.disabled = false;
    }
  }

  async function syncNowFromUi() {
    if (!cloud.user) {
      openAuthDialog();
      return;
    }
    if (!cloud.sb) {
      toast("云端客户端暂不可用，本机记录已保留");
      return;
    }
    toast("正在同步学习记录…");
    const result = await runCloudSync({ reason: "manual", wait: true });
    if (result?.ok) toast(syncOutcomeToast(result));
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    if (!cloud.sb) {
      setAuthMessage("云端客户端暂不可用，本机记录仍保留。");
      return;
    }
    const email = $("auth-email").value.trim();
    const password = $("auth-password").value;
    if (!email || !password) {
      setAuthMessage("请填写邮箱和密码。");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAuthMessage("邮箱格式看起来不对。");
      return;
    }
    if (password.length < 6) {
      setAuthMessage("密码至少 6 位。");
      return;
    }

    const button = $("auth-submit");
    const registering = runtime.authMode === "register";
    button.disabled = true;
    setAuthMessage(registering ? "正在注册…" : "正在登录…", "ok");
    try {
      if (registering) {
        const nickname = $("auth-nickname").value.trim();
        const { data, error } = await cloud.sb.auth.signUp({
          email,
          password,
          options: nickname ? { data: { display_name: nickname } } : {},
        });
        if (error) throw error;
        if (!data.session) {
          setAuthMessage(
            "注册成功，请先到邮箱点击确认链接，再回来登录。",
            "ok",
          );
          return;
        }
        const user = data.session.user || data.user;
        const result = await activateCloudUser(user);
        if ($("account-dialog").open) $("account-dialog").close();
        toast(
          result?.ok
            ? "注册成功，学习记录已上传并合并"
            : "注册成功，已登录；云端同步稍后重试",
        );
      } else {
        const { data, error } = await cloud.sb.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        const user = data.session?.user || data.user;
        const result = await activateCloudUser(user);
        if ($("account-dialog").open) $("account-dialog").close();
        toast(syncOutcomeToast(result));
      }
    } catch (error) {
      setAuthMessage(friendlyAuthError(error));
    } finally {
      button.disabled = false;
    }
  }

  function renderDoubtOptions(question, selectedLetters) {
    const selected = new Set(selectedLetters);
    const original = new Set(question.answer);
    const inputType = question.type === "multiple" ? "checkbox" : "radio";
    return question.options
      .map((option, index) => {
        const letter = String.fromCharCode(65 + index);
        const checked = selected.has(letter);
        return `<label class="mt-doubt-option">
          <input type="${inputType}" name="doubt-answer" value="${letter}" ${checked ? "checked" : ""}>
          <span class="mt-doubt-letter">${letter}</span>
          <span class="mt-doubt-option-text">${esc(option)}</span>
          <em class="mt-doubt-original-mark">${original.has(letter) ? "原答案" : ""}</em>
        </label>`;
      })
      .join("");
  }

  function openDoubtDialog(id) {
    const question = QUESTION_MAP.get(id);
    if (!question) return;
    runtime.doubtId = id;
    const suspicion = getSuspicion(id);
    const selected = suspicion ? suspicion.answer : question.answer;
    $("doubt-stem").textContent = question.stem;
    $("doubt-original-answer").textContent = question.answer.join("");
    $("doubt-original-text").textContent = selectedOptionText(question, question.answer);
    $("doubt-options").innerHTML = renderDoubtOptions(question, selected);
    $("doubt-note").value = suspicion?.note || "";
    $("doubt-remove").hidden = !suspicion;
    $("doubt-save").textContent = suspicion ? "更新自定答案" : "保存自定答案";
    $("doubt-message").textContent = "";
    $("doubt-dialog").showModal();
    window.setTimeout(() => {
      const input = $("doubt-options").querySelector("input:checked");
      if (input) {
        try {
          input.focus();
        } catch {}
      }
    }, 40);
  }

  function closeDoubtDialog() {
    if ($("doubt-dialog").open) $("doubt-dialog").close();
    runtime.doubtId = null;
  }

  function saveDoubtFromForm() {
    const id = runtime.doubtId;
    const question = QUESTION_MAP.get(id);
    if (!question) return;
    const answer = uniqueSorted(
      [...$("doubt-options").querySelectorAll("input:checked")].map(
        (input) => input.value,
      ),
    );
    if (!answer.length) {
      $("doubt-message").textContent = "至少选择一个自定答案，或取消后保持原题库答案。";
      return;
    }
    const note = $("doubt-note").value.trim().slice(0, 240);
    state.suspicions[id] = {
      active: true,
      answer,
      note,
      updatedAt: Date.now(),
    };
    saveState();
    closeDoubtDialog();
    toast(
      customAnswerDiffers(question, answer)
        ? "已保存自定答案；之后按自定答案判分，原题库与历史保留"
        : "已标记存疑；后续练习仍按原题库答案判分",
    );
    renderActiveView();
  }

  function removeDoubt(id = runtime.doubtId) {
    if (!id || !QUESTION_MAP.has(id)) return;
    state.suspicions[id] = {
      active: false,
      answer: [],
      note: "",
      updatedAt: Date.now(),
    };
    saveState();
    if (runtime.doubtId === id) closeDoubtDialog();
    toast("已移除存疑，后续练习恢复原题库答案");
    renderActiveView();
  }

  function setSlain(id, active) {
    if (!QUESTION_MAP.has(id)) return;
    const next = typeof active === "boolean" ? active : !isSlain(id);
    if (next === isSlain(id)) return;
    state.slain[id] = { active: next, updatedAt: Date.now() };
    saveState();
    toast(
      next
        ? "已斩题：后续组卷不再出现，历史记录保留"
        : "已恢复练习：后续组卷会重新纳入",
    );
    renderActiveView();
  }

  function confirmDialog({ title, message, okText = "确认", danger = false }) {
    const dialog = $("confirm-dialog");
    const okButton = $("confirm-ok");
    $("confirm-title").textContent = title || "确认操作";
    $("confirm-message").textContent = message || "";
    okButton.textContent = okText;
    okButton.classList.toggle("is-danger", danger);
    dialog.returnValue = "";
    return new Promise((resolve) => {
      const onClose = () => {
        dialog.removeEventListener("close", onClose);
        resolve(dialog.returnValue === "ok");
      };
      dialog.addEventListener("close", onClose);
      dialog.showModal();
    });
  }

  function isFavorite(id) {
    return state.favorites.includes(id);
  }

  function toggleFavorite(id) {
    if (!QUESTION_MAP.has(id)) return false;
    const now = Date.now();
    if (isFavorite(id)) {
      state.favorites = state.favorites.filter((entry) => entry !== id);
      state.favoriteState[id] = { active: false, updatedAt: now };
      toast("已取消收藏");
      return false;
    }
    if (!state.favorites.includes(id)) state.favorites.push(id);
    state.favoriteState[id] = { active: true, updatedAt: now };
    toast("已收藏，可在“错题与统计”集中练习");
    return true;
  }

  function chapterTitle(id) {
    return CHAPTER_MAP.get(Number(id))?.title || "未分类";
  }

  function sourceBadges(question) {
    return question.sources
      .map(
        (code) =>
          `<span class="mt-source mt-source--${esc(code)}">${esc(SOURCES[code]?.label || code)}</span>`,
      )
      .join("");
  }

  function typePill(type) {
    return `<span class="mt-pill">${esc(TYPE_LABEL[type] || type)}</span>`;
  }

  function selectedOptionText(question, letters) {
    return letters
      .map((letter) => {
        const index = letter.charCodeAt(0) - 65;
        return `${letter}. ${question.options[index] || ""}`;
      })
      .join("；");
  }

  function explanationHtml(question, compact = false, answerContext = null) {
    const chapter = chapterTitle(question.chapter);
    const answer = answerContext?.answer?.length
      ? answerContext.answer
      : question.answer;
    const isCustom = answerContext?.source === "custom";
    const fallbackLabel = isCustom ? "自定答案要点" : "答案要点";
    const answerPoints = selectedOptionText(question, answer);
    const realExplanation = question.explanation
      ? `<p>${nl2br(question.explanation)}</p>`
      : "";
    const fallback = !question.explanation
      ? `<p><strong>${fallbackLabel}：</strong>${esc(answerPoints)}。</p><p>原题库未附详细解析，建议回到“${esc(chapter)}”核对教材对应知识点。</p>`
      : realExplanation;
    const note = question.note
      ? `<div class="mt-feedback__note"><strong>说明：</strong>${nl2br(question.note)}</div>`
      : "";
    if (compact) return `${fallback}${note}`;
    return `<span class="mt-feedback__label">${question.explanation ? "解析" : fallbackLabel}</span>${fallback}${note}`;
  }

  function computeStats() {
    const progressEntries = Object.entries(state.progress).filter(
      ([, entry]) => entry.attempts > 0,
    );
    const seen = progressEntries.length;
    const attempts = progressEntries.reduce(
      (sum, [, entry]) => sum + entry.attempts,
      0,
    );
    const right = progressEntries.reduce((sum, [, entry]) => sum + entry.right, 0);
    const accuracy = attempts ? Math.round((right / attempts) * 100) : null;
    const wrongTodo = Object.entries(state.wrongBook).filter(
      ([id, entry]) => !entry.mastered && !isSlain(id),
    ).length;
    const masteredCount = Object.entries(state.wrongBook).filter(
      ([id, entry]) => entry.mastered && !isSlain(id),
    ).length;
    const doubtCount = Object.entries(state.suspicions).filter(
      ([id, entry]) =>
        QUESTION_MAP.has(id) && entry.active && entry.answer.length > 0,
    ).length;
    const slainCount = Object.entries(state.slain).filter(
      ([id, entry]) => QUESTION_MAP.has(id) && entry.active,
    ).length;
    return {
      seen,
      attempts,
      right,
      accuracy,
      wrongTodo,
      masteredCount,
      favoriteCount: activeFavoriteIds().length,
      doubtCount,
      slainCount,
    };
  }

  function wrongTodoIds() {
    return Object.entries(state.wrongBook)
      .filter(([id, entry]) => !entry.mastered && !isSlain(id))
      .sort((a, b) => b[1].lastWrongAt - a[1].lastWrongAt)
      .map(([id]) => id)
      .filter((id) => QUESTION_MAP.has(id));
  }

  function renderLiveStrip() {
    const stats = computeStats();
    const rawProgressRate = (stats.seen / QUESTIONS.length) * 100;
    const progressRate = stats.seen
      ? rawProgressRate < 1
        ? rawProgressRate.toFixed(1)
        : Math.round(rawProgressRate)
      : 0;
    const barValue = stats.seen ? Math.max(0.4, rawProgressRate) : 0;
    const accuracyText = stats.accuracy === null ? "—" : `${stats.accuracy}%`;
    $("live-strip").innerHTML = `
      <div class="mt-live-cell">
        <span>已练题目</span>
        <strong>${stats.seen}<small> / ${QUESTIONS.length}</small></strong>
        <em>覆盖 ${progressRate}% 的题库</em>
        <div class="mt-live-cell__bar" style="--value:${barValue}%"><i></i></div>
      </div>
      <div class="mt-live-cell">
        <span>累计正确率</span>
        <strong>${accuracyText}</strong>
        <em>${stats.attempts ? `已作答 ${stats.attempts} 次` : "完成一次练习后开始统计"}</em>
      </div>
      <div class="mt-live-cell">
        <span>待攻克错题</span>
        <strong>${stats.wrongTodo}<small> 题</small></strong>
        <em>${stats.wrongTodo ? "答对后自动标记为已掌握" : "当前没有待攻克错题"}</em>
      </div>
      <div class="mt-live-cell">
        <span>收藏重点</span>
        <strong>${stats.favoriteCount}<small> 题</small></strong>
        <em>${stats.favoriteCount ? "可随时组成收藏专项练习" : "在题目右上角点击收藏"}</em>
      </div>`;
  }

  function updateTabChrome() {
    const stats = computeStats();
    const badge = $("tab-wrong-count");
    badge.hidden = stats.wrongTodo === 0;
    badge.textContent = stats.wrongTodo > 99 ? "99+" : String(stats.wrongTodo);

    document.querySelectorAll(".mt-tab[data-view]").forEach((button) => {
      const active = button.dataset.view === runtime.view;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });
    $("view-start").hidden = runtime.view !== "start";
    $("view-library").hidden = runtime.view !== "library";
    $("view-progress").hidden = runtime.view !== "progress";
  }

  function plannerBasePool() {
    const planner = state.planner;
    const chapters = new Set(planner.chapters);
    const types = new Set(planner.types);
    const sources = new Set(planner.sources);
    return QUESTIONS.filter((question) => {
      if (isSlain(question.id)) return false;
      if (chapters.size && !chapters.has(question.chapter)) return false;
      if (types.size && !types.has(question.type)) return false;
      if (sources.size && !question.sources.some((code) => sources.has(code))) return false;
      return true;
    });
  }

  function filterByMode(pool, mode) {
    if (mode === "wrong") {
      return pool.filter((question) => {
        const entry = state.wrongBook[question.id];
        return entry && !entry.mastered;
      });
    }
    if (mode === "unseen") {
      return pool.filter((question) => !state.progress[question.id]?.attempts);
    }
    if (mode === "favorite") {
      const favorites = new Set(state.favorites);
      return pool.filter((question) => favorites.has(question.id));
    }
    return pool;
  }

  function plannerPool() {
    return filterByMode(plannerBasePool(), state.planner.mode);
  }

  function shuffle(values) {
    const copy = [...values];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const target = Math.floor(Math.random() * (index + 1));
      [copy[index], copy[target]] = [copy[target], copy[index]];
    }
    return copy;
  }

  function chooseSessionQuestions(pool) {
    const requested = state.planner.count;
    const limit = requested === 0 ? pool.length : Math.min(requested, pool.length);
    if (!limit) return [];
    const mode = state.planner.mode;

    if (mode === "random") {
      return shuffle(pool).slice(0, limit).map((question) => question.id);
    }
    if (mode === "sequential") {
      if (limit >= pool.length) return pool.map((question) => question.id);
      let start = pool.findIndex((question) => !state.progress[question.id]?.attempts);
      if (start < 0) start = 0;
      const rotated = [...pool.slice(start), ...pool.slice(0, start)];
      return rotated.slice(0, limit).map((question) => question.id);
    }
    if (mode === "wrong") {
      const sorted = [...pool].sort((a, b) => {
        const entryA = state.wrongBook[a.id] || {};
        const entryB = state.wrongBook[b.id] || {};
        return (
          (entryB.count || 0) - (entryA.count || 0) ||
          (entryB.lastWrongAt || 0) - (entryA.lastWrongAt || 0)
        );
      });
      return sorted.slice(0, limit).map((question) => question.id);
    }
    return pool.slice(0, limit).map((question) => question.id);
  }

  function resumeCardHtml(session) {
    const counts = sessionCounts(session);
    const progress = session.ids.length
      ? Math.round((counts.answered / session.ids.length) * 100)
      : 0;
    return `
      <section class="mt-resume-card">
        <div class="mt-resume-card__main">
          <div>
            <p class="mono-label">In progress</p>
            <h2>${esc(session.title)}</h2>
            <p>已答 ${counts.answered} / ${session.ids.length} 题 · 已完成 ${progress}% · 答对 ${counts.correct} 题 · 用时 ${formatDuration(sessionElapsed(session))}</p>
          </div>
          <div class="mt-resume-actions">
            <button class="btn btn--primary btn--sm" type="button" data-action="resume-active">
              ${icon("play")}继续作答
            </button>
            <button class="btn btn--ghost btn--sm" type="button" data-action="discard-active">放弃本轮</button>
          </div>
        </div>
      </section>`;
  }

  function summaryCardHtml(summary) {
    const weak =
      summary.weakChapters.length > 0
        ? summary.weakChapters
            .map((item) => `${item.title} ${item.count} 题`)
            .join(" · ")
        : "本轮没有明显薄弱章节";
    const wrongList = summary.wrongIds
      .slice(0, 5)
      .map((id) => {
        const question = QUESTION_MAP.get(id);
        return question
          ? `<li><code>${esc(id)}</code><span>${esc(question.stem)}</span></li>`
          : "";
      })
      .join("");
    const wrongBlock = wrongList
      ? `<div class="mt-result-wrong">
          <h3>本轮错题${summary.wrongIds.length > 5 ? `（另 ${summary.wrongIds.length - 5} 题）` : ""}</h3>
          <ul class="mt-result-wrong-list">${wrongList}</ul>
        </div>`
      : summary.unansweredIds.length
        ? `<div class="mt-result-wrong"><h3>还有 ${summary.unansweredIds.length} 题未作答</h3></div>`
        : "";
    return `
      <section class="mt-result-card">
        <div class="mt-result-card__head">
          <div>
            <p class="mono-label">Summary</p>
            <h2>${esc(summary.title)} · 已完成</h2>
            <p class="mt-detail-text">${summary.wrongIds.length ? "错题已自动同步到错题本。" : summary.unansweredIds.length ? "未答题不计分，可以继续补做。" : "本轮全部答对，状态很好。"}薄弱章节：${esc(weak)}。</p>
          </div>
          <div class="mt-result-card__score">
            <strong>${summary.scoreRate}%</strong>
            <span>本轮得分率</span>
          </div>
        </div>
        <div class="mt-result-stats">
          <div><b>${summary.correct} / ${summary.total}</b><span>答对题数</span></div>
          <div><b>${summary.answered} / ${summary.total}</b><span>已作答题数</span></div>
          <div><b>${summary.wrong}</b><span>答错题数</span></div>
          <div><b>${formatDuration(summary.elapsedMs)}</b><span>本轮用时</span></div>
        </div>
        ${wrongBlock}
        <div class="mt-result-actions">
          ${
            summary.wrongIds.length
              ? `<button class="btn btn--primary btn--sm" type="button" data-action="summary-wrong">${icon("rotate")}重练本轮错题</button>`
              : ""
          }
          ${
            summary.unansweredIds.length
              ? `<button class="btn ${summary.wrongIds.length ? "btn--ghost" : "btn--primary"} btn--sm" type="button" data-action="summary-unanswered">${icon("play")}补做未答题</button>`
              : ""
          }
          <button class="btn btn--ghost btn--sm" type="button" data-action="summary-dismiss">继续组卷</button>
          <button class="btn btn--ghost btn--sm" type="button" data-action="open-progress">查看错题本</button>
        </div>
      </section>`;
  }

  function renderPlanner() {
    const base = plannerBasePool();
    const pool = filterByMode(base, state.planner.mode);
    const limit = state.planner.count === 0 ? pool.length : Math.min(state.planner.count, pool.length);
    const selectedChapters = new Set(state.planner.chapters);
    const selectedTypes = new Set(state.planner.types);
    const selectedSources = new Set(state.planner.sources);
    const chapterTotal = DATA.chapters.reduce((sum, chapter) => sum + chapter.count, 0);

    const chapterButtons = [
      `<button class="mt-chapter-choice ${selectedChapters.size === 0 ? "is-active" : ""}" type="button" data-action="toggle-chapter" data-chapter="all" aria-pressed="${selectedChapters.size === 0}">
        <b>全部</b><span>全部章节</span><small>${chapterTotal}</small>
      </button>`,
      ...DATA.chapters.map((chapter) => {
        const active = selectedChapters.has(chapter.id);
        return `<button class="mt-chapter-choice ${active ? "is-active" : ""}" type="button" data-action="toggle-chapter" data-chapter="${chapter.id}" aria-pressed="${active}">
          <b>${pad2(chapter.id)}</b><span>${esc(chapter.title)}</span><small>${chapter.count}</small>
        </button>`;
      }),
    ].join("");

    const typeButtons = [
      `<button class="mt-choice ${selectedTypes.size === 0 ? "is-active" : ""}" type="button" data-action="toggle-type" data-type="all" aria-pressed="${selectedTypes.size === 0}">全部</button>`,
      ...["single", "multiple", "judge"].map((type) => {
        const active = selectedTypes.has(type);
        return `<button class="mt-choice ${active ? "is-active" : ""}" type="button" data-action="toggle-type" data-type="${type}" aria-pressed="${active}">${TYPE_LABEL[type]} ${DATA.meta.types[type]}</button>`;
      }),
    ].join("");

    const sourceButtons = [
      `<button class="mt-chip ${selectedSources.size === 0 ? "is-active" : ""}" type="button" data-action="toggle-source" data-source="all" aria-pressed="${selectedSources.size === 0}">全部来源</button>`,
      ...SOURCE_CODES.map((code) => {
        const active = selectedSources.has(code);
        return `<button class="mt-chip ${active ? "is-active" : ""}" type="button" data-action="toggle-source" data-source="${code}" aria-pressed="${active}">
          ${esc(SOURCES[code].label)}<small>${DATA.meta.sourceCounts[code] || 0}</small>
        </button>`;
      }),
    ].join("");

    const modeCounts = Object.fromEntries(
      Object.keys(MODE_META).map((mode) => [mode, filterByMode(base, mode).length]),
    );
    const modeButtons = Object.entries(MODE_META)
      .map(([mode, meta]) => {
        const active = state.planner.mode === mode;
        const count = modeCounts[mode];
        const disabled = !active && count === 0;
        return `<button class="mt-mode-card ${active ? "is-active" : ""}" type="button" data-action="set-mode" data-mode="${mode}" aria-pressed="${active}" ${disabled ? "disabled" : ""}>
          <span class="mt-mode-card__icon">${icon(meta.icon)}</span>
          <span class="mt-mode-card__body"><b>${esc(meta.label)}</b><span class="mt-mode-card__desc">${esc(meta.description)}</span></span>
          <small>${count} 题</small>
        </button>`;
      })
      .join("");

    const countOptions = COUNT_OPTIONS.map((count) => {
      const label = count === 0 ? `全部（${pool.length}）` : `${count} 题`;
      return `<option value="${count}" ${state.planner.count === count ? "selected" : ""}>${label}</option>`;
    }).join("");

    const modeDescription = MODE_META[state.planner.mode]?.description || "";
    const emptyMode = pool.length === 0;
    const topCards = [
      state.lastSummary ? summaryCardHtml(state.lastSummary) : "",
      state.activeSession ? resumeCardHtml(state.activeSession) : "",
    ].join("");

    $("planner-wrap").innerHTML = `
      <div class="mt-planner">
        ${topCards}
        <div class="mt-plan-layout">
          <div class="mt-plan-main">
            <section class="mt-plan-section">
              <div class="mt-plan-head">
                <div>
                  <p class="mono-label">Scope</p>
                  <h2>选择练习范围</h2>
                </div>
                <button class="mt-text-btn" type="button" data-action="clear-chapters">清空章节选择</button>
              </div>
              <div class="mt-choice-grid mt-chapter-grid">${chapterButtons}</div>
            </section>

            <section class="mt-plan-section">
              <div class="mt-plan-head">
                <div>
                  <p class="mono-label">Filter</p>
                  <h2>题型与来源</h2>
                </div>
                <span class="mt-pill">当前 ${base.length} 题</span>
              </div>
              <div class="mt-filter-block">
                <span class="mt-filter-label">题型 · 可多选</span>
                <div class="mt-segment">${typeButtons}</div>
              </div>
              <div class="mt-filter-block">
                <span class="mt-filter-label">题库来源 · 可多选</span>
                <div class="mt-chip-row">${sourceButtons}</div>
              </div>
            </section>

            <section class="mt-plan-section">
              <div class="mt-plan-head">
                <div>
                  <p class="mono-label">Mode</p>
                  <h2>这一轮怎么练</h2>
                </div>
              </div>
              <div class="mt-mode-grid">${modeButtons}</div>
            </section>

            <div class="mt-plan-submit">
              <div class="mt-plan-submit__summary">
                <span>当前可练 <b>${pool.length}</b> 题${limit ? `，本轮将练 <b>${limit}</b> 题` : ""}</span>
                <small>${emptyMode ? "当前筛选下没有可练习题，请调整范围或切换练习方式。" : esc(modeDescription)}</small>
              </div>
              <label class="mt-count-field">题量
                <select id="planner-count" aria-label="本轮题量">${countOptions}</select>
              </label>
              <button class="btn btn--primary mt-start-btn" type="button" data-action="start-session" ${emptyMode ? "disabled" : ""}>
                ${icon("play")}开始练习
              </button>
            </div>
          </div>

          <aside class="mt-plan-aside">
            <p class="mono-label">How it works</p>
            <h2>一个闭环</h2>
            <ul class="mt-rule-list">
              <li><span>01</span><div><b>先作答，再核对</b><p>确认后立即显示正确答案、已有解析或自动整理的答案要点。</p></div></li>
              <li><span>02</span><div><b>错题自动归档</b><p>答错立刻进入错题本；之后答对会自动标成“已掌握”。</p></div></li>
              <li><span>03</span><div><b>斩题与存疑分开</b><p>斩题不再进入后续组卷；存疑可设置自定答案，原题库与历史保留。</p></div></li>
              <li><span>04</span><div><b>暂存与云端同步</b><p>中途可暂存；登录后多设备合并，以进度更高的一方为主。</p></div></li>
            </ul>
            <div class="mt-shortcut-box">
              作答快捷键：<kbd>A</kbd>–<kbd>F</kbd> 或 <kbd>1</kbd>–<kbd>6</kbd> 选择答案，<kbd>Enter</kbd> 确认 / 下一题，<kbd>←</kbd> <kbd>→</kbd> 切题，<kbd>Esc</kbd> 暂停与恢复。
            </div>
          </aside>
        </div>
      </div>`;
  }

  function sessionAnswers(session) {
    return session.ids
      .map((id) => session.answers[id])
      .filter(Boolean);
  }

  function sessionCounts(session) {
    const answers = sessionAnswers(session);
    const correct = answers.filter((answer) => answer.correct).length;
    return {
      answered: answers.length,
      correct,
      wrong: answers.length - correct,
      accuracy: answers.length ? Math.round((correct / answers.length) * 100) : 0,
    };
  }

  function sessionElapsed(session = state.activeSession) {
    if (!session) return 0;
    const livePart = runtime.runningSince
      ? Math.max(0, Date.now() - runtime.runningSince)
      : 0;
    return Math.max(0, Number(session.elapsedMs || 0) + livePart);
  }

  function checkpointTimer() {
    if (state.activeSession && runtime.runningSince) {
      state.activeSession.elapsedMs += Math.max(0, Date.now() - runtime.runningSince);
      state.activeSession.updatedAt = Date.now();
    }
    runtime.runningSince = null;
  }

  function resumeTimer() {
    if (
      state.activeSession &&
      !state.activeSession.paused &&
      runtime.view === "start" &&
      !$("quiz-wrap").hidden &&
      !runtime.runningSince
    ) {
      runtime.runningSince = Date.now();
    }
  }

  function currentSessionQuestion() {
    if (!state.activeSession) return null;
    const id = state.activeSession.ids[state.activeSession.index];
    return QUESTION_MAP.get(id) || null;
  }

  function getSubmitted(session, id) {
    return session.answers[id] || null;
  }

  function getDraft(session, id) {
    return Array.isArray(session.drafts[id]) ? session.drafts[id] : [];
  }

  function feedbackMessage(question, selected, correct, gradingAnswer = question.answer) {
    if (correct) return "回答正确";
    if (question.type !== "multiple") return "回答错误";
    const selectedSet = new Set(selected);
    const correctSet = new Set(gradingAnswer);
    const allSelectedAreCorrect = selected.every((letter) => correctSet.has(letter));
    if (allSelectedAreCorrect && selected.length < gradingAnswer.length) return "漏选";
    if (
      gradingAnswer.every((letter) => selectedSet.has(letter)) &&
      selected.length > gradingAnswer.length
    ) {
      return "多选";
    }
    return "错选";
  }

  function renderQuestionOptions(question, selected, submitted, answerContext) {
    const correctSet = new Set(answerContext.answer);
    const isCustom =
      answerContext.source === "custom" &&
      customAnswerDiffers(question, answerContext.answer);
    const selectedSet = new Set(selected);
    return question.options
      .map((option, index) => {
        const letter = String.fromCharCode(65 + index);
        const isCorrect = submitted && correctSet.has(letter);
        const isWrong = submitted && selectedSet.has(letter) && !correctSet.has(letter);
        const isSelected = !submitted && selectedSet.has(letter);
        const classes = [
          "mt-option",
          isSelected ? "is-selected" : "",
          isCorrect ? "is-correct" : "",
          isCorrect && isCustom ? "is-custom-correct" : "",
          isWrong ? "is-wrong" : "",
        ]
          .filter(Boolean)
          .join(" ");
        let mark = "";
        if (isCorrect) mark = isCustom ? "✓ 自定正确" : "✓ 正确";
        else if (isWrong) mark = "✗ 错选";
        else if (isSelected) mark = "已选";
        return `<button class="${classes}" type="button" data-action="pick-option" data-letter="${letter}" aria-pressed="${isSelected || (submitted && selectedSet.has(letter))}" ${submitted ? "disabled" : ""}>
          <span class="mt-option-letter">${letter}</span>
          <span class="mt-option-text">${esc(option)}</span>
          <span class="mt-option-mark">${mark}</span>
        </button>`;
      })
      .join("");
  }

  function scrollCurrentAnswerIntoView() {
    const grid = document.querySelector(".mt-answer-grid");
    const current = grid?.querySelector(".mt-answer-cell.is-current");
    if (!grid || !current) return;
    const gridRect = grid.getBoundingClientRect();
    const itemRect = current.getBoundingClientRect();
    if (itemRect.top < gridRect.top) grid.scrollTop += itemRect.top - gridRect.top - 4;
    else if (itemRect.bottom > gridRect.bottom) {
      grid.scrollTop += itemRect.bottom - gridRect.bottom + 4;
    }
  }

  function renderQuiz() {
    const session = state.activeSession;
    if (!session) {
      $("quiz-wrap").hidden = true;
      $("planner-wrap").hidden = false;
      renderPlanner();
      return;
    }
    const question = currentSessionQuestion();
    if (!question) {
      finishSession(false);
      return;
    }

    $("planner-wrap").hidden = true;
    $("quiz-wrap").hidden = false;
    const submitted = getSubmitted(session, question.id);
    const draft = getDraft(session, question.id);
    const selected = submitted ? submitted.selected : draft;
    const suspicion = getSuspicion(question.id);
    const slain = isSlain(question.id);
    const currentAnswer = answerForQuestion(question);
    const submittedAnswer = submitted
      ? {
          answer:
            Array.isArray(submitted.answer) && submitted.answer.length
              ? submitted.answer
              : question.answer,
          source: submitted.answerSource === "custom" ? "custom" : "original",
        }
      : currentAnswer;
    const showsCustomAnswer =
      submittedAnswer.source === "custom" &&
      customAnswerDiffers(question, submittedAnswer.answer);
    const counts = sessionCounts(session);
    const isLast = session.index === session.ids.length - 1;
    const primaryDisabled = !submitted && !draft.length;
    const primaryLabel = !submitted
      ? "确认答案"
      : isLast
        ? "查看本轮结果"
        : "下一题";
    const typeHint =
      question.type === "multiple"
        ? "多选题：选择全部正确项后确认，漏选和多选都按错误计。"
        : question.type === "judge"
          ? "判断题：选择“正确”或“错误”后确认。"
          : "单选题：选择一项后按 Enter 或点击“确认答案”。";
    const customHint =
      !submitted && currentAnswer.source === "custom"
        ? " 本题已设存疑自定答案，确认后按自定答案判分。"
        : "";

    let feedback = "";
    if (submitted) {
      const message = feedbackMessage(
        question,
        submitted.selected,
        submitted.correct,
        submittedAnswer.answer,
      );
      const answerLabel = showsCustomAnswer
        ? `自定答案 ${esc(submittedAnswer.answer.join(""))} · 原题库答案 ${esc(question.answer.join(""))}`
        : `正确答案 ${esc(submittedAnswer.answer.join(""))}`;
      const overrideNote = showsCustomAnswer
        ? `<div class="mt-feedback__override">${icon("edit")}<span>本题按存疑自定答案判定；原题库答案 ${esc(question.answer.join(""))} 单独保留，之前的作答历史没有回改。</span></div>`
        : "";
      feedback = `
        <div class="mt-feedback ${submitted.correct ? "is-ok" : "is-wrong"}">
          <div class="mt-feedback__head">
            <span class="mt-feedback__icon">${icon(submitted.correct ? "check" : "x")}</span>
            <strong>${message}</strong>
            <span class="mt-feedback__answer">${submitted.correct ? "" : `你的选择 ${esc(submitted.selected.join("")) || "未答"} · `}${answerLabel}</span>
          </div>
          <div class="mt-feedback__body">${overrideNote}${explanationHtml(question, false, submittedAnswer)}</div>
        </div>`;
    }

    const answerCells = session.ids
      .map((id, index) => {
        const answer = session.answers[id];
        const classes = [
          "mt-answer-cell",
          index === session.index ? "is-current" : "",
          answer ? (answer.correct ? "is-correct" : "is-wrong") : "",
        ]
          .filter(Boolean)
          .join(" ");
        return `<button class="${classes}" type="button" data-action="jump-question" data-index="${index}" aria-label="第 ${index + 1} 题" title="${esc(id)}">${index + 1}</button>`;
      })
      .join("");

    $("quiz-wrap").innerHTML = `
      <div class="mt-quiz">
        <div class="mt-quiz-top">
          <div>
            <p class="mono-label">Practice</p>
            <h2>${esc(session.title)}</h2>
          </div>
          <div class="mt-quiz-top__actions">
            <span class="mt-timer">${icon("clock")}<b id="quiz-timer">${formatDuration(sessionElapsed(session))}</b></span>
            <button class="mt-hairline-btn" type="button" data-action="pause-session">${icon("pause")}暂停</button>
            <button class="mt-hairline-btn" type="button" data-action="stash-session">暂存退出</button>
            <button class="mt-hairline-btn" type="button" data-action="finish-session">${icon("flag")}交卷</button>
          </div>
        </div>
        <div class="mt-progress-line" aria-hidden="true">
          <i style="width:${(((session.index + 1) / session.ids.length) * 100).toFixed(1)}%"></i>
        </div>

        <div class="mt-quiz-layout">
          <article class="mt-question-card">
            <div class="mt-question-meta">
              <div class="mt-question-meta__left">
                <span class="mt-question-number">${pad2(session.index + 1)} <small>/ ${session.ids.length}</small></span>
                <span class="mt-pill mt-pill--accent">${TYPE_LABEL[question.type]}</span>
                <span class="mt-pill">${esc(chapterTitle(question.chapter))}</span>
                ${suspicion ? `<span class="mt-pill mt-pill--doubt">存疑题</span>` : ""}
                ${slain ? `<span class="mt-pill mt-pill--slain">已斩题</span>` : ""}
              </div>
              <div class="mt-question-meta__actions">
                <button class="mt-icon-btn ${suspicion ? "is-doubt" : ""}" type="button" data-action="open-doubt" data-id="${esc(question.id)}" aria-label="${suspicion ? "修改存疑与自定答案" : "存疑改答案"}" title="${suspicion ? "修改存疑与自定答案" : "存疑改答案"}">
                  ${icon("edit")}
                </button>
                <button class="mt-icon-btn ${slain ? "is-danger" : ""}" type="button" data-action="toggle-slain" data-id="${esc(question.id)}" aria-label="${slain ? "恢复练习" : "斩题，不再练习"}" title="${slain ? "恢复练习" : "斩题，不再练习"}">
                  ${icon("ban")}
                </button>
                <button class="mt-icon-btn ${isFavorite(question.id) ? "is-active" : ""}" type="button" data-action="toggle-favorite" data-id="${esc(question.id)}" aria-label="${isFavorite(question.id) ? "取消收藏" : "收藏题目"}" title="${isFavorite(question.id) ? "取消收藏" : "收藏题目"}">
                  ${icon("star")}
                </button>
              </div>
            </div>
            <div class="mt-source-row">
              ${sourceBadges(question)}
              <span class="mt-pill">${esc(question.id)}</span>
            </div>
            <h3 class="mt-stem">${nl2br(question.stem)}</h3>
            <div class="mt-options" role="group" aria-label="选项">
              ${renderQuestionOptions(question, selected, Boolean(submitted), submittedAnswer)}
            </div>
            ${
              submitted
                ? feedback
                : `<div class="mt-answer-hint">${icon("alert")}<span>${typeHint}${customHint} 确认前不会显示正确答案。</span></div>`
            }
            <div class="mt-question-footer">
              <button class="btn btn--ghost btn--sm" type="button" data-action="quiz-prev" ${session.index === 0 ? "disabled" : ""}>
                ${icon("arrow-left")}上一题
              </button>
              <div class="mt-question-footer__keys">
                <kbd>A</kbd>–<kbd>F</kbd> 作答 · <kbd>Enter</kbd> 确认 / 下一题 · <kbd>Esc</kbd> 暂停
              </div>
              <div class="mt-question-footer__actions">
                <button class="btn btn--primary btn--sm" type="button" data-action="quiz-primary" ${primaryDisabled ? "disabled" : ""}>
                  ${primaryLabel}${icon(isLast && submitted ? "flag" : "arrow-right")}
                </button>
              </div>
            </div>
          </article>

          <aside class="mt-answer-card" aria-label="本轮答题卡">
            <div class="mt-answer-card__head">
              <div>
                <p class="mono-label">Navigator</p>
                <h3>答题卡</h3>
              </div>
              <span>${counts.answered} / ${session.ids.length}</span>
            </div>
            <div class="mt-answer-grid">${answerCells}</div>
            <div class="mt-session-stats">
              <div><b>${counts.correct}</b><span>已答对</span></div>
              <div><b>${counts.wrong}</b><span>已答错</span></div>
              <div><b>${counts.answered ? `${counts.accuracy}%` : "—"}</b><span>正确率</span></div>
            </div>
            <div class="mt-answer-legend">
              <span class="ok"><i></i>答对</span>
              <span class="bad"><i></i>答错</span>
              <span><i></i>未作答</span>
              <span>点题号可跳转</span>
            </div>
          </aside>
        </div>
      </div>`;
    scrollCurrentAnswerIntoView();
  }

  function syncLibraryControls() {
    $("lib-search").value = runtime.library.query;
    $("lib-chapter").value = String(runtime.library.chapter);
    $("lib-type").value = runtime.library.type;
    $("lib-source").value = runtime.library.source;
    $("lib-sort").value = runtime.library.sort;
    $("lib-only-favorite").classList.toggle("is-active", runtime.library.onlyFavorite);
    $("lib-only-favorite").setAttribute("aria-pressed", String(runtime.library.onlyFavorite));
    $("lib-only-wrong").classList.toggle("is-active", runtime.library.onlyWrong);
    $("lib-only-wrong").setAttribute("aria-pressed", String(runtime.library.onlyWrong));
  }

  function populateLibraryFilters() {
    $("lib-chapter").innerHTML = [
      `<option value="all">全部章节（${QUESTIONS.length}）</option>`,
      ...DATA.chapters.map(
        (chapter) =>
          `<option value="${chapter.id}">${pad2(chapter.id)} · ${esc(chapter.title)}（${chapter.count}）</option>`,
      ),
    ].join("");
    $("lib-source").innerHTML = [
      `<option value="all">全部来源</option>`,
      ...SOURCE_CODES.map(
        (code) =>
          `<option value="${code}">${esc(SOURCES[code].label)}（${DATA.meta.sourceCounts[code] || 0}）</option>`,
      ),
    ].join("");
    syncLibraryControls();
  }

  function libraryResults() {
    const lib = runtime.library;
    const searchNorm = (value) =>
      String(value)
        .toLowerCase()
        .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 65248))
        .replace(/：/g, ":")
        .replace(/[（）()、，。！？]/g, "")
        .replace(/\s+/g, "");
    const tokens = lib.query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .map(searchNorm)
      .filter(Boolean);
    const favorites = new Set(state.favorites);
    const rows = QUESTIONS.filter((question) => {
      if (lib.chapter !== "all" && question.chapter !== Number(lib.chapter)) return false;
      if (lib.type !== "all" && question.type !== lib.type) return false;
      if (lib.source !== "all" && !question.sources.includes(lib.source)) return false;
      if (lib.onlyFavorite && !favorites.has(question.id)) return false;
      if (lib.onlyWrong && !state.wrongBook[question.id]) return false;
      if (!tokens.length) return true;
      const haystack = searchNorm(
        [
          question.id,
          question.stem,
          question.options.join(" "),
          question.explanation || "",
          question.note || "",
          chapterTitle(question.chapter),
          question.refs.join(" "),
        ].join(" "),
      );
      return tokens.every((token) => haystack.includes(token));
    });

    if (lib.sort === "recent") {
      rows.sort((a, b) => {
        const timeA = state.progress[a.id]?.lastAt || 0;
        const timeB = state.progress[b.id]?.lastAt || 0;
        return timeB - timeA;
      });
    } else if (lib.sort === "wrong") {
      rows.sort((a, b) => {
        const entryA = state.wrongBook[a.id] || {};
        const entryB = state.wrongBook[b.id] || {};
        return (
          (entryB.count || 0) - (entryA.count || 0) ||
          (entryB.lastWrongAt || 0) - (entryA.lastWrongAt || 0)
        );
      });
    }
    return rows;
  }

  function libraryItemHtml(question, expanded) {
    const suspicion = getSuspicion(question.id);
    const slain = isSlain(question.id);
    const answerContext = answerForQuestion(question);
    const isCustom =
      answerContext.source === "custom" &&
      customAnswerDiffers(question, answerContext.answer);
    const correctSet = new Set(answerContext.answer);
    const favorite = isFavorite(question.id);
    const wrongEntry = state.wrongBook[question.id];
    const progress = state.progress[question.id];
    const options = question.options
      .map((option, index) => {
        const letter = String.fromCharCode(65 + index);
        const correct = expanded && correctSet.has(letter);
        const classes = ["", correct ? "is-correct" : "", correct && isCustom ? "is-custom" : ""]
          .filter(Boolean)
          .join(" ");
        return `<li class="${classes}">
          <span>${letter}</span>
          <p>${esc(option)}</p>
          ${correct ? `<em class="mt-lib-option-mark ${isCustom ? "is-custom" : ""}">${isCustom ? "✓ 自定" : "✓ 正确"}</em>` : ""}
        </li>`;
      })
      .join("");
    const wrongStatus = wrongEntry
      ? `<span class="mt-state-dot ${wrongEntry.mastered ? "is-ok" : "is-warn"}">${wrongEntry.mastered ? "错题已掌握" : `错 ${wrongEntry.count} 次`}</span>`
      : "";
    const progressStatus = progress?.attempts
      ? `<span class="mt-state-dot is-muted">练过 ${progress.attempts} 次 · 对 ${progress.right} 次</span>`
      : "";
    const detail = expanded
      ? `<div class="mt-lib-detail">
          <div class="mt-lib-detail__answer ${suspicion ? "is-doubt" : ""}">
            <span>${isCustom ? "自定答案" : suspicion ? "存疑自定答案" : "正确答案"}</span><strong>${esc(answerContext.answer.join(""))}</strong>
            <span>${esc(selectedOptionText(question, answerContext.answer))}</span>
          </div>
          ${
            isCustom
              ? `<div class="mt-lib-detail__override">
                  <b>原题库答案 ${esc(question.answer.join(""))}</b>
                  <p>${esc(selectedOptionText(question, question.answer))}</p>
                </div>`
              : ""
          }
          ${
            suspicion?.note
              ? `<div class="mt-detail-note"><strong>存疑说明：</strong>${nl2br(suspicion.note)}</div>`
              : ""
          }
          <div class="mt-feedback__body">${explanationHtml(question, true, answerContext)}</div>
          ${progressStatus || wrongStatus ? `<div class="mt-meta-line">${progressStatus}${wrongStatus}</div>` : ""}
          <div class="mt-detail-refs">${question.refs.map((ref) => `<span>${esc(ref)}</span>`).join("<span>·</span>")}</div>
        </div>`
      : "";
    return `
      <article class="mt-lib-item ${expanded ? "is-expanded" : ""}" data-id="${esc(question.id)}">
        <div class="mt-lib-item__top">
          <div class="mt-meta-line">
            <span class="mt-lib-id">${esc(question.id)}</span>
            ${typePill(question.type)}
            <span class="mt-pill">${pad2(question.chapter)} · ${esc(chapterTitle(question.chapter))}</span>
            ${sourceBadges(question)}
            ${suspicion ? `<span class="mt-pill mt-pill--doubt">存疑题</span>` : ""}
            ${slain ? `<span class="mt-pill mt-pill--slain">已斩题</span>` : ""}
            ${wrongStatus}
          </div>
          <button class="mt-icon-btn ${favorite ? "is-active" : ""}" type="button" data-action="library-favorite" data-id="${esc(question.id)}" aria-label="${favorite ? "取消收藏" : "收藏题目"}" title="${favorite ? "取消收藏" : "收藏题目"}">
            ${icon("star")}
          </button>
        </div>
        <h3>${nl2br(question.stem)}</h3>
        <ol class="mt-lib-options">${options}</ol>
        <div class="mt-lib-actions">
          <button class="mt-text-btn" type="button" data-action="library-toggle" data-id="${esc(question.id)}" aria-expanded="${expanded}">
            ${icon("chevron")}${expanded ? "收起答案与解析" : "查看答案与解析"}
          </button>
          <button class="mt-text-btn" type="button" data-action="open-doubt" data-id="${esc(question.id)}">
            ${icon("edit")}${suspicion ? "改自定答案" : "存疑改答案"}
          </button>
          <button class="mt-text-btn ${slain ? "" : "is-danger"}" type="button" data-action="toggle-slain" data-id="${esc(question.id)}">
            ${icon(slain ? "rotate" : "ban")}${slain ? "恢复练习" : "斩题"}
          </button>
          <button class="mt-text-btn" type="button" data-action="library-practice" data-id="${esc(question.id)}" ${slain ? "disabled" : ""}>
            ${icon("play")}${slain ? "已斩题" : "单题练习"}
          </button>
        </div>
        ${detail}
      </article>`;
  }

  function libraryFilterDescription(total) {
    const lib = runtime.library;
    const bits = [];
    if (lib.query.trim()) bits.push(`搜索“${lib.query.trim()}”`);
    if (lib.chapter !== "all") bits.push(chapterTitle(lib.chapter));
    if (lib.type !== "all") bits.push(TYPE_LABEL[lib.type]);
    if (lib.source !== "all") bits.push(SOURCES[lib.source]?.label || lib.source);
    if (lib.onlyFavorite) bits.push("只看收藏");
    if (lib.onlyWrong) bits.push("只看错题");
    return bits.length ? bits.join(" · ") : `共 ${total} 题，按 13 个章节整理`;
  }

  function renderLibraryList() {
    const rows = libraryResults();
    const shown = rows.slice(0, runtime.library.visibleCount);
    $("lib-summary").textContent = `共 ${QUESTIONS.length} 题，当前匹配 ${rows.length} 题`;
    $("lib-active-filter").textContent = libraryFilterDescription(QUESTIONS.length);
    if (!rows.length) {
      $("lib-list").innerHTML = `
        <div class="mt-empty">
          ${icon("search")}
          <h3>没有找到符合条件的题</h3>
          <p>换一个关键词，或者放宽章节、题型和来源筛选。</p>
        </div>`;
      $("lib-more-wrap").hidden = true;
      return;
    }
    $("lib-list").innerHTML = shown
      .map((question) =>
        libraryItemHtml(question, runtime.library.expanded.has(question.id)),
      )
      .join("");
    const remaining = rows.length - shown.length;
    $("lib-more-wrap").hidden = remaining <= 0;
    if (remaining > 0) {
      $("lib-more").textContent = `继续加载（剩余 ${remaining} 题）`;
    }
  }

  function currentWrongRecords() {
    let entries = Object.entries(state.wrongBook)
      .filter(([id]) => QUESTION_MAP.has(id) && !isSlain(id))
      .map(([id, entry]) => ({ id, ...entry }));
    if (runtime.wrongFilter === "open") entries = entries.filter((entry) => !entry.mastered);
    else if (runtime.wrongFilter === "mastered") entries = entries.filter((entry) => entry.mastered);
    return entries.sort((a, b) => b.lastWrongAt - a.lastWrongAt);
  }

  function chapterStats(chapterId) {
    const questions = QUESTIONS.filter((question) => question.chapter === chapterId);
    let seen = 0;
    let attempts = 0;
    let right = 0;
    for (const question of questions) {
      const entry = state.progress[question.id];
      if (!entry?.attempts) continue;
      seen += 1;
      attempts += entry.attempts;
      right += entry.right;
    }
    return {
      total: questions.length,
      seen,
      attempts,
      accuracy: attempts ? Math.round((right / attempts) * 100) : null,
    };
  }

  function recordRowHtml({ id, meta, actions = [] }) {
    const question = QUESTION_MAP.get(id);
    if (!question) return "";
    const actionsHtml = actions
      .filter(Boolean)
      .map(
        (item) =>
          `<button class="mt-record-action ${item.danger ? "is-danger" : ""}" type="button" data-action="${item.action}" data-id="${esc(id)}" title="${esc(item.title)}" aria-label="${esc(item.title)}" ${item.disabled ? "disabled" : ""}>${icon(item.icon)}</button>`,
      )
      .join("");
    return `
      <div class="mt-record-row">
        <button class="mt-record-main" type="button" data-action="open-library" data-id="${esc(id)}">
          <span class="mt-record-title">${esc(question.stem)}</span>
          <span>${esc(meta)}</span>
        </button>
        <div class="mt-record-actions">${actionsHtml}</div>
      </div>`;
  }

  function renderProgress() {
    const stats = computeStats();
    const coverageRate = stats.seen
      ? (stats.seen / QUESTIONS.length) * 100 < 1
        ? ((stats.seen / QUESTIONS.length) * 100).toFixed(1)
        : Math.round((stats.seen / QUESTIONS.length) * 100)
      : 0;
    const masteredCount = stats.masteredCount;
    const allWrongCount = Object.keys(state.wrongBook).filter(
      (id) => !isSlain(id),
    ).length;
    const favoriteIds = activeFavoriteIds();
    const doubtEntries = Object.entries(state.suspicions)
      .filter(
        ([id, entry]) =>
          QUESTION_MAP.has(id) && entry.active && entry.answer.length > 0,
      )
      .sort((left, right) => right[1].updatedAt - left[1].updatedAt);
    const slainEntries = Object.entries(state.slain)
      .filter(([id, entry]) => QUESTION_MAP.has(id) && entry.active)
      .sort((left, right) => right[1].updatedAt - left[1].updatedAt);
    const wrongRecords = currentWrongRecords();
    const chapterRows = DATA.chapters
      .map((chapter) => {
        const info = chapterStats(chapter.id);
        const progress = info.total ? (info.seen / info.total) * 100 : 0;
        return `
          <div class="mt-chapter-progress">
            <span class="mt-chapter-progress__num">${pad2(chapter.id)}</span>
            <div class="mt-chapter-progress__main">
              <b>${esc(chapter.title)}</b>
              <div class="mt-chapter-progress__bar"><i style="width:${progress.toFixed(1)}%"></i></div>
            </div>
            <div class="mt-chapter-progress__numbers">
              <b>${info.accuracy === null ? "未练" : `${info.accuracy}%`}</b>
              <span>${info.seen} / ${info.total}</span>
            </div>
            <button class="mt-hairline-btn" type="button" data-action="chapter-practice" data-chapter="${chapter.id}">练这章</button>
          </div>`;
      })
      .join("");

    const wrongListHtml = wrongRecords.length
      ? wrongRecords
          .map((entry) => {
            return recordRowHtml({
              id: entry.id,
              meta: `${entry.mastered ? "已掌握" : "待攻克"} · 错 ${entry.count} 次 · 最近 ${formatDateTime(entry.lastWrongAt)}${entry.lastAnswer?.length ? ` · 上次选 ${entry.lastAnswer.join("")}` : ""}`,
              actions: [
                { action: "wrong-practice", icon: "rotate", title: "单题练习" },
                {
                  action: "remove-wrong",
                  icon: "x",
                  title: "从错题本移除",
                  danger: true,
                },
              ],
            });
          })
          .join("")
      : `<div class="mt-panel-empty">${runtime.wrongFilter === "mastered" ? "还没有已掌握的错题。" : runtime.wrongFilter === "all" ? "错题本还是空的。" : "没有待攻克的错题。答错的题会自动收进这里；已斩题不在重练池中。"}</div>`;

    const favoriteHtml = favoriteIds.length
      ? [...favoriteIds]
          .reverse()
          .slice(0, 30)
          .map((id) => {
            const question = QUESTION_MAP.get(id);
            if (!question) return "";
            return recordRowHtml({
              id,
              meta: `${chapterTitle(question.chapter)} · ${TYPE_LABEL[question.type]} · ${id}`,
              actions: [
                { action: "favorite-practice", icon: "play", title: "单题练习" },
                {
                  action: "remove-favorite",
                  icon: "x",
                  title: "取消收藏",
                  danger: true,
                },
              ],
            });
          })
          .join("")
      : `<div class="mt-panel-empty">${state.favorites.length ? "收藏题目前都被斩题了；恢复后会重新出现在这里。" : "还没有收藏题目。在题库或作答页点星标，重点题就会集中在这里。"}</div>`;

    const doubtHtml = doubtEntries.length
      ? doubtEntries
          .map(([id, entry]) => {
            const question = QUESTION_MAP.get(id);
            const slain = isSlain(id);
            return recordRowHtml({
              id,
              meta: `自定答案 ${entry.answer.join("")} · 原题库答案 ${question.answer.join("")} · ${formatDateTime(entry.updatedAt)}${entry.note ? ` · ${entry.note}` : ""}${slain ? " · 已斩题" : ""}`,
              actions: [
                {
                  action: "doubt-practice",
                  icon: "play",
                  title: "按自定答案单题练习",
                  disabled: slain,
                },
                {
                  action: "open-doubt",
                  icon: "edit",
                  title: "修改存疑与自定答案",
                },
                {
                  action: "remove-doubt",
                  icon: "x",
                  title: "移除存疑",
                  danger: true,
                },
              ],
            });
          })
          .join("")
      : `<div class="mt-panel-empty">没有存疑题。可在题目或题库里修改自定答案，原题和历史记录保持独立。</div>`;

    const slainHtml = slainEntries.length
      ? slainEntries
          .map(([id, entry]) =>
            recordRowHtml({
              id,
              meta: `斩于 ${formatDateTime(entry.updatedAt)} · 不再进入组卷与专项练习 · 历史成绩、错题和收藏均保留`,
              actions: [
                { action: "restore-slain", icon: "rotate", title: "恢复练习" },
              ],
            }),
          )
          .join("")
      : `<div class="mt-panel-empty">还没有斩题。斩题后不再进入后续组卷，历史成绩、错题和收藏仍保留。</div>`;

    const historyHtml = state.history.length
      ? state.history
          .map(
            (entry) => `
              <div class="mt-history-row">
                <div class="mt-history-row__main">
                  <b>${esc(entry.title)}</b>
                  <span>${formatDateTime(entry.finishedAt)} · 用时 ${formatDuration(entry.elapsedMs)}</span>
                </div>
                <div class="mt-history-row__score">
                  <strong>${entry.correct} / ${entry.total} · ${entry.scoreRate}%</strong>
                  <span>已答 ${entry.answered} 题</span>
                </div>
              </div>`,
          )
          .join("")
      : `<div class="mt-panel-empty">完成一轮练习后，这里会保留最近 12 次成绩。</div>`;

    $("progress-body").innerHTML = `
      <div class="mt-metric-grid">
        <div class="mt-metric"><span>题库覆盖</span><strong>${stats.seen} / ${QUESTIONS.length}</strong><small>${coverageRate}% 已至少练习一次</small></div>
        <div class="mt-metric"><span>累计正确率</span><strong>${stats.accuracy === null ? "—" : `${stats.accuracy}%`}</strong><small>累计作答 ${stats.attempts} 次</small></div>
        <div class="mt-metric"><span>错题本</span><strong>${stats.wrongTodo}</strong><small>另有 ${masteredCount} 题已掌握</small></div>
        <div class="mt-metric"><span>收藏</span><strong>${favoriteIds.length}</strong><small>${stats.doubtCount} 题存疑 · ${stats.slainCount} 题已斩</small></div>
      </div>

      <div class="mt-progress-layout">
        <div class="mt-progress-column">
          <section class="mt-panel">
            <div class="mt-panel__head">
              <div>
                <p class="mono-label">Chapters</p>
                <h2>章节掌握度</h2>
              </div>
              <p>点击“练这章”直接抽 20 题</p>
            </div>
            <div class="mt-chapter-progress-list">
              ${chapterRows}
            </div>
          </section>

          <section class="mt-panel">
            <div class="mt-panel__head">
              <div>
                <p class="mono-label">History</p>
                <h3>最近练习</h3>
              </div>
              <p>保留最近 ${MAX_HISTORY} 次</p>
            </div>
            <div class="mt-history-list">${historyHtml}</div>
          </section>

          <section class="mt-panel">
            <div class="mt-panel__head">
              <div>
                <p class="mono-label">Slain</p>
                <h3>已斩题</h3>
              </div>
              <p>${slainEntries.length} 题不再练习</p>
            </div>
            <div class="mt-record-list">${slainHtml}</div>
          </section>
        </div>

        <div class="mt-progress-column">
          <section class="mt-panel">
            <div class="mt-panel__head">
              <div>
                <p class="mono-label">Review</p>
                <h2>错题本</h2>
              </div>
              <p>${allWrongCount} 题在册</p>
            </div>
            <div class="mt-record-tabs" role="tablist" aria-label="错题状态">
              ${[
                ["open", `待攻克 ${stats.wrongTodo}`],
                ["mastered", `已掌握 ${masteredCount}`],
                ["all", `全部 ${allWrongCount}`],
              ]
                .map(
                  ([value, label]) =>
                    `<button class="mt-record-tab ${runtime.wrongFilter === value ? "is-active" : ""}" type="button" data-action="set-wrong-filter" data-filter="${value}">${label}</button>`,
                )
                .join("")}
            </div>
            <div class="mt-record-actions-row">
              <button class="mt-hairline-btn" type="button" data-action="practice-wrong-todo" ${stats.wrongTodo ? "" : "disabled"}>${icon("rotate")}重练待攻克</button>
              <button class="mt-hairline-btn" type="button" data-action="clear-mastered" ${masteredCount ? "" : "disabled"}>清理已掌握</button>
              <button class="mt-hairline-btn is-danger" type="button" data-action="clear-wrong" ${allWrongCount ? "" : "disabled"}>清空错题本</button>
            </div>
            <div class="mt-record-list">${wrongListHtml}</div>
          </section>

          <section class="mt-panel">
            <div class="mt-panel__head">
              <div>
                <p class="mono-label">Doubt</p>
                <h3>存疑题</h3>
              </div>
              <p>${doubtEntries.length} 题自定答案</p>
            </div>
            <div class="mt-record-list">${doubtHtml}</div>
          </section>

          <section class="mt-panel">
            <div class="mt-panel__head">
              <div>
                <p class="mono-label">Favorites</p>
                <h3>收藏重点</h3>
              </div>
              <button class="mt-hairline-btn" type="button" data-action="practice-favorites" ${favoriteIds.length ? "" : "disabled"}>${icon("star")}练收藏</button>
            </div>
            <div class="mt-record-list">${favoriteHtml}</div>
          </section>
        </div>
      </div>`;
  }

  function renderActiveView() {
    renderLiveStrip();
    updateTabChrome();
    if (runtime.view === "start") {
      if (state.activeSession && !runtime.plannerModeWithSession) {
        renderQuiz();
        if (!state.activeSession.paused) resumeTimer();
      } else {
        $("quiz-wrap").hidden = true;
        $("planner-wrap").hidden = false;
        renderPlanner();
        runtime.runningSince = null;
      }
    } else if (runtime.view === "library") {
      checkpointTimer();
      renderLibraryList();
    } else {
      checkpointTimer();
      renderProgress();
    }
    renderCloudChrome();
  }

  function switchView(view, options = {}) {
    if (!["start", "library", "progress"].includes(view)) return;
    checkpointTimer();
    saveState();
    runtime.view = view;
    renderActiveView();
    if (options.scroll !== false) {
      scrollToTop();
    }
  }

  function discardCurrentSession(silent = false) {
    runtime.runningSince = null;
    runtime.plannerModeWithSession = false;
    state.activeSession = null;
    state.sessionClearedAt = Date.now();
    saveState();
    hidePauseVeil();
    if (!silent) toast("已放弃当前练习");
    renderActiveView();
  }

  async function beginSession(ids, title, mode = "random") {
    const validIds = [
      ...new Set(ids.filter((id) => QUESTION_MAP.has(id) && !isSlain(id))),
    ];
    if (!validIds.length) {
      toast(ids.length ? "所选题目都已斩题，恢复后才能练习" : "当前范围内没有可练习的题");
      return false;
    }
    if (state.activeSession) {
      const ok = await confirmDialog({
        title: "替换当前练习？",
        message: `“${state.activeSession.title}”还没有完成。开始新一轮会放弃它当前已选但尚未提交的选项。`,
        okText: "放弃并开始",
      });
      if (!ok) return false;
      runtime.runningSince = null;
    }
    const now = Date.now();
    state.activeSession = {
      id: `session-${now}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      mode,
      ids: validIds,
      index: 0,
      answers: {},
      drafts: {},
      elapsedMs: 0,
      paused: false,
      createdAt: now,
      updatedAt: now,
    };
    state.lastSummary = null;
    runtime.view = "start";
    runtime.plannerModeWithSession = false;
    runtime.runningSince = now;
    hidePauseVeil();
    saveState();
    renderActiveView();
    scrollToTop();
    return true;
  }

  async function startSessionFromPlanner() {
    const pool = plannerPool();
    const ids = chooseSessionQuestions(pool);
    if (!ids.length) {
      toast("当前筛选下没有可练习题");
      return;
    }
    const mode = state.planner.mode;
    let title = `${MODE_META[mode].label} · ${ids.length} 题`;
    if (state.planner.chapters.length === 1 && ["random", "sequential"].includes(mode)) {
      title = `${chapterTitle(state.planner.chapters[0])} · ${MODE_META[mode].label}`;
    }
    await beginSession(ids, title, mode);
  }

  async function startSingleQuestion(id, mode = "random") {
    const question = QUESTION_MAP.get(id);
    if (!question) return;
    if (isSlain(id)) {
      toast("这题已斩题，先恢复练习再作答");
      return;
    }
    await beginSession([id], `单题练习 · ${id} · ${chapterTitle(question.chapter)}`, mode);
  }

  async function startChapterPractice(chapterId) {
    const chapter = CHAPTER_MAP.get(Number(chapterId));
    if (!chapter) return;
    const pool = QUESTIONS.filter(
      (question) => question.chapter === chapter.id && !isSlain(question.id),
    );
    const ids = shuffle(pool)
      .slice(0, Math.min(20, pool.length))
      .map((question) => question.id);
    await beginSession(ids, `${chapter.title} · 专项练习`, "random");
  }

  async function resumeStoredSession() {
    if (!state.activeSession) return;
    state.activeSession.paused = false;
    state.activeSession.updatedAt = Date.now();
    runtime.view = "start";
    runtime.plannerModeWithSession = false;
    runtime.runningSince = Date.now();
    hidePauseVeil();
    saveState();
    renderActiveView();
    scrollToTop();
  }

  async function discardActiveSessionAction() {
    if (!state.activeSession) return;
    const ok = await confirmDialog({
      title: "放弃当前练习？",
      message: "当前题号、已作答内容、草稿和本轮用时都会清除；已完成题目的错题本与统计不会撤销。",
      okText: "放弃本轮",
      danger: true,
    });
    if (ok) discardCurrentSession();
  }

  function showPauseVeil() {
    $("pause-time").textContent = formatDuration(sessionElapsed());
    $("pause-veil").hidden = false;
    document.body.style.overflow = "hidden";
    window.setTimeout(() => {
      try {
        $("resume-session").focus();
      } catch {}
    }, 30);
  }

  function pauseSession() {
    if (!state.activeSession || state.activeSession.paused) return;
    checkpointTimer();
    state.activeSession.paused = true;
    state.activeSession.updatedAt = Date.now();
    saveState();
    showPauseVeil();
  }

  function hidePauseVeil() {
    const veil = $("pause-veil");
    if (veil) veil.hidden = true;
    document.body.style.overflow = "";
  }

  function resumePausedSession() {
    if (!state.activeSession?.paused) return;
    state.activeSession.paused = false;
    state.activeSession.updatedAt = Date.now();
    hidePauseVeil();
    runtime.runningSince = Date.now();
    saveState();
    const timer = $("quiz-timer");
    if (timer) timer.textContent = formatDuration(sessionElapsed());
  }

  function stashSession() {
    if (!state.activeSession) return;
    checkpointTimer();
    state.activeSession.updatedAt = Date.now();
    runtime.plannerModeWithSession = true;
    saveState();
    renderActiveView();
    scrollToTop();
    toast("本轮已暂存，可在“开始练习”继续");
  }

  async function finishSession(askUnanswered = true) {
    const session = state.activeSession;
    if (!session) return;
    checkpointTimer();
    const counts = sessionCounts(session);
    const unansweredIds = session.ids.filter((id) => !session.answers[id]);
    if (askUnanswered && unansweredIds.length) {
      const ok = await confirmDialog({
        title: "现在交卷？",
        message: `还有 ${unansweredIds.length} 题未作答。未答题不会计入错题本，但会影响本轮得分率。`,
        okText: "仍然交卷",
      });
      if (!ok) {
        resumeTimer();
        return;
      }
    }

    const wrongIds = session.ids.filter((id) => session.answers[id] && !session.answers[id].correct);
    const chapterCounts = new Map();
    for (const id of wrongIds) {
      const question = QUESTION_MAP.get(id);
      if (!question) continue;
      chapterCounts.set(question.chapter, (chapterCounts.get(question.chapter) || 0) + 1);
    }
    const weakChapters = [...chapterCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([id, count]) => ({ id, title: chapterTitle(id), count }));
    const total = session.ids.length;
    const answered = session.answers ? Object.keys(session.answers).filter((id) => session.ids.includes(id)).length : 0;
    const correct = counts.correct;
    const scoreRate = total ? Math.round((correct / total) * 100) : 0;
    const finishedAt = Date.now();
    const summary = {
      id: `summary-${finishedAt}`,
      title: session.title,
      finishedAt,
      total,
      answered,
      correct,
      wrong: wrongIds.length,
      unanswered: unansweredIds.length,
      scoreRate,
      elapsedMs: session.elapsedMs,
      wrongIds,
      unansweredIds,
      weakChapters,
    };
    state.lastSummary = summary;
    state.history.unshift({
      id: summary.id,
      title: summary.title,
      finishedAt,
      total,
      answered,
      correct,
      scoreRate,
      elapsedMs: summary.elapsedMs,
    });
    state.history = state.history.slice(0, MAX_HISTORY);
    state.activeSession = null;
    state.sessionClearedAt = finishedAt;
    runtime.runningSince = null;
    runtime.plannerModeWithSession = false;
    hidePauseVeil();
    saveState();
    runtime.view = "start";
    renderActiveView();
    scrollToTop();
  }

  function quizPrevious() {
    if (!state.activeSession || state.activeSession.index <= 0) return;
    state.activeSession.index -= 1;
    state.activeSession.updatedAt = Date.now();
    saveState();
    renderQuiz();
  }

  function quizNext() {
    if (!state.activeSession) return;
    if (state.activeSession.index >= state.activeSession.ids.length - 1) return;
    state.activeSession.index += 1;
    state.activeSession.updatedAt = Date.now();
    saveState();
    renderQuiz();
  }

  function jumpToQuestion(index) {
    if (!state.activeSession) return;
    state.activeSession.index = clampIndex(index, state.activeSession.ids.length);
    state.activeSession.updatedAt = Date.now();
    saveState();
    renderQuiz();
  }

  function chooseOption(letter) {
    const session = state.activeSession;
    const question = currentSessionQuestion();
    if (!session || !question || session.answers[question.id]) return;
    if (letter.charCodeAt(0) - 65 >= question.options.length) return;
    const current = getDraft(session, question.id);
    let next;
    if (question.type === "multiple") {
      next = current.includes(letter)
        ? current.filter((item) => item !== letter)
        : uniqueSorted([...current, letter]);
    } else {
      next = [letter];
    }
    if (next.length) session.drafts[question.id] = next;
    else delete session.drafts[question.id];
    session.updatedAt = Date.now();
    saveState();
    renderQuiz();
  }

  function submitCurrentAnswer() {
    const session = state.activeSession;
    const question = currentSessionQuestion();
    if (!session || !question || session.answers[question.id]) return;
    const selected = getDraft(session, question.id);
    if (!selected.length) return;
    const normalized = uniqueSorted(selected);
    const answerInfo = answerForQuestion(question);
    const gradingAnswer = answerInfo.answer;
    const correct = arraysEqual(normalized, gradingAnswer);
    const now = Date.now();
    session.answers[question.id] = {
      selected: normalized,
      correct,
      at: now,
      answer: gradingAnswer.slice(),
      answerSource: answerInfo.source,
    };
    delete session.drafts[question.id];
    session.updatedAt = now;

    const progress = state.progress[question.id] || {
      attempts: 0,
      right: 0,
      wrong: 0,
      lastAt: 0,
    };
    progress.attempts += 1;
    progress.lastAt = now;
    if (correct) progress.right += 1;
    else progress.wrong += 1;
    state.progress[question.id] = progress;

    const wrongEntry = state.wrongBook[question.id];
    if (!correct) {
      delete state.removedWrong[question.id];
      if (wrongEntry) {
        wrongEntry.count += 1;
        wrongEntry.lastWrongAt = now;
        wrongEntry.mastered = false;
        wrongEntry.masteredAt = 0;
        wrongEntry.lastAnswer = normalized;
      } else {
        state.wrongBook[question.id] = {
          count: 1,
          lastWrongAt: now,
          mastered: false,
          masteredAt: 0,
          lastAnswer: normalized,
        };
      }
    } else if (wrongEntry && !wrongEntry.mastered) {
      wrongEntry.mastered = true;
      wrongEntry.masteredAt = now;
    }
    saveState();
    renderActiveView();
  }

  function quizPrimaryAction() {
    const session = state.activeSession;
    const question = currentSessionQuestion();
    if (!session || !question) return;
    const submitted = getSubmitted(session, question.id);
    if (!submitted) {
      if (getDraft(session, question.id).length) submitCurrentAnswer();
      return;
    }
    if (session.index >= session.ids.length - 1) {
      finishSession(true);
    } else {
      quizNext();
    }
  }

  async function retrySummarySubset(kind) {
    const summary = state.lastSummary;
    if (!summary) return;
    const ids = (kind === "wrong" ? summary.wrongIds : summary.unansweredIds).filter(
      (id) => !isSlain(id),
    );
    if (!ids.length) {
      toast("这些题已斩题，不再进入练习");
      return;
    }
    const title =
      kind === "wrong"
        ? `重练本轮错题 · ${ids.length} 题`
        : `补做未答题 · ${ids.length} 题`;
    await beginSession(ids, title, kind === "wrong" ? "wrong" : "random");
  }

  function openQuestionInLibrary(id) {
    if (!QUESTION_MAP.has(id)) return;
    runtime.library.query = id;
    runtime.library.chapter = "all";
    runtime.library.type = "all";
    runtime.library.source = "all";
    runtime.library.sort = "chapter";
    runtime.library.onlyFavorite = false;
    runtime.library.onlyWrong = false;
    runtime.library.visibleCount = LIB_PAGE_SIZE;
    runtime.library.expanded = new Set([id]);
    checkpointTimer();
    runtime.view = "library";
    syncLibraryControls();
    renderActiveView();
    scrollToTop();
  }

  function plannerToggleChapter(value) {
    const chapters = new Set(state.planner.chapters);
    if (value === "all") {
      chapters.clear();
    } else {
      const chapter = Number(value);
      if (!CHAPTER_MAP.has(chapter)) return;
      if (chapters.has(chapter)) chapters.delete(chapter);
      else chapters.add(chapter);
    }
    state.planner.chapters = [...chapters].sort((a, b) => a - b);
    saveState();
    renderPlanner();
  }

  function plannerToggleType(value) {
    const types = new Set(state.planner.types);
    if (value === "all") {
      types.clear();
    } else if (["single", "multiple", "judge"].includes(value)) {
      if (types.has(value)) types.delete(value);
      else types.add(value);
    }
    state.planner.types = [...types];
    saveState();
    renderPlanner();
  }

  function plannerToggleSource(value) {
    const sources = new Set(state.planner.sources);
    if (value === "all") {
      sources.clear();
    } else if (SOURCE_CODES.includes(value)) {
      if (sources.has(value)) sources.delete(value);
      else sources.add(value);
    }
    state.planner.sources = [...sources];
    saveState();
    renderPlanner();
  }

  function setPlannerMode(mode) {
    if (!MODE_META[mode]) return;
    state.planner.mode = mode;
    saveState();
    renderPlanner();
  }

  function handlePlannerAction(action, button) {
    if (action === "toggle-chapter") return plannerToggleChapter(button.dataset.chapter);
    if (action === "clear-chapters") {
      state.planner.chapters = [];
      saveState();
      renderPlanner();
      return;
    }
    if (action === "toggle-type") return plannerToggleType(button.dataset.type);
    if (action === "toggle-source") return plannerToggleSource(button.dataset.source);
    if (action === "set-mode") return setPlannerMode(button.dataset.mode);
    if (action === "start-session") return startSessionFromPlanner();
    if (action === "resume-active") return resumeStoredSession();
    if (action === "discard-active") return discardActiveSessionAction();
    if (action === "summary-wrong") return retrySummarySubset("wrong");
    if (action === "summary-unanswered") return retrySummarySubset("unanswered");
    if (action === "summary-dismiss") {
      state.lastSummary = null;
      saveState();
      renderPlanner();
      return;
    }
    if (action === "open-progress") return switchView("progress");
  }

  function handleQuizAction(action, button) {
    if (action === "pick-option") return chooseOption(button.dataset.letter);
    if (action === "quiz-prev") return quizPrevious();
    if (action === "quiz-primary") return quizPrimaryAction();
    if (action === "jump-question") return jumpToQuestion(Number(button.dataset.index));
    if (action === "toggle-favorite") {
      toggleFavorite(button.dataset.id);
      saveState();
      return renderActiveView();
    }
    if (action === "open-doubt") return openDoubtDialog(button.dataset.id);
    if (action === "toggle-slain") return setSlain(button.dataset.id);
    if (action === "pause-session") return pauseSession();
    if (action === "stash-session") return stashSession();
    if (action === "finish-session") return finishSession(true);
  }

  function handleLibraryAction(action, button) {
    const id = button.dataset.id;
    if (action === "library-toggle") {
      if (runtime.library.expanded.has(id)) runtime.library.expanded.delete(id);
      else runtime.library.expanded.add(id);
      return renderLibraryList();
    }
    if (action === "library-favorite") {
      toggleFavorite(id);
      saveState();
      renderLiveStrip();
      updateTabChrome();
      return renderLibraryList();
    }
    if (action === "open-doubt") return openDoubtDialog(id);
    if (action === "toggle-slain") return setSlain(id);
    if (action === "library-practice") return startSingleQuestion(id);
  }

  function handleProgressAction(action, button) {
    if (action === "set-wrong-filter") {
      runtime.wrongFilter = ["open", "mastered", "all"].includes(button.dataset.filter)
        ? button.dataset.filter
        : "open";
      return renderProgress();
    }
    if (action === "chapter-practice") return startChapterPractice(button.dataset.chapter);
    if (action === "practice-wrong-todo") {
      const ids = wrongTodoIds();
      if (!ids.length) {
        toast("当前没有可重练的错题");
        return;
      }
      return beginSession(ids, `错题重练 · ${ids.length} 题`, "wrong");
    }
    if (action === "clear-mastered") {
      const now = Date.now();
      for (const [id, entry] of Object.entries(state.wrongBook)) {
        if (!entry.mastered) continue;
        state.removedWrong[id] = now;
        delete state.wrongBook[id];
      }
      saveState();
      renderActiveView();
      toast("已清理已掌握错题");
      return;
    }
    if (action === "clear-wrong") {
      return (async () => {
        const ok = await confirmDialog({
          title: "清空整个错题本？",
          message: "这会移除错题本里的全部记录，包括已掌握和待攻克的题；已经完成的练习统计不会被清除。",
          okText: "清空错题本",
          danger: true,
        });
        if (!ok) return;
        const now = Date.now();
        for (const id of Object.keys(state.wrongBook)) {
          state.removedWrong[id] = now;
        }
        state.wrongClearedAt = now;
        state.wrongBook = {};
        saveState();
        renderActiveView();
        toast("错题本已清空");
      })();
    }
    if (action === "wrong-practice" || action === "favorite-practice") {
      return startSingleQuestion(button.dataset.id, action === "wrong-practice" ? "wrong" : "random");
    }
    if (action === "doubt-practice") return startSingleQuestion(button.dataset.id);
    if (action === "open-doubt") return openDoubtDialog(button.dataset.id);
    if (action === "remove-doubt") return removeDoubt(button.dataset.id);
    if (action === "restore-slain") return setSlain(button.dataset.id, false);
    if (action === "remove-wrong") {
      state.removedWrong[button.dataset.id] = Date.now();
      delete state.wrongBook[button.dataset.id];
      saveState();
      renderActiveView();
      toast("已从错题本移除");
      return;
    }
    if (action === "remove-favorite") {
      if (isFavorite(button.dataset.id)) toggleFavorite(button.dataset.id);
      saveState();
      renderActiveView();
      return;
    }
    if (action === "practice-favorites") {
      const ids = activeFavoriteIds();
      if (!ids.length) {
        toast("当前没有可练习的收藏题");
        return;
      }
      return beginSession(ids, `收藏专项 · ${ids.length} 题`, "favorite");
    }
    if (action === "open-library") return openQuestionInLibrary(button.dataset.id);
  }

  function handleActionClick(event) {
    const button = event.target.closest("[data-action]");
    if (!button || button.disabled) return;
    const action = button.dataset.action;
    if (!action) return;

    if (button.closest("#planner-wrap")) return handlePlannerAction(action, button);
    if (button.closest("#quiz-wrap")) return handleQuizAction(action, button);
    if (button.closest("#lib-list")) return handleLibraryAction(action, button);
    if (button.closest("#progress-body")) return handleProgressAction(action, button);
  }

  function resetLibraryFilters() {
    runtime.library = {
      query: "",
      chapter: "all",
      type: "all",
      source: "all",
      sort: "chapter",
      onlyFavorite: false,
      onlyWrong: false,
      visibleCount: LIB_PAGE_SIZE,
      expanded: new Set(),
    };
    syncLibraryControls();
    renderLibraryList();
  }

  function exportData() {
    checkpointTimer();
    const payload = {
      app: "military-terrain",
      version: 2,
      exportedAt: new Date().toISOString(),
      state,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `军事地形学-学习记录-${formatDateFile()}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    resumeTimer();
    toast("学习记录已导出");
  }

  async function importDataFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawState =
        parsed && parsed.app === "military-terrain" && parsed.state ? parsed.state : parsed;
      if (!rawState || typeof rawState !== "object") throw new Error("文件内容不是学习记录");
      const imported = sanitizeState(rawState);
      const hasData =
        Object.keys(imported.progress).length ||
        Object.keys(imported.wrongBook).length ||
        imported.favorites.length ||
        imported.history.length ||
        Object.values(imported.slain).some((entry) => entry.active) ||
        Object.values(imported.suspicions).some((entry) => entry.active) ||
        imported.activeSession;
      if (!hasData) throw new Error("文件里没有可导入的练习记录");
      const ok = await confirmDialog({
        title: "导入这份学习记录？",
        message: `导入会替换当前浏览器里的进度、错题本、收藏、斩题、存疑和当前练习${cloud.user ? "，随后与账号云端合并" : ""}。建议先导出备份。`,
        okText: "替换并导入",
        danger: true,
      });
      if (!ok) return;
      runtime.runningSince = null;
      state = imported;
      saveState();
      runtime.view = "progress";
      renderActiveView();
      toast("学习记录已导入");
    } catch (error) {
      toast(`导入失败：${error?.message || "文件格式不正确"}`);
    }
  }

  async function resetAllData() {
    const signedIn = Boolean(cloud.user);
    const ok = await confirmDialog({
      title: "清空所有学习记录？",
      message: signedIn
        ? "已练题目、正确率、错题本、收藏、斩题、存疑、当前练习和最近成绩都会清空；当前账号的云端记录也会清空，并阻止旧设备把历史重新合并回来。此操作无法撤销。"
        : "已练题目、正确率、错题本、收藏、斩题、存疑、当前练习和最近成绩都会从本机删除，且无法撤销。登录账号里的云端记录不受影响。",
      okText: "全部清空",
      danger: true,
    });
    if (!ok) return;
    runtime.runningSince = null;
    window.clearTimeout(runtime.syncTimer);
    runtime.syncTimer = 0;
    const clearedAt = Date.now();
    try {
      localStorage.removeItem(GUEST_STORE_KEY);
      if (cloud.user?.id) {
        localStorage.removeItem(accountStoreKey(cloud.user.id));
      }
    } catch {}
    state = defaultState();
    if (signedIn) state.clearedAt = clearedAt;
    persistLocalState();
    hidePauseVeil();
    if (signedIn && cloud.sb) {
      const result = await runCloudSync({ reason: "reset", wait: true });
      if (!result?.ok) {
        runtime.view = "progress";
        renderActiveView();
        toast("本机已清空，云端清空失败；稍后点“立即同步”可重试");
        return;
      }
    }
    runtime.view = "progress";
    renderActiveView();
    toast(signedIn ? "本机与当前账号云端记录已清空" : "学习记录已清空");
  }

  function handleKeyboard(event) {
    const target = event.target;
    const tag = (target?.tagName || "").toLowerCase();
    const editing =
      ["input", "textarea", "select"].includes(tag) || target?.isContentEditable;
    const interactive = editing || ["button", "a"].includes(tag);
    const dialogOpen = Boolean(document.querySelector("dialog[open]"));

    if (runtime.view === "library" && !editing && !dialogOpen && event.key === "/") {
      event.preventDefault();
      $("lib-search").focus();
      return;
    }

    if (runtime.view !== "start" || !state.activeSession || dialogOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (state.activeSession.paused) resumePausedSession();
      else pauseSession();
      return;
    }
    if (state.activeSession.paused || interactive) return;

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      quizPrevious();
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      quizNext();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      quizPrimaryAction();
      return;
    }

    const key = event.key.toUpperCase();
    const question = currentSessionQuestion();
    if (!question) return;
    let letter = "";
    if (/^[A-F]$/.test(key)) letter = key;
    else if (/^[1-6]$/.test(key)) letter = String.fromCharCode(64 + Number(key));
    if (letter && letter.charCodeAt(0) - 65 < question.options.length) {
      event.preventDefault();
      chooseOption(letter);
    }
  }

  function initEvents() {
    document.querySelectorAll(".mt-tab[data-view]").forEach((button) => {
      button.addEventListener("click", () => switchView(button.dataset.view));
    });

    document.addEventListener("click", handleActionClick);
    document.addEventListener("keydown", handleKeyboard);

    $("lib-search").addEventListener("input", (event) => {
      runtime.library.query = event.target.value;
      runtime.library.visibleCount = LIB_PAGE_SIZE;
      renderLibraryList();
    });
    $("lib-chapter").addEventListener("change", (event) => {
      runtime.library.chapter = event.target.value;
      runtime.library.visibleCount = LIB_PAGE_SIZE;
      renderLibraryList();
    });
    $("lib-type").addEventListener("change", (event) => {
      runtime.library.type = event.target.value;
      runtime.library.visibleCount = LIB_PAGE_SIZE;
      renderLibraryList();
    });
    $("lib-source").addEventListener("change", (event) => {
      runtime.library.source = event.target.value;
      runtime.library.visibleCount = LIB_PAGE_SIZE;
      renderLibraryList();
    });
    $("lib-sort").addEventListener("change", (event) => {
      runtime.library.sort = event.target.value;
      renderLibraryList();
    });
    $("lib-only-favorite").addEventListener("click", () => {
      runtime.library.onlyFavorite = !runtime.library.onlyFavorite;
      runtime.library.visibleCount = LIB_PAGE_SIZE;
      syncLibraryControls();
      renderLibraryList();
    });
    $("lib-only-wrong").addEventListener("click", () => {
      runtime.library.onlyWrong = !runtime.library.onlyWrong;
      runtime.library.visibleCount = LIB_PAGE_SIZE;
      syncLibraryControls();
      renderLibraryList();
    });
    $("lib-reset").addEventListener("click", resetLibraryFilters);
    $("lib-more").addEventListener("click", () => {
      runtime.library.visibleCount += LIB_PAGE_SIZE;
      renderLibraryList();
    });

    $("resume-session").addEventListener("click", resumePausedSession);
    $("export-data").addEventListener("click", exportData);
    $("import-data").addEventListener("click", () => $("import-file").click());
    $("import-file").addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      await importDataFile(file);
      event.target.value = "";
    });
    $("reset-data").addEventListener("click", resetAllData);

    $("account-btn").addEventListener("click", openAccountDialog);
    $("account-close").addEventListener("click", () => $("account-dialog").close());
    $("account-sync-now").addEventListener("click", () => void syncNowFromUi());
    $("account-signout").addEventListener("click", () => void signOutAccount());
    $("account-dialog").addEventListener("click", (event) => {
      if (event.target === event.currentTarget) event.currentTarget.close();
    });
    $("auth-switch").addEventListener("click", () => {
      runtime.authMode = runtime.authMode === "login" ? "register" : "login";
      syncAuthFormChrome(true);
      const target =
        runtime.authMode === "register" ? $("auth-nickname") : $("auth-email");
      try {
        target.focus();
      } catch {}
    });
    $("auth-form").addEventListener("submit", (event) => void handleAuthSubmit(event));
    $("data-sync").addEventListener("click", () => void syncNowFromUi());

    $("doubt-form").addEventListener("submit", (event) => {
      event.preventDefault();
      saveDoubtFromForm();
    });
    $("doubt-close").addEventListener("click", closeDoubtDialog);
    $("doubt-cancel").addEventListener("click", closeDoubtDialog);
    $("doubt-remove").addEventListener("click", () => removeDoubt());
    $("doubt-dialog").addEventListener("click", (event) => {
      if (event.target === event.currentTarget) closeDoubtDialog();
    });

    document.addEventListener(
      "change",
      (event) => {
        if (event.target?.id !== "planner-count") return;
        const count = Number(event.target.value);
        if (!COUNT_OPTIONS.includes(count)) return;
        state.planner.count = count;
        saveState();
        renderPlanner();
      },
      true,
    );

    window.addEventListener("beforeunload", () => {
      checkpointTimer();
      persistLocalState();
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        checkpointTimer();
        persistLocalState();
        if (cloud.user && !cloud.syncing) {
          void runCloudSync({ reason: "hidden" });
        }
      } else if (
        state.activeSession &&
        !state.activeSession.paused &&
        !runtime.plannerModeWithSession &&
        runtime.view === "start"
      ) {
        resumeTimer();
      }
    });
  }

  function startTimerLoop() {
    window.clearInterval(runtime.timerId);
    runtime.timerId = window.setInterval(() => {
      if (runtime.view !== "start" || !state.activeSession || state.activeSession.paused) return;
      const timer = $("quiz-timer");
      if (timer) timer.textContent = formatDuration(sessionElapsed());
    }, 500);
  }

  function init() {
    populateLibraryFilters();
    initEvents();
    startTimerLoop();

    if (state.activeSession) {
      runtime.view = "start";
        runtime.plannerModeWithSession = false;
      renderActiveView();
        if (state.activeSession.paused) showPauseVeil();
      else resumeTimer();
    } else {
      runtime.view = "start";
      renderActiveView();
    }
    void initAuth();
  }

  init();
})();
