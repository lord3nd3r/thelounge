// @vitest-environment jsdom
import {mount} from "@vue/test-utils";
import {beforeEach, describe, expect, it, vi} from "vitest";
import {
	buildBackupBundleJson,
	buildScriptExportJson,
	buildScriptSaveFromImport,
	parseAliasesSetting,
	parseContextMenusSetting,
	parseImportedScripts,
	serializeAliasesSetting,
	serializeContextMenusSetting,
} from "../../../client/js/helpers/scriptsImportExport";
import {
	scriptsState,
	setScriptsList,
	setScriptsLogs,
	setScriptsTimers,
	setScriptsValidation,
	setScriptsVars,
} from "../../../client/js/scriptsStore";
import {key as storeKey} from "../../../client/js/store";
import ScriptsWindow from "../../../client/components/Windows/Scripts.vue";

const {emit} = vi.hoisted(() => ({emit: vi.fn()}));

vi.mock("../../../client/js/router", () => ({switchToChannel: vi.fn()}));

vi.mock("../../../client/js/socket", () => ({
	default: {
		emit,
		on: vi.fn(),
	},
}));

function createMockStore() {
	return {
		state: {
			sidebarOpen: false,
			settings: {
				customAliases: JSON.stringify({slap: "me slaps $1"}),
				customContextMenus: JSON.stringify([
					{scope: "user", label: "Whois", command: "whois {{nick}}"},
				]),
				contextVariables: JSON.stringify({greeting: "hello"}),
			},
		},
		dispatch: vi.fn(),
		commit: vi.fn(),
	};
}

describe("Script Editor import/export helpers", () => {
	it("imports .js files safely disabled with zero permissions", () => {
		const res = parseImportedScripts("my-greeter.js", "lounge.log.info('hi');");
		expect(res.errors).toHaveLength(0);
		expect(res.scripts).toHaveLength(1);
		expect(res.scripts[0].name).toBe("my-greeter");
		expect(res.scripts[0].requestedPermissions).toEqual([]);

		const saveInput = buildScriptSaveFromImport(res.scripts[0], false);
		expect(saveInput.enabled).toBe(false);
		expect(saveInput.permissions).toEqual([]);
	});

	it("imports JSON backup bundles, filters invalid permissions, and enforces least privilege by default", () => {
		const bundle = JSON.stringify({
			version: 1,
			scripts: [
				{
					name: "AutoOp",
					description: "Ops trusted users",
					permissions: ["irc:command", "not:a:real:perm"],
					code: "lounge.log.info('loaded');",
				},
			],
			variables: [{key: "ops", value: ["alice"]}],
		});

		const parsed = parseImportedScripts("backup.json", bundle);
		expect(parsed.errors).toHaveLength(0);
		expect(parsed.scripts).toHaveLength(1);
		expect(parsed.scripts[0].requestedPermissions).toEqual(["irc:command"]);
		expect(parsed.variables).toEqual([{key: "ops", value: ["alice"]}]);

		const leastPriv = buildScriptSaveFromImport(parsed.scripts[0], false);
		expect(leastPriv.enabled).toBe(false);
		expect(leastPriv.permissions).toEqual([]);

		const optIn = buildScriptSaveFromImport(parsed.scripts[0], true);
		expect(optIn.enabled).toBe(false);
		expect(optIn.permissions).toEqual(["irc:command"]);
	});

	it("round-trips single script export, backup export, aliases, and context menus", () => {
		const script = {
			id: "s1",
			name: "Ping",
			description: "Replies to !ping",
			code: "lounge.log.info('ok');",
			enabled: true,
			permissions: ["irc:send" as const],
			createdAt: 100,
			updatedAt: 200,
			consecutiveErrors: 0,
			autoDisabled: false,
		};

		const single = parseImportedScripts("ping.json", buildScriptExportJson(script));
		expect(single.errors).toHaveLength(0);
		expect(single.scripts[0].name).toBe("Ping");

		const backup = parseImportedScripts(
			"backup.json",
			buildBackupBundleJson([script], [{key: "k", value: 123, updatedAt: 100}])
		);
		expect(backup.errors).toHaveLength(0);
		expect(backup.scripts).toHaveLength(1);
		expect(backup.variables).toEqual([{key: "k", value: 123}]);

		const aliases = parseAliasesSetting(
			serializeAliasesSetting([{name: "/NP", command: "me is listening"}])
		);
		expect(aliases).toEqual([{name: "np", command: "me is listening"}]);

		const menus = parseContextMenusSetting(
			serializeContextMenusSetting([{scope: "channel", label: "Topic", command: "topic"}])
		);
		expect(menus).toEqual([{scope: "channel", label: "Topic", command: "topic"}]);
	});
});

describe("Scripts Window UI (Script Editor & Add-on Manager)", () => {
	beforeEach(() => {
		emit.mockClear();
		setScriptsList([
			{
				id: "s1",
				name: "Greeter",
				description: "Says hello",
				code: "lounge.log.info('hi');",
				enabled: true,
				permissions: ["irc:send"],
				createdAt: 1000,
				updatedAt: 2000,
				consecutiveErrors: 0,
				autoDisabled: false,
			},
		]);
		setScriptsVars([{key: "hits", value: 7, updatedAt: 3000}]);
		setScriptsTimers([
			{
				id: "t1",
				scriptId: "s1",
				scriptName: "Greeter",
				name: "heartbeat",
				intervalMs: 60000,
				repeat: true,
				createdAt: 1000,
				nextRunAt: 61000,
				runCount: 3,
			},
		]);
		setScriptsLogs([
			{
				id: "l1",
				timestamp: 4000,
				scriptId: "s1",
				scriptName: "Greeter",
				level: "audit",
				message: "Script enabled",
			},
		]);
		scriptsState.validation = null;
		scriptsState.statusMessage = "";
		scriptsState.errorMessage = "";
	});

	function mountWindow() {
		const mockStore = createMockStore();
		return mount(ScriptsWindow, {
			global: {
				provide: {
					[storeKey as symbol]: mockStore,
				},
				stubs: {
					SidebarToggle: {template: "<button class='lt' />"},
				},
			},
		});
	}

	it("renders installed scripts, toggles permissions, validates, and saves via socket", async () => {
		const wrapper = mountWindow();

		expect(emit).toHaveBeenCalledWith("scripts:list");
		expect(wrapper.text()).toContain("Greeter");
		expect(wrapper.text()).toContain("irc:send");

		// Select the existing script
		await wrapper.find(".scripts-list-item").trigger("click");

		// Toggle a permission checkbox ("storage")
		const permCheckboxes = wrapper.findAll(".scripts-permission-card input[type='checkbox']");
		expect(permCheckboxes.length).toBe(8);
		await permCheckboxes[4].trigger("change"); // storage

		// Validate
		const validateBtn = wrapper.findAll("button").find((b) => b.text() === "Validate");
		expect(validateBtn).toBeDefined();
		await validateBtn!.trigger("click");
		expect(emit).toHaveBeenCalledWith("scripts:validate", {code: "lounge.log.info('hi');"});

		// Display validation error
		setScriptsValidation({
			valid: false,
			errors: [{message: "Unexpected token", line: 1}],
			warnings: ["Watch out"],
		});
		await wrapper.vm.$nextTick();
		expect(wrapper.text()).toContain("Line 1: Unexpected token");
		expect(wrapper.text()).toContain("Watch out");

		// Save & Reload
		const saveBtn = wrapper.findAll("button").find((b) => b.text() === "Save & Reload");
		await saveBtn!.trigger("click");
		expect(emit).toHaveBeenCalledWith(
			"scripts:save",
			expect.objectContaining({
				id: "s1",
				name: "Greeter",
				permissions: expect.arrayContaining(["irc:send", "storage"]),
			})
		);
	});

	it("switches across tabs, clears timers, views logs/variables, loads examples, and triggers emergency stop", async () => {
		const wrapper = mountWindow();

		// Variables tab
		await wrapper
			.findAll("[role='tab']")
			.find((t) => t.text().includes("Variables"))!
			.trigger("click");
		expect(wrapper.text()).toContain("hits");

		// Timers tab + Clear
		await wrapper
			.findAll("[role='tab']")
			.find((t) => t.text().includes("Timers"))!
			.trigger("click");
		expect(wrapper.text()).toContain("heartbeat");
		const clearTimerBtn = wrapper.findAll("button").find((b) => b.text() === "Clear");
		await clearTimerBtn!.trigger("click");
		expect(emit).toHaveBeenCalledWith("scripts:timers:clear", {timerId: "t1"});

		// Logs tab + Emergency Stop
		await wrapper
			.findAll("[role='tab']")
			.find((t) => t.text().includes("Console & Logs"))!
			.trigger("click");
		expect(wrapper.text()).toContain("Script enabled");
		const stopBtn = wrapper
			.findAll("button")
			.find((b) => b.text() === "Emergency Stop All Scripts");
		await stopBtn!.trigger("click");
		expect(emit).toHaveBeenCalledWith("scripts:emergency-stop");

		// API & Examples tab -> Load Example switches back to Scripts tab with example loaded
		await wrapper
			.findAll("[role='tab']")
			.find((t) => t.text().includes("API & Examples"))!
			.trigger("click");
		expect(wrapper.text()).toContain("Auto-Greeter");
		const loadExBtn = wrapper.findAll("button").find((b) => b.text() === "Load Example");
		await loadExBtn!.trigger("click");
		await wrapper.vm.$nextTick();
		expect(wrapper.text()).toContain('Loaded example "Auto-Greeter"');
	});
});
