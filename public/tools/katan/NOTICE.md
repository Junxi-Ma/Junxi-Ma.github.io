# 卡坦岛（本站版本）

本站这一版是基于开源项目 **KatanPro** 的前端改造版，不是原项目的部署实例。

## 来源

- 上游仓库：<https://github.com/xhd0728/KatanPro>
- 上游提交：`7a3944f792cd10971282d0d297a12f1ed1cde67f`
- 上游许可：AGPL-3.0-only（见本目录 `LICENSE`）
- 版权：Copyright (C) 2026 Haidong Xin

## 本站改了什么

上游是「Node 常驻服务端 + WebSocket」架构，本站部署在纯静态托管（GitHub Pages）上，没有常驻进程。改造集中在通信与运行时：

| 文件 | 改动 |
|---|---|
| `src/shim-crypto.js` | 新增。用 Web Crypto 补上 Node 的 `randomInt` / `randomUUID` / `randomBytes`，拒绝采样保证无偏 |
| `src/local-room.js` | 新增。从上游 `server.js` 移植房间/对局/机器人调度，去掉 WebSocket、断线托管与 `Timer.unref()`；视角只给真人座位生成，降低同步体积 |
| `src/net.js` | 新增。Supabase 联机层：房主浏览器跑权威内核写 `board_rooms`，玩家操作进 `board_room_actions`，双方走 Realtime 同步 |
| `bridge.js` | 新增。把 `new WebSocket()` 换成兼容对象（`readyState` / `onopen` / `onmessage` / `send`），`app.js` 的渲染逻辑保持不变 |
| `app.js` | 改 7 处：连接层、3 处路由跳转、2 处资源路径、房间列表与 AI 难度目录改为本地数据源 |
| `index.html` / `style.css` | 静态路径相对化、工具页返回胶囊、来源声明；新增「联机开房」开关 |
| `core.js` | 构建产物。由 `src/entry.js` 经 esbuild 打包为 IIFE（全局 `Katan`） |

**去掉的功能**：服务器端大模型 AI（前端无密钥，所有难度自动回退规则策略）、房间密码、断线托管、跨重启的房间持久化。

## 许可合规（AGPL-3.0 第 13 条）

本目录同时是本站版本的完整对应源码：`src/` 是改造后的可读源码，`core.js` 是它的构建产物，`LICENSE` 是完整的 AGPL-3.0 文本。任何访问本页的人都可以取得并修改它。

如果你再分发或部署修改版，请同样遵守 AGPL-3.0。

## 商标

卡坦岛（CATAN）是 Catan GmbH 的注册商标。本项目是社区对同一玩法的原创实现，与 CATAN、Catan GmbH、KOSMOS 无关，也未获其认可或授权。游戏规则本身不受版权保护。
