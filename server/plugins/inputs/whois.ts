import {PluginInputHandler} from "./index";

const commands = ["whois", "whowas"];

const WHOIS_TARGET_TTL_MS = 60_000;
const WHOIS_TARGET_MAX_ENTRIES = 200;

type PendingWhoisTarget = {
	chanId: number;
	at: number;
};

const pendingWhoisTargets = new Map<string, PendingWhoisTarget>();

function makeTargetKey(networkUuid: string, nick: string): string {
	return `${networkUuid}:${nick.toLowerCase()}`;
}

function pruneExpiredTargets(now: number) {
	for (const [key, entry] of pendingWhoisTargets) {
		if (now - entry.at > WHOIS_TARGET_TTL_MS) {
			pendingWhoisTargets.delete(key);
		}
	}

	while (pendingWhoisTargets.size > WHOIS_TARGET_MAX_ENTRIES) {
		const oldest = pendingWhoisTargets.keys().next().value;

		if (oldest === undefined) {
			break;
		}

		pendingWhoisTargets.delete(oldest);
	}
}

export function recordWhoisTarget(networkUuid: string, nick: string, chanId: number) {
	const cleaned = nick.trim();

	if (!networkUuid || !cleaned) {
		return;
	}

	const now = Date.now();
	pruneExpiredTargets(now);
	pendingWhoisTargets.set(makeTargetKey(networkUuid, cleaned), {
		chanId,
		at: now,
	});
}

export function consumeWhoisTarget(networkUuid: string, nick: string): number | undefined {
	const cleaned = nick.trim();

	if (!networkUuid || !cleaned) {
		return undefined;
	}

	const key = makeTargetKey(networkUuid, cleaned);
	const entry = pendingWhoisTargets.get(key);

	if (!entry) {
		return undefined;
	}

	pendingWhoisTargets.delete(key);

	if (Date.now() - entry.at > WHOIS_TARGET_TTL_MS) {
		return undefined;
	}

	return entry.chanId;
}

export function clearWhoisTargets() {
	pendingWhoisTargets.clear();
}

const input: PluginInputHandler = function (network, chan, cmd, args) {
	const {irc} = network;

	if (args.length >= 1) {
		recordWhoisTarget(network.uuid, args[0], chan.id);

		if (args.length >= 2) {
			recordWhoisTarget(network.uuid, args[args.length - 1], chan.id);
		}
	}

	if (cmd === "whois" && args.length === 1) {
		// This queries server of the other user and not of the current user, which
		// does not know idle time.
		// See http://superuser.com/a/272069/208074.
		irc.raw("WHOIS", args[0], args[0]);
	} else {
		// Re-assembling the command parsed in client.js
		irc.raw(`${cmd} ${args.join(" ")}`);
	}
};

export default {
	commands,
	input,
};
