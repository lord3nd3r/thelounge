import {expect, it, vi} from "vitest";
import {generateUserContextMenu} from "../../../client/js/helpers/contextMenu";
import type {TypedStore} from "../../../client/js/store";

const {emit} = vi.hoisted(() => ({emit: vi.fn()}));

vi.mock("../../../client/js/socket", () => ({default: {emit}}));
vi.mock("../../../client/js/router", () => ({switchToChannel: vi.fn()}));

it("adds declarative user menu entries with context variable expansion", () => {
	const channel = {id: 7, name: "#room", type: "channel", users: [], muted: false};
	const network = {name: "Network", nick: "me", channels: []};
	const store = {
		state: {
			settings: {
				customContextMenus: JSON.stringify([
					{scope: "user", label: "Greet", command: "msg {{nick}} {{greeting}}"},
				]),
				contextVariables: JSON.stringify({greeting: "Hello {{nick}}"}),
			},
			activeChannel: {channel, network},
		},
		getters: {},
	} as unknown as TypedStore;

	const menu = generateUserContextMenu(store, channel as any, network as any, {
		nick: "alice",
		modes: [],
	});
	const item = menu.find((entry) => "label" in entry && entry.label === "Greet");

	expect(item).toBeDefined();

	if (item && "action" in item) {
		item.action();
	}

	expect(emit).toHaveBeenCalledWith("input", {target: 7, text: "/msg alice Hello alice"});
});
