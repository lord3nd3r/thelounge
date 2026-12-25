import {beforeEach, describe, expect, it, vi} from "vitest";
import {
	ContextMenuSubmenuItem,
	generateChannelContextMenu,
	generateChatContextMenu,
	generateMessageContextMenu,
	generateUrlContextMenu,
	generateUserContextMenu,
	sanitizeMenuIcon,
} from "../../../client/js/helpers/contextMenu";
import {getCustomAliasCommands} from "../../../client/js/helpers/customAliases";
import type {TypedStore} from "../../../client/js/store";
import {ChanType} from "../../../shared/types/chan";

const {emit} = vi.hoisted(() => ({emit: vi.fn()}));

vi.mock("../../../client/js/socket", () => ({default: {emit}}));
vi.mock("../../../client/js/router", () => ({switchToChannel: vi.fn()}));

function createStore(menus: unknown[], vars: Record<string, string> = {}) {
	const channel = {
		id: 10,
		name: "#ops",
		type: ChanType.CHANNEL,
		users: [
			{nick: "me", modes: ["@"]},
			{nick: "alice", modes: []},
		],
		muted: false,
	};
	const network = {
		uuid: "net-libera",
		name: "Libera.Chat",
		host: "irc.libera.chat",
		nick: "me",
		status: {connected: true},
		channels: [channel],
	};

	const store = {
		state: {
			settings: {
				customContextMenus: JSON.stringify(menus),
				contextVariables: JSON.stringify(vars),
			},
			activeChannel: {channel, network},
		},
		getters: {
			findChannelOnCurrentNetwork: vi.fn(),
		},
	} as unknown as TypedStore;

	return {store, channel, network};
}

describe("Advanced Context Menus (8 scopes, submenus, conditions, multi-command, scripts)", () => {
	beforeEach(() => {
		emit.mockClear();
	});

	it("validates safe icons and rejects CSS injection", () => {
		expect(sanitizeMenuIcon("fa-shield")).toBe("fa-shield");
		expect(sanitizeMenuIcon("context-menu-ban")).toBe("context-menu-ban");
		expect(sanitizeMenuIcon("foo bar; background:url(x)")).toBeUndefined();
		expect(sanitizeMenuIcon("<script>")).toBeUndefined();
	});

	it("supports nested submenus, separators, dynamic labels, when conditions, multi-commands, and scripts:invoke", () => {
		const menus = [
			{scope: "user", type: "separator"},
			{
				scope: "user",
				type: "submenu",
				label: "Moderation ({{nick}})",
				icon: "fa-gavel",
				when: {requireOp: true, notSelf: true, network: "Libera*"},
				items: [
					{
						label: "Warn & Kick {{nick}}",
						commands: [
							"notice {{nick}} Please follow rules",
							"kick {{nick}} Rule violation",
						],
					},
					{
						label: "Run Script Note",
						scriptId: "script-notes",
						scriptAction: "whois-notes",
					},
				],
			},
			{
				scope: "user",
				label: "Self Only Action",
				command: "whois {{me}}",
				when: {selfOnly: true},
			},
			{
				scope: "nicklist",
				label: "Nicklist Specific",
				command: "ctcp {{nick}} PING",
			},
		];

		const {store, channel, network} = createStore(menus);
		const menu = generateUserContextMenu(
			store,
			channel as any,
			network as any,
			{nick: "alice", modes: []},
			{fromNicklist: true}
		);

		// Self-only hidden for alice; nicklist-specific included when fromNicklist: true
		expect(menu.find((i) => "label" in i && i.label === "Self Only Action")).toBeUndefined();
		expect(menu.find((i) => "label" in i && i.label === "Nicklist Specific")).toBeDefined();

		const submenu = menu.find(
			(i): i is ContextMenuSubmenuItem =>
				i.type === "submenu" && i.label === "Moderation (alice)"
		);
		expect(submenu).toBeDefined();
		expect(submenu!.icon).toBe("fa-gavel");
		expect(submenu!.items).toHaveLength(2);

		// Multi-command execution
		const multi = submenu!.items[0];

		if ("action" in multi) {
			multi.action();
		}

		expect(emit).toHaveBeenNthCalledWith(1, "input", {
			target: 10,
			text: "/notice alice Please follow rules",
		});
		expect(emit).toHaveBeenNthCalledWith(2, "input", {
			target: 10,
			text: "/kick alice Rule violation",
		});

		// Script MENU invocation
		emit.mockClear();
		const scriptItem = submenu!.items[1];

		if ("action" in scriptItem) {
			scriptItem.action();
		}

		expect(emit).toHaveBeenCalledWith(
			"scripts:invoke",
			expect.objectContaining({
				scriptId: "script-notes",
				action: "whois-notes",
				scope: "nicklist",
				network: "Libera.Chat",
				networkUuid: "net-libera",
				channel: "#ops",
				nick: "alice",
				me: "me",
			})
		);
	});

	it("supports network, query, message, url, and chat scopes", () => {
		const menus = [
			{scope: "network", label: "Net Ping", command: "raw PING :keepalive"},
			{scope: "query", label: "Query Greeting", command: "msg {{nick}} hey"},
			{
				scope: "message",
				label: "Quote {{nick}}",
				command: "say > {{text}}",
				when: {hasText: true},
			},
			{
				scope: "url",
				label: "Bookmark URL",
				scriptAction: "bookmark",
				when: {hasUrl: true},
			},
			{scope: "chat", label: "Topic Check", command: "topic"},
		];

		const {store, channel, network} = createStore(menus);

		const lobbyMenu = generateChannelContextMenu(
			store,
			{...channel, type: ChanType.LOBBY, name: "Libera.Chat"} as any,
			network as any
		);
		expect(lobbyMenu.some((i) => "label" in i && i.label === "Net Ping")).toBe(true);

		const queryMenu = generateChannelContextMenu(
			store,
			{...channel, type: ChanType.QUERY, name: "bob"} as any,
			network as any
		);
		expect(queryMenu.some((i) => "label" in i && i.label === "Query Greeting")).toBe(true);

		const msgMenu = generateMessageContextMenu(
			store,
			channel as any,
			network as any,
			{id: 1, text: "hello world", from: {nick: "alice"}, msgid: "m-1"} as any,
			{url: "https://example.com"}
		);
		expect(msgMenu.some((i) => "label" in i && i.label === "Quote alice")).toBe(true);
		expect(msgMenu.some((i) => "label" in i && i.label === "Bookmark URL")).toBe(true);

		const urlMenu = generateUrlContextMenu(
			store,
			channel as any,
			network as any,
			"https://example.com"
		);
		expect(urlMenu.some((i) => "label" in i && i.label === "Copy URL")).toBe(true);
		expect(urlMenu.some((i) => "label" in i && i.label === "Bookmark URL")).toBe(true);

		const chatMenu = generateChatContextMenu(store, channel as any, network as any);
		expect(chatMenu.some((i) => "label" in i && i.label === "Topic Check")).toBe(true);
	});

	it("includes matching custom aliases in / command autocomplete", () => {
		const rawAliases = JSON.stringify({
			slap: "me slaps $1",
			opsOnly: {
				commands: ["mode +o $1"],
				network: "Libera*",
				channel: "#ops",
			},
			otherNet: {
				commands: ["whois $1"],
				network: "OFTC",
			},
		});

		const cmdsInOps = getCustomAliasCommands(rawAliases, "Libera.Chat", "#ops");
		expect(cmdsInOps).toContain("/slap");
		expect(cmdsInOps).toContain("/opsonly");
		expect(cmdsInOps).not.toContain("/othernet");

		const cmdsInGeneral = getCustomAliasCommands(rawAliases, "Libera.Chat", "#general");
		expect(cmdsInGeneral).toContain("/slap");
		expect(cmdsInGeneral).not.toContain("/opsonly");
	});
});
