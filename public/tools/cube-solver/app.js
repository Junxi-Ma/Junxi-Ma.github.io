// 复用站内 Three.js r160 本地副本，避免 CDN 依赖。
import * as THREE from '../chess/c4/vendor/three.module.js';
import {
  FACES,
  applyMove,
  applyMoves,
  describeMove,
  invertMove,
  isSolved,
  randomScramble,
  solve,
  solvedFacelets,
} from './solver.js';
import {
  COLOR_INFO,
  COLOR_ORDER,
  FACE_BASE,
  FACE_LABELS,
  INPUT_GROUPS,
  canonicalToColorFacelets,
  getGroupFilled,
  initialFacelets,
  inspectInput,
  isUniformCube,
  toSolverFacelets,
} from './cube-input.js';

/* ================= 常量 ================= */
const FACE_NORMAL = {
  U: new THREE.Vector3(0, 1, 0),
  R: new THREE.Vector3(1, 0, 0),
  F: new THREE.Vector3(0, 0, 1),
  D: new THREE.Vector3(0, -1, 0),
  L: new THREE.Vector3(-1, 0, 0),
  B: new THREE.Vector3(0, 0, -1),
};

const NORMAL_TO_FACE = new Map(
  Object.entries(FACE_NORMAL).map(([face, normal]) => [
    `${normal.x},${normal.y},${normal.z}`,
    face,
  ]),
);

const AXIS_VECTORS = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, 0, 1),
];

const MOVE_DEF = {
  U: { axis: 1, layer: 1, base: -Math.PI / 2 },
  D: { axis: 1, layer: -1, base: Math.PI / 2 },
  R: { axis: 0, layer: 1, base: -Math.PI / 2 },
  L: { axis: 0, layer: -1, base: Math.PI / 2 },
  F: { axis: 2, layer: 1, base: -Math.PI / 2 },
  B: { axis: 2, layer: -1, base: Math.PI / 2 },
};

const CAMERA_INPUT = new THREE.Vector3(5.55, 4.82, 6.75);
const CAMERA_SOLVE = new THREE.Vector3(1.85, 3.72, 8.48);
const FLIP_AXIS = new THREE.Vector3(1, -1, 0).normalize();
const VIEW_QUATERNIONS = [
  new THREE.Quaternion(),
  new THREE.Quaternion().setFromAxisAngle(FLIP_AXIS, Math.PI / 2),
  new THREE.Quaternion().setFromAxisAngle(FLIP_AXIS, Math.PI),
];
const VIEW_FACES = [
  ['U', 'F', 'R'],
  ['U', 'R', 'B'],
  ['L', 'B', 'D'],
];

const BLANK_LIGHT = '#c8d1ce';
const BLANK_DARK = '#46514e';
const BODY_COLOR = 0x11191b;
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEBUG = new URLSearchParams(window.location.search).has('debug');

/* ================= DOM ================= */
const stageEl = document.getElementById('stage');
const mountEl = document.getElementById('cube-mount');
const workspaceEl = document.getElementById('workspace');
const inputPanelEl = document.getElementById('input-panel');
const solvePanelEl = document.getElementById('solve-panel');
const paletteEl = document.getElementById('palette');
const validationEl = document.getElementById('validation');
const validationTextEl = document.getElementById('validation-text');
const faceTagsEl = document.getElementById('face-tags');
const hoverTipEl = document.getElementById('hover-tip');
const statusEl = document.getElementById('status');
const statusTextEl = document.getElementById('status-text');
const viewKickerEl = document.getElementById('view-kicker');
const viewTitleEl = document.getElementById('view-title');
const stageCountEl = document.getElementById('stage-count');
const stageFilledEl = document.getElementById('stage-filled');
const stageCountSuffixEl = stageCountEl.querySelector('span');
const stageModeTextEl = document.querySelector('#stage-mode span');
const stageHintEl = document.getElementById('stage-hint');
const inputTotalEl = document.getElementById('input-total');
const groupCountEls = [
  document.getElementById('group-count-0'),
  document.getElementById('group-count-1'),
];
const groupRows = [...document.querySelectorAll('.cs-group-row')];
const btnViewPrev = document.getElementById('btn-view-prev');
const btnViewNext = document.getElementById('btn-view-next');
const btnEraser = document.getElementById('btn-eraser');
const btnSolve = document.getElementById('btn-solve');
const btnSolveLabel = document.getElementById('btn-solve-label');
const btnExample = document.getElementById('btn-example');
const btnClear = document.getElementById('btn-clear');
const solutionMetaEl = document.getElementById('solution-meta');
const stepCounterEl = document.getElementById('step-counter');
const stepPercentEl = document.getElementById('step-percent');
const progressTrackEl = document.getElementById('progress-track');
const progressFillEl = document.getElementById('progress-fill');
const stepCardEl = document.getElementById('step-card');
const stepStatusEl = document.getElementById('step-status');
const stepFractionEl = document.getElementById('step-fraction');
const currentMoveEl = document.getElementById('current-move');
const currentDescEl = document.getElementById('current-desc');
const currentHintEl = document.getElementById('current-hint');
const moveListEl = document.getElementById('move-list');
const btnNext = document.getElementById('btn-next');
const btnNextLabel = document.getElementById('btn-next-label');
const btnStepPrev = document.getElementById('btn-prev');
const btnAuto = document.getElementById('btn-auto');
const btnAutoLabel = document.getElementById('btn-auto-label');
const btnRestart = document.getElementById('btn-restart');
const btnEdit = document.getElementById('btn-edit');

/* ================= 状态 ================= */
let mode = 'input';
let inputFacelets = initialFacelets();
let selectedColor = 'W';
let currentView = 0;
let viewPhase = 0;
let flipTargetGroup = 1;
let inputError = '';
let solverBusy = false;
let solution = null;
let solutionStart = null;
let playFacelets = null;
let stepIndex = 0;
let animating = false;
let movingView = false;
let viewTweenId = 0;
let playing = false;

/* ================= Three.js 状态 ================= */
let scene;
let camera;
let renderer;
let cubeGroup;
let pivot;
let coreMesh;
const cubies = [];
const stickers = [];
const stickerByIndex = new Array(54).fill(null);
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let hoverSticker = null;
let pointerDown = null;
let threeReady = false;

/* ================= 通用辅助 ================= */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function delay(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function roundComponent(value) {
  return Math.round(value) || 0;
}

function faceletIndex(x, y, z, face) {
  const base = FACE_BASE[face];
  switch (face) {
    case 'U': return base + (z + 1) * 3 + (x + 1);
    case 'D': return base + (1 - z) * 3 + (x + 1);
    case 'R': return base + (1 - y) * 3 + (1 - z);
    case 'L': return base + (1 - y) * 3 + (z + 1);
    case 'F': return base + (1 - y) * 3 + (x + 1);
    case 'B': return base + (1 - y) * 3 + (1 - x);
    default: return 0;
  }
}

function faceFromNormal(normal) {
  return NORMAL_TO_FACE.get(
    `${roundComponent(normal.x)},${roundComponent(normal.y)},${roundComponent(normal.z)}`,
  );
}

function isDarkTheme() {
  return document.documentElement.classList.contains('dark');
}

function setStatus(message, kind = '') {
  statusTextEl.textContent = message;
  statusEl.className = 'cs-status' + (kind ? ` is-${kind}` : '');
}

function clearHover() {
  if (!hoverSticker) {
    hoverTipEl.hidden = true;
    renderer?.domElement.classList.remove('is-pickable');
    return;
  }
  hoverSticker.scale.setScalar(1);
  hoverSticker.material.emissive.set(0x000000);
  hoverSticker.material.emissiveIntensity = 1;
  hoverSticker = null;
  hoverTipEl.hidden = true;
  renderer?.domElement.classList.remove('is-pickable');
}

function cameraPositionFor(basePosition) {
  const narrowScale = camera && camera.aspect < 0.95 ? 1.16 : 1;
  return basePosition.clone().multiplyScalar(narrowScale);
}

/* ================= 调色板与界面渲染 ================= */
function initPalette() {
  paletteEl.innerHTML = COLOR_ORDER.map((color) => {
    const info = COLOR_INFO[color];
    return `
      <button class="cs-swatch" type="button" data-color="${color}" aria-pressed="false">
        <span class="cs-swatch-color" style="background:${info.hex}"></span>
        <span class="cs-swatch-copy">
          <span class="cs-swatch-name">${info.name}</span>
          <span class="cs-swatch-count" data-count="${color}">0/9</span>
        </span>
      </button>
    `;
  }).join('');
}

function initFaceTags() {
  faceTagsEl.innerHTML = FACES.map((face) => `
    <span class="cs-face-tag is-hidden" data-face="${face}">
      <i></i><span>${FACE_LABELS[face]} ${face}</span>
    </span>
  `).join('');
}

function validationMessage(info) {
  if (solverBusy) return { text: '正在计算还原步骤，请稍候', kind: '' };
  if (inputError) return { text: `无法还原：${inputError}`, kind: 'error' };
  if (!info.complete) {
    return {
      text: `还差 ${54 - info.filled} 块，中心色已预填，也可按实际魔方修改`,
      kind: '',
    };
  }
  if (!info.centersDistinct) {
    return { text: '六个中心块的颜色必须各不相同', kind: 'error' };
  }
  if (info.countMismatches.length > 0) {
    const detail = info.countMismatches
      .map((color) => `${COLOR_INFO[color].name}${info.counts[color]}/9`)
      .join('、');
    return { text: `每种颜色需要 9 块：${detail}`, kind: 'error' };
  }
  return { text: '六个面已填完，可以开始还原', kind: 'ok' };
}

function isDefaultInputState(facelets) {
  const initial = initialFacelets();
  return facelets.every((color, index) => color === initial[index]);
}

function updateTagDots() {
  faceTagsEl.querySelectorAll('.cs-face-tag').forEach((tag) => {
    const face = tag.dataset.face;
    const color = inputFacelets[FACE_BASE[face] + 4];
    const dot = tag.querySelector('i');
    dot.style.background = color ? COLOR_INFO[color].hex : '';
    tag.classList.toggle('is-primary', mode === 'solve' && face === 'F');
  });
}

function renderInputUI() {
  if (mode !== 'input') return;

  const info = inspectInput(inputFacelets);
  const atMidFlip = viewPhase === 1;
  const paletteLocked = solverBusy || movingView || atMidFlip;
  const controlsLocked = solverBusy || movingView;

  paletteEl.querySelectorAll('.cs-swatch').forEach((button) => {
    const color = button.dataset.color;
    const count = info.counts[color];
    const isActive = selectedColor === color;
    button.classList.toggle('is-active', isActive);
    button.classList.toggle('is-exact', count === 9);
    button.classList.toggle('is-over', count > 9);
    button.setAttribute('aria-pressed', String(isActive));
    button.disabled = paletteLocked;
    const countEl = button.querySelector('[data-count]');
    countEl.textContent = `${count}/9`;
    button.title = `${COLOR_INFO[color].name}色：${count} / 9`;
  });

  btnEraser.classList.toggle('is-active', selectedColor === null);
  btnEraser.setAttribute('aria-pressed', String(selectedColor === null));
  btnEraser.disabled = paletteLocked;

  groupRows.forEach((row, index) => {
    const filled = getGroupFilled(inputFacelets, index);
    const isCurrent = !atMidFlip && currentView === index;
    const isPending = atMidFlip && flipTargetGroup === index;
    row.classList.toggle('is-active', isCurrent);
    row.classList.toggle('is-pending', isPending);
    row.classList.toggle('is-complete', filled === 27);
    row.setAttribute('aria-pressed', String(isCurrent));
    row.disabled = controlsLocked;
    groupCountEls[index].textContent = `${filled} / 27`;
  });

  const currentFilled = getGroupFilled(inputFacelets, currentView);
  const otherIndex = currentView === 0 ? 1 : 0;
  const otherFilled = getGroupFilled(inputFacelets, otherIndex);
  const nudge =
    !controlsLocked &&
    (atMidFlip || (currentFilled === 27 && otherFilled < 27));

  if (atMidFlip) {
    viewKickerEl.textContent = '翻面中 · 1 / 2';
    viewTitleEl.textContent = '再按一次箭头';
    stageFilledEl.textContent = '1 / 2';
    stageCountSuffixEl.textContent = '已转一次';
    stageCountEl.classList.remove('is-complete');
    stageModeTextEl.textContent = '翻面过渡';
    stageHintEl.textContent = movingView
      ? '正在翻转魔方'
      : '再按一次箭头完成翻面';
  } else {
    viewKickerEl.textContent = `第 ${currentView + 1} / 2 组`;
    viewTitleEl.textContent = INPUT_GROUPS[currentView].title;
    stageFilledEl.textContent = String(currentFilled);
    stageCountSuffixEl.textContent = '/ 27 已填';
    stageCountEl.classList.toggle('is-complete', currentFilled === 27);
    stageModeTextEl.textContent = '填色模式';
    stageHintEl.textContent = solverBusy
      ? '正在计算还原步骤'
      : movingView
        ? '正在翻转魔方'
        : currentFilled === 27
          ? otherFilled === 27
            ? '六个面已填完'
            : '点击箭头，分两次翻到另外三个面'
          : '点击贴纸填色';
  }

  inputTotalEl.textContent = `${info.filled} / 54`;
  btnViewPrev.hidden = false;
  btnViewNext.hidden = false;
  btnViewPrev.disabled = controlsLocked;
  btnViewNext.disabled = controlsLocked;
  btnViewPrev.classList.toggle('is-nudging', nudge);
  btnViewNext.classList.toggle('is-nudging', nudge);

  const targetGroup = atMidFlip ? flipTargetGroup : otherIndex;
  const targetTitle = INPUT_GROUPS[targetGroup].title;
  const arrowLabel = atMidFlip
    ? `继续翻到第 ${targetGroup + 1} 组：${targetTitle}`
    : `开始翻到第 ${targetGroup + 1} 组：${targetTitle}`;
  btnViewPrev.setAttribute('aria-label', arrowLabel);
  btnViewNext.setAttribute('aria-label', arrowLabel);
  btnViewPrev.title = arrowLabel;
  btnViewNext.title = arrowLabel;

  const message =
    atMidFlip && !solverBusy && !inputError
      ? { text: '已转过 90°，再按一次箭头完成翻面', kind: '' }
      : validationMessage(info);
  validationTextEl.textContent = message.text;
  validationEl.className = 'cs-validation' + (message.kind ? ` is-${message.kind}` : '');

  btnSolve.disabled =
    !info.ready ||
    solverBusy ||
    movingView ||
    atMidFlip ||
    Boolean(inputError);
  btnSolve.classList.toggle('is-loading', solverBusy);
  btnSolveLabel.textContent = solverBusy ? '正在计算' : '开始还原';
  btnExample.disabled = paletteLocked;
  btnClear.disabled = paletteLocked || isDefaultInputState(inputFacelets);

  updateTagDots();
  updateFaceTags();
}

function formatSolveTime(ms) {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} 秒`;
}

function renderMoveList() {
  moveListEl.innerHTML = '';
  if (!solution) return;
  solution.moves.forEach((move, index) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'cs-step-chip';
    chip.dataset.index = String(index);
    chip.textContent = move;
    chip.title = `跳到第 ${index + 1} 步：${describeMove(move)}（${move}）`;
    chip.addEventListener('click', () => jumpToStep(index + 1));
    moveListEl.appendChild(chip);
  });
}

function scrollCurrentChipIntoView(chip) {
  if (!chip) return;
  const top = chip.offsetTop;
  const bottom = top + chip.offsetHeight;
  if (top < moveListEl.scrollTop + 4) {
    moveListEl.scrollTop = Math.max(0, top - 6);
  } else if (bottom > moveListEl.scrollTop + moveListEl.clientHeight - 4) {
    moveListEl.scrollTop = bottom - moveListEl.clientHeight + 6;
  }
}

function renderSolveUI() {
  if (mode !== 'solve' || !solution) return;

  const total = solution.moves.length;
  const isComplete = stepIndex >= total;
  const nextMove = isComplete ? null : solution.moves[stepIndex];
  const pct = total === 0 ? 0 : Math.round((stepIndex / total) * 100);

  viewKickerEl.textContent = movingView ? '正在切换' : '还原视角';
  viewTitleEl.textContent = '上 · 前 · 右';
  stageFilledEl.textContent = String(stepIndex);
  stageCountSuffixEl.textContent = `/ ${total} 步`;
  stageCountEl.classList.toggle('is-complete', isComplete);
  stageModeTextEl.textContent = '还原模式';
  stageHintEl.textContent = movingView
    ? '正在锁定正面视角'
    : isComplete
      ? '六个面已全部同色'
      : '每步只转动当前指定的一层';

  btnViewPrev.hidden = true;
  btnViewNext.hidden = true;
  btnViewPrev.classList.remove('is-nudging');
  btnViewNext.classList.remove('is-nudging');

  solutionMetaEl.textContent = `${total} 步 · ${formatSolveTime(solution.ms)}`;
  stepCounterEl.textContent = `已完成 ${stepIndex} / ${total} 步`;
  stepPercentEl.textContent = `${pct}%`;
  progressFillEl.style.width = `${pct}%`;
  progressTrackEl.setAttribute('aria-valuemax', String(total));
  progressTrackEl.setAttribute('aria-valuenow', String(stepIndex));

  stepCardEl.classList.toggle('is-executing', animating);
  stepCardEl.classList.toggle('is-complete', isComplete);

  if (isComplete) {
    stepStatusEl.textContent = '已完成';
    stepFractionEl.textContent = `${total} / ${total} 步`;
    currentMoveEl.textContent = '✓';
    currentDescEl.textContent = '六个面已全部同色';
    currentHintEl.textContent = '还原完成，可返回修改或点击「重来」再次演示';
  } else {
    stepStatusEl.textContent = animating ? '正在执行' : '下一步';
    stepFractionEl.textContent = `第 ${stepIndex + 1} / ${total} 步`;
    currentMoveEl.textContent = nextMove;
    currentDescEl.textContent = describeMove(nextMove);
    currentHintEl.textContent = animating
      ? `正在转动：${nextMove}`
      : stepIndex === 0
        ? '点击「执行下一步」开始还原'
        : '看清这一层后，点击「执行下一步」';
  }

  btnNext.disabled = movingView || animating || isComplete;
  btnNextLabel.textContent = isComplete
    ? '还原完成'
    : animating
      ? '正在转动'
      : '执行下一步';

  btnStepPrev.disabled = movingView || animating || stepIndex <= 0;
  btnRestart.disabled = movingView || animating || stepIndex <= 0;
  btnAuto.disabled = movingView || (animating && !playing) || total === 0;
  btnAutoLabel.textContent = playing ? '暂停播放' : '自动播放';
  solvePanelEl.classList.toggle('is-autoplay', playing);
  btnEdit.disabled = movingView || animating;

  const chips = [...moveListEl.children];
  chips.forEach((chip, index) => {
    chip.classList.toggle('is-done', index < stepIndex);
    chip.classList.toggle('is-current', !isComplete && index === stepIndex);
    chip.disabled = movingView || animating || playing;
  });
  scrollCurrentChipIntoView(chips[stepIndex]);

  updateTagDots();
  updateFaceTags();
}

/* ================= Three.js 场景 ================= */
function makeRoundedRectShape(width, height, radius) {
  const shape = new THREE.Shape();
  const x = -width / 2;
  const y = -height / 2;
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + height - radius);
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  shape.lineTo(x + radius, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  return shape;
}

function blankColor() {
  return isDarkTheme() ? BLANK_DARK : BLANK_LIGHT;
}

function setStickerColor(sticker, colorId) {
  sticker.userData.colorId = colorId || null;
  sticker.material.color.set(colorId ? COLOR_INFO[colorId].hex : blankColor());
}

function updateStickerColorsFromHome(sourceFacelets) {
  for (const sticker of stickers) {
    setStickerColor(sticker, sourceFacelets[sticker.userData.index]);
  }
}

function refreshBlankStickers() {
  for (const sticker of stickers) {
    if (!sticker.userData.colorId) {
      sticker.material.color.set(blankColor());
    }
  }
}

function createCubies() {
  const bodyGeometry = new THREE.BoxGeometry(0.94, 0.94, 0.94);
  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: BODY_COLOR,
    roughness: 0.58,
    metalness: 0.04,
  });
  const stickerGeometry = new THREE.ShapeGeometry(
    makeRoundedRectShape(0.75, 0.75, 0.1),
    6,
  );
  const stickerNormal = new THREE.Vector3(0, 0, 1);

  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        if (x === 0 && y === 0 && z === 0) continue;

        const root = new THREE.Group();
        root.position.set(x, y, z);
        const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
        root.add(body);

        const surface = {
          U: y === 1,
          D: y === -1,
          R: x === 1,
          L: x === -1,
          F: z === 1,
          B: z === -1,
        };

        const cubie = {
          root,
          home: new THREE.Vector3(x, y, z),
          stickers: [],
        };

        for (const face of FACES) {
          if (!surface[face]) continue;
          const index = faceletIndex(x, y, z, face);
          const material = new THREE.MeshStandardMaterial({
            color: blankColor(),
            roughness: 0.46,
            metalness: 0.02,
            emissive: 0x000000,
            emissiveIntensity: 1,
          });
          const sticker = new THREE.Mesh(stickerGeometry, material);
          sticker.position.copy(FACE_NORMAL[face]).multiplyScalar(0.473);
          sticker.quaternion.setFromUnitVectors(stickerNormal, FACE_NORMAL[face]);
          sticker.userData = {
            index,
            face,
            row: Math.floor((index % 9) / 3),
            col: index % 3,
            colorId: null,
            normal: FACE_NORMAL[face].clone(),
            cubie,
          };
          root.add(sticker);
          cubie.stickers.push(sticker);
          stickers.push(sticker);
          stickerByIndex[index] = sticker;
        }

        cubeGroup.add(root);
        cubies.push(cubie);
      }
    }
  }
}

function initThree() {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(33, 1, 0.1, 50);
  camera.position.copy(CAMERA_INPUT);
  camera.lookAt(0, 0, 0);

  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  mountEl.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('role', 'img');
  renderer.domElement.setAttribute(
    'aria-label',
    '三面魔方视图，可直接点击贴纸填色；左右箭头切换另外三个面',
  );

  scene.add(new THREE.AmbientLight(0xffffff, 1.15));

  const keyLight = new THREE.DirectionalLight(0xfff8ee, 1.75);
  keyLight.position.set(5, 8, 7);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xdce9ff, 0.72);
  fillLight.position.set(-6, 2, 4);
  scene.add(fillLight);

  const bottomLight = new THREE.DirectionalLight(0xffffff, 0.34);
  bottomLight.position.set(0, -6, 2);
  scene.add(bottomLight);

  cubeGroup = new THREE.Group();
  scene.add(cubeGroup);

  // 只保留足够小的中心内核，转动外层时不会遮挡或穿模。
  coreMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, 0.84, 0.84),
    new THREE.MeshStandardMaterial({
      color: BODY_COLOR,
      roughness: 0.62,
      metalness: 0.04,
    }),
  );
  cubeGroup.add(coreMesh);

  pivot = new THREE.Group();
  cubeGroup.add(pivot);

  createCubies();
  updateStickerColorsFromHome(inputFacelets);
  threeReady = true;

  bindCanvasEvents();
  new ResizeObserver(resizeThree).observe(stageEl);
  resizeThree();
  renderer.setAnimationLoop(renderFrame);
}

function resizeThree() {
  if (!renderer || !camera) return;
  const width = stageEl.clientWidth;
  const height = stageEl.clientHeight;
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  if (!movingView) {
    camera.position.copy(
      cameraPositionFor(mode === 'solve' ? CAMERA_SOLVE : CAMERA_INPUT),
    );
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
  }
}

const tempFaceCenter = new THREE.Vector3();
const tempFaceNormal = new THREE.Vector3();
const tempCameraDirection = new THREE.Vector3();
const tempProjected = new THREE.Vector3();

function updateFaceTags() {
  if (!threeReady || !camera) return;
  const width = stageEl.clientWidth;
  const height = stageEl.clientHeight;
  const allowed = mode === 'solve'
    ? new Set(['U', 'F', 'R'])
    : new Set(VIEW_FACES[viewPhase]);

  faceTagsEl.querySelectorAll('.cs-face-tag').forEach((tag) => {
    const face = tag.dataset.face;
    if (movingView || !allowed.has(face)) {
      tag.classList.add('is-hidden');
      return;
    }

    tempFaceNormal.copy(FACE_NORMAL[face]).applyQuaternion(cubeGroup.quaternion).normalize();
    tempFaceCenter.copy(FACE_NORMAL[face]).multiplyScalar(2.08).applyQuaternion(cubeGroup.quaternion);
    tempCameraDirection.copy(camera.position).sub(tempFaceCenter).normalize();
    const visible = tempFaceNormal.dot(tempCameraDirection) > 0.08;
    if (!visible) {
      tag.classList.add('is-hidden');
      return;
    }

    tempProjected.copy(tempFaceCenter).project(camera);
    let x = (tempProjected.x * 0.5 + 0.5) * width;
    let y = (-tempProjected.y * 0.5 + 0.5) * height;
    const dx = x - width / 2;
    const dy = y - height / 2;
    const length = Math.hypot(dx, dy) || 1;
    x += (dx / length) * 10;
    y += (dy / length) * 8;
    x = clamp(x, 58, width - 58);
    y = clamp(y, 74, height - 62);

    tag.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
    tag.classList.remove('is-hidden');
  });
}

function renderFrame() {
  if (!renderer || !scene || !camera) return;
  renderer.render(scene, camera);
  updateFaceTags();
}

/* ================= 视图与点击 ================= */
function animateView(quaternion, cameraPosition, duration) {
  viewTweenId++;
  const tweenId = viewTweenId;
  movingView = true;
  clearHover();
  faceTagsEl.classList.add('is-moving');

  const startQ = cubeGroup.quaternion.clone();
  const endQ = quaternion.clone().normalize();
  if (startQ.dot(endQ) < 0) endQ.set(-endQ.x, -endQ.y, -endQ.z, -endQ.w);
  const startCam = camera.position.clone();
  const endCam = cameraPosition.clone();

  return new Promise((resolve) => {
    const finish = () => {
      if (tweenId !== viewTweenId) return;
      cubeGroup.quaternion.copy(endQ);
      cubeGroup.updateMatrixWorld(true);
      camera.position.copy(endCam);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld(true);
      movingView = false;
      faceTagsEl.classList.remove('is-moving');
      updateFaceTags();
      resolve();
    };

    if (duration <= 0 || REDUCED_MOTION) {
      finish();
      return;
    }

    const start = performance.now();
    const tick = (now) => {
      if (tweenId !== viewTweenId) return;
      const t = Math.min(1, (now - start) / duration);
      const eased = easeInOutCubic(t);
      cubeGroup.quaternion.copy(startQ).slerp(endQ, eased);
      cubeGroup.updateMatrixWorld(true);
      camera.position.lerpVectors(startCam, endCam, eased);
      camera.lookAt(0, 0, 0);
      if (t < 1) {
        requestAnimationFrame(tick);
      } else {
        finish();
      }
    };
    requestAnimationFrame(tick);
  });
}

function groupPhase(groupIndex) {
  return groupIndex === 0 ? 0 : 2;
}

function phaseGroup(phase) {
  return phase === 2 ? 1 : 0;
}

async function stepInputFlip(preferredTarget) {
  if (mode !== 'input' || movingView || solverBusy) return;

  const fromPhase = viewPhase;
  if (preferredTarget === 0 || preferredTarget === 1) {
    const targetPhase = groupPhase(preferredTarget);
    if (fromPhase !== 1 && targetPhase === groupPhase(currentView)) return;
    flipTargetGroup = preferredTarget;
  } else if (fromPhase !== 1) {
    flipTargetGroup = 1 - currentView;
  }

  const targetPhase = groupPhase(flipTargetGroup);
  if (fromPhase === targetPhase) return;
  const nextPhase = fromPhase + Math.sign(targetPhase - fromPhase);

  clearHover();
  const transition = animateView(
    VIEW_QUATERNIONS[nextPhase],
    cameraPositionFor(CAMERA_INPUT),
    REDUCED_MOTION ? 0 : 360,
  );
  renderInputUI();
  await transition;

  viewPhase = nextPhase;
  if (nextPhase !== 1) {
    currentView = phaseGroup(nextPhase);
    flipTargetGroup = 1 - currentView;
  }
  renderInputUI();

  if (viewPhase === 1) {
    setStatus(
      `已完成第 1 次翻转，再按一次箭头翻到「${INPUT_GROUPS[flipTargetGroup].title}」`,
      'ok',
    );
    return;
  }

  const filled = getGroupFilled(inputFacelets, currentView);
  if (filled === 27 && inspectInput(inputFacelets).filled < 54) {
    setStatus(`「${INPUT_GROUPS[currentView].title}」已填完，点击箭头分两次翻回另外三个面`, 'ok');
  } else {
    setStatus(`已到第 ${currentView + 1} 组：${INPUT_GROUPS[currentView].title}`, 'ok');
  }
}

function setInputView(viewIndex) {
  return stepInputFlip(viewIndex);
}

function switchInputView() {
  return stepInputFlip();
}

function pickStickerAt(clientX, clientY) {
  if (!threeReady) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  cubeGroup.updateMatrixWorld(true);
  const hits = raycaster.intersectObjects(stickers, false);
  return hits.length > 0 ? hits[0].object : null;
}

function setHover(sticker, clientX, clientY) {
  if (!sticker) {
    clearHover();
    return;
  }
  if (hoverSticker !== sticker) {
    clearHover();
    hoverSticker = sticker;
    sticker.scale.setScalar(1.06);
    sticker.material.emissive.set(0xffffff);
    sticker.material.emissiveIntensity = 0.16;
    renderer.domElement.classList.add('is-pickable');
  }

  const rect = stageEl.getBoundingClientRect();
  const tipX = clamp(clientX - rect.left, 66, rect.width - 66);
  const tipY = clamp(clientY - rect.top - 8, 54, rect.height - 24);
  hoverTipEl.style.left = `${tipX}px`;
  hoverTipEl.style.top = `${tipY}px`;
  hoverTipEl.textContent = `${FACE_LABELS[sticker.userData.face]}面 · 第${sticker.userData.row + 1}行 第${sticker.userData.col + 1}列`;
  hoverTipEl.hidden = false;
}

function bindCanvasEvents() {
  const canvas = renderer.domElement;

  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointerDown = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
  });

  canvas.addEventListener('pointermove', (event) => {
    if (
      mode !== 'input' ||
      movingView ||
      solverBusy ||
      viewPhase === 1 ||
      pointerDown ||
      event.pointerType === 'touch'
    ) {
      clearHover();
      return;
    }
    setHover(pickStickerAt(event.clientX, event.clientY), event.clientX, event.clientY);
  });

  canvas.addEventListener('pointerup', (event) => {
    if (!pointerDown || pointerDown.id !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
    pointerDown = null;
    if (distance > 8 || mode !== 'input' || movingView || solverBusy || viewPhase === 1) return;
    const sticker = pickStickerAt(event.clientX, event.clientY);
    if (sticker) {
      fillSticker(sticker.userData.index, selectedColor);
    }
  });

  canvas.addEventListener('pointercancel', () => {
    pointerDown = null;
    clearHover();
  });

  canvas.addEventListener('pointerleave', () => {
    if (!pointerDown) clearHover();
  });
}

/* ================= 填色操作 ================= */
function fillSticker(index, color) {
  if (mode !== 'input' || movingView || solverBusy || viewPhase === 1) return;
  inputFacelets[index] = color || null;
  inputError = '';
  setStickerColor(stickerByIndex[index], color);
  clearHover();
  renderInputUI();

  const face = FACES[Math.floor(index / 9)];
  const local = index % 9;
  const row = Math.floor(local / 3) + 1;
  const col = (local % 3) + 1;
  if (color) {
    setStatus(`已把「${FACE_LABELS[face]}面 · 第${row}行第${col}列」填为${COLOR_INFO[color].name}色`);
  } else {
    setStatus(`已清除「${FACE_LABELS[face]}面 · 第${row}行第${col}列」的颜色`);
  }
}

function clearCubeInput() {
  if (mode !== 'input' || movingView || solverBusy || viewPhase === 1) return;
  inputFacelets = initialFacelets();
  inputError = '';
  clearHover();
  resetVisualToHome(inputFacelets);
  renderInputUI();
  setStatus('已清空非中心贴纸，六个中心块恢复为标准配色');
}

function loadExample() {
  if (mode !== 'input' || movingView || solverBusy || viewPhase === 1) return;
  let scrambled;
  do {
    scrambled = applyMoves(solvedFacelets(), randomScramble(22));
  } while (isSolved(scrambled));
  inputFacelets = canonicalToColorFacelets(scrambled);
  inputError = '';
  clearHover();
  resetVisualToHome(inputFacelets);
  renderInputUI();
  setStatus('已填入一个可还原的随机示例，可直接点击「开始还原」', 'ok');
}

/* ================= 真实转层 ================= */
function moveAngle(move) {
  const def = MOVE_DEF[move[0]];
  const suffix = move.slice(1);
  if (suffix === "'") return -def.base;
  if (suffix === '2') return def.base * 2;
  return def.base;
}

function resetVisualToHome(sourceFacelets) {
  if (!threeReady) return;
  pivot.quaternion.identity();
  pivot.rotation.set(0, 0, 0);
  for (const cubie of cubies) {
    if (cubie.root.parent !== cubeGroup) {
      cubeGroup.attach(cubie.root);
    }
    cubie.root.position.copy(cubie.home);
    cubie.root.quaternion.identity();
    cubie.root.updateMatrix();
  }
  cubeGroup.updateMatrixWorld(true);
  updateStickerColorsFromHome(sourceFacelets);
}

function applyDiscreteMove(move) {
  const def = MOVE_DEF[move[0]];
  const axis = AXIS_VECTORS[def.axis];
  const angle = moveAngle(move);
  const rotation = new THREE.Quaternion().setFromAxisAngle(axis, angle);
  for (const cubie of cubies) {
    if (Math.round(cubie.root.position.getComponent(def.axis)) !== def.layer) continue;
    cubie.root.position.applyAxisAngle(axis, angle);
    cubie.root.position.set(
      roundComponent(cubie.root.position.x),
      roundComponent(cubie.root.position.y),
      roundComponent(cubie.root.position.z),
    );
    cubie.root.quaternion.premultiply(rotation).normalize();
  }
  cubeGroup.updateMatrixWorld(true);
}

function animateLayerMove(move, duration = 360) {
  return new Promise((resolve) => {
    const def = MOVE_DEF[move[0]];
    const axis = AXIS_VECTORS[def.axis];
    const angle = moveAngle(move);
    const actualDuration = REDUCED_MOTION ? 20 : duration;
    const members = cubies.filter(
      (cubie) => Math.round(cubie.root.position.getComponent(def.axis)) === def.layer,
    );

    cubeGroup.updateMatrixWorld(true);
    pivot.quaternion.identity();
    pivot.updateMatrixWorld(true);
    for (const cubie of members) {
      pivot.attach(cubie.root);
    }

    const finish = () => {
      pivot.quaternion.setFromAxisAngle(axis, angle);
      pivot.updateMatrixWorld(true);
      for (const cubie of members) {
        cubeGroup.attach(cubie.root);
        cubie.root.position.set(
          roundComponent(cubie.root.position.x),
          roundComponent(cubie.root.position.y),
          roundComponent(cubie.root.position.z),
        );
        cubie.root.quaternion.normalize();
      }
      pivot.quaternion.identity();
      pivot.rotation.set(0, 0, 0);
      pivot.updateMatrixWorld(true);
      cubeGroup.updateMatrixWorld(true);
      playFacelets = applyMove(playFacelets, move);
      assertVisualMatchesExpected();
      resolve();
    };

    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / actualDuration);
      pivot.quaternion.setFromAxisAngle(axis, angle * easeInOutCubic(t));
      if (t < 1) {
        requestAnimationFrame(tick);
      } else {
        finish();
      }
    };
    requestAnimationFrame(tick);
  });
}

function readVisualFacelets() {
  const out = new Array(54).fill(null);
  const worldNormal = new THREE.Vector3();
  for (const sticker of stickers) {
    const root = sticker.parent;
    worldNormal
      .copy(sticker.userData.normal)
      .applyQuaternion(root.quaternion)
      .normalize();
    const face = faceFromNormal(worldNormal);
    if (!face) continue;
    const x = roundComponent(root.position.x);
    const y = roundComponent(root.position.y);
    const z = roundComponent(root.position.z);
    out[faceletIndex(x, y, z, face)] = sticker.userData.colorId;
  }
  return out;
}

function sameFacelets(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, index) => value === b[index]);
}

function assertVisualMatchesExpected() {
  if (!DEBUG || !playFacelets) return;
  const visual = readVisualFacelets();
  if (!sameFacelets(visual, playFacelets)) {
    console.error('Cube visual state diverged from logical state', { visual, expected: playFacelets });
  }
}

/* ================= 求解与还原向导 ================= */
async function doSolve() {
  if (mode !== 'input' || movingView || solverBusy || viewPhase === 1) return;
  const info = inspectInput(inputFacelets);
  if (!info.ready) {
    const message = validationMessage(info);
    setStatus(message.text, 'err');
    return;
  }

  let canonical;
  try {
    canonical = toSolverFacelets(inputFacelets);
  } catch (error) {
    inputError = error.message || String(error);
    renderInputUI();
    setStatus(`无法还原：${inputError}`, 'err');
    return;
  }

  if (isUniformCube(inputFacelets)) {
    setStatus('六个面已经各自同色，无需再还原', 'ok');
    return;
  }

  solverBusy = true;
  inputError = '';
  renderInputUI();
  setStatus('正在计算还原步骤，请稍候');
  await new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(resolve, 24)));
  });

  let result;
  try {
    result = await solveInWorker(canonical, { timeoutMs: 60000 });
  } catch (error) {
    solverBusy = false;
    inputError = error.message || String(error);
    renderInputUI();
    setStatus(`无法还原：${inputError}`, 'err');
    return;
  }

  solverBusy = false;
  if (!result.moves || result.moves.length === 0) {
    setStatus('当前状态无需还原', 'ok');
    renderInputUI();
    return;
  }

  solution = { moves: result.moves.slice(), ms: result.ms };
  solutionStart = inputFacelets.slice();
  playFacelets = solutionStart.slice();
  stepIndex = 0;
  playing = false;
  inputError = '';
  renderMoveList();
  await enterSolveMode();
}

let solverWorker = null;
let solverJobId = 0;

function solveInWorker(facelets, opts) {
  if (typeof Worker === "undefined") {
    return Promise.resolve().then(() => solve(facelets, opts));
  }
  if (!solverWorker) {
    solverWorker = new Worker(new URL("./solver-worker.js", import.meta.url), {
      type: "module",
    });
  }
  const worker = solverWorker;
  const id = ++solverJobId;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
    };
    const onMessage = (event) => {
      if (event.data?.id !== id) return;
      cleanup();
      if (event.data.error) {
        const error = new Error(event.data.error.message || "求解失败");
        error.code = event.data.error.code || "";
        reject(error);
        return;
      }
      resolve(event.data.result);
    };
    const onError = () => {
      cleanup();
      reject(new Error("求解线程异常，请刷新页面后重试"));
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.postMessage({ id, facelets, opts });
  });
}

async function enterSolveMode() {
  mode = 'solve';
  inputPanelEl.hidden = true;
  solvePanelEl.hidden = false;
  workspaceEl.classList.add('is-solving');
  clearHover();
  resetVisualToHome(playFacelets);

  const transition = animateView(
    VIEW_QUATERNIONS[0],
    cameraPositionFor(CAMERA_SOLVE),
    REDUCED_MOTION ? 0 : 500,
  );
  renderSolveUI();
  await transition;
  renderSolveUI();
  setStatus(`已生成 ${solution.moves.length} 步方案，点击「执行下一步」开始还原`, 'ok');
}

async function nextStep() {
  if (
    mode !== 'solve' ||
    movingView ||
    animating ||
    !solution ||
    stepIndex >= solution.moves.length
  ) {
    return false;
  }

  const index = stepIndex;
  const move = solution.moves[index];
  animating = true;
  renderSolveUI();
  setStatus(`正在执行第 ${index + 1} 步：${describeMove(move)}（${move}）`);
  await animateLayerMove(move, 380);
  stepIndex++;
  animating = false;

  if (stepIndex >= solution.moves.length) {
    playing = false;
    setStatus('还原完成：六个面已全部同色', 'ok');
  } else {
    setStatus(`第 ${stepIndex} 步已完成，下一步：${describeMove(solution.moves[stepIndex])}（${solution.moves[stepIndex]}）`);
  }
  renderSolveUI();
  return true;
}

async function previousStep() {
  if (mode !== 'solve' || movingView || animating || !solution || stepIndex <= 0) return;
  playing = false;
  const index = stepIndex - 1;
  const reversed = invertMove(solution.moves[index]);
  animating = true;
  renderSolveUI();
  setStatus(`正在退回第 ${index + 1} 步`);
  await animateLayerMove(reversed, 320);
  stepIndex = index;
  animating = false;
  renderSolveUI();
  setStatus(`已退回第 ${stepIndex} 步完成时的状态`);
}

function resetPlayback(announce = true) {
  if (mode !== 'solve' || movingView || animating || !solution || !solutionStart) return;
  playing = false;
  resetVisualToHome(solutionStart);
  playFacelets = solutionStart.slice();
  stepIndex = 0;
  renderSolveUI();
  if (announce) setStatus('已回到起点，点击「执行下一步」重新开始', 'ok');
}

function jumpToStep(target) {
  if (
    mode !== 'solve' ||
    movingView ||
    animating ||
    playing ||
    !solution ||
    !solutionStart
  ) {
    return;
  }
  const step = clamp(target, 0, solution.moves.length);
  resetVisualToHome(solutionStart);
  playFacelets = solutionStart.slice();
  for (let index = 0; index < step; index++) {
    const move = solution.moves[index];
    applyDiscreteMove(move);
    playFacelets = applyMove(playFacelets, move);
  }
  stepIndex = step;
  assertVisualMatchesExpected();
  renderSolveUI();
  if (stepIndex >= solution.moves.length) {
    setStatus('已跳到终点：六个面已全部同色', 'ok');
  } else {
    setStatus(`已跳到第 ${stepIndex} 步完成后的状态，下一步：${solution.moves[stepIndex]}`);
  }
}

async function startAutoPlay() {
  if (mode !== 'solve' || movingView || animating || !solution || playing) return;
  if (stepIndex >= solution.moves.length) {
    resetPlayback(false);
  }
  playing = true;
  renderSolveUI();
  setStatus('自动播放中，可随时点击「暂停播放」', 'ok');

  while (playing && mode === 'solve' && stepIndex < solution.moves.length) {
    const moved = await nextStep();
    if (!moved || !playing || stepIndex >= solution.moves.length) break;
    await delay(REDUCED_MOTION ? 0 : 110);
  }
  playing = false;
  if (mode === 'solve') renderSolveUI();
}

function toggleAutoPlay() {
  if (playing) {
    playing = false;
    renderSolveUI();
    setStatus('已暂停自动播放，可继续手动执行下一步');
    return;
  }
  startAutoPlay();
}

async function returnToInput() {
  if (mode !== 'solve' || movingView || animating) return;
  playing = false;
  solution = null;
  solutionStart = null;
  playFacelets = null;
  stepIndex = 0;
  inputError = '';
  mode = 'input';
  inputPanelEl.hidden = false;
  solvePanelEl.hidden = true;
  workspaceEl.classList.remove('is-solving');
  solvePanelEl.classList.remove('is-autoplay');
  resetVisualToHome(inputFacelets);
  clearHover();
  viewPhase = groupPhase(currentView);
  flipTargetGroup = 1 - currentView;

  const transition = animateView(
    VIEW_QUATERNIONS[viewPhase],
    cameraPositionFor(CAMERA_INPUT),
    REDUCED_MOTION ? 0 : 460,
  );
  renderInputUI();
  await transition;
  renderInputUI();
  setStatus(`已返回第 ${currentView + 1} 组填色，可继续修改后重新还原`, 'ok');
}

/* ================= 事件绑定与启动 ================= */
function bindUIEvents() {
  paletteEl.addEventListener('click', (event) => {
    const button = event.target.closest('.cs-swatch');
    if (!button || button.disabled) return;
    selectedColor = button.dataset.color;
    renderInputUI();
    setStatus(`已选择${COLOR_INFO[selectedColor].name}色，点击魔方贴纸填色`);
  });

  btnEraser.addEventListener('click', () => {
    if (btnEraser.disabled) return;
    selectedColor = null;
    renderInputUI();
    setStatus('橡皮擦已选中，点击贴纸可清除颜色');
  });

  btnViewPrev.addEventListener('click', () => switchInputView());
  btnViewNext.addEventListener('click', () => switchInputView());
  groupRows.forEach((row) => {
    row.addEventListener('click', () => setInputView(Number(row.dataset.view)));
  });

  btnClear.addEventListener('click', clearCubeInput);
  btnExample.addEventListener('click', loadExample);
  btnSolve.addEventListener('click', doSolve);

  btnNext.addEventListener('click', nextStep);
  btnStepPrev.addEventListener('click', previousStep);
  btnAuto.addEventListener('click', toggleAutoPlay);
  btnRestart.addEventListener('click', () => resetPlayback(true));
  btnEdit.addEventListener('click', returnToInput);
}

function installDebugApi() {
  if (!DEBUG) return;
  window.__cubeToolDebug = {
    getState() {
      const visualFacelets = threeReady ? readVisualFacelets() : null;
      return {
        mode,
        currentView,
        viewPhase,
        flipTargetGroup,
        selectedColor,
        solverBusy,
        movingView,
        animating,
        playing,
        stepIndex,
        totalMoves: solution ? solution.moves.length : 0,
        inputFacelets: inputFacelets.slice(),
        playFacelets: playFacelets ? playFacelets.slice() : null,
        visualFacelets,
        visualMatches: playFacelets ? sameFacelets(visualFacelets, playFacelets) : null,
        camera: camera ? camera.position.toArray() : null,
        cubiePositions: cubies.map((cubie) =>
          cubie.root.position.toArray().map(roundComponent),
        ),
      };
    },
    getStickerPoint(face, row, col) {
      const index = FACE_BASE[face] + row * 3 + col;
      const sticker = stickerByIndex[index];
      if (!sticker || !renderer || !camera) return null;
      cubeGroup.updateMatrixWorld(true);
      const world = sticker.getWorldPosition(new THREE.Vector3());
      const projected = world.clone().project(camera);
      const rect = renderer.domElement.getBoundingClientRect();
      return {
        index,
        x: rect.left + (projected.x * 0.5 + 0.5) * rect.width,
        y: rect.top + (-projected.y * 0.5 + 0.5) * rect.height,
      };
    },
    readVisualFacelets,
  };
}

function boot() {
  initPalette();
  initFaceTags();
  bindUIEvents();

  try {
    initThree();
  } catch (error) {
    console.error(error);
    threeReady = false;
    mountEl.innerHTML = '<div class="cs-webgl-error">当前浏览器无法初始化 WebGL，三维魔方不可用。</div>';
    setStatus('三维魔方初始化失败，请更换支持 WebGL 的浏览器', 'err');
  }

  renderInputUI();
  setStatus('中心块已预填标准色，选择颜色后点击其余贴纸');

  new MutationObserver(() => {
    if (mode === 'input' && threeReady) refreshBlankStickers();
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  });

  installDebugApi();
}

boot();
