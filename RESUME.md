# Resume Checkpoint

- Branch: `dev/local-development`
- Last verified date: 2026-12-24
- Node / Yarn: Node `v22.23.2`, `corepack yarn@1.22.22`

## Latest Milestone Completed: Phase 5 — mIRC/HexChat Compatibility, SSRF-Safe HTTP & Quality-of-Life Features

- **mIRC & HexChat Compatibility Layer (`shared/scripting/mircTranslator.ts`, `docs/mirc-hexchat-compatibility.md`)**: Translates mIRC aliases (`$1`, `$1-`, `$nick`, `$chan`, `$network`, `$me`), `menu` popups (nested `.Submenu` + `-` separators), and remote `on *:EVENT:...` handlers (`TEXT`, `JOIN`, `PART`, `NOTICE`, `ACTION`, `NICK`, `QUIT`, `KICK`, `INPUT`, etc.) into native Lounge artifacts with transparent warnings for unsupported syntax. Wired `.mrc`/`.ini` file upload & paste preview into `ScriptsTab.vue` (imported scripts start disabled with zero permissions).
- **Permission-Gated, SSRF-Safe HTTPS (`net:http` + `lounge.http`)**: Added `server/plugins/scripting/httpClient.ts` enforcing HTTPS-only, no embedded credentials, DNS resolution check blocking all loopback/RFC1918/CGNAT/link-local/metadata/multicast/IPv6 ULA & IPv4-mapped ranges, `redirect: "manual"`, bounded request (32 KiB) & response (64 KiB) bodies, 5–10 s timeouts, 10 req/min per-script rate limit, and non-blocking `HTTP_RESPONSE` delivery exclusively to the owning script.
- **Quality-of-Life Features (`client/js/helpers/customQol.ts`, `QolTab.vue`)**: Registered 3 bounded (32 KiB) synchronized settings — `customToolbarButtons` (rendered in `Chat.vue` header), `customKeybindings` (global keydown handler in `keybinds.ts` requiring modifiers/F-keys and skipping CodeMirror), and `customHighlightRules` (ReDoS-checked regex/keyword highlight & desktop notification rules integrated into `client/js/socket-events/msg.ts`) — managed via the new **Shortcuts & QoL** tab in `Windows/Scripts.vue`.

## Previous Milestones Completed

- **Phase 4 Dialogs**: 13 declarative safe control types, `ui:dialogs`, `lounge.ui`, `DIALOG` round-trip, `ScriptDialogOverlay`, `ScriptNotifications`, and `DialogsTab`.
- **Phase 2 Expanded**: 8 context menu scopes, 3-level nested submenus, `when` conditions, multi-command actions, `scripts:invoke` -> `MENU` event, enhanced scoped/multi-command aliases, and `/` autocomplete.
- **Phase 4 UI**: Built-in Script Editor (CodeMirror 6), Add-on Manager, Permission Management, Import/Export, Variables, Timers, Logs, and API Docs (`/scripts`).
- **Phase 3 Core**: QuickJS WASM isolated scripting engine under `server/plugins/scripting/`.

## Verification Results

- `corepack yarn@1.22.22 test:types`: **PASS** (0 errors)
- `corepack yarn@1.22.22 lint`: **PASS** (stylelint, eslint-config-prettier, prettier, eslint — 0 errors, 0 warnings)
- `corepack yarn@1.22.22 build`: **PASS** (Vite 8 client + TypeScript server)
- `corepack yarn@1.22.22 vitest run --exclude test/plugins/storage.ts --exclude test/plugins/link.ts`: **PASS — 68 test files, 491 tests passed** (the 2 pre-existing external-fetch files remain excluded as previously noted).

## Remaining Phase 6 Items

1. Full security audit, multi-user isolation & existing plugin compatibility (`irc-now-playing`) verification.
2. Rerun the two external-fetch Vitest files (`test/plugins/storage.ts` and `test/plugins/link.ts`) where external targets respond.
3. Verify oper WHOIS IP address rendering against a live IRCd with an authorized oper account.
4. Browser ergonomics, Windows/macOS cross-platform checks, and reverse-proxy header/WebSocket deployment review.
5. Final user/developer documentation polish and example script pack.
