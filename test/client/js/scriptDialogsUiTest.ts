// @vitest-environment jsdom
import {mount} from "@vue/test-utils";
import {beforeEach, describe, expect, it, vi} from "vitest";
import {
	pushScriptNotification,
	scriptsState,
	setScriptsDialogs,
} from "../../../client/js/scriptsStore";
import ScriptDialogOverlay from "../../../client/components/Scripts/ScriptDialogOverlay.vue";
import ScriptNotifications from "../../../client/components/Scripts/ScriptNotifications.vue";

const {emit} = vi.hoisted(() => ({emit: vi.fn()}));

vi.mock("../../../client/js/socket", () => ({
	default: {
		emit,
		on: vi.fn(),
	},
}));

describe("Declarative Script Dialogs & Notifications UI", () => {
	beforeEach(() => {
		emit.mockClear();
		setScriptsDialogs([]);
		scriptsState.notifications = [];
		scriptsState.focusedDialogId = null;
	});

	it("renders all declarative controls safely without raw HTML injection and emits interactions", async () => {
		setScriptsDialogs([
			{
				dialogId: "dlg-1",
				scriptId: "s1",
				scriptName: "ModScript",
				title: "Safe <img src=x onerror=alert(1)> Dialog",
				mode: "modal",
				width: "md",
				createdAt: 1000,
				updatedAt: 1000,
				controls: [
					{type: "heading", text: "Section", level: 3},
					{type: "paragraph", text: "<script>alert(1)</script>", tone: "warn"},
					{type: "divider"},
					{type: "text", id: "nick", label: "Target Nick", value: "alice"},
					{type: "textarea", id: "note", label: "Note", value: "initial"},
					{type: "checkbox", id: "silent", label: "Silent", checked: false},
					{
						type: "radio",
						id: "severity",
						label: "Severity",
						value: "low",
						options: [
							{label: "Low", value: "low"},
							{label: "High", value: "high"},
						],
					},
					{
						type: "select",
						id: "action",
						label: "Action",
						value: "warn",
						options: [
							{label: "Warn", value: "warn"},
							{label: "Kick", value: "kick"},
						],
					},
					{
						type: "tabs",
						id: "t1",
						tabs: [
							{
								id: "tabA",
								label: "Details",
								controls: [
									{
										type: "table",
										columns: ["Nick", "Count"],
										rows: [["alice", "2"]],
									},
									{type: "list", items: ["Rule 1", "Rule 2"], ordered: true},
									{type: "progress", label: "Quota", value: 50, max: 100},
								],
							},
						],
					},
					{type: "button", id: "pingBtn", label: "Ping"},
					{
						type: "button",
						id: "submitBtn",
						label: "Apply",
						variant: "primary",
						submit: true,
					},
				],
			},
		]);

		const wrapper = mount(ScriptDialogOverlay);

		// Raw HTML tags must be escaped as literal text, never parsed as DOM elements
		expect(wrapper.find("img").exists()).toBe(false);
		expect(wrapper.find("script").exists()).toBe(false);
		expect(wrapper.text()).toContain("Safe <img src=x onerror=alert(1)> Dialog");
		expect(wrapper.text()).toContain("<script>alert(1)</script>");
		expect(wrapper.text()).toContain("Rule 1");
		expect(wrapper.find("progress").exists()).toBe(true);

		// Update text input & checkbox
		await wrapper.find("input[type='text']").setValue("bob");
		await wrapper.find("input[type='checkbox']").setValue(true);

		// Click non-submit action button
		const pingBtn = wrapper.findAll("button").find((b) => b.text() === "Ping");
		await pingBtn!.trigger("click");
		expect(emit).toHaveBeenCalledWith(
			"scripts:dialog:interact",
			expect.objectContaining({
				dialogId: "dlg-1",
				kind: "action",
				controlId: "pingBtn",
				values: expect.objectContaining({nick: "bob", silent: true}),
			})
		);

		// Submit form
		await wrapper.find("form").trigger("submit");
		expect(emit).toHaveBeenCalledWith(
			"scripts:dialog:interact",
			expect.objectContaining({
				dialogId: "dlg-1",
				kind: "submit",
				values: expect.objectContaining({nick: "bob", silent: true}),
			})
		);

		// Close button emits scripts:dialog:close
		await wrapper.find("button[aria-label='Close dialog']").trigger("click");
		expect(emit).toHaveBeenCalledWith("scripts:dialog:close", {dialogId: "dlg-1"});
	});

	it("renders panel mode dialogs and dismissible toast notifications", async () => {
		setScriptsDialogs([
			{
				dialogId: "pnl-1",
				scriptId: "s1",
				scriptName: "Monitor",
				title: "Live Panel",
				mode: "panel",
				width: "sm",
				createdAt: 1000,
				updatedAt: 1000,
				controls: [{type: "paragraph", text: "Connected"}],
			},
		]);

		const overlay = mount(ScriptDialogOverlay);
		expect(overlay.find(".scripts-custom-panel").exists()).toBe(true);
		expect(overlay.text()).toContain("Live Panel");

		pushScriptNotification({
			id: "n-1",
			scriptId: "s1",
			scriptName: "Monitor",
			title: "Alert",
			body: "Keyword matched",
			level: "warn",
			timeoutMs: 10000,
			timestamp: Date.now(),
		});

		const toasts = mount(ScriptNotifications);
		expect(toasts.text()).toContain("Alert");
		expect(toasts.text()).toContain("Keyword matched");

		await toasts.find("button[aria-label='Dismiss notification']").trigger("click");
		expect(scriptsState.notifications).toHaveLength(0);
	});
});
