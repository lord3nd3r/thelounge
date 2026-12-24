# Local development status

## Current batch

Implemented in the current batch:

- Added a declarative customization layer with synchronized settings for custom aliases, context variables, and user/channel context-menu entries.
- Added a General Settings editor for the JSON configuration.
- Custom menu commands use the normal IRC input handler. Alias templates support `$*`, `$1`… and `{{name}}` placeholders. Built-ins and package commands retain precedence.
- Added bounds and newline rejection for custom templates; malformed configuration is ignored. No JavaScript evaluation or script execution API was added.
- Added three tests for JSON parsing and context-template expansion.
- Existing completed work and local commits are retained (see RESUME.md).
- Committed locally as `426c2e3c` (`feat: add declarative user customizations`).

## Verification

- Customization unit tests: **3 passed**.
- Client and test TypeScript checks: **passed**.
- ESLint on the changed implementation and test files: **passed**.
- Prettier on changed implementation and test files: **passed**.
- `git diff --check`: **passed**.
- Full Vitest suite was attempted but could not complete: loopback IRC and web-server integration cases fail in this environment with `listen EPERM`; other suites showed skips while the run stalled. Do not count this as a passing full suite. Run again in a local environment that permits loopback sockets.
- Build, browser acceptance, native Windows/macOS checks were not run in this batch.

## Remaining requirements and bugs

1. **Find the original project brief.** No brief or phase plan was found in the checkout or conversation. The user's explicit priorities are captured below, but acceptance criteria may be incomplete.
2. **Search-result navigation remains unimplemented.** `client/components/Windows/SearchResults.vue` has a `jump` TODO. Search IDs are generated for search results and do not identify live channel message IDs, so this needs a storage-backed jump-to-history API or another verified design.
3. **IRC operator WHOIS/IP fix needs live verification.** Simulated IRC 338/378 and Vue IPv4/IPv6 rendering coverage pass; verify with authorized operator and ordinary-user accounts on the intended daemon. Server policy may hide addresses.
4. **Security review remains incomplete.** Review dependencies, authentication/session handling, upload and preview paths, custom settings persistence/sync, and the ipinfo.io WHOIS link. Current customization avoids executable code and caps template sizes, but has not had a complete security review.
5. **Browser visual/acceptance checks remain outstanding.** Exercise settings persistence/sync, malformed JSON, menus, aliases, and reconnect behavior in a browser.
6. **Cross-platform checks remain outstanding:** Windows and macOS.
7. **Full test/build verification remains outstanding** in an environment that supports loopback integration tests.

## Prioritized next steps

1. Locate the original brief and derive acceptance criteria; update this list.
2. Finish feature acceptance: validate aliases (built-in conflicts, chained aliases, argument quoting), context-variable syntax/scope, menu editing ergonomics, and settings sync behavior. Add focused integration tests for actual command dispatch and menu actions.
3. Decide whether a general scripting API is needed. Current architecture deliberately uses data-only templates. If executable scripting is required by the brief, specify a sandbox, permission model, lifecycle, compatibility, and error handling before implementation.
4. Design and implement search-result navigation backed by stored message time/msgid and channel history retrieval.
5. Run full suite and production build in a loopback-capable environment; then browser and OS checks.
6. Perform the remaining security review and live WHOIS verification.

## Architecture and key locations

- Context-menu generators: `client/js/helpers/contextMenu.ts`; display and open handlers: `client/components/ContextMenu.vue`.
- Context-menu settings and template controls: `client/js/settings.ts`, `client/components/Settings/General.vue`; generic setting persistence is handled in `client/components/Windows/Settings.vue` and `server/server.ts`.
- Input dispatch and alias expansion: `server/client.ts`; bounded parser/template helpers: `server/plugins/inputs/customization.ts`.
- Existing built-in command registry: `server/plugins/inputs/index.ts`; package commands remain separate and retain precedence.
- Search TODO and view: `client/components/Windows/SearchResults.vue`; persistent search implementation: `server/plugins/messageStorage/sqlite.ts`; socket response: `server/server.ts` and `client/js/socket-events/search.ts`.
- WHOIS rendering: `client/components/MessageTypes/whois.vue`; simulated coverage: `test/client/js/whoisTest.ts`.

## Constraints

- Keep all changes and commits local. Do not push, publish, or deploy.
- Preserve the existing branch and commits. Current batch is committed locally as `426c2e3c`.
- Never evaluate user-provided JavaScript in the customization feature without a separately defined and reviewed security model.
