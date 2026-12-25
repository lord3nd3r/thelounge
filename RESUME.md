# Resume Checkpoint

- Branch: `dev/local-development` (strictly local — not pushed)
- Last verified date: 2026-12-24
- Node / Yarn: Node `v22.23.2`, `corepack yarn@1.22.22`

## Latest Milestone Completed: Phase 6 — Security Audit, Compatibility, Stability & Release Docs

- **Security Hardening Fixes**:
  - Fixed trailing DNS root-dot SSRF bypass in `server/plugins/scripting/httpClient.ts` (`https://localhost./`, `*.localhost.`, `*.local.`, `*.internal.`).
  - Blocked prototype-pollution variable keys (`__proto__`, `constructor`, `prototype`) and switched persisted variable serialization to `Object.create(null)` in `server/plugins/scripting/storage.ts`.
  - Confirmed zero `v-html` / `innerHTML` across all new Vue components.
- **New Automated Test Suites**:
  - `test/plugins/scripting/securityAndIsolationTest.ts` (multi-user isolation, path traversal, QuickJS sandbox isolation, prototype pollution, CRLF/NUL injection, ReDoS, SSRF edge cases, invalid dialog controls).
  - `test/plugins/scripting/pluginCompatibilityTest.ts` (existing plugin `/np` precedence over custom aliases, alias-to-plugin delegation, crashing script isolation).
  - `test/plugins/scripting/stabilityTest.ts` (120-event burst with rate limiting, infinite-loop timeout, 5-error auto-disable, server-side background timer persistence, `emergencyStopAll()` recovery).
- **Documentation Added**:
  - `docs/scripting-guide.md` (end-user & script-author guide).
  - `docs/release-and-upgrade.md` (deployment, backup/rollback, reverse proxy, upstream mergeability, manual checklist).

## Verification Results

- `corepack yarn@1.22.22 test:types`: **PASS** (0 errors)
- `corepack yarn@1.22.22 lint`: **PASS** (stylelint, eslint-config-prettier, prettier, eslint — 0 errors, 0 warnings)
- `corepack yarn@1.22.22 build`: **PASS** (Vite 8 client + TypeScript server)
- `corepack yarn@1.22.22 vitest run --exclude test/plugins/storage.ts --exclude test/plugins/link.ts`: **PASS — 71 test files, 499 tests passed**.

## Remaining Manual Live-Environment Checks

1. Live IRCd oper WHOIS (numeric 338/378 IPv4/IPv6) verification with an authorized oper account.
2. External-fetch Vitest files (`test/plugins/storage.ts` and `test/plugins/link.ts`) in an environment where their external test targets respond.
3. Cross-platform browser/mobile ergonomics & live reverse-proxy WebSocket verification.
