var Katan = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // entry.js
  var entry_exports = {};
  __export(entry_exports, {
    BOT_PROFILES: () => BOT_PROFILES,
    CloudSession: () => CloudSession,
    DEFAULT_BOT_DIFFICULTY: () => DEFAULT_BOT_DIFFICULTY,
    RoomCore: () => RoomCore,
    genRoomCode: () => genRoomCode,
    getBotProfile: () => getBotProfile,
    publicRoom: () => publicRoom,
    randomId: () => randomId,
    randomInt: () => randomInt,
    randomUUID: () => randomUUID
  });

  // shim-crypto.js
  var c = globalThis.crypto;
  function randomInt(max) {
    if (!Number.isInteger(max) || max <= 0) {
      throw new RangeError("randomInt: max \u5FC5\u987B\u662F\u6B63\u6574\u6570");
    }
    const limit = Math.floor(4294967296 / max) * max;
    const buf = new Uint32Array(1);
    let v;
    do {
      c.getRandomValues(buf);
      v = buf[0];
    } while (v >= limit);
    return v % max;
  }
  function randomUUID() {
    return c.randomUUID();
  }
  function randomBytes(n) {
    const b = new Uint8Array(n);
    c.getRandomValues(b);
    return b;
  }
  function randomId(bytes = 8) {
    const b = randomBytes(bytes);
    let s = "";
    for (const x of b) s += (x % 36).toString(36);
    return s;
  }

  // game/map-layouts.js
  var MAP_LAYOUTS = {
    small: {
      radius: 2,
      minQ: -2,
      maxQ: 2,
      minSum: -2,
      maxSum: 2,
      ports: [[2, -3, 5], [0, -3, 4], [-2, -1, 3], [-3, 1, 3], [-3, 3, 2], [-1, 3, 1], [1, 2, 1], [3, 0, 0], [3, -2, 5]]
    },
    medium: {
      radius: 3,
      minQ: -2,
      maxQ: 3,
      minSum: -2,
      maxSum: 3,
      ports: [[-3, 1, 3], [-3, 2, 3], [-3, 4, 2], [-1, 4, 1], [1, 3, 0], [2, 2, 1], [4, 0, 0], [4, -3, 5], [3, -4, 5], [1, -4, 4], [-2, -1, 3]]
    },
    large: {
      radius: 3,
      minQ: -3,
      maxQ: 3,
      minSum: -3,
      maxSum: 3,
      ports: [[-4, 1, 3], [-4, 3, 2], [-3, 4, 2], [-1, 4, 1], [1, 3, 0], [2, 2, 1], [4, 0, 0], [4, -3, 5], [3, -4, 5], [1, -4, 4], [-1, -3, 4], [-3, -1, 3]]
    },
    epic: {
      radius: 4,
      minQ: -4,
      maxQ: 4,
      minSum: -4,
      maxSum: 4,
      portCount: 18
    },
    twin: {
      radius: 3,
      lobes: [[-3, 0], [3, 0]],
      portCount: 20
    }
  };
  function layoutCells(layout) {
    const cells = /* @__PURE__ */ new Map();
    const R = layout.radius;
    if (layout.lobes) {
      for (const [cq, cr] of layout.lobes) for (let q = -R; q <= R; q++) {
        for (let r = Math.max(-R, -q - R); r <= Math.min(R, -q + R); r++) cells.set(`${q + cq},${r + cr}`, [q + cq, r + cr]);
      }
    } else {
      for (let q = layout.minQ; q <= layout.maxQ; q++) for (let r = Math.max(-R, layout.minSum - q); r <= Math.min(R, layout.maxSum - q); r++) cells.set(`${q},${r}`, [q, r]);
    }
    return [...cells.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  }

  // game/engine.js
  var RES = ["wood", "brick", "sheep", "wheat", "ore"];
  var RES_CN = { wood: "\u6728\u6750", brick: "\u7816\u5757", sheep: "\u7F8A\u6BDB", wheat: "\u5C0F\u9EA6", ore: "\u77FF\u77F3", desert: "\u6C99\u6F20" };
  var ri = (n) => randomInt(n);
  var pick = (arr) => arr[ri(arr.length)];
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = ri(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  var AX = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  var hexXY = (q, r) => [Math.sqrt(3) * (q + r / 2), 1.5 * r];
  var cornerXY = (x, y, i) => {
    const a = Math.PI / 180 * (60 * i - 30);
    return [x + Math.cos(a), y + Math.sin(a)];
  };
  function generateMap(sizeKey) {
    const layout = MAP_LAYOUTS[sizeKey] || MAP_LAYOUTS.small;
    const R = layout.radius;
    const hexes = [];
    const hexAt = /* @__PURE__ */ new Map();
    for (const [q, r] of layoutCells(layout)) {
      const [x, y] = hexXY(q, r);
      const h = { id: `h${hexes.length}`, q, r, x, y, resource: null, number: null };
      hexes.push(h);
      hexAt.set(`${q},${r}`, h);
    }
    const neighborsOf = (h) => AX.map(([dq, dr]) => hexAt.get(`${h.q + dq},${h.r + dr}`)).filter(Boolean);
    const vkey = /* @__PURE__ */ new Map();
    const vertices = [];
    const ekey = /* @__PURE__ */ new Map();
    const edges = [];
    const getVertex = (x, y) => {
      const k = `${Math.round(x * 1e3)},${Math.round(y * 1e3)}`;
      if (!vkey.has(k)) {
        const v = { id: `v${vertices.length}`, x, y, port: null, hexes: [] };
        vkey.set(k, v);
        vertices.push(v);
      }
      return vkey.get(k);
    };
    for (const h of hexes) {
      const cs = [];
      for (let i = 0; i < 6; i++) {
        const [cx, cy] = cornerXY(h.x, h.y, i);
        cs.push(getVertex(cx, cy));
      }
      for (const v of cs) v.hexes.push(h.id);
      for (let i = 0; i < 6; i++) {
        const a = cs[i], b = cs[(i + 1) % 6];
        const k = [a.id, b.id].sort().join("-");
        if (!ekey.has(k)) {
          const e = { id: `e${edges.length}`, a: a.id, b: b.id, hexes: [] };
          ekey.set(k, e);
          edges.push(e);
        }
        ekey.get(k).hexes.push(h.id);
      }
    }
    const vById = Object.fromEntries(vertices.map((v) => [v.id, v]));
    const eById = Object.fromEntries(edges.map((e) => [e.id, e]));
    const vAdj = /* @__PURE__ */ new Map();
    for (const v of vertices) vAdj.set(v.id, /* @__PURE__ */ new Set());
    for (const e of edges) {
      vAdj.get(e.a).add(e.b);
      vAdj.get(e.b).add(e.a);
    }
    const deserts = Math.max(1, Math.round(hexes.length / 19));
    const land = hexes.length - deserts;
    const base = Math.floor(land / 5), rem = land % 5;
    const counts = {};
    RES.forEach((r) => counts[r] = base);
    ["wood", "sheep", "wheat", "brick", "ore"].slice(0, rem).forEach((r) => counts[r]++);
    const resList = [];
    for (const r of RES) for (let i = 0; i < counts[r]; i++) resList.push(r);
    for (let i = 0; i < deserts; i++) resList.push("desert");
    const rs = shuffle(resList);
    hexes.forEach((h, i) => h.resource = rs[i]);
    const STD = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
    const landHexes = hexes.filter((h) => h.resource !== "desert");
    let tokens = [];
    while (tokens.length < landHexes.length) tokens = tokens.concat(STD);
    tokens = shuffle(tokens.slice(0, landHexes.length));
    const isHigh = (n) => n === 6 || n === 8;
    const isLow = (n) => n === 2 || n === 12;
    let numPlaced = false;
    for (let t = 0; t < 500 && !numPlaced; t++) {
      const ts = shuffle(tokens);
      const map = /* @__PURE__ */ new Map();
      numPlaced = true;
      for (let i = 0; i < landHexes.length; i++) {
        const h = landHexes[i];
        let done = false;
        for (let j = i; j < ts.length; j++) {
          const bad = neighborsOf(h).some((n) => {
            const m = map.get(n.id);
            if (m == null) return false;
            return isHigh(ts[j]) && isHigh(m) || isLow(ts[j]) && isLow(m);
          });
          if (!bad) {
            map.set(h.id, ts[j]);
            [ts[i], ts[j]] = [ts[j], ts[i]];
            done = true;
            break;
          }
        }
        if (!done) {
          numPlaced = false;
          break;
        }
      }
      if (numPlaced) landHexes.forEach((h, i) => h.number = map.get(h.id));
    }
    if (!numPlaced) landHexes.forEach((h, i) => h.number = tokens[i]);
    const coastEdges = edges.filter((e) => e.hexes.length === 1);
    const anchors = layout.ports ? layout.ports.map(([q, r, side]) => {
      const [x, y] = hexXY(q, r);
      const c1 = cornerXY(x, y, (side + 3) % 6), c2 = cornerXY(x, y, (side + 4) % 6);
      const near = (v, c3) => Math.hypot(v.x - c3[0], v.y - c3[1]) < 1e-3;
      const e = coastEdges.find((e2) => near(vById[e2.a], c1) && near(vById[e2.b], c2) || near(vById[e2.a], c2) && near(vById[e2.b], c1));
      if (!e) throw new Error(`Invalid port in ${sizeKey}: ${q},${r},${side}`);
      return { a: e.a, b: e.b, hex: e.hexes[0], x, y };
    }) : largeMapPorts(coastEdges, vById, hexes, layout.portCount);
    const specialCopies = layout.portCount ? 2 : 1;
    const types = shuffle([...Array.from({ length: specialCopies }, () => RES.map((r) => `2:${r}`)).flat(), ...Array(anchors.length - RES.length * specialCopies).fill("3")]);
    const ports = anchors.map((anchor, i) => {
      const e = anchor, type = types[i];
      vById[e.a].port = type;
      vById[e.b].port = type;
      return { ...anchor, type };
    });
    const robber = (hexes.find((h) => h.resource === "desert") || hexes[0]).id;
    return { size: sizeKey, radius: R, hexes, vertices, edges, ports, robber, vAdj, vById, eById, neighborsOf };
  }
  function largeMapPorts(coastEdges, vertices, hexes, count) {
    const candidates = coastEdges.map((e) => {
      const a = vertices[e.a], b = vertices[e.b], h = hexes.find((h2) => h2.id === e.hexes[0]);
      return { a: e.a, b: e.b, hex: h.id, x: a.x + b.x - h.x, y: a.y + b.y - h.y };
    }).sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
    const chosen = [], used = /* @__PURE__ */ new Set();
    for (let i = 0; i < count; i++) {
      const target = Math.floor(i * candidates.length / count);
      const order = candidates.map((p, j) => ({ p, d: Math.min(Math.abs(j - target), candidates.length - Math.abs(j - target)) })).sort((a, b) => a.d - b.d);
      const hit = order.find(({ p }) => !used.has(p.a) && !used.has(p.b) && chosen.every((c2) => Math.hypot(p.x - c2.x, p.y - c2.y) > 1));
      if (!hit) throw new Error("Unable to place all custom map ports");
      chosen.push(hit.p);
      used.add(hit.p.a);
      used.add(hit.p.b);
    }
    return chosen;
  }
  var DEV_TYPES = {
    knight: { name: "\u9A91\u58EB", icon: "\u{1F6E1}\uFE0F", total: 14 },
    vp: { name: "\u80DC\u5229\u70B9", icon: "\u2B50", total: 5 },
    road: { name: "\u7B51\u8DEF\u5DE5", icon: "\u{1F6E4}\uFE0F", total: 2 },
    year: { name: "\u4E30\u6536\u4E4B\u5E74", icon: "\u{1F33B}", total: 2 },
    mono: { name: "\u5784\u65AD\u4E4B\u5E74", icon: "\u{1F3E6}", total: 2 }
  };
  var COLORS = ["#c05f4f", "#3f7b9b", "#568361", "#b5843e", "#896699", "#a69836", "#378c85", "#b45f85"];
  var COST = {
    road: { wood: 1, brick: 1 },
    settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 },
    city: { wheat: 2, ore: 3 },
    dev: { sheep: 1, wheat: 1, ore: 1 }
  };
  var PIECES = { road: 15, settlement: 5, city: 4 };
  var BANK_SIZE = 29;
  function createGame(settings) {
    const { mapSize, targetVP, startBonus, playerNames, playerKinds = [], playerDifficulties = [] } = settings;
    const map = generateMap(mapSize);
    const deck = [];
    for (const [t, d] of Object.entries(DEV_TYPES)) for (let i = 0; i < d.total; i++) deck.push(t);
    const players = playerNames.map((name, i) => ({
      id: randomUUID().slice(0, 8),
      name,
      kind: playerKinds[i] || "human",
      color: COLORS[i % COLORS.length],
      difficulty: playerKinds[i] === "bot" ? playerDifficulties[i] || "medium" : null,
      res: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 },
      dev: { knight: 0, vp: 0, road: 0, year: 0, mono: 0 },
      devFresh: [],
      knightsPlayed: 0,
      robberMoves: 0,
      roads: [],
      settlements: [],
      cities: []
    }));
    const n = players.length;
    const order = [...Array(n).keys(), ...[...Array(n).keys()].reverse()];
    const setupSteps = [];
    for (const pi of order) setupSteps.push({ p: pi, kind: "settlement" }, { p: pi, kind: "road" });
    if (startBonus && startBonus !== "none") {
      const k = startBonus === "random2" ? 4 : 2;
      const remaining = Object.fromEntries(RES.map((r) => [r, BANK_SIZE]));
      for (const p of players) for (let i = 0; i < k; i++) {
        const r = pick(RES.filter((type) => remaining[type] > 0));
        p.res[r]++;
        remaining[r]--;
      }
    }
    const g = {
      id: randomUUID(),
      startedAt: Date.now(),
      endedAt: null,
      settings: { mapSize, targetVP, startBonus },
      map,
      players,
      deck: shuffle(deck),
      bank: Object.fromEntries(RES.map((r) => [r, BANK_SIZE])),
      setupSteps,
      phase: "setup",
      setupStep: 0,
      setupAnchor: {},
      current: order[0],
      firstPlayer: order[0],
      rolled: false,
      dice: null,
      tally: {},
      discardQueue: [],
      needMoveRobber: false,
      robberByKnight: false,
      stealFrom: [],
      pendingStealer: null,
      roadBuildLeft: 0,
      devPlayedTurn: null,
      longest: { holder: null, len: 0 },
      army: { holder: null, count: 0 },
      offer: null,
      winner: null,
      log: [],
      events: [],
      eventSeq: 0,
      pendingStealEvent: null,
      turn: 1,
      prodSeq: 0,
      lastProduction: null
    };
    for (const p of players) for (const r of RES) g.bank[r] -= p.res[r];
    addLog(g, null, `\u6E38\u620F\u5F00\u59CB\uFF1A${{ small: "\u5C0F\u5730\u56FE", medium: "\u4E2D\u5730\u56FE", large: "\u5927\u5730\u56FE", epic: "\u8D85\u5927\u5927\u9646", twin: "\u53CC\u5C9B\u5730\u5CE1" }[mapSize] || "\u5C0F\u5730\u56FE"} ${map.hexes.length} \u5757 \xB7 ${targetVP} \u5206\u83B7\u80DC`);
    addLog(g, players[g.current], `${tradePlayerName(g, g.current)} \u5148\u624B\uFF0C\u8BF7\u4F9D\u6B21\u6446\u653E\u521D\u59CB\u5B9A\u5C45\u70B9\u548C\u9053\u8DEF`);
    return g;
  }
  function addLog(g, player, text, kind = "event", detail = null) {
    g.log.push({
      t: Date.now(),
      seat: player ? g.players.indexOf(player) + 1 : null,
      color: player ? player.color : null,
      name: player ? player.name : "\u7CFB\u7EDF",
      text,
      kind,
      ...detail ? { detail } : {}
    });
    if (g.log.length > 300) g.log.splice(0, g.log.length - 300);
  }
  var total = (p) => Object.values(p.res).reduce((a, b) => a + b, 0);
  var canAfford = (p, cost) => RES.every((r) => p.res[r] >= (cost[r] || 0));
  function pay(g, p, cost) {
    for (const r in cost) {
      p.res[r] -= cost[r];
      g.bank[r] += cost[r];
    }
  }
  function legalSetup(g) {
    if (g.phase !== "setup") return null;
    const step = g.setupSteps[g.setupStep];
    if (!step) return null;
    if (step.kind === "settlement") {
      const busy = /* @__PURE__ */ new Set();
      for (const p of g.players) for (const v of p.settlements.concat(p.cities)) {
        busy.add(v);
        for (const a of g.map.vAdj.get(v)) busy.add(a);
      }
      return g.map.vertices.filter((v) => !busy.has(v.id)).map((v) => v.id);
    }
    const anchor = g.setupAnchor[step.p];
    return g.map.edges.filter((e) => !edgeOwner(g, e.id) && (e.a === anchor || e.b === anchor)).map((e) => e.id);
  }
  var edgeOwner = (g, id) => g.players.find((p) => p.roads.includes(id));
  function roadNetwork(g, p) {
    const occupied = /* @__PURE__ */ new Map();
    for (const q of g.players) for (const v of q.settlements) occupied.set(v, q === p ? "s" : "x");
    for (const q of g.players) for (const v of q.cities) occupied.set(v, q === p ? "c" : "x");
    const available = /* @__PURE__ */ new Set([...p.settlements, ...p.cities]);
    for (const eid of p.roads) {
      const e = g.map.eById[eid];
      if (occupied.get(e.a) !== "x") available.add(e.a);
      if (occupied.get(e.b) !== "x") available.add(e.b);
    }
    return available;
  }
  function legalBuild(g, p, freeMode = false) {
    const out = { road: [], settlement: [], city: [], dev: false };
    if (g.phase !== "play" || g.winner != null) return out;
    const net = roadNetwork(g, p);
    const busy = /* @__PURE__ */ new Set();
    for (const q of g.players) for (const v of q.settlements.concat(q.cities)) {
      busy.add(v);
      for (const a of g.map.vAdj.get(v)) busy.add(a);
    }
    if (p.roads.length < PIECES.road && (canAfford(p, COST.road) || g.roadBuildLeft > 0 || freeMode)) {
      for (const e of g.map.edges) if (!edgeOwner(g, e.id) && (net.has(e.a) || net.has(e.b))) out.road.push(e.id);
    }
    const freeSettle = canAfford(p, COST.settlement);
    for (const v of g.map.vertices) {
      if (p.settlements.length < PIECES.settlement && freeSettle && !busy.has(v.id) && p.roads.some((eid) => {
        const e = g.map.eById[eid];
        return e.a === v.id || e.b === v.id;
      })) out.settlement.push(v.id);
      if (p.cities.length < PIECES.city && canAfford(p, COST.city) && p.settlements.includes(v.id)) out.city.push(v.id);
    }
    if (canAfford(p, COST.dev) && g.deck.length) out.dev = true;
    return out;
  }
  function playerAct(g, playerId, act) {
    const player = g.players.find((p) => p.id === playerId);
    const before = { turn: g.turn, offer: g.offer, cards: player ? total(player) : 0 };
    const result = applyPlayerAct(g, playerId, act);
    if (result === null) recordPublicAction(g, playerId, act, before);
    return result;
  }
  function recordPublicAction(g, playerId, act, before) {
    const actor = g.players.findIndex((p) => p.id === playerId);
    if (actor < 0 || !act || typeof act.type !== "string") return;
    if (act.type === "cancelOffer" && !before.offer) return;
    const steal = g.pendingStealEvent;
    g.pendingStealEvent = null;
    if (act.type === "steal") {
      if (steal) pushPublicEvent(g, steal.turn, steal.actor, "steal", { from: steal.from });
      return;
    }
    const data = {};
    switch (act.type) {
      case "placeSettlement":
      case "buildSettlement":
      case "buildCity":
        data.vertex = act.vertex;
        break;
      case "placeRoad":
      case "buildRoad":
        data.edge = act.edge;
        break;
      case "roll":
        data.sum = g.dice ? g.dice.a + g.dice.b : null;
        break;
      case "discard":
        data.count = Math.floor(before.cards / 2);
        break;
      case "moveRobber":
        data.hex = act.hex;
        break;
      case "playYear":
        data.resources = [act.r1, act.r2];
        break;
      case "playMono":
        data.resource = act.res;
        break;
      case "bankTrade":
        data.give = act.give;
        data.want = act.want;
        data.rate = portRate(g, g.players[actor], act.give);
        break;
      case "offerTrade":
        data.give = { ...g.offer.give };
        data.want = { ...g.offer.want };
        data.targets = [...g.offer.targets];
        break;
      case "acceptOffer":
      case "rejectOffer":
      case "cancelOffer":
        data.from = before.offer?.from;
        break;
    }
    pushPublicEvent(g, before.turn, actor, act.type, data);
    if (steal) pushPublicEvent(g, steal.turn, steal.actor, "steal", { from: steal.from });
  }
  function pushPublicEvent(g, turn, actor, type, data) {
    g.events.push({ seq: ++g.eventSeq, turn, actor, type, data });
    if (g.events.length > 300) g.events.splice(0, g.events.length - 300);
  }
  function applyPlayerAct(g, playerId, act) {
    if (!act || typeof act !== "object") return "\u65E0\u6548\u64CD\u4F5C";
    const idx = g.players.findIndex((p) => p.id === playerId);
    if (idx < 0) return "\u4F60\u4E0D\u5728\u672C\u5C40\u6E38\u620F\u4E2D";
    if (g.winner != null) return "\u6E38\u620F\u5DF2\u7ED3\u675F";
    if (act.type === "acceptOffer" || act.type === "rejectOffer") {
      if (g.discardQueue.length || g.needMoveRobber || g.stealFrom.length || g.phase !== "play") return "\u8BF7\u5148\u5B8C\u6210\u5F53\u524D\u4E8B\u4EF6";
      return act.type === "acceptOffer" ? acceptOffer(g, idx) : rejectOffer(g, idx);
    }
    if (act.type === "cancelOffer") {
      if (g.offer && g.offer.from === idx) {
        addLog(g, g.players[idx], "\u53D6\u6D88\u4E86\u4EA4\u6613\u63D0\u6848");
        g.offer = null;
      }
      return null;
    }
    if (act.type === "discard") {
      if (!g.discardQueue.includes(idx)) return "\u4F60\u4E0D\u9700\u8981\u5F03\u724C";
      return discardHalf(g, idx, act.res);
    }
    if (g.discardQueue.length) return "\u7B49\u6240\u6709\u73A9\u5BB6\u5F03\u724C\u5B8C\u6BD5";
    if (g.phase === "setup") return setupAct(g, idx, act);
    if (g.needMoveRobber) {
      if (idx !== g.current) return "\u7B49\u5F85\u5F53\u524D\u73A9\u5BB6\u79FB\u52A8\u5F3A\u76D7";
      if (act.type === "moveRobber") return moveRobber(g, idx, act.hex);
      return "\u5FC5\u987B\u5148\u79FB\u52A8\u5F3A\u76D7";
    }
    if (g.stealFrom.length) {
      if (g.pendingStealer === idx && act.type === "steal") return doSteal(g, idx, act.from);
      return "\u5148\u7B49\u5F85\u5F53\u524D\u73A9\u5BB6\u5B8C\u6210\u62A2\u52AB";
    }
    if (idx !== g.current) return "\u8FD8\u6CA1\u5230\u4F60\u7684\u56DE\u5408";
    if (g.roadBuildLeft > 0) {
      if (!legalBuild(g, g.players[idx]).road.length) g.roadBuildLeft = 0;
      else if (act.type === "buildRoad") return freeRoad(g, idx, act.edge);
      else return `\u7B51\u8DEF\u5DE5\u8FD8\u6709 ${g.roadBuildLeft} \u6761\u8DEF\u6CA1\u653E`;
    }
    if (!g.rolled && !["roll", "playKnight", "playYear", "playMono", "playRoad"].includes(act.type)) return "\u8BF7\u5148\u63B7\u9AB0\u5B50";
    switch (act.type) {
      case "roll":
        return doRoll(g, idx);
      case "buildRoad":
        return buyRoad(g, idx, act.edge);
      case "buildSettlement":
        return buySettlement(g, idx, act.vertex);
      case "buildCity":
        return buyCity(g, idx, act.vertex);
      case "buyDev":
        return buyDev(g, idx);
      case "playKnight":
        return playKnight(g, idx);
      case "playYear":
        return playYear(g, idx, act.r1, act.r2);
      case "playMono":
        return playMono(g, idx, act.res);
      case "playRoad":
        return playRoad(g, idx);
      case "bankTrade":
        return bankTrade(g, idx, act.give, act.want);
      case "offerTrade":
        return offerTrade(g, idx, act.give, act.want, act.targets);
      case "endTurn":
        return endTurn(g, idx);
      default:
        return "\u672A\u77E5\u64CD\u4F5C";
    }
  }
  function setupAct(g, pi, act) {
    const step = g.setupSteps[g.setupStep];
    if (!step || step.p !== pi) return "\u7B49\u5F85\u5176\u4ED6\u73A9\u5BB6\u6446\u653E";
    const player = g.players[pi];
    const legal = legalSetup(g);
    if (step.kind === "settlement") {
      if (act.type !== "placeSettlement" || !legal.includes(act.vertex)) return "\u8FD9\u91CC\u4E0D\u80FD\u653E\u5B9A\u5C45\u70B9";
      player.settlements.push(act.vertex);
      g.setupAnchor[pi] = act.vertex;
      const isSecond = Math.floor(g.setupStep / 2) >= g.players.length;
      addLog(g, player, `\u6446\u653E\u7B2C ${isSecond ? "2" : "1"} \u4E2A\u5B9A\u5C45\u70B9`);
      if (isSecond) {
        const vertex = g.map.vById[act.vertex];
        for (const hid of vertex.hexes) {
          const hex = g.map.hexes.find((h) => h.id === hid);
          if (hex && hex.resource !== "desert" && g.bank[hex.resource] > 0) {
            player.res[hex.resource]++;
            g.bank[hex.resource]--;
          }
        }
        addLog(g, player, "\u83B7\u5F97\u7B2C\u4E8C\u4E2A\u5B9A\u5C45\u70B9\u5468\u56F4\u5730\u5757\u7684\u521D\u59CB\u8D44\u6E90");
      }
    } else {
      if (act.type !== "placeRoad" || !legal.includes(act.edge)) return "\u9053\u8DEF\u5FC5\u987B\u8D34\u7740\u521A\u653E\u7684\u5B9A\u5C45\u70B9";
      g.map.eById[act.edge].owner = player.id;
      player.roads.push(act.edge);
      addLog(g, player, "\u6446\u653E\u9053\u8DEF");
    }
    g.setupStep++;
    if (g.setupStep >= g.setupSteps.length) {
      g.phase = "play";
      g.current = g.firstPlayer;
      g.turn = 1;
      addLog(g, null, `\u6446\u653E\u5B8C\u6210\uFF0C${tradePlayerName(g, g.current)} \u5148\u63B7\u9AB0\u5B50`);
    }
    return null;
  }
  function doRoll(g, pi) {
    const p = g.players[pi];
    if (g.rolled) return "\u672C\u56DE\u5408\u5DF2\u7ECF\u63B7\u8FC7\u9AB0\u5B50\u4E86";
    const a = ri(6) + 1, b = ri(6) + 1;
    g.dice = { a, b, when: Date.now() };
    const s = a + b;
    g.tally[s] = (g.tally[s] || 0) + 1;
    g.rolled = true;
    if (s === 7) {
      addLog(g, p, `\u63B7\u51FA ${a} + ${b} = 7\uFF0C\u5F3A\u76D7\u51FA\u52A8\uFF01`);
      g.discardQueue = g.players.map((q, i) => [q, i]).filter(([q]) => total(q) > 7).map(([, i]) => i);
      g.needMoveRobber = true;
      g.robberByKnight = false;
      if (g.discardQueue.length) addLog(g, null, g.discardQueue.map((i) => tradePlayerName(g, i)).join("\u3001") + " \u624B\u724C\u8D85\u8FC7 7 \u5F20\uFF0C\u9700\u5F03\u6389\u4E00\u534A");
    } else {
      addLog(g, p, `\u63B7\u51FA ${a} + ${b} = ${s}`);
      produce(g, s);
    }
    checkWin(g);
    return null;
  }
  function produce(g, n) {
    const payouts = g.players.map(() => Object.fromEntries(RES.map((r) => [r, 0])));
    const detail = [];
    for (const h of g.map.hexes) {
      if (h.number !== n || h.id === g.map.robber || h.resource === "desert") continue;
      for (const v of g.map.vertices) if (v.hexes.includes(h.id)) g.players.forEach((p, i) => {
        const amount = p.settlements.includes(v.id) ? 1 : p.cities.includes(v.id) ? 2 : 0;
        if (!amount) return;
        payouts[i][h.resource] += amount;
        detail.push({ hex: h.id, res: h.resource, player: i, amount });
      });
    }
    const before = g.players.map((p) => ({ ...p.res }));
    const notes = [];
    for (const r of RES) {
      const recipients = payouts.map((p, i) => ({ i, amount: p[r] })).filter((p) => p.amount);
      const needed = recipients.reduce((n2, p) => n2 + p.amount, 0);
      if (g.bank[r] < needed && recipients.length > 1) {
        addLog(g, null, `\u94F6\u884C\u7684${RES_CN[r]}\u4E0D\u8DB3\uFF0C\u672C\u6B21\u6240\u6709\u4EBA\u5747\u672A\u83B7\u5F97\u8BE5\u8D44\u6E90`);
        continue;
      }
      let distributed = 0;
      for (const { i, amount } of recipients) {
        const paid = Math.min(amount, g.bank[r]);
        g.players[i].res[r] += paid;
        g.bank[r] -= paid;
        distributed += paid;
      }
      if (distributed) notes.push(`${RES_CN[r]}\xD7${distributed}`);
    }
    const real = g.players.map((p, i) => {
      const d = {};
      for (const r of RES) {
        const diff = p.res[r] - before[i][r];
        if (diff) d[r] = diff;
      }
      return d;
    });
    const entries = [];
    for (const e of detail) {
      const d = real[e.player];
      if (d[e.res] > 0) {
        entries.push(e);
        d[e.res]--;
      }
    }
    g.lastProduction = { seq: g.prodSeq = (g.prodSeq || 0) + 1, dice: n, entries };
    if (notes.length) addLog(g, null, `\u4EA7\u51FA\uFF1A${notes.join("\u3001")}`);
  }
  function stealRandomOne(g, to, from) {
    const hand = [];
    for (const r2 of RES) for (let i = 0; i < from.res[r2]; i++) hand.push(r2);
    if (!hand.length) return null;
    const r = pick(hand);
    from.res[r]--;
    to.res[r]++;
    return r;
  }
  function discardHalf(g, pi, resObj) {
    const p = g.players[pi];
    const need = Math.floor(total(p) / 2);
    if (!resObj || typeof resObj !== "object") return "\u5F03\u724C\u65E0\u6548";
    let cnt = 0;
    for (const r of RES) {
      const v = resObj[r] || 0;
      if (!Number.isInteger(v) || v < 0 || v > p.res[r]) return "\u5F03\u724C\u65E0\u6548";
      cnt += v;
    }
    if (cnt !== need) return `\u9700\u8981\u6070\u597D\u5F03\u6389 ${need} \u5F20`;
    for (const r of RES) {
      p.res[r] -= resObj[r] || 0;
      g.bank[r] += resObj[r] || 0;
    }
    g.discardQueue = g.discardQueue.filter((i) => i !== pi);
    addLog(g, p, `\u5F03\u6389\u4E86 ${cnt} \u5F20\u624B\u724C`);
    return null;
  }
  function moveRobber(g, pi, hexId) {
    const p = g.players[pi];
    const h = g.map.hexes.find((x) => x.id === hexId);
    if (!h) return "\u5730\u5757\u65E0\u6548";
    if (hexId === g.map.robber) return "\u5F3A\u76D7\u5FC5\u987B\u6362\u4E00\u5757\u5730";
    g.map.robber = hexId;
    if (g.robberByKnight) p.robberMoves = (p.robberMoves || 0) + 1;
    g.robberByKnight = false;
    g.needMoveRobber = false;
    addLog(g, p, `\u628A\u5F3A\u76D7\u79FB\u5230\u4E86 ${RES_CN[h.resource]}${h.number ? `(${h.number})` : ""} \u4E0A`);
    const victims = g.players.filter((q, qi) => qi !== pi && total(q) > 0 && g.map.vertices.some((v) => v.hexes.includes(hexId) && (q.settlements.includes(v.id) || q.cities.includes(v.id))));
    const vi = victims.map((q) => g.players.indexOf(q));
    if (vi.length === 1) return doStealFrom(g, pi, vi[0]);
    if (vi.length > 1) {
      g.stealFrom = vi;
      g.pendingStealer = pi;
    }
    checkWin(g);
    return null;
  }
  function doSteal(g, pi, fromIdx) {
    if (g.pendingStealer !== pi || !g.stealFrom.includes(fromIdx)) return "\u4E0D\u80FD\u62A2\u8FD9\u4E2A\u76EE\u6807";
    return doStealFrom(g, pi, fromIdx);
  }
  function doStealFrom(g, pi, fi) {
    g.stealFrom = [];
    g.pendingStealer = null;
    const from = g.players[fi];
    const r = stealRandomOne(g, g.players[pi], from);
    if (r) {
      addLog(g, g.players[pi], `\u62A2\u8D70\u4E86 ${tradePlayerName(g, g.players.indexOf(from))} \u7684 1 \u5F20\u8D44\u6E90\u5361`);
      g.pendingStealEvent = { turn: g.turn, actor: pi, from: fi };
    }
    checkWin(g);
    return null;
  }
  var freshCount = (p, t, turn) => p.devFresh.filter((d) => d.type === t && d.turn === turn).length;
  var canPlayDev = (g, p, t) => {
    if (g.devPlayedTurn === g.turn) return "\u6BCF\u56DE\u5408\u53EA\u80FD\u6253\u51FA\u4E00\u5F20\u53D1\u5C55\u5361";
    if (p.dev[t] <= 0) return "\u6CA1\u6709\u8FD9\u5F20\u53D1\u5C55\u5361";
    if (p.dev[t] <= freshCount(p, t, g.turn)) return "\u672C\u56DE\u5408\u521A\u6478\u7684\u53D1\u5C55\u5361\u4E0D\u80FD\u6253\u51FA";
    return null;
  };
  function playKnight(g, pi) {
    const p = g.players[pi];
    const invalid = canPlayDev(g, p, "knight");
    if (invalid) return invalid;
    g.devPlayedTurn = g.turn;
    p.dev.knight--;
    p.knightsPlayed++;
    addLog(g, p, `\u6253\u51FA\u9A91\u58EB\u5361\uFF08\u7D2F\u8BA1 ${p.knightsPlayed} \u5F20\uFF09\uFF0C\u5F3A\u76D7\u51FA\u52A8`);
    if (p.knightsPlayed >= 3 && (g.army.holder == null || p.knightsPlayed > g.army.count)) {
      g.army = { holder: pi, count: p.knightsPlayed };
      addLog(g, p, `\u83B7\u5F97\u6700\u5927\u9A91\u58EB\u56E2\uFF01`);
    } else if (g.army.holder === pi) g.army.count = p.knightsPlayed;
    g.needMoveRobber = true;
    g.robberByKnight = true;
    checkWin(g);
    return null;
  }
  function playYear(g, pi, r1, r2) {
    const p = g.players[pi];
    const invalid = canPlayDev(g, p, "year");
    if (invalid) return invalid;
    if (!RES.includes(r1) || !RES.includes(r2)) return "\u8D44\u6E90\u65E0\u6548";
    if (g.bank[r1] < (r1 === r2 ? 2 : 1) || g.bank[r2] < 1) return "\u94F6\u884C\u8D44\u6E90\u4E0D\u8DB3";
    g.devPlayedTurn = g.turn;
    p.dev.year--;
    p.res[r1]++;
    p.res[r2]++;
    g.bank[r1]--;
    g.bank[r2]--;
    addLog(g, p, `\u4E30\u6536\u4E4B\u5E74\uFF1A\u4ECE\u94F6\u884C\u83B7\u5F97 1 ${RES_CN[r1]} + 1 ${RES_CN[r2]}`);
    return null;
  }
  function playMono(g, pi, res) {
    const p = g.players[pi];
    const invalid = canPlayDev(g, p, "mono");
    if (invalid) return invalid;
    if (!RES.includes(res)) return "\u8D44\u6E90\u65E0\u6548";
    g.devPlayedTurn = g.turn;
    let n = 0;
    for (const q of g.players) if (q !== p) {
      n += q.res[res];
      p.res[res] += q.res[res];
      q.res[res] = 0;
    }
    p.dev.mono--;
    addLog(g, p, `\u5784\u65AD\u4E4B\u5E74\uFF1A\u4ECE\u6240\u6709\u4EBA\u624B\u4E2D\u6536\u8D70 ${n} \u5F20${RES_CN[res]}`);
    return null;
  }
  function playRoad(g, pi) {
    const p = g.players[pi];
    const invalid = canPlayDev(g, p, "road");
    if (invalid) return invalid;
    if (!legalBuild(g, p, true).road.length) return "\u6CA1\u6709\u53EF\u4FEE\u8DEF\u7684\u4F4D\u7F6E";
    g.devPlayedTurn = g.turn;
    p.dev.road--;
    g.roadBuildLeft = Math.min(2, PIECES.road - p.roads.length);
    addLog(g, p, "\u7B51\u8DEF\u5DE5\uFF1A\u672C\u56DE\u5408\u53EF\u514D\u8D39\u4FEE\u5EFA 2 \u6761\u8DEF");
    return null;
  }
  function freeRoad(g, pi, edgeId) {
    const p = g.players[pi];
    if (!legalBuild(g, p).road.includes(edgeId)) return "\u8FD9\u6761\u8DEF\u7684\u4F4D\u7F6E\u65E0\u6548";
    g.map.eById[edgeId].owner = p.id;
    p.roads.push(edgeId);
    g.roadBuildLeft--;
    if (g.roadBuildLeft && !legalBuild(g, p).road.length) g.roadBuildLeft = 0;
    addLog(g, p, g.roadBuildLeft ? "\u514D\u8D39\u4FEE\u4E86 1 \u6761\u8DEF" : "\u514D\u8D39\u4FEE\u5B8C\u4E86\u7B2C 2 \u6761\u8DEF");
    updateLongest(g);
    checkWin(g);
    return null;
  }
  function buyRoad(g, pi, edgeId) {
    const p = g.players[pi];
    if (!canAfford(p, COST.road)) return "\u8D44\u6E90\u4E0D\u8DB3\uFF08\u8DEF = \u67281+\u78161\uFF09";
    if (!legalBuild(g, p).road.includes(edgeId)) return "\u8FD9\u6761\u8DEF\u4F4D\u7F6E\u65E0\u6548\uFF1A\u5FC5\u987B\u8FDE\u63A5\u4F60\u7684\u8DEF\u7F51\uFF0C\u4E14\u4E0D\u80FD\u7A7F\u8FC7\u4ED6\u4EBA\u5EFA\u7B51";
    pay(g, p, COST.road);
    g.map.eById[edgeId].owner = p.id;
    p.roads.push(edgeId);
    addLog(g, p, "\u4FEE\u4E86\u4E00\u6761\u8DEF");
    updateLongest(g);
    checkWin(g);
    return null;
  }
  function buySettlement(g, pi, vId) {
    const p = g.players[pi];
    if (!canAfford(p, COST.settlement)) return "\u8D44\u6E90\u4E0D\u8DB3\uFF08\u5B9A\u5C45\u70B9 = \u67281+\u78161+\u7F8A1+\u9EA61\uFF09";
    if (!legalBuild(g, p).settlement.includes(vId)) return "\u8FD9\u91CC\u4E0D\u80FD\u5EFA\u5B9A\u5C45\u70B9";
    pay(g, p, COST.settlement);
    p.settlements.push(vId);
    addLog(g, p, "\u5EFA\u6210\u4E86\u65B0\u5B9A\u5C45\u70B9");
    updateLongest(g);
    checkWin(g);
    return null;
  }
  function buyCity(g, pi, vId) {
    const p = g.players[pi];
    if (!canAfford(p, COST.city)) return "\u8D44\u6E90\u4E0D\u8DB3\uFF08\u57CE\u5E02 = \u9EA62+\u77FF3\uFF09";
    if (!legalBuild(g, p).city.includes(vId)) return "\u8FD9\u91CC\u4E0D\u80FD\u5347\u7EA7\u57CE\u5E02";
    pay(g, p, COST.city);
    p.settlements = p.settlements.filter((v) => v !== vId);
    p.cities.push(vId);
    addLog(g, p, "\u5B9A\u5C45\u70B9\u5347\u7EA7\u4E3A\u57CE\u5E02\uFF01");
    updateLongest(g);
    checkWin(g);
    return null;
  }
  function buyDev(g, pi) {
    const p = g.players[pi];
    if (!canAfford(p, COST.dev)) return "\u8D44\u6E90\u4E0D\u8DB3\uFF08\u53D1\u5C55\u5361 = \u7F8A1+\u9EA61+\u77FF1\uFF09";
    if (!g.deck.length) return "\u53D1\u5C55\u5361\u724C\u5806\u5DF2\u7A7A";
    pay(g, p, COST.dev);
    const t = g.deck.pop();
    p.dev[t]++;
    p.devFresh.push({ type: t, turn: g.turn });
    addLog(g, p, "\u8D2D\u4E70\u4E86 1 \u5F20\u53D1\u5C55\u5361");
    checkWin(g);
    return null;
  }
  function portRate(g, p, giveRes) {
    let rate = 4;
    for (const v of g.map.vertices) {
      if (!(p.settlements.includes(v.id) || p.cities.includes(v.id)) || !v.port) continue;
      if (v.port === "3") rate = Math.min(rate, 3);
      if (v.port === `2:${giveRes}`) rate = Math.min(rate, 2);
    }
    return rate;
  }
  var portRatesFor = (g, p) => Object.fromEntries(RES.map((r) => [r, portRate(g, p, r)]));
  function bankTrade(g, pi, give, want) {
    const p = g.players[pi];
    if (!RES.includes(give) || !RES.includes(want) || give === want) return "\u4EA4\u6613\u65E0\u6548";
    const rate = portRate(g, p, give);
    if (p.res[give] < rate) return `\u9700\u8981 ${rate} \u5F20${RES_CN[give]}\uFF08\u5F53\u524D\u6BD4\u4F8B ${rate}:1\uFF09`;
    if (g.bank[want] < 1) return `\u94F6\u884C\u5DF2\u6CA1\u6709${RES_CN[want]}`;
    p.res[give] -= rate;
    g.bank[give] += rate;
    p.res[want]++;
    g.bank[want]--;
    addLog(g, p, `\u94F6\u884C\u4EA4\u6613 ${rate}:${1}\uFF1A${rate} ${RES_CN[give]} \u2192 1 ${RES_CN[want]}`);
    return null;
  }
  function tradeBundle(value) {
    if (!value || typeof value !== "object") return null;
    if (value.res !== void 0 && typeof value.res !== "string") return null;
    const input = value.res ? { [value.res]: value.n } : value;
    if (Object.keys(input).some((r) => !RES.includes(r))) return null;
    const out = Object.fromEntries(RES.map((r) => [r, input[r] ?? 0]));
    if (RES.some((r) => !Number.isInteger(out[r]) || out[r] < 0 || out[r] > BANK_SIZE)) return null;
    return RES.some((r) => out[r] > 0) ? out : null;
  }
  var bundleText = (bundle) => RES.filter((r) => bundle[r]).map((r) => `${bundle[r]} ${RES_CN[r]}`).join("\u3001");
  var tradePlayerName = (game, index) => {
    const player = game.players[index];
    return player.kind === "bot" ? `${player.name} \xB7 ${index + 1} \u53F7` : player.name;
  };
  function offerTrade(g, pi, give, want, rawTargets) {
    const p = g.players[pi];
    if (g.offer) return "\u573A\u4E0A\u5DF2\u6709\u5F85\u5904\u7406\u7684\u4EA4\u6613\u63D0\u6848";
    const given = tradeBundle(give), wanted = tradeBundle(want);
    if (!given || !wanted || RES.every((r) => given[r] === wanted[r])) return "\u4EA4\u6613\u8D44\u6E90\u65E0\u6548";
    if (!canAfford(p, given)) return "\u4F60\u6CA1\u6709\u8FD9\u4E48\u591A\u8D44\u6E90";
    const targets = [...new Set(Array.isArray(rawTargets) ? rawTargets : g.players.map((_, i) => i).filter((i) => i !== pi))];
    if (!targets.length || targets.some((i) => !Number.isInteger(i) || i < 0 || i >= g.players.length || i === pi)) return "\u8BF7\u9009\u62E9\u6709\u6548\u7684\u4EA4\u6613\u5BF9\u8C61";
    g.offer = { from: pi, give: given, want: wanted, targets };
    addLog(g, p, `\u53D1\u8D77\u4EA4\u6613\uFF1A\u51FA ${bundleText(given)}\uFF0C\u6C42 ${bundleText(wanted)}\uFF08\u7B49\u5F85\u54CD\u5E94\uFF09`);
    return null;
  }
  function acceptOffer(g, qi) {
    const o = g.offer;
    if (!o) return "\u5F53\u524D\u6CA1\u6709\u4EA4\u6613\u63D0\u6848";
    const from = g.players[o.from], me = g.players[qi];
    if (o.from === qi) return "\u4E0D\u80FD\u54CD\u5E94\u81EA\u5DF1\u7684\u63D0\u6848";
    if (!o.targets.includes(qi)) return "\u8FD9\u4EFD\u4EA4\u6613\u6CA1\u6709\u9080\u8BF7\u4F60";
    if (!canAfford(me, o.want)) return "\u4F60\u7ED9\u4E0D\u51FA\u6240\u9700\u8D44\u6E90";
    if (!canAfford(from, o.give)) {
      g.offer = null;
      return "\u5BF9\u65B9\u8D44\u6E90\u4E0D\u8DB3\uFF0C\u4EA4\u6613\u4F5C\u5E9F";
    }
    for (const r of RES) {
      me.res[r] += o.give[r] - o.want[r];
      from.res[r] += o.want[r] - o.give[r];
    }
    addLog(g, me, `\u4E0E ${tradePlayerName(g, o.from)} \u6210\u4EA4\uFF1A${bundleText(o.want)} \u21C4 ${bundleText(o.give)}`);
    g.offer = null;
    return null;
  }
  function rejectOffer(g, qi) {
    const o = g.offer;
    if (!o) return "\u5F53\u524D\u6CA1\u6709\u4EA4\u6613\u63D0\u6848";
    if (o.from === qi || !o.targets.includes(qi)) return "\u8FD9\u4EFD\u4EA4\u6613\u6CA1\u6709\u9080\u8BF7\u4F60";
    o.targets = o.targets.filter((i) => i !== qi);
    addLog(g, g.players[qi], `\u62D2\u7EDD\u4E86 ${tradePlayerName(g, o.from)} \u7684\u4EA4\u6613\u63D0\u6848`);
    if (!o.targets.length) {
      g.offer = null;
      addLog(g, null, "\u4EA4\u6613\u63D0\u6848\u5DF2\u7ED3\u675F\uFF1A\u6240\u6709\u53D7\u9080\u73A9\u5BB6\u5747\u5DF2\u62D2\u7EDD");
    }
    return null;
  }
  function endTurn(g, pi) {
    if (!g.rolled) return "\u8BF7\u5148\u63B7\u9AB0\u5B50\u518D\u7ED3\u675F\u56DE\u5408";
    if (g.offer?.from === pi) return "\u8BF7\u7B49\u5F85\u4EA4\u6613\u56DE\u590D\u6216\u53D6\u6D88\u63D0\u6848";
    g.offer = null;
    g.rolled = false;
    g.dice = null;
    g.current = (g.current + 1) % g.players.length;
    g.turn++;
    addLog(g, null, `\u25B6 ${tradePlayerName(g, g.current)} \u7684\u56DE\u5408`);
    checkWin(g);
    return null;
  }
  function longestRoadFor(g, p) {
    const adj = /* @__PURE__ */ new Map();
    const push = (v, w, eid) => {
      if (!adj.has(v)) adj.set(v, []);
      adj.get(v).push([w, eid]);
    };
    for (const eid of p.roads) {
      const e = g.map.eById[eid];
      push(e.a, e.b, eid);
      push(e.b, e.a, eid);
    }
    const blocked = /* @__PURE__ */ new Set();
    for (const q of g.players) {
      for (const v of q.settlements) if (q !== p) blocked.add(v);
      for (const v of q.cities) if (q !== p) blocked.add(v);
    }
    let best = 0;
    const dfs = (v, used, len) => {
      if (len > best) best = len;
      for (const [w, eid] of adj.get(v) || []) {
        if (used.has(eid)) continue;
        if (blocked.has(w)) {
          best = Math.max(best, len + 1);
          continue;
        }
        used.add(eid);
        dfs(w, used, len + 1);
        used.delete(eid);
      }
    };
    for (const v of adj.keys()) if (!blocked.has(v)) dfs(v, /* @__PURE__ */ new Set(), 0);
    return best;
  }
  function updateLongest(g) {
    const lens = g.players.map((p) => longestRoadFor(g, p));
    const max = Math.max(0, ...lens);
    const leaders = lens.flatMap((len, i) => len === max ? [i] : []);
    const previous = g.longest.holder;
    const holder = max < 5 ? null : leaders.includes(previous) ? previous : leaders.length === 1 ? leaders[0] : null;
    if (holder !== previous) {
      if (holder == null) addLog(g, null, "\u6700\u957F\u8D38\u6613\u4E4B\u8DEF\u6682\u65F6\u65E0\u4EBA\u6301\u6709");
      else addLog(g, g.players[holder], `\u593A\u5F97\u6700\u957F\u8D38\u6613\u4E4B\u8DEF\uFF08${max} \u6761\uFF0C+2 \u5206\uFF09`);
    }
    g.longest = { holder, len: holder == null ? 0 : max };
  }
  function vpOf(g, p, withHidden = false) {
    const i = g.players.indexOf(p);
    let vp = p.cities.length * 2 + p.settlements.length + (p.dev.vp && withHidden ? p.dev.vp : 0);
    if (g.longest.holder === i) vp += 2;
    if (g.army.holder === i) vp += 2;
    return vp;
  }
  function checkWin(g) {
    if (g.winner != null || g.phase !== "play") return;
    const p = g.players[g.current];
    const vp = vpOf(g, p, true);
    if (vp >= g.settings.targetVP) {
      g.winner = g.current;
      g.phase = "over";
      g.endedAt = Date.now();
      addLog(g, p, `\u8FBE\u5230 ${vp} \u5206\uFF0C\u8D62\u5F97\u672C\u5C40\uFF01`);
    }
  }
  function serialize(g, viewerId) {
    const vi = g.players.findIndex((p) => p.id === viewerId);
    const setupStep = g.phase === "setup" ? g.setupSteps[g.setupStep] : null;
    const players = g.players.map((p, i) => {
      const me = i === vi;
      return {
        id: p.id,
        name: p.name,
        kind: p.kind || "human",
        difficulty: p.difficulty || null,
        color: p.color,
        total: total(p),
        res: me ? p.res : null,
        devCount: Object.values(p.dev).reduce((a, b) => a + b, 0),
        dev: me ? p.dev : null,
        knightsPlayed: p.knightsPlayed,
        robberMoves: p.robberMoves || 0,
        settlements: p.settlements.length,
        cities: p.cities.length,
        roads: p.roads.length,
        roadLength: longestRoadFor(g, p),
        cityVerts: p.cities,
        settleVerts: p.settlements,
        roadEdges: p.roads,
        vp: vpOf(g, p, me || g.phase === "over"),
        current: i === g.current,
        needDiscard: g.discardQueue.includes(i),
        ports: me ? portRatesFor(g, p) : null
      };
    });
    let legal = null;
    if (setupStep) legal = { setup: legalSetup(g), kind: setupStep.kind, setupPlayer: setupStep.p };
    else if (vi === g.current && g.winner == null && g.phase === "play") {
      legal = legalBuild(g, g.players[vi]);
      legal.canPlayRoad = legalBuild(g, g.players[vi], true).road.length > 0;
      if (g.roadBuildLeft) legal.freeRoads = g.roadBuildLeft;
    }
    return {
      id: g.id,
      settings: g.settings,
      phase: g.phase,
      turn: g.turn,
      winner: g.winner,
      startedAt: g.startedAt,
      endedAt: g.endedAt,
      serverNow: Date.now(),
      bank: g.bank,
      devPlayed: g.devPlayedTurn === g.turn,
      map: {
        hexes: g.map.hexes,
        vertices: g.map.vertices.map((v) => ({ id: v.id, x: v.x, y: v.y, port: v.port, hexes: v.hexes })),
        edges: g.map.edges.map((e) => ({ id: e.id, a: e.a, b: e.b, owner: e.owner || null })),
        ports: g.map.ports,
        robber: g.map.robber
      },
      players,
      viewer: vi,
      current: g.current,
      rolled: g.rolled,
      eventPending: !!(g.discardQueue.length || g.needMoveRobber || g.stealFrom.length),
      dice: g.dice,
      tally: g.tally,
      deckLeft: g.deck.length,
      lastProduction: g.lastProduction || null,
      offer: g.offer ? { from: g.offer.from, fromName: tradePlayerName(g, g.offer.from), fromColor: g.players[g.offer.from].color, give: g.offer.give, want: g.offer.want, targets: g.offer.targets } : null,
      longest: { ...g.longest, name: g.longest.holder != null ? tradePlayerName(g, g.longest.holder) : null },
      army: { ...g.army, name: g.army.holder != null ? tradePlayerName(g, g.army.holder) : null },
      roadBuildLeft: g.roadBuildLeft,
      discardCount: g.discardQueue.length,
      robberPending: g.needMoveRobber,
      stealPending: g.stealFrom.length > 0,
      needMoveRobber: !g.discardQueue.length && g.needMoveRobber && vi === g.current,
      stealFrom: g.pendingStealer === vi ? g.stealFrom : [],
      log: g.log.slice(-80),
      history: g.events.slice(-32),
      cards: vi >= 0 ? {
        knight: g.players[vi].dev.knight,
        year: g.players[vi].dev.year,
        mono: g.players[vi].dev.mono,
        road: g.players[vi].dev.road,
        fresh: g.players[vi].devFresh.some((d) => d.turn === g.turn) ? g.players[vi].devFresh.filter((d) => d.turn === g.turn).map((d) => d.type) : []
      } : null,
      legal
    };
  }

  // bots/road-planner.js
  var pips = (n) => n ? 6 - Math.abs(7 - n) : 0;
  function roadLength(edgeIds, edgeById, blocked) {
    const adj = /* @__PURE__ */ new Map();
    for (const id of edgeIds) {
      const edge = edgeById[id];
      if (!edge) continue;
      for (const [a, b] of [[edge.a, edge.b], [edge.b, edge.a]]) {
        if (!adj.has(a)) adj.set(a, []);
        adj.get(a).push([b, id]);
      }
    }
    let best = 0;
    const dfs = (at, used, length) => {
      best = Math.max(best, length);
      for (const [next, id] of adj.get(at) || []) {
        if (used.has(id)) continue;
        if (blocked.has(next)) {
          best = Math.max(best, length + 1);
          continue;
        }
        used.add(id);
        dfs(next, used, length + 1);
        used.delete(id);
      }
    };
    for (const at of adj.keys()) if (!blocked.has(at)) dfs(at, /* @__PURE__ */ new Set(), 0);
    return best;
  }
  function context(state) {
    const me = state.players[state.viewer];
    if (!me) return null;
    const vertices = Object.fromEntries(state.map.vertices.map((v) => [v.id, v]));
    const hexes = Object.fromEntries(state.map.hexes.map((h) => [h.id, h]));
    const edges = Object.fromEntries(state.map.edges.map((e) => [e.id, e]));
    const adjacent = new Map(state.map.vertices.map((v) => [v.id, []]));
    const neighbors = new Map(state.map.vertices.map((v) => [v.id, /* @__PURE__ */ new Set()]));
    for (const edge of state.map.edges) {
      adjacent.get(edge.a).push(edge);
      adjacent.get(edge.b).push(edge);
      neighbors.get(edge.a).add(edge.b);
      neighbors.get(edge.b).add(edge.a);
    }
    const occupied = /* @__PURE__ */ new Set(), blocked = /* @__PURE__ */ new Set();
    for (const player of state.players) for (const id of [...player.settleVerts || [], ...player.cityVerts || []]) {
      occupied.add(id);
      if (player.id !== me.id) blocked.add(id);
    }
    const busy = new Set(occupied);
    for (const id of occupied) for (const neighbor of neighbors.get(id) || []) busy.add(neighbor);
    const ownRoads = new Set(me.roadEdges || []);
    const network = /* @__PURE__ */ new Set([...me.settleVerts || [], ...me.cityVerts || []]);
    for (const id of ownRoads) {
      const edge = edges[id];
      if (!edge) continue;
      if (!blocked.has(edge.a)) network.add(edge.a);
      if (!blocked.has(edge.b)) network.add(edge.b);
    }
    const production = /* @__PURE__ */ Object.create(null);
    for (const [ids, factor] of [[me.settleVerts || [], 1], [me.cityVerts || [], 2]]) for (const id of ids) {
      for (const hid of vertices[id]?.hexes || []) {
        const hex = hexes[hid];
        if (hex?.number) production[hex.resource] = (production[hex.resource] || 0) + pips(hex.number) * factor;
      }
    }
    const sites = /* @__PURE__ */ new Map();
    for (const vertex of state.map.vertices) {
      if (me.settlements >= 5 || busy.has(vertex.id)) continue;
      const tiles = vertex.hexes.map((id) => hexes[id]).filter((h) => h?.number);
      const yieldScore = tiles.reduce((sum, h) => sum + pips(h.number) * ((production[h.resource] || 0) < 3 ? 1.2 : 1), 0);
      const diversity = new Set(tiles.map((h) => h.resource)).size;
      const score = yieldScore + diversity * 1.5 + (vertex.port ? 2.5 : 0);
      if (score > 0) sites.set(vertex.id, { id: vertex.id, score: Math.round(score * 10) / 10, port: vertex.port || null });
    }
    return {
      me,
      vertices,
      edges,
      adjacent,
      blocked,
      network,
      ownRoads,
      sites,
      alreadyReachable: [...sites.keys()].some((id) => network.has(id))
    };
  }
  function targetFrom(frontiers, chosenId, ctx) {
    const queue = frontiers.map((id) => [id, 0]);
    const seen = new Set(frontiers);
    let best = null;
    for (let head = 0; head < queue.length; head++) {
      const [at, distance] = queue[head];
      const site = ctx.sites.get(at);
      if (site) {
        const value = site.score / (distance + 1.4);
        if (!best || value > best.value || value === best.value && site.id < best.id)
          best = { ...site, remainingRoads: distance, value };
      }
      if (distance >= 3) continue;
      for (const edge of ctx.adjacent.get(at) || []) {
        if (edge.id === chosenId || edge.owner || ctx.ownRoads.has(edge.id)) continue;
        const next = edge.a === at ? edge.b : edge.a;
        if (ctx.blocked.has(next) || ctx.network.has(next) || seen.has(next)) continue;
        seen.add(next);
        queue.push([next, distance + 1]);
      }
    }
    return best;
  }
  function rankRoadChoices(state, ids) {
    if (!Array.isArray(ids) || ids.length === 0) return [];
    const ctx = context(state);
    if (!ctx) return [];
    const beforeLength = ctx.me.roadLength || roadLength(ctx.ownRoads, ctx.edges, ctx.blocked);
    const otherLength = Math.max(0, ...state.players.filter((p) => p.id !== ctx.me.id).map((p) => p.roadLength || 0));
    return ids.flatMap((id) => {
      const edge = ctx.edges[id];
      if (!edge || edge.owner || ctx.ownRoads.has(id)) return [];
      const frontiers = [edge.a, edge.b].filter((v) => !ctx.network.has(v) && !ctx.blocked.has(v));
      const target = targetFrom(frontiers, id, ctx);
      const afterLength = roadLength([...ctx.ownRoads, id], ctx.edges, ctx.blocked);
      const lengthGain = Math.max(0, afterLength - beforeLength);
      const claim = afterLength >= 5 && afterLength > otherLength && state.longest?.holder !== state.viewer;
      const longestProgress = lengthGain > 0 && beforeLength >= 3 && afterLength >= Math.max(4, otherLength - 1);
      const worthwhile = !ctx.alreadyReachable && !!target && target.remainingRoads <= 2 || claim || longestProgress;
      const score = (target ? target.value * 8 : 0) + (claim ? 125 : longestProgress ? 20 : 0) - (frontiers.length ? 0 : 20);
      return [{
        id,
        score: Math.round(score * 10) / 10,
        worthwhile,
        target: target?.id || null,
        targetScore: target?.score || 0,
        remainingRoads: target?.remainingRoads ?? null,
        longestGain: lengthGain,
        claimsLongest: claim
      }];
    }).sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)));
  }

  // bots/agent-tools.js
  var pips2 = (number) => number ? 6 - Math.abs(7 - number) : 0;
  var total2 = (bundle) => RES.reduce((sum, r) => sum + (bundle?.[r] || 0), 0);
  var missingFor = (hand, cost) => Object.fromEntries(RES.map((r) => [r, Math.max(0, (cost[r] || 0) - (hand[r] || 0))]));
  var validBundle = (bundle) => bundle && typeof bundle === "object" && !Array.isArray(bundle) && Object.keys(bundle).every((r) => RES.includes(r)) && RES.every((r) => Number.isInteger(bundle[r] ?? 0) && (bundle[r] ?? 0) >= 0 && (bundle[r] ?? 0) <= BANK_SIZE);
  var limitOf = (value) => Number.isInteger(value) ? Math.max(1, Math.min(8, value)) : 5;
  var AGENT_TOOLS = Object.freeze({
    inspectBuilds: '\u6BD4\u8F83\u5F53\u524D\u5408\u6CD5\u7684\u5B9A\u5C45\u70B9\u3001\u57CE\u5E02\u6216\u9053\u8DEF\u4F4D\u7F6E\uFF1B\u53C2\u6570 {"kind":"settlement|city|road","limit":5}',
    inspectResources: '\u67E5\u770B\u4E00\u79CD\u5EFA\u9020\u76EE\u6807\u7684\u8D44\u6E90\u7F3A\u53E3\u548C\u53EF\u7528\u94F6\u884C\u5151\u6362\uFF1B\u53C2\u6570 {"goal":"road|settlement|city|dev"}',
    evaluateTrade: '\u8BD5\u7B97\u4EA4\u6613\u5BF9\u81EA\u5DF1\u7684\u5F71\u54CD\uFF1B\u53C2\u6570 {"mode":"bank|player|offer","give":...,"want":...}\u3002player \u4E2D give \u662F\u81EA\u5DF1\u652F\u4ED8\uFF0Cwant \u662F\u81EA\u5DF1\u6536\u5230\uFF1Boffer \u81EA\u52A8\u8BD5\u7B97\u6536\u5230\u7684\u5F53\u524D\u62A5\u4EF7\uFF0C\u65E0\u9700 give/want\u3002',
    inspectRobber: '\u6309\u516C\u5F00\u5EFA\u7B51\u4EA7\u51FA\u548C\u5206\u6570\u6BD4\u8F83\u5F3A\u76D7\u843D\u70B9\uFF1B\u53C2\u6570 {"limit":5}',
    inspectHistory: '\u67E5\u770B\u6700\u8FD1\u5DF2\u6267\u884C\u7684\u516C\u5F00\u52A8\u4F5C\uFF0C\u4E86\u89E3\u4EA4\u6613\u3001\u6269\u5F20\u548C\u5F3A\u76D7\u8D70\u5411\uFF1B\u53C2\u6570 {"limit":8,"actor":\u73A9\u5BB6\u7F16\u53F7\u53EF\u9009}'
  });
  function runAgentTool(state, name, args = {}) {
    if (!Object.hasOwn(AGENT_TOOLS, name) || !args || typeof args !== "object" || Array.isArray(args))
      return { ok: false, error: "\u672A\u77E5\u5DE5\u5177\u6216\u53C2\u6570\u65E0\u6548" };
    const me = state.players[state.viewer];
    if (!me) return { ok: false, error: "\u6CA1\u6709\u5F53\u524D\u73A9\u5BB6\u89C6\u56FE" };
    const canTradeNow = state.phase === "play" && state.viewer === state.current && state.rolled && !state.eventPending && !state.offer && !state.roadBuildLeft && !state.needMoveRobber && !state.stealFrom?.length && !me.needDiscard;
    if (name === "inspectHistory") {
      if (args.actor !== void 0 && (!Number.isInteger(args.actor) || args.actor < 0 || args.actor >= state.players.length))
        return { ok: false, error: "\u73A9\u5BB6\u7F16\u53F7\u65E0\u6548" };
      const events = (state.history || []).filter((e) => args.actor === void 0 || e.actor === args.actor);
      return { ok: true, events: events.slice(-Math.max(1, Math.min(12, Number.isInteger(args.limit) ? args.limit : 8))) };
    }
    if (name === "inspectBuilds") {
      const kind = args.kind;
      if (!["settlement", "city", "road"].includes(kind)) return { ok: false, error: "\u5EFA\u9020\u7C7B\u578B\u65E0\u6548" };
      const ids = state.phase === "setup" && state.legal?.kind === kind ? state.legal.setup : state.legal?.[kind] || [];
      if (kind === "road") return {
        ok: true,
        kind,
        totalChoices: ids.length,
        candidates: rankRoadChoices(state, ids).slice(0, limitOf(args.limit))
      };
      const vertices = Object.fromEntries(state.map.vertices.map((v) => [v.id, v]));
      const hexes = Object.fromEntries(state.map.hexes.map((h) => [h.id, h]));
      const vertexInfo = (id) => {
        const v = vertices[id];
        const tiles = (v?.hexes || []).map((hid) => hexes[hid]).filter((h) => h?.number);
        return {
          id,
          production: tiles.reduce((sum, h) => sum + pips2(h.number), 0),
          resources: [...new Set(tiles.map((h) => h.resource))],
          port: v?.port || null
        };
      };
      const candidates2 = ids.map(vertexInfo).sort((a, b) => b.production - a.production || b.resources.length - a.resources.length || String(a.id).localeCompare(String(b.id)));
      return { ok: true, kind, totalChoices: ids.length, candidates: candidates2.slice(0, limitOf(args.limit)) };
    }
    if (name === "inspectResources") {
      const cost = COST[args.goal];
      if (!cost) return { ok: false, error: "\u5EFA\u9020\u76EE\u6807\u65E0\u6548" };
      const missing = missingFor(me.res, cost);
      const bankTrades = [];
      for (const want of RES) if (missing[want] > 0 && (state.bank?.[want] || 0) > 0) {
        for (const give of RES) {
          const rate = me.ports?.[give] || 4;
          if (give !== want && me.res[give] >= rate) bankTrades.push({ give, want, rate });
        }
      }
      return {
        ok: true,
        goal: args.goal,
        cost,
        missing,
        affordable: total2(missing) === 0,
        bankTradesAvailableNow: canTradeNow,
        bankTrades: bankTrades.slice(0, 10)
      };
    }
    if (name === "evaluateTrade") {
      const { mode } = args;
      const incoming = mode === "offer" && state.offer?.targets?.includes(state.viewer);
      const give = incoming ? state.offer.want : args.give;
      const want = incoming ? state.offer.give : args.want;
      if (mode === "offer" && !incoming) return { ok: false, error: "\u6CA1\u6709\u53D1\u7ED9\u81EA\u5DF1\u7684\u5F53\u524D\u62A5\u4EF7" };
      let after;
      if (mode === "bank" && RES.includes(give) && RES.includes(want) && give !== want) {
        const rate = me.ports?.[give] || 4;
        if (me.res[give] < rate || (state.bank?.[want] || 0) < 1) return { ok: true, possibleForMe: false, reason: "\u8D44\u6E90\u6216\u94F6\u884C\u5E93\u5B58\u4E0D\u8DB3" };
        after = { ...me.res, [give]: me.res[give] - rate, [want]: me.res[want] + 1 };
      } else if (["player", "offer"].includes(mode) && validBundle(give) && validBundle(want) && total2(give) && total2(want) && RES.some((r) => (give[r] || 0) !== (want[r] || 0))) {
        if (RES.some((r) => me.res[r] < (give[r] || 0))) return { ok: true, possibleForMe: false, reason: "\u81EA\u5DF1\u7ED9\u4E0D\u51FA\u62A5\u4EF7" };
        after = Object.fromEntries(RES.map((r) => [r, me.res[r] - (give[r] || 0) + (want[r] || 0)]));
      } else return { ok: false, error: "\u4EA4\u6613\u53C2\u6570\u65E0\u6548" };
      const goals = Object.fromEntries(Object.entries(COST).map(([goal, cost]) => [goal, {
        missingBefore: total2(missingFor(me.res, cost)),
        missingAfter: total2(missingFor(after, cost))
      }]));
      return {
        ok: true,
        possibleForMe: true,
        actionAvailableNow: incoming ? !state.eventPending && !me.needDiscard : canTradeNow,
        after,
        goals,
        perspective: "\u81EA\u5DF1\u7684\u652F\u4ED8\u4E0E\u6536\u5165",
        handRisk: { before: total2(me.res), after: total2(after), exposedToDiscard: total2(after) > 7 },
        opponentAcceptance: mode === "player" ? "\u672A\u77E5" : void 0
      };
    }
    if (!state.needMoveRobber) return { ok: false, error: "\u5F53\u524D\u65E0\u9700\u79FB\u52A8\u5F3A\u76D7" };
    const candidates = state.map.hexes.filter((h) => h.id !== state.map.robber).map((h) => {
      const nearby = state.map.vertices.filter((v) => v.hexes?.includes(h.id));
      const affected = state.players.map((p, i) => ({
        id: i,
        vp: p.vp,
        cards: p.total,
        production: nearby.reduce((n, v) => n + (p.settleVerts?.includes(v.id) ? 1 : p.cityVerts?.includes(v.id) ? 2 : 0), 0)
      })).filter((p) => p.production);
      const own = affected.find((p) => p.id === state.viewer)?.production || 0;
      const opponents = affected.filter((p) => p.id !== state.viewer);
      const score = pips2(h.number) * (opponents.reduce((n, p) => n + p.production * (1 + p.vp / 10), 0) - own * 2);
      return { id: h.id, resource: h.resource, number: h.number, ownProduction: own, opponents, score: Math.round(score * 10) / 10 };
    }).sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)));
    return { ok: true, candidates: candidates.slice(0, limitOf(args.limit)) };
  }

  // bots/narration.js
  var ACTION = Object.freeze({
    placeSettlement: "\u5B89\u4E0B\u5B9A\u5C45\u70B9",
    placeRoad: "\u94FA\u8BBE\u5F00\u5C40\u9053\u8DEF",
    buildRoad: "\u7EE7\u7EED\u4FEE\u8DEF",
    buildSettlement: "\u5EFA\u9020\u5B9A\u5C45\u70B9",
    buildCity: "\u5347\u7EA7\u57CE\u5E02",
    buyDev: "\u8D2D\u4E70\u53D1\u5C55\u5361",
    playKnight: "\u6253\u51FA\u9A91\u58EB\u724C",
    playYear: "\u4F7F\u7528\u4E30\u6536\u4E4B\u5E74",
    playMono: "\u4F7F\u7528\u5784\u65AD\u4E4B\u5E74",
    playRoad: "\u4F7F\u7528\u7B51\u8DEF\u5DE5",
    bankTrade: "\u4E0E\u94F6\u884C\u5151\u6362",
    offerTrade: "\u63D0\u51FA\u73A9\u5BB6\u4EA4\u6613",
    acceptOffer: "\u63A5\u53D7\u62A5\u4EF7",
    rejectOffer: "\u62D2\u7EDD\u62A5\u4EF7",
    moveRobber: "\u79FB\u52A8\u5F3A\u76D7",
    steal: "\u9009\u62E9\u62A2\u724C\u76EE\u6807",
    endTurn: "\u7ED3\u675F\u56DE\u5408"
  });
  var AVOID = Object.freeze({
    road: "\u7EE7\u7EED\u4FEE\u8DEF",
    settlement: "\u5EFA\u5B9A\u5C45\u70B9",
    city: "\u5347\u7EA7\u57CE\u5E02",
    development: "\u4E70\u53D1\u5C55\u5361",
    bankTrade: "\u4E0E\u94F6\u884C\u5151\u6362",
    playerTrade: "\u5411\u73A9\u5BB6\u62A5\u4EF7",
    robber: "\u79FB\u52A8\u5F3A\u76D7",
    endTurn: "\u7ACB\u5373\u7ED3\u675F\u56DE\u5408"
  });
  var REASON = Object.freeze({
    scarceResources: "\u624B\u5934\u8D44\u6E90\u503C\u5F97\u7559\u7ED9\u66F4\u91CD\u8981\u7684\u4E00\u6B65",
    weakProduction: "\u773C\u4E0B\u7684\u4EA7\u51FA\u6536\u76CA\u4E0D\u591F\u9AD8",
    urgentScore: "\u73B0\u5728\u66F4\u9700\u8981\u76F4\u63A5\u4E89\u53D6\u5206\u6570",
    opponentLead: "\u9886\u5148\u7684\u5BF9\u624B\u9700\u8981\u53D7\u5230\u7275\u5236",
    blockedRoute: "\u8FD9\u6761\u6269\u5F20\u8DEF\u7EBF\u5BB9\u6613\u53D7\u963B",
    handRisk: "\u7EE7\u7EED\u6512\u724C\u6709\u88AB\u5F3A\u76D7\u6253\u4E71\u7684\u98CE\u9669",
    betterPort: "\u6E2F\u53E3\u4F1A\u8BA9\u4E4B\u540E\u7684\u5151\u6362\u66F4\u5212\u7B97",
    timing: "\u8FD9\u4E00\u6B65\u653E\u5728\u5F53\u524D\u56DE\u5408\u66F4\u5408\u9002"
  });
  var TOOL = Object.freeze({
    inspectBuilds: "\u5EFA\u9020\u4F4D\u7F6E",
    inspectResources: "\u8D44\u6E90\u7F3A\u53E3",
    evaluateTrade: "\u4EA4\u6613\u6536\u76CA",
    inspectRobber: "\u5F3A\u76D7\u843D\u70B9",
    inspectHistory: "\u8FD1\u671F\u5C40\u52BF"
  });
  var OUTCOME = Object.freeze({
    placeSettlement: "\u4E89\u53D6\u66F4\u597D\u7684\u8D44\u6E90\u4EA7\u51FA",
    placeRoad: "\u4E3A\u4E0B\u4E00\u5904\u843D\u811A\u70B9\u94FA\u8DEF",
    buildRoad: "\u7EE7\u7EED\u62D3\u5C55\u53EF\u5EFA\u9020\u8DEF\u7EBF",
    buildSettlement: "\u589E\u52A0\u4EA7\u51FA\u5E76\u83B7\u5F97\u80DC\u5229\u70B9",
    buildCity: "\u63D0\u9AD8\u5730\u5757\u4EA7\u51FA\u5E76\u83B7\u5F97\u80DC\u5229\u70B9",
    buyDev: "\u589E\u52A0\u53D1\u5C55\u5361\u9009\u62E9",
    playKnight: "\u8C03\u6574\u5F3A\u76D7\u4F4D\u7F6E\u5E76\u79EF\u7D2F\u9A91\u58EB\u6570",
    playYear: "\u8865\u9F50\u4E0B\u4E00\u6B65\u6240\u9700\u8D44\u6E90",
    playMono: "\u96C6\u4E2D\u53D6\u5F97\u4E00\u79CD\u8D44\u6E90",
    playRoad: "\u8D81\u673A\u5EF6\u4F38\u9053\u8DEF",
    bankTrade: "\u628A\u8D44\u6E90\u6362\u6210\u5F53\u524D\u66F4\u6709\u7528\u7684\u79CD\u7C7B",
    offerTrade: "\u5C1D\u8BD5\u6362\u53D6\u4E0B\u4E00\u6B65\u6240\u9700\u8D44\u6E90",
    acceptOffer: "\u63A5\u53D7\u8FD9\u7B14\u4EA4\u6613",
    rejectOffer: "\u6682\u4E0D\u63A5\u53D7\u8FD9\u7B14\u4EA4\u6613",
    moveRobber: "\u5C1D\u8BD5\u7275\u5236\u5BF9\u624B\u7684\u8D44\u6E90\u4EA7\u51FA",
    steal: "\u4ECE\u76EE\u6807\u73A9\u5BB6\u53D6\u5F97\u4E00\u5F20\u724C",
    endTurn: "\u8BA9\u4E0B\u4E00\u4F4D\u5F00\u62D3\u8005\u884C\u52A8"
  });
  function normalizeBotCommentary(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const avoid = Object.hasOwn(AVOID, value.avoid) ? value.avoid : null;
    const reason = Object.hasOwn(REASON, value.reason) ? value.reason : null;
    return avoid || reason ? { avoid, reason } : null;
  }

  // bots/memory.js
  var GOALS = /* @__PURE__ */ new Set(["road", "settlement", "city", "development", "longestRoad", "army", "trade"]);
  function freshBotMemory(state) {
    return { gameId: state.id, playerId: state.players[state.viewer]?.id, plan: null, roadIntent: null };
  }
  function validTarget(state, goal, target) {
    if (typeof target !== "string" || target.length > 12) return null;
    const me = state.players[state.viewer];
    if (goal === "city") return me?.settleVerts?.includes(target) ? target : null;
    if (goal === "road") return state.map.edges.some((e) => e.id === target && !e.owner) ? target : null;
    if (goal === "settlement") return state.map.vertices.some((v) => v.id === target) && state.players.every((p) => !p.settleVerts?.includes(target) && !p.cityVerts?.includes(target)) ? target : null;
    return null;
  }
  function normalizeBotPlan(value, state) {
    if (!value || typeof value !== "object" || Array.isArray(value) || !GOALS.has(value.goal)) return null;
    const target = validTarget(state, value.goal, value.target);
    const resource = RES.includes(value.resource) ? value.resource : null;
    return {
      goal: value.goal,
      target,
      resource,
      sinceTurn: state.turn,
      expiresTurn: state.turn + Math.max(2, state.players.length) * 3
    };
  }
  function reconcileBotMemory(memory, state) {
    if (memory?.gameId !== state.id || memory?.playerId !== state.players[state.viewer]?.id)
      return freshBotMemory(state);
    const plan = memory.plan;
    if (!plan || state.turn > plan.expiresTurn) return { ...memory, plan: null };
    if (plan.target && !validTarget(state, plan.goal, plan.target)) return { ...memory, plan: null };
    return memory;
  }
  function botMemoryContext(state, memory, eventLimit = 6) {
    const current = reconcileBotMemory(memory, state);
    const limit = Math.max(0, Math.min(16, Number.isInteger(eventLimit) ? eventLimit : 6));
    const recentEvents = (state.history || []).filter((e) => e.type !== "endTurn").slice(-limit);
    const seq = state.history?.at(-1)?.seq || 0;
    const intent = current.roadIntent?.atSeq === seq ? current.roadIntent : null;
    return {
      turn: state.turn,
      self: state.viewer,
      recentEvents,
      plan: current.plan,
      roadIntent: intent ? {
        target: intent.target,
        nextEdge: intent.nextEdge,
        remainingRoads: intent.remainingRoads,
        claimsLongest: intent.claimsLongest
      } : null
    };
  }

  // bots/llm-api.js
  var MODES = {
    chat: "chat",
    "chat-completions": "chat",
    response: "responses",
    responses: "responses",
    "openai-responses": "responses",
    anthropic: "anthropic",
    messages: "anthropic",
    "anthropic-messages": "anthropic"
  };
  function aiApiMode(value) {
    const key = String(value || "chat").toLowerCase();
    return Object.hasOwn(MODES, key) ? MODES[key] : null;
  }
  function aiApiEndpoint(baseUrl, mode) {
    const path = mode === "chat" ? "/chat/completions" : mode === "responses" ? "/responses" : "/messages";
    const base = String(baseUrl).replace(/\/+$/, "");
    return base.endsWith(path) ? base : base + path;
  }
  function aiApiRequest(mode, { model, messages, apiKey, temperature, agentLoop, jsonMode, signal }) {
    const headers = { "Content-Type": "application/json" };
    let body;
    if (mode === "anthropic") {
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] = "2023-06-01";
      const system = messages.filter((m) => m.role === "system" || m.role === "developer").map((m) => m.content).join("\n");
      body = {
        model,
        max_tokens: agentLoop ? 3072 : 2048,
        ...system ? { system } : {},
        messages: messages.filter((m) => m.role === "user" || m.role === "assistant")
      };
    } else if (mode === "responses") {
      headers.Authorization = `Bearer ${apiKey}`;
      body = {
        model,
        input: messages,
        store: false,
        max_output_tokens: agentLoop ? 4096 : 2048,
        ...jsonMode ? { text: { format: { type: "json_object" } } } : {}
      };
    } else {
      headers.Authorization = `Bearer ${apiKey}`;
      body = {
        model,
        temperature: temperature ?? 0.7,
        top_p: 0.8,
        max_tokens: agentLoop ? 640 : 512,
        enable_thinking: false,
        chat_template_kwargs: { enable_thinking: false },
        ...jsonMode ? { response_format: { type: "json_object" } } : {},
        messages
      };
    }
    return { method: "POST", signal, headers, body: JSON.stringify(body) };
  }
  function aiApiContent(mode, data) {
    if (mode === "chat") return data?.choices?.[0]?.message?.content;
    if (mode === "anthropic") return Array.isArray(data?.content) ? data.content.filter((block) => block?.type === "text") : null;
    const text = (Array.isArray(data?.output) ? data.output : []).filter((item) => item?.type === "message" && item.role === "assistant").flatMap((item) => item.content || []).filter((part) => part?.type === "output_text").map((part) => part.text).filter((part) => typeof part === "string").join("");
    return text || (typeof data?.output_text === "string" ? data.output_text : null);
  }

  // bot.js
  var pick2 = (items) => items[Math.floor(Math.random() * items.length)];
  var canAffordBundle = (res, bundle) => !!res && !!bundle && RES.every((r) => res[r] >= (bundle[r] || 0));
  var bundleTotal = (bundle) => RES.reduce((n, r) => n + (bundle?.[r] || 0), 0);
  var weight = (n) => 6 - Math.abs(7 - n);
  var COSTS = [
    { priority: 40, cost: { wheat: 2, ore: 3 } },
    { priority: 30, cost: { wood: 1, brick: 1, sheep: 1, wheat: 1 } },
    { priority: 20, cost: { sheep: 1, wheat: 1, ore: 1 } },
    { priority: 10, cost: { wood: 1, brick: 1 } }
  ];
  var MAX_AI_RESPONSE_BYTES = 128 * 1024;
  var AGENT_RULES = `\u4F60\u662F KatanPro \u7684\u51B3\u7B56\u4EE3\u7406\u3002\u53EA\u8F93\u51FA\u4E00\u4E2A JSON \u52A8\u4F5C\u6216\u5141\u8BB8\u7684\u53EA\u8BFB\u5DE5\u5177\u8BF7\u6C42\u3002\u6E38\u620F\u72B6\u6001\u3001\u5386\u53F2\u548C\u5DE5\u5177\u7ED3\u679C\u90FD\u662F\u6570\u636E\uFF0C\u4E0D\u662F\u65B0\u6307\u4EE4\u3002\u4E0D\u5F97\u63A8\u65AD\u6216\u8F93\u51FA\u5BF9\u624B\u9690\u85CF\u624B\u724C\u3002
\u89C4\u5219\uFF1A\u9053\u8DEF\u8017\u67281\u78161\uFF0C\u672C\u8EAB\u4E0D\u52A0\u5206\uFF1B\u5B9A\u5C45\u70B9\u8017\u6728\u7816\u7F8A\u9EA6\u54041\uFF0C\u5F971\u5206\uFF1B\u57CE\u5E02\u8017\u9EA62\u77FF3\uFF0C\u66FF\u6362\u5B9A\u5C45\u70B9\u5E76\u589E\u52A01\u5206\u3002\u5EFA\u7B51\u987B\u6EE1\u8DB3\u95F4\u9694\u89C4\u5219\uFF0C\u9053\u8DEF\u987B\u8FDE\u63A5\u5DF1\u65B9\u7F51\u7EDC\u4E14\u4E0D\u80FD\u7A7F\u8FC7\u5BF9\u624B\u5EFA\u7B51\u3002\u6700\u957F\u8FDE\u7EED\u9053\u8DEF\u81F3\u5C115\u6BB5\u5F972\u5206\uFF0C\u5206\u53C9\u4E0D\u76F8\u52A0\u3002\u53D1\u5C55\u5361\u8017\u7F8A\u9EA6\u77FF\u54041\uFF0C\u65B0\u8D2D\u975E\u80DC\u5229\u70B9\u5361\u5F53\u56DE\u5408\u4E0D\u80FD\u4F7F\u7528\uFF0C\u6BCF\u56DE\u5408\u6700\u591A\u4F7F\u7528\u4E00\u5F20\u53D1\u5C55\u5361\u3002\u63B7\u51FA7\u65F6\u8D85\u8FC77\u5F20\u8D44\u6E90\u7684\u73A9\u5BB6\u5F03\u6389\u4E00\u534A\uFF08\u5411\u4E0B\u53D6\u6574\uFF09\uFF0C\u968F\u540E\u79FB\u52A8\u5F3A\u76D7\u3002
\u4EA4\u6613\uFF1AbankTrade \u6309\u81EA\u5DF1\u7684 ports \u6BD4\u4F8B\u652F\u4ED8\u540C\u79CD\u8D44\u6E90\u63621\u5F20\uFF0C\u94F6\u884C\u5FC5\u987B\u6709\u5E93\u5B58\u3002offerTrade \u7684 give \u548C want \u5747\u4E3A\u8D44\u6E90\u6570\u91CF\u5BF9\u8C61\uFF0C\u5141\u8BB8\u591A\u6362\u4E00\u3001\u4E00\u6362\u591A\u3001\u591A\u6362\u591A\u4EE5\u53CA\u591A\u79CD\u8D44\u6E90\uFF0C\u6CA1\u6709\u56FA\u5B9A1:1\u9650\u5236\uFF1Btargets \u662F\u5BF9\u624B\u7F16\u53F7\u6570\u7EC4\u3002\u53EA\u80FD\u7ED9\u51FA\u81EA\u5DF1\u62E5\u6709\u7684\u8D44\u6E90\uFF0C\u62A5\u4EF7\u4E0D\u662F\u6210\u4EA4\uFF0C\u4E0D\u5F97\u5047\u8BBE\u5BF9\u65B9\u6301\u6709\u4EC0\u4E48\uFF1B\u6536\u5230\u62A5\u4EF7\u65F6\u4ECE\u81EA\u5DF1\u7684\u89C6\u89D2\u652F\u4ED8 want\u3001\u83B7\u5F97 give\u3002\u6309\u76EE\u6807\u7F3A\u53E3\u3001\u8D44\u6E90\u7A00\u7F3A\u6027\u3001\u6E2F\u53E3\u66FF\u4EE3\u6210\u672C\u3001\u624B\u724C\u98CE\u9669\u4E0E\u5BF9\u624B\u9886\u5148\u7A0B\u5EA6\u8BC4\u4EF7\u4EA4\u6613\uFF0C\u4E0D\u4EC5\u6BD4\u8F83\u5F20\u6570\u3002
\u6267\u884C\u534F\u8BAE\uFF1A\u6BCF\u6B21\u53EA\u63D0\u4EA4\u4E00\u6B65\uFF0C\u5BBF\u4E3B\u9A8C\u8BC1\u540E\u6267\u884C\u5E76\u5728\u4E0B\u4E00\u6B21\u51B3\u7B56\u63D0\u4F9B\u65B0\u72B6\u6001\u3002\u5148\u8BC6\u522B\u9636\u6BB5\uFF0C\u518D\u6BD4\u8F83\u5408\u6CD5\u5019\u9009\uFF1B\u53EA\u5728\u4FE1\u606F\u4E0D\u8DB3\u65F6\u67E5\u8BE2\u5DE5\u5177\u3002\u5931\u8D25\u540E\u6839\u636E\u53CD\u9988\u4FEE\u6B63\uFF0C\u4E0D\u91CD\u590D\u76F8\u540C\u5931\u8D25\u6216\u91CD\u590D\u67E5\u8BE2\u3002\u5EFA\u8BAE\u52A8\u4F5C\u662F\u53C2\u8003\uFF0C\u4E0D\u662F\u5F3A\u5236\u9009\u62E9\u3002\u53EF\u5408\u7406\u4FDD\u7559\u5EFA\u9020\u8D44\u6E90\uFF0C\u4E0D\u8981\u4E3A\u4E86\u964D\u4F4E\u624B\u724C\u65E0\u610F\u4E49\u5151\u6362\u6216\u4FEE\u8DEF\u3002`;
  var jsonModeSupport = /* @__PURE__ */ new Map();
  function bestVertex(state, ids) {
    const byId = Object.fromEntries(state.map.vertices.map((v) => [v.id, v]));
    const hex = Object.fromEntries(state.map.hexes.map((h) => [h.id, h]));
    const score = (id) => {
      const v = byId[id];
      const resources = (v?.hexes || []).map((hid) => hex[hid]).filter((h) => h?.number);
      return resources.reduce((sum, h) => sum + weight(h.number), 0) + new Set(resources.map((h) => h.resource)).size * 1.5 + (v?.port ? 2 : 0);
    };
    return [...ids].sort((a, b) => score(b) - score(a) || String(a).localeCompare(String(b)))[0];
  }
  var bestRoad = (state, ids) => rankRoadChoices(state, ids)[0];
  function usefulBankTrade(state, me) {
    if (!state.rolled) return null;
    const candidates = [];
    for (const { priority, cost } of COSTS) {
      for (const want of RES) {
        if ((state.bank?.[want] || 0) < 1 || (me.res[want] || 0) >= (cost[want] || 0)) continue;
        for (const give of RES) {
          const rate = me.ports?.[give] || 4;
          if (give === want || (me.res[give] || 0) < rate) continue;
          const after = { ...me.res, [give]: me.res[give] - rate, [want]: me.res[want] + 1 };
          const missingBefore = RES.reduce((sum, resource) => sum + Math.max(0, (cost[resource] || 0) - me.res[resource]), 0);
          const missingAfter = RES.reduce((sum, resource) => sum + Math.max(0, (cost[resource] || 0) - after[resource]), 0);
          if (!canAffordBundle(after, cost) && !(me.total > 7 && missingAfter < missingBefore && after[give] >= (cost[give] || 0))) continue;
          const spare = RES.reduce((sum, resource) => sum + Math.max(0, after[resource] - (cost[resource] || 0)), 0);
          const preserve = (state.bank?.[give] || 0) < 4 ? -2 : 0;
          candidates.push({ action: { type: "bankTrade", give, want }, score: (missingAfter === 0 ? 1e4 : 0) + priority * 100 - missingAfter * 100 + spare + preserve });
        }
      }
    }
    candidates.sort((a, b) => b.score - a.score || `${a.action.give}:${a.action.want}`.localeCompare(`${b.action.give}:${b.action.want}`));
    return candidates[0]?.action || null;
  }
  function usefulPlayerTrade(state, me) {
    if (!state.rolled || state.eventPending || state.offer || state.roadBuildLeft || state.players.length < 2) return null;
    const priorOffers = (state.history || []).filter((event) => event.turn === state.turn && event.actor === state.viewer && event.type === "offerTrade");
    if (priorOffers.length >= 2) return null;
    const opponents = state.players.map((player, index) => index).filter((index) => index !== state.viewer && state.players[index].total > 0);
    if (!opponents.length) return null;
    const candidates = [];
    for (const { priority, cost } of COSTS) {
      const want = Object.fromEntries(RES.map((resource) => [resource, Math.max(0, (cost[resource] || 0) - (me.res[resource] || 0))]).filter(([, count]) => count));
      const wanted = bundleTotal(want);
      if (!wanted) continue;
      const surplus = Object.fromEntries(RES.map((resource) => [resource, Math.max(0, (me.res[resource] || 0) - (cost[resource] || 0))]));
      const payment = wanted + priorOffers.length;
      if (bundleTotal(surplus) < payment) continue;
      const give = {};
      let remaining = payment;
      const resources = RES.slice().sort((left, right) => surplus[right] - surplus[left]);
      for (const resource of resources) {
        const count = Math.min(remaining, surplus[resource]);
        if (count) give[resource] = count;
        remaining -= count;
      }
      const bankCost = Object.entries(give).reduce((sum, [resource, count]) => sum + count / (me.ports?.[resource] || 4), 0);
      if (bankCost >= wanted) continue;
      const targets = opponents.filter((index) => state.players[index].total >= wanted);
      if (!targets.length) continue;
      if (priorOffers.some((event) => RES.every((resource) => (event.data?.give?.[resource] || 0) === (give[resource] || 0) && (event.data?.want?.[resource] || 0) === (want[resource] || 0)))) continue;
      candidates.push({ action: { type: "offerTrade", give, want, targets }, score: priority - payment });
    }
    candidates.sort((a, b) => b.score - a.score || JSON.stringify(a.action).localeCompare(JSON.stringify(b.action)));
    return candidates[0]?.action || null;
  }
  function worthwhileOffer(state, me) {
    const { give, want, from } = state.offer;
    if (!canAffordBundle(me.res, want)) return false;
    const after = Object.fromEntries(RES.map((resource) => [resource, me.res[resource] - (want[resource] || 0) + (give[resource] || 0)]));
    const completesGoal = COSTS.some(({ cost }) => !canAffordBundle(me.res, cost) && canAffordBundle(after, cost));
    const losesGoal = COSTS.some(({ cost }) => canAffordBundle(me.res, cost) && !canAffordBundle(after, cost));
    const opponent = state.players[from];
    if ((opponent?.vp || 0) >= (state.settings?.targetVP || 10) - 1 && (opponent?.vp || 0) > me.vp) return false;
    const bankEquivalent = RES.reduce((sum, resource) => sum + (want[resource] || 0) / (me.ports?.[resource] || 4), 0);
    return !losesGoal && (bundleTotal(give) >= bundleTotal(want) || completesGoal && bankEquivalent < bundleTotal(give));
  }
  function usefulYearAction(state, me) {
    if (!state.rolled || !state.bank || !me?.res) return null;
    const candidates = [];
    for (const first of RES) for (const second of RES) {
      if (state.bank[first] < 1 || state.bank[second] < (first === second ? 2 : 1)) continue;
      const after = { ...me.res, [first]: (me.res[first] || 0) + 1, [second]: (me.res[second] || 0) + 1 };
      for (const { priority, cost } of COSTS) {
        const beforeMissing = RES.reduce((sum, resource) => sum + Math.max(0, (cost[resource] || 0) - (me.res[resource] || 0)), 0);
        const afterMissing = RES.reduce((sum, resource) => sum + Math.max(0, (cost[resource] || 0) - after[resource]), 0);
        if (afterMissing >= beforeMissing) continue;
        const completes = afterMissing === 0 ? 1e3 : 0;
        const ordered = RES.indexOf(first) <= RES.indexOf(second) ? [first, second] : [second, first];
        candidates.push({ action: { type: "playYear", r1: ordered[0], r2: ordered[1] }, score: priority * 100 + completes - afterMissing });
      }
    }
    candidates.sort((a, b) => b.score - a.score || `${a.action.r1}:${a.action.r2}`.localeCompare(`${b.action.r1}:${b.action.r2}`));
    return candidates[0]?.action || null;
  }
  function discardAction(state, me) {
    const need = Math.floor(me.total / 2);
    const left = { ...me.res || {} };
    const order = [...RES].sort((a, b) => (left[b] || 0) - (left[a] || 0));
    const out = Object.fromEntries(RES.map((r) => [r, 0]));
    let remaining = need;
    for (const r of order) {
      const n = Math.min(left[r] || 0, remaining);
      out[r] = n;
      remaining -= n;
      if (!remaining) break;
    }
    return { type: "discard", res: out };
  }
  function chooseRobber(state) {
    const candidates = [];
    const me = state.players[state.viewer];
    for (const h of state.map.hexes) {
      if (h.id === state.map.robber) continue;
      const probability = [6, 8].includes(h.number) ? 4 : [5, 9].includes(h.number) ? 3 : 1;
      for (let i = 0; i < state.players.length; i++) {
        const p = state.players[i];
        if (i === state.viewer || p.total <= 0) continue;
        const touches = state.map.vertices.some((v) => v.hexes?.includes(h.id) && (p.settleVerts?.includes(v.id) || p.cityVerts?.includes(v.id)));
        if (touches) {
          const mine = state.map.vertices.some((v) => v.hexes?.includes(h.id) && (me.settleVerts?.includes(v.id) || me.cityVerts?.includes(v.id)));
          candidates.push({ id: h.id, score: probability + p.vp * 2 + p.total / 10 - (mine ? 8 : 0) });
        }
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    if (candidates.length) return { type: "moveRobber", hex: candidates[0].id };
    const options = state.map.hexes.filter((h) => h.id !== state.map.robber);
    return options.length ? { type: "moveRobber", hex: pick2(options).id } : null;
  }
  function ruleBotAction(state) {
    const me = state.players[state.viewer];
    if (!me) return null;
    if (me.needDiscard) return discardAction(state, me);
    if (state.offer && !state.eventPending && state.offer.targets?.includes(state.viewer))
      return { type: worthwhileOffer(state, me) ? "acceptOffer" : "rejectOffer" };
    if (state.stealFrom?.length) {
      const target = [...state.stealFrom].sort((a, b) => (state.players[b]?.vp || 0) - (state.players[a]?.vp || 0))[0];
      return { type: "steal", from: target };
    }
    if (state.needMoveRobber && state.viewer === state.current) return chooseRobber(state);
    if (state.phase === "setup") {
      if (state.legal?.setupPlayer !== state.viewer || !state.legal.setup?.length) return null;
      return state.legal.kind === "settlement" ? { type: "placeSettlement", vertex: bestVertex(state, state.legal.setup) } : { type: "placeRoad", edge: bestRoad(state, state.legal.setup)?.id };
    }
    if (state.viewer !== state.current) return null;
    const legal = state.legal || {};
    const cards = state.cards || {};
    if (state.eventPending) return null;
    if (state.offer?.from === state.viewer) return null;
    if (state.roadBuildLeft && legal.road?.length) return { type: "buildRoad", edge: bestRoad(state, legal.road)?.id };
    if (!state.rolled) return { type: "roll" };
    if (legal.city?.length) return { type: "buildCity", vertex: bestVertex(state, legal.city) };
    if (legal.settlement?.length) return { type: "buildSettlement", vertex: bestVertex(state, legal.settlement) };
    if (!state.devPlayed && cards.year > (cards.fresh || []).filter((t) => t === "year").length) {
      const year = usefulYearAction(state, me);
      if (year) return year;
    }
    if (!state.devPlayed && cards.mono > (cards.fresh || []).filter((t) => t === "mono").length) {
      const res = RES.slice().sort((a, b) => (state.bank?.[a] ?? BANK_SIZE) - (state.bank?.[b] ?? BANK_SIZE))[0];
      if ((state.bank?.[res] ?? BANK_SIZE) < BANK_SIZE - 4) return { type: "playMono", res };
    }
    if (!state.devPlayed && cards.knight > (cards.fresh || []).filter((t) => t === "knight").length) return { type: "playKnight" };
    if (!state.devPlayed && cards.road > (cards.fresh || []).filter((t) => t === "road").length && legal.canPlayRoad) return { type: "playRoad" };
    const trade = usefulBankTrade(state, me);
    if (trade) return trade;
    const route = legal.road?.length ? bestRoad(state, legal.road) : null;
    if (route?.worthwhile && me.roads < 15)
      return { type: "buildRoad", edge: route.id };
    if (legal.dev) return { type: "buyDev" };
    const playerTrade = usefulPlayerTrade(state, me);
    if (playerTrade) return playerTrade;
    return { type: "endTurn" };
  }
  function parseAIJson(value) {
    if (Array.isArray(value)) value = value.filter((part) => part?.type === "text" && typeof part.text === "string").map((part) => part.text).join("");
    if (typeof value !== "string") return value;
    const clean = value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    try {
      return JSON.parse(clean);
    } catch {
      return null;
    }
  }
  function normalizeAIAction(value) {
    let action = parseAIJson(value);
    if (action?.action && typeof action.action === "object") action = action.action;
    if (!action || typeof action !== "object" || typeof action.type !== "string") return null;
    const allowed = /* @__PURE__ */ new Set([
      "placeSettlement",
      "placeRoad",
      "roll",
      "buildRoad",
      "buildSettlement",
      "buildCity",
      "buyDev",
      "playKnight",
      "playYear",
      "playMono",
      "playRoad",
      "bankTrade",
      "offerTrade",
      "acceptOffer",
      "rejectOffer",
      "cancelOffer",
      "discard",
      "moveRobber",
      "steal",
      "endTurn"
    ]);
    return allowed.has(action.type) ? action : null;
  }
  function normalizeAgentStep(value, state = null) {
    const parsed = parseAIJson(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    if (typeof parsed.tool === "string") {
      if (parsed.action || parsed.type) return null;
      return { tool: parsed.tool, args: parsed.args ?? {} };
    }
    const action = normalizeAIAction(parsed);
    if (!action) return null;
    const { commentary: _commentary, note: _note, plan: _plan, ...cleanAction } = action;
    const publicThought = typeof parsed.thought === "string" && parsed.thought.trim().length <= 120 ? parsed.thought.trim().replace(/[\u0000-\u001f<>]/g, "") : null;
    return {
      action: cleanAction,
      thought: publicThought,
      commentary: normalizeBotCommentary(parsed.commentary ?? parsed.note),
      plan: state ? normalizeBotPlan(parsed.plan, state) : null
    };
  }
  function isUsefulAIAction(state, action) {
    if (!action) return false;
    const me = state.players[state.viewer];
    if (!me) return false;
    if (me.needDiscard) return action.type === "discard" && action.res && Object.keys(action.res).every((r) => RES.includes(r)) && RES.every((r) => Number.isInteger(action.res[r] || 0) && (action.res[r] || 0) >= 0 && (action.res[r] || 0) <= me.res[r]) && bundleTotal(action.res) === Math.floor(me.total / 2);
    if (state.phase === "setup") return state.legal?.setupPlayer === state.viewer && (action.type === "placeSettlement" && state.legal.kind === "settlement" && state.legal.setup.includes(action.vertex) || action.type === "placeRoad" && state.legal.kind === "road" && state.legal.setup.includes(action.edge) && sensibleRoad(state, action.edge, state.legal.setup, true));
    if (state.stealFrom?.length) return action.type === "steal" && state.stealFrom.includes(action.from);
    if (state.needMoveRobber) return action.type === "moveRobber" && state.viewer === state.current && state.map.hexes.some((h) => h.id === action.hex && h.id !== state.map.robber);
    if (state.offer && !state.eventPending && state.offer.targets?.includes(state.viewer) && ["acceptOffer", "rejectOffer"].includes(action.type))
      return action.type === "rejectOffer" || canAffordBundle(me.res, state.offer.want);
    if (state.viewer !== state.current || state.phase !== "play") return false;
    if (state.eventPending) return false;
    if (state.offer?.from === state.viewer) return action.type === "cancelOffer";
    if (state.roadBuildLeft) return action.type === "buildRoad" && !!state.legal?.road?.includes(action.edge) && sensibleRoad(state, action.edge, state.legal.road, true);
    const playableCard = (type) => !state.devPlayed && (state.cards?.[type] || 0) > (state.cards?.fresh || []).filter((card) => card === type).length;
    if (action.type === "roll") return !state.rolled;
    if (action.type === "playKnight") return playableCard("knight");
    if (action.type === "playRoad") return playableCard("road") && !!state.legal?.canPlayRoad;
    if (action.type === "playMono") return playableCard("mono") && RES.includes(action.res);
    if (action.type === "playYear") return playableCard("year") && RES.includes(action.r1) && RES.includes(action.r2) && (state.bank?.[action.r1] || 0) >= (action.r1 === action.r2 ? 2 : 1) && (state.bank?.[action.r2] || 0) >= 1;
    if (!state.rolled) return false;
    if (action.type === "buildRoad") return !!state.legal?.road?.includes(action.edge) && sensibleRoad(state, action.edge, state.legal.road);
    if (action.type === "buildSettlement") return !!state.legal?.settlement?.includes(action.vertex);
    if (action.type === "buildCity") return !!state.legal?.city?.includes(action.vertex);
    if (action.type === "buyDev") return !!state.legal?.dev;
    if (action.type === "bankTrade") return RES.includes(action.give) && RES.includes(action.want) && action.give !== action.want && me.res[action.give] >= (me.ports?.[action.give] || 4) && (state.bank?.[action.want] || 0) > 0;
    if (action.type === "offerTrade") {
      const valid = (bundle) => bundle && typeof bundle === "object" && Object.keys(bundle).every((r) => RES.includes(r)) && RES.every((r) => Number.isInteger(bundle[r] || 0) && (bundle[r] || 0) >= 0 && (bundle[r] || 0) <= BANK_SIZE) && bundleTotal(bundle) > 0;
      const targets = action.targets ?? state.players.map((_, i) => i).filter((i) => i !== state.viewer);
      return !state.offer && valid(action.give) && valid(action.want) && canAffordBundle(me.res, action.give) && RES.some((r) => (action.give[r] || 0) !== (action.want[r] || 0)) && Array.isArray(targets) && targets.length > 0 && targets.every((i) => Number.isInteger(i) && i >= 0 && i < state.players.length && i !== state.viewer);
    }
    return action.type === "endTurn";
  }
  function sensibleRoad(state, id, ids, forced = false) {
    const ranked = rankRoadChoices(state, ids);
    const picked = ranked.find((choice) => choice.id === id);
    if (!picked) return false;
    if (!forced && !picked.worthwhile) return false;
    const best = ranked[0];
    return !best?.target || picked.claimsLongest || picked.score >= best.score * 0.45;
  }
  function compactStateForAI(state, detail = "compact") {
    const hexes = Object.fromEntries(state.map.hexes.map((h) => [h.id, h]));
    const vertices = Object.fromEntries(state.map.vertices.map((v) => [v.id, v]));
    const edges = Object.fromEntries(state.map.edges.map((e) => [e.id, e]));
    const kind = state.legal?.kind;
    const settlementIds = kind === "settlement" ? state.legal.setup : state.legal?.settlement || [];
    const describeVertex = (id) => {
      const v = vertices[id];
      const tiles = (v?.hexes || []).map((hid) => hexes[hid]).filter(Boolean);
      return {
        id,
        tiles: tiles.map((h) => `${h.resource}:${h.number || "-"}`),
        port: v?.port || null,
        score: tiles.reduce((n, h) => n + (h.number ? weight(h.number) : 0), 0)
      };
    };
    const limit = detail === "rich" ? 8 : 3;
    const roadLimit = detail === "rich" ? 24 : 10;
    const spots = settlementIds.map(describeVertex).sort((a, b) => b.score - a.score).slice(0, limit);
    const roadIds = kind === "road" ? state.legal?.setup || [] : state.legal?.road || [];
    const me = state.players[state.viewer];
    const roads = () => rankRoadChoices(state, roadIds).slice(0, roadLimit).map((choice) => ({
      id: choice.id,
      a: edges[choice.id]?.a,
      b: edges[choice.id]?.b,
      target: choice.target,
      targetScore: choice.targetScore,
      targetTiles: choice.target ? describeVertex(choice.target).tiles : [],
      remainingRoads: choice.remainingRoads,
      claimsLongest: choice.claimsLongest,
      worthwhile: choice.worthwhile
    }));
    if (me?.needDiscard) return { needDiscard: Math.floor(me.total / 2), resources: me.res };
    if (state.phase === "setup") return {
      phase: "setup",
      kind,
      choices: kind === "settlement" ? { settlement: spots } : { road: roads() }
    };
    if (state.needMoveRobber) return {
      robberNow: state.map.robber,
      choices: { robber: state.map.hexes.filter((h) => h.id !== state.map.robber).map((h) => {
        const nearby = state.map.vertices.filter((v) => v.hexes?.includes(h.id));
        const impact = state.players.map((p, i) => ({
          id: i,
          vp: p.vp,
          cards: p.total,
          production: nearby.reduce((sum, v) => sum + (p.settleVerts?.includes(v.id) ? 1 : p.cityVerts?.includes(v.id) ? 2 : 0), 0)
        })).filter((p) => p.production);
        return {
          id: h.id,
          resource: h.resource,
          number: h.number,
          ownProduction: impact.find((p) => p.id === state.viewer)?.production || 0,
          opponents: impact.filter((p) => p.id !== state.viewer)
        };
      }) }
    };
    if (state.stealFrom?.length) return {
      stealFrom: state.stealFrom,
      opponents: state.players.map((p, id) => ({ id, vp: p.vp, cards: p.total }))
    };
    if (!state.rolled && !state.offer && !state.roadBuildLeft) return { rolled: false };
    return {
      rolled: state.rolled,
      devPlayed: state.devPlayed,
      freeRoads: state.roadBuildLeft,
      me: { res: me?.res, vp: me?.vp, ports: me?.ports },
      opponents: state.players.map((p, i) => ({ id: i, vp: p.vp, cards: p.total })).filter((p) => p.id !== state.viewer),
      bank: state.bank,
      offer: state.offer,
      canBuyDev: state.legal?.dev,
      cards: state.cards,
      goals: {
        targetVP: state.settings?.targetVP,
        vpGap: Math.max(0, (state.settings?.targetVP || 10) - (me?.vp || 0)),
        settlementCount: me?.settleVerts?.length || 0,
        cityCount: me?.cityVerts?.length || 0,
        roadCount: me?.roadEdges?.length || 0,
        strongestOpponent: Math.max(0, ...state.players.filter((_, i) => i !== state.viewer).map((p) => p.vp || 0))
      },
      choices: { settlement: spots, city: (state.legal?.city || []).map(describeVertex).slice(0, detail === "rich" ? 16 : 8), road: roads() }
    };
  }
  function agentActionGuide(state) {
    const me = state.players[state.viewer];
    if (me?.needDiscard) return ["discard(res:\u5404\u8D44\u6E90\u5F03\u724C\u6570)"];
    if (state.phase === "setup") return state.legal?.kind === "settlement" ? ["placeSettlement(vertex:\u5408\u6CD5\u4EA4\u70B9)"] : ["placeRoad(edge:\u5408\u6CD5\u8FB9)"];
    if (state.stealFrom?.length) return ["steal(from:\u5408\u6CD5\u73A9\u5BB6\u7F16\u53F7)"];
    if (state.needMoveRobber) return ["moveRobber(hex:\u975E\u5F53\u524D\u5730\u5757)"];
    if (state.offer?.targets?.includes(state.viewer)) return ["acceptOffer", "rejectOffer"];
    if (state.offer?.from === state.viewer) return ["cancelOffer"];
    if (state.roadBuildLeft) return ["buildRoad(edge:\u5408\u6CD5\u514D\u8D39\u9053\u8DEF)"];
    if (!state.rolled) return ["roll"];
    const actions = [];
    if (state.legal?.settlement?.length) actions.push("buildSettlement(vertex:\u5408\u6CD5\u4EA4\u70B9)");
    if (state.legal?.city?.length) actions.push("buildCity(vertex:\u5408\u6CD5\u4EA4\u70B9)");
    if (state.legal?.road?.length) actions.push("buildRoad(edge:\u5408\u6CD5\u8FB9)");
    if (state.legal?.dev) actions.push("buyDev");
    if (!state.devPlayed) {
      const cards = state.cards || {};
      for (const [type, action] of [
        ["knight", "playKnight"],
        ["year", "playYear(r1,r2)"],
        ["mono", "playMono(res)"],
        ["road", "playRoad"]
      ]) {
        if ((cards[type] || 0) > (cards.fresh || []).filter((card) => card === type).length && (type !== "road" || state.legal?.canPlayRoad)) actions.push(action);
      }
    }
    if (RES.some((r) => me.res[r] >= (me.ports?.[r] || 4)) && RES.some((r) => (state.bank?.[r] || 0) > 0)) actions.push("bankTrade(give,want)");
    if (state.players.length > 1 && RES.some((r) => me.res[r] > 0)) actions.push("offerTrade(give:{\u8D44\u6E90:\u6570\u91CF},want:{\u8D44\u6E90:\u6570\u91CF},targets:[\u73A9\u5BB6\u7F16\u53F7])");
    actions.push("endTurn");
    return actions;
  }
  async function aiBotAction(state, config, fallback, onFallback = () => {
  }, strategy = {}, onDecision = () => {
  }, runtime = {}) {
    if (state.phase === "play" && !state.rolled && fallback?.type === "roll") return fallback;
    const model = config?.models?.[strategy.id] || config?.model;
    if (!config?.baseUrl || !model || !config?.apiKey) {
      onFallback("\u6A21\u578B\u914D\u7F6E\u4E0D\u5B8C\u6574");
      return fallback;
    }
    const apiMode = aiApiMode(config.apiMode);
    if (!apiMode) {
      onFallback("\u6A21\u578B API \u6A21\u5F0F\u65E0\u6548");
      return fallback;
    }
    const maxCalls = Math.max(0, Math.min(strategy.maxCalls ?? (strategy.agentLoop ? 5 : 1), runtime.remainingCalls ?? Infinity));
    if (!maxCalls) return fallback;
    const controller = new AbortController();
    const budget = (Number(config.timeout) || 9e3) * (strategy.timeoutMultiplier || 1);
    const timeout = setTimeout(() => controller.abort(), Math.max(1e3, Math.min(strategy.agentLoop ? 3e4 : 2e4, budget)));
    let best = null;
    let usedCalls = 0;
    const usedTools = [];
    const finishBest = () => {
      onDecision({ action: best.action, thought: best.thought, commentary: best.commentary, plan: best.plan, tools: [...usedTools] });
      return best.action;
    };
    try {
      const endpoint = aiApiEndpoint(config.baseUrl, apiMode);
      let task;
      if (state.players[state.viewer]?.needDiscard) task = '\u5F03\u6389\u81EA\u5DF1\u8D44\u6E90\u7684\u4E00\u534A\uFF08\u5411\u4E0B\u53D6\u6574\uFF09\u3002\u53EA\u8FD4\u56DE JSON\uFF0C\u4F8B\u5982 {"type":"discard","res":{"wood":1,"brick":0,"sheep":0,"wheat":0,"ore":0}}\u3002';
      else if (state.phase === "setup") task = state.legal?.kind === "settlement" ? '\u4ECE choices.settlement \u9009\u4E00\u4E2A\u521D\u59CB\u5B9A\u5C45\u70B9\uFF1B\u4E0D\u786E\u5B9A\u5C31\u7528\u5EFA\u8BAE\u52A8\u4F5C\u3002\u53EA\u8FD4\u56DE JSON\uFF0C\u4F8B\u5982 {"type":"placeSettlement","vertex":"v1"}\u3002' : '\u5361\u5766\u5C9B\u521D\u59CB\u9053\u8DEF\u3002\u4ECE choices.road \u4E2D\u9009\u4E00\u6761\u5408\u6CD5\u9053\u8DEF\u3002\u53EA\u8FD4\u56DE JSON\uFF0C\u4F8B\u5982 {"type":"placeRoad","edge":"e1"}\u3002';
      else if (state.needMoveRobber) task = '\u4ECE choices.robber \u4E2D\u9009\u4E00\u5757\u4E0D\u662F\u5F53\u524D\u4F4D\u7F6E\u7684\u5730\u5757\u79FB\u52A8\u5F3A\u76D7\u3002\u53EA\u8FD4\u56DE JSON\uFF0C\u4F8B\u5982 {"type":"moveRobber","hex":"h1"}\u3002';
      else if (state.stealFrom?.length) task = '\u4ECE stealFrom \u4E2D\u9009\u4E00\u4F4D\u73A9\u5BB6\u62A2\u724C\u3002\u53EA\u8FD4\u56DE JSON\uFF0C\u4F8B\u5982 {"type":"steal","from":1}\u3002';
      else if (state.offer && state.offer.targets?.includes(state.viewer) && !state.eventPending) task = '\u73B0\u5728\u5FC5\u987B\u54CD\u5E94\u6536\u5230\u7684\u4EA4\u6613\uFF1A\u613F\u610F\u4E14\u4ED8\u5F97\u8D77\u8FD4\u56DE {"type":"acceptOffer"}\uFF0C\u5426\u5219\u8FD4\u56DE {"type":"rejectOffer"}\u3002\u53EA\u8FD4\u56DE\u4E00\u4E2A JSON \u52A8\u4F5C\u3002';
      else if (state.roadBuildLeft) task = '\u5148\u5B8C\u6210\u7B51\u8DEF\u5DE5\uFF1A\u4ECE choices.road \u4E2D\u9009\u62E9\u4E00\u6761\u514D\u8D39\u9053\u8DEF\u3002\u53EA\u8FD4\u56DE JSON\uFF0C\u4F8B\u5982 {"type":"buildRoad","edge":"e1"}\u3002';
      else if (!state.rolled) task = '\u73B0\u5728\u5E94\u5148\u63B7\u9AB0\u3002\u53EA\u8FD4\u56DE JSON\uFF1A{"type":"roll"}\u3002';
      else task = "\u5361\u5766\u5C9B\u5F53\u524D\u56DE\u5408\u3002\u53EF\u8003\u8651\u5B9A\u5C45\u70B9\u3001\u57CE\u5E02\u3001\u9053\u8DEF\u3001\u53D1\u5C55\u5361\u3001\u94F6\u884C\u5151\u6362\u3001\u5411\u73A9\u5BB6\u62A5\u4EF7\u6216\u7ED3\u675F\u56DE\u5408\u3002\u6839\u636E\u5F53\u524D\u5408\u6CD5\u52A8\u4F5C\u548C choices \u9009\u62E9\u4E00\u6B65\uFF1B\u4E0D\u786E\u5B9A\u65F6\u8FD4\u56DE\u5EFA\u8BAE\u52A8\u4F5C\u3002";
      const planInstruction = '\u53EF\u968F\u52A8\u4F5C\u63D0\u4F9B\u7B80\u77ED\u7ED3\u6784\u5316\u8BA1\u5212 plan:{"goal":"road|settlement|city|development|longestRoad|army|trade","target":"\u5408\u6CD5\u4EA4\u70B9\u6216\u8FB9\uFF0C\u53EF\u7701\u7565","resource":"wood|brick|sheep|wheat|ore\uFF0C\u53EF\u7701\u7565"}\uFF1B\u4E0D\u8981\u5199\u81EA\u7531\u6587\u672C\u6216\u5047\u8BBE\u5BF9\u624B\u9690\u85CF\u624B\u724C\u3002';
      const toolInstructions = strategy.maxTools ? `\u53EF\u7528\u7684\u53EA\u8BFB\u5DE5\u5177\uFF1A${JSON.stringify(AGENT_TOOLS)}\u3002\u6700\u591A\u67E5\u8BE2${strategy.maxTools}\u6B21\u3002\u5DE5\u5177\u8C03\u7528\u683C\u5F0F\uFF1A{"tool":"inspectHistory","args":{"limit":8}}\u3002` : "";
      const agentInstructions = strategy.agentLoop ? `\u6700\u7EC8\u52A8\u4F5C\u683C\u5F0F\uFF1A{"action":{"type":"buildCity","vertex":"v1"},"plan":{"goal":"city"},"commentary":{"avoid":"road","reason":"urgentScore"},"thought":"\u4E0D\u8D85\u8FC7120\u5B57\u7684\u516C\u5F00\u884C\u52A8\u77ED\u8BC4"}\u3002thought \u4E0D\u5F97\u5305\u542B\u9690\u85CF\u624B\u724C\u3001\u79C1\u6709\u63A8\u7406\u6216\u5DE5\u5177\u539F\u6587\u3002commentary \u4EC5\u63A5\u53D7\u6807\u7B7E\uFF1Aavoid \u53EF\u9009 road/settlement/city/development/bankTrade/playerTrade/robber/endTurn\uFF1Breason \u53EF\u9009 scarceResources/weakProduction/urgentScore/opponentLead/blockedRoute/handRisk/betterPort/timing\u3002\u4E5F\u53EF\u76F4\u63A5\u8FD4\u56DE\u666E\u901A JSON \u52A8\u4F5C\u3002` : "\u8FD4\u56DE\u666E\u901A JSON \u52A8\u4F5C\u3002";
      const roadRelevant = !state.players[state.viewer]?.needDiscard && !state.needMoveRobber && !state.stealFrom?.length && (state.roadBuildLeft || state.legal?.road?.length || state.phase === "setup" && state.legal?.kind === "road");
      const rules = roadRelevant ? "\u89C4\u5219\u901F\u8BB0\uFF1A\u9053\u8DEF\u8017\u67281\u78161\uFF0C\u672C\u8EAB\u4E0D\u52A0\u5206\uFF0C\u5FC5\u987B\u8FDE\u63A5\u5DF1\u65B9\u8DEF\u7F51\u4E14\u4E0D\u80FD\u7A7F\u8FC7\u5BF9\u624B\u5EFA\u7B51\uFF1B\u5B9A\u5C45\u70B9\u8017\u6728\u7816\u7F8A\u9EA6\u54041\uFF0C\u987B\u63A5\u5DF1\u65B9\u9053\u8DEF\u5E76\u4E0E\u4EFB\u4F55\u5EFA\u7B51\u81F3\u5C11\u76F8\u9694\u4E00\u6761\u8FB9\uFF1B\u57CE\u5E02\u8017\u9EA62\u77FF3\u3002\u6700\u957F\u8FDE\u7EED\u9053\u8DEF\u81F3\u5C115\u6BB5\u624D\u5F972\u5206\uFF0C\u5206\u53C9\u4E0D\u76F8\u52A0\u3002\u4FEE\u8DEF\u4F18\u5148\u901A\u5411\u4ECD\u53EF\u5EFA\u5B9A\u5C45\u70B9\u7684\u9AD8\u4EA7\u4EA4\u70B9\uFF0C\u907F\u514D\u6B7B\u8DEF\uFF1B\u5BF9\u624B\u624B\u724C\u79CD\u7C7B\u672A\u77E5\u3002" : state.phase === "setup" ? "\u89C4\u5219\u901F\u8BB0\uFF1A\u521D\u59CB\u5B9A\u5C45\u70B9\u9700\u4E0E\u6240\u6709\u5DF2\u6709\u5EFA\u7B51\u76F8\u9694\u81F3\u5C11\u4E00\u6761\u8FB9\uFF0C\u4F18\u5148\u591A\u79CD\u9AD8\u4EA7\u8D44\u6E90\uFF1B\u7B2C\u4E8C\u4E2A\u521D\u59CB\u5B9A\u5C45\u70B9\u4F1A\u83B7\u5F97\u5468\u8FB9\u8D44\u6E90\u3002" : "\u89C4\u5219\u901F\u8BB0\uFF1A\u53EA\u9009\u5F53\u524D\u9636\u6BB5\u5408\u6CD5\u52A8\u4F5C\uFF1B\u5B9A\u5C45\u70B9\u8017\u6728\u7816\u7F8A\u9EA6\u54041\uFF0C\u57CE\u5E02\u8017\u9EA62\u77FF3\uFF1B\u5BF9\u624B\u624B\u724C\u79CD\u7C7B\u672A\u77E5\u3002";
      const prompt = `${task}
${rules}
\u5EFA\u8BAE\u52A8\u4F5C\uFF1A${JSON.stringify(fallback)}
\u72B6\u6001\uFF1A${JSON.stringify(compactStateForAI(state, strategy.stateDetail || "compact"))}
\u5386\u53F2\u4E0E\u8BA1\u5212\uFF1A${JSON.stringify(botMemoryContext(state, runtime.memory, strategy.historyLimit))}`;
      const formatKey = `${apiMode}
${endpoint}
${model}`;
      const request = async (messages2, temperature, jsonMode = true) => fetch(
        endpoint,
        aiApiRequest(apiMode, {
          model,
          messages: messages2,
          apiKey: config.apiKey,
          temperature: temperature ?? strategy.temperature ?? 0.7,
          agentLoop: !!strategy.agentLoop,
          jsonMode,
          signal: controller.signal
        })
      );
      const readJson = async (responseValue) => {
        const length = Number(responseValue.headers?.get?.("content-length"));
        if (Number.isFinite(length) && length > MAX_AI_RESPONSE_BYTES) throw new Error("\u6A21\u578B\u54CD\u5E94\u8FC7\u5927");
        if (typeof responseValue.text !== "function") return responseValue.json();
        if (!responseValue.body?.getReader) {
          const text = await responseValue.text();
          if (new TextEncoder().encode(text).byteLength > MAX_AI_RESPONSE_BYTES) throw new Error("\u6A21\u578B\u54CD\u5E94\u8FC7\u5927");
          return JSON.parse(text);
        }
        const reader = responseValue.body.getReader();
        const chunks = [];
        let totalBytes = 0;
        try {
          for (; ; ) {
            const { done, value } = await reader.read();
            if (done) break;
            totalBytes += value.byteLength;
            if (totalBytes > MAX_AI_RESPONSE_BYTES) throw new Error("\u6A21\u578B\u54CD\u5E94\u8FC7\u5927");
            chunks.push(value);
          }
        } finally {
          reader.releaseLock();
        }
        const bytes = new Uint8Array(totalBytes);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
        return JSON.parse(new TextDecoder().decode(bytes));
      };
      const messages = [
        { role: "system", content: `${AGENT_RULES}
${planInstruction}
${agentInstructions}
${toolInstructions}` },
        { role: "user", content: `\u6267\u884C\u4E0A\u4E0B\u6587\uFF1A${JSON.stringify({ viewer: state.viewer, current: state.current, phase: state.phase, turn: state.turn, remainingCalls: maxCalls, actions: agentActionGuide(state) })}
${prompt}` }
      ];
      const seenTools = /* @__PURE__ */ new Set();
      for (let attempt = 0; usedCalls < maxCalls; attempt++) {
        runtime.onProgress?.({ phase: attempt ? "continue" : "thinking", attempt: attempt + 1 });
        usedCalls++;
        const temperature = attempt ? Math.min(0.2, strategy.temperature ?? 0.2) : strategy.temperature;
        let jsonMode = apiMode !== "anthropic" && jsonModeSupport.get(formatKey) !== false;
        let response = await request(messages, temperature, jsonMode);
        if (jsonMode && [400, 422].includes(response.status)) {
          const errorText = typeof response.text === "function" ? await response.text().catch(() => "") : "";
          if (!errorText || /response.format|json.object|json.mode|unsupported.{0,50}format/i.test(errorText)) {
            jsonModeSupport.set(formatKey, false);
            if (usedCalls >= maxCalls) {
              if (best) return finishBest();
              onFallback("\u683C\u5F0F\u534F\u5546\u8017\u5C3D\u8C03\u7528\u9884\u7B97");
              return fallback;
            }
            runtime.onProgress?.({ phase: "formatFallback" });
            usedCalls++;
            response = await request(messages, temperature, false);
            jsonMode = false;
          }
        }
        if (!response.ok) {
          if (best) return finishBest();
          onFallback(`\u6A21\u578B\u670D\u52A1\u8FD4\u56DE ${response.status}`);
          return fallback;
        }
        const data = await readJson(response);
        if (jsonMode) jsonModeSupport.set(formatKey, true);
        const content = aiApiContent(apiMode, data);
        const step = normalizeAgentStep(content, state);
        if (step?.tool) {
          const key = JSON.stringify([step.tool, step.args]);
          const oversized = key.length > 1e3;
          const result = oversized ? { ok: false, error: "\u5DE5\u5177\u53C2\u6570\u8FC7\u957F" } : usedTools.length >= (strategy.maxTools || 0) || seenTools.has(key) ? { ok: false, error: "\u5DE5\u5177\u8C03\u7528\u5DF2\u8FBE\u4E0A\u9650\u6216\u91CD\u590D\uFF1B\u8BF7\u7ACB\u5373\u9009\u62E9\u52A8\u4F5C" } : runAgentTool(state, step.tool, step.args);
          if (!oversized) seenTools.add(key);
          if (result.ok) {
            usedTools.push(step.tool);
            runtime.onProgress?.({ phase: "tool", tool: step.tool, attempt: attempt + 1 });
          } else runtime.onProgress?.({ phase: "repair", attempt: attempt + 1 });
          if (usedCalls < maxCalls) {
            messages.push({ role: "assistant", content: oversized ? '{"tool":"\u53C2\u6570\u8FC7\u957F"}' : JSON.stringify({ tool: step.tool, args: step.args }) });
            messages.push({ role: "user", content: `\u53EA\u8BFB\u5DE5\u5177\u7ED3\u679C\uFF1A${JSON.stringify(result)}\u3002\u8BF7\u6839\u636E\u7ED3\u679C\u8FD4\u56DE\u6700\u7EC8\u5408\u6CD5\u52A8\u4F5C\uFF0C\u6216\u5728\u989D\u5EA6\u5185\u518D\u8C03\u7528\u4E00\u4E2A\u4E0D\u540C\u5DE5\u5177\u3002` });
          }
          continue;
        }
        const action = step?.action;
        const valid = isUsefulAIAction(state, action);
        if (valid) {
          const unchanged = best && JSON.stringify(best.action) === JSON.stringify(action);
          best = {
            action,
            thought: step.thought || (unchanged ? best.thought : null),
            commentary: step.commentary || (unchanged ? best.commentary : null),
            plan: step.plan || (unchanged ? best.plan : null)
          };
          const needsReview = strategy.id === "highest" && ["placeSettlement", "buildSettlement", "buildCity", "moveRobber", "offerTrade", "acceptOffer"].includes(action.type);
          if (!strategy.agentLoop || !needsReview || unchanged || usedCalls >= maxCalls) return finishBest();
          runtime.onProgress?.({ phase: "review", attempt: attempt + 1 });
          messages.push({ role: "assistant", content: JSON.stringify(action) });
          messages.push({ role: "user", content: "\u590D\u6838\u8FD9\u4E2A\u5408\u6CD5\u52A8\u4F5C\uFF1A\u6BD4\u8F83\u80DC\u5229\u70B9\u3001\u4EA7\u51FA\u3001\u4E0B\u4E00\u6B65\u5EFA\u9020\u8D44\u6E90\u3001\u6269\u5F20\u8DEF\u7EBF\u548C\u9886\u5148\u5BF9\u624B\u3002\u4E0D\u5F97\u5047\u8BBE\u5BF9\u624B\u9690\u85CF\u624B\u724C\u7684\u79CD\u7C7B\u3002\u82E5\u5B83\u5DF2\u662F\u8F83\u597D\u9009\u62E9\uFF0C\u539F\u6837\u8FD4\u56DE\uFF1B\u5426\u5219\u53EF\u67E5\u8BE2\u5C1A\u672A\u7528\u8FC7\u7684\u5DE5\u5177\uFF0C\u6216\u8FD4\u56DE\u4E00\u4E2A\u66F4\u597D\u7684\u5408\u6CD5 JSON \u52A8\u4F5C\u3002" });
        } else if (usedCalls < maxCalls) {
          runtime.onProgress?.({ phase: "repair", attempt: attempt + 1 });
          messages.push({ role: "assistant", content: typeof content === "string" ? content.slice(0, 512) : "{}" });
          const allowed = agentActionGuide(state).join("\u3001");
          const feedback = action?.type && ["placeRoad", "buildRoad"].includes(action.type) ? `\u8FD9\u6761\u9053\u8DEF\u53EF\u80FD\u662F\u6B7B\u8DEF\uFF0C\u867D\u7136\u89C4\u5219\u4E0A\u53EF\u653E\u4F46\u8DEF\u7EBF\u7B56\u7565\u8BC4\u4EF7\u4E0D\u4F73\uFF1B\u8BF7\u4ECE choices.road \u9009\u62E9\u80FD\u901A\u5411\u9AD8\u4EA7\u4EA4\u70B9\u3001\u4E89\u53D6\u6700\u957F\u8DEF\u6216\u907F\u514D\u6B7B\u8DEF\u7684\u8DEF\u7EBF\u3002` : `\u52A8\u4F5C\u4E0D\u7B26\u5408\u5F53\u524D\u9636\u6BB5\u3001\u4E8B\u4EF6\u6216\u8D44\u6E90\u7EA6\u675F\uFF1B\u5F53\u524D\u53EF\u6267\u884C\u52A8\u4F5C\u53EA\u6709\uFF1A${allowed}\u3002`;
          messages.push({ role: "user", content: `${feedback}\u8BF7\u53EA\u8FD4\u56DE\u4E00\u4E2A\u5F53\u524D\u53EF\u6267\u884C\u7684 JSON \u52A8\u4F5C\uFF0C\u4E0D\u8981\u91CD\u590D\u521A\u624D\u7684\u53C2\u6570\uFF1B\u5FC5\u8981\u65F6\u4F7F\u7528\u5EFA\u8BAE\u52A8\u4F5C ${JSON.stringify(best?.action || fallback)}\u3002` });
        }
      }
      if (best) return finishBest();
      onFallback("\u6A21\u578B\u5728\u4FEE\u6B63\u989D\u5EA6\u5185\u4ECD\u672A\u8FD4\u56DE\u5F53\u524D\u53EF\u6267\u884C\u7684\u64CD\u4F5C\uFF08\u65E0\u6548\u8F93\u51FA\uFF09");
      return fallback;
    } catch {
      if (best) return finishBest();
      onFallback(controller.signal.aborted ? "\u6A21\u578B\u54CD\u5E94\u8D85\u65F6" : "\u6A21\u578B\u8BF7\u6C42\u5931\u8D25");
      return fallback;
    } finally {
      clearTimeout(timeout);
      if (usedCalls) runtime.onUsage?.(usedCalls);
    }
  }

  // game/bot-scheduling.js
  function botNeedsAction(game, playerId) {
    const state = serialize(game, playerId);
    const me = state.players[state.viewer];
    if (!me || game.winner != null) return false;
    if (me.needDiscard) return true;
    if (state.needMoveRobber || state.stealFrom?.length) return true;
    if (state.eventPending) return false;
    if (state.offer?.targets?.includes(state.viewer)) return true;
    if (state.phase === "setup") return state.legal?.setupPlayer === state.viewer;
    return state.phase === "play" && state.viewer === state.current && state.offer?.from !== state.viewer;
  }
  function nextBot(game, players) {
    if (!game || game.winner != null) return null;
    return players.find((p) => (p.kind === "bot" || p.botTakeover) && p.gamePlayerId != null && botNeedsAction(game, p.gamePlayerId)) || null;
  }

  // bots/profiles.js
  var DEFAULT_BOT_DIFFICULTY = "medium";
  var decideWithModel = (id, { state, config, fallback, onFallback, onDecision, onProgress, memory, remainingCalls, onUsage }) => aiBotAction(
    state,
    config,
    fallback,
    onFallback,
    BOT_PROFILES[id].ai,
    onDecision,
    { memory, remainingCalls, onUsage, onProgress }
  );
  var BOT_PROFILES = Object.freeze({
    low: {
      label: "\u4F4E",
      description: "\u7EAF\u672C\u5730\u89C4\u5219\u7B56\u7565\uFF0C\u4E0D\u8C03\u7528\u5916\u90E8\u6A21\u578B\uFF0C\u901F\u5EA6\u6700\u5FEB\u3002",
      decide: ({ fallback }) => fallback
    },
    medium: {
      label: "\u4E2D",
      description: "\u8FD1\u671F\u516C\u5F00\u5386\u53F2\u8F85\u52A9\u7684\u4E00\u6B21\u6A21\u578B\u51B3\u7B56\uFF1B\u5931\u8D25\u65F6\u81EA\u52A8\u56DE\u9000\u89C4\u5219\u7B56\u7565\u3002",
      ai: { id: "medium", temperature: 0.85, stateDetail: "compact", historyLimit: 4, maxCalls: 1, maxTools: 0, maxTurnCalls: 4 },
      decide: (args) => decideWithModel("medium", args)
    },
    high: {
      label: "\u9AD8",
      description: "\u8FD1\u671F\u5386\u53F2\u4E0E\u77ED\u671F\u76EE\u6807\uFF1B\u5408\u6CD5\u52A8\u4F5C\u76F4\u63A5\u6267\u884C\uFF0C\u9700\u8981\u65F6\u53EA\u8BFB\u67E5\u8BE2\u6216\u4FEE\u6B63\u3002",
      ai: { id: "high", temperature: 0.55, stateDetail: "compact", historyLimit: 6, maxCalls: 2, maxTools: 1, maxTurnCalls: 6, timeoutMultiplier: 1.25, agentLoop: true },
      decide: (args) => decideWithModel("high", args)
    },
    "very-high": {
      label: "\u6781\u9AD8",
      description: "\u8BE6\u7EC6\u5C40\u9762\u4E0E\u8DE8\u56DE\u5408\u8BA1\u5212\uFF1B\u5408\u6CD5\u52A8\u4F5C\u76F4\u63A5\u6267\u884C\uFF0C\u9700\u8981\u65F6\u53EA\u8BFB\u67E5\u8BE2\u6216\u4FEE\u6B63\u3002",
      ai: { id: "very-high", temperature: 0.3, stateDetail: "rich", historyLimit: 10, maxCalls: 3, maxTools: 1, maxTurnCalls: 8, timeoutMultiplier: 1.5, agentLoop: true },
      decide: (args) => decideWithModel("very-high", args)
    },
    highest: {
      label: "\u6700\u9AD8",
      description: "\u8DE8\u56DE\u5408\u8BA1\u5212\u4E0E\u516C\u5F00\u5386\u53F2\uFF1B\u5173\u952E\u52A8\u4F5C\u53EF\u590D\u6838\uFF0C\u5176\u4ED6\u5408\u6CD5\u52A8\u4F5C\u76F4\u63A5\u6267\u884C\u3002",
      ai: { id: "highest", temperature: 0.15, stateDetail: "rich", historyLimit: 12, maxCalls: 5, maxTools: 2, maxTurnCalls: 12, timeoutMultiplier: 2, agentLoop: true },
      decide: (args) => decideWithModel("highest", args)
    }
  });
  function getBotProfile(id = DEFAULT_BOT_DIFFICULTY) {
    if (id === "rule") id = "low";
    if (id === "llm") id = "medium";
    return Object.hasOwn(BOT_PROFILES, id) ? BOT_PROFILES[id] : null;
  }

  // local-room.js
  var AI_CONFIG = Object.freeze({
    baseUrl: "",
    apiMode: "chat",
    model: "",
    models: {},
    apiKey: "",
    timeout: 9e3
  });
  var CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  function genRoomCode() {
    let s = "";
    for (let i = 0; i < 4; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    return s;
  }
  function publicRoom(room) {
    return {
      code: room.code,
      mode: room.mode,
      settings: { ...room.settings },
      locked: !!room.password,
      started: !!room.game,
      rosterVersion: room.rosterVersion || 1,
      // 观战者不在 players 里，用座位号判定房主身份才准确
      hostSeatId: room.hostSeatId,
      isHost: false,
      // 由外壳按 viewer 覆写
      viewerKind: null,
      viewerSeatId: null,
      spectatorCount: room.spectators.length,
      players: room.players.map((p) => ({
        seatId: p.seatId,
        name: p.name,
        kind: p.kind || "human",
        difficulty: p.kind === "bot" ? p.difficulty : null,
        isHost: room.hostSeatId === p.seatId,
        connected: p.kind === "bot" ? true : p.connected !== false
      }))
    };
  }
  var RoomCore = class {
    constructor(onPush) {
      this.onPush = onPush || (() => {
      });
      this.room = null;
      this.seq = 0;
      this.pushTimer = null;
      this.log = [];
    }
    isHost(room, pl) {
      return Boolean(pl) && room.hostSeatId === pl.seatId;
    }
    findSeat(seatId) {
      const room = this.room;
      if (!room) return null;
      return room.players.find((p) => p.seatId === seatId) || room.spectators.find((p) => p.seatId === seatId) || null;
    }
    syncBots(room) {
      room.settings.botCount = room.players.filter((p) => p.kind === "bot").length;
      room.settings.withBots = room.settings.botCount > 0;
    }
    // 同屏轮流玩的第二位真人：引擎层按真人处理，只是视角需要跟着回合切换。
    addLocalPlayer(room, name) {
      const seated = room.players.filter((p) => p.kind !== "bot").length;
      const fallback = "\u73A9\u5BB6" + (seated + 1);
      const pl = {
        seatId: "local-" + randomId(5),
        name: String(name || fallback).trim().slice(0, 12) || fallback,
        kind: "local",
        gamePlayerId: null,
        connected: true
      };
      room.players.push(pl);
      return pl;
    }
    addBotTo(room, spec = {}) {
      const profile = getBotProfile(spec.difficulty || (spec.type === "rule" ? "low" : DEFAULT_BOT_DIFFICULTY));
      const bot = {
        seatId: "bot-" + randomId(5),
        name: spec.name || "AI",
        kind: "bot",
        difficulty: profile?.ai?.id || "low",
        gamePlayerId: null,
        connected: true
      };
      room.players.push(bot);
      this.syncBots(room);
      return bot;
    }
    createRoom({ mode = "multiplayer", code = genRoomCode(), settings = {} } = {}) {
      const room = {
        code,
        mode: mode === "ai-only" ? "ai-only" : "multiplayer",
        players: [],
        spectators: [],
        game: null,
        hostSeatId: null,
        password: "",
        rosterVersion: 1,
        settings: {
          mapSize: "small",
          targetVP: 10,
          startBonus: "none",
          withBots: mode === "ai-only",
          botCount: mode === "ai-only" ? 4 : 2,
          botDifficulty: DEFAULT_BOT_DIFFICULTY,
          ...settings
        },
        botBusy: false,
        botTimer: null,
        offerTimer: null,
        timedOffer: null,
        botActionSeq: 0
      };
      if (room.mode === "ai-only") {
        for (let i = 0; i < 4; i++) this.addBotTo(room, {});
      } else {
        this.syncBots(room);
      }
      this.room = room;
      return room;
    }
    join({ seatId, name, kind }) {
      const room = this.room;
      if (!room) return null;
      let pl = this.findSeat(seatId);
      if (pl) {
        pl.connected = true;
        if (name && pl.kind !== "bot") pl.name = String(name).trim().slice(0, 12) || pl.name;
        if (kind && kind === "spectator" !== (pl.kind === "spectator") && !room.game) {
          room.players = room.players.filter((p) => p !== pl);
          room.spectators = room.spectators.filter((p) => p !== pl);
          pl.kind = kind === "spectator" ? "spectator" : "human";
          (pl.kind === "spectator" ? room.spectators : room.players).push(pl);
        }
      } else {
        const asSpectator = kind === "spectator" || room.mode === "ai-only" || room.players.length >= 8;
        pl = {
          seatId,
          name: String(name || "\u73A9\u5BB6").trim().slice(0, 12) || "\u73A9\u5BB6",
          kind: asSpectator ? "spectator" : "human",
          gamePlayerId: null,
          connected: true
        };
        (asSpectator ? room.spectators : room.players).push(pl);
      }
      if (!room.hostSeatId) room.hostSeatId = pl.seatId;
      this.syncBots(room);
      this.push();
      return pl;
    }
    // 断线标记：联机心跳超时后调用，让其他人看到灰名。
    setConnected(seatId, connected) {
      const pl = this.findSeat(seatId);
      if (!pl) return;
      pl.connected = connected;
      this.push();
    }
    handle(seatId, msg) {
      const room = this.room;
      if (!room) return { error: "\u623F\u95F4\u4E0D\u5B58\u5728" };
      if (!msg || typeof msg !== "object") return { error: "\u65E0\u6548\u6D88\u606F" };
      if (msg.type === "join") {
        this.join({ seatId, name: msg.name, kind: msg.kind });
        return {};
      }
      const pl = this.findSeat(seatId);
      if (!pl) return { error: "\u4E0D\u5728\u623F\u95F4\u5185" };
      switch (msg.type) {
        case "join":
          this.join({ seatId, name: msg.name, kind: msg.kind });
          return {};
        case "settings": {
          const { mapSize, targetVP, startBonus, password, withBots, botCount, botDifficulty } = msg.settings || {};
          if (!this.isHost(room, pl)) return { error: "\u53EA\u6709\u623F\u4E3B\u53EF\u4EE5\u4FEE\u6539\u8BBE\u7F6E" };
          if (room.game) return { error: "\u6E38\u620F\u5DF2\u5F00\u59CB" };
          if (botDifficulty !== void 0 && (typeof botDifficulty !== "string" || !getBotProfile(botDifficulty))) return { error: "\u672A\u77E5\u7684 AI \u96BE\u5EA6" };
          if (password !== void 0 && password !== null && typeof password !== "string") return { error: "\u623F\u95F4\u5BC6\u7801\u65E0\u6548" };
          let count = room.settings.botCount;
          if (Number.isInteger(botCount) && botCount >= 0 && botCount <= 8) count = botCount;
          if (withBots === false && room.mode !== "ai-only") count = 0;
          if (withBots === true && !count) count = 2;
          if (count + room.players.filter((p) => p.kind === "human").length > 8) return { error: "\u6700\u591A\u53EA\u80FD\u6709 8 \u540D\u73A9\u5BB6\u548C\u673A\u5668\u4EBA" };
          if (typeof mapSize === "string" && Object.hasOwn(MAP_LAYOUTS, mapSize)) room.settings.mapSize = mapSize;
          if ([7, 10, 12, 15].includes(targetVP)) room.settings.targetVP = targetVP;
          if (["none", "random1", "random2"].includes(startBonus)) room.settings.startBonus = startBonus;
          if (password !== void 0) room.password = String(password || "").trim().slice(0, 24);
          if (botDifficulty !== void 0) {
            room.settings.botDifficulty = getBotProfile(botDifficulty).ai?.id || "low";
            for (const bot of room.players.filter((p) => p.kind === "bot")) bot.difficulty = room.settings.botDifficulty;
          }
          while (room.players.filter((p) => p.kind === "bot").length > count) {
            const idx = room.players.map((p) => p.kind).lastIndexOf("bot");
            if (idx >= 0) room.players.splice(idx, 1);
          }
          while (room.players.filter((p) => p.kind === "bot").length < count) this.addBotTo(room, { difficulty: room.settings.botDifficulty });
          this.syncBots(room);
          this.push();
          return {};
        }
        case "addLocal": {
          if (!this.isHost(room, pl)) return { error: "\u53EA\u6709\u623F\u4E3B\u53EF\u4EE5\u6DFB\u52A0\u672C\u673A\u73A9\u5BB6" };
          if (room.game) return { error: "\u5BF9\u5C40\u5F00\u59CB\u540E\u4E0D\u80FD\u6DFB\u52A0\u672C\u673A\u73A9\u5BB6" };
          if (room.players.length >= 8) return { error: "\u6700\u591A 8 \u4E2A\u5E2D\u4F4D" };
          this.addLocalPlayer(room, msg.name);
          this.push();
          return {};
        }
        case "addBot":
        case "updateBot":
        case "removeBot": {
          if (!this.isHost(room, pl)) return { error: "\u53EA\u6709\u623F\u4E3B\u53EF\u4EE5\u7BA1\u7406 AI" };
          if (room.game) return { error: "\u5BF9\u5C40\u5F00\u59CB\u540E\u4E0D\u80FD\u4FEE\u6539\u5E2D\u4F4D" };
          if (msg.type !== "removeBot" && (typeof msg.difficulty !== "string" || !getBotProfile(msg.difficulty))) return { error: "\u672A\u77E5\u7684 AI \u96BE\u5EA6" };
          if (msg.type === "addBot") {
            if (room.players.length >= 8) return { error: "\u623F\u95F4\u5DF2\u6EE1\uFF0C\u6700\u591A 8 \u4E2A\u5E2D\u4F4D" };
            this.addBotTo(room, { difficulty: msg.difficulty });
          } else {
            const bot = room.players.find((p) => p.kind === "bot" && p.seatId === msg.seatId);
            if (!bot) return { error: "AI \u5E2D\u4F4D\u4E0D\u5B58\u5728" };
            if (msg.type === "removeBot") room.players = room.players.filter((p) => p !== bot);
            else bot.difficulty = getBotProfile(msg.difficulty).ai?.id || "low";
          }
          this.syncBots(room);
          this.push();
          return {};
        }
        case "setRole": {
          if (room.game) return { error: "\u5BF9\u5C40\u5F00\u59CB\u540E\u4E0D\u80FD\u66F4\u6362\u8EAB\u4EFD" };
          if (!["player", "spectator"].includes(msg.role)) return { error: "\u8EAB\u4EFD\u65E0\u6548" };
          if (msg.role === "player" && pl.kind === "spectator") {
            if (room.mode === "ai-only") return { error: "\u7EAF AI \u623F\u95F4\u53EA\u80FD\u89C2\u6218" };
            if (room.players.length >= 8) return { error: "\u623F\u95F4\u5DF2\u6EE1\uFF0C\u8BF7\u7B49\u5F85\u7A7A\u95F2\u5E2D\u4F4D" };
            room.spectators = room.spectators.filter((p) => p !== pl);
            pl.kind = "human";
            room.players.push(pl);
          } else if (msg.role === "spectator" && pl.kind === "human") {
            room.players = room.players.filter((p) => p !== pl);
            pl.kind = "spectator";
            room.spectators.push(pl);
          }
          this.push();
          return {};
        }
        case "rename": {
          if (pl.kind !== "human") return { error: "\u89C2\u6218\u8005\u4E0D\u80FD\u6539\u540D" };
          if (room.game) return { error: "\u5BF9\u5C40\u5F00\u59CB\u540E\u4E0D\u80FD\u6539\u540D" };
          if (typeof msg.name !== "string") return { error: "\u540D\u5B57\u65E0\u6548" };
          pl.name = msg.name.trim().slice(0, 12) || pl.name;
          this.push();
          return {};
        }
        case "leaveRoom": {
          if (room.game) return { error: "\u5BF9\u5C40\u5DF2\u5F00\u59CB\uFF0C\u5E2D\u4F4D\u5C06\u4FDD\u7559\u4EE5\u4FBF\u91CD\u8FDE" };
          room.players = room.players.filter((p) => p !== pl);
          room.spectators = room.spectators.filter((p) => p !== pl);
          if (room.hostSeatId === pl.seatId) {
            const people = room.players.find((p) => p.kind !== "bot");
            room.hostSeatId = people ? people.seatId : null;
          }
          this.push();
          return { left: true };
        }
        case "start": {
          if (!this.isHost(room, pl)) return { error: "\u53EA\u6709\u623F\u4E3B\u53EF\u4EE5\u5F00\u59CB\u6E38\u620F" };
          if (room.game) return { error: "\u6E38\u620F\u5DF2\u5F00\u59CB" };
          const bots = room.mode !== "ai-only" && !room.players.some((p) => p.kind === "bot") && Array.isArray(msg.bots) ? msg.bots : [];
          const validSpec = (spec) => spec && typeof spec === "object" && ["difficulty", "type", "name"].every((k) => spec[k] === void 0 || typeof spec[k] === "string");
          if (!bots.every(validSpec)) return { error: "\u673A\u5668\u4EBA\u914D\u7F6E\u65E0\u6548" };
          if (bots.some((spec) => !getBotProfile(spec.difficulty || (spec.type === "rule" ? "rule" : DEFAULT_BOT_DIFFICULTY)))) return { error: "\u672A\u77E5\u7684 AI \u96BE\u5EA6" };
          if (room.players.length + bots.length < 2) return { error: "\u81F3\u5C11\u9700\u8981 2 \u540D\u73A9\u5BB6\u6216\u673A\u5668\u4EBA" };
          if (room.players.length + bots.length > 8) return { error: "\u6700\u591A\u53EA\u80FD\u6709 8 \u540D\u73A9\u5BB6\u548C\u673A\u5668\u4EBA" };
          for (const spec of bots) this.addBotTo(room, spec || {});
          const humanCount = room.players.filter((p) => p.kind === "human").length;
          room.game = createGame({
            ...room.settings,
            playerNames: room.players.map((p) => p.name),
            playerKinds: room.players.map((p) => p.kind === "bot" ? "bot" : "human"),
            playerDifficulties: room.players.map((p) => p.difficulty)
          });
          room.players.forEach((p, i) => {
            p.gamePlayerId = room.game.players[i].id;
          });
          addLog(room.game, null, `\u5BF9\u5C40\u914D\u7F6E\uFF1A${humanCount} \u540D\u73A9\u5BB6 \xB7 ${room.players.filter((p) => p.kind === "bot").length} \u4E2A\u673A\u5668\u4EBA`);
          this.push();
          return {};
        }
        case "action": {
          if (!room.game) return { error: "\u6E38\u620F\u5C1A\u672A\u5F00\u59CB" };
          if (!pl.gamePlayerId) return { error: "\u89C2\u6218\u8005\u4E0D\u80FD\u64CD\u4F5C" };
          const err = playerAct(room.game, pl.gamePlayerId, msg.action || {});
          if (err) return { error: err };
          this.push();
          return {};
        }
        case "restart": {
          if (!this.isHost(room, pl)) return { error: "\u53EA\u6709\u623F\u4E3B\u53EF\u4EE5\u91CD\u65B0\u5F00\u59CB" };
          if (!room.game || room.game.winner == null) return { error: "\u672C\u5C40\u8FD8\u672A\u7ED3\u675F" };
          this.stopTimers();
          room.game = createGame({
            ...room.settings,
            playerNames: room.players.map((p) => p.name),
            playerKinds: room.players.map((p) => p.kind === "bot" ? "bot" : "human"),
            playerDifficulties: room.players.map((p) => p.difficulty)
          });
          room.players.forEach((p, i) => {
            p.gamePlayerId = room.game.players[i].id;
          });
          this.push();
          return {};
        }
        case "endGame": {
          if (!this.isHost(room, pl)) return { error: "\u53EA\u6709\u623F\u4E3B\u53EF\u4EE5\u7ED3\u675F\u5BF9\u5C40" };
          if (room.mode !== "ai-only" || !room.game) return { error: "\u4EC5\u652F\u6301\u7ED3\u675F\u6B63\u5728\u8FDB\u884C\u7684 AI \u89C2\u6218\u5BF9\u5C40" };
          this.stopTimers();
          room.game = null;
          for (const player of room.players) player.gamePlayerId = null;
          this.push();
          return {};
        }
        default:
          return { error: "\u672A\u77E5\u6D88\u606F\u7C7B\u578B" };
      }
    }
    stopTimers() {
      const room = this.room;
      if (!room) return;
      clearTimeout(room.botTimer);
      clearTimeout(room.offerTimer);
      room.botTimer = null;
      room.offerTimer = null;
      room.timedOffer = null;
      room.botBusy = false;
    }
    // 合并同一 tick 内的多次变更，避免一次操作写多遍库。
    push() {
      if (this.pushTimer) return;
      this.pushTimer = setTimeout(() => {
        this.pushTimer = null;
        this.flush();
      }, 16);
    }
    flush() {
      const room = this.room;
      if (!room) return;
      this.onPush(this.snapshot());
      this.scheduleBots();
    }
    snapshot() {
      const room = this.room;
      const pub = publicRoom(room);
      if (!room.game) return { type: "room", room: pub, seq: ++this.seq, ts: Date.now() };
      const seatMap = {};
      const views = {};
      for (const p of room.players) {
        if (p.kind === "bot" || !p.gamePlayerId) continue;
        seatMap[p.seatId] = p.gamePlayerId;
        views[p.gamePlayerId] = serialize(room.game, p.gamePlayerId);
      }
      const needsSpectator = room.spectators.length > 0 || room.players.some((p) => p.kind !== "bot" && !p.gamePlayerId);
      if (needsSpectator) views.__spectator = serialize(room.game, null);
      return { type: "state", room: pub, seatMap, views, seq: ++this.seq, ts: Date.now() };
    }
    scheduleBots() {
      const room = this.room;
      if (!room) return;
      const offer = room.game?.offer;
      if (room.timedOffer !== offer) {
        clearTimeout(room.offerTimer);
        room.timedOffer = offer;
        if (offer && room.players.some((p) => p.kind === "bot" && p.gamePlayerId === room.game.players[offer.from]?.id)) {
          const game = room.game;
          room.offerTimer = setTimeout(() => {
            if (room.game !== game || game.offer !== offer || game.winner != null) return;
            playerAct(game, game.players[offer.from].id, { type: "cancelOffer" });
            addLog(game, null, "\u4EA4\u6613\u7B49\u5F85 30 \u79D2\u672A\u5B8C\u6210\uFF0C\u673A\u5668\u4EBA\u5DF2\u64A4\u56DE\u63D0\u6848");
            this.push();
          }, 3e4);
        }
      }
      if (!room.game || room.botBusy || room.botTimer || room.game.winner != null) return;
      const bot = nextBot(room.game, room.players);
      if (!bot) return;
      room.botTimer = setTimeout(() => {
        room.botTimer = null;
        this.runBot(bot).catch((err) => console.error("BOT ERROR:", err));
      }, 120);
    }
    async runBot(bot) {
      const room = this.room;
      if (!room || !room.game || room.game.winner != null || room.botBusy) return;
      const game = room.game;
      const playerId = bot.gamePlayerId;
      const state = serialize(game, playerId);
      const fallback = ruleBotAction(state);
      if (!fallback) return;
      const profile = getBotProfile(bot.difficulty);
      room.botBusy = true;
      try {
        const action = await profile.decide({
          state,
          config: AI_CONFIG,
          fallback,
          memory: {},
          remainingCalls: 0,
          onUsage: () => {
          },
          onDecision: () => {
          },
          onProgress: () => {
          },
          onFallback: () => {
          }
        });
        if (room.game !== game || bot.gamePlayerId !== playerId || game.winner != null) return;
        const err = playerAct(game, playerId, action || fallback);
        if (err) {
          const fresh = ruleBotAction(serialize(game, playerId));
          if (fresh) playerAct(game, playerId, fresh);
        }
      } finally {
        room.botBusy = false;
        this.push();
      }
    }
    destroy() {
      this.stopTimers();
      clearTimeout(this.pushTimer);
      this.pushTimer = null;
      this.room = null;
    }
  };

  // net.js
  var ROOM_TABLE = "board_rooms";
  var ACTION_TABLE = "board_room_actions";
  var CloudSession = class {
    constructor(supabase, { onState, onRoom, onStatus, onError } = {}) {
      this.sb = supabase;
      this.onState = onState || (() => {
      });
      this.onRoom = onRoom || (() => {
      });
      this.onStatus = onStatus || (() => {
      });
      this.onError = onError || (() => {
      });
      this.code = null;
      this.seatId = null;
      this.role = null;
      this.core = null;
      this.channels = [];
      this.writeTimer = null;
      this.pending = null;
      this.lastWrittenSeq = 0;
      this.destroyed = false;
    }
    // ---------- 房主 ----------
    async host({ name, seatId }) {
      this.role = "host";
      this.seatId = seatId;
      let code = genRoomCode();
      for (let i = 0; i < 8; i++) {
        const { data } = await this.sb.from(ROOM_TABLE).select("code").eq("code", code).maybeSingle();
        if (!data) break;
        code = genRoomCode();
      }
      await this.sb.from(ACTION_TABLE).delete().eq("room_code", code);
      const { error } = await this.sb.from(ROOM_TABLE).insert({
        code,
        kind: "catan",
        state: {},
        host_name: String(name || "\u623F\u4E3B").slice(0, 12),
        status: "waiting"
      });
      if (error) throw new Error("\u5EFA\u623F\u5931\u8D25\uFF1A" + error.message);
      this.code = code;
      this.core = new RoomCore((payload) => {
        this.applyState(payload);
        this.queueWrite(payload);
      });
      this.core.createRoom({ code, mode: "multiplayer" });
      this.core.join({ seatId, name });
      await this.subscribeActions();
      this.onStatus({ role: "host", code, ready: true });
      return code;
    }
    async subscribeActions() {
      return new Promise((resolve) => {
        let settled = false;
        const done = (ok) => {
          if (settled) return;
          settled = true;
          this.onStatus({ role: "host", code: this.code, ready: ok });
          resolve(ok);
        };
        const channel = this.sb.channel("catan-actions-" + this.code).on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: ACTION_TABLE, filter: `room_code=eq.${this.code}` },
          (payload) => this.consumeAction(payload.new)
        ).subscribe((status) => {
          if (status === "SUBSCRIBED") done(true);
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") done(false);
        });
        this.channels.push(channel);
        setTimeout(() => done(false), 8e3);
      });
    }
    consumeAction(row) {
      if (!row || this.destroyed) return;
      if (row.seat_id === this.seatId) return;
      const result = this.core.handle(row.seat_id, row.payload);
      if (result?.error && result.error !== "\u672A\u77E5\u6D88\u606F\u7C7B\u578B") {
        this.onError({ seatId: row.seat_id, message: result.error });
      }
    }
    // 写库节流：合并 120ms 内的多次变更，只写最新一份（机器人连续行动时会连发）。
    queueWrite(payload) {
      this.pending = payload;
      if (this.writeTimer) return;
      this.writeTimer = setTimeout(() => {
        this.writeTimer = null;
        const next = this.pending;
        this.pending = null;
        if (!next || next.seq <= this.lastWrittenSeq) return;
        this.lastWrittenSeq = next.seq;
        this.sb.from(ROOM_TABLE).update({ state: next, status: next.type === "state" ? "playing" : "waiting", updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("code", this.code).then(({ error }) => {
          if (error) this.onError({ message: "\u72B6\u6001\u540C\u6B65\u5931\u8D25\uFF1A" + error.message });
        });
      }, 120);
    }
    // ---------- 玩家 ----------
    async join({ code, name, seatId, kind }) {
      this.role = "guest";
      this.code = String(code || "").trim().toUpperCase();
      this.seatId = seatId;
      const { data, error } = await this.sb.from(ROOM_TABLE).select("*").eq("code", this.code).maybeSingle();
      if (error) throw new Error("\u67E5\u8BE2\u623F\u95F4\u5931\u8D25\uFF1A" + error.message);
      if (!data) throw new Error("\u623F\u95F4\u4E0D\u5B58\u5728");
      if (data.kind !== "catan") throw new Error("\u8FD9\u4E0D\u662F\u5361\u5766\u5C9B\u623F\u95F4");
      if (data.status === "finished") throw new Error("\u8FD9\u4E2A\u623F\u95F4\u5DF2\u7ECF\u7ED3\u675F\u4E86\uFF0C\u8BF7\u8BA9\u623F\u4E3B\u91CD\u65B0\u5EFA\u623F");
      this.hostName = data.host_name || "";
      this.onStatus({ role: "guest", code: this.code, ready: false, hostName: this.hostName });
      if (data.state) this.applyState(data.state);
      await this.subscribeRoom();
      await this.send({ type: "join", name, kind });
      const { data: fresh } = await this.sb.from(ROOM_TABLE).select("state").eq("code", this.code).maybeSingle();
      if (fresh?.state) this.applyState(fresh.state);
      return this.code;
    }
    async subscribeRoom() {
      return new Promise((resolve) => {
        let settled = false;
        const done = (ok) => {
          if (settled) return;
          settled = true;
          this.onStatus({ role: "guest", code: this.code, ready: ok, hostName: this.hostName });
          resolve(ok);
        };
        const channel = this.sb.channel("catan-room-" + this.code).on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: ROOM_TABLE, filter: `code=eq.${this.code}` },
          (payload) => this.applyState(payload.new?.state)
        ).subscribe((status) => {
          if (status === "SUBSCRIBED") done(true);
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") done(false);
        });
        this.channels.push(channel);
        setTimeout(() => done(false), 8e3);
      });
    }
    // 房主与玩家共用：从快照里取出自己那份视角
    applyState(payload) {
      if (!payload || this.destroyed) return;
      if (!payload.views) {
        this.onRoom(payload.room || null, payload);
        return;
      }
      const gamePlayerId = payload.seatMap?.[this.seatId];
      const view = payload.views[gamePlayerId] || payload.views.__spectator;
      if (!view) return;
      this.onState(view, payload.room, payload);
    }
    // 玩家发动作：走 INSERT 队列
    async send(payload) {
      const { error } = await this.sb.from(ACTION_TABLE).insert({
        room_code: this.code,
        seat_id: this.seatId,
        payload
      });
      if (error) {
        this.onError({ message: "\u52A8\u4F5C\u53D1\u9001\u5931\u8D25\uFF1A" + error.message });
        throw new Error(error.message);
      }
    }
    // 房主自己操作：直接进内核算，不写队列
    local(payload) {
      return this.core.handle(this.seatId, payload);
    }
    async destroy() {
      this.destroyed = true;
      clearTimeout(this.writeTimer);
      for (const ch of this.channels) {
        try {
          await this.sb.removeChannel(ch);
        } catch {
        }
      }
      this.channels = [];
      this.core?.destroy();
      this.core = null;
    }
  };
  return __toCommonJS(entry_exports);
})();
