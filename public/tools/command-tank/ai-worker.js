import { chooseAiPlan } from './core.js?v=3';

self.onmessage = ({ data: { state, level, seed } }) => {
	self.postMessage(chooseAiPlan(state, 1, { level, seed }));
};
