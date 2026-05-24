# Steam Account Calculator

## 项目概述

纯前端 Steam 账号价值计算器，风格参考 SteamDB Calculator。无需后端，可直接部署到 GitHub Pages 或任何静态托管。

## 文件结构

- `index.html` — 页面结构，包含搜索区、结果区（Profile / Steam ID 面板 / 统计面板 / 游戏表格）、设置弹窗
- `style.css` — 全部样式，Steam 深色主题（`--bg-primary: #171d25`），响应式适配 640px 断点
- `app.js` — 核心逻辑：Steam API 调用、价格批量获取与缓存、Steam ID 转换（Steam2/Steam3/Short URL/CS2 Friend Code）、MD5 实现、结果渲染
- `i18n.js` — 国际化（en / zh-CN / zh-TW / ja / ko），包含 `CURRENCIES` 汇率表和 `t()` 翻译函数
- `server.js` — 本地开发用的 Node.js 代理服务器（解决 CORS）
- `cf-worker-proxy.js` — Cloudflare Workers 代理脚本（生产部署用）

## 架构要点

- **无框架**：纯 Vanilla JS，DOM 操作用 `$()` / `$$()` 简写
- **i18n 机制**：HTML 元素用 `data-i18n` 属性标记，`renderUI()` 统一翻译；`input` 元素翻译 `placeholder`，其余翻译 `textContent`
- **价格缓存**：按币种存 localStorage（`prices-{cc}`），批次 30 个 appid 查询 Steam Store API，间隔 300ms 防限流
- **配置持久化**：所有设置存 localStorage，key 前缀 `steam-calc-`
- **CORS 代理**：本地自动用 `/proxy?url=`（server.js），非本地默认用 `allorigins`；可在设置中自定义
- **Steam ID 转换**：`computeSteamIds()` 计算全部 ID 格式；CS2 Friend Code 使用 MD5 哈希 + 位交错 + 字节翻转 + Base32 编码（`md5bytes()` 为纯 JS 实现）
- **私密资料处理**：`getOwnedGames` 抛 `'private'` 时走 `renderPrivateProfile()`，仍显示头像、Steam ID 面板和隐私设置引导

## 开发命令

```bash
# 本地开发（启动代理服务器，默认 3000 端口）
node server.js

# 纯静态打开（需配置外部 CORS 代理）
# 直接浏览器打开 index.html
```

## 修改注意事项

- 添加新的 UI 文本时，必须同时在 `i18n.js` 的所有 5 个语言中添加翻译
- `renderResults()` 和 `renderPrivateProfile()` 都需要调用 `renderSteamIdInfo()` 确保 Steam ID 面板显示
- `.steamid-section` CSS 默认 `display: none`，JS 中必须用 `style.display = 'block'` 覆盖（不能用空字符串）
- 游戏封面图使用 `capsule_sm_120.jpg`（120x45px），加 `loading="lazy"` 和 `onerror` 降级
- Steam API 需要用户自备 API Key，存于 localStorage
