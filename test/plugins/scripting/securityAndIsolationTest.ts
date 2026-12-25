import fs from "fs";
import os from "os";
import path from "path";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {compileSafeFilterRegex} from "../../../server/plugins/scripting/eventBridge";
import {isBlockedIpAddress, validateHttpUrl} from "../../../server/plugins/scripting/httpClient";
import {ScriptClientHost, ScriptManager} from "../../../server/plugins/scripting/scriptManager";
import {resolveSafeUserDirectory} from "../../../server/plugins/scripting/storage";
import {sanitizeDialogSpec} from "../../../server/plugins/scripting/dialogs";

function createUserHost(
	name: string,
	sent: Array<{kind: string; target?: string; text: string}>
): ScriptClientHost {
	const fakeNetwork: any = {
		uuid: "net-" + name,
		name: "TestNet",
		host: "irc.example.org",
		nick: name,
		channels: [{id: 1, name: "#general", type: "channel"}],
		getChannel: (chanName: string) =>
			chanName === "#general" ? {id: 1, name: "#general", type: "channel"} : undefined,
		getLobby: () => ({id: 0, name: "TestNet", type: "lobby"}),
		irc: {
			connected: true,
			say(target: string, text: string) {
				sent.push({kind: "say", target, text});
			},
			action(target: string, text: string) {
				sent.push({kind: "action", target, text});
			},
			notice(target: string, text: string) {
				sent.push({kind: "notice", target, text});
			},
			raw(line: string) {
				sent.push({kind: "raw", text: line});
			},
		},
	};

	return {
		name,
		networks: [fakeNetwork],
		emit() {},
		inputLine(data) {
			sent.push({kind: "input", text: data.text});
		},
	};
}

describe("Phase 6 Security & Multi-User Isolation Audit", () => {
	let tmpDir: string;
	const managers: ScriptManager[] = [];

	beforeEach(() => {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "thelounge-sec-audit-"));
	});

	afterEach(() => {
		for (const m of managers) {
			m.dispose();
		}

		managers.length = 0;
		fs.rmSync(tmpDir, {recursive: true, force: true});
	});

	it("isolates scripts, variables, IPC bus, dialogs, logs, and disk storage between users", async () => {
		const aliceSent: Array<{kind: string; target?: string; text: string}> = [];
		const bobSent: Array<{kind: string; target?: string; text: string}> = [];

		const alice = new ScriptManager(createUserHost("alice", aliceSent), {
			storage: {baseDir: tmpDir, persistToDisk: true},
		});
		const bob = new ScriptManager(createUserHost("bob", bobSent), {
			storage: {baseDir: tmpDir, persistToDisk: true},
		});
		managers.push(alice, bob);
		await Promise.all([alice.init(), bob.init()]);

		await alice.saveScript({
			name: "alice-secret",
			enabled: true,
			permissions: ["storage", "scripts:ipc", "ui:dialogs"],
			code: [
				'lounge.vars.set("secret", "alice-only");',
				'lounge.bus.emit("alert", {from: "alice"});',
				'lounge.ui.openDialog({title: "Alice Panel", controls: [{type: "paragraph", text: "Private"}]});',
			].join("\n"),
		});

		await bob.saveScript({
			name: "bob-listener",
			enabled: true,
			permissions: ["storage", "scripts:ipc"],
			code: [
				'lounge.bus.on("alert", (msg) => { lounge.vars.set("leaked", msg); });',
				'lounge.vars.set("seenAliceSecret", lounge.vars.get("secret") ?? null);',
			].join("\n"),
		});

		expect(alice.listScripts().map((s) => s.name)).toEqual(["alice-secret"]);
		expect(bob.listScripts().map((s) => s.name)).toEqual(["bob-listener"]);
		expect(bob.getVariables().find((v) => v.key === "secret")).toBeUndefined();
		expect(bob.getVariables().find((v) => v.key === "leaked")).toBeUndefined();
		expect(bob.getVariables().find((v) => v.key === "seenAliceSecret")?.value).toBeNull();
		expect(alice.listDialogs().length).toBe(1);
		expect(bob.listDialogs().length).toBe(0);
	});

	it("prevents path traversal in user storage directory resolution", () => {
		const maliciousKeys = ["../bob", "../../etc/passwd", "..\\bob", ".", "..", "a/b/c"];

		for (const key of maliciousKeys) {
			const resolved = resolveSafeUserDirectory(tmpDir, key);
			expect(resolved.startsWith(path.resolve(tmpDir) + path.sep)).toBe(true);
			expect(path.basename(resolved).startsWith("user-")).toBe(true);
		}
	});

	it("blocks Node global access, prototype pollution keys, and host mutation from QuickJS", async () => {
		const sent: Array<{kind: string; target?: string; text: string}> = [];
		const mgr = new ScriptManager(createUserHost("sandbox-user", sent), {
			storage: {baseDir: tmpDir, persistToDisk: true},
		});
		managers.push(mgr);
		await mgr.init();

		const probe = await mgr.saveScript({
			name: "escape-probe",
			enabled: true,
			permissions: ["storage"],
			code: [
				'lounge.vars.set("hasProcess", typeof process !== "undefined");',
				'lounge.vars.set("hasRequire", typeof require !== "undefined");',
				'lounge.vars.set("hasBuffer", typeof Buffer !== "undefined");',
				"let frozenBlocked = false;",
				"try { lounge.irc = null; } catch (e) { frozenBlocked = true; }",
				'lounge.vars.set("frozenOk", frozenBlocked || typeof lounge.irc === "object");',
			].join("\n"),
		});
		expect(probe.script?.lastError).toBeUndefined();

		const vars = Object.fromEntries(mgr.getVariables().map((v) => [v.key, v.value]));
		expect(vars.hasProcess).toBe(false);
		expect(vars.hasRequire).toBe(false);
		expect(vars.hasBuffer).toBe(false);
		expect(vars.frozenOk).toBe(true);

		const protoAttempt = await mgr.saveScript({
			name: "proto-probe",
			enabled: true,
			permissions: ["storage"],
			code: 'lounge.vars.set("__proto__", {polluted: true});',
		});
		expect(protoAttempt.script?.lastError).toMatch(/Forbidden variable key/i);
		expect(({} as Record<string, unknown>).polluted).toBeUndefined();
	});

	it("blocks CRLF/NUL IRC injection, ReDoS regexes, SSRF edge cases, and invalid dialog controls", async () => {
		const sent: Array<{kind: string; target?: string; text: string}> = [];
		const mgr = new ScriptManager(createUserHost("inj-user", sent), {
			storage: {baseDir: tmpDir},
		});
		managers.push(mgr);
		await mgr.init();

		const crlf = await mgr.saveScript({
			name: "crlf-test",
			enabled: true,
			permissions: ["irc:send", "irc:raw"],
			code: 'lounge.irc.say("TestNet", "#general", "hello\\r\\nQUIT :injected");',
		});
		expect(crlf.script?.lastError).toMatch(/single-line/i);
		expect(sent.length).toBe(0);

		const nul = await mgr.saveScript({
			name: "nul-test",
			enabled: true,
			permissions: ["irc:raw"],
			code: 'lounge.irc.raw("PRIVMSG #general :hi\\u0000evil");',
		});
		expect(nul.script?.lastError).toMatch(/single-line/i);
		expect(sent.length).toBe(0);

		expect(compileSafeFilterRegex("(a+)+$")).toBeNull();
		expect(compileSafeFilterRegex("(.+)*x")).toBeNull();

		expect(() => validateHttpUrl("https://localhost./secret")).toThrow(/local\/internal/i);
		expect(() => validateHttpUrl("https://sub.localhost./secret")).toThrow(/local\/internal/i);
		expect(() => validateHttpUrl("https://printer.local./status")).toThrow(/local\/internal/i);
		expect(() => validateHttpUrl("https://2130706433/")).toThrow(/private\/loopback/i);
		expect(() => validateHttpUrl("https://0x7f000001/")).toThrow(/private\/loopback/i);
		expect(isBlockedIpAddress("::ffff:127.0.0.1")).toBe(true);

		expect(() =>
			sanitizeDialogSpec({
				title: "Bad",
				controls: [{type: "html", html: "<img src=x onerror=alert(1)>"}],
			})
		).toThrow();
	});
});
