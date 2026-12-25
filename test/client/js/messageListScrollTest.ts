// @vitest-environment jsdom
import {mount} from "@vue/test-utils";
import {describe, expect, it, vi, beforeAll} from "vitest";
import {reactive, nextTick, defineComponent, h} from "vue";
import {createRouter, createMemoryHistory, Router} from "vue-router";
import {key as storeKey} from "../../../client/js/store";
import MessageList from "../../../client/components/MessageList.vue";

vi.mock("../../../client/js/router", () => ({
	switchToChannel: vi.fn(),
	navigate: vi.fn(),
	router: {},
}));
vi.mock("../../../client/js/socket", () => ({default: {emit: vi.fn(), on: vi.fn()}}));

const VIEWPORT = 200;
const SHORT_MSG = 20;
const TALL_MSG = 60;

beforeAll(() => {
	(window as any).IntersectionObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	};

	// jsdom has no layout, so fake one: .chat is the scroll container (VIEWPORT px
	// tall) and every .msg is SHORT_MSG px, or TALL_MSG px when marked LONG.
	const tops = new WeakMap<HTMLElement, number>();
	const maxScroll = (el: HTMLElement) => Math.max(0, el.scrollHeight - el.offsetHeight);

	Object.defineProperty(HTMLElement.prototype, "scrollTop", {
		configurable: true,
		get(this: HTMLElement) {
			return Math.min(tops.get(this) ?? 0, maxScroll(this));
		},
		set(this: HTMLElement, value: number) {
			tops.set(this, Math.max(0, Math.min(value, maxScroll(this))));
		},
	});
	Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
		configurable: true,
		get(this: HTMLElement) {
			if (!this.classList?.contains("chat")) {
				return 0;
			}

			let height = 10;
			this.querySelectorAll(".msg").forEach((msg) => {
				height += (msg.getAttribute("data-from") || "").includes("LONG")
					? TALL_MSG
					: SHORT_MSG;
			});

			return Math.max(VIEWPORT, height);
		},
	});
	Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
		configurable: true,
		get(this: HTMLElement) {
			return this.classList.contains("chat") ? VIEWPORT : SHORT_MSG;
		},
	});

	// Center the element in the viewport, like a real scrollIntoView({block: "center"}).
	HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
		const chat = this.closest(".chat") as HTMLElement | null;

		if (!chat) {
			return;
		}

		const messages = Array.from(chat.querySelectorAll<HTMLElement>(".msg"));
		let offset = 10;

		for (const msg of messages) {
			if (msg === this) {
				break;
			}

			offset += (msg.getAttribute("data-from") || "").includes("LONG") ? TALL_MSG : SHORT_MSG;
		}

		chat.scrollTop = offset - VIEWPORT / 2;
	};
});

const BASE_TIME = 1700000000000;

function chan(id: number, count: number, tall = false) {
	const messages = Array.from({length: count}, (_, i) => ({
		id: id * 10000 + i,
		msgid: `m${id}-${i}`,
		type: "message",
		text: "message " + i,
		time: new Date(BASE_TIME + i * 1000),
		from: {nick: (tall ? "LONG" : "") + "nick" + (i % 3)},
		self: false,
	}));

	return reactive({
		id,
		name: "#c" + id,
		type: "channel",
		messages,
		firstUnread: 0,
		moreHistoryAvailable: false,
		historyLoading: false,
		scrolledToBottom: true,
		pendingMessage: "",
		users: [],
	});
}

async function settle() {
	for (let i = 0; i < 6; i++) {
		await nextTick();
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
}

async function mountList(channelA: ReturnType<typeof chan>, query = "") {
	const router: Router = createRouter({
		history: createMemoryHistory(),
		routes: [{path: "/chan-:id", component: {render: () => null}}],
	});
	await router.push("/chan-1" + query);

	const store = {
		state: {settings: {statusMessages: "shown"}, isConnected: true},
		commit() {},
		dispatch() {},
	};
	const network = reactive({name: "net", nick: "me", serverOptions: {supportsReply: false}});

	// Chat.vue reuses a single MessageList instance and swaps its channel prop.
	const Host = defineComponent({
		props: {channel: {type: Object, required: true}},
		setup(props) {
			return () => h(MessageList, {channel: props.channel as any, network: network as any});
		},
	});

	const wrapper = mount(Host, {
		props: {channel: channelA},
		global: {
			plugins: [router],
			provide: {[storeKey as symbol]: store},
			stubs: {ParsedMessage: true},
		},
	});
	await settle();

	const chat = wrapper.find(".chat").element as HTMLElement;
	return {wrapper, chat, router};
}

function distanceFromBottom(chat: HTMLElement) {
	return chat.scrollHeight - chat.scrollTop - chat.offsetHeight;
}

describe("MessageList scroll position on channel switch", () => {
	it("scrolls to the bottom when switching to a channel with the same message count but taller content", async () => {
		const a = chan(1, 100);
		const b = chan(2, 100, true);
		const {wrapper, chat} = await mountList(a);

		expect(distanceFromBottom(chat)).toBeLessThanOrEqual(1);

		await wrapper.setProps({channel: b});
		await settle();

		expect(chat.scrollHeight - chat.offsetHeight).toBeGreaterThan(0);
		expect(distanceFromBottom(chat)).toBeLessThanOrEqual(1);
		expect(b.scrolledToBottom).toBe(true);
		wrapper.unmount();
	});

	it("scrolls to the bottom of the new channel after being scrolled up in the previous one", async () => {
		const a = chan(1, 100);
		const b = chan(2, 100);
		const {wrapper, chat} = await mountList(a);

		chat.scrollTop = 300;
		// The first scroll event after a programmatic jump is ignored by the component.
		chat.dispatchEvent(new Event("scroll"));
		chat.dispatchEvent(new Event("scroll"));
		await settle();
		expect(a.scrolledToBottom).toBe(false);
		expect(chat.scrollTop).toBe(300);

		await wrapper.setProps({channel: b});
		await settle();

		expect(distanceFromBottom(chat)).toBeLessThanOrEqual(1);
		expect(b.scrolledToBottom).toBe(true);
		wrapper.unmount();
	});

	it("does not override a search-result jump when route.query.jumpTime is present", async () => {
		const a = chan(1, 100);
		const b = chan(2, 100, true);
		const {wrapper, chat, router} = await mountList(a);

		// Opening a search result navigates with jumpTime/jumpMsgid in the query.
		// Land the query first (B's msgid is not in A, so nothing is jumped to and
		// the query is kept), then switch to the taller channel B.
		const targetIndex = 10;
		await router.push({
			path: "/chan-2",
			query: {
				jumpTime: String(b.messages[targetIndex].time.getTime()),
				jumpMsgid: b.messages[targetIndex].msgid,
			},
		});
		await settle();
		const before = chat.scrollTop;
		await wrapper.setProps({channel: b});
		await settle();

		// The channel-switch jump to the bottom must not run while a search jump is pending.
		expect(chat.scrollHeight).toBeGreaterThan(chat.offsetHeight + before + 30);
		expect(chat.scrollTop).toBe(before);
		expect(distanceFromBottom(chat)).toBeGreaterThan(30);

		wrapper.unmount();
	});
});
