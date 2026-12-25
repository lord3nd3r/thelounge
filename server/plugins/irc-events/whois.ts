import net from "net";
import {IrcEventHandler} from "../../client";

import Msg from "../../models/msg";
import {MessageType} from "../../../shared/types/msg";
import {ChanType} from "../../../shared/types/chan";
import {consumeWhoisTarget} from "../inputs/whois";

const WHOIS_RAW_TTL_MS = 60_000;
const WHOIS_RAW_MAX_ENTRIES = 100;
const WHOIS_IP_NUMERICS = new Set(["338", "378", "320", "340", "616"]);
const WHOIS_FALLBACK_NUMERICS = new Set(["338", "378"]);

type PendingWhoisExtra = {
	at: number;
	ips: string[];
	actualUsername?: string;
	actualHostname?: string;
	raw338or378: string[];
};

export type ParsedRawIrcLine = {
	command: string;
	params: string[];
};

export function parseRawIrcLine(line: string): ParsedRawIrcLine | null {
	let rest = line.replace(/[\r\n]+$/, "");

	if (!rest) {
		return null;
	}

	if (rest.startsWith("@")) {
		const sp = rest.indexOf(" ");

		if (sp === -1) {
			return null;
		}

		rest = rest.slice(sp + 1).trimStart();
	}

	if (rest.startsWith(":")) {
		const sp = rest.indexOf(" ");

		if (sp === -1) {
			return null;
		}

		rest = rest.slice(sp + 1).trimStart();
	}

	if (!rest) {
		return null;
	}

	const firstSpace = rest.indexOf(" ");
	const command = (firstSpace === -1 ? rest : rest.slice(0, firstSpace)).toUpperCase();
	const params: string[] = [];

	if (firstSpace !== -1) {
		let tail = rest.slice(firstSpace + 1).trimStart();

		while (tail.length > 0) {
			if (tail.startsWith(":")) {
				params.push(tail.slice(1));
				break;
			}

			const sp = tail.indexOf(" ");

			if (sp === -1) {
				params.push(tail);
				break;
			}

			params.push(tail.slice(0, sp));
			tail = tail.slice(sp + 1).trimStart();
		}
	}

	return {command, params};
}

export function cleanWhoisToken(raw: string): string {
	let s = raw.trim();

	// Strip matching outer wrappers repeatedly: (), [], <>, "", ''
	let changed = true;

	while (changed && s.length >= 2) {
		changed = false;
		const first = s[0];
		const last = s[s.length - 1];

		if (
			(first === "(" && last === ")") ||
			(first === "[" && last === "]") ||
			(first === "<" && last === ">") ||
			(first === '"' && last === '"') ||
			(first === "'" && last === "'")
		) {
			s = s.slice(1, -1).trim();
			changed = true;
		}
	}

	// Strip leading unpaired wrapper chars and trailing punctuation (never ':' so IPv6 '::' stays intact)
	s = s.replace(/^[([<"'\s]+/, "").replace(/[)\]>"',;.\s]+$/, "");
	return s;
}

function isLikelyHostname(value: string): boolean {
	if (!value || value.length > 255 || !value.includes(".")) {
		return false;
	}

	return /^[a-zA-Z0-9._-]+$/.test(value);
}

export function extractWhoisIpAndHost(params: string[]): {
	ips: string[];
	actualUsername?: string;
	actualHostname?: string;
} {
	const ips: string[] = [];
	const seenIps = new Set<string>();
	let actualUsername: string | undefined;
	let actualHostname: string | undefined;

	const addIp = (candidate: string) => {
		const cleaned = cleanWhoisToken(candidate);

		if (cleaned && net.isIP(cleaned) !== 0 && !seenIps.has(cleaned)) {
			seenIps.add(cleaned);
			ips.push(cleaned);
		}
	};

	// params[0] is our nick, params[1] is target nick; inspect params[2..end]
	for (const param of params.slice(2)) {
		if (typeof param !== "string" || !param.trim()) {
			continue;
		}

		for (const rawToken of param.split(/\s+/)) {
			const token = cleanWhoisToken(rawToken);

			if (!token) {
				continue;
			}

			if (token.includes("@")) {
				const atIdx = token.indexOf("@");
				const userPart = cleanWhoisToken(token.slice(0, atIdx));
				const hostPart = cleanWhoisToken(token.slice(atIdx + 1));

				if (hostPart) {
					if (net.isIP(hostPart) !== 0) {
						addIp(hostPart);
					} else if (!actualHostname && isLikelyHostname(hostPart)) {
						actualHostname = hostPart;

						if (userPart && userPart !== "*") {
							actualUsername = userPart;
						}
					}
				}

				continue;
			}

			if (token.includes("=")) {
				const eqIdx = token.indexOf("=");
				const rhs = cleanWhoisToken(token.slice(eqIdx + 1));

				if (rhs && net.isIP(rhs) !== 0) {
					addIp(rhs);
					continue;
				}
			}

			if (net.isIP(token) !== 0) {
				addIp(token);
			}
		}
	}

	return {
		ips,
		actualUsername,
		actualHostname,
	};
}

export default <IrcEventHandler>function (irc, network) {
	const client = this;
	const pendingExtras = new Map<string, PendingWhoisExtra>();

	function prunePendingExtras(now: number) {
		for (const [key, entry] of pendingExtras) {
			if (now - entry.at > WHOIS_RAW_TTL_MS) {
				pendingExtras.delete(key);
			}
		}

		while (pendingExtras.size > WHOIS_RAW_MAX_ENTRIES) {
			const oldest = pendingExtras.keys().next().value;

			if (oldest === undefined) {
				break;
			}

			pendingExtras.delete(oldest);
		}
	}

	irc.on("raw", (event: {line?: string; from_server?: boolean}) => {
		if (!event || !event.from_server || typeof event.line !== "string") {
			return;
		}

		const parsed = parseRawIrcLine(event.line);

		if (!parsed || parsed.params.length < 2) {
			return;
		}

		const {command, params} = parsed;

		if (!WHOIS_IP_NUMERICS.has(command)) {
			return;
		}

		const nickKey = params[1]?.toLowerCase();

		if (!nickKey) {
			return;
		}

		const now = Date.now();
		prunePendingExtras(now);

		let entry = pendingExtras.get(nickKey);

		if (!entry) {
			entry = {
				at: now,
				ips: [],
				raw338or378: [],
			};
			pendingExtras.set(nickKey, entry);
		} else {
			entry.at = now;
		}

		const extracted = extractWhoisIpAndHost(params);

		for (const ip of extracted.ips) {
			if (!entry.ips.includes(ip)) {
				entry.ips.push(ip);
			}
		}

		if (!entry.actualHostname && extracted.actualHostname) {
			entry.actualHostname = extracted.actualHostname;
		}

		if (!entry.actualUsername && extracted.actualUsername) {
			entry.actualUsername = extracted.actualUsername;
		}

		if (WHOIS_FALLBACK_NUMERICS.has(command)) {
			const rawDetail = params.slice(2).join(" ").trim();

			if (rawDetail && !entry.raw338or378.includes(rawDetail)) {
				entry.raw338or378.push(rawDetail);
			}
		}
	});

	irc.on("socket close", () => {
		pendingExtras.clear();
	});

	irc.on("close", () => {
		pendingExtras.clear();
	});

	irc.on("whois", handleWhois);

	irc.on("whowas", (data) => {
		data.whowas = true;

		handleWhois(data);
	});

	function enrichWhoisData(data: Record<string, any>) {
		const nickKey = typeof data.nick === "string" ? data.nick.toLowerCase() : "";
		const extra = nickKey ? pendingExtras.get(nickKey) : undefined;

		if (nickKey) {
			pendingExtras.delete(nickKey);
		}

		const allIps: string[] = [];

		const addUniqueIp = (candidate: unknown) => {
			if (typeof candidate !== "string") {
				return;
			}

			const cleaned = cleanWhoisToken(candidate);

			if (cleaned && net.isIP(cleaned) !== 0 && !allIps.includes(cleaned)) {
				allIps.push(cleaned);
			}
		};

		if (typeof data.actual_ip === "string") {
			const cleanedExisting = cleanWhoisToken(data.actual_ip);

			if (cleanedExisting && net.isIP(cleanedExisting) !== 0) {
				addUniqueIp(cleanedExisting);
			} else {
				delete data.actual_ip;
			}
		}

		if (extra) {
			for (const ip of extra.ips) {
				addUniqueIp(ip);
			}

			if (!data.actual_hostname && extra.actualHostname) {
				data.actual_hostname = extra.actualHostname;
			}

			if (!data.actual_username && extra.actualUsername) {
				data.actual_username = extra.actualUsername;
			}
		}

		// If still no actual_ip but 311 hostname itself is an uncloaked IP, surface it
		if (allIps.length === 0 && typeof data.hostname === "string") {
			const cleanedHost = cleanWhoisToken(data.hostname);

			if (cleanedHost && net.isIP(cleanedHost) !== 0) {
				addUniqueIp(cleanedHost);
			}
		}

		if (allIps.length > 0) {
			data.actual_ip = allIps[0];
			data.actual_ips = allIps;
		}

		// Fallback: never silently lose a 338/378 line if neither IP nor hostname parsed
		if (extra && extra.raw338or378.length > 0 && !data.actual_ip && !data.actual_hostname) {
			const special: string[] = Array.isArray(data.special) ? data.special : [];

			for (const line of extra.raw338or378) {
				if (!special.includes(line)) {
					special.push(line);
				}
			}

			data.special = special;
		}
	}

	function handleWhois(data) {
		const whoisInActiveWindow = client.config?.clientSettings?.whoisInActiveWindow !== false;
		const requestedChanId =
			typeof data.nick === "string" ? consumeWhoisTarget(network.uuid, data.nick) : undefined;

		let chan;

		if (whoisInActiveWindow) {
			if (typeof requestedChanId === "number") {
				chan = network.channels.find((c) => c.id === requestedChanId);
			}

			if (typeof chan === "undefined") {
				chan = network.getChannel(data.nick) || network.getLobby();
			}
		} else {
			chan = network.getChannel(data.nick);

			if (typeof chan === "undefined") {
				// Do not create new windows for errors as they may contain illegal characters
				if (data.error) {
					chan = network.getLobby();
				} else {
					chan = client.createChannel({
						type: ChanType.QUERY,
						name: data.nick,
					});

					client.emit("join", {
						network: network.uuid,
						chan: chan.getFilteredClone(true),
						shouldOpen: true,
						index: network.addChannel(chan),
					});
					chan.loadMessages(client, network);
					client.save();
				}
			}
		}

		let msg;

		if (data.error) {
			if (typeof data.nick === "string") {
				pendingExtras.delete(data.nick.toLowerCase());
			}

			msg = new Msg({
				type: MessageType.ERROR,
				text: "No such nick: " + data.nick,
			});
		} else {
			enrichWhoisData(data);
			// Absolute datetime in milliseconds since nick is idle
			data.idleTime = Date.now() - data.idle * 1000;
			// Absolute datetime in milliseconds when nick logged on.
			data.logonTime = data.logon * 1000;
			msg = new Msg({
				type: MessageType.WHOIS,
				whois: data,
			});
		}

		chan.pushMessage(client, msg);
	}
};
