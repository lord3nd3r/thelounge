# Local development status

## Completed

- Repository audit and prior fixes are preserved on `dev/local-development`.
- Declarative customizable user/channel context menus, custom aliases, and context variables are implemented. User templates cannot execute JavaScript. Built-in and package commands retain precedence.
- Search results now request surrounding SQLite history, open the channel, merge the messages into channel history, and scroll to the matching IRC msgid or timestamp.
- The search history query returns up to 100 stored messages before and after the selected timestamp.
- Customization batch commit: `73ddc9ca` (`feat: add declarative user customizations`). Search-navigation batch commit: `f0ec971c` (`feat: jump from search results to channel history`).

## Verification

- Customization unit tests: 4 passed.
- Search and SQLite tests: 24 passed, including timestamp-window ordering and click navigation.
- Client/test TypeScript checks: passed.
- Targeted ESLint, TypeScript, Prettier, production build, and `git diff --check`: passed.
- The full Vitest suite cannot complete in this environment. Loopback IRC and web server tests fail with `listen EPERM`; run in an environment that permits local binds.
- Browser acceptance and native Windows/macOS checks have not been run.

## Remaining requirements and verification

1. Locate the original project brief. No brief or phase plan was found in the checkout or conversation; acceptance criteria may therefore be incomplete.
2. Verify alias argument quoting, built-in conflicts, alias chains, context-variable scope, settings persistence/sync, and menu ergonomics with focused integration/browser checks.
3. Decide from the brief whether the data-only templates satisfy “scripting architecture.” If executable scripting is required, specify sandbox, permissions, lifecycle, compatibility, and errors before adding it.
4. **IRC operator WHOIS/IP needs live verification** with authorized operator and ordinary-user accounts on the intended daemon. Simulated 338/378 and IPv4/IPv6 rendering tests pass; daemon policy may hide addresses.
5. Complete a security review of dependencies, authentication/session handling, uploads, previews, customization persistence/sync, and the ipinfo.io link. Customization uses bounded data-only templates but has not received a full review.
6. Run full suite in a loopback-capable environment, then browser and Windows/macOS verification.

## Architecture

- Menus: `client/js/helpers/contextMenu.ts`, displayed by `client/components/ContextMenu.vue`.
- Settings: `client/js/settings.ts`, `client/components/Settings/General.vue`, and the shared settings path in `client/components/Windows/Settings.vue` / `server/server.ts`.
- Alias dispatch: `server/client.ts`; bounded template helpers: `server/plugins/inputs/customization.ts`; built-ins/package commands: `server/plugins/inputs/index.ts`.
- Search click flow: `client/components/Windows/SearchResults.vue` emits `history:around`; SQLite retrieval is in `server/plugins/messageStorage/sqlite.ts`; server/client socket handling is in `server/server.ts`, `server/client.ts`, and `client/js/socket-events/history_around.ts`; `client/components/MessageList.vue` scrolls to the selected time/msgid.
- WHOIS rendering: `client/components/MessageTypes/whois.vue`; simulated coverage: `test/client/js/whoisTest.ts`.

## Constraints

- Keep commits and artifacts local. Do not push, publish, or deploy.
- Preserve branch and prior commits. Both feature batches are committed locally and the working tree is clean.
- Never evaluate user-provided JavaScript in customization without a separately defined and reviewed security model.
