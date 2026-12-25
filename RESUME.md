# Resume Checkpoint

- Branch: `dev/local-development`
- Last verified date: 2026-12-24
- Node / Yarn: Node `v22.23.2`, `corepack yarn@1.22.22`

## Latest Milestone Completed: Phase 4 — Declarative Custom Dialogs, Custom Panels & Notifications Framework

- **Strict Declarative Schema (13 Safe Control Types, Zero Raw HTML)**: `shared/types/scripting.ts` and `server/plugins/scripting/dialogs.ts` define and validate `heading`, `paragraph`, `divider`, `text`, `textarea`, `checkbox`, `radio`, `select`, `button`, `tabs`, `table`, `list`, and `progress` with strict bounds (max 5 open dialogs/user, 60 controls/dialog, 200 table rows / 10 columns, 100 list items, 8 tabs, 50 options, bounded string lengths).
- **Least-Privilege Permission & Sandbox API**: Added `"ui:dialogs"` permission (default off) and frozen `lounge.ui` (`openDialog`, `updateDialog`, `closeDialog`, `notify`) inside QuickJS WASM, plus rate-limited toast notifications and `DIALOG` event round-trip (`submit`, `action`, `change`, `close`) with automatic cleanup on script disable/delete/error/`emergencyStopAll()`/dispose.
- **Socket.IO Sync Across Devices**: Wired `scripts:dialogs`, `scripts:dialog:open`, `scripts:dialog:update`, `scripts:dialog:close`, `scripts:notify`, `scripts:dialogs:list`, `scripts:dialog:interact`, and `scripts:dialog:close` in `server/server.ts` with active dialog re-sync on browser reconnect.
- **Safe Vue 3 Renderer & Editor Integration**: Added `DialogControlList.vue` (zero `v-html`), `ScriptDialogOverlay.vue` (modal + dockable/floating panel, mobile drawer), `ScriptNotifications.vue` (auto-dismissing toasts), mounted globally in `App.vue`, plus `DialogsTab.vue` (open dialog management + safe JSON schema preview), `ApiDocsTab.vue` `lounge.ui` docs, and a one-click "Moderation Panel Dialog" starter script.

## Previous Milestones Completed

- **Phase 2 Expanded**: 8 context menu scopes, 3-level nested submenus, `when` conditions, multi-command actions, `scripts:invoke` -> `MENU` event, enhanced scoped/multi-command aliases, and `/` autocomplete.
- **Phase 4 UI**: Built-in Script Editor (CodeMirror 6), Add-on Manager, Permission Management, Import/Export, Variables, Timers, Logs, and API Docs (`/scripts`).
- **Phase 3 Core**: QuickJS WASM isolated scripting engine under `server/plugins/scripting/`.

## Verification Results

- `corepack yarn@1.22.22 test:types`: **PASS**
- `corepack yarn@1.22.22 lint`: **PASS** (stylelint, eslint-config-prettier, prettier, eslint — 0 errors, 0 warnings)
- `corepack yarn@1.22.22 build`: **PASS** (Vite 8 client + TypeScript server)
- `corepack yarn@1.22.22 vitest run --exclude test/plugins/storage.ts --exclude test/plugins/link.ts`: **PASS — 65 test files, 478 tests passed** (the 2 pre-existing external-fetch files remain excluded as previously noted).

## Next Recommended Steps

1. Implement **Phase 5 — Quality-of-Life & Compatibility** features (custom toolbar buttons, keyboard shortcuts, regex highlight/notification rules, permission-controlled SSRF-safe HTTP/webhooks, and mIRC/HexChat compatibility helpers & migration guides).
2. Complete **Phase 6 — Verification, Testing & Release Readiness** (rerun external-fetch tests where targets respond, live oper WHOIS check, reverse-proxy review, Windows/macOS cross-platform check, full security audit).
