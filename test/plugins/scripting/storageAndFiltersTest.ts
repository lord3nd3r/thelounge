import {expect} from "chai";
import fs from "fs";
import os from "os";
import path from "path";
import {afterEach, beforeEach, describe, it} from "vitest";
import {
	compileSafeFilterRegex,
	matchesEventFilter,
} from "../../../server/plugins/scripting/eventBridge";
import {RecursionGuard, ScriptRateLimiter} from "../../../server/plugins/scripting/rateLimiter";
import {
	MAX_VARIABLE_VALUE_BYTES,
	resolveSafeUserDirectory,
	ScriptStorage,
} from "../../../server/plugins/scripting/storage";
import {ScriptEventPayload} from "../../../shared/types/scripting";

describe("Scripting storage, filters, and rate limiter", function () {
	let tmpDir: string;

	beforeEach(function () {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "thelounge-scripting-test-"));
	});

	afterEach(function () {
		fs.rmSync(tmpDir, {recursive: true, force: true});
	});

	it("prevents path traversal in user storage directories", function () {
		const resolvedBase = path.resolve(tmpDir);
		const traversalDir = resolveSafeUserDirectory(tmpDir, "../../etc/passwd");
		const dotDotDir = resolveSafeUserDirectory(tmpDir, "..");
		const normalDir = resolveSafeUserDirectory(tmpDir, "alice");

		expect(traversalDir.startsWith(resolvedBase + path.sep)).to.equal(true);
		expect(dotDotDir.startsWith(resolvedBase + path.sep)).to.equal(true);
		expect(normalDir).to.equal(path.join(resolvedBase, "alice"));
	});

	it("persists scripts and variables across storage reloads with quotas", function () {
		const storageA = new ScriptStorage("alice", {baseDir: tmpDir, persistToDisk: true});
		storageA.load();

		storageA.saveScript({
			id: "s1",
			name: "Greeter",
			description: "Says hello",
			code: "lounge.log.info('hi');",
			enabled: true,
			permissions: ["storage"],
			createdAt: 1000,
			updatedAt: 1000,
			consecutiveErrors: 0,
			autoDisabled: false,
		});
		storageA.setVariable("counter", {n: 42});

		const storageReloaded = new ScriptStorage("alice", {baseDir: tmpDir, persistToDisk: true});
		storageReloaded.load();

		expect(storageReloaded.listScripts()).to.have.lengthOf(1);
		expect(storageReloaded.getScript("s1")?.name).to.equal("Greeter");
		expect(storageReloaded.getVariable("counter")).to.deep.equal({n: 42});

		expect(() =>
			storageReloaded.setVariable("huge", "x".repeat(MAX_VARIABLE_VALUE_BYTES + 100))
		).to.throw(/exceeds maximum size/);
	});

	it("filters IRC events by network, channel, nick, contains, and safe regex", function () {
		const payload: ScriptEventPayload = {
			type: "TEXT",
			timestamp: Date.now(),
			network: "Libera.Chat",
			networkUuid: "net-1",
			networkHost: "irc.libera.chat",
			channel: "#thelounge",
			target: "#thelounge",
			nick: "End3r",
			text: "!np Winamp - Track 01",
		};

		expect(
			matchesEventFilter(
				{
					network: "libera.chat",
					channel: "#TheLounge",
					nick: "end3r",
					contains: "winamp",
					regex: "^!np\\s+",
					regexFlags: "i",
				},
				payload
			)
		).to.equal(true);

		expect(matchesEventFilter({channel: "#other"}, payload)).to.equal(false);
		expect(matchesEventFilter({nick: "someoneelse"}, payload)).to.equal(false);
		expect(matchesEventFilter({contains: "foobar"}, payload)).to.equal(false);
		expect(matchesEventFilter({regex: "^!whois"}, payload)).to.equal(false);

		// ReDoS-prone nested quantifier regexes are rejected safely
		expect(compileSafeFilterRegex("(a+)+$")).to.equal(null);
		expect(compileSafeFilterRegex("foo", "g")).to.equal(null);
	});

	it("enforces token-bucket rate limits and recursion depth guards", function () {
		let now = 1000;
		const limiter = new ScriptRateLimiter({
			scriptBurst: 2,
			scriptRefillPerSec: 1,
			userBurst: 5,
			userRefillPerSec: 1,
			now: () => now,
		});

		expect(limiter.consume("script-1").allowed).to.equal(true);
		expect(limiter.consume("script-1").allowed).to.equal(true);

		const denied = limiter.consume("script-1");
		expect(denied.allowed).to.equal(false);
		expect(denied.scope).to.equal("script");
		expect(denied.retryAfterMs).to.be.greaterThan(0);

		now += 1500;
		expect(limiter.consume("script-1").allowed).to.equal(true);

		const guard = new RecursionGuard(2);
		let deepest = 0;

		const recurse = (depth: number): boolean => {
			const res = guard.run("event", () => {
				deepest = Math.max(deepest, depth);
				return recurse(depth + 1);
			});
			return res.executed;
		};

		expect(recurse(1)).to.equal(true);
		expect(deepest).to.equal(2);
		expect(guard.getDepth("event")).to.equal(0);
	});
});
