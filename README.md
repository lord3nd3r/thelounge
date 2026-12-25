<h1 align="center">
	<img
		width="300"
		alt="The Lounge"
		src="https://github.com/lord3nd3r/thelounge/blob/master/client/public/img/logo-vertical-transparent-bg.svg?sanitize=true">
</h1>

<h3 align="center">
	Modern web IRC client designed for self-hosting
</h3>

> **This is an unofficial, heavily customized fork of [The Lounge](https://github.com/thelounge/thelounge).**
> It is maintained independently at [lord3nd3r/thelounge](https://github.com/lord3nd3r/thelounge) and is **not affiliated with or endorsed by** the upstream `thelounge/thelounge` project or its maintainers.
> It adds extensive custom features, including an isolated server-side scripting engine, a built-in script editor and add-on manager, extensible right-click context menus and popups, custom aliases, declarative dialogs, built-in Oper/OperServ tools and oper WHOIS IP display, and mIRC/HexChat script compatibility. See [Fork Highlights](#fork-highlights) below.

<p align="center">
	<strong>
		<a href="https://thelounge.chat/">Website</a>
		•
		<a href="https://thelounge.chat/docs">Docs</a>
		•
		<a href="https://demo.thelounge.chat/">Demo</a>
    •
		<a href="https://github.com/thelounge/thelounge-docker">Docker</a>
	</strong>
</p>
<p align="center">
	<a href="https://demo.thelounge.chat/"><img
		alt="#thelounge IRC channel on Libera.Chat"
		src="https://img.shields.io/badge/Libera.Chat-%23thelounge-415364.svg?colorA=ff9e18"></a>
	<a href="https://yarn.pm/thelounge"><img
		alt="npm version"
		src="https://img.shields.io/npm/v/thelounge.svg?colorA=333a41&maxAge=3600"></a>
	<a href="https://github.com/lord3nd3r/thelounge/actions"><img
		alt="Build Status"
		src="https://github.com/lord3nd3r/thelounge/actions/workflows/build.yml/badge.svg"></a>
</p>

<p align="center">
	<img src="https://raw.githubusercontent.com/thelounge/thelounge.github.io/master/img/thelounge-screenshot.png" width="550">
</p>

## Overview

- **Modern features brought to IRC.** Push notifications, link previews, new message markers, and more bring IRC to the 21st century.
- **Always connected.** Remains connected to IRC servers while you are offline.
- **Cross platform.** It doesn't matter what OS you use, it just works wherever Node.js runs.
- **Responsive interface.** The client works smoothly on every desktop, smartphone and tablet.
- **Synchronized experience.** Always resume where you left off no matter what device.

To learn more about configuration, usage and features of The Lounge, take a look at [the website](https://thelounge.chat).

The Lounge is the official and community-managed fork of [Shout](https://github.com/erming/shout), by [Mattias Erming](https://github.com/erming).

## Fork Highlights

This repository is a fork of [thelounge/thelounge](https://github.com/thelounge/thelounge) that turns The Lounge into a more customizable, mIRC/HexChat-inspired IRC client while keeping upstream mergeability, multi-user security, and compatibility with existing plugins and themes. It adds:

- **Isolated native scripting engine.** Per-user, per-script QuickJS (WASM) sandboxes with memory/CPU limits, a frozen `lounge` API, and a least-privilege permission model (`irc:send`, `irc:command`, `irc:raw`, `timers`, `storage`, `events:raw`, `scripts:ipc`, `ui:dialogs`, `net:http`). Scripts and timers keep running server-side while your browser is closed.
- **Built-in Script Editor & Add-on Manager.** `/scripts` provides a CodeMirror editor, validation, permission management, persistent variables, timers, console/audit logs, an emergency stop, and import/export.
- **Extensible right-click menus & aliases.** Declarative context menus across 8 scopes (`user`, `nicklist`, `channel`, `query`, `message`, `network`, `url`, `chat`) with nested submenus, separators, icons, and `when` conditions, plus scoped multi-command aliases with `$1`-`$9`, `$*`, `{{context}}` variables, and `/` autocomplete.
- **Declarative custom dialogs.** Safe JSON dialog schemas (modals, panels, toasts) with no raw HTML.
- **mIRC/HexChat compatibility.** `.mrc`/`.ini` importer and translator for aliases, popup menus, and remotes.
- **SSRF-safe HTTP.** Permission-gated `lounge.http` for HTTPS webhooks with private-address blocking, size caps, and rate limits.
- **Quality-of-life customizations.** Custom toolbar buttons, keyboard shortcuts, and ReDoS-safe regex highlight/notification rules (**Scripts -> Shortcuts & QoL**).
- **Built-in Oper & OperServ right-click menus.** Shown automatically when you are opered (or always/never via **Settings -> General -> WHOIS & IRC Operator**), with confirmation prompts for destructive actions.
- **Oper WHOIS IP display.** Parses raw `338`/`378`/`320`/`340`/`616`/`311` replies across IRCd formats so oper-only IP addresses are shown.
- **Active-window WHOIS.** `/whois` and `/whowas` results appear in the current window instead of opening a query (toggleable).
- **Theme-aware menus.** Nested submenus and the oper confirmation prompt follow the active theme, including third-party dark themes.

Documentation:

- [Scripting & customization user guide](docs/scripting-guide.md)
- [Scripting architecture](docs/scripting-architecture.md)
- [mIRC/HexChat compatibility](docs/mirc-hexchat-compatibility.md)
- [Release, deployment & upgrade guide](docs/release-and-upgrade.md)

## Installation and usage

The Lounge requires latest [Node.js](https://nodejs.org/) LTS version or more recent.
The [Yarn package manager](https://yarnpkg.com/) is also recommended.
If you want to install with npm, `--unsafe-perm` is required for a correct install.

### Running stable releases

Please refer to the [install and upgrade documentation on our website](https://thelounge.chat/docs/install-and-upgrade) for all available installation methods.

### Running from source

The following commands install and run the development version of The Lounge:

```sh
git clone https://github.com/lord3nd3r/thelounge.git
cd thelounge
yarn install --frozen-lockfile
NODE_ENV=production yarn build
yarn start
```

When installed like this, `thelounge` executable is not created. Use `node index <command>` to run commands.

⚠️ While it is the most recent codebase, this is not production-ready! Run at
your own risk. It is also not recommended to run this as root.

## Development setup

Simply follow the instructions to run The Lounge from source above, on your own
fork.

Use the Node.js version in `.node-version` and Yarn Classic (1.22.22).
Run `NODE_ENV=production yarn build` before the first test run. The asset tests read
from `public/`, and the integration tests start a server on `127.0.0.1`.

Before submitting any change, make sure to:

- Read the [Contributing instructions](https://github.com/lord3nd3r/thelounge/blob/master/.github/CONTRIBUTING.md#contributing)
- Run `yarn test` to execute linters, TypeScript checks, and the test suite
  - Run `yarn format:prettier` if linting fails
- Run `yarn build:client` if you change or add anything in `client/js` or `client/components`
  - The built files will be output to `public/` by Vite
- Run `yarn build:server` if you change anything in `server/`
  - The built files will be output to `dist/` by tsc
- `yarn dev` can be used to start The Lounge with hot module reloading

To ensure that you don't commit files that fail the linting, you can install a pre-commit git hook.
Execute `yarn githooks-install` to do so.
