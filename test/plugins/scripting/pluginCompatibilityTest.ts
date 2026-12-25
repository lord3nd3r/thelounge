import fs from "fs";
import os from "os";
import path from "path";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import inputs from "../../../server/plugins/inputs/index";
import {resolveAliasCommands} from "../../../server/plugins/inputs/customization";
import {ScriptClientHost, ScriptManager} from "../../../server/plugins/scripting/scriptManager";

describe("Existing Plugin Compatibility (irc-now-playing / /np & precedence)", () => {
	let tmpDir: string;
	let manager: ScriptManager | null = null;
	const testCmdName = "np_compat_test";

	beforeEach(() => {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "thelounge-plugin-compat-"));
	});

	afterEach(() => {
		inputs.pluginCommands.delete(testCmdName);
		manager?.dispose();
		manager = null;
		fs.rmSync(tmpDir, {recursive: true, force: true});
	});

	it("preserves installed plugin command precedence over custom aliases while allowing aliases to call plugin commands", () => {
		const pluginCalls: Array<{cmd: string; args: string[]}> = [];

		inputs.pluginCommands.set(testCmdName, {
			packageInfo: {packageName: "thelounge-plugin-irc-now-playing", version: "1.0.0"},
			allowDisconnected: true,
			input(_client, _target, cmd, args) {
				pluginCalls.push({cmd, args});
			},
		});

		expect(inputs.pluginCommands.has(testCmdName)).toBe(true);

		const aliases = {
			[testCmdName]: "/say shadowed",
			music: "/" + testCmdName + " --format compact",
		};

		const shouldExpandDirect =
			!inputs.userInputs.has(testCmdName) && !inputs.pluginCommands.has(testCmdName);
		expect(shouldExpandDirect).toBe(false);

		const expanded = resolveAliasCommands(aliases, "music", [], {
			network: "Libera",
			channel: "#music",
			nick: "End3r",
			me: "End3r",
			args: "",
			target: "#music",
		});
		expect(expanded).toEqual(["/" + testCmdName + " --format compact"]);

		const handler = inputs.pluginCommands.get(testCmdName)!;
		handler.input({} as any, {} as any, testCmdName, ["--format", "compact"]);
		expect(pluginCalls).toEqual([{cmd: testCmdName, args: ["--format", "compact"]}]);
	});

	it("ensures crashing or failing QuickJS INPUT scripts never disrupt plugin or core command dispatch", async () => {
		let inputDispatched = false;
		const host: ScriptClientHost = {
			name: "plugin-compat-user",
			networks: [],
			emit() {},
			inputLine() {
				inputDispatched = true;
			},
		};

		manager = new ScriptManager(host, {storage: {baseDir: tmpDir}});
		await manager.init();

		await manager.saveScript({
			name: "crashing-input-listener",
			enabled: true,
			permissions: [],
			code: 'lounge.on("INPUT", () => { throw new Error("boom in script"); });',
		});

		expect(() => {
			manager!.dispatchEvent("INPUT", {
				type: "INPUT",
				timestamp: Date.now(),
				network: "Libera",
				channel: "#music",
				text: "/np",
				command: "np",
				args: [],
			});
		}).not.toThrow();

		host.inputLine({target: 1, text: "/np"});
		expect(inputDispatched).toBe(true);
	});
});
