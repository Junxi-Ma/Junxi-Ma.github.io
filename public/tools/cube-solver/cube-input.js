import { FACES } from './solver.js';

export const COLOR_ORDER = ['W', 'Y', 'R', 'O', 'G', 'B'];

export const COLOR_INFO = {
  W: { name: '白', hex: '#f4f2ea' },
  Y: { name: '黄', hex: '#f6c800' },
  R: { name: '红', hex: '#db3040' },
  O: { name: '橙', hex: '#f37a20' },
  G: { name: '绿', hex: '#1fa45b' },
  B: { name: '蓝', hex: '#2765d8' },
};

export const FACE_LABELS = {
  U: '上',
  R: '右',
  F: '前',
  D: '下',
  L: '左',
  B: '后',
};

export const FACE_BASE = Object.fromEntries(
  FACES.map((face, index) => [face, index * 9]),
);

export const INPUT_GROUPS = [
  { title: '上 · 前 · 右', code: 'U / F / R', faces: ['U', 'F', 'R'] },
  { title: '左 · 后 · 下', code: 'L / B / D', faces: ['D', 'B', 'L'] },
];

const CANONICAL_TO_COLOR = {
  U: 'W',
  R: 'R',
  F: 'G',
  D: 'Y',
  L: 'O',
  B: 'B',
};

const STANDARD_CENTER_COLORS = {
  U: 'W',
  R: 'R',
  F: 'G',
  D: 'Y',
  L: 'O',
  B: 'B',
};

export function blankFacelets() {
  return new Array(54).fill(null);
}

export function initialFacelets() {
  const facelets = blankFacelets();
  for (const face of FACES) {
    facelets[FACE_BASE[face] + 4] = STANDARD_CENTER_COLORS[face];
  }
  return facelets;
}

export function canonicalToColorFacelets(facelets) {
  return facelets.map((face) => CANONICAL_TO_COLOR[face] || null);
}

export function getColorCounts(facelets) {
  const counts = Object.fromEntries(COLOR_ORDER.map((color) => [color, 0]));
  for (const color of facelets) {
    if (counts[color] !== undefined) counts[color]++;
  }
  return counts;
}

export function getFilledCount(facelets) {
  let filled = 0;
  for (const color of facelets) {
    if (color) filled++;
  }
  return filled;
}

export function getGroupFilled(facelets, groupIndex) {
  const group = INPUT_GROUPS[groupIndex];
  if (!group) return 0;
  let filled = 0;
  for (const face of group.faces) {
    const base = FACE_BASE[face];
    for (let i = 0; i < 9; i++) {
      if (facelets[base + i]) filled++;
    }
  }
  return filled;
}

export function inspectInput(facelets) {
  const filled = getFilledCount(facelets);
  const complete = filled === 54;
  const counts = getColorCounts(facelets);
  const countMismatches = COLOR_ORDER.filter((color) => counts[color] !== 9);
  const centerColors = FACES.map((face) => facelets[FACE_BASE[face] + 4]);
  const centersComplete = centerColors.every(Boolean);
  const centersDistinct =
    centersComplete && new Set(centerColors).size === COLOR_ORDER.length;

  return {
    filled,
    complete,
    counts,
    countMismatches,
    centersComplete,
    centersDistinct,
    ready:
      complete &&
      countMismatches.length === 0 &&
      centersDistinct,
  };
}

/**
 * 把「手里魔方的颜色」按六个中心块翻译成求解器的面字母。
 * 这样即使六面中心色与标准配色不同，也能按当前持握方向正确求解。
 */
export function toSolverFacelets(facelets) {
  if (
    !Array.isArray(facelets) ||
    facelets.length !== 54 ||
    facelets.some((color) => !COLOR_ORDER.includes(color))
  ) {
    throw new Error('请先填满六个面的全部 54 块贴纸');
  }

  const centers = FACES.map((face) => facelets[FACE_BASE[face] + 4]);
  if (new Set(centers).size !== COLOR_ORDER.length) {
    throw new Error('六个中心块的颜色必须各不相同');
  }

  const colorToFace = {};
  FACES.forEach((face, index) => {
    colorToFace[centers[index]] = face;
  });
  return facelets.map((color) => colorToFace[color]);
}

export function isUniformCube(facelets) {
  return FACES.every((face) => {
    const base = FACE_BASE[face];
    const center = facelets[base + 4];
    if (!center) return false;
    for (let i = 0; i < 9; i++) {
      if (facelets[base + i] !== center) return false;
    }
    return true;
  });
}
