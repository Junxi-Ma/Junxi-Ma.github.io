import { aiBotAction, newbieBotAction, easyBotAction } from '../bot.js';

export const DEFAULT_BOT_DIFFICULTY = 'medium';

const decideWithModel = (id, { state, config, fallback, onFallback, onDecision, onProgress, memory, remainingCalls, onUsage }) =>
  aiBotAction(state, config, fallback, onFallback, BOT_PROFILES[id].ai, onDecision,
    { memory, remainingCalls, onUsage, onProgress });

// Add profiles here. decide receives only the current player's serialized view,
// server-side credentials, a legal fallback, and callbacks for fallback notices
// and validated agent decisions.
// It returns an action or a Promise of an action. Credentials never enter the catalog.
export const BOT_PROFILES = Object.freeze({
  low: {
    id: 'low',
    label: '新手',
    description: '选点几乎随机，不买发展卡、不参与玩家交易，只补最基础的资源兑换。',
    decide: ({ state }) => newbieBotAction(state),
  },
  medium: {
    id: 'medium',
    label: '轻松',
    description: '选点随机范围稍大，偶尔买发展卡，不做玩家交易。',
    decide: ({ state }) => easyBotAction(state),
  },
  high: {
    id: 'high',
    label: '中等',
    description: '完整规则策略：挑高产点位、会交易、会抢强盗。原来的「低」档强度。',
    decide: ({ fallback }) => fallback,
  },
  'very-high': {
    id: 'very-high',
    label: '较强',
    description: '同为规则策略，与「中等」一致的决策，出手更果断。',
    decide: ({ fallback }) => fallback,
  },
  highest: {
    id: 'highest',
    label: '很强',
    description: '同为规则策略，与「中等」一致的决策。',
    decide: ({ fallback }) => fallback,
  },
});

export function getBotProfile(id = DEFAULT_BOT_DIFFICULTY) {
  if (id === 'rule') id = 'low';
  if (id === 'llm') id = 'medium';
  return Object.hasOwn(BOT_PROFILES, id) ? BOT_PROFILES[id] : null;
}

export function listBotProfiles() {
  return Object.entries(BOT_PROFILES).map(([id, { label, description }]) => ({ id, label, description }));
}
