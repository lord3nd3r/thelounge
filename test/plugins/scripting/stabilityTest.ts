import fs from "fs";
import os from "os";
import path from "path";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {ScriptClientHost, ScriptManager} from "../../../server/plugins/scripting/scriptManager";

function createStressHost(sentCount: {count: number}): ScriptClientHost {
	const fakeNetwork: any = {
		uuid: "net-stress",
		name: "StressNet",
		host: "irc.stress.local",
		nick: "stressbot",
		channels: [{id: 1, name: "#stress", type: "channel"}],
		getChannel: () => ({id: 1, name: "#stress", type: "channel"}),
		getLobby: () => ({id: 0, name: "StressNet", type: "lobby"}),
		irc: {
			connected: true,
			say() {
				sentCount.count++;
			},
			action() {},
			notice() {},
			raw() {},
		},
	};

	return {
		name: "stress-user",
		networks: [fakeNetwork],
		emit() {},
		inputLine() {},
	};
}

describe("Phase 6 Performance, Stability & Server-Side Persistence", () => {
	let tmpDir: string;
	let manager: ScriptManager | null = null;

	beforeEach(() => {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "thelounge-stability-"));
	});

	afterEach(() => {
		manager?.dispose();
		manager = null;
		fs.rmSync(tmpDir, {recursive: true, force: true});
	});

	it("handles 120 rapid TEXT events with rate limiting and zero handle exhaustion", async () => {
		const sent = {count: 0};
		manager = new ScriptManager(createStressHost(sent), {
			storage: {baseDir: tmpDir},
			rateLimiter: {scriptBurst: 10, scriptRefillPerSec: 1},
		});
		await manager.init();

		await manager.saveScript({
			name: "burst-counter",
			enabled: true,
			permissions: ["storage", "irc:send"],
			code: [
				"let seen = 0;",
				'lounge.on("TEXT", (ev) => {',
				"  seen++;",
				'  lounge.vars.set("burstSeen", seen);',
				'  try { lounge.irc.say(ev.network, ev.channel, "ack " + seen); } catch (e) {}',
				"});",
			].join("\n"),
		});

		for (let i = 0; i < 120; i++) {
			manager.dispatchEvent("TEXT", {
				type: "TEXT",
				timestamp: Date.now(),
				network: "StressNet",
				channel: "#stress",
				nick: "alice",
				selfNick: "stressbot",
				text: "msg " + String(i),
			});
		}

		const vars = Object.fromEntries(manager.getVariables().map((v) => [v.key, v.value]));
		expect(vars.burstSeen).toBe(120);
		expect(sent.count).toBeLessThanOrEqual(12);
	});

	it("auto-disables repeatedly failing scripts after 5 errors, isolates infinite loops, and recovers via emergencyStopAll", async () => {
		const sent = {count: 0};
		manager = new ScriptManager(createStressHost(sent), {
			storage: {baseDir: tmpDir},
			sandboxLimits: {timeoutMs: 100},
			minTimerMs: 20,
		});
		await manager.init();

		const looper = await manager.saveScript({
			name: "infinite-loop",
			enabled: true,
			permissions: [],
			code: "while (true) {}",
		});
		expect(looper.script?.lastError).toBeTruthy();

		const flaky = await manager.saveScript({
			name: "flaky-script",
			enabled: true,
			permissions: [],
			code: 'lounge.on("TEXT", () => { throw new Error("repeat fail"); });',
		});

		for (let i = 0; i < 6; i++) {
			manager.dispatchEvent("TEXT", {
				type: "TEXT",
				timestamp: Date.now(),
				network: "StressNet",
				channel: "#stress",
				nick: "bob",
				text: "trigger " + String(i),
			});
		}

		const updated = manager.getScript(flaky.script!.id);
		expect(updated?.autoDisabled).toBe(true);
		expect(updated?.enabled).toBe(false);

		await manager.saveScript({
			name: "bg-timer",
			enabled: true,
			permissions: ["timers", "storage"],
			code: [
				'lounge.timers.setInterval("bg-tick", 25, () => {',
				'  const n = Number(lounge.vars.get("ticks") || 0) + 1;',
				'  lounge.vars.set("ticks", n);',
				"});",
			].join("\n"),
		});

		await new Promise((r) => setTimeout(r, 90));
		const ticksBefore = Number(
			manager.getVariables().find((v) => v.key === "ticks")?.value || 0
		);
		expect(ticksBefore).toBeGreaterThanOrEqual(2);

		manager.emergencyStopAll();
		expect(manager.listTimers().length).toBe(0);
		expect(manager.listScripts().every((s) => !s.enabled)).toBe(true);
	});
});
