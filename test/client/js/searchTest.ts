// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {shallowMount} from "@vue/test-utils";
import {nextTick} from "vue";
import SearchResults from "../../../client/components/Windows/SearchResults.vue";
import {key, store} from "../../../client/js/store";
import type {ClientNetwork} from "../../../client/js/types";
import "../../../client/js/socket-events/search";

const {socket, emit} = vi.hoisted(() => ({socket: new EventTarget(), emit: vi.fn()}));
const {router} = vi.hoisted(() => ({router: {push: vi.fn()}}));

vi.mock("../../../client/js/socket", () => ({
	default: {
		on: (event: string, fn: (data: unknown) => void) =>
			socket.addEventListener(event, (e) => fn((e as CustomEvent).detail)),
		emit,
	},
}));
vi.mock("../../../client/js/router", () => ({switchToChannel: vi.fn()}));
vi.mock("vue-router", () => ({
	useRoute: () => ({params: {id: "1"}, query: {q: "hello"}}),
	useRouter: () => router,
}));

function mountResults() {
	store.commit("networks", [
		{uuid: "network", channels: [{id: 1, name: "#test"}]} as ClientNetwork,
	]);
	store.commit("isConnected", true);
	return shallowMount(SearchResults, {global: {plugins: [[store, key]]}});
}

async function respond(dates: Date[], hasMore: boolean) {
	const query = store.state.messageSearchPendingQuery!;
	const results = dates.map((time, index) => ({id: query.offset + index, time, users: []}));
	socket.dispatchEvent(new CustomEvent("search:results", {detail: {...query, results, hasMore}}));
	await nextTick();
}

it("hides the older messages button after a full final page", async () => {
	const wrapper = mountResults();

	try {
		await respond(Array(100).fill(new Date()), true);
		await wrapper.get(".show-more button").trigger("click");
		expect(store.state.messageSearchPendingQuery?.offset).toBe(100);
		await respond(Array(100).fill(new Date()), false);
		expect(wrapper.findAll(".result")).toHaveLength(200);
		expect(wrapper.get(".show-more").isVisible()).toBe(false);
	} finally {
		wrapper.unmount();
	}
});

it("separates dates a week apart and groups same-day results", async () => {
	const wrapper = mountResults();

	try {
		await respond(
			[new Date(2026, 0, 1), new Date(2026, 0, 8), new Date(2026, 0, 8, 12)],
			false
		);
		expect(wrapper.findAll("date-marker-stub")).toHaveLength(2);
	} finally {
		wrapper.unmount();
	}
});

it("requests surrounding history and opens the channel at a clicked search result", async () => {
	const wrapper = mountResults();
	const time = new Date(2026, 0, 1, 12);

	try {
		await respond([time], false);
		await wrapper.get(".result").trigger("click");
		expect(emit).toHaveBeenCalledWith("history:around", {target: 1, time: time.getTime()});
		expect(router.push).toHaveBeenCalledWith({
			name: "RoutedChat",
			params: {id: 1},
			query: {jumpTime: String(time.getTime())},
		});
	} finally {
		wrapper.unmount();
	}
});
