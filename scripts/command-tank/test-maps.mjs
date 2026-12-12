import assert from 'node:assert/strict';
import { createMatch, parseMap } from '../../public/tools/command-tank/core.js';

const valid = {
	v: 1, name: '校验图', w: 8, h: 8,
	rows: ['WWWWWWWW', 'W......W', 'W......W', 'W......W', 'W......W', 'W......W', 'W......W', 'WWWWWWWW'],
	spawns: [{ x: 1, y: 6, dir: 1 }, { x: 6, y: 1, dir: 3 }], crates: [],
	rules: { hp: 3, first: 0, turnLimit: 24, banned: ['FIRE'], energy: true },
};
const parse = (patch) => parseMap({ ...structuredClone(valid), ...patch });

assert.equal(parse({}).ok, true);
assert.equal(parse({ w: 8.5 }).ok, false);
assert.equal(parse({ h: 100000000 }).ok, false);
assert.ok(parse({ rows: [...valid.rows.slice(0, 3), 'W..Q...W', ...valid.rows.slice(4)] }).errors.some((e) => e.includes('第 4 行第 4 列')));
assert.ok(parse({ rows: valid.rows.slice(0, 7) }).errors.some((e) => e.includes('行数应为 8')));
assert.ok(parse({ spawns: [valid.spawns[0]] }).errors.some((e) => e.includes('恰好 2')));
assert.ok(parse({ spawns: [valid.spawns[0], { x: 2.2, y: 1 }] }).errors.some((e) => e.includes('坐标非法')));
assert.ok(parse({ crates: {} }).errors.some((e) => e.includes('crates 必须是数组')));
assert.ok(parse({ rules: { ...valid.rules, hp: '3' } }).errors.some((e) => e.includes('HP')));
assert.ok(parse({ rules: { ...valid.rules, energy: 0 } }).errors.some((e) => e.includes('energy')));
assert.ok(parse({ ...valid, rows: [] , name: 'x'.repeat(20000) }).errors.some((e) => e.includes('16 KiB')));

const state = createMatch(valid);
assert.notEqual(state.map, valid);
// 2.0 起 rules 里多了一位 cmds（这一局开放的指令表），逐字段比而不是整对象比
assert.equal(state.map.rules.hp, 3);
assert.equal(state.map.rules.turnLimit, 24);
assert.deepEqual(state.map.rules.banned, ['FIRE']);
assert.deepEqual(state.map.rules.cmds, ['FWD', 'BACK', 'TURN_L', 'TURN_R', 'FIRE', 'WAIT']);
valid.spawns[0].x = 5;
valid.rules.hp = 1;
assert.equal(state.map.spawns[0].x, 1);
assert.equal(state.map.rules.hp, 3);
assert.equal(state.tanks[0].x, 1);
console.log('地图解析回归通过');
