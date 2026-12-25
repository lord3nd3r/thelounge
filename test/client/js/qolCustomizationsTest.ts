// @vitest-environment jsdom
import {describe, expect, it, vi} from "vitest";

vi.mock("../../../client/js/store", () => {
	const fakeStore = {
		state: {
			settings: {
				customToolbarButtons: "[]",
				customKeybindings: "[]",
				customHighlightRules: "[]",
			},
		},
		dispatch: () => Promise.resolve(),
	};
	return {
		useStore: () => fakeStore,
		store: fakeStore,
	};
});

vi.mock("../../../client/js/router", () => ({switchToChannel: vi.fn()}));

vi.mock("../../../client/js/socket", () => ({
	default: {emit: vi.fn()},
}));
import {mount} from "@vue/test-utils";
import {
	evaluateCustomHighlightRules,
	eventToKeyCombo,
	isSafeClientRegex,
	matchesQolWhen,
	normalizeKeyCombo,
	parseCustomToolbarButtons,
} from "../../../client/js/helpers/customQol";
import {parseImportedScripts} from "../../../client/js/helpers/scriptsImportExport";
import QolTab from "../../../client/components/Scripts/QolTab.vue";

describe("Phase 5 QoL customizations & .mrc importer", () => {
	it("parses toolbar buttons with bounds, safe icons, and when filters", () => {
		const buttons = parseCustomToolbarButtons(
			JSON.stringify([
				{
					id: "np",
					label: "Now Playing",
					icon: "fa-music",
					command: "/np",
					when: {network: "Libera*", channel: "#music*"},
				},
				{
					id: "bad-icon",
					label: "Ping",
					icon: "javascript:alert(1)",
					command: "/ping",
				},
				{
					id: "no-action",
					label: "Empty",
				},
			])
		);

		expect(buttons.length).toBe(2);
		expect(buttons[0].icon).toBe("fa-music");
		expect(buttons[1].icon).toBeUndefined();
		expect(matchesQolWhen(buttons[0].when, "Libera.Chat", "#music-lounge")).toBe(true);
		expect(matchesQolWhen(buttons[0].when, "OFTC", "#music-lounge")).toBe(false);
	});

	it("normalizes key combos and rejects bare typing keys", () => {
		expect(normalizeKeyCombo("shift+alt+1")).toBe("Alt+Shift+1");
		expect(normalizeKeyCombo("ctrl+shift+h")).toBe("Ctrl+Shift+H");
		expect(normalizeKeyCombo("f9")).toBe("F9");
		expect(normalizeKeyCombo("a")).toBeNull();
		expect(normalizeKeyCombo("Shift+a")).toBeNull();

		expect(
			eventToKeyCombo({
				key: "h",
				ctrlKey: true,
				shiftKey: true,
				altKey: false,
				metaKey: false,
			})
		).toBe("Ctrl+Shift+H");
	});

	it("validates ReDoS-safe regexes and evaluates scoped highlight rules", () => {
		expect(isSafeClientRegex("\\b(deploy|outage)\\b")).toBe(true);
		expect(isSafeClientRegex("(a+)+$")).toBe(false);

		const rulesJson = JSON.stringify([
			{
				id: "r1",
				name: "Ops Alert",
				pattern: "\\b(deploy|outage)\\b",
				isRegex: true,
				channel: "#ops*",
				highlight: true,
				notify: true,
				enabled: true,
			},
			{
				id: "r2",
				name: "Unsafe",
				pattern: "(a+)+",
				isRegex: true,
				highlight: true,
			},
		]);

		const hit = evaluateCustomHighlightRules(rulesJson, {
			network: "Libera",
			channel: "#ops-prod",
			nick: "alice",
			text: "Starting DEPLOY now",
		});
		expect(hit.matched).toBe(true);
		expect(hit.highlight).toBe(true);
		expect(hit.notify).toBe(true);

		const miss = evaluateCustomHighlightRules(rulesJson, {
			network: "Libera",
			channel: "#random",
			nick: "alice",
			text: "Starting DEPLOY now",
		});
		expect(miss.matched).toBe(false);
	});

	it("parses .mrc files via parseImportedScripts with warnings, aliases, and popups", () => {
		const mrc = [
			"alias hi /say Hello $1!",
			"menu nicklist {",
			"  Whois:/whois $$1",
			"}",
			"on *:TEXT:*!hi*:#test:{",
			"  msg $chan Hello $nick",
			"}",
		].join("\n");

		const parsed = parseImportedScripts("legacy.mrc", mrc);

		expect(parsed.errors).toEqual([]);
		expect(parsed.scripts.length).toBe(1);
		expect(parsed.scripts[0].requestedPermissions).toContain("irc:send");
		expect(parsed.translatedAliases?.hi).toBe("/say Hello $1!");
		expect(parsed.translatedPopups?.length).toBe(1);
		expect(parsed.warnings.length).toBeGreaterThan(0);
	});

	it("renders QolTab.vue cleanly", () => {
		const wrapper = mount(QolTab);

		expect(wrapper.text()).toContain("Custom Toolbar Buttons");
		expect(wrapper.text()).toContain("Custom Keyboard Shortcuts");
		expect(wrapper.text()).toContain("Regex Highlight & Notification Rules");
	});
});
