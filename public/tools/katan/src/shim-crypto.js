// 浏览器 crypto shim：补上 Node 的 randomInt / randomUUID / randomBytes。
// engine.js 只用到 randomInt 与 randomUUID，local-room 用 randomId 生成座位号。
// 拒绝采样保证 [0, max) 上的均匀分布，与 Node randomInt 行为一致。
const c = globalThis.crypto;

export function randomInt(max) {
  if (!Number.isInteger(max) || max <= 0) {
    throw new RangeError('randomInt: max 必须是正整数');
  }
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  let v;
  do {
    c.getRandomValues(buf);
    v = buf[0];
  } while (v >= limit);
  return v % max;
}

export function randomUUID() {
  return c.randomUUID();
}

export function randomBytes(n) {
  const b = new Uint8Array(n);
  c.getRandomValues(b);
  return b;
}

// 座位号 / 房主令牌：只用于标识，不需要密码学强度。
export function randomId(bytes = 8) {
  const b = randomBytes(bytes);
  let s = '';
  for (const x of b) s += (x % 36).toString(36);
  return s;
}
