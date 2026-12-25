// @vitest-environment jsdom
import {mount} from "@vue/test-utils";
import {beforeEach, describe, expect, it, vi} from "vitest";
import {
	generateChannelContextMenu,
	generateUserContextMenu,
	ContextMenuSubmenuItem,
} from "../../../client/js/helpers/contextMenu";
import OperActionModal from "../../../client/components/OperActionModal.vue";
import eventbus from "../../../client/js/eventbus";
import {ChanType} from "../../../shared/types/chan";
import {sanitizeOperArg} from "../../../client/js/helpers/operActions";
import type {TypedStore} from "../../../client/js/store";
import type {ClientChan, ClientNetwork} from "../../../client/js/types";

const {emit} = vi.hoisted(() => ({emit: vi.fn()}));

vi.mock("../../../client/js/socket", () => ({default: {emit}}));
vi.mock("../../../client/js/router", () => ({switchToChannel: vi.fn()}));

function makeStore(settingsOverrides: Record<string, unknown> = {}): TypedStore {
	return {
		state: {
			activeChannel: {channel: {id: 7}},
			settings: {
				operMenuMode: "auto",
				whoisInActiveWindow: true,
				customContextMenus: "[]",
				contextVariables: "{}",
				...settingsOverrides,
			},
		},
		getters: {
			findChannelOnCurrentNetwork: () => undefined,
		},
	} as unknown as TypedStore;
}

function makeNetwork(isOper: boolean): ClientNetwork {
	return {
		uuid: "net-1",
		name: "TestNet",
		nick: "operme",
		isOper,
		status: {connected: true, secure: true},
		channels: [],
		serverOptions: {
			CHANTYPES: ["#"],
			PREFIX: {prefix: [], modeToSymbol: {}, symbols: []},
			NETWORK: "TestNet",
			supportsReply: false,
			MONITOR: null,
		},
		isJoinChannelShown: false,
		isCollapsed: false,
	} as unknown as ClientNetwork;
}

function makeChan(type: ChanType, name = "#ops"): ClientChan {
	return {
		id: 7,
		name,
		type,
		users: [],
		muted: false,
	} as unknown as ClientChan;
}

describe("Built-in Oper & OperServ context menus and modal", () => {
	beforeEach(() => {
		emit.mockClear();
	});

	it("respects operMenuMode auto / always / never across user, channel, and network scopes", () => {
		const chan = makeChan(ChanType.CHANNEL);
		const lobby = makeChan(ChanType.LOBBY, "TestNet");
		const user = {nick: "troublemaker", modes: []};

		// auto + not oper => hidden
		const hidden = generateUserContextMenu(makeStore(), chan, makeNetwork(false), user);
		expect(hidden.find((i) => "label" in i && i.label === "Oper")).toBeUndefined();

		// auto + oper => shown
		const shown = generateUserContextMenu(makeStore(), chan, makeNetwork(true), user);
		const operSub = shown.find(
			(i): i is ContextMenuSubmenuItem => i.type === "submenu" && i.label === "Oper"
		);
		expect(operSub).toBeDefined();
		expect(operSub?.items.some((i) => "label" in i && i.label === "Oper WHOIS")).toBe(true);
		expect(operSub?.items.some((i) => "label" in i && i.label === "X-Lines")).toBe(true);
		expect(operSub?.items.some((i) => "label" in i && i.label === "Force")).toBe(true);
		expect(operSub?.items.some((i) => "label" in i && i.label === "OperServ")).toBe(true);

		// always + not oper => shown on channel & network too
		const chanAlways = generateChannelContextMenu(
			makeStore({operMenuMode: "always"}),
			chan,
			makeNetwork(false)
		);
		expect(chanAlways.some((i) => i.type === "submenu" && i.label === "Oper")).toBe(true);

		const netAlways = generateChannelContextMenu(
			makeStore({operMenuMode: "always"}),
			lobby,
			makeNetwork(false)
		);
		expect(netAlways.some((i) => i.type === "submenu" && i.label === "Oper")).toBe(true);

		// never + oper => hidden
		const neverShown = generateUserContextMenu(
			makeStore({operMenuMode: "never"}),
			chan,
			makeNetwork(true),
			user
		);
		expect(neverShown.find((i) => "label" in i && i.label === "Oper")).toBeUndefined();
	});

	it("filters custom context menu entries using when.isOper", () => {
		const chan = makeChan(ChanType.CHANNEL);
		const user = {nick: "bob", modes: []};
		const custom = JSON.stringify([
			{
				scope: "user",
				label: "Custom Oper Check",
				command: "/msg OperServ INFO {{nick}}",
				when: {isOper: true},
			},
		]);

		const nonOperItems = generateUserContextMenu(
			makeStore({customContextMenus: custom}),
			chan,
			makeNetwork(false),
			user
		);
		expect(nonOperItems.some((i) => "label" in i && i.label === "Custom Oper Check")).toBe(
			false
		);

		const operItems = generateUserContextMenu(
			makeStore({customContextMenus: custom}),
			chan,
			makeNetwork(true),
			user
		);
		expect(operItems.some((i) => "label" in i && i.label === "Custom Oper Check")).toBe(true);
	});

	it("opens OperActionModal instead of firing destructive commands immediately, and submits formatted command", async () => {
		const wrapper = mount(OperActionModal);

		const chan = makeChan(ChanType.CHANNEL);
		const user = {nick: "spammer", modes: []};
		const items = generateUserContextMenu(makeStore(), chan, makeNetwork(true), user);
		const operSub = items.find(
			(i): i is ContextMenuSubmenuItem => i.type === "submenu" && i.label === "Oper"
		)!;
		const operservSub = operSub.items.find(
			(i): i is ContextMenuSubmenuItem => i.type === "submenu" && i.label === "OperServ"
		)!;
		const akillItem = operservSub.items.find(
			(i) => i.type === "item" && i.label === "AKILL Add…"
		) as any;

		akillItem.action();
		await wrapper.vm.$nextTick();

		// Not emitted yet — modal is open with preview
		expect(emit).not.toHaveBeenCalled();
		expect(wrapper.find(".oper-command-preview code").text()).toBe(
			"/msg OperServ AKILL ADD +7d spammer Requested by IRC Operator"
		);

		// Verify CRLF sanitization helper directly
		expect(sanitizeOperArg("Flooding\r\nQUIT")).toBe("Flooding  QUIT");

		// Change duration & reason
		await wrapper.find("#oper-field-duration").setValue("30d");
		await wrapper.find("#oper-field-reason").setValue("Spamming channels");
		expect(wrapper.find(".oper-command-preview code").text()).toBe(
			"/msg OperServ AKILL ADD +30d spammer Spamming channels"
		);

		await wrapper.find("form").trigger("submit");
		expect(emit).toHaveBeenCalledWith("input", {
			target: 7,
			text: "/msg OperServ AKILL ADD +30d spammer Spamming channels",
		});

		wrapper.unmount();
		eventbus.emit("escapekey");
	});
});
