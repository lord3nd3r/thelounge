import fs from "fs";
import os from "os";
import path from "path";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {
	isBlockedIpAddress,
	MAX_HTTP_REQUESTS_PER_MINUTE,
	ScriptHttpClient,
	validateHttpUrl,
} from "../../../server/plugins/scripting/httpClient";
import {ScriptClientHost, ScriptManager} from "../../../server/plugins/scripting/scriptManager";

function createMockHost(): ScriptClientHost {
	return {
		name: "http-test-user",
		networks: [],
		emit() {},
		inputLine() {},
	};
}

describe("SSRF-safe HTTP client & lounge.http", () => {
	let tmpDir: string;
	let manager: ScriptManager | null = null;

	beforeEach(() => {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "thelounge-http-test-"));
	});

	afterEach(() => {
		manager?.dispose();
		manager = null;
		fs.rmSync(tmpDir, {recursive: true, force: true});
	});

	it("blocks loopback, private, link-local, metadata, CGNAT, and IPv6 ULA/mapped IPs", () => {
		const blocked = [
			"127.0.0.1",
			"127.255.255.254",
			"10.0.0.1",
			"172.16.0.1",
			"172.31.255.254",
			"192.168.1.1",
			"169.254.169.254",
			"100.64.0.1",
			"0.0.0.0",
			"224.0.0.1",
			"::",
			"::1",
			"fc00::1",
			"fd12:3456::1",
			"fe80::1",
			"::ffff:127.0.0.1",
			"::ffff:169.254.169.254",
			"::ffff:10.0.0.5",
			"not-an-ip",
		];

		for (const ip of blocked) {
			expect(isBlockedIpAddress(ip), "expected blocked: " + ip).toBe(true);
		}

		expect(isBlockedIpAddress("93.184.216.34")).toBe(false);
		expect(isBlockedIpAddress("1.1.1.1")).toBe(false);
		expect(isBlockedIpAddress("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
	});

	it("rejects non-HTTPS protocols, embedded credentials, and localhost URLs", () => {
		expect(() => validateHttpUrl("http://example.com/hook")).toThrow(/https:/i);
		expect(() => validateHttpUrl("file:///etc/passwd")).toThrow(/https:/i);
		expect(() => validateHttpUrl("ftp://example.com/a")).toThrow(/https:/i);
		expect(() => validateHttpUrl("https://user:pass@example.com/hook")).toThrow(/credentials/i);
		expect(() => validateHttpUrl("https://localhost/admin")).toThrow(/local\/internal/i);
		expect(() => validateHttpUrl("https://169.254.169.254/latest/meta-data")).toThrow(
			/private\/loopback/i
		);
		expect(validateHttpUrl("https://example.com/webhook").hostname).toBe("example.com");
	});

	it("blocks DNS rebinding to a private IP at execution time", async () => {
		let fetchCalled = false;
		const client = new ScriptHttpClient({
			dnsLookup: () => Promise.resolve([{address: "10.0.0.42", family: 4}]),
			fetchImpl() {
				fetchCalled = true;
				return Promise.resolve(new Response("should not happen"));
			},
		});

		const res = await client.execute("req-1", {
			url: new URL("https://rebind.example.com/hook"),
			method: "GET",
			headers: {},
			timeoutMs: 2000,
			tag: "rebind",
		});

		expect(fetchCalled).toBe(false);
		expect(res.ok).toBe(false);
		expect(res.error).toMatch(/SSRF/i);
	});

	it("enforces net:http permission, rate limits, and delivers HTTP_RESPONSE into QuickJS", async () => {
		const mockHttp = new ScriptHttpClient({
			dnsLookup: () => Promise.resolve([{address: "93.184.216.34", family: 4}]),
			fetchImpl(input, init) {
				expect(init?.redirect).toBe("manual");
				return Promise.resolve(
					new Response(JSON.stringify({received: String(input)}), {
						status: 200,
						headers: {"Content-Type": "application/json"},
					})
				);
			},
		});

		manager = new ScriptManager(createMockHost(), {
			storage: {baseDir: tmpDir},
			httpClient: mockHttp,
		});
		await manager.init();

		// 1. Denied without net:http
		const denied = await manager.saveScript({
			name: "no-http-perm",
			enabled: true,
			permissions: [],
			code: 'lounge.http.get("https://example.com/ping");',
		});
		expect(denied.script?.lastError).toMatch(/net:http/);

		// 2. Allowed with net:http + receives async HTTP_RESPONSE
		const allowed = await manager.saveScript({
			name: "webhook-ok",
			enabled: true,
			permissions: ["net:http", "storage"],
			code: [
				'lounge.on("HTTP_RESPONSE", {tag: "ping"}, (ev) => {',
				'  lounge.vars.set("httpStatus", ev.status);',
				'  lounge.vars.set("httpBody", ev.body);',
				"});",
				'const id = lounge.http.post("https://example.com/hook", "{\\"hi\\":1}", {tag: "ping"});',
				'lounge.vars.set("reqId", id);',
			].join("\n"),
		});
		expect(allowed.script?.lastError).toBeUndefined();

		// Wait briefly for the mocked async promise to resolve and dispatch HTTP_RESPONSE
		await new Promise((r) => setTimeout(r, 40));

		const vars = Object.fromEntries(manager.getVariables().map((v) => [v.key, v.value]));
		expect(typeof vars.reqId).toBe("string");
		expect(vars.httpStatus).toBe(200);
		expect(String(vars.httpBody)).toContain("https://example.com/hook");

		// 3. Rate limit check
		for (let i = 0; i < MAX_HTTP_REQUESTS_PER_MINUTE; i++) {
			mockHttp.checkRateLimit("rate-script", 100000);
		}

		expect(() => mockHttp.checkRateLimit("rate-script", 100000)).toThrow(/rate limit/i);
	});
});
