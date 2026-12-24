// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import type {Store} from "vuex";
import {createSettingsStore} from "../../../client/js/store-settings";
import type {State} from "../../../client/js/store";

const {emit} = vi.hoisted(() => ({emit: vi.fn()}));
vi.mock("../../../client/js/socket", () => ({default: {emit}}));

it("persists and syncs custom aliases through the shared settings path", () => {
	window.localStorage.clear();
	const rootStore = {commit: vi.fn()} as unknown as Store<State>;
	const module = createSettingsStore(rootStore);
	const state = module.state as Record<string, unknown>;
	const value = JSON.stringify({greet: "msg {{nick}} hello"});

	module.actions.update(
		{
			state,
			commit: (name, payload) => module.mutations.set(state, payload),
		} as never,
		{name: "customAliases", value, sync: true}
	);

	expect(JSON.parse(window.localStorage.getItem("settings") || "{}").customAliases).toBe(value);
	expect(emit).toHaveBeenCalledWith("setting:set", {name: "customAliases", value});
});
