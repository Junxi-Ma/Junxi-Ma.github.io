import { ruleBotAction } from '../bot.js';

export const DEFAULT_BOT_DIFFICULTY = 'normal';

// 难度不靠"另写一套更笨的算法"，而是把同一套规则算法的评估能力分档降级：
// pointSample 越小，选址时能看到的候选越少，越容易漏掉好位置。
const TIERS = Object.freeze({
  // 修路不能关：不修路就没有新点位，会直接死锁。入门档的弱体现在选址和卡牌。
  easy: Object.freeze({ pointSample: 3, allowTrade: true, allowPlayerTrade: false, allowDev: false, allowRoad: true }),
  normal: Object.freeze({ pointSample: 6, allowTrade: true, allowPlayerTrade: true, allowDev: true, allowRoad: true }),
  hard: Object.freeze({ pointSample: 12, allowTrade: true, allowPlayerTrade: true, allowDev: true, allowRoad: true }),
  expert: Object.freeze({ pointSample: Infinity, allowTrade: true, allowPlayerTrade: true, allowDev: true, allowRoad: true }),
});

// decide 只会拿到当前玩家可见的局面快照；返回的动作还要通过引擎校验。
export const BOT_PROFILES = Object.freeze({
  easy: {
    id: 'easy',
    label: '入门',
    description: '选址只在眼前三四处里挑，不买发展卡、不找玩家交易，扩张靠得比较慢。',
    decide: ({ state }) => ruleBotAction(state, TIERS.easy),
  },
  normal: {
    id: 'normal',
    label: '轻松',
    description: '会在较大范围里挑点位，会买发展卡与银行兑换，不主动找玩家交易。',
    decide: ({ state }) => ruleBotAction(state, TIERS.normal),
  },
  hard: {
    id: 'hard',
    label: '标准',
    description: '全局评估点位，主动修路、玩家交易与强盗干扰全开。',
    decide: ({ state }) => ruleBotAction(state, TIERS.hard),
  },
  expert: {
    id: 'expert',
    label: '困难',
    description: '与标准同一套策略，但每步都评估全部合法位置，不做采样折中。',
    decide: ({ state }) => ruleBotAction(state, TIERS.expert),
  },
});

// 兼容旧房间数据里的档位名
const ALIAS = Object.freeze({
  low: 'easy', medium: 'normal', high: 'hard', 'very-high': 'hard', highest: 'hard',
  rule: 'easy', llm: 'normal',
});

export function getBotProfile(id = DEFAULT_BOT_DIFFICULTY) {
  const key = ALIAS[id] || id;
  return Object.hasOwn(BOT_PROFILES, key) ? BOT_PROFILES[key] : null;
}

export function listBotProfiles() {
  return Object.entries(BOT_PROFILES).map(([id, { label, description }]) => ({ id, label, description }));
}
