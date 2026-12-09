import { BALANCE, TILE_CHARS, parseMap, tileFromChar } from './core.js?v=3';
import { createBoard } from './board.js?v=3';

const LABELS = { '.': '橡皮', W: '墙', '/': '镜 /', '\\': '镜 \\', '^': '带↑', '>': '带→', v: '带↓', '<': '带←', m: '雷', P: '抢先', D: '延迟', E: '充能' };
const MAX_FILE_BYTES = 8192;
const MAX_LINK_CHARS = 2048;
const clone = (value) => JSON.parse(JSON.stringify(value));

function encodeBase64Url(text) {
	const bytes = new TextEncoder().encode(text);
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decodeBase64Url(value) {
	if (!/^[\w-]+$/.test(value)) throw new Error('分享链接编码无效');
	const padded = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4);
	const binary = atob(padded);
	return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (ch) => ch.charCodeAt(0)));
}

export function createMapLab({ onPlay = () => {}, onClose = () => {} } = {}) {
	const root = document.querySelector('#ct-lab');
	const canvas = document.querySelector('#ct-lab-canvas');
	const brushes = document.querySelector('#ct-lab-brushes');
	const check = document.querySelector('#ct-lab-check');
	const dims = document.querySelector('#ct-lab-dims');
	const json = document.querySelector('#ct-lab-json');
	const playButton = document.querySelector('#ct-lab-play');
	const file = document.querySelector('#ct-lab-file');
	const nameInput = document.querySelector('#ct-lab-name');
	const status = document.querySelector('#ct-lab-status');
	if (!root || !canvas || !brushes || !check || !dims || !json || !playButton) throw new Error('地图工作台 HTML 缺少必需控件');

	const lab = { w: 12, h: 12, cells: [], spawns: [{ x: 2, y: 9, dir: 1 }, { x: 9, y: 2, dir: 3 }], crates: [], rules: { hp: 5, first: 0, turnLimit: 30, banned: [], energy: true }, name: '自定义地图', brush: 'W', board: null, lastValid: null, cursor: { x: 0, y: 0 } };
	const announce = (message) => { if (status) status.textContent = message; };
	const defOf = () => ({ v: 1, name: lab.name, w: lab.w, h: lab.h, rows: Array.from({ length: lab.h }, (_, y) => lab.cells.slice(y * lab.w, (y + 1) * lab.w).join('')), spawns: lab.spawns.map((spawn) => ({ ...spawn })), crates: lab.crates.map((crate) => ({ ...crate })), rules: clone(lab.rules) });
	const saveDraft = () => { lab.lastValid = defOf(); };
	const showErrors = (messages) => {
		check.replaceChildren();
		for (const message of messages) { const li = document.createElement('li'); li.className = 'is-bad'; li.textContent = message; check.appendChild(li); }
		playButton.disabled = true;
		announce('导入失败或当前编辑无效，之前有效草稿已保留。可选择“恢复上次有效草稿”。');
	};
	const renderBrushes = () => {
		if (!brushes.childElementCount) for (const ch of TILE_CHARS) {
			const button = document.createElement('button'); button.type = 'button'; button.className = 'ct-lab__brush'; button.dataset.brush = ch; button.title = LABELS[ch] || ch;
			const glyph = document.createElement('b'); glyph.textContent = ch === '.' ? '⌫' : ch;
			const label = document.createElement('span'); label.textContent = LABELS[ch] || ch;
			button.append(glyph, label); brushes.appendChild(button);
		}
		for (const button of brushes.children) button.classList.toggle('is-on', button.dataset.brush === lab.brush);
	};
	const render = () => {
		if (!lab.board) lab.board = createBoard(canvas);
		lab.board.setState({ w: lab.w, h: lab.h, tiles: lab.cells.map((ch) => tileFromChar(ch) || { t: 'FLOOR' }), tanks: lab.spawns.map((spawn, id) => ({ ...spawn, id, hp: 5, shield: false, energy: 0 })), crates: lab.crates.map((crate, id) => ({ ...crate, id, hp: 1 })), turn: 1, first: 0, outcome: null, map: { rules: lab.rules } });
		lab.board.setCursor?.(lab.cursor);
		const def = defOf(); const parsed = parseMap(def);
		check.replaceChildren();
		for (const message of (parsed.ok ? ['校验通过，可以开打'] : parsed.errors).concat(parsed.warnings)) { const li = document.createElement('li'); li.textContent = message; li.className = parsed.ok ? 'is-ok' : 'is-bad'; check.appendChild(li); }
		playButton.disabled = !parsed.ok;
		dims.textContent = `${lab.w}×${lab.h}`;
		if (nameInput && nameInput.value !== lab.name) nameInput.value = lab.name;
		json.value = JSON.stringify(def, null, 2);
		if (!parsed.ok) announce('当前编辑有错误，已保留上次有效草稿。');
		renderBrushes();
	};
	const reset = () => {
		lab.w = 12; lab.h = 12; lab.cells = Array(144).fill('.');
		for (let x = 0; x < lab.w; x++) { lab.cells[x] = 'W'; lab.cells[(lab.h - 1) * lab.w + x] = 'W'; }
		for (let y = 0; y < lab.h; y++) { lab.cells[y * lab.w] = 'W'; lab.cells[y * lab.w + lab.w - 1] = 'W'; }
		lab.spawns = [{ x: 2, y: 9, dir: 1 }, { x: 9, y: 2, dir: 3 }]; lab.crates = []; lab.rules = { hp: 5, first: 0, turnLimit: 30, banned: [], energy: true }; lab.name = '自定义地图';
		saveDraft(); render(); announce('已恢复默认地图。');
	};
	const apply = (candidate) => {
		const parsed = parseMap(candidate);
		if (!parsed.ok) { render(); showErrors(parsed.errors); return false; }
		lab.w = candidate.w; lab.h = candidate.h; lab.cells = candidate.rows.join('').split('');
		lab.spawns = candidate.spawns.map((spawn) => ({ ...spawn })); lab.crates = (candidate.crates || []).map((crate) => ({ ...crate })).sort((a, b) => a.y - b.y || a.x - b.x);
		lab.rules = clone(candidate.rules); lab.name = candidate.name; if (nameInput) nameInput.value = lab.name; lab.brush = 'W'; saveDraft(); render(); announce('地图已导入并通过校验。'); return true;
	};
	const importText = (text) => {
		if (new TextEncoder().encode(text).byteLength > MAX_FILE_BYTES) { showErrors(['导入文件不能超过 8 KiB']); return false; }
		try { return apply(JSON.parse(text)); } catch { showErrors(['JSON 无法解析']); return false; }
	};
	const resize = (dw, dh) => {
		const w = Math.max(BALANCE.sizeMin, Math.min(BALANCE.sizeMax, lab.w + dw)); const h = Math.max(BALANCE.sizeMin, Math.min(BALANCE.sizeMax, lab.h + dh));
		if (w === lab.w && h === lab.h) return;
		const old = lab.cells, oldW = lab.w, oldH = lab.h;
		lab.w = w; lab.h = h; lab.cells = Array(w * h).fill('.');
		for (let y = 0; y < Math.min(oldH, h); y++) for (let x = 0; x < Math.min(oldW, w); x++) lab.cells[y * w + x] = old[y * oldW + x];
		const removingOuterEdge = w < oldW || h < oldH;
		if (removingOuterEdge) {
			for (let x = 0; x < w; x++) { if (lab.cells[x] === 'W') lab.cells[x] = '.'; if (lab.cells[(h - 1) * w + x] === 'W') lab.cells[(h - 1) * w + x] = '.'; }
			for (let y = 0; y < h; y++) { if (lab.cells[y * w] === 'W') lab.cells[y * w] = '.'; if (lab.cells[y * w + w - 1] === 'W') lab.cells[y * w + w - 1] = '.'; }
		}
		lab.spawns = lab.spawns.map((spawn) => ({ ...spawn, x: Math.max(1, Math.min(spawn.x, w - 2)), y: Math.max(1, Math.min(spawn.y, h - 2)) }));
		lab.cursor = { x: Math.min(lab.cursor.x, w - 1), y: Math.min(lab.cursor.y, h - 1) };
		lab.crates = lab.crates.filter((crate) => crate.x < w - 1 && crate.y < h - 1);
		const parsed = parseMap(defOf()); if (parsed.ok) saveDraft(); render(); clearError();
	};
	const transform = (rotate) => {
		const oldW = lab.w, oldH = lab.h, newW = rotate ? oldH : oldW, newH = rotate ? oldW : oldH;
		const cells = Array(newW * newH);
		for (let y = 0; y < oldH; y++) for (let x = 0; x < oldW; x++) {
			const nx = rotate ? oldH - 1 - y : oldW - 1 - x, ny = rotate ? oldW - 1 - x : y;
			const ch = lab.cells[y * oldW + x];
			cells[ny * newW + nx] = ch === '/' ? '\\' : ch === '\\' ? '/' : ch;
		}
		lab.w = newW; lab.h = newH; lab.cells = cells;
		lab.cursor = { x: rotate ? oldH - 1 - lab.cursor.y : oldW - 1 - lab.cursor.x, y: rotate ? oldW - 1 - lab.cursor.x : lab.cursor.y };
		lab.spawns = lab.spawns.map((spawn) => ({
			...spawn,
			x: rotate ? oldH - 1 - spawn.y : oldW - 1 - spawn.x,
			y: rotate ? oldW - 1 - spawn.x : spawn.y,
			// 旋转 180° 是反向，水平镜像则要把东西向对调
			dir: rotate ? (spawn.dir + 2) % 4 : (spawn.dir === 1 ? 3 : spawn.dir === 3 ? 1 : spawn.dir),
		}));
		lab.crates = lab.crates.map((crate) => ({ x: rotate ? oldH - 1 - crate.y : oldW - 1 - crate.x, y: rotate ? oldW - 1 - crate.x : crate.y })).sort((a, b) => a.y - b.y || a.x - b.x);
		const parsed = parseMap(defOf()); if (parsed.ok) saveDraft(); render(); clearError();
	};
	const download = () => {
		const def = defOf(); if (!parseMap(def).ok) { announce('地图有错误，先修复后再导出。'); return; }
		const blob = new Blob([JSON.stringify(def, null, 2)], { type: 'application/json;charset=utf-8' }); const url = URL.createObjectURL(blob);
		const link = document.createElement('a'); link.href = url; link.download = `${def.name.replace(/[\\/:*?"<>|]/g, '_')}.json`; link.click(); URL.revokeObjectURL(url);
	};
	const share = async () => {
		const def = defOf(); if (!parseMap(def).ok) { announce('地图有错误，先修复后再分享。'); return; }
		const hash = `#m=${encodeBase64Url(JSON.stringify(def))}`;
		if (hash.length > MAX_LINK_CHARS) { announce('分享链接超过 2048 字符，请缩短地图名或下载 JSON。'); return; }
		const url = `${location.origin}${location.pathname}${hash}`;
		json.value = url;
		try { await navigator.clipboard.writeText(url); announce('分享链接已复制，并显示在文本框。'); }
		catch { json.value = url; json.focus(); json.select(); announce('自动复制失败，已选中链接，请手动复制。'); }
	};
	const open = () => { root.hidden = false; if (!lab.cells.length) reset(); else render(); };
	const clearError = () => {
		if (check.querySelector('.is-bad')) {
			const parsed = parseMap(defOf());
			if (parsed.ok) render();
		}
	};
	const syncName = () => {
		if (!nameInput) return;
		lab.name = nameInput.value.slice(0, 40);
		const parsed = parseMap(defOf());
		if (parsed.ok) saveDraft();
		render();
	};
	const fromLocation = () => {
		if (!location.hash.startsWith('#m=')) return false;
		open(); const encoded = location.hash.slice(3);
		if (encoded.length > MAX_LINK_CHARS) showErrors(['分享链接超过 2048 字符']);
		else try { const text = decodeBase64Url(encoded); if (new TextEncoder().encode(text).byteLength > MAX_FILE_BYTES) showErrors(['分享地图超过 8 KiB']); else importText(text); } catch (error) { showErrors([error.message || '分享链接无效']); }
		return true;
	};
	const restore = () => { if (lab.lastValid) apply(clone(lab.lastValid)); };

	brushes.addEventListener('click', (event) => { const button = event.target.closest('[data-brush]'); if (button) { lab.brush = button.dataset.brush; renderBrushes(); clearError(); } });
	canvas.addEventListener('pointerdown', (event) => { const hit = lab.board?.hitTest(event.clientX, event.clientY); if (hit) { lab.cursor = hit; paint(hit.x, hit.y); clearError(); } });
	canvas.addEventListener('keydown', (event) => {
		const delta = { ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowDown: [0, 1], ArrowLeft: [-1, 0] }[event.key];
		if (delta) { event.preventDefault(); lab.cursor = { x: Math.max(0, Math.min(lab.w - 1, lab.cursor.x + delta[0])), y: Math.max(0, Math.min(lab.h - 1, lab.cursor.y + delta[1])) }; lab.board?.setCursor?.(lab.cursor); announce(`光标 ${lab.cursor.x + 1} 列，第 ${lab.cursor.y + 1} 行。按 Enter 或空格使用当前画笔。`); }
		else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); paint(lab.cursor.x, lab.cursor.y); clearError(); }
	});
	root.addEventListener('click', (event) => {
		if (event.target.closest('#ct-lab-json, #ct-lab-name, #ct-lab-file')) return;
		const button = event.target.closest('[data-act]'); if (!button) return;
		switch (button.dataset.act) {
			case 'spawn-a': case 'spawn-b': case 'crate': lab.brush = lab.brush === button.dataset.act ? 'W' : button.dataset.act; renderBrushes(); break;
			case 'w-minus': resize(-1, 0); break; case 'w-plus': resize(1, 0); break; case 'h-minus': resize(0, -1); break; case 'h-plus': resize(0, 1); break;
			case 'clear': reset(); break; case 'restore': restore(); break;
			case 'copy': json.focus(); json.select(); navigator.clipboard?.writeText(json.value).catch(() => announce('复制失败，请手动复制已选中的 JSON。')); break;
			case 'share': share(); break;
			case 'import': importText(json.value); break; case 'mirror': transform(false); break; case 'rotate': transform(true); break; case 'download': download(); break;
		}
	});
	file?.addEventListener('change', async () => { const chosen = file.files?.[0]; if (!chosen) return; if (chosen.size > MAX_FILE_BYTES) showErrors(['导入文件不能超过 8 KiB']); else importText(await chosen.text()); file.value = ''; });
	nameInput?.addEventListener('input', syncName);
	json.addEventListener('input', () => announce('文本已修改。按“导入”校验并应用，失败不会覆盖现有地图。'));
	playButton.addEventListener('click', () => { const def = defOf(); if (!parseMap(def).ok) return; root.hidden = true; onPlay(clone(def)); });
	root.querySelector('#ct-lab-close')?.addEventListener('click', () => { root.hidden = true; onClose(); });
	reset();
	return { open, fromLocation };
}
