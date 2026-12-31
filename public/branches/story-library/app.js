import { books } from './books.js';
import { getSupabase } from '/assets/js/supabase.js';
const $ = (id) => document.getElementById(id);
const reader = $('reader'), auth = $('auth-dialog'), archive = $('archive'), game = $('game'), stage = document.querySelector('.stage');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const safeGet = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const safeSet = (key, value) => { try { localStorage.setItem(key, value); return true; } catch { return false; } };
let index = 0, user = null, sb = null, mode = 'login', opening = false, pendingLoad = null, writeDraining = false;
const pendingWrites = new Map();
const book = () => books[index];
const displayName = u => u?.user_metadata?.display_name || u?.email?.split('@')[0] || '读者';
const localPrefix = (id, owner = user?.id || 'guest') => owner === 'guest' ? 'pz_save_guest_' : 'pz_save_' + owner + '_';
function toast(message) { $('toast').textContent = message; setTimeout(() => $('toast').textContent = '', 2600); }

function renderBook() {
  const b = book();
  $('jacket').src = b.cover;
  $('jacket').alt = b.title + '文游封面插画';
  $('title').textContent = b.title;
  $('type').textContent = b.type;
  $('author').textContent = b.author;
  $('blurb').textContent = b.blurb;
  $('time').textContent = b.time;
  $('ends').textContent = b.ends;
  $('number').textContent = String(index + 1).padStart(2, '0');
  $('count').textContent = '藏书 ' + String(index + 1).padStart(2, '0') + ' / ' + String(books.length).padStart(2, '0');
  $('fly-title').textContent = b.title;
  const prefix = localPrefix(b.id);
  const hasSave = ['auto', '1', '2', '3'].some(key => safeGet(prefix + key) || safeGet('pz_save_' + key));
  $('read-text').textContent = hasSave ? '接着读' : '翻开这本书';
  $('open-game').setAttribute('aria-label', '翻开《' + b.title + '》');
  $('prev').hidden = $('next').hidden = books.length < 2;
}
function setUser(u) {
  user = u;
  $('identity').textContent = u ? displayName(u) : '登录 / 注册';
  $('account').setAttribute('aria-label', u ? '退出 ' + displayName(u) : '登录 / 注册');
  renderBook();
}
function updateAuth() {
  const registering = mode === 'register';
  $('auth-title').textContent = registering ? '创建你的书签' : '欢迎回来';
  $('submit-auth').textContent = registering ? '注册账号' : '登录';
  $('switch-auth').textContent = registering ? '已有账号，登录' : '还没有账号？创建一个';
  $('nickname-label').hidden = !registering;
  $('password').autocomplete = registering ? 'new-password' : 'current-password';
  $('auth-message').textContent = '';
}
function showAuth() { mode = 'login'; updateAuth(); auth.showModal(); $('email').focus(); }
$('account').addEventListener('click', async () => {
  if (!user) { showAuth(); return; }
  await sb?.auth.signOut();
});
$('switch-auth').addEventListener('click', () => { mode = mode === 'login' ? 'register' : 'login'; updateAuth(); });
$('auth-form').addEventListener('submit', async e => {
  e.preventDefault();
  const button = $('submit-auth'), message = $('auth-message');
  button.disabled = true; message.textContent = '正在连接书柜…';
  try {
    sb ||= await getSupabase();
    if (!sb) throw Error('Supabase 暂时无法连接。');
    const email = $('email').value.trim(), password = $('password').value;
    if (mode === 'register') {
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: { display_name: $('nickname').value.trim() || null } } });
      if (error) throw error;
      if (!data.session) { message.textContent = '注册链接已发送，请先查收邮箱，再回来登录。'; return; }
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
    auth.close(); toast('书签已落在你名下。');
  } catch (error) {
    const text = String(error?.message || error);
    message.textContent = /Invalid login/i.test(text) ? '邮箱或密码不正确。' : /already registered/i.test(text) ? '这个邮箱已经注册，请登录。' : /Email not confirmed/i.test(text) ? '请先在邮箱中确认账号。' : /Failed to fetch|NetworkError/i.test(text) ? '暂时连不上书柜。检查网络后重试。' : text;
  } finally { button.disabled = false; }
});
document.querySelectorAll('dialog .close').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
$('prev').addEventListener('click', () => turn(-1));
$('next').addEventListener('click', () => turn(1));
function turn(direction) {
  if (books.length < 2 || opening) return;
  index = (index + direction + books.length) % books.length;
  renderBook();
}
function frameUrl(b) {
  const url = new URL(b.path, location.href);
  url.searchParams.set('story_user', user?.id || 'guest');
  return url.href;
}
async function openBook(b = book(), loadKey = null) {
  if (opening) return;
  opening = true; pendingLoad = loadKey;
  if (user && loadKey) {
    const currentKey = localPrefix(b.id) + loadKey;
    const olderKey = localPrefix(b.id, 'guest') + loadKey;
    const legacyKey = 'pz_save_' + loadKey;
    if (!safeGet(currentKey)) {
      const guestSave = safeGet(olderKey) || safeGet(legacyKey);
      if (guestSave) safeSet(currentKey, guestSave);
    }
  }
  safeSet('story-last:' + (user?.id || 'guest'), b.id);
  stage.classList.add('turning');
  const rect = $('open-game').getBoundingClientRect();
  stage.style.setProperty('--dx', (innerWidth / 2 - rect.left - rect.width / 2) + 'px');
  stage.style.setProperty('--dy', (innerHeight / 2 - rect.top - rect.height / 2) + 'px');
  stage.style.setProperty('--zoom', String(Math.max(2.2, innerWidth / (rect.width || 1))));
  const finish = () => {
    $('reader-title').textContent = b.title;
    $('sync').textContent = user ? '已登录，自动存入云端' : '本机书签';
    game.innerHTML = '';
    const iframe = document.createElement('iframe');
    iframe.title = b.title + '文游';
    iframe.allow = 'autoplay';
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals');
    iframe.src = frameUrl(b);
    game.append(iframe);
    reader.showModal();
    stage.classList.remove('turning');
    opening = false;
  };
  if (reducedMotion) finish(); else setTimeout(finish, 650);
}
function closeBook() {
  if (!reader.open) return;
  reader.classList.add('closing');
  setTimeout(() => {
    reader.close();
    reader.classList.remove('closing');
    game.replaceChildren();
    opening = false;
  }, reducedMotion ? 0 : 330);
}
$('read-game').addEventListener('click', () => openBook());
$('open-game').addEventListener('click', () => openBook());
$('close-reader').addEventListener('click', closeBook);
reader.addEventListener('click', e => { if (e.target === reader) closeBook(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && reader.open) closeBook(); });

async function cloudRead(gameId) {
  if (!user || !sb) return [];
  const { data, error } = await sb.from('story_saves').select('save_key,payload,updated_at').eq('game_id', gameId);
  if (error) { console.warn('[纸间] 云存档读取失败', error); $('sync').textContent = '云端暂不可用，本机存档仍在'; return []; }
  return data || [];
}
function postToGame(message) { game.querySelector('iframe')?.contentWindow?.postMessage(message, location.origin); }
window.addEventListener('message', async event => {
  const iframe = game.querySelector('iframe');
  if (event.origin !== location.origin || event.source !== iframe?.contentWindow) return;
  const d = event.data || {};
  if (d.type === 'story-library:ready') {
    if (!book().cloudSaves) return;
    postToGame({ type: 'story-library:cloud-saves', saves: await cloudRead(book().id) });
    if (pendingLoad) { postToGame({ type: 'story-library:load-slot', save_key: pendingLoad }); pendingLoad = null; }
    return;
  }
  if (d.type === 'story-library:local-saves') {
    if (archive.open) renderArchive();
    return;
  }
  if (d.type !== 'story-library:save' || !user || !sb || !book().cloudSaves) return;
  const key = String(d.save_key || '');
  if (!['auto', '1', '2', '3'].includes(key) || !d.payload || typeof d.payload !== 'object') return;
  const gameId = book().id, ownerId = user.id;
  pendingWrites.set(ownerId + ':' + gameId + ':' + key, { user_id: ownerId, game_id: gameId, save_key: key, payload: d.payload, updated_at: new Date().toISOString() });
  if (writeDraining) return;
  writeDraining = true;
  while (pendingWrites.size) {
    const [queueKey, row] = pendingWrites.entries().next().value;
    pendingWrites.delete(queueKey);
    const { error } = await sb.from('story_saves').upsert(row, { onConflict: 'user_id,game_id,save_key' });
    if (user?.id === row.user_id && book().id === row.game_id) $('sync').textContent = error ? '云端同步失败，已保留本机书签' : '刚刚存入云端';
    if (error) console.warn('[纸间] 云存档未能同步', error);
  }
  writeDraining = false;
});
async function renderArchive() {
  const b = book();
  $('archive-title').textContent = '《' + b.title + '》的书签';
  $('archive-tip').textContent = user ? '书签跟账号走，四个位置随时续读。' : '游客书签只存在这台设备。登录可把它们带到账号下。';
  const cloud = user && b.cloudSaves ? await cloudRead(b.id) : [];
  const localKey = localPrefix(b.id);
  $('slots').replaceChildren();
  for (const key of ['auto', '1', '2', '3']) {
    const payload = safeGet(localKey + key) || safeGet('pz_save_' + key);
    const saved = cloud.find(row => row.save_key === key);
    const button = document.createElement('button');
    button.disabled = !payload && !saved;
    const label = document.createElement('span');
    label.textContent = key === 'auto' ? '自动书签' : '手动书签 ' + key;
    const time = document.createElement('small');
    time.textContent = saved ? '云端 · ' + new Date(saved.updated_at).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }) : payload ? '本机 · 点击续读' : '空书页';
    const action = document.createElement('span'); action.textContent = saved || payload ? '续读 →' : '—';
    button.append(label, time, action);
    button.addEventListener('click', () => { archive.close(); openBook(b, key); });
    $('slots').append(button);
  }
  $('import').hidden = !user || !b.cloudSaves;
  $('import').onclick = async () => {
    let count = 0;
    for (const key of ['auto', '1', '2', '3']) {
      const raw = safeGet(localPrefix(b.id, 'guest') + key) || safeGet('pz_save_' + key);
      if (!raw) continue;
      let payload;
      try { payload = JSON.parse(raw); } catch { continue; }
      const { error } = await sb.from('story_saves').upsert({ user_id: user.id, game_id: b.id, save_key: key, payload, updated_at: new Date().toISOString() }, { onConflict: 'user_id,game_id,save_key' });
      if (!error) count++;
    }
    toast(count ? '已把 ' + count + ' 个本机书签带到账号下。' : '没有需要导入的游客书签。');
    renderArchive();
  };
}
$('saves').addEventListener('click', async () => {
  await renderArchive();
  archive.showModal();
});
if (sb = await getSupabase()) {
  const { data } = await sb.auth.getSession();
  setUser(data.session?.user || null);
  sb.auth.onAuthStateChange((_event, session) => {
    const previous = user?.id;
    setUser(session?.user || null);
    if (reader.open && previous !== user?.id) { closeBook(); setTimeout(() => openBook(), 400); }
    if (archive.open) renderArchive();
  });
}
renderBook();
for (let i = 0; i < 34; i++) {
  const speck = document.createElement('i');
  speck.style.left = Math.random() * 100 + '%';
  speck.style.top = Math.random() * 95 + '%';
  speck.style.animationDelay = -Math.random() * 12 + 's';
  speck.style.animationDuration = 7 + Math.random() * 9 + 's';
  $('dust').append(speck);
}
