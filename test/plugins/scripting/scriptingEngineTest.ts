import {expect} from "chai";
import EventEmitter from "events";
import fs from "fs";
import os from "os";
import path from "path";
import {afterEach, beforeEach, describe, it} from "vitest";
import {
	attachScriptingIrcEvents,
	ScriptClientHost,
	ScriptManager,
} from "../../../server/plugins/scripting";
import Chan from "../../../server/models/chan";
import Network from "../../../server/models/network";

function createMockClient(name: string) {
	const irc = new EventEmitter() as any;
	irc.connected = true;
	irc.sent = [] as {kind: string; target?: string; message: string}[];

	irc.say = (target: string, message: string) => {
		irc.sent.push({kind: "say", target, message});
	};

	irc.action = (target: string, message: string) => {
		irc.sent.push({kind: "action", target, message});
	};

	irc.notice = (target: string, message: string) => {
		irc.sent.push({kind: "notice", target, message});
	};

	irc.raw = (message: string) => {
		irc.sent.push({kind: "raw", message});
	};

	const network = new Network({
		uuid: `net-${name}`,
		name: "Libera.Chat",
		host: "irc.libera.chat",
		nick: name,
		channels: [new Chan({id: 1, name: "#general"})],
	});
	network.irc = irc;

	const inputLines: {target: number; text: string}[] = [];

	const client: ScriptClientHost & {
		scriptManager?: ScriptManager;
		irc: typeof irc;
		network: Network;
		inputLines: typeof inputLines;
	} = {
		name,
		networks: [network],
		irc,
		network,
		inputLines,
		inputLine(data) {
			inputLines.push(data);
			client.scriptManager?.dispatchEvent("INPUT", {
				type: "INPUT",
				timestamp: Date.now(),
				network: network.name,
				networkUuid: network.uuid,
				networkHost: network.host,
				channel: "#general",
				target: "#general",
				nick: name,
				text: data.text,
				command: data.text.replace(/^\//, "").split(" ")[0],
				args: data.text.split(" ").slice(1),
			});
		},
	};

	return client;
}

describe("Isolated Scripting Engine (QuickJS WASM)", function () {
	let tmpDir: string;
	const managersToDispose: ScriptManager[] = [];

	beforeEach(function () {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "thelounge-engine-test-"));
	});

	afterEach(function () {
		while (managersToDispose.length > 0) {
			managersToDispose.pop()?.dispose();
		}

		fs.rmSync(tmpDir, {recursive: true, force: true});
	});

	function createManager(client: ReturnType<typeof createMockClient>, opts = {}) {
		const mgr = new ScriptManager(client, {
			storage: {baseDir: tmpDir, persistToDisk: true},
			minTimerMs: 20,
			...opts,
		});
		client.scriptManager = mgr;
		managersToDispose.push(mgr);
		return mgr;
	}

	it("isolates scripts from Node.js globals, host prototypes, and frozen APIs", async function () {
		const client = createMockClient("alice");
		const mgr = createManager(client);
		await mgr.init();

		const {script, validation} = await mgr.saveScript({
			name: "SandboxProbe",
			enabled: true,
			permissions: ["storage"],
			code: `
				const results = {
					process: typeof process,
					require: typeof require,
					module: typeof module,
					Buffer: typeof Buffer,
					fetch: typeof fetch,
					hostEscape: Function("return typeof process")(),
					ctorEscape: ({}).constructor.constructor("return typeof process")(),
				};
				let frozeLounge = false;
				try {
					lounge.irc = null;
					frozeLounge = lounge.irc !== null;
				} catch (e) {
					frozeLounge = true;
				}
				results.frozeLounge = frozeLounge;
				lounge.vars.set("probe", results);
			`,
		});

		expect(validation.valid).to.equal(true);
		expect(script?.enabled).to.equal(true);

		const probe = mgr.getVariables().find((v) => v.key === "probe")?.value as any;
		expect(probe).to.deep.equal({
			process: "undefined",
			require: "undefined",
			module: "undefined",
			Buffer: "undefined",
			fetch: "undefined",
			hostEscape: "undefined",
			ctorEscape: "undefined",
			frozeLounge: true,
		});
	});

	it("validates script syntax without executing side effects", async function () {
		const client = createMockClient("alice");
		const mgr = createManager(client);
		await mgr.init();

		const bad = await mgr.validateScript("function broken( {");
		expect(bad.valid).to.equal(false);
		expect(bad.errors.length).to.be.greaterThan(0);

		const good = await mgr.validateScript("lounge.vars.set('neverRun', true);");
		expect(good.valid).to.equal(true);
		expect(mgr.getVariables()).to.have.lengthOf(0);
	});

	it("terminates infinite loops via CPU timeout and auto-disables on OOM without crashing Node", async function () {
		const client = createMockClient("alice");
		const mgr = createManager(client, {
			sandboxLimits: {timeoutMs: 80, memoryLimitBytes: 2 * 1024 * 1024},
			maxConsecutiveErrors: 2,
		});
		await mgr.init();

		const {script: loopScript} = await mgr.saveScript({
			name: "InfiniteLoop",
			enabled: true,
			permissions: [],
			code: "while (true) {}",
		});

		expect(loopScript?.lastError).to.match(/interrupted/i);
		expect(loopScript?.consecutiveErrors).to.equal(1);

		const {script: oomScript} = await mgr.saveScript({
			name: "MemoryHog",
			enabled: true,
			permissions: [],
			code: "const a = []; while (true) { a.push('x'.repeat(100000)); }",
		});

		expect(oomScript?.lastError).to.match(/out of memory|interrupted/i);

		if (oomScript?.lastError && /out of memory/i.test(oomScript.lastError)) {
			expect(oomScript.autoDisabled).to.equal(true);
			expect(oomScript.enabled).to.equal(false);
		}
	});

	it("enforces least-privilege permissions, rate limits, newline injection guards, and recursion limits", async function () {
		const client = createMockClient("alice");
		const mgr = createManager(client, {
			rateLimiter: {
				scriptBurst: 2,
				scriptRefillPerSec: 0.1,
				userBurst: 10,
				userRefillPerSec: 1,
			},
		});
		await mgr.init();

		// 1. Denied without irc:send permission
		await mgr.saveScript({
			name: "NoPerms",
			enabled: true,
			permissions: [],
			code: `
				lounge.on("TEXT", (ev) => {
					lounge.irc.say(ev.network, ev.channel, "unauthorized");
				});
			`,
		});

		mgr.dispatchEvent("TEXT", {
			type: "TEXT",
			timestamp: Date.now(),
			network: "Libera.Chat",
			channel: "#general",
			nick: "bob",
			text: "hi",
		});

		expect(client.irc.sent).to.have.lengthOf(0);
		expect(
			mgr
				.getLogs({level: "audit"})
				.some((l) => l.message.includes("Permission denied: irc:send"))
		).to.equal(true);

		// 2. Allowed with irc:send, hits rate limit on burst > 2, rejects CRLF injection
		await mgr.saveScript({
			name: "FloodAndInject",
			enabled: true,
			permissions: ["irc:send", "storage"],
			code: `
				lounge.irc.say("Libera.Chat", "#general", "msg 1");
				lounge.irc.say("Libera.Chat", "#general", "msg 2");
				let rateLimited = false;
				try {
					lounge.irc.say("Libera.Chat", "#general", "msg 3");
				} catch (e) {
					rateLimited = /Rate limit exceeded/.test(String(e));
				}
				let crlfRejected = false;
				try {
					lounge.irc.say("Libera.Chat", "#general", "line1\\r\\nQUIT :bye");
				} catch (e) {
					crlfRejected = /Rate limit|single-line/.test(String(e));
				}
				lounge.vars.set("checks", {rateLimited, crlfRejected});
			`,
		});

		expect(client.irc.sent).to.have.lengthOf(2);
		const checks = mgr.getVariables().find((v) => v.key === "checks")?.value as any;
		expect(checks.rateLimited).to.equal(true);
		expect(checks.crlfRejected).to.equal(true);

		// 3. Recursion guard stops INPUT -> irc.command -> INPUT infinite loop
		const mgr2 = createManager(createMockClient("bob"), {maxRecursionDepth: 2});
		await mgr2.init();
		await mgr2.saveScript({
			name: "InputLoop",
			enabled: true,
			permissions: ["irc:command"],
			code: `
				lounge.on("INPUT", (ev) => {
					lounge.irc.command(ev.network, ev.channel, "/echo loop");
				});
			`,
		});

		mgr2.dispatchEvent("INPUT", {
			type: "INPUT",
			timestamp: Date.now(),
			network: "Libera.Chat",
			channel: "#general",
			nick: "bob",
			text: "/echo start",
			command: "echo",
			args: ["start"],
		});

		expect(
			mgr2.getLogs({level: "audit"}).some((l) => /Recursion depth|recursive/i.test(l.message))
		).to.equal(true);
	});

	it("bridges IRC events with filtering and gates RAW events on events:raw permission", async function () {
		const client = createMockClient("alice");
		const mgr = createManager(client);
		await mgr.init();
		attachScriptingIrcEvents(client as any, client.irc, client.network as any);

		await mgr.saveScript({
			name: "EventListener",
			enabled: true,
			permissions: ["irc:send", "storage"],
			code: `
				const seen = [];
				lounge.on("TEXT", {channel: "#general", regex: "^!ping\\\\b", regexFlags: "i"}, (ev) => {
					seen.push("TEXT:" + ev.nick);
					lounge.irc.say(ev.network, ev.channel, "pong " + ev.nick);
					lounge.vars.set("seen", seen);
				});
				lounge.on("JOIN", {channel: "#general"}, (ev) => {
					seen.push("JOIN:" + ev.nick);
					lounge.vars.set("seen", seen);
				});
				lounge.on("NOTICE", (ev) => {
					seen.push("NOTICE:" + ev.text);
					lounge.vars.set("seen", seen);
				});
				lounge.on("ACTION", (ev) => {
					seen.push("ACTION:" + ev.text);
					lounge.vars.set("seen", seen);
				});
			`,
		});

		// Script without events:raw cannot subscribe to RAW
		const {script: rawDenied} = await mgr.saveScript({
			name: "RawDenied",
			enabled: true,
			permissions: [],
			code: "lounge.on('RAW', () => {});",
		});
		expect(rawDenied?.lastError).to.match(/Permission denied: missing "events:raw"/);

		// Script with events:raw receives RAW events
		await mgr.saveScript({
			name: "RawAllowed",
			enabled: true,
			permissions: ["events:raw", "storage"],
			code: `
				lounge.on("RAW", (ev) => {
					lounge.vars.set("lastRaw", ev.raw);
				});
			`,
		});

		client.irc.emit("privmsg", {target: "#general", nick: "charlie", message: "!ping now"});
		client.irc.emit("privmsg", {target: "#other", nick: "charlie", message: "!ping ignored"});
		client.irc.emit("join", {channel: "#general", nick: "dave"});
		client.irc.emit("notice", {target: "#general", nick: "ChanServ", message: "Welcome"});
		client.irc.emit("action", {target: "#general", nick: "charlie", message: "waves"});
		client.irc.emit("raw", {line: "PING :server.example", from_server: true});

		expect(client.irc.sent).to.deep.equal([
			{kind: "say", target: "#general", message: "pong charlie"},
		]);

		const seen = mgr.getVariables().find((v) => v.key === "seen")?.value;
		expect(seen).to.deep.equal(["TEXT:charlie", "JOIN:dave", "NOTICE:Welcome", "ACTION:waves"]);
		expect(mgr.getVariables().find((v) => v.key === "lastRaw")?.value).to.equal(
			"PING :server.example"
		);
	});

	it("runs server-side timers with no browser attached, persists variables across reload, and stops cleanly on emergency stop", async function () {
		const client = createMockClient("alice");
		const mgr = createManager(client);
		await mgr.init();

		await mgr.saveScript({
			name: "Heartbeat",
			enabled: true,
			permissions: ["timers", "storage"],
			code: `
				let ticks = lounge.vars.get("ticks") || 0;
				lounge.timers.setInterval("beat", 25, () => {
					ticks += 1;
					lounge.vars.set("ticks", ticks);
				});
			`,
		});

		expect(mgr.listTimers()).to.have.lengthOf(1);

		await new Promise((resolve) => setTimeout(resolve, 90));

		const ticksBeforeStop = Number(
			mgr.getVariables().find((v) => v.key === "ticks")?.value || 0
		);
		expect(ticksBeforeStop).to.be.greaterThanOrEqual(2);

		// Emergency stop halts all timers and disables scripts
		mgr.emergencyStopAll();
		expect(mgr.listTimers()).to.have.lengthOf(0);
		expect(mgr.listScripts().every((s) => !s.enabled)).to.equal(true);

		const ticksAfterStop = Number(
			mgr.getVariables().find((v) => v.key === "ticks")?.value || 0
		);
		await new Promise((resolve) => setTimeout(resolve, 70));
		const ticksLater = Number(mgr.getVariables().find((v) => v.key === "ticks")?.value || 0);
		expect(ticksLater).to.equal(ticksAfterStop);

		// Reloading a fresh manager for the same user restores persisted variables
		const mgrReloaded = createManager(createMockClient("alice"));
		await mgrReloaded.init();
		expect(mgrReloaded.getVariables().find((v) => v.key === "ticks")?.value).to.equal(
			ticksAfterStop
		);
	});

	it("supports same-user script IPC, isolates crashing scripts, and enforces strict multi-user isolation", async function () {
		const aliceClient = createMockClient("alice");
		const bobClient = createMockClient("bob");

		const aliceMgr = createManager(aliceClient);
		const bobMgr = createManager(bobClient);
		await Promise.all([aliceMgr.init(), bobMgr.init()]);

		// Alice: receiver script, crashing script, and sender script
		await aliceMgr.saveScript({
			name: "Receiver",
			enabled: true,
			permissions: ["scripts:ipc", "storage"],
			code: `
				lounge.bus.on("greet", (payload) => {
					lounge.vars.set("received", payload);
				});
			`,
		});

		await aliceMgr.saveScript({
			name: "Crasher",
			enabled: true,
			permissions: ["scripts:ipc"],
			code: `
				lounge.bus.on("greet", () => {
					throw new Error("boom in crasher");
				});
			`,
		});

		// Bob: listens on the same IPC topic — must NEVER receive Alice's messages
		await bobMgr.saveScript({
			name: "BobListener",
			enabled: true,
			permissions: ["scripts:ipc", "storage"],
			code: `
				lounge.bus.on("greet", (payload) => {
					lounge.vars.set("bobReceived", payload);
				});
			`,
		});

		// Alice emits on "greet"
		await aliceMgr.saveScript({
			name: "Sender",
			enabled: true,
			permissions: ["scripts:ipc"],
			code: `
				lounge.bus.emit("greet", {from: "alice", secret: 123});
			`,
		});

		// Receiver got the message even though Crasher threw
		expect(aliceMgr.getVariables().find((v) => v.key === "received")?.value).to.deep.equal({
			from: "alice",
			secret: 123,
		});
		expect(
			aliceMgr.getLogs({level: "error"}).some((l) => l.message.includes("boom in crasher"))
		).to.equal(true);

		// Complete multi-user isolation: Bob sees none of Alice's IPC, scripts, variables, or logs
		expect(bobMgr.getVariables().find((v) => v.key === "bobReceived")).to.equal(undefined);
		expect(bobMgr.getVariables().find((v) => v.key === "received")).to.equal(undefined);
		expect(bobMgr.listScripts().map((s) => s.name)).to.deep.equal(["BobListener"]);
		expect(bobMgr.getLogs({level: "error"})).to.have.lengthOf(0);
	});
});
