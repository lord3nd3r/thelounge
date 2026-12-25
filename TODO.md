# The Lounge — Modern IRC Client Fork Development Roadmap & Status

> This repository is an **unofficial, heavily customized fork** of [thelounge/thelounge](https://github.com/thelounge/thelounge) and is not affiliated with or endorsed by the upstream project.

Branch: `dev/local-development`, published to the fork [lord3nd3r/thelounge](https://github.com/lord3nd3r/thelounge) (`master` and `dev/local-development`). Never push to upstream `thelounge/thelounge` without authorization.

## Phase 1 — Foundation

- [x] Repository audit, architecture review, and dedicated development branch (`dev/local-development`).
- [x] Baseline test suite and dependency/security hardening (0 high/critical/low advisories; 6 moderate remaining in Cheerio's `css-what` 6.x with fixed-literal selectors only).
- [x] Upload token & push subscription hardening (`3c57123f`), password auth rate limiting (`9853efb4`).
- [x] Scripting engine architecture, permission model, and isolation design documented in `docs/scripting-architecture.md`.

## Phase 2 — Core Customization & IRC UX

- [x] Declarative user/channel context menus, custom aliases (`$*`, `$1`…, `{{name}}`), and context variables with built-in and package command precedence (`73ddc9ca`, `b9e57b5f`, `6a7a67e3`).
- [x] Search-result jump-to-history (up to 100 messages before/after selected timestamp, `2e17bc7d`).
- [x] Oper WHOIS IP address rendering for numeric 338/378 IPv4/IPv6 (simulated coverage complete; live oper verification pending).
- [x] Expand context menus to all 8 UI scopes: `user`, `nicklist`, `channel`, `query`, `message`, `network`, `url`, and `chat` (chat window / channel background).
- [x] Support nested submenus (up to 3 levels with viewport-edge clamping & mobile click-to-expand), separators, allowlisted safe icons, conditional visibility (`when`), dynamic labels, multi-command actions, and isolated script execution via `scripts:invoke` -> QuickJS `MENU` event.
- [x] Expand custom aliases with network/channel glob scoping, `minArgs`/`maxArgs`, multi-command execution, and `/` slash-command autocomplete integration (preserving built-in & package precedence).

## Phase 3 — Isolated Native Scripting Engine (Backend Core)

- [x] WASM-isolated QuickJS sandbox runtime (`quickjs-emscripten`) with hard memory limits (8 MiB default / 16 MiB cap), stack limits (512 KiB), strict CPU interrupt timeouts (500 ms default / 2000 ms cap), zero Node.js globals, and frozen `lounge` API (`server/plugins/scripting/sandbox.ts`).
- [x] Least-privilege per-script permission model (`irc:send`, `irc:command`, `irc:raw`, `timers`, `storage`, `events:raw`, `scripts:ipc`) (`server/plugins/scripting/permissions.ts`).
- [x] Token-bucket IRC rate limiter and recursion/re-entrancy depth guards (`server/plugins/scripting/rateLimiter.ts`).
- [x] Per-user isolated server-side persistent storage with path traversal protection, atomic JSON writes, and quotas (`server/plugins/scripting/storage.ts`).
- [x] Per-user `ScriptManager` tied to `Client` lifecycle (server-side scripts & timers run while browser is closed, auto-disable on repeated errors/OOM, emergency kill switch, audit/execution log ring buffer, same-user IPC bus) (`server/plugins/scripting/scriptManager.ts`).
- [x] Non-invasive IRC event bridge exposing `CONNECT`, `DISCONNECT`, `JOIN`, `PART`, `QUIT`, `KICK`, `NICK`, `TEXT`, `ACTION`, `NOTICE`, `PRIVMSG`, `MODE`, `TOPIC`, `INVITE`, `CTCP`, `CTCPREPLY`, `RAW`, `TIMER`, `INPUT` with network/channel/nick/contains/safe-regex filtering (`server/plugins/scripting/eventBridge.ts`).
- [x] Authenticated Socket.IO event wiring for script CRUD, validation, toggle, emergency stop, logs, variables, and timers (`shared/types/scripting.ts`, `shared/types/socket-events.d.ts`, `server/client.ts`, `server/server.ts`).
- [x] Automated Vitest suite covering sandbox isolation, CPU/memory limits, permissions, rate limiting, recursion guards, event filtering, persistence, server-side timers, IPC, error isolation, and multi-user isolation (`test/plugins/scripting/`).

## Phase 4 — Graphical Interface (Script Editor, Add-on Manager & Dialogs)

- [x] Built-in Script Editor UI with CodeMirror 6 JS syntax highlighting, live validation via `scripts:validate`, enable/disable, console & audit log viewer, and emergency stop button (`client/components/Windows/Scripts.vue`, `client/components/Scripts/*`).
- [x] Add-on Manager & Permission Management UI with per-script least-privilege checkboxes, risk badges, persistent variable editor, active timer viewer, Aliases & Popups editors, and API Docs / starter examples.
- [x] Declarative Custom Dialogs, custom panels & toast notifications framework for scripts (13 safe control types, zero raw HTML / zero `v-html`, `ui:dialogs` permission gating, `lounge.ui` sandbox API, `DIALOG` event round-trip, reconnect sync, and `DialogsTab` schema preview).
- [x] Script & configuration import/export (`.js` and `.json` single script & full backup bundles with permission review preview and disabled-by-default safety).

## Phase 5 — Advanced Functionality & Compatibility

- [x] Permission-controlled HTTP requests / webhook support (`net:http`, SSRF-protected DNS/IP blocking, `redirect: "manual"`, rate limiting, `lounge.http` -> `HTTP_RESPONSE`).
- [x] mIRC & HexChat scripting compatibility translator (`shared/scripting/mircTranslator.ts`), `.mrc`/`.ini` importer in `ScriptsTab.vue`, and `docs/mirc-hexchat-compatibility.md`.
- [x] Quality-of-life improvements: synchronized `customToolbarButtons` (`Chat.vue`), `customKeybindings` (`keybinds.ts`), ReDoS-safe `customHighlightRules` (`msg.ts`), and visual **Shortcuts & QoL** manager (`QolTab.vue`).

## Phase 6 — Verification, Testing & Release Readiness

- [ ] Rerun the two external-fetch Vitest files (`test/plugins/storage.ts` and `test/plugins/link.ts`) in an environment where their external test targets respond without timing out.
- [ ] Verify oper WHOIS IP address rendering against a live IRCd with an authorized oper account.
- [ ] Browser menu ergonomics and Windows/macOS cross-platform verification.
- [ ] Reverse-proxy header/WebSocket deployment review.
- [x] Full security audit (`securityAndIsolationTest.ts`, SSRF trailing-dot & prototype-key hardening), existing plugin compatibility (`pluginCompatibilityTest.ts`), stability/stress tests (`stabilityTest.ts`), user/developer docs (`docs/scripting-guide.md`, `docs/release-and-upgrade.md`, `docs/mirc-hexchat-compatibility.md`), and starter example scripts.

## Post-Release Follow-ups (Deployed)

- [x] Built-in **Oper** / **OperServ** right-click submenus for nicknames, channels, and networks (Oper WHOIS, WHOWAS, Kill, K/G/Z-Line, Shun, SAJOIN/SAPART/SANICK, OperServ INFO/SESSION/AKILL/KILL/SVSNICK/MODE/KICK/CLEAR/GLOBAL) with confirmation prompts and command preview; per-network oper tracking (`381`, `221`, self `+o`/`-o`); `operMenuMode` setting (`auto`/`always`/`never`); `when.isOper` popup condition and Oper/OperServ preset in **Popups** (`bdb80bfa`).
- [x] Raw oper WHOIS IP extraction across `338`/`378`/`320`/`340`/`616`/`311` formats, keeping both IPs when `338` and `378` arrive together (`bdb80bfa`).
- [x] Active-window WHOIS/WHOWAS (`whoisInActiveWindow`, default on) (`bdb80bfa`).
- [x] Theme support for nested context submenus and the oper confirmation prompt: submenus copy the live computed colors of the themed `#context-menu` (fixes white Oper/OperServ submenus on third-party dark themes such as `thelounge-theme-amoled-fix`), and the prompt mirrors the chat window colors.
- [x] Documentation for the fork: `README.md` Fork Highlights, Oper/WHOIS sections in `docs/scripting-guide.md` and the in-app **Scripts -> API & Examples** tab.
- [x] Live deployment of the custom build to `snek.3nd3r.net` (`/opt/thelounge-custom`, `https://lounge.3nd3r.net`), with the official 4.5.2 `.deb` kept for rollback.
