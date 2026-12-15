import {
  blankFacelets,
  canonicalToColorFacelets,
  getColorCounts,
  getGroupFilled,
  initialFacelets,
  inspectInput,
  isUniformCube,
  toSolverFacelets,
} from './cube-input.js';
import {
  applyMoves,
  randomScramble,
  solvedFacelets,
} from './solver.js';

let pass = 0;
let fail = 0;
const ok = (condition, message) => {
  if (condition) {
    pass++;
    console.log(`  PASS  ${message}`);
  } else {
    fail++;
    console.log(`  FAIL  ${message}`);
  }
};
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

console.log('\n[1] 初始中心色与录入进度');
{
  const blank = blankFacelets();
  const initial = initialFacelets();
  const state = inspectInput(initial);
  ok(blank.length === 54 && blank.every((cell) => cell === null), '空白状态包含 54 个未填贴纸');
  ok(state.filled === 6 && !state.complete && !state.ready, '初始状态预填 6 个中心块且不可直接求解');
  ok(
    Object.values(state.counts).every((count) => count === 1),
    '六种标准中心色各预填 1 块',
  );
  ok(getGroupFilled(initial, 0) === 3 && getGroupFilled(initial, 1) === 3, '两组三面进度从 3 / 27 开始');
  ok(
    ['U', 'R', 'F', 'D', 'L', 'B'].every(
      (face, faceIndex) =>
        initial[[0, 9, 18, 27, 36, 45][faceIndex] + 4] ===
        ['W', 'R', 'G', 'Y', 'O', 'B'][faceIndex],
    ),
    '标准中心配色为 上白、右红、前绿、下黄、左橙、后蓝',
  );
  ok(
    initial.every((color, index) => index % 9 === 4 || color === null),
    '除中心块外其余 48 块保持未填',
  );
}

console.log('\n[2] 标准配色与颜色用量');
{
  const colors = canonicalToColorFacelets(solvedFacelets());
  const state = inspectInput(colors);
  const counts = getColorCounts(colors);
  ok(Object.values(counts).every((count) => count === 9), '六种颜色各出现 9 次');
  ok(state.complete && state.centersDistinct && state.ready, '填满且中心色互异时通过预检');
  ok(getGroupFilled(colors, 0) === 27 && getGroupFilled(colors, 1) === 27, '两组三面各显示 27 / 27');
  ok(same(toSolverFacelets(colors), solvedFacelets()), '标准配色可还原为求解器复原态');
  ok(isUniformCube(colors), '复原态被识别为六面同色');
}

console.log('\n[3] 非标准中心配色');
{
  const colors = canonicalToColorFacelets(solvedFacelets());
  for (let i = 0; i < colors.length; i++) {
    if (colors[i] === 'W') colors[i] = 'G';
    else if (colors[i] === 'G') colors[i] = 'W';
  }
  ok(same(toSolverFacelets(colors), solvedFacelets()), '交换白绿中心后仍能按中心色正确归一化');
  ok(isUniformCube(colors), '中心换色后的同色六面仍识别为已复原');
}

console.log('\n[4] 缺失、重复与非法中心');
{
  const missing = canonicalToColorFacelets(solvedFacelets());
  missing[7] = null;
  const missingState = inspectInput(missing);
  ok(missingState.filled === 53 && !missingState.ready, '缺失一块贴纸时不可求解');

  const duplicateCenter = canonicalToColorFacelets(solvedFacelets());
  duplicateCenter[4] = 'G';
  const centerState = inspectInput(duplicateCenter);
  ok(!centerState.centersDistinct && !centerState.ready, '中心色重复会被预检拦截');
  let message = '';
  try {
    toSolverFacelets(duplicateCenter);
  } catch (error) {
    message = error.message;
  }
  ok(message.includes('中心块'), '重复中心色会给出明确错误信息');
}

console.log('\n[5] 随机示例保持可归一化');
{
  let allValid = true;
  for (let i = 0; i < 8; i++) {
    const scrambled = applyMoves(solvedFacelets(), randomScramble(22));
    const colors = canonicalToColorFacelets(scrambled);
    const state = inspectInput(colors);
    if (!state.ready || !same(toSolverFacelets(colors), scrambled)) allValid = false;
  }
  ok(allValid, '随机可还原状态都通过预检并保持贴纸映射一致');
}

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
