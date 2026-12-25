# Production Deployment, Upgrade & Rollback Guide

## 1. Prerequisites & Build Verification

- **Runtime**: Node.js `v22+` (verified on `v22.23.2`), `corepack yarn@1.22.22`.
- **Build & verify**:
  ```bash
  corepack yarn@1.22.22 test:types
  corepack yarn@1.22.22 lint
  corepack yarn@1.22.22 build
  corepack yarn@1.22.22 vitest run --exclude test/plugins/storage.ts --exclude test/plugins/link.ts
  ```

## 2. Data Directory Layout, Backup & Rollback

- User configuration & synchronized settings (aliases, popups, toolbar buttons, keybindings, highlight rules): `<THELOUNGE_HOME>/users/<username>.json`.
- Per-user isolated scripting storage: `<THELOUNGE_HOME>/scripts/<username>/` containing `scripts.json` and `variables.json` (written atomically with mode `0600` inside `0700` user directories; unsafe usernames are SHA-256 hashed to `user-<hash>`).
- **Backup**: Archive `<THELOUNGE_HOME>/users/` and `<THELOUNGE_HOME>/scripts/` while the service is stopped (or export a JSON backup bundle per user from `/scripts`).
- **Rollback**: Stop the service, check out the previous Git commit/tag, run `corepack yarn@1.22.22 build`, restore `<THELOUNGE_HOME>/users/` and `<THELOUNGE_HOME>/scripts/` from backup if needed, and restart. Existing upstream Lounge configs remain 100% compatible because all new customization settings are optional JSON strings.

## 3. Reverse Proxy Deployment Notes (Nginx / Caddy)

- Enable HTTP/1.1 WebSocket upgrade headers (`Upgrade: $http_upgrade`, `Connection: "upgrade"`) on `/socket.io/`.
- Forward client IP (`X-Forwarded-For`, `X-Real-IP`) and enable `reverseProxy: true` in `config.js` so password auth rate limiting tracks real client IPs.
- Set `proxy_read_timeout 86400s` (or equivalent) to prevent idle WebSocket disconnects.
- Serve behind HTTPS/TLS so desktop notifications and service workers function properly.

## 4. Upstream Mergeability & Existing Plugin Compatibility

- The scripting engine (`server/plugins/scripting/`), mIRC translator (`shared/scripting/`), and Script Editor UI (`client/components/Scripts/`, `client/components/Windows/Scripts.vue`) are cleanly modularized with minimal touchpoints in core files (`server/client.ts`, `server/server.ts`, `client/components/App.vue`, `client/components/Chat.vue`).
- Existing Lounge plugins (including `thelounge-plugin-irc-now-playing` / `/np`) keep full command precedence via `inputs.pluginCommands` and remain isolated from script errors.

## 5. Manual Live-Environment Verification Checklist

The following items require a live environment outside automated unit/JSDOM tests:

- [ ] **Live IRCd Oper WHOIS**: Verify numeric 338/378 IPv4 & IPv6 rendering against a live IRCd with an authorized oper account.
- [ ] **External-Fetch Vitest Suites**: Re-run `test/plugins/storage.ts` and `test/plugins/link.ts` on a network where their external fixture URLs respond without timing out.
- [ ] **Cross-OS / Browser Ergonomics**: Smoke-test nested context menus, modal/panel dialogs, mobile drawer layout, and keyboard shortcuts on Linux, Windows, macOS, and mobile Safari/Chrome.
- [ ] **Reverse-Proxy Live Check**: Verify WebSocket reconnection and active dialog re-sync across browser reload behind your production Nginx/Caddy proxy.
