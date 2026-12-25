# Local development status

## Completed

- Repository audit and prior fixes are preserved on `dev/local-development`.
- Declarative customizable user/channel context menus, custom aliases, and context variables are implemented. User templates cannot execute JavaScript. Built-in and package commands retain precedence.
- Search results now request surrounding SQLite history, open the channel, merge the messages into channel history, and scroll to the matching IRC msgid or timestamp.
- The search history query returns up to 100 stored messages before and after the selected timestamp.
- Customization batch commit: `73ddc9ca` (`feat: add declarative user customizations`). Search-navigation batch commit: `2e17bc7d` (`feat: jump from search results to channel history`). Integration-test/settings-bound commit: `29b77259` (`test: cover custom command dispatch and menus`).
- Added focused coverage for alias expansion, built-in precedence, chained aliases, and custom menu command dispatch; server rejects customization settings larger than 32 KiB.
- The original brief search covered repository docs and nearby project docs; no brief was found.
- Static security review notes: link prefetching is explicitly documented as an SSRF risk and defaults off; upload tokens are one-use with 60-second expiry and configured file-size limits; authenticated session lists expose derived session identifiers for revocation.
- Production dependency hardening: updated Busboy, Cheerio, Express, node-forge, and Socket.IO; pinned patched transitive releases for `proxy-addr`, Express parser/path matching, Socket.IO parser/WebSocket, IRC SOCKS IP parsing, and cache/parser dependencies. `server/plugins/uploader.ts` now uses Busboy 3's exported instance type.
- A follow-up patch updated Busboy, node-forge, qs, semver, the IRC SOCKS IP parser, and `file-type` to patched releases. `file-type` 21.3.2 is loaded through `load-esm` so the CommonJS server remains compatible with Node 22.0+.
- Latest local Yarn audit: 247 production dependencies, **0 high, 0 critical, 0 low, and 6 moderate advisories**, all on Cheerio's `css-what` 6.x tree. Its patched 8.x line is ESM-only and incompatible with the repository's Node 22.0+ support floor. In current application call sites, Cheerio selectors are fixed string literals, not derived from remote page content or user input; the selector-parser findings therefore have no identified attacker-controlled input path. Revisit if selectors become dynamic or Node's support floor changes.
- Dependency-hardening commits: `14cd40c3` and `c57c0433`. Additional ESM migration and security hardening are currently uncommitted; review and commit locally after final verification.
- Static session/upload review: session auth uses random 64-byte bearer tokens stored as SHA-512 hashes. The authenticated session list returns those hashes for revocation; a leaked hash can revoke its session but cannot authenticate. Upload tokens are one-use, expire after 60 seconds, are limited to one pending token per socket, and are cleared on disconnect. Upload size remains configurable and defaults to 10 MiB.
- Static customization review: JSON is bounded to 32 KiB, alias and variable input is bounded, and template expansion is data-only. Push subscriptions now require HTTPS, cap endpoint length at 2048 and key fields at 256, and validate base64url characters. The shared `load-esm` helper replaces a `new Function` loader for Web Push and file-type.
- Login attempts now have an in-memory per-IP/username limiter: five attempts per 15-minute window, 15-minute cooldown after repeated failures, and at most three simultaneous checks. The map is capped at 10,000 entries; usernames are capped at 255 characters, passwords at 1024, and supplied session tokens at 256. The limiter uses `getClientIp`; `reverseProxy` must only be enabled behind a trusted proxy or clients can spoof the forwarded address.

## Verification

- Before dependency hardening, full `corepack yarn@1.22.22 test`: **476 tests passed in 57 files**.
- After dependency hardening, `corepack yarn@1.22.22 test:types`, `corepack yarn@1.22.22 lint`, and `corepack yarn@1.22.22 build`: passed. Focused customization, settings sync, search, SQLite, and IRC lifecycle coverage: **33 tests passed in 6 files**.
- After dependency hardening, all tests except the two external-fetch test files passed: **444 tests in 55 files**.
- After the file-type, upload-token, push-subscription, and login-throttle changes, the local suite excluding the two external-fetch files passed **450 tests in 58 files**; type checks, full lint, production build, and `git diff --check` passed.
- Full post-update Vitest was attempted. Two tests that fetch external URLs timed out because this environment cannot reach their external test endpoints: `test/plugins/storage.ts` (“should store the thumbnail”) and `test/plugins/link.ts` (“should be able to fetch basic information about URLs”). The other tests shown passed. Run those two in an environment with network access; do not treat this as a passing full suite.
- Prettier check passed for `server/plugins/uploader.ts` and `package.json`; full repository lint passed. Production build passed.
- Browser acceptance and native Windows/macOS checks have not been run.

## Remaining requirements and verification

1. Locate the original project brief. No brief or phase plan was found in the checkout or conversation; acceptance criteria may therefore be incomplete.
2. Verify settings persistence/sync and menu ergonomics in a browser. Settings sync/local persistence, alias arguments, built-in precedence, bounded alias chains, context-variable expansion, and menu command dispatch now have focused tests.
3. Decide from the brief whether the data-only templates satisfy “scripting architecture.” If executable scripting is required, specify sandbox, permissions, lifecycle, compatibility, and errors before adding it.
4. **IRC operator WHOIS/IP needs live verification** with authorized operator and ordinary-user accounts on the intended daemon. Simulated 338/378 and IPv4/IPv6 rendering tests pass; daemon policy may hide addresses.
5. Finish the security review by checking production reverse-proxy configuration and reviewing customization persistence/sync and the ipinfo.io link. Dependency audit has 0 high/critical/low and 6 moderate advisories, all in `css-what`; see the completed dependency review above. Link preview code documents an SSRF risk and is disabled by default (`defaults/config.js`). Session, upload, push, and login-throttle findings are recorded above.
6. Browser and Windows/macOS verification remain outstanding.

## Architecture

- Menus: `client/js/helpers/contextMenu.ts`, displayed by `client/components/ContextMenu.vue`.
- Settings: `client/js/settings.ts`, `client/components/Settings/General.vue`, and the shared settings path in `client/components/Windows/Settings.vue` / `server/server.ts`.
- Alias dispatch: `server/client.ts`; bounded template helpers: `server/plugins/inputs/customization.ts`; built-ins/package commands: `server/plugins/inputs/index.ts`.
- Search click flow: `client/components/Windows/SearchResults.vue` emits `history:around`; SQLite retrieval is in `server/plugins/messageStorage/sqlite.ts`; server/client socket handling is in `server/server.ts`, `server/client.ts`, and `client/js/socket-events/history_around.ts`; `client/components/MessageList.vue` scrolls to the selected time/msgid.
- WHOIS rendering: `client/components/MessageTypes/whois.vue`; simulated coverage: `test/client/js/whoisTest.ts`.

## Constraints

- Keep commits and artifacts local. Do not push, publish, or deploy.
- Preserve branch and prior commits. Current handoff edits are uncommitted; keep any follow-up commit local.
- Never evaluate user-provided JavaScript in customization without a separately defined and reviewed security model.

## Resume checkpoint

The immediate next action is to review and locally commit pending login-throttle changes and tests after final verification. Then run the two external-fetch tests where outbound access is available, and complete browser/native verification when those environments are available. IRC operator WHOIS/IP remains specifically **unverified live**.
