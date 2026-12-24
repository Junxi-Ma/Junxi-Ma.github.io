import {
  CAMP_LABELS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  VOTE_ABSTAIN,
  VOTE_ABSENT,
  VOTE_UNRECORDED,
  applyLayout,
  assignRoles,
  buildAutoTemplate,
  buildReportText,
  buildTemplate,
  clampInt,
  clearGameProgress,
  cloneGame,
  computeVoteTally,
  confirmRound,
  createGame,
  createRound,
  formatDateTime,
  getActiveRound,
  getBuiltinTemplates,
  getRoleMap,
  getRolePreset,
  hasVoteData,
  layoutSummary,
  normalizeState,
  outcomeText,
  reopenRound,
  resetRoundVotes,
  roleCountTotal,
  roundRecordedCount,
  uid,
  validateSetup,
  validateTemplateConfig,
} from "./engine.js?v=2";

const STORAGE_KEY = "site:werewolf-record:v1";
const BUILTIN_TEMPLATES = getBuiltinTemplates();
const TABS = ["setup", "deal", "vote", "summary"];

const $ = (id) => document.getElementById(id);

const ui = {
  tab: "setup",
  selectedSeat: null,
  dealCursor: 0,
  dealRevealed: false,
  dealSeen: new Set(),
  dealOverview: false,
  templateShape: "long",
  templatePreview: null,
};

let state = loadState();
let toastTimer = 0;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeState(null);
    return normalizeState(JSON.parse(raw));
  } catch {
    return normalizeState(null);
  }
}

function persist() {
  state.current.updatedAt = Date.now();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    const now = new Date();
    $("saveState").textContent = `已自动保存 · ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  } catch {
    $("saveState").textContent = "本机存储不可用";
  }
}

function currentGame() {
  return state.current;
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    return {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[character];
  });
}

function toast(message, isError = false) {
  const element = $("toast");
  element.textContent = message;
  element.classList.toggle("toast--err", Boolean(isError));
  element.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => element.classList.remove("is-on"), 2400);
}

function resetTransient() {
  ui.selectedSeat = null;
  ui.dealCursor = 0;
  ui.dealRevealed = false;
  ui.dealSeen = new Set();
  ui.dealOverview = false;
}

function campClass(camp) {
  return camp === "wolf" ? "role-chip--wolf" : camp === "good" ? "role-chip--good" : "role-chip--third";
}

function roleChip(role) {
  if (!role) return '<span class="role-chip">未分配</span>';
  return `<span class="role-chip ${campClass(role.camp)}">${esc(role.name)}</span>`;
}

function icon(name) {
  const paths = {
    trash:
      '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
    copy:
      '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    download:
      '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 21h16"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
    eye:
      '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff:
      '<path d="m3 3 18 18"/><path d="M10.6 5.2A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a18.7 18.7 0 0 1-3.1 4.1"/><path d="M6.5 6.7C3.6 8.5 2 12 2 12s3.5 7 10 7a9.8 9.8 0 0 0 4.1-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    cards:
      '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    table:
      '<rect x="3" y="6" width="18" height="12" rx="3"/><path d="M7 3v3M17 3v3M7 18v3M17 18v3"/>',
    ballot:
      '<path d="M4 4h16v16H4z"/><path d="m8 12 2.5 2.5L16 9"/>',
    archive:
      '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/>',
  };
  return `<svg class="ww-icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ""}</svg>`;
}

/* ============================================================
   座位图
   ============================================================ */

function tableGeometryHTML(layout) {
  const table = layout.table;
  if (!table) return "";
  if (table.type === "rows") {
    return (table.desks || [])
      .map(
        (desk) =>
          `<div class="table-desk" style="left:${desk.x}px;top:${desk.y}px;width:${desk.w}px;height:${desk.h}px"></div>`,
      )
      .join("");
  }
  if (table.type === "ellipse") {
    return `<div class="table-shape table-shape--ellipse" style="left:${table.x - table.w / 2}px;top:${table.y - table.h / 2}px;width:${table.w}px;height:${table.h}px"><span class="table-shape__label">桌面</span></div>`;
  }
  return `<div class="table-shape" style="left:${table.x}px;top:${table.y}px;width:${table.w}px;height:${table.h}px;border-radius:${table.rx}px"><span class="table-shape__label">桌面</span></div>`;
}

function seatMapHTML(layout, options = {}) {
  const mode = options.mode || "setup";
  const denseRound = layout.shape === "round" && layout.seats.length >= 14;
  const players = options.players || [];
  const playerBySeat = new Map(players.map((player) => [player.seat, player]));
  const roleMap = options.roleMap || new Map();
  const assignments = options.assignments || null;
  const selectedSeat = options.selectedSeat ?? null;

  const seats = layout.seats
    .map((seat) => {
      const style = `--x:${seat.x}px;--y:${seat.y}px`;
      if (mode === "preview") {
        return `<div class="seat seat--preview" style="${style}" aria-label="${seat.n}号座"><span class="seat__num">${seat.n}</span></div>`;
      }

      const player = playerBySeat.get(seat.n);
      const isEmpty = !String(player?.name || "").trim();
      if (mode === "setup") {
        const label = player?.name?.trim() || "未填写";
        return `<button class="seat${selectedSeat === seat.n ? " is-selected" : ""}${isEmpty ? " is-empty" : ""}" type="button" style="${style}" data-setup-seat="${seat.n}" aria-label="${seat.n}号座，${esc(label)}"><span class="seat__num">${seat.n}</span><span class="seat__name">${esc(label)}</span></button>`;
      }

      const role = assignments && player ? roleMap.get(assignments[player.id]) : null;
      const roleLabel = role ? (options.overview ? role.name : "身份已封存") : "";
      const label = player?.name?.trim() || "未命名";
      const classes = [
        "seat",
        selectedSeat === seat.n ? "is-selected" : "",
        isEmpty ? "is-empty" : "",
        role ? "seat--with-role" : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `<button class="${classes}" type="button" style="${style}" data-deal-seat="${seat.n}" data-camp="${esc(role?.camp || "")}" aria-label="${seat.n}号座，${esc(label)}${role ? `，${esc(roleLabel)}` : ""}"><span class="seat__num">${seat.n}</span><span class="seat__name">${esc(label)}</span>${roleLabel ? `<span class="seat__role">${esc(roleLabel)}</span>` : ""}</button>`;
    })
    .join("");

  return `<div class="table-stage${denseRound ? " table-stage--dense" : ""}" data-layout="${esc(layout.id)}">${tableGeometryHTML(layout)}${seats}</div>`;
}

/* ============================================================
   顶部导航
   ============================================================ */

function renderToolbar() {
  document.querySelectorAll(".ww-tab").forEach((tab) => {
    const active = tab.dataset.tab === ui.tab;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  for (const name of TABS) {
    const panel = $(`panel-${name}`);
    if (panel) panel.hidden = name !== ui.tab;
  }
  $("historyCount").textContent = String(state.archives.length);
}

function switchTab(tab) {
  if (!TABS.includes(tab)) return;
  ui.tab = tab;
  renderToolbar();
  if (tab === "setup") renderSetup();
  else if (tab === "deal") renderDeal();
  else if (tab === "vote") renderVote();
  else renderSummary();
  persist();
}

function renderAll() {
  renderToolbar();
  renderSetup();
  renderDeal();
  renderVote();
  renderSummary();
  persist();
}

/* ============================================================
   步骤 01：设置与座位
   ============================================================ */

function templateOptionHTML(template, isActive, isCustom) {
  return `<div class="ww-template-option${isActive ? " is-active" : ""}">
    <button class="ww-template-btn" type="button" data-use-template="${esc(template.id)}">
      <span>${esc(template.name)}</span>
      <span class="ww-template-btn__count">${template.seats.length} 座</span>
    </button>
    ${
      isCustom
        ? `<button class="ww-template-del" type="button" data-delete-template="${esc(template.id)}" aria-label="删除模板 ${esc(template.name)}" title="删除模板">${icon("trash")}</button>`
        : ""
    }
  </div>`;
}

function renderSetup() {
  const game = currentGame();
  const count = game.players.length;
  $("playerCount").value = String(count);
  $("playerCountMinus").disabled = count <= MIN_PLAYERS;
  $("playerCountPlus").disabled = count >= MAX_PLAYERS;

  $("roleList").innerHTML = game.roleConfig
    .map((role) => {
      return `<div class="ww-role-row" data-role-row="${esc(role.id)}">
        <div class="ww-role-row__main">
          <div class="ww-role-row__name">
            <span class="role-chip ${campClass(role.camp)}">${esc(role.short || role.name.slice(0, 1))}</span>
            <span>${esc(role.name)}</span>
          </div>
          <div class="ww-role-row__camp">${CAMP_LABELS[role.camp] || "自定义"}${role.custom ? " · 自定义身份" : ""}</div>
        </div>
        <div class="num">
          <button class="num__btn" type="button" data-role-action="dec" data-role-id="${esc(role.id)}" aria-label="减少${esc(role.name)}">−</button>
          <input class="num__input" type="number" min="0" max="${count}" inputmode="numeric" value="${role.count}" data-role-input="${esc(role.id)}" aria-label="${esc(role.name)}人数">
          <button class="num__btn" type="button" data-role-action="inc" data-role-id="${esc(role.id)}" aria-label="增加${esc(role.name)}">＋</button>
        </div>
        ${
          role.custom
            ? `<button class="ww-role-row__del" type="button" data-role-action="delete" data-role-id="${esc(role.id)}" aria-label="删除自定义身份 ${esc(role.name)}" title="删除自定义身份">${icon("trash")}</button>`
            : ""
        }
      </div>`;
    })
    .join("");

  $("playerList").innerHTML = game.players
    .map((player) => {
      return `<label class="ww-player-row${ui.selectedSeat === player.seat ? " is-selected" : ""}" data-player-row="${player.seat}">
        <span class="ww-seat-tag">${String(player.seat).padStart(2, "0")}</span>
        <input class="input" id="name-seat-${player.seat}" type="text" maxlength="12" value="${esc(player.name)}" placeholder="${player.seat}号玩家姓名" autocomplete="off" data-player-id="${esc(player.id)}" data-player-seat="${player.seat}">
      </label>`;
    })
    .join("");

  const activeId = game.layout.id;
  const options = [
    ...BUILTIN_TEMPLATES.map((template) => templateOptionHTML(template, activeId === template.id, false)),
    ...state.customTemplates.map((template) => templateOptionHTML(template, activeId === template.id, true)),
  ];
  $("templateStrip").innerHTML = options.join("");

  $("layoutBadge").textContent = `${game.layout.name} · ${game.layout.seats.length} 座`;
  $("setupMap").innerHTML = seatMapHTML(game.layout, {
    mode: "setup",
    players: game.players,
    selectedSeat: ui.selectedSeat,
  });
  $("setupMapCaption").innerHTML = `<span><b>当前桌型：</b>${esc(game.layout.name)}，共 ${game.layout.seats.length} 个座位</span><span>${esc(layoutSummary(game.layout))}。点击座位可定位到左侧名单；小屏可左右滑动查看整桌。</span>`;

  renderSetupStatus();
}

function renderSetupStatus() {
  const game = currentGame();
  const total = roleCountTotal(game.roleConfig);
  const count = game.players.length;
  const roleBadge = $("roleTotalBadge");
  roleBadge.textContent = `${total} / ${count}`;
  roleBadge.className = `badge ${total === count ? "badge--ok" : "badge--err"}`;

  const warning = $("roleWarning");
  warning.hidden = total === count;
  warning.textContent = `身份数量合计 ${total} 人，与当前 ${count} 个座位不一致，请调整身份或人数。`;

  const checked = validateSetup(game);
  const status = $("setupStatus");
  status.textContent = checked.ok ? "配置完成" : "待完善";
  status.className = `badge ${checked.ok ? "badge--ok" : ""}`;
  $("btnGoDeal").disabled = !checked.ok;
  $("setupValidation").innerHTML = checked.ok
    ? "名单、人数与身份数量已经对应，可以随机分配身份。"
    : checked.errors.map((error) => esc(error)).join("；");
}

function ensureProgressCanReset(message) {
  if (!hasVoteData(currentGame())) return true;
  return window.confirm(message);
}

function changePlayerCount(nextCount) {
  const game = currentGame();
  const next = clampInt(nextCount, MIN_PLAYERS, MAX_PLAYERS, game.players.length);
  if (next === game.players.length) {
    $("playerCount").value = String(game.players.length);
    return;
  }
  if (!ensureProgressCanReset("调整人数会改变座位与身份配置，并清空当前身份分配和投票记录。继续吗？")) {
    $("playerCount").value = String(game.players.length);
    return;
  }
  applyLayout(game, buildAutoTemplate(next));
  resetTransient();
  renderAll();
  toast(`已调整为 ${next} 人，座位图已自动匹配`);
}

function changeRoleCount(roleId, nextValue) {
  const game = currentGame();
  const role = game.roleConfig.find((item) => item.id === roleId);
  if (!role) return;
  const next = clampInt(nextValue, 0, game.players.length, role.count);
  if (next === role.count) {
    renderSetup();
    return;
  }
  if (!ensureProgressCanReset("调整身份数量会清空已经分配的身份和投票记录。继续吗？")) {
    renderSetup();
    return;
  }
  role.count = next;
  clearGameProgress(game);
  resetTransient();
  renderAll();
}

function applyRolePreset() {
  const game = currentGame();
  if (!ensureProgressCanReset("套用人数模板会覆盖当前身份数量，并清空已分配身份和投票记录。继续吗？")) return;
  const preset = getRolePreset(game.players.length);
  for (const role of game.roleConfig) role.count = role.custom ? 0 : preset[role.id] || 0;
  clearGameProgress(game);
  resetTransient();
  renderAll();
  toast(`已套用 ${game.players.length} 人身份模板`);
}

function useTemplate(template) {
  const game = currentGame();
  const countChanges = game.players.length !== template.seats.length;
  if (
    countChanges &&
    hasVoteData(game) &&
    !window.confirm(`「${template.name}」有 ${template.seats.length} 个座位，与当前人数不同。切换会清空已有身份和投票记录，继续吗？`)
  ) {
    return;
  }
  const oldCount = game.players.length;
  applyLayout(game, template);
  if (countChanges) resetTransient();
  renderAll();
  toast(
    countChanges
      ? `已切换为「${template.name}」，人数 ${oldCount} → ${template.seats.length}`
      : `已切换为「${template.name}」，座位号与名单保持不变`,
  );
}

function deleteCustomTemplate(templateId) {
  const template = state.customTemplates.find((item) => item.id === templateId);
  if (!template) return;
  if (!window.confirm(`从模板库删除「${template.name}」？当前对局仍会保留这套座位布局。`)) return;
  state.customTemplates = state.customTemplates.filter((item) => item.id !== templateId);
  persist();
  renderSetup();
  toast("自定义桌型模板已删除");
}

/* ============================================================
   桌型模板建造器
   ============================================================ */

function openModal(element) {
  element.classList.add("is-open");
  document.body.style.overflow = "hidden";
}

function closeModal(element) {
  element.classList.remove("is-open");
  if (!document.querySelector(".modal.is-open")) document.body.style.overflow = "";
}

function setTemplateShape(shape) {
  if (!["long", "round", "square", "rows"].includes(shape)) return;
  ui.templateShape = shape;
  document.querySelectorAll("[data-tpl-shape]").forEach((button) => {
    const active = button.dataset.tplShape === shape;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll("[data-tpl-fields]").forEach((section) => {
    section.hidden = section.dataset.tplFields !== shape;
  });
  updateTemplatePreview();
}

function readTemplateForm() {
  const shape = ui.templateShape;
  let config;
  if (shape === "long") {
    config = {
      left: Number($("tplLongLeft").value),
      right: Number($("tplLongRight").value),
      bottom: $("tplLongBottom").checked,
      top: $("tplLongTop").checked,
    };
  } else if (shape === "round") {
    config = { count: Number($("tplRoundCount").value) };
  } else if (shape === "square") {
    config = { eachSide: Number($("tplSquareEach").value) };
  } else {
    config = { rows: Number($("tplRowsRows").value), cols: Number($("tplRowsCols").value) };
  }
  return { shape, config, name: $("tplName").value.trim() };
}

function updateTemplatePreview() {
  const draft = readTemplateForm();
  const checked = validateTemplateConfig(draft.shape, draft.config);
  const note = $("tplPreviewNote");
  const count = $("tplPreviewCount");
  const saveButton = $("tplSaveBtn");
  count.textContent = `${checked.seatCount} 座`;
  if (!checked.ok) {
    ui.templatePreview = null;
    $("tplPreviewMap").innerHTML = "";
    note.textContent = checked.error;
    note.classList.add("is-error");
    saveButton.disabled = true;
    return;
  }
  const template = buildTemplate(
    draft.shape,
    checked.config,
    draft.name || "自定义桌型",
    "preview",
  );
  ui.templatePreview = template;
  $("tplPreviewMap").innerHTML = seatMapHTML(template, { mode: "preview" });
  note.textContent = layoutSummary(template);
  note.classList.remove("is-error");
  saveButton.disabled = false;
}

function openTemplateBuilder() {
  const count = currentGame().players.length;
  $("tplName").value = "我的桌型";
  if (count <= 12) {
    const sides = count - 2;
    $("tplLongLeft").value = String(Math.min(5, Math.ceil(sides / 2)));
    $("tplLongRight").value = String(Math.min(5, Math.floor(sides / 2)));
    $("tplLongBottom").checked = true;
    $("tplLongTop").checked = true;
    ui.templateShape = "long";
  } else {
    $("tplRoundCount").value = String(count);
    ui.templateShape = "round";
  }
  document.querySelectorAll("[data-tpl-shape]").forEach((button) => {
    const active = button.dataset.tplShape === ui.templateShape;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll("[data-tpl-fields]").forEach((section) => {
    section.hidden = section.dataset.tplFields !== ui.templateShape;
  });
  updateTemplatePreview();
  openModal($("templateModal"));
  window.setTimeout(() => $("tplName").focus(), 60);
}

function saveTemplateFromBuilder(event) {
  event.preventDefault();
  const draft = readTemplateForm();
  if (!draft.name) {
    toast("请填写桌型名称", true);
    $("tplName").focus();
    return;
  }
  const checked = validateTemplateConfig(draft.shape, draft.config);
  if (!checked.ok) {
    toast(checked.error, true);
    return;
  }
  const template = buildTemplate(draft.shape, checked.config, draft.name, uid("tpl"));
  const game = currentGame();
  const countChanges = game.players.length !== template.seats.length;
  if (
    countChanges &&
    hasVoteData(game) &&
    !window.confirm("应用新桌型会改变人数，并清空当前身份和投票记录。仍要保存并应用吗？")
  ) {
    return;
  }
  state.customTemplates.unshift(template);
  if (state.customTemplates.length > 30) state.customTemplates.length = 30;
  applyLayout(game, template);
  if (countChanges) resetTransient();
  closeModal($("templateModal"));
  renderAll();
  switchTab("setup");
  toast(`已保存并应用「${template.name}」`);
}

/* ============================================================
   步骤 02：发牌
   ============================================================ */

function dealEmptyHTML() {
  const checked = validateSetup(currentGame());
  if (!checked.ok) {
    return `<section class="panel"><div class="ww-empty">
      <div class="ww-empty__mark">${icon("cards")}</div>
      <h2>先把名单与身份补齐</h2>
      <p>${checked.errors.map(esc).join("；")}</p>
      <button class="btn btn--primary" type="button" data-go-tab="setup">回到设置与座位</button>
    </div></section>`;
  }
  return `<section class="panel"><div class="ww-empty">
    <div class="ww-empty__mark">${icon("cards")}</div>
    <h2>名单已就绪，等待随机发牌</h2>
    <p>系统会用浏览器加密随机源打乱身份，再按座位分配。发牌后可以逐人查看，也可以打开主持人总览核对。</p>
    <button class="btn btn--primary" type="button" data-deal-action="deal">${icon("cards")} 随机分配身份</button>
  </div></section>`;
}

function renderDeal() {
  const root = $("dealRoot");
  const game = currentGame();
  if (!game.assignments) {
    root.innerHTML = dealEmptyHTML();
    return;
  }

  const count = game.players.length;
  ui.dealCursor = clampInt(ui.dealCursor, 0, count - 1, 0);
  const player = game.players[ui.dealCursor];
  const roleMap = getRoleMap(game);
  const role = roleMap.get(game.assignments[player.id]);
  const roleKinds = game.roleConfig.filter((item) => item.count > 0).length;
  const revealed = ui.dealRevealed && role;

  root.innerHTML = `
    <div class="stat-grid">
      <div class="stat">
        <div class="stat__label">本局座位</div>
        <div class="stat__value">${count}</div>
        <div class="stat__hint">${esc(game.layout.name)}</div>
      </div>
      <div class="stat">
        <div class="stat__label">身份种类</div>
        <div class="stat__value">${roleKinds}</div>
        <div class="stat__hint">共 ${roleCountTotal(game.roleConfig)} 张身份牌</div>
      </div>
      <div class="stat">
        <div class="stat__label">已逐人查看</div>
        <div class="stat__value ${ui.dealSeen.size === count ? "is-ok" : ""}">${ui.dealSeen.size} / ${count}</div>
        <div class="stat__hint">查看后翻到下一位会自动盖上</div>
      </div>
      <div class="stat">
        <div class="stat__label">发牌时间</div>
        <div class="stat__value" style="font-size:22px;line-height:1.2">${formatDateTime(game.dealtAt).slice(11)}</div>
        <div class="stat__hint">${formatDateTime(game.dealtAt).slice(0, 10)}</div>
      </div>
    </div>

    <div class="deal-grid">
      <section class="panel">
        <div class="panel__head">
          <span class="panel__title"><span class="mono-label">牌</span>逐人发牌</span>
          <span class="badge ${revealed ? "badge--accent" : ""}">${revealed ? "身份已翻开" : "等待本人查看"}</span>
        </div>
        <div class="panel__body">
          <div class="deal-stage">
            <div class="deal-progress">
              <span>第 ${ui.dealCursor + 1} / ${count} 位</span>
              <div class="deal-progress__bar"><div class="deal-progress__fill" style="width:${((ui.dealCursor + 1) / count) * 100}%"></div></div>
              <span>${player.seat} 号座</span>
            </div>
            <div class="deal-card${revealed ? " is-revealed" : ""}" data-camp="${esc(role?.camp || "")}">
              <div class="deal-card__seat">SEAT ${String(player.seat).padStart(2, "0")}</div>
              <div class="deal-card__name">${esc(player.name)}</div>
              ${
                revealed
                  ? `<div class="deal-card__role">${esc(role.name)}</div>
                     <span class="role-chip ${campClass(role.camp)}">${CAMP_LABELS[role.camp]}</span>
                     <p class="deal-card__desc">${esc(role.desc)}</p>`
                  : `<div class="deal-card__hint">请把设备交给本人，确认姓名后查看身份</div>`
              }
            </div>
            <div class="deal-card__actions">
              ${
                revealed
                  ? `<button class="btn btn--ghost" type="button" data-deal-action="hide">盖上身份</button>
                     <button class="btn btn--primary" type="button" data-deal-action="next">下一位 ${icon("arrow")}</button>`
                  : `<button class="btn btn--primary" type="button" data-deal-action="reveal">${icon("eye")} 查看我的身份</button>`
              }
            </div>
            <div class="deal-rail" aria-label="选择座位">
              ${game.players
                .map(
                  (item, index) =>
                    `<button class="deal-chip${index === ui.dealCursor ? " is-active" : ""}${ui.dealSeen.has(item.id) ? " is-seen" : ""}" type="button" data-deal-chip="${index}" aria-label="查看 ${item.seat} 号 ${esc(item.name)}" title="${esc(item.name)}">${item.seat}号</button>`,
                )
                .join("")}
            </div>
          </div>
        </div>
      </section>

      <section class="panel">
        <div class="panel__head">
          <span class="panel__title"><span class="mono-label">座</span>身份与座位对照</span>
          <button class="btn btn--ghost btn--sm" type="button" data-deal-action="overview">${ui.dealOverview ? `${icon("eyeOff")} 隐藏主持人总览` : `${icon("eye")} 主持人总览`}</button>
        </div>
        <div class="panel__body">
          <div class="seat-map-scroll">
            ${seatMapHTML(game.layout, {
              mode: "deal",
              players: game.players,
              assignments: game.assignments,
              roleMap,
              overview: ui.dealOverview,
              selectedSeat: player.seat,
            })}
          </div>
          <div class="ww-map-caption">
            <span><b>${ui.dealOverview ? "总览已打开" : "身份默认封存"}</b>，点击任一座位可直接切换到该玩家。</span>
            <span>${esc(layoutSummary(game.layout))}。</span>
          </div>
        </div>
      </section>
    </div>

    <div class="ww-actions" style="margin-top:16px">
      <button class="btn btn--ghost" type="button" data-deal-action="redeal">重新随机分配</button>
      <span class="spacer"></span>
      <button class="btn btn--primary" type="button" data-go-tab="vote">身份确认完毕，去记录投票 ${icon("arrow")}</button>
    </div>`;
}

function doDeal(confirmExisting = true) {
  const game = currentGame();
  const checked = validateSetup(game);
  if (!checked.ok) {
    toast(checked.errors[0] || "请先完善设置", true);
    switchTab("setup");
    return;
  }
  if (
    confirmExisting &&
    hasVoteData(game) &&
    !window.confirm("重新随机分配会清空当前所有投票记录。仍要继续吗？")
  ) {
    return;
  }
  assignRoles(game);
  resetTransient();
  renderAll();
  switchTab("deal");
  toast("身份已随机分配，请按座位逐人查看");
}

/* ============================================================
   步骤 03：投票
   ============================================================ */

function voteEmptyHTML() {
  const game = currentGame();
  if (!game.assignments) {
    return `<section class="panel"><div class="ww-empty">
      <div class="ww-empty__mark">${icon("ballot")}</div>
      <h2>先分配身份，再开始投票</h2>
      <p>投票记录会关联每位玩家的座位与身份。发牌完成后，再回来逐轮记录每个人的选择。</p>
      <button class="btn btn--primary" type="button" data-go-tab="deal">去分配身份</button>
    </div></section>`;
  }
  return `<section class="panel"><div class="ww-empty">
    <div class="ww-empty__mark">${icon("ballot")}</div>
    <h2>还没有投票轮次</h2>
    <p>每一轮可以记录所有玩家投给谁、弃票、不参与或尚未记录。选择会自动保存，并实时汇总当前票型。</p>
    <button class="btn btn--primary" type="button" data-vote-action="add-round">＋ 开始第 1 轮投票</button>
  </div></section>`;
}

function voteRowHTML(player, game, round, roleMap) {
  const value = round.votes[player.id] ?? VOTE_UNRECORDED;
  const role = roleMap.get(game.assignments[player.id]);
  const isSpecial = value === VOTE_ABSTAIN || value === VOTE_ABSENT;
  const disabled = round.confirmed ? " disabled" : "";
  const targetOptions = game.players
    .filter((target) => target.id !== player.id || value === target.id)
    .map(
      (target) =>
        `<option value="${esc(target.id)}"${value === target.id ? " selected" : ""}>${target.seat}号 · ${esc(target.name)}</option>`,
    )
    .join("");
  return `<div class="vote-row${isSpecial ? " is-abstain" : ""}">
    <span class="vote-row__seat">${String(player.seat).padStart(2, "0")}</span>
    <span class="vote-row__person" title="${esc(player.name)}">${esc(player.name)}</span>
    ${roleChip(role)}
    <select class="select vote-select${value !== VOTE_UNRECORDED ? " has-value" : ""}" data-vote-voter="${esc(player.id)}" aria-label="${player.seat}号 ${esc(player.name)} 的投票选择"${disabled}>
      <option value="${VOTE_UNRECORDED}"${value === VOTE_UNRECORDED ? " selected" : ""}>未记录</option>
      <option value="${VOTE_ABSTAIN}"${value === VOTE_ABSTAIN ? " selected" : ""}>弃票</option>
      <option value="${VOTE_ABSENT}"${value === VOTE_ABSENT ? " selected" : ""}>不参与 / 出局</option>
      <optgroup label="投票给">${targetOptions}</optgroup>
    </select>
  </div>`;
}

function renderVote() {
  const root = $("voteRoot");
  const game = currentGame();
  if (!game.assignments || !game.rounds.length) {
    root.innerHTML = voteEmptyHTML();
    return;
  }

  const round = getActiveRound(game);
  if (!round) {
    root.innerHTML = voteEmptyHTML();
    return;
  }
  game.activeRoundId = round.id;
  const roleMap = getRoleMap(game);
  const tally = computeVoteTally(game, round);
  const recorded = roundRecordedCount(game, round);
  const maxCount = Math.max(1, tally.ranked[0]?.count || 1);
  const topIds = new Set(tally.outcome.players.map((player) => player.playerId));
  const outcomeClass =
    tally.outcome.type === "empty" ? " is-empty" : tally.outcome.type === "tie" ? " is-tie" : "";

  root.innerHTML = `
    <div class="ww-round-bar">
      <div class="ww-round-tabs" role="tablist" aria-label="投票轮次">
        ${game.rounds
          .map(
            (item) =>
              `<button class="ww-round-tab${item.id === round.id ? " is-active" : ""}" type="button" role="tab" aria-selected="${item.id === round.id}" data-round-id="${esc(item.id)}"><span class="ww-round-tab__state${item.confirmed ? " is-confirmed" : ""}"></span>第 ${item.no} 轮</button>`,
          )
          .join("")}
      </div>
      <button class="btn btn--ghost btn--sm" type="button" data-vote-action="add-round">＋ 新增一轮</button>
    </div>

    <div class="vote-grid">
      <section class="panel vote-sheet">
        <div class="panel__head">
          <span class="panel__title"><span class="mono-label">${String(round.no).padStart(2, "0")}</span>第 ${round.no} 轮投票</span>
          <div class="panel__actions">
            <span class="badge ${round.confirmed ? "badge--ok" : "badge--accent"}">${round.confirmed ? "已确认" : `记录中 ${recorded}/${game.players.length}`}</span>
            <button class="icon-btn icon-btn--danger" type="button" data-vote-action="delete-round" aria-label="删除第 ${round.no} 轮" title="删除本轮">${icon("trash")}</button>
          </div>
        </div>
        <div class="vote-list">
          ${game.players.map((player) => voteRowHTML(player, game, round, roleMap)).join("")}
        </div>
        <div class="vote-note-wrap">
          <label class="field">
            <span class="field__label">本轮备注（可选）</span>
            <input class="input vote-note" type="text" maxlength="120" value="${esc(round.note)}" placeholder="例如：平票后重新投票；3 号被女巫毒杀无法投票" data-round-note${round.confirmed ? " disabled" : ""}>
          </label>
        </div>
        <div class="vote-sheet__foot">
          ${
            round.confirmed
              ? `<span class="badge badge--ok">本轮已锁定</span><span class="spacer"></span><button class="btn btn--primary btn--sm" type="button" data-vote-action="reopen">修改本轮</button>`
              : `<button class="btn btn--primary btn--sm" type="button" data-vote-action="confirm">确认本轮（${recorded}/${game.players.length}）</button>
                 <button class="btn btn--ghost btn--sm" type="button" data-vote-action="reset">清空本轮</button>
                 <span class="spacer"></span>
                 <span class="ww-subtle">所有选择自动保存</span>`
          }
        </div>
      </section>

      <aside class="panel tally-panel">
        <div class="panel__head">
          <span class="panel__title"><span class="mono-label">票</span>实时票型</span>
          <span class="badge">${tally.effectiveVotes} 张有效票</span>
        </div>
        <div class="panel__body">
          <div class="tally-outcome${outcomeClass}">${esc(outcomeText(tally))}</div>
          <div class="tally-list">
            ${
              tally.ranked.length
                ? tally.ranked
                    .map(
                      (item, index) =>
                        `<div class="tally-row${topIds.has(item.playerId) ? " is-top" : ""}">
                          <span class="tally-row__rank">${String(index + 1).padStart(2, "0")}</span>
                          <div class="tally-row__main">
                            <div class="tally-row__top"><span class="tally-row__name">${item.seat}号 ${esc(item.name)}</span></div>
                            <div class="tally-row__bar"><div class="tally-row__fill" style="width:${(item.count / maxCount) * 100}%"></div></div>
                          </div>
                          <span class="tally-row__count">${item.count}</span>
                        </div>`,
                    )
                    .join("")
                : '<div class="ww-subtle" style="padding:8px 0">选择投票对象后，这里会实时生成排名。</div>'
            }
          </div>
          <div class="tally-stats">
            <div class="tally-stat"><b>${tally.effectiveVotes}</b><span>有效投票</span></div>
            <div class="tally-stat"><b>${tally.abstain}</b><span>弃票</span></div>
            <div class="tally-stat"><b>${tally.absent}</b><span>不参与 / 出局</span></div>
            <div class="tally-stat"><b>${tally.unrecorded}</b><span>未记录</span></div>
          </div>
        </div>
      </aside>
    </div>

    <div class="vote-footer-actions">
      <span class="ww-subtle">投票对象不包含自己；出局或本轮无投票权的玩家请选择「不参与 / 出局」。</span>
      <button class="btn btn--ghost" type="button" data-go-tab="summary">查看完整记录 ${icon("arrow")}</button>
    </div>`;
}

function addRound() {
  const game = currentGame();
  if (!game.assignments) {
    toast("请先分配身份", true);
    return;
  }
  const active = getActiveRound(game);
  if (active && !active.confirmed) {
    const hasSomething =
      roundRecordedCount(game, active) > 0 || String(active.note || "").trim().length > 0;
    if (
      hasSomething &&
      !window.confirm(`第 ${active.no} 轮还没有确认，仍要新增下一轮吗？`)
    ) {
      return;
    }
  }
  const round = createRound(game);
  renderVote();
  renderSummary();
  persist();
  toast(`已新增第 ${round.no} 轮投票`);
}

function deleteActiveRound() {
  const game = currentGame();
  const round = getActiveRound(game);
  if (!round) return;
  if (!window.confirm(`删除第 ${round.no} 轮及其全部投票记录？`)) return;
  game.rounds = game.rounds.filter((item) => item.id !== round.id);
  game.activeRoundId = game.rounds.at(-1)?.id || null;
  renderVote();
  renderSummary();
  persist();
  toast(`已删除第 ${round.no} 轮`);
}

/* ============================================================
   步骤 04：汇总
   ============================================================ */

function summaryEmptyHTML() {
  const game = currentGame();
  const roleReady = Boolean(game.assignments);
  return `<section class="panel"><div class="ww-empty">
    <div class="ww-empty__mark">${icon("archive")}</div>
    <h2>${roleReady ? "还没有可汇总的投票" : "对局记录会汇总在这里"}</h2>
    <p>${roleReady ? "至少添加一轮投票后，这里会生成所有人的身份表、逐轮投票矩阵和每轮票型。" : "完成身份分配并记录投票后，可以查看每个座位投给谁，也可以复制战报、导出 JSON 或归档整局。"}</p>
    <button class="btn btn--primary" type="button" data-go-tab="${roleReady ? "vote" : "setup"}">${roleReady ? "去记录投票" : "去设置本局"}</button>
  </div></section>`;
}

function summaryCellHTML(value, playerMap, topIds) {
  if (value === VOTE_ABSTAIN) return '<span class="matrix-cell matrix-cell--abstain">弃票</span>';
  if (value === VOTE_ABSENT) return '<span class="matrix-cell matrix-cell--absent">不参与</span>';
  if (value === VOTE_UNRECORDED) return '<span class="matrix-cell matrix-cell--unrecorded">未记录</span>';
  const target = playerMap.get(value);
  if (!target) return '<span class="matrix-cell matrix-cell--unrecorded">未记录</span>';
  return `<span class="matrix-cell${topIds.has(value) ? " matrix-cell--top" : ""}">${target.seat}号 ${esc(target.name)}</span>`;
}

function renderSummary() {
  const root = $("summaryRoot");
  const game = currentGame();
  if (!game.rounds.length) {
    root.innerHTML = summaryEmptyHTML();
    return;
  }

  const roleMap = getRoleMap(game);
  const playerMap = new Map(game.players.map((player) => [player.id, player]));
  const tallies = new Map(game.rounds.map((round) => [round.id, computeVoteTally(game, round)]));
  const confirmed = game.rounds.filter((round) => round.confirmed).length;
  const roleKinds = game.roleConfig.filter((role) => role.count > 0).length;

  const identityRows = game.assignments
    ? game.players
        .map((player) => {
          const role = roleMap.get(game.assignments[player.id]);
          return `<tr>
            <td><span class="ww-mono">${String(player.seat).padStart(2, "0")}</span></td>
            <td>${esc(player.name)}</td>
            <td>${roleChip(role)}</td>
            <td>${role ? esc(CAMP_LABELS[role.camp] || "自定义") : "—"}</td>
          </tr>`;
        })
        .join("")
    : "";

  const matrixHead = game.rounds
    .map(
      (round) =>
        `<th title="${round.confirmed ? "已确认" : "记录中"}">第 ${round.no} 轮 · ${round.confirmed ? "已确认" : "记录中"}</th>`,
    )
    .join("");
  const matrixRows = game.players
    .map((player) => {
      const cells = game.rounds
        .map((round) => {
          const tally = tallies.get(round.id);
          const topIds = new Set(tally.outcome.players.map((item) => item.playerId));
          return `<td>${summaryCellHTML(round.votes[player.id] ?? VOTE_UNRECORDED, playerMap, topIds)}</td>`;
        })
        .join("");
      return `<tr><td><span class="ww-mono">${String(player.seat).padStart(2, "0")}</span></td><td>${esc(player.name)}</td>${cells}</tr>`;
    })
    .join("");

  const roundOutcomes = game.rounds
    .map((round) => {
      const tally = tallies.get(round.id);
      return `<div class="round-outcome">
        <div class="round-outcome__head"><span>第 ${round.no} 轮</span><span class="badge ${round.confirmed ? "badge--ok" : ""}">${round.confirmed ? "已确认" : "记录中"}</span></div>
        <div class="round-outcome__text">${esc(outcomeText(tally))}<br>有效票 ${tally.effectiveVotes} · 弃票 ${tally.abstain} · 不参与 ${tally.absent} · 未记录 ${tally.unrecorded}${String(round.note || "").trim() ? `<br>备注：${esc(round.note.trim())}` : ""}</div>
      </div>`;
    })
    .join("");

  root.innerHTML = `
    <div class="stat-grid">
      <div class="stat"><div class="stat__label">本局座位</div><div class="stat__value">${game.players.length}</div><div class="stat__hint">${esc(game.layout.name)}</div></div>
      <div class="stat"><div class="stat__label">身份种类</div><div class="stat__value">${roleKinds}</div><div class="stat__hint">${game.assignments ? "已完成随机分配" : "尚未分配"}</div></div>
      <div class="stat"><div class="stat__label">投票轮次</div><div class="stat__value">${game.rounds.length}</div><div class="stat__hint">逐轮记录每个人的选择</div></div>
      <div class="stat"><div class="stat__label">已确认轮次</div><div class="stat__value ${confirmed === game.rounds.length ? "is-ok" : "is-warn"}">${confirmed}</div><div class="stat__hint">${confirmed === game.rounds.length ? "全部轮次已确认" : `还有 ${game.rounds.length - confirmed} 轮记录中`}</div></div>
    </div>

    <section class="panel summary-panel" style="margin-top:16px">
      <div class="panel__head">
        <span class="panel__title"><span class="mono-label">录</span>身份与投票总表</span>
        <div class="panel__actions">
          <button class="btn btn--ghost btn--sm" type="button" data-summary-action="copy">${icon("copy")} 复制战报</button>
          <button class="btn btn--ghost btn--sm" type="button" data-summary-action="export">${icon("download")} 导出本局 JSON</button>
        </div>
      </div>
      <div class="panel__body">
        <div class="summary-meta">
          <span><b>对局：</b>${esc(game.title)}</span>
          <span><b>时间：</b>${formatDateTime(game.createdAt)}</span>
          <span><b>桌型：</b>${esc(game.layout.name)} · ${game.players.length} 座</span>
          <span><b>发牌：</b>${game.dealtAt ? formatDateTime(game.dealtAt) : "未分配"}</span>
        </div>

        <div>
          <div class="summary-block__head">
            <span class="summary-block__title">每个人的身份</span>
            <span class="badge ${game.assignments ? "badge--ok" : "badge--err"}">${game.assignments ? "已记录" : "未分配"}</span>
          </div>
          ${
            game.assignments
              ? `<div class="table-wrap"><table class="table summary-table"><thead><tr><th>座位</th><th>玩家</th><th>身份</th><th>阵营</th></tr></thead><tbody>${identityRows}</tbody></table></div>`
              : '<p class="ww-subtle">尚未随机分配身份。</p>'
          }
        </div>

        <div>
          <div class="summary-block__head">
            <span class="summary-block__title">逐轮投票矩阵</span>
            <span class="ww-subtle">单元格 = 该玩家在该轮投给谁</span>
          </div>
          <div class="table-wrap">
            <table class="table summary-table">
              <thead><tr><th>座位</th><th>玩家</th>${matrixHead}</tr></thead>
              <tbody>${matrixRows}</tbody>
            </table>
          </div>
          <div class="round-outcomes">${roundOutcomes}</div>
        </div>

        <div class="summary-actions">
          <div>
            <div class="summary-block__title">保存这一局</div>
            <div class="ww-subtle">归档后会把本局完整移入历史记录，并创建一个新的空白工作台。</div>
          </div>
          <div class="ww-actions">
            <button class="btn btn--ghost" type="button" data-summary-action="copy">${icon("copy")} 复制战报</button>
            <button class="btn btn--ghost" type="button" data-summary-action="export">${icon("download")} 导出 JSON</button>
            <button class="btn btn--primary" type="button" data-summary-action="archive">${icon("archive")} 归档本局并新建下一局</button>
          </div>
        </div>
      </div>
    </section>`;
}

function archiveCurrentGame() {
  const game = currentGame();
  if (!game.assignments) {
    toast("请先完成身份分配再归档", true);
    return;
  }
  const draftRounds = game.rounds.filter((round) => !round.confirmed).length;
  if (
    draftRounds > 0 &&
    !window.confirm(`还有 ${draftRounds} 轮投票尚未确认，仍要归档这一局吗？`)
  ) {
    return;
  }
  const snapshot = {
    id: uid("archive"),
    archivedAt: Date.now(),
    game: cloneGame(game),
  };
  state.archives = state.archives.filter((item) => item.game.id !== game.id);
  state.archives.unshift(snapshot);
  if (state.archives.length > 80) state.archives.length = 80;
  state.current = createGame();
  resetTransient();
  renderAll();
  switchTab("setup");
  toast(`已归档「${snapshot.game.title}」，并新建下一局`);
}

/* ============================================================
   导出、复制、历史与备份
   ============================================================ */

function dateStamp(timestamp = Date.now()) {
  const date = new Date(timestamp);
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
}

function downloadJSON(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  textarea.remove();
  return ok;
}

function exportCurrentGame() {
  const game = currentGame();
  downloadJSON(`狼人杀记录-${dateStamp(game.createdAt)}.json`, {
    app: "werewolf-record",
    version: 1,
    exportedAt: new Date().toISOString(),
    game,
  });
  toast("本局 JSON 已导出");
}

function exportArchive(archiveId) {
  const archive = state.archives.find((item) => item.id === archiveId);
  if (!archive) return;
  downloadJSON(`狼人杀记录-${dateStamp(archive.archivedAt)}-${archive.game.players.length}人.json`, {
    app: "werewolf-record",
    version: 1,
    exportedAt: new Date().toISOString(),
    game: archive.game,
  });
  toast("对局 JSON 已导出");
}

function currentIsDirty() {
  const game = currentGame();
  return (
    game.players.some((player) => String(player.name || "").trim()) ||
    Boolean(game.assignments) ||
    hasVoteData(game)
  );
}

function renderHistoryModal() {
  const game = currentGame();
  $("historyCurrent").innerHTML = `<div class="history-current">
    <div>
      <div class="history-current__title">当前工作台 · ${esc(game.title)}</div>
      <div class="history-current__meta">${game.players.length} 座 · ${game.assignments ? `已分配 ${roleCountTotal(game.roleConfig)} 张身份` : "尚未分配身份"} · ${game.rounds.length} 轮投票</div>
    </div>
    <button class="btn btn--ghost btn--sm" type="button" data-history-action="go-summary">打开当前记录</button>
  </div>`;
  $("archiveCount").textContent = `${state.archives.length} 份`;
  if (!state.archives.length) {
    $("archiveList").innerHTML =
      '<div class="empty">还没有归档对局。完成一局后，在「记录汇总」里点击“归档本局并新建下一局”。</div>';
    return;
  }
  $("archiveList").innerHTML = state.archives
    .map((item) => {
      const saved = item.game;
      return `<article class="archive-item">
        <div class="archive-item__main">
          <div class="archive-item__title">${esc(saved.title)}</div>
          <div class="archive-item__meta">${formatDateTime(item.archivedAt)} 归档 · ${esc(saved.layout.name)} · ${saved.players.length} 人 · ${saved.rounds.length} 轮投票</div>
        </div>
        <div class="archive-item__actions">
          <button class="btn btn--primary btn--sm" type="button" data-archive-action="load" data-archive-id="${esc(item.id)}">载入</button>
          <button class="btn btn--ghost btn--sm" type="button" data-archive-action="export" data-archive-id="${esc(item.id)}">导出</button>
          <button class="icon-btn icon-btn--danger" type="button" data-archive-action="delete" data-archive-id="${esc(item.id)}" aria-label="删除归档 ${esc(saved.title)}" title="删除归档">${icon("trash")}</button>
        </div>
      </article>`;
    })
    .join("");
}

function openHistoryModal() {
  renderHistoryModal();
  openModal($("historyModal"));
}

function loadArchive(archiveId) {
  const archive = state.archives.find((item) => item.id === archiveId);
  if (!archive) return;
  if (
    currentIsDirty() &&
    !window.confirm(`载入「${archive.game.title}」会替换当前工作台，未归档的当前进度将丢失。继续吗？`)
  ) {
    return;
  }
  state.current = cloneGame(archive.game);
  resetTransient();
  closeModal($("historyModal"));
  renderAll();
  switchTab("summary");
  toast(`已载入「${archive.game.title}」`);
}

function deleteArchive(archiveId) {
  const archive = state.archives.find((item) => item.id === archiveId);
  if (!archive) return;
  if (!window.confirm(`删除归档「${archive.game.title}」？此操作不可撤销。`)) return;
  state.archives = state.archives.filter((item) => item.id !== archiveId);
  persist();
  renderToolbar();
  renderHistoryModal();
  toast("归档已删除");
}

function exportBackup() {
  downloadJSON(`狼人杀记录-全部备份-${dateStamp()}.json`, {
    app: "werewolf-record-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      current: state.current,
      archives: state.archives,
      customTemplates: state.customTemplates,
    },
  });
  toast("全部数据备份已导出");
}

function importBackupFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      if (parsed.app !== "werewolf-record-backup" || !parsed.data) {
        throw new Error("不是狼人杀记录工具导出的备份文件");
      }
      const imported = normalizeState(parsed);
      if (
        !window.confirm(
          `导入备份会替换当前工作台、${state.archives.length} 份历史归档和 ${state.customTemplates.length} 个自定义桌型，继续吗？`,
        )
      ) {
        return;
      }
      state = imported;
      resetTransient();
      closeModal($("historyModal"));
      renderAll();
      switchTab("setup");
      toast(`备份已导入：${state.archives.length} 份归档，${state.customTemplates.length} 个自定义桌型`);
    } catch (error) {
      toast(`导入失败：${error instanceof Error ? error.message : "文件格式不正确"}`, true);
    }
  };
  reader.readAsText(file, "utf-8");
}

/* ============================================================
   事件绑定
   ============================================================ */

function bindEvents() {
  document.querySelectorAll(".ww-tab").forEach((tab) => {
    tab.addEventListener("click", () => switchTab(tab.dataset.tab));
  });
  document.querySelector(".ww-tabs").addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const index = TABS.indexOf(ui.tab);
    const next = (index + (event.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length;
    switchTab(TABS[next]);
    document.querySelector(`.ww-tab[data-tab="${TABS[next]}"]`)?.focus();
  });

  /* 设置页 */
  $("playerCountMinus").addEventListener("click", () => changePlayerCount(currentGame().players.length - 1));
  $("playerCountPlus").addEventListener("click", () => changePlayerCount(currentGame().players.length + 1));
  $("playerCount").addEventListener("change", (event) => changePlayerCount(event.target.value));
  $("btnApplyPreset").addEventListener("click", applyRolePreset);
  $("btnAddRole").addEventListener("click", () => {
    $("customRoleForm").reset();
    openModal($("customRoleModal"));
    window.setTimeout(() => $("customRoleName").focus(), 60);
  });

  $("roleList").addEventListener("click", (event) => {
    const button = event.target.closest("[data-role-action]");
    if (!button) return;
    const role = currentGame().roleConfig.find((item) => item.id === button.dataset.roleId);
    if (!role) return;
    if (button.dataset.roleAction === "inc") changeRoleCount(role.id, role.count + 1);
    else if (button.dataset.roleAction === "dec") changeRoleCount(role.id, role.count - 1);
    else if (button.dataset.roleAction === "delete") {
      if (!window.confirm(`删除自定义身份「${role.name}」？`)) return;
      if (!ensureProgressCanReset("删除身份会清空已分配身份和投票记录。继续吗？")) return;
      currentGame().roleConfig = currentGame().roleConfig.filter((item) => item.id !== role.id);
      clearGameProgress(currentGame());
      resetTransient();
      renderAll();
      toast("自定义身份已删除");
    }
  });
  $("roleList").addEventListener("change", (event) => {
    const input = event.target.closest("[data-role-input]");
    if (input) changeRoleCount(input.dataset.roleInput, input.value);
  });

  $("playerList").addEventListener("input", (event) => {
    const input = event.target.closest("[data-player-id]");
    if (!input) return;
    const player = currentGame().players.find((item) => item.id === input.dataset.playerId);
    if (!player) return;
    player.name = input.value.slice(0, 12);
    const seatNode = $("setupMap").querySelector(`[data-setup-seat="${player.seat}"]`);
    if (seatNode) {
      const nameNode = seatNode.querySelector(".seat__name");
      if (nameNode) nameNode.textContent = player.name.trim() || "未填写";
      seatNode.classList.toggle("is-empty", !player.name.trim());
      seatNode.setAttribute("aria-label", `${player.seat}号座，${player.name.trim() || "未填写"}`);
    }
    renderSetupStatus();
    persist();
  });
  $("playerList").addEventListener("focusin", (event) => {
    const input = event.target.closest("[data-player-seat]");
    if (!input) return;
    ui.selectedSeat = Number(input.dataset.playerSeat);
    $("playerList")
      .querySelectorAll(".ww-player-row")
      .forEach((row) => {
        row.classList.toggle("is-selected", Number(row.dataset.playerRow) === ui.selectedSeat);
      });
    $("setupMap")
      .querySelectorAll("[data-setup-seat]")
      .forEach((seat) => {
        seat.classList.toggle("is-selected", Number(seat.dataset.setupSeat) === ui.selectedSeat);
      });
  });

  $("btnBatchNames").addEventListener("click", () => {
    $("batchNamesInput").value = currentGame()
      .players.map((player) => player.name)
      .filter(Boolean)
      .join("\n");
    openModal($("batchNamesModal"));
    window.setTimeout(() => $("batchNamesInput").focus(), 60);
  });
  $("batchNamesForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const names = $("batchNamesInput")
      .value.split(/[\n,，、;；\t]+/u)
      .map((name) => name.trim())
      .filter(Boolean);
    if (!names.length) {
      toast("请至少输入一个姓名", true);
      return;
    }
    currentGame().players.forEach((player, index) => {
      player.name = (names[index] || "").slice(0, 12);
    });
    closeModal($("batchNamesModal"));
    renderAll();
    toast(`已按座位填入 ${Math.min(names.length, currentGame().players.length)} 个姓名`);
  });

  $("templateStrip").addEventListener("click", (event) => {
    const deleteButton = event.target.closest("[data-delete-template]");
    if (deleteButton) {
      deleteCustomTemplate(deleteButton.dataset.deleteTemplate);
      return;
    }
    const useButton = event.target.closest("[data-use-template]");
    if (!useButton) return;
    const template = [...BUILTIN_TEMPLATES, ...state.customTemplates].find(
      (item) => item.id === useButton.dataset.useTemplate,
    );
    if (template) useTemplate(template);
  });
  $("setupMap").addEventListener("click", (event) => {
    const seat = event.target.closest("[data-setup-seat]");
    if (!seat) return;
    ui.selectedSeat = Number(seat.dataset.setupSeat);
    $("setupMap")
      .querySelectorAll("[data-setup-seat]")
      .forEach((node) => {
        node.classList.toggle("is-selected", node === seat);
      });
    $("playerList")
      .querySelectorAll(".ww-player-row")
      .forEach((row) => {
        row.classList.toggle("is-selected", Number(row.dataset.playerRow) === ui.selectedSeat);
      });
    const input = $(`name-seat-${ui.selectedSeat}`);
    if (input) {
      input.scrollIntoView({ block: "nearest", behavior: "smooth" });
      input.focus();
      input.select();
    }
  });
  $("btnGoDeal").addEventListener("click", () => {
    const checked = validateSetup(currentGame());
    if (!checked.ok) {
      toast(checked.errors[0] || "请先完善设置", true);
      return;
    }
    switchTab("deal");
  });

  /* 自定义身份 */
  $("customRoleForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const name = $("customRoleName").value.trim();
    const camp = $("customRoleCamp").value;
    if (!name) {
      toast("请填写身份名称", true);
      return;
    }
    if (currentGame().roleConfig.some((role) => role.name === name)) {
      toast("已有同名身份", true);
      return;
    }
    currentGame().roleConfig.push({
      id: uid("role"),
      name: name.slice(0, 10),
      short: Array.from(name)[0] || "特",
      camp: CAMP_LABELS[camp] ? camp : "third",
      desc: "自定义身份，按当前桌游规则执行技能与胜负判定。",
      count: 0,
      custom: true,
    });
    closeModal($("customRoleModal"));
    renderAll();
    toast(`已添加自定义身份「${name}」`);
  });

  /* 桌型模板 */
  $("btnNewTemplate").addEventListener("click", openTemplateBuilder);
  $("tplShapeSeg").addEventListener("click", (event) => {
    const button = event.target.closest("[data-tpl-shape]");
    if (button) setTemplateShape(button.dataset.tplShape);
  });
  $("templateForm").addEventListener("input", updateTemplatePreview);
  $("templateForm").addEventListener("change", updateTemplatePreview);
  $("templateForm").addEventListener("submit", saveTemplateFromBuilder);

  /* 发牌页 */
  $("dealRoot").addEventListener("click", (event) => {
    const go = event.target.closest("[data-go-tab]");
    if (go) {
      switchTab(go.dataset.goTab);
      return;
    }
    const actionButton = event.target.closest("[data-deal-action]");
    const game = currentGame();
    if (actionButton) {
      const action = actionButton.dataset.dealAction;
      if (action === "deal") {
        doDeal();
        return;
      }
      if (action === "redeal") {
        doDeal(true);
        return;
      }
      if (action === "reveal") {
        ui.dealRevealed = true;
        const player = game.players[ui.dealCursor];
        if (player) ui.dealSeen.add(player.id);
        renderDeal();
        return;
      }
      if (action === "hide") {
        ui.dealRevealed = false;
        renderDeal();
        return;
      }
      if (action === "next") {
        const previous = ui.dealCursor;
        ui.dealCursor = (ui.dealCursor + 1) % game.players.length;
        ui.dealRevealed = false;
        renderDeal();
        if (previous === game.players.length - 1) toast("已回到 1 号座，可继续核对或去记录投票");
        return;
      }
      if (action === "overview") {
        ui.dealOverview = !ui.dealOverview;
        renderDeal();
        return;
      }
    }
    const chip = event.target.closest("[data-deal-chip]");
    if (chip) {
      ui.dealCursor = clampInt(chip.dataset.dealChip, 0, game.players.length - 1, 0);
      ui.dealRevealed = false;
      renderDeal();
      return;
    }
    const seat = event.target.closest("[data-deal-seat]");
    if (seat) {
      const index = game.players.findIndex((player) => player.seat === Number(seat.dataset.dealSeat));
      if (index >= 0) {
        ui.dealCursor = index;
        ui.dealRevealed = false;
        renderDeal();
      }
    }
  });

  /* 投票页 */
  $("voteRoot").addEventListener("click", (event) => {
    const go = event.target.closest("[data-go-tab]");
    if (go) {
      switchTab(go.dataset.goTab);
      return;
    }
    const roundButton = event.target.closest("[data-round-id]");
    if (roundButton) {
      currentGame().activeRoundId = roundButton.dataset.roundId;
      persist();
      renderVote();
      return;
    }
    const button = event.target.closest("[data-vote-action]");
    if (!button) return;
    const game = currentGame();
    const round = getActiveRound(game);
    const action = button.dataset.voteAction;
    if (action === "add-round") {
      addRound();
    } else if (action === "delete-round") {
      deleteActiveRound();
    } else if (action === "confirm" && round) {
      const result = confirmRound(game, round.id);
      if (!result.ok) {
        toast(result.error, true);
        return;
      }
      renderVote();
      renderSummary();
      persist();
      toast(`第 ${round.no} 轮投票已确认`);
    } else if (action === "reopen" && round) {
      reopenRound(game, round.id);
      renderVote();
      renderSummary();
      persist();
      toast(`第 ${round.no} 轮已重新打开，可继续修改`);
    } else if (action === "reset" && round) {
      if (roundRecordedCount(game, round) === 0 && !round.note) return;
      if (!window.confirm(`清空第 ${round.no} 轮的全部投票与备注？`)) return;
      resetRoundVotes(game, round.id);
      round.note = "";
      renderVote();
      renderSummary();
      persist();
      toast(`第 ${round.no} 轮已清空`);
    }
  });
  $("voteRoot").addEventListener("change", (event) => {
    const select = event.target.closest("[data-vote-voter]");
    if (!select) return;
    const game = currentGame();
    const round = getActiveRound(game);
    if (!round || round.confirmed) return;
    const voterId = select.dataset.voteVoter;
    if (!game.players.some((player) => player.id === voterId)) return;
    round.votes[voterId] = select.value;
    renderVote();
    renderSummary();
    persist();
    window.requestAnimationFrame(() => {
      const again = $("voteRoot").querySelector(`[data-vote-voter="${CSS.escape(voterId)}"]`);
      if (again && !again.disabled) again.focus();
    });
  });
  $("voteRoot").addEventListener("input", (event) => {
    const input = event.target.closest("[data-round-note]");
    if (!input) return;
    const round = getActiveRound(currentGame());
    if (!round || round.confirmed) return;
    round.note = input.value.slice(0, 120);
    renderSummary();
    persist();
  });

  /* 汇总页 */
  $("summaryRoot").addEventListener("click", async (event) => {
    const go = event.target.closest("[data-go-tab]");
    if (go) {
      switchTab(go.dataset.goTab);
      return;
    }
    const button = event.target.closest("[data-summary-action]");
    if (!button) return;
    const action = button.dataset.summaryAction;
    if (action === "copy") {
      const ok = await copyText(buildReportText(currentGame()));
      toast(ok ? "战报已复制" : "复制失败，请检查剪贴板权限", !ok);
    } else if (action === "export") {
      exportCurrentGame();
    } else if (action === "archive") {
      archiveCurrentGame();
    }
  });

  /* 历史与备份 */
  $("btnHistory").addEventListener("click", openHistoryModal);
  $("historyCurrent").addEventListener("click", (event) => {
    if (!event.target.closest('[data-history-action="go-summary"]')) return;
    closeModal($("historyModal"));
    switchTab("summary");
  });
  $("archiveList").addEventListener("click", (event) => {
    const button = event.target.closest("[data-archive-action]");
    if (!button) return;
    const archiveId = button.dataset.archiveId;
    if (button.dataset.archiveAction === "load") loadArchive(archiveId);
    else if (button.dataset.archiveAction === "export") exportArchive(archiveId);
    else if (button.dataset.archiveAction === "delete") deleteArchive(archiveId);
  });
  $("btnExportBackup").addEventListener("click", exportBackup);
  $("btnImportBackup").addEventListener("click", () => $("backupFileInput").click());
  $("backupFileInput").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    importBackupFile(file);
    event.target.value = "";
  });

  /* 通用弹窗 */
  document.querySelectorAll("[data-close]").forEach((button) => {
    button.addEventListener("click", () => closeModal(button.closest(".modal")));
  });
  document.querySelectorAll(".modal").forEach((modal) => {
    modal.addEventListener("click", (event) => {
      if (event.target === modal) closeModal(modal);
    });
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const open = [...document.querySelectorAll(".modal.is-open")].at(-1);
    if (open) closeModal(open);
  });
}

/* ============================================================
   启动
   ============================================================ */

function init() {
  bindEvents();
  renderAll();
  switchTab("setup");
}

init();
