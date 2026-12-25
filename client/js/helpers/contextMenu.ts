import socket from "../socket";
import eventbus from "../eventbus";
import type {ClientChan, ClientMessage, ClientNetwork, ClientUser} from "../types";
import {switchToChannel} from "../router";
import {TypedStore} from "../store";
import useCloseChannel from "../hooks/use-close-channel";
import {ChanType} from "../../../shared/types/chan";
import {formatOperAkillDuration, OperPromptRequest} from "./operActions";

export const ALL_CONTEXT_MENU_SCOPES = [
	"user",
	"nicklist",
	"channel",
	"query",
	"message",
	"network",
	"url",
	"chat",
] as const;

export type CustomContextMenuScope = typeof ALL_CONTEXT_MENU_SCOPES[number];

export type CustomContextMenuWhen = {
	network?: string;
	channel?: string;
	nick?: string;
	notSelf?: boolean;
	selfOnly?: boolean;
	requireOp?: boolean;
	requireHalfOp?: boolean;
	requireVoice?: boolean;
	requireOper?: boolean;
	isOper?: boolean;
	hasUrl?: boolean;
	hasText?: boolean;
};

export type CustomContextMenuEntry = {
	scope?: CustomContextMenuScope;
	type?: "item" | "separator" | "submenu";
	label?: string;
	icon?: string;
	command?: string;
	commands?: string[];
	scriptId?: string;
	scriptAction?: string;
	items?: CustomContextMenuEntry[];
	when?: CustomContextMenuWhen;
};

type BaseContextMenuItem = {
	label: string;
	type: "item" | "submenu";
	class: string;
	icon?: string;
};

type ContextMenuItemWithAction = BaseContextMenuItem & {
	type: "item";
	action: () => void;
};

type ContextMenuItemWithLink = BaseContextMenuItem & {
	type: "item";
	link?: string;
};

export type ContextMenuSubmenuItem = BaseContextMenuItem & {
	type: "submenu";
	// eslint-disable-next-line no-use-before-define
	items: ContextMenuItem[];
};

type ContextMenuDividerItem = {
	type: "divider";
};

export type ContextMenuItem =
	| ContextMenuItemWithAction
	| ContextMenuItemWithLink
	| ContextMenuSubmenuItem
	| ContextMenuDividerItem;

const MAX_MENU_ITEMS = 50;
const MAX_MENU_COMMANDS = 10;
const MAX_SUBMENU_DEPTH = 3;
const SAFE_ICON_REGEX = /^(?:fa-[a-z0-9-]+|context-menu-[a-z0-9-]+|[a-z0-9-]+)$/;

export function sanitizeMenuIcon(icon: unknown): string | undefined {
	if (typeof icon !== "string") {
		return undefined;
	}

	const trimmed = icon.trim();

	if (!trimmed || trimmed.length > 40 || !SAFE_ICON_REGEX.test(trimmed)) {
		return undefined;
	}

	return trimmed;
}

function matchesGlobPattern(pattern: string | undefined, value: string | undefined): boolean {
	if (!pattern || !pattern.trim()) {
		return true;
	}

	if (!value) {
		return false;
	}

	const normalizedPattern = pattern.trim().toLowerCase();
	const normalizedValue = value.toLowerCase();

	if (!normalizedPattern.includes("*")) {
		return normalizedPattern === normalizedValue;
	}

	const escaped = normalizedPattern.replace(/[.+?^$()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");

	try {
		return new RegExp(`^${escaped}$`, "i").test(normalizedValue);
	} catch {
		return false;
	}
}

type MenuEvalContext = {
	values: Record<string, string>;
	networkUuid?: string;
	currentUserModes: string[];
	isOper: boolean;
	primaryScope: CustomContextMenuScope;
};

export function matchesMenuWhen(
	when: CustomContextMenuWhen | undefined,
	ctx: MenuEvalContext
): boolean {
	if (!when || typeof when !== "object") {
		return true;
	}

	if (!matchesGlobPattern(when.network, ctx.values.network)) {
		return false;
	}

	if (!matchesGlobPattern(when.channel, ctx.values.channel)) {
		return false;
	}

	if (!matchesGlobPattern(when.nick, ctx.values.nick)) {
		return false;
	}

	const isSelf =
		Boolean(ctx.values.nick) &&
		Boolean(ctx.values.me) &&
		ctx.values.nick.toLowerCase() === ctx.values.me.toLowerCase();

	if (when.notSelf && isSelf) {
		return false;
	}

	if (when.selfOnly && !isSelf) {
		return false;
	}

	const opModes = ["~", "&", "!", "@"];
	const halfOpModes = ["%", ...opModes];
	const voiceModes = ["+", ...halfOpModes];

	if (when.requireOp && !ctx.currentUserModes.some((m) => opModes.includes(m))) {
		return false;
	}

	if (when.requireHalfOp && !ctx.currentUserModes.some((m) => halfOpModes.includes(m))) {
		return false;
	}

	if (when.requireVoice && !ctx.currentUserModes.some((m) => voiceModes.includes(m))) {
		return false;
	}

	if (when.requireOper && !ctx.isOper) {
		return false;
	}

	if (typeof when.isOper === "boolean" && ctx.isOper !== when.isOper) {
		return false;
	}

	if (when.hasUrl && !ctx.values.url) {
		return false;
	}

	if (when.hasText && !ctx.values.text) {
		return false;
	}

	return true;
}

function interpolateTemplate(template: string, vars: Record<string, string>): string {
	return template.replace(
		/\{\{([a-zA-Z][\w-]*)\}\}/g,
		(match, name: string) => vars[name] ?? match
	);
}

function buildCustomMenuNodes(
	entries: CustomContextMenuEntry[],
	store: TypedStore,
	vars: Record<string, string>,
	ctx: MenuEvalContext,
	depth: number
): ContextMenuItem[] {
	if (depth > MAX_SUBMENU_DEPTH || !Array.isArray(entries)) {
		return [];
	}

	const out: ContextMenuItem[] = [];

	for (const entry of entries.slice(0, MAX_MENU_ITEMS)) {
		if (!entry || typeof entry !== "object") {
			continue;
		}

		if (!matchesMenuWhen(entry.when, ctx)) {
			continue;
		}

		const entryType = entry.type || "item";

		if (entryType === "separator") {
			out.push({type: "divider"});
			continue;
		}

		if (typeof entry.label !== "string" || entry.label.trim().length === 0) {
			continue;
		}

		const resolvedLabel = interpolateTemplate(entry.label, vars).slice(0, 80);

		if (!resolvedLabel.trim()) {
			continue;
		}

		const safeIcon = sanitizeMenuIcon(entry.icon);

		if (entryType === "submenu") {
			if (!Array.isArray(entry.items) || depth >= MAX_SUBMENU_DEPTH) {
				continue;
			}

			const children = buildCustomMenuNodes(entry.items, store, vars, ctx, depth + 1);

			if (children.length > 0) {
				out.push({
					label: resolvedLabel,
					type: "submenu",
					class: "custom-submenu",
					icon: safeIcon,
					items: children,
				});
			}

			continue;
		}

		// Collect commands (multi-command or legacy single command)
		const rawCommands: string[] = [];

		if (Array.isArray(entry.commands)) {
			for (const cmd of entry.commands.slice(0, MAX_MENU_COMMANDS)) {
				if (typeof cmd === "string" && cmd.length <= 512 && !/[\r\n]/.test(cmd)) {
					const expanded = interpolateTemplate(cmd, vars);

					if (expanded.trim() && expanded.length <= 2048 && !/[\r\n]/.test(expanded)) {
						rawCommands.push(expanded);
					}
				}
			}
		} else if (
			typeof entry.command === "string" &&
			entry.command.length <= 512 &&
			!/[\r\n]/.test(entry.command)
		) {
			const expanded = interpolateTemplate(entry.command, vars);

			if (expanded.trim() && expanded.length <= 2048 && !/[\r\n]/.test(expanded)) {
				rawCommands.push(expanded);
			}
		}

		const scriptAction =
			typeof entry.scriptAction === "string" && entry.scriptAction.trim()
				? interpolateTemplate(entry.scriptAction.trim(), vars).slice(0, 128)
				: undefined;
		const scriptId =
			typeof entry.scriptId === "string" && entry.scriptId.trim()
				? entry.scriptId.trim().slice(0, 128)
				: undefined;

		if (rawCommands.length === 0 && !scriptAction) {
			continue;
		}

		out.push({
			label: resolvedLabel,
			type: "item",
			class: scriptAction ? "custom-script" : "custom-command",
			icon: safeIcon,
			action() {
				const active = store.state.activeChannel;

				if (active && rawCommands.length > 0) {
					for (const cmd of rawCommands) {
						socket.emit("input", {
							target: active.channel.id,
							text: cmd.startsWith("/") ? cmd : `/${cmd}`,
						});
					}
				}

				if (scriptAction) {
					socket.emit("scripts:invoke", {
						scriptId,
						action: scriptAction,
						scope: ctx.primaryScope,
						network: ctx.values.network,
						networkUuid: ctx.networkUuid,
						channel: ctx.values.channel,
						nick: ctx.values.nick,
						me: ctx.values.me,
						text: ctx.values.text,
						url: ctx.values.url,
						msgid: ctx.values.msgid,
					});
				}
			},
		});
	}

	return out;
}

function appendCustomItems(
	items: ContextMenuItem[],
	store: TypedStore,
	scopes: CustomContextMenuScope[],
	values: Record<string, string>,
	meta: {
		networkUuid?: string;
		currentUserModes?: string[];
		isOper?: boolean;
	} = {}
) {
	try {
		const rawEntries = store.state.settings.customContextMenus;
		const rawVariables = store.state.settings.contextVariables;

		if (
			typeof rawEntries !== "string" ||
			rawEntries.length > 32_768 ||
			(typeof rawVariables === "string" && rawVariables.length > 32_768)
		) {
			return;
		}

		const entries = JSON.parse(rawEntries || "[]");

		if (!Array.isArray(entries)) {
			return;
		}

		const vars: Record<string, string> = {...values};
		const builtins = {...values};
		const custom = JSON.parse(rawVariables || "{}");

		if (custom && typeof custom === "object" && !Array.isArray(custom)) {
			for (const [key, value] of Object.entries(custom)) {
				if (
					/^[a-zA-Z][\w-]{0,31}$/.test(key) &&
					typeof value === "string" &&
					value.length <= 512
				) {
					vars[key] = interpolateTemplate(value, builtins);
				}
			}
		}

		const scopeSet = new Set<string>(scopes);
		const matchingEntries = (entries as CustomContextMenuEntry[]).filter(
			(entry) =>
				entry && typeof entry === "object" && entry.scope && scopeSet.has(entry.scope)
		);

		if (matchingEntries.length === 0) {
			return;
		}

		const built = buildCustomMenuNodes(
			matchingEntries,
			store,
			vars,
			{
				values: vars,
				networkUuid: meta.networkUuid,
				currentUserModes: meta.currentUserModes ?? [],
				isOper: Boolean(meta.isOper),
				primaryScope: scopes[0],
			},
			0
		);

		if (built.length > 0) {
			items.push(...built);
		}
	} catch {
		// Ignore invalid customization data so the built-in menu remains available.
	}
}

function getCurrentChannelUserModes(
	channel: ClientChan | undefined,
	network: ClientNetwork | undefined
): string[] {
	if (!channel || !network || !Array.isArray(channel.users)) {
		return [];
	}

	const me = channel.users.find((u) => u.nick === network.nick);
	return Array.isArray(me?.modes) ? me.modes : [];
}

function copyTextToClipboard(text: string) {
	if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
		void navigator.clipboard.writeText(text).catch(() => {
			// Ignore clipboard permission errors
		});
	}
}

const DEFAULT_OPER_REASON = "Requested by IRC Operator";
const XLINE_DURATION_PRESETS = ["1h", "1d", "7d", "30d", "0"];
const AKILL_DURATION_PRESETS = ["1d", "7d", "30d", "90d", "0"];

export function shouldShowOperMenu(store: TypedStore, network: ClientNetwork | undefined): boolean {
	const mode = store.state.settings.operMenuMode ?? "auto";

	if (mode === "never") {
		return false;
	}

	if (mode === "always") {
		return true;
	}

	return Boolean(network?.isOper);
}

function emitImmediateCommand(channelId: number, text: string) {
	socket.emit("input", {
		target: channelId,
		text,
	});
}

function openOperPrompt(req: OperPromptRequest) {
	eventbus.emit("oper:prompt", req);
}

function buildUserOperSubmenu(
	channel: ClientChan,
	user: Pick<ClientUser, "nick" | "modes">
): ContextMenuSubmenuItem {
	const nick = user.nick;
	const defaultChan = channel.type === ChanType.CHANNEL ? channel.name : "";

	const makeXLineItem = (
		label: string,
		cmd: string,
		defaultDuration: string
	): ContextMenuItem => ({
		label: `${label}…`,
		type: "item",
		class: "action-oper-xline",
		action() {
			openOperPrompt({
				title: `${label} ${nick}`,
				targetLabel: `Target: ${nick}`,
				channelId: channel.id,
				confirmLabel: `Send ${label}`,
				fields: [
					{
						name: "duration",
						label: "Duration",
						defaultValue: defaultDuration,
						placeholder: "e.g. 1d, 7d, 0",
						required: true,
						presets: XLINE_DURATION_PRESETS,
					},
					{
						name: "reason",
						label: "Reason",
						defaultValue: DEFAULT_OPER_REASON,
						placeholder: DEFAULT_OPER_REASON,
					},
				],
				buildCommand: (v) =>
					`/${cmd} ${nick} ${v.duration || defaultDuration} :${
						v.reason || DEFAULT_OPER_REASON
					}`,
			});
		},
	});

	return {
		label: "Oper",
		type: "submenu",
		class: "oper-submenu",
		items: [
			{
				label: "Oper WHOIS",
				type: "item",
				class: "action-whois",
				action: () => emitImmediateCommand(channel.id, `/whois ${nick} ${nick}`),
			},
			{
				label: "WHOWAS",
				type: "item",
				class: "action-whois",
				action: () => emitImmediateCommand(channel.id, `/whowas ${nick}`),
			},
			{
				label: "OperServ INFO",
				type: "item",
				class: "action-operserv",
				action: () => emitImmediateCommand(channel.id, `/msg OperServ INFO ${nick}`),
			},
			{
				label: "OperServ SESSION VIEW",
				type: "item",
				class: "action-operserv",
				action: () =>
					emitImmediateCommand(channel.id, `/msg OperServ SESSION VIEW ${nick}`),
			},
			{type: "divider"},
			{
				label: "Kill…",
				type: "item",
				class: "action-oper-kill",
				action() {
					openOperPrompt({
						title: `Kill ${nick}`,
						targetLabel: `Target: ${nick}`,
						channelId: channel.id,
						confirmLabel: "Send KILL",
						fields: [
							{
								name: "reason",
								label: "Reason",
								defaultValue: DEFAULT_OPER_REASON,
								placeholder: DEFAULT_OPER_REASON,
							},
						],
						buildCommand: (v) => `/kill ${nick} ${v.reason || DEFAULT_OPER_REASON}`,
					});
				},
			},
			{
				label: "X-Lines",
				type: "submenu",
				class: "oper-submenu",
				items: [
					makeXLineItem("K-Line", "kline", "1d"),
					makeXLineItem("G-Line", "gline", "1d"),
					makeXLineItem("Z-Line", "zline", "1d"),
					makeXLineItem("Shun", "shun", "1h"),
				],
			},
			{
				label: "Force",
				type: "submenu",
				class: "oper-submenu",
				items: [
					{
						label: "SAJOIN…",
						type: "item",
						class: "action-oper-force",
						action() {
							openOperPrompt({
								title: `SAJOIN ${nick}`,
								targetLabel: `Force ${nick} to join a channel`,
								channelId: channel.id,
								confirmLabel: "Send SAJOIN",
								fields: [
									{
										name: "channel",
										label: "Channel",
										defaultValue: defaultChan,
										placeholder: "#channel",
										required: true,
									},
								],
								buildCommand: (v) => `/sajoin ${nick} ${v.channel}`,
							});
						},
					},
					{
						label: "SAPART…",
						type: "item",
						class: "action-oper-force",
						action() {
							openOperPrompt({
								title: `SAPART ${nick}`,
								targetLabel: `Force ${nick} to part a channel`,
								channelId: channel.id,
								confirmLabel: "Send SAPART",
								fields: [
									{
										name: "channel",
										label: "Channel",
										defaultValue: defaultChan,
										placeholder: "#channel",
										required: true,
									},
									{
										name: "reason",
										label: "Reason (optional)",
										defaultValue: "",
										placeholder: "Optional reason",
									},
								],
								buildCommand: (v) =>
									v.reason
										? `/sapart ${nick} ${v.channel} ${v.reason}`
										: `/sapart ${nick} ${v.channel}`,
							});
						},
					},
					{
						label: "SANICK…",
						type: "item",
						class: "action-oper-force",
						action() {
							openOperPrompt({
								title: `SANICK ${nick}`,
								targetLabel: `Force ${nick} to change nickname`,
								channelId: channel.id,
								confirmLabel: "Send SANICK",
								fields: [
									{
										name: "newNick",
										label: "New nickname",
										placeholder: "NewNick",
										required: true,
									},
								],
								buildCommand: (v) => `/sanick ${nick} ${v.newNick}`,
							});
						},
					},
				],
			},
			{
				label: "OperServ",
				type: "submenu",
				class: "oper-submenu",
				items: [
					{
						label: "AKILL Add…",
						type: "item",
						class: "action-operserv",
						action() {
							openOperPrompt({
								title: `OperServ AKILL ADD ${nick}`,
								targetLabel: `Add network-wide AKILL for ${nick}`,
								channelId: channel.id,
								confirmLabel: "Add AKILL",
								fields: [
									{
										name: "duration",
										label: "Duration",
										defaultValue: "7d",
										placeholder: "e.g. 7d, 30d, 0",
										required: true,
										presets: AKILL_DURATION_PRESETS,
									},
									{
										name: "reason",
										label: "Reason",
										defaultValue: DEFAULT_OPER_REASON,
										placeholder: DEFAULT_OPER_REASON,
									},
								],
								buildCommand: (v) =>
									`/msg OperServ AKILL ADD ${formatOperAkillDuration(
										v.duration || "7d"
									)} ${nick} ${v.reason || DEFAULT_OPER_REASON}`,
							});
						},
					},
					{
						label: "AKILL List",
						type: "item",
						class: "action-operserv",
						action: () => emitImmediateCommand(channel.id, "/msg OperServ AKILL LIST"),
					},
					{
						label: "OperServ KILL…",
						type: "item",
						class: "action-operserv",
						action() {
							openOperPrompt({
								title: `OperServ KILL ${nick}`,
								targetLabel: `Disconnect ${nick} via OperServ`,
								channelId: channel.id,
								confirmLabel: "Send OperServ KILL",
								fields: [
									{
										name: "reason",
										label: "Reason",
										defaultValue: DEFAULT_OPER_REASON,
										placeholder: DEFAULT_OPER_REASON,
									},
								],
								buildCommand: (v) =>
									`/msg OperServ KILL ${nick} ${v.reason || DEFAULT_OPER_REASON}`,
							});
						},
					},
					{
						label: "SVSNICK…",
						type: "item",
						class: "action-operserv",
						action() {
							openOperPrompt({
								title: `OperServ SVSNICK ${nick}`,
								targetLabel: `Force nickname change for ${nick} via OperServ`,
								channelId: channel.id,
								confirmLabel: "Send SVSNICK",
								fields: [
									{
										name: "newNick",
										label: "New nickname",
										placeholder: "NewNick",
										required: true,
									},
								],
								buildCommand: (v) => `/msg OperServ SVSNICK ${nick} ${v.newNick}`,
							});
						},
					},
				],
			},
		],
	};
}

function buildChannelOperSubmenu(channel: ClientChan): ContextMenuSubmenuItem {
	const chanName = channel.name;
	return {
		label: "Oper",
		type: "submenu",
		class: "oper-submenu",
		items: [
			{
				label: "OperServ MODE…",
				type: "item",
				class: "action-operserv",
				action() {
					openOperPrompt({
						title: `OperServ MODE ${chanName}`,
						targetLabel: `Change channel modes on ${chanName}`,
						channelId: channel.id,
						confirmLabel: "Send MODE",
						fields: [
							{
								name: "modes",
								label: "Modes",
								placeholder: "+m",
								required: true,
							},
						],
						buildCommand: (v) => `/msg OperServ MODE ${chanName} ${v.modes}`,
					});
				},
			},
			{
				label: "OperServ KICK…",
				type: "item",
				class: "action-operserv",
				action() {
					openOperPrompt({
						title: `OperServ KICK in ${chanName}`,
						targetLabel: `Kick a user from ${chanName} via OperServ`,
						channelId: channel.id,
						confirmLabel: "Send KICK",
						fields: [
							{
								name: "target",
								label: "Nickname",
								placeholder: "nick",
								required: true,
							},
							{
								name: "reason",
								label: "Reason (optional)",
								defaultValue: DEFAULT_OPER_REASON,
								placeholder: DEFAULT_OPER_REASON,
							},
						],
						buildCommand: (v) =>
							v.reason
								? `/msg OperServ KICK ${chanName} ${v.target} ${v.reason}`
								: `/msg OperServ KICK ${chanName} ${v.target}`,
					});
				},
			},
			{
				label: "OperServ CLEAR…",
				type: "item",
				class: "action-operserv",
				action() {
					openOperPrompt({
						title: `OperServ CLEAR ${chanName}`,
						targetLabel: `Clear channel state on ${chanName}`,
						channelId: channel.id,
						confirmLabel: "Send CLEAR",
						fields: [
							{
								name: "what",
								label: "Clear target",
								defaultValue: "USERS",
								options: ["USERS", "BANS", "OPS", "VOICES", "MODES"],
								required: true,
							},
						],
						buildCommand: (v) => `/msg OperServ CLEAR ${chanName} ${v.what || "USERS"}`,
					});
				},
			},
			{type: "divider"},
			{
				label: "AKILL List",
				type: "item",
				class: "action-operserv",
				action: () => emitImmediateCommand(channel.id, "/msg OperServ AKILL LIST"),
			},
			{
				label: "OperServ GLOBAL…",
				type: "item",
				class: "action-operserv",
				action() {
					openOperPrompt({
						title: "OperServ GLOBAL",
						targetLabel: "Send a network-wide global notice",
						channelId: channel.id,
						confirmLabel: "Send GLOBAL",
						fields: [
							{
								name: "message",
								label: "Global message",
								placeholder: "Maintenance notice...",
								required: true,
							},
						],
						buildCommand: (v) => `/msg OperServ GLOBAL ${v.message}`,
					});
				},
			},
		],
	};
}

function buildNetworkOperSubmenu(channel: ClientChan): ContextMenuSubmenuItem {
	return {
		label: "Oper",
		type: "submenu",
		class: "oper-submenu",
		items: [
			{
				label: "OperServ GLOBAL…",
				type: "item",
				class: "action-operserv",
				action() {
					openOperPrompt({
						title: "OperServ GLOBAL",
						targetLabel: "Send a network-wide global notice",
						channelId: channel.id,
						confirmLabel: "Send GLOBAL",
						fields: [
							{
								name: "message",
								label: "Global message",
								placeholder: "Maintenance notice...",
								required: true,
							},
						],
						buildCommand: (v) => `/msg OperServ GLOBAL ${v.message}`,
					});
				},
			},
			{
				label: "AKILL List",
				type: "item",
				class: "action-operserv",
				action: () => emitImmediateCommand(channel.id, "/msg OperServ AKILL LIST"),
			},
			{
				label: "OperServ STATS",
				type: "item",
				class: "action-operserv",
				action: () => emitImmediateCommand(channel.id, "/msg OperServ STATS"),
			},
			{
				label: "OperServ SESSION LIST",
				type: "item",
				class: "action-operserv",
				action: () => emitImmediateCommand(channel.id, "/msg OperServ SESSION LIST 2"),
			},
		],
	};
}

export function generateChannelContextMenu(
	store: TypedStore,
	channel: ClientChan,
	network: ClientNetwork
): ContextMenuItem[] {
	const closeChannel = useCloseChannel(channel);

	const typeMap = {
		lobby: "network",
		channel: "chan",
		query: "query",
		special: "chan",
	};

	const closeMap = {
		lobby: "Remove",
		channel: "Leave",
		query: "Close",
		special: "Close",
	};

	let items: ContextMenuItem[] = [
		{
			label: channel.name,
			type: "item",
			class: typeMap[channel.type],
			link: `/chan-${channel.id}`,
		},
		{
			type: "divider",
		},
	];

	if (channel.type === ChanType.LOBBY) {
		items = [
			...items,
			{
				label: "Edit this network…",
				type: "item",
				class: "edit",
				link: `/edit-network/${network.uuid}`,
			},
			{
				label: "Join a channel…",
				type: "item",
				class: "join",
				action: () => (network.isJoinChannelShown = true),
			},
			{
				label: "List all channels",
				type: "item",
				class: "list",
				action: () =>
					socket.emit("input", {
						target: channel.id,
						text: "/list",
					}),
			},
			{
				label: "List ignored users",
				type: "item",
				class: "list",
				action: () =>
					socket.emit("input", {
						target: channel.id,
						text: "/ignorelist",
					}),
			},
			network.status.connected
				? {
						label: "Disconnect",
						type: "item",
						class: "disconnect",
						action: () =>
							socket.emit("input", {
								target: channel.id,
								text: "/disconnect",
							}),
				  }
				: {
						label: "Connect",
						type: "item",
						class: "connect",
						action: () =>
							socket.emit("input", {
								target: channel.id,
								text: "/connect",
							}),
				  },
		];
	}

	if (channel.type === ChanType.CHANNEL) {
		items.push({
			label: "Edit topic",
			type: "item",
			class: "edit",
			action() {
				channel.editTopic = true;
				switchToChannel(channel);
			},
		});
		items.push({
			label: "List banned users",
			type: "item",
			class: "list",
			action() {
				socket.emit("input", {
					target: channel.id,
					text: "/banlist",
				});
			},
		});
	}

	if (channel.type === ChanType.QUERY) {
		items.push(
			{
				label: "User information",
				type: "item",
				class: "action-whois",
				action() {
					switchToChannel(channel);
					socket.emit("input", {
						target: channel.id,
						text: "/whois " + channel.name,
					});
				},
			},
			{
				label: "Ignore user",
				type: "item",
				class: "action-ignore",
				action() {
					socket.emit("input", {
						target: channel.id,
						text: "/ignore " + channel.name,
					});
				},
			}
		);
	}

	if (channel.type === ChanType.CHANNEL || channel.type === ChanType.QUERY) {
		items.push({
			label: "Clear history",
			type: "item",
			class: "clear-history",
			action() {
				eventbus.emit(
					"confirm-dialog",
					{
						title: "Clear history",
						text: `Are you sure you want to clear history for ${channel.name}? This cannot be undone.`,
						button: "Clear history",
					},
					(result) => {
						if (!result) {
							return;
						}

						socket.emit("history:clear", {
							target: channel.id,
						});
					}
				);
			},
		});
	}

	const humanFriendlyChanTypeMap: Record<string, string> = {
		lobby: "network",
		channel: "channel",
		query: "conversation",
	};

	const mutableChanTypes = Object.keys(humanFriendlyChanTypeMap);

	if (mutableChanTypes.includes(channel.type)) {
		const chanType = humanFriendlyChanTypeMap[channel.type];

		items.push({
			label: channel.muted ? `Unmute ${chanType}` : `Mute ${chanType}`,
			type: "item",
			class: "mute",
			action() {
				socket.emit("mute:change", {
					target: channel.id,
					setMutedTo: !channel.muted,
				});
			},
		});
	}

	items.push({
		label: closeMap[channel.type],
		type: "item",
		class: "close",
		action() {
			closeChannel();
		},
	});

	const operVisible = shouldShowOperMenu(store, network);

	if (operVisible && channel.type === ChanType.CHANNEL) {
		items.push({type: "divider"}, buildChannelOperSubmenu(channel));
	} else if (operVisible && channel.type === ChanType.LOBBY) {
		items.push({type: "divider"}, buildNetworkOperSubmenu(channel));
	}

	const scopes: CustomContextMenuScope[] =
		channel.type === ChanType.LOBBY
			? ["network", "channel"]
			: channel.type === ChanType.QUERY
			? ["query", "channel"]
			: ["channel"];

	appendCustomItems(
		items,
		store,
		scopes,
		{
			channel: channel.name,
			network: network.name,
			nick: channel.type === ChanType.QUERY ? channel.name : network.nick,
			me: network.nick,
			target: channel.name,
			host: (network as any).host || "",
		},
		{
			networkUuid: network.uuid,
			currentUserModes: getCurrentChannelUserModes(channel, network),
			isOper: operVisible,
		}
	);
	return items;
}

export function generateInlineChannelContextMenu(
	store: TypedStore,
	chan: string,
	network: ClientNetwork
): ContextMenuItem[] {
	const join = () => {
		const channel = network.channels.find((c) => c.name === chan);

		if (channel) {
			switchToChannel(channel);
		}

		if (store.state.activeChannel) {
			socket.emit("input", {
				target: store.state.activeChannel.channel.id,
				text: "/join " + chan,
			});
		} else {
			// eslint-disable-next-line no-console
			console.error("Unable to join channel: activeChannel is undefined");
		}
	};

	const channel = network.channels.find((c) => c.name === chan);

	if (channel) {
		return [
			{
				label: "Go to channel",
				type: "item",
				class: "chan",
				link: `/chan-${channel.id}`,
			},
		];
	}

	return [
		{
			label: "Join channel",
			type: "item",
			class: "join",
			action: join,
		},
	];
}

export function generateUserContextMenu(
	store: TypedStore,
	channel: ClientChan,
	network: ClientNetwork,
	user: Pick<ClientUser, "nick" | "modes">,
	options: {fromNicklist?: boolean} = {}
): ContextMenuItem[] {
	const currentChannelUser: ClientUser | Record<string, never> = channel
		? channel.users.find((u) => u.nick === network.nick) || {}
		: {};

	const whois = () => {
		const chan = network.channels.find((c) => c.name === user.nick);

		if (chan && store.state.settings.whoisInActiveWindow === false) {
			switchToChannel(chan);
		}

		socket.emit("input", {
			target: channel.id,
			text: "/whois " + user.nick,
		});
	};

	const items: ContextMenuItem[] = [
		{
			label: user.nick,
			type: "item",
			class: "user",
			action: whois,
		},
		{
			type: "divider",
		},
		{
			label: "User information",
			type: "item",
			class: "action-whois",
			action: whois,
		},
		{
			label: "Ignore user",
			type: "item",
			class: "action-ignore",
			action() {
				socket.emit("input", {
					target: channel.id,
					text: "/ignore " + user.nick,
				});
			},
		},
		{
			label: "Direct messages",
			type: "item",
			class: "action-query",
			action() {
				const chan = store.getters.findChannelOnCurrentNetwork(user.nick);

				if (chan) {
					switchToChannel(chan);
				}

				socket.emit("input", {
					target: channel.id,
					text: "/query " + user.nick,
				});
			},
		},
	];

	if (
		currentChannelUser.modes &&
		currentChannelUser.modes.some((mode) => ["~", "&", "!", "@", "%"].includes(mode))
	) {
		items.push({
			label: "Kick",
			type: "item",
			class: "action-kick",
			action() {
				socket.emit("input", {
					target: channel.id,
					text: "/kick " + user.nick,
				});
			},
		});
	}

	if (
		currentChannelUser.modes &&
		currentChannelUser.modes.some((mode) => ["~", "&", "!", "@"].includes(mode))
	) {
		if (user.modes.includes("@")) {
			items.push({
				label: "Revoke operator (-o)",
				type: "item",
				class: "action-set-mode",
				action() {
					socket.emit("input", {
						target: channel.id,
						text: "/deop " + user.nick,
					});
				},
			});
		} else {
			items.push({
				label: "Give operator (+o)",
				type: "item",
				class: "action-set-mode",
				action() {
					socket.emit("input", {
						target: channel.id,
						text: "/op " + user.nick,
					});
				},
			});
		}
	}

	if (
		currentChannelUser.modes &&
		currentChannelUser.modes.some((mode) => ["~", "&", "!", "@", "%"].includes(mode))
	) {
		if (user.modes.includes("+")) {
			items.push({
				label: "Revoke voice (-v)",
				type: "item",
				class: "action-set-mode",
				action() {
					socket.emit("input", {
						target: channel.id,
						text: "/devoice " + user.nick,
					});
				},
			});
		} else {
			items.push({
				label: "Give voice (+v)",
				type: "item",
				class: "action-set-mode",
				action() {
					socket.emit("input", {
						target: channel.id,
						text: "/voice " + user.nick,
					});
				},
			});
		}
	}

	const operVisible = shouldShowOperMenu(store, network);

	if (operVisible) {
		items.push({type: "divider"}, buildUserOperSubmenu(channel, user));
	}

	const scopes: CustomContextMenuScope[] = options.fromNicklist ? ["nicklist", "user"] : ["user"];

	appendCustomItems(
		items,
		store,
		scopes,
		{
			nick: user.nick,
			me: network.nick,
			channel: channel.name,
			network: network.name,
			target: user.nick,
			host: (network as any).host || "",
		},
		{
			networkUuid: network.uuid,
			currentUserModes: currentChannelUser.modes || [],
			isOper: operVisible,
		}
	);

	return items;
}

export function generateMessageContextMenu(
	store: TypedStore,
	channel: ClientChan,
	network: ClientNetwork,
	message: Pick<ClientMessage, "id" | "text" | "from" | "msgid">,
	options: {url?: string} = {}
): ContextMenuItem[] {
	const items: ContextMenuItem[] = [];

	if (options.url) {
		const targetUrl = options.url;
		items.push(
			{
				label: "Open URL in new tab",
				type: "item",
				class: "action-open-url",
				action() {
					window.open(targetUrl, "_blank", "noopener,noreferrer");
				},
			},
			{
				label: "Copy URL",
				type: "item",
				class: "action-copy-url",
				action() {
					copyTextToClipboard(targetUrl);
				},
			},
			{type: "divider"}
		);
	}

	if (message.text) {
		items.push({
			label: "Copy message text",
			type: "item",
			class: "action-copy-message",
			action() {
				copyTextToClipboard(message.text || "");
			},
		});
	}

	const scopes: CustomContextMenuScope[] = options.url ? ["url", "message"] : ["message"];

	appendCustomItems(
		items,
		store,
		scopes,
		{
			nick: message.from?.nick || "",
			me: network.nick,
			channel: channel.name,
			network: network.name,
			target: channel.name,
			text: message.text || "",
			msgid: message.msgid || "",
			url: options.url || "",
			host: (network as any).host || "",
		},
		{
			networkUuid: network.uuid,
			currentUserModes: getCurrentChannelUserModes(channel, network),
			isOper: shouldShowOperMenu(store, network),
		}
	);

	return items;
}

export function generateUrlContextMenu(
	store: TypedStore,
	channel: ClientChan,
	network: ClientNetwork,
	url: string,
	message?: Pick<ClientMessage, "id" | "text" | "from" | "msgid">
): ContextMenuItem[] {
	const items: ContextMenuItem[] = [
		{
			label: "Open URL in new tab",
			type: "item",
			class: "action-open-url",
			action() {
				window.open(url, "_blank", "noopener,noreferrer");
			},
		},
		{
			label: "Copy URL",
			type: "item",
			class: "action-copy-url",
			action() {
				copyTextToClipboard(url);
			},
		},
	];

	appendCustomItems(
		items,
		store,
		["url"],
		{
			nick: message?.from?.nick || "",
			me: network.nick,
			channel: channel.name,
			network: network.name,
			target: channel.name,
			text: message?.text || "",
			msgid: message?.msgid || "",
			url,
			host: (network as any).host || "",
		},
		{
			networkUuid: network.uuid,
			currentUserModes: getCurrentChannelUserModes(channel, network),
			isOper: shouldShowOperMenu(store, network),
		}
	);

	return items;
}

export function generateChatContextMenu(
	store: TypedStore,
	channel: ClientChan,
	network: ClientNetwork
): ContextMenuItem[] {
	const items: ContextMenuItem[] = [];

	if (channel.type === ChanType.CHANNEL) {
		items.push({
			label: "Edit topic",
			type: "item",
			class: "edit",
			action() {
				channel.editTopic = true;
			},
		});
	}

	if (channel.type === ChanType.CHANNEL || channel.type === ChanType.QUERY) {
		items.push({
			label: "Clear history",
			type: "item",
			class: "clear-history",
			action() {
				eventbus.emit(
					"confirm-dialog",
					{
						title: "Clear history",
						text: `Are you sure you want to clear history for ${channel.name}? This cannot be undone.`,
						button: "Clear history",
					},
					(result) => {
						if (!result) {
							return;
						}

						socket.emit("history:clear", {
							target: channel.id,
						});
					}
				);
			},
		});
	}

	appendCustomItems(
		items,
		store,
		["chat"],
		{
			nick: network.nick,
			me: network.nick,
			channel: channel.name,
			network: network.name,
			target: channel.name,
			host: (network as any).host || "",
		},
		{
			networkUuid: network.uuid,
			currentUserModes: getCurrentChannelUserModes(channel, network),
			isOper: shouldShowOperMenu(store, network),
		}
	);

	return items;
}
