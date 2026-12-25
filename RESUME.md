# Resume Checkpoint

- Branch: `dev/local-development`
- Last verified date: 2026-12-24
- Node / Yarn: Node `v22.23.2`, `corepack yarn@1.22.22`

## Latest Milestone Completed: Advanced Context Menus & Enhanced Custom Aliases

- **8 Context Menu Scopes**: `user`, `nicklist`, `channel`, `query`, `message`, `network`, `url`, and `chat` (chat window / channel background), wired across `MessageList.vue`, `ChatUserList.vue`, `Username.vue`, and `ContextMenu.vue`.
- **Nested Submenus & Rich Menu Features**: `ContextMenuList.vue` renders up to 3 levels of nested submenus with hover/click-to-expand and viewport-edge flip, separators, allowlisted safe icons, dynamic template labels, conditional visibility (`when`: `network`, `channel`, `nick`, `notSelf`, `selfOnly`, `requireOp`, `requireHalfOp`, `requireVoice`, `requireOper`, `hasUrl`, `hasText`), and sequential multi-command execution (up to 10 commands).
- **Script Invocation Bridge (`scripts:invoke` -> `MENU`)**: Context menu entries can trigger isolated QuickJS scripts via authenticated `scripts:invoke` Socket.IO events delivered to `lounge.on("MENU", {action, scope}, ...)`, respecting permissions, rate limits, recursion guards, and timeouts.
- **Enhanced Custom Aliases & `/` Autocomplete**: `server/plugins/inputs/customization.ts` and `server/client.ts` support rich scoped/multi-command alias objects alongside 100% backward-compatible flat strings, and `client/js/helpers/customAliases.ts` + `client/js/autocompletion.ts` expose matching custom aliases in `/` command autocomplete.
- **Script Editor UI Updated**: `PopupsTab.vue` and `AliasesTab.vue` updated to configure all 8 scopes, conditions, multi-commands, and script `MENU` actions.

## Previous Milestones Completed

- **Phase 4 UI**: Built-in Script Editor (CodeMirror 6), Add-on Manager, Permission Management, Import/Export, Variables, Timers, Logs, and API Docs (`/scripts`).
- **Phase 3 Core**: QuickJS WASM isolated scripting engine under `server/plugins/scripting/`.

## Verification Results

- `corepack yarn@1.22.22 test:types`: **PASS**
- `corepack yarn@1.22.22 lint`: **PASS** (stylelint, eslint-config-prettier, prettier, eslint — 0 errors, 0 warnings)
- `corepack yarn@1.22.22 build`: **PASS** (Vite client + TypeScript server)
- `corepack yarn@1.22.22 vitest run --exclude test/plugins/storage.ts --exclude test/plugins/link.ts`: **PASS — 63 test files, 472 tests passed** (the 2 pre-existing external-fetch files remain excluded as previously noted).

## Next Recommended Steps

1. Build **Phase 4 — Declarative Custom Dialogs** framework for scripts (allowing scripts to open safe, declarative modal forms/tables and receive user input via isolated events).
2. Implement **Phase 5 — Quality-of-Life & Compatibility** features (custom toolbar buttons, keyboard shortcuts, regex highlight/notification rules, permission-controlled SSRF-safe HTTP requests, and mIRC/HexChat migration helpers).
3. Complete Phase 6 live verification items (live oper WHOIS, reverse-proxy review, Windows/macOS checks).
