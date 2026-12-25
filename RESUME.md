# Resume Checkpoint

- Branch: `dev/local-development`
- Last verified date: 2026-12-24
- Node / Yarn: Node `v22.23.2`, `corepack yarn@1.22.22`

## Latest Milestone Completed: Phase 4 — Built-in Script Editor, Add-on Manager & Permission Management UI

Implemented the mIRC-inspired Script Editor & Add-on Manager UI integrated natively into The Lounge's Vue 3 client (route `/scripts` + sidebar footer code icon):

- **Code Editor**: CodeMirror 6 (`codemirror@6.0.2`, `@codemirror/lang-javascript@6.2.5`, `@codemirror/theme-one-dark@6.1.3`) wrapped in `client/components/Scripts/CodeEditor.vue` with automatic textarea fallback in JSDOM/headless environments.
- **Client State & Socket Bridge**: `client/js/scriptsStore.ts`, `client/js/socket-events/scripts.ts`, and `client/js/helpers/scriptsImportExport.ts` wired to all `scripts:*` Socket.IO events.
- **UI Window & Modular Tabs** (`client/components/Windows/Scripts.vue`, `client/components/Scripts/*`, `client/css/scripts.css`):
  - **Scripts (Add-on Manager + Editor)**: search/filter, status/error/permission badges, CodeMirror 6 JS editor, explicit least-privilege permission checkboxes with risk levels, Validate, Save & Reload, Enable/Disable, Delete, single/backup Export, and `.js`/`.json` Import with permission review preview (imported disabled by default).
  - **Aliases**: visual row editor + raw JSON toggle for `customAliases`.
  - **Popups**: visual row editor + raw JSON toggle for `customContextMenus`.
  - **Variables**: server-side persistent script variable editor (`scripts:vars:*`) + declarative `contextVariables`.
  - **Timers**: active server-side timer inspector with per-timer Clear and Refresh.
  - **Console & Logs**: filterable execution & audit log viewer + Clear Logs + Emergency Stop All Scripts.
  - **API & Examples**: built-in `lounge` API reference + one-click starter script examples.
- **Tests**: `test/client/js/scriptsUiTest.ts` (5 Vitest + Vue Test Utils tests in JSDOM).

## Previous Milestone Completed: Phase 3 Core — Isolated Scripting Engine

- WASM-isolated QuickJS runtime (`quickjs-emscripten@0.32.0`) under `server/plugins/scripting/`, architecture documented in `docs/scripting-architecture.md`, 11 unit/integration tests under `test/plugins/scripting/`.

## Verification Results

- `corepack yarn@1.22.22 test:types`: **PASS**
- `corepack yarn@1.22.22 lint`: **PASS** (stylelint, eslint-config-prettier, prettier, eslint — 0 errors, 0 warnings)
- `corepack yarn@1.22.22 build`: **PASS** (Vite client + TypeScript server)
- `corepack yarn@1.22.22 vitest run --exclude test/plugins/storage.ts --exclude test/plugins/link.ts`: **PASS — 61 test files, 466 tests passed** (the 2 pre-existing external-fetch files still time out on external URLs as previously noted).

## Next Recommended Steps

1. Expand **Phase 2 — Context Menus** to all remaining targets (nicklists, PMs, individual messages, URLs, network lists, channel backgrounds) with nested submenus, separators, icons, conditional visibility, and script execution actions.
2. Build **Phase 4 — Declarative Custom Dialogs** framework for scripts.
3. Complete Phase 6 live verification items (live oper WHOIS, reverse-proxy review, Windows/macOS checks).
