import {expect} from "chai";
import EventEmitter from "events";
import fs from "fs";
import os from "os";
import path from "path";
import {afterEach, beforeEach, describe, it} from "vitest";
import {resolveAliasCommands} from "../../../server/plugins/inputs/customization";
import {ScriptClientHost, ScriptManager} from "../../../server/plugins/scripting";
import Chan from "../../../server/models/chan";
import Network from "../../../server/models/network";

describe("Enhanced aliases & scripts:invoke MENU bridge", function () {
	let tmpDir: string;
	const managers: ScriptManager[] = [];

	beforeEach(function () {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "thelounge-menu-test-"));
	});

	afterEach(function () {
		while (managers.length > 0) {
			managers.pop()?.dispose();
		}

		fs.rmSync(tmpDir, {recursive: true, force: true});
	});

	it("resolves flat aliases and rich scoped/multi-command aliases with arg guards", function () {
		const aliases = {
			slap: "me slaps $1",
			kb: {
				commands: ["mode {{channel}} +b $1", "kick $1 $*"],
				network: "Libera*",
				channel: "#ops*",
				when: {minArgs: 1, maxArgs: 3},
			},
		};

		// Flat alias still works
		expect(
			resolveAliasCommands(aliases, "slap", ["alice"], {
				network: "AnyNet",
				channel: "#general",
			})
		).to.deep.equal(["me slaps alice"]);

		// Rich alias matches scope and expands multiple commands
		expect(
			resolveAliasCommands(aliases, "kb", ["troll", "spam"], {
				network: "Libera.Chat",
				channel: "#ops-main",
			})
		).to.deep.equal(["mode #ops-main +b troll", "kick troll troll spam"]);

		// Scope mismatch returns null
		expect(
			resolveAliasCommands(aliases, "kb", ["troll"], {
				network: "OFTC",
				channel: "#ops-main",
			})
		).to.equal(null);

		// minArgs mismatch returns null
		expect(
			resolveAliasCommands(aliases, "kb", [], {
				network: "Libera.Chat",
				channel: "#ops-main",
			})
		).to.equal(null);
	});

	it("dispatches scripts:invoke to QuickJS MENU event listeners with filtering and isolation", async function () {
		const irc = new EventEmitter() as any;
		irc.connected = true;
		irc.sent = [] as {target: string; message: string}[];

		irc.say = (target: string, message: string) => {
			irc.sent.push({target, message});
		};

		const network = new Network({
			uuid: "net-1",
			name: "Libera.Chat",
			host: "irc.libera.chat",
			nick: "me",
			channels: [new Chan({id: 1, name: "#general"})],
		});
		network.irc = irc;

		const client: ScriptClientHost = {
			name: "alice",
			networks: [network],
			inputLine() {
				// no-op
			},
		};

		const mgr = new ScriptManager(client, {
			storage: {baseDir: tmpDir, persistToDisk: true},
		});
		managers.push(mgr);
		await mgr.init();

		const {script} = await mgr.saveScript({
			name: "MenuHandler",
			enabled: true,
			permissions: ["irc:send", "storage"],
			code: `
				lounge.on("MENU", {action: "whois-notes"}, (ev) => {
					lounge.vars.set("lastMenu", {nick: ev.nick, scope: ev.scope, url: ev.url});
					lounge.irc.say(ev.network, ev.channel, "Notes for " + ev.nick);
				});
			`,
		});

		const count = mgr.invokeScriptMenuAction({
			scriptId: script!.id,
			action: "whois-notes",
			scope: "user",
			network: "Libera.Chat",
			networkUuid: "net-1",
			channel: "#general",
			nick: "bob",
			me: "me",
			url: "https://example.com",
		});

		expect(count).to.equal(1);
		expect(irc.sent).to.deep.equal([{target: "#general", message: "Notes for bob"}]);
		expect(mgr.getVariables().find((v) => v.key === "lastMenu")?.value).to.deep.equal({
			nick: "bob",
			scope: "user",
			url: "https://example.com",
		});

		// Unmatched action is not invoked
		const unmatched = mgr.invokeScriptMenuAction({
			action: "other-action",
			scope: "user",
			network: "Libera.Chat",
		});
		expect(unmatched).to.equal(0);
	});
});
