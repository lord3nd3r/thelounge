import dns from "dns";
import net from "net";
import {ScriptHttpRequestOptions, ScriptHttpResponsePayload} from "../../../shared/types/scripting";

export const ALLOWED_HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);

export const MAX_HTTP_REQUEST_BODY_BYTES = 32 * 1024; // 32 KiB
export const MAX_HTTP_RESPONSE_BODY_BYTES = 64 * 1024; // 64 KiB
export const DEFAULT_HTTP_TIMEOUT_MS = 5000;
export const MAX_HTTP_TIMEOUT_MS = 10000;
export const MAX_HTTP_REQUESTS_PER_MINUTE = 10;
export const MAX_HTTP_HEADERS = 20;

const BLOCKED_REQUEST_HEADERS = new Set([
	"host",
	"connection",
	"content-length",
	"transfer-encoding",
	"upgrade",
	"proxy-authorization",
	"proxy-connection",
	"te",
	"trailer",
]);

function parseIpv4(ip: string): number[] | null {
	const parts = ip.split(".");

	if (parts.length !== 4) {
		return null;
	}

	const nums: number[] = [];

	for (const part of parts) {
		if (!/^\d{1,3}$/.test(part)) {
			return null;
		}

		const n = Number(part);

		if (n < 0 || n > 255) {
			return null;
		}

		nums.push(n);
	}

	return nums;
}

function isBlockedIpv4(octets: number[]): boolean {
	const [a, b, c] = octets;

	// 0.0.0.0/8 (unspecified / current network)
	if (a === 0) {
		return true;
	}

	// 10.0.0.0/8 (RFC1918 private)
	if (a === 10) {
		return true;
	}

	// 100.64.0.0/10 (Carrier-grade NAT, RFC6598)
	if (a === 100 && b >= 64 && b <= 127) {
		return true;
	}

	// 127.0.0.0/8 (loopback)
	if (a === 127) {
		return true;
	}

	// 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
	if (a === 169 && b === 254) {
		return true;
	}

	// 172.16.0.0/12 (RFC1918 private)
	if (a === 172 && b >= 16 && b <= 31) {
		return true;
	}

	// 192.0.0.0/24, 192.0.2.0/24 (TEST-NET-1), 192.168.0.0/16 (RFC1918)
	if (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) {
		return true;
	}

	// 198.18.0.0/15 (benchmarking) & 198.51.100.0/24 (TEST-NET-2)
	if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) {
		return true;
	}

	// 203.0.113.0/24 (TEST-NET-3)
	if (a === 203 && b === 0 && c === 113) {
		return true;
	}

	// 224.0.0.0/4 (multicast) & 240.0.0.0/4 (reserved / broadcast)
	if (a >= 224) {
		return true;
	}

	return false;
}

function expandIpv6(raw: string): number[] | null {
	const ip = raw.toLowerCase().split("%")[0];

	// Handle embedded IPv4 suffix (e.g., ::ffff:127.0.0.1)
	const lastColon = ip.lastIndexOf(":");
	let normalized = ip;

	if (lastColon !== -1 && ip.slice(lastColon + 1).includes(".")) {
		const ipv4 = parseIpv4(ip.slice(lastColon + 1));

		if (!ipv4) {
			return null;
		}

		const hi = ((ipv4[0] << 8) | ipv4[1]).toString(16);
		const lo = ((ipv4[2] << 8) | ipv4[3]).toString(16);
		normalized = ip.slice(0, lastColon + 1) + hi + ":" + lo;
	}

	const halves = normalized.split("::");

	if (halves.length > 2) {
		return null;
	}

	const left = halves[0] ? halves[0].split(":") : [];
	const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
	const missing = 8 - (left.length + right.length);

	if (missing < 0 || (halves.length === 1 && missing !== 0)) {
		return null;
	}

	const groups = [...left, ...Array<string>(missing).fill("0"), ...right];

	if (groups.length !== 8) {
		return null;
	}

	const values: number[] = [];

	for (const g of groups) {
		if (!/^[0-9a-f]{1,4}$/.test(g)) {
			return null;
		}

		values.push(parseInt(g, 16));
	}

	return values;
}

/**
 * Pure SSRF IP check. Returns true if the IP is loopback, private, link-local,
 * metadata, multicast, unspecified, ULA, IPv4-mapped private, or invalid.
 */
export function isBlockedIpAddress(rawIp: string): boolean {
	const trimmed = rawIp.trim().replace(/^\[|\]$/g, "");
	const ipVersion = net.isIP(trimmed);

	if (ipVersion === 4) {
		const octets = parseIpv4(trimmed);
		return !octets || isBlockedIpv4(octets);
	}

	if (ipVersion === 6) {
		const groups = expandIpv6(trimmed);

		if (!groups) {
			return true;
		}

		const allZero = groups.every((g) => g === 0);

		// :: (unspecified)
		if (allZero) {
			return true;
		}

		// ::1 (loopback)
		if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) {
			return true;
		}

		// ::ffff:0:0/96 (IPv4-mapped IPv6) or ::/96 (IPv4-compatible)
		if (groups.slice(0, 5).every((g) => g === 0) && (groups[5] === 0xffff || groups[5] === 0)) {
			const octets = [
				(groups[6] >> 8) & 0xff,
				groups[6] & 0xff,
				(groups[7] >> 8) & 0xff,
				groups[7] & 0xff,
			];
			return isBlockedIpv4(octets);
		}

		// 64:ff9b::/96 (NAT64 well-known prefix)
		if (
			groups[0] === 0x0064 &&
			groups[1] === 0xff9b &&
			groups.slice(2, 6).every((g) => g === 0)
		) {
			const octets = [
				(groups[6] >> 8) & 0xff,
				groups[6] & 0xff,
				(groups[7] >> 8) & 0xff,
				groups[7] & 0xff,
			];
			return isBlockedIpv4(octets);
		}

		// fc00::/7 (Unique Local Addresses)
		if ((groups[0] & 0xfe00) === 0xfc00) {
			return true;
		}

		// fe80::/10 (Link-local)
		if ((groups[0] & 0xffc0) === 0xfe80) {
			return true;
		}

		// ff00::/8 (Multicast)
		if ((groups[0] & 0xff00) === 0xff00) {
			return true;
		}

		// 2001:db8::/32 (Documentation)
		if (groups[0] === 0x2001 && groups[1] === 0x0db8) {
			return true;
		}

		return false;
	}

	// Fail closed on unparseable addresses
	return true;
}

/**
 * Validates that a URL is strictly HTTPS, has no embedded credentials,
 * is not a local/internal hostname, and (if an IP literal) is not blocked.
 */
export function validateHttpUrl(rawUrl: string): URL {
	if (typeof rawUrl !== "string" || !rawUrl.trim() || rawUrl.length > 2048) {
		throw new Error("HTTP URL must be a non-empty string up to 2048 characters");
	}

	let parsed: URL;

	try {
		parsed = new URL(rawUrl.trim());
	} catch {
		throw new Error("Invalid HTTP URL");
	}

	if (parsed.protocol !== "https:") {
		throw new Error(`Blocked protocol "${parsed.protocol}" — only https: URLs are permitted`);
	}

	if (parsed.username || parsed.password) {
		throw new Error("Embedded credentials in HTTP URLs are not permitted");
	}

	const hostname = parsed.hostname
		.toLowerCase()
		.replace(/^\[|\]$/g, "")
		.replace(/\.+$/, "");

	if (!hostname) {
		throw new Error("HTTP URL must include a hostname");
	}

	if (
		hostname === "localhost" ||
		hostname.endsWith(".localhost") ||
		hostname.endsWith(".local") ||
		hostname.endsWith(".internal")
	) {
		throw new Error(`Blocked local/internal hostname "${hostname}"`);
	}

	if (net.isIP(hostname) !== 0 && isBlockedIpAddress(hostname)) {
		throw new Error(`Blocked private/loopback IP address "${hostname}"`);
	}

	return parsed;
}

export type DnsLookupFn = (hostname: string) => Promise<Array<{address: string; family: number}>>;
export type FetchFn = typeof fetch;

export type SanitizedHttpRequest = {
	url: URL;
	method: string;
	headers: Record<string, string>;
	body?: string;
	timeoutMs: number;
	tag?: string;
};

export function sanitizeHttpRequestOptions(raw: unknown): SanitizedHttpRequest {
	if (!raw || typeof raw !== "object") {
		throw new Error("HTTP request options must be an object");
	}

	const obj = raw as ScriptHttpRequestOptions;
	const url = validateHttpUrl(obj.url);
	const method =
		(typeof obj.method === "string" ? obj.method.trim().toUpperCase() : "GET") || "GET";

	if (!ALLOWED_HTTP_METHODS.has(method)) {
		throw new Error(`Unsupported HTTP method "${method}"`);
	}

	const headers: Record<string, string> = {};

	if (obj.headers && typeof obj.headers === "object") {
		const entries = Object.entries(obj.headers);

		if (entries.length > MAX_HTTP_HEADERS) {
			throw new Error(`Too many HTTP headers (max ${MAX_HTTP_HEADERS})`);
		}

		for (const [k, v] of entries) {
			const name = k.trim();
			const lower = name.toLowerCase();

			if (!name || name.length > 64 || !/^[a-z0-9-]+$/i.test(name)) {
				continue;
			}

			if (BLOCKED_REQUEST_HEADERS.has(lower)) {
				continue;
			}

			if (typeof v === "string") {
				headers[name] = v.slice(0, 1024);
			}
		}
	}

	let body: string | undefined;

	if (obj.body !== undefined && method !== "GET" && method !== "HEAD") {
		body = typeof obj.body === "string" ? obj.body : JSON.stringify(obj.body);

		if (Buffer.byteLength(body, "utf8") > MAX_HTTP_REQUEST_BODY_BYTES) {
			throw new Error(`HTTP request body exceeds ${MAX_HTTP_REQUEST_BODY_BYTES} bytes`);
		}
	}

	const rawTimeout = typeof obj.timeoutMs === "number" ? obj.timeoutMs : DEFAULT_HTTP_TIMEOUT_MS;
	const timeoutMs = Math.min(MAX_HTTP_TIMEOUT_MS, Math.max(500, Math.floor(rawTimeout)));
	const tag = typeof obj.tag === "string" ? obj.tag.slice(0, 80) : undefined;

	return {url, method, headers, body, timeoutMs, tag};
}

export class ScriptHttpClient {
	private readonly dnsLookup: DnsLookupFn;
	private readonly fetchImpl: FetchFn;
	private readonly rateWindows = new Map<string, number[]>();

	constructor(options?: {dnsLookup?: DnsLookupFn; fetchImpl?: FetchFn}) {
		this.dnsLookup =
			options?.dnsLookup ??
			(async (hostname: string) => dns.promises.lookup(hostname, {all: true}));
		this.fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
	}

	checkRateLimit(scriptId: string, now = Date.now()): void {
		const windowStart = now - 60_000;
		const existing = (this.rateWindows.get(scriptId) ?? []).filter((t) => t > windowStart);

		if (existing.length >= MAX_HTTP_REQUESTS_PER_MINUTE) {
			this.rateWindows.set(scriptId, existing);
			throw new Error(
				`HTTP rate limit exceeded (max ${MAX_HTTP_REQUESTS_PER_MINUTE} requests per minute)`
			);
		}

		existing.push(now);
		this.rateWindows.set(scriptId, existing);
	}

	async execute(
		requestId: string,
		req: SanitizedHttpRequest
	): Promise<ScriptHttpResponsePayload> {
		const hostname = req.url.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "");

		try {
			if (net.isIP(hostname) === 0) {
				const addresses = await this.dnsLookup(hostname);

				if (!addresses || addresses.length === 0) {
					return {
						requestId,
						tag: req.tag,
						ok: false,
						status: 0,
						headers: {},
						body: "",
						error: `DNS resolution returned no addresses for "${hostname}"`,
					};
				}

				for (const addr of addresses) {
					if (isBlockedIpAddress(addr.address)) {
						return {
							requestId,
							tag: req.tag,
							ok: false,
							status: 0,
							headers: {},
							body: "",
							error: `Blocked SSRF target: "${hostname}" resolved to restricted IP "${addr.address}"`,
						};
					}
				}
			} else if (isBlockedIpAddress(hostname)) {
				return {
					requestId,
					tag: req.tag,
					ok: false,
					status: 0,
					headers: {},
					body: "",
					error: `Blocked SSRF target IP "${hostname}"`,
				};
			}

			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), req.timeoutMs);

			try {
				const response = await this.fetchImpl(req.url.toString(), {
					method: req.method,
					headers: {
						"User-Agent": "TheLounge-ScriptSandbox/1.0",
						...req.headers,
					},
					body: req.body,
					redirect: "manual",
					signal: controller.signal,
				});

				const respHeaders: Record<string, string> = {};
				response.headers.forEach((value, key) => {
					if (Object.keys(respHeaders).length < MAX_HTTP_HEADERS) {
						respHeaders[key.toLowerCase()] = value.slice(0, 512);
					}
				});

				let bodyText = "";

				if (response.body && typeof response.body.getReader === "function") {
					const reader = response.body.getReader();
					const chunks: Uint8Array[] = [];
					let total = 0;

					while (total < MAX_HTTP_RESPONSE_BODY_BYTES) {
						const {done, value} = await reader.read();

						if (done || !value) {
							break;
						}

						const remaining = MAX_HTTP_RESPONSE_BODY_BYTES - total;

						if (value.byteLength > remaining) {
							chunks.push(value.subarray(0, remaining));
							total += remaining;
							await reader.cancel().catch(() => {});
							break;
						}

						chunks.push(value);
						total += value.byteLength;
					}

					bodyText = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
				} else {
					const full = await response.text();
					bodyText = full.slice(0, MAX_HTTP_RESPONSE_BODY_BYTES);
				}

				return {
					requestId,
					tag: req.tag,
					ok: response.ok,
					status: response.status,
					headers: respHeaders,
					body: bodyText,
				};
			} finally {
				clearTimeout(timer);
			}
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			return {
				requestId,
				tag: req.tag,
				ok: false,
				status: 0,
				headers: {},
				body: "",
				error: msg,
			};
		}
	}
}
