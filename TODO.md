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

## Verification

- Full `corepack yarn@1.22.22 test`: **476 tests passed in 57 files**. This required local loopback socket access, which the default sandbox denied; the local test run completed successfully with that access.
- Client/test TypeScript, ESLint, stylelint, Prettier, production build, and `git diff --check`: passed.
- Browser acceptance and native Windows/macOS checks have not been run.

## Remaining requirements and verification

1. Locate the original project brief. No brief or phase plan was found in the checkout or conversation; acceptance criteria may therefore be incomplete.
2. Verify settings persistence/sync and menu ergonomics in a browser. Settings sync/local persistence, alias arguments, built-in precedence, bounded alias chains, context-variable expansion, and menu command dispatch now have focused tests.
3. Decide from the brief whether the data-only templates satisfy “scripting architecture.” If executable scripting is required, specify sandbox, permissions, lifecycle, compatibility, and errors before adding it.
4. **IRC operator WHOIS/IP needs live verification** with authorized operator and ordinary-user accounts on the intended daemon. Simulated 338/378 and IPv4/IPv6 rendering tests pass; daemon policy may hide addresses.
5. Complete the remaining security review of dependencies, authentication/session handling, upload edge cases, customization persistence/sync, and the ipinfo.io link. Link preview code documents an SSRF risk and is disabled by default (`defaults/config.js`); uploads use one-use random tokens with a 60-second lifetime and configured file-size limits. Sessions include derived token identifiers in the authenticated session-list response for revocation.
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
