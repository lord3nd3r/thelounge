# Resume Checkpoint

- Branch: `dev/local-development`
- Last verified date: 2026-12-24
- Node / Yarn: Node `v22.23.2`, `corepack yarn@1.22.22`

## Latest Milestone Completed: Phase 3 Core — Isolated Scripting Engine

Implemented a production-grade, WASM-isolated native scripting engine under `server/plugins/scripting/` using `quickjs-emscripten@0.32.0` (never relying on Node.js `vm`):

- **Architecture doc**: `docs/scripting-architecture.md`
- **Shared types**: `shared/types/scripting.ts`, `shared/types/socket-events.d.ts`
- **Backend modules**:
  - `server/plugins/scripting/sandbox.ts` — per-script QuickJS WASM runtimes with 8 MiB memory limit (16 MiB cap), 512 KiB stack limit, 500 ms interrupt deadline (2000 ms cap), zero Node globals, frozen `lounge` API, and side-effect-free syntax validation.
  - `server/plugins/scripting/permissions.ts` — least-privilege permission model (`irc:send`, `irc:command`, `irc:raw`, `timers`, `storage`, `events:raw`, `scripts:ipc`).
  - `server/plugins/scripting/rateLimiter.ts` — per-script and per-user token-bucket IRC rate limiter + recursion depth guard.
  - `server/plugins/scripting/storage.ts` — per-user isolated atomic JSON persistence (`<THELOUNGE_HOME>/scripts/<safe-user-key>/`) with path traversal protection and quotas (in-memory only in public mode).
  - `server/plugins/scripting/eventBridge.ts` — non-invasive IRC event bridge for all 19 event types with network/channel/nick/contains/safe-regex filtering.
  - `server/plugins/scripting/scriptManager.ts` — per-`Client` lifecycle manager with server-side timers (running while browser is closed), same-user IPC bus, audit/execution log ring buffer, auto-disable on repeated errors/OOM, and `emergencyStopAll()`.
  - `server/plugins/scripting/index.ts` — module exports.
- **Server integration**: `server/client.ts` and `server/server.ts` wired with `ScriptManager`, IRC event bridge, `INPUT` hook, cleanup on `quit()`, and authenticated Socket.IO management events.
- **Tests**: `test/plugins/scripting/storageAndFiltersTest.ts` and `test/plugins/scripting/scriptingEngineTest.ts` (11 tests across 2 files).

## Verification Results

- `corepack yarn@1.22.22 test:types`: **PASS**
- `corepack yarn@1.22.22 lint`: **PASS** (stylelint, eslint-config-prettier, prettier, eslint — 0 errors, 0 warnings)
- `corepack yarn@1.22.22 build`: **PASS** (Vite client + TypeScript server)
- `corepack yarn@1.22.22 vitest run --exclude test/plugins/storage.ts --exclude test/plugins/link.ts`: **PASS — 60 test files, 461 tests passed** (existing plugin, customization, and core suites untouched; the 2 external-fetch files still time out on external URLs as previously noted).

## Next Recommended Steps

1. Build **Phase 4 — Script Editor, Add-on Manager & Permission Management UI** on top of the new `scripts:*` Socket.IO events.
2. Expand **Phase 2 — Context Menus** to additional targets (nicklist, messages, URLs, network list, backgrounds) with nested submenus and script execution actions.
3. Complete remaining Phase 6 live verification items (live oper WHOIS, reverse-proxy review, Windows/macOS checks).
