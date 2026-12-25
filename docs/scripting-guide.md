# The Lounge — Scripting & Customization User Guide

Open the built-in Script Editor & Add-on Manager from the sidebar footer (**Scripts** icon) or by navigating to `/scripts`.

---

## 1. Script Editor Tabs Overview

| Tab                 | Purpose                                                                                                                                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Scripts**         | Create, edit (CodeMirror 6 JS editor), validate, enable/disable, grant permissions, and import/export `.js`, `.json`, or `.mrc`/`.ini` scripts.                                                                       |
| **Aliases**         | Manage scoped, multi-command custom `/` aliases with `$1`–`$9`, `$*`, and `{{context}}` variables plus `/` autocomplete.                                                                                              |
| **Popups**          | Configure declarative right-click context menus across all 8 UI scopes (`user`, `nicklist`, `channel`, `query`, `message`, `network`, `url`, `chat`), nested submenus, `when` conditions, and `MENU` script triggers. |
| **Variables**       | Inspect, create, edit, and delete persistent user-scoped server-side variables (`lounge.vars`).                                                                                                                       |
| **Timers**          | View and cancel active server-side timers (`lounge.timers`), which continue running even while your browser is closed.                                                                                                |
| **Dialogs**         | Manage open script modal dialogs / panels and test safe declarative JSON dialog schemas interactively.                                                                                                                |
| **Shortcuts & QoL** | Configure synchronized Custom Toolbar Buttons, Custom Keyboard Shortcuts, and ReDoS-safe Regex Highlight & Notification Rules.                                                                                        |
| **Console & Logs**  | View script execution logs, errors, and security audit entries (ring buffer of 500 entries per user).                                                                                                                 |
| **API & Examples**  | Reference for the frozen `lounge` API and one-click starter scripts.                                                                                                                                                  |

---

## 2. Least-Privilege Permission Model

Every script runs inside its own WASM-isolated QuickJS sandbox with **zero permissions by default** (`[]`). Grant only what a script needs:

| Permission    | Risk   | Allows                                                                                   |
| ------------- | ------ | ---------------------------------------------------------------------------------------- |
| `irc:send`    | Medium | `lounge.irc.say`, `action`, `notice` (rate-limited, CRLF/NUL blocked)                    |
| `irc:command` | Medium | `lounge.irc.command` (dispatches through The Lounge input pipeline with recursion guard) |
| `irc:raw`     | High   | `lounge.irc.raw` (raw IRC protocol lines, single-line enforced)                          |
| `timers`      | Low    | `lounge.timers.setTimeout` / `setInterval` (server-side, bounded)                        |
| `storage`     | Low    | `lounge.vars.get` / `set` / `delete` / `keys` (per-user atomic JSON storage)             |
| `events:raw`  | Medium | Subscribing to `RAW` IRC protocol events                                                 |
| `scripts:ipc` | Low    | Same-user inter-script pub/sub bus (`lounge.bus`)                                        |
| `ui:dialogs`  | Low    | Declarative modals, custom panels, and toast notifications (`lounge.ui`, zero raw HTML)  |
| `net:http`    | High   | SSRF-protected outbound HTTPS requests & webhooks (`lounge.http` -> `HTTP_RESPONSE`)     |

Use the red **Emergency Stop** button in the `/scripts` header at any time to immediately disable all scripts, clear all timers, and close all open script dialogs.

---

## 3. Starter Recipes

### Auto-Responder (`irc:send`)

```js
lounge.on("TEXT", {channel: "#general", regex: "^!ping\\b", regexFlags: "i"}, (ev) => {
  if (ev.nick === ev.selfNick) return;
  lounge.irc.say(ev.network, ev.channel, ev.nick + ": pong!");
});
```

### Declarative Moderation Dialog (`ui:dialogs`, `irc:command`)

```js
lounge.on("MENU", {action: "open-mod-dialog"}, (ev) => {
  lounge.ui.openDialog({
    title: "Moderate " + (ev.nick || "user"),
    mode: "modal",
    controls: [
      {type: "text", id: "nick", label: "Nick", value: ev.nick || "", required: true},
      {type: "text", id: "reason", label: "Reason", placeholder: "Optional"},
      {type: "button", id: "kick", label: "Kick", variant: "danger", submit: true},
    ],
  });
});
```

### SSRF-Safe HTTPS Webhook Forwarder (`net:http`)

```js
lounge.on("TEXT", {contains: "!alert"}, (ev) => {
  if (ev.nick === ev.selfNick) return;
  lounge.http.post(
    "https://example.com/webhook",
    JSON.stringify({channel: ev.channel, nick: ev.nick, text: ev.text}),
    {headers: {"Content-Type": "application/json"}, tag: "alert"}
  );
});
lounge.on("HTTP_RESPONSE", {tag: "alert"}, (ev) => {
  lounge.log.info("Webhook status: " + ev.status);
});
```

---

## 4. IRC Operator Features

### Built-in Oper & OperServ right-click menus

Right-clicking a nickname (message area or nicklist) shows a built-in **Oper** submenu:

- **Oper WHOIS** (`/whois nick nick`) and **WHOWAS**.
- **OperServ INFO** and **OperServ SESSION VIEW**.
- **Kill...** (asks for a reason).
- **X-Lines**: **K-Line**, **G-Line**, **Z-Line**, and **Shun** (duration presets `1h`, `1d`, `7d`, `30d`, `0` = permanent, plus a reason).
- **Force**: **SAJOIN...**, **SAPART...**, **SANICK...**.
- **OperServ**: **AKILL Add...**, **AKILL List**, **OperServ KILL...**, **SVSNICK...**.

Right-clicking a channel adds an **Oper** submenu with **OperServ MODE...**, **OperServ KICK...**, **OperServ CLEAR...**, **AKILL List**, and **OperServ GLOBAL...**. Right-clicking a network adds **OperServ GLOBAL...** and **AKILL List**.

Actions that change something (marked with `...`) open a confirmation prompt with the relevant fields (reason, duration, channel, ...) and a live **Command preview**. Nothing is sent until you confirm, so a misclick cannot fire a KILL or ban. Commands are sent through the normal input pipeline, so they behave exactly as if you typed them.

**Visibility** is controlled by **Settings -> General -> WHOIS & IRC Operator -> Oper right-click menu** (`operMenuMode`):

| Value    | Behavior                                                                                                                                                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auto`   | (Default) Show the Oper submenu only while you are an IRC operator on that network. Oper status is tracked from `381` (RPL_YOUREOPER), `221` user mode replies, and your own `+o`/`-o` mode changes, and is cleared on disconnect. |
| `always` | Always show the Oper submenu. Useful behind bouncers such as ZNC that may not replay oper status after a reconnect.                                                                                                                |
| `never`  | Never show the built-in Oper submenu.                                                                                                                                                                                              |

### `when.isOper` condition & the Oper / OperServ preset

Custom popup entries in **Scripts -> Popups** can use the `when.isOper` condition so they only appear when the Oper menu would be shown (it respects `operMenuMode`):

```json
{
  "scope": "user",
  "label": "OperServ INFO",
  "command": "/msg OperServ INFO {{nick}}",
  "when": {"isOper": true}
}
```

Set `when.isOper` to `false` to show an entry only when you are _not_ opered. The **Load Oper / OperServ Preset** button in **Popups** adds editable, oper-only entries (OperServ INFO, OperServ SESSION VIEW, Oper WHOIS, OperServ AKILL LIST, OperServ STATS) that you can rename, reorder, or extend.

The built-in Oper submenus and custom nested popups copy the colors of the active theme's context menu, so they match third-party dark themes as well as the built-in ones.

### Oper WHOIS IP addresses

When you are opered, IRCds include the user's real IP address and host in WHOIS replies. The Lounge reads these directly from the raw server lines, so addresses are no longer dropped when an IRCd uses a format the default parser does not recognize:

- `338` (RPL_WHOISACTUALLY) with 3, 4, or 5 parameters, e.g. `nick [1.2.3.4]` or `nick user@host [1.2.3.4]`.
- `378` (RPL_WHOISHOST), with or without `@`, e.g. `is connecting from user@host 1.2.3.4`, `*@1.2.3.4`, or `1.2.3.4`.
- `320`, `340`, and `616` variants used by some IRCds, plus real host/IP details from `311` where present.
- IPv4 and IPv6 addresses, with surrounding `()`/`[]` brackets removed.
- If both `338` and `378` arrive in the same WHOIS, both addresses are kept and displayed instead of one overwriting the other.

### WHOIS in the active window

`/whois` and `/whowas` results are shown in the window where you ran the command instead of opening a new query window. To restore the old query-window behavior, turn off **Show WHOIS replies in the active window** (`whoisInActiveWindow`) under **Settings -> General -> WHOIS & IRC Operator**.

---

## 5. Troubleshooting

- **Script auto-disabled**: A script is automatically disabled after 5 consecutive runtime errors, timeouts, or OOMs. Inspect **Console & Logs**, fix the script, save, and re-enable.
- **Command shadowed?**: Built-in commands and installed Lounge plugins (such as `/np` from `irc-now-playing`) always take precedence over custom aliases. Give your alias a unique name or wrap the plugin command from your alias.
- **mIRC import warnings**: Unsupported OS/filesystem/socket mIRC commands (`/dll`, `/sockopen`, `/run`, `/write`) are skipped with clear warnings and commented out in the generated script. See `docs/mirc-hexchat-compatibility.md`.
