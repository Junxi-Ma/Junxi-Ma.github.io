// 打包入口：把引擎、机器人、房间内核与联机层合成一个 IIFE（全局 Katan）。
export { RoomCore, genRoomCode, publicRoom } from './local-room.js';
export { CloudSession } from './net.js';
export { randomId, randomInt, randomUUID } from './shim-crypto.js';
export { BOT_PROFILES, getBotProfile, DEFAULT_BOT_DIFFICULTY } from './bots/profiles.js';
