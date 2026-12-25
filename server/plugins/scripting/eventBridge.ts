import Client from "../../client";
import Chan from "../../models/chan";
import Network, {NetworkWithIrcFramework} from "../../models/network";
import {ScriptEventFilter, ScriptEventPayload} from "../../../shared/types/scripting";

const MAX_FILTER_REGEX_LENGTH = 256;
const ALLOWED_REGEX_FLAGS = /^[imu]*$/;
// Reject common nested-quantifier ReDoS constructs like (a+)+, (.+)*, (a|aa)+
const UNSAFE_REGEX_PATTERN = /\([^)]*[+*][^)]*\)[+*?{]/;

export function compileSafeFilterRegex(pattern: string, flags = ""): RegExp | null {
	if (
		typeof pattern !== "string" ||
		pattern.length === 0 ||
		pattern.length > MAX_FILTER_REGEX_LENGTH
	) {
		return null;
	}

	const normalizedFlags = typeof flags === "string" ? flags : "";

	if (!ALLOWED_REGEX_FLAGS.test(normalizedFlags)) {
		return null;
	}

	if (UNSAFE_REGEX_PATTERN.test(pattern)) {
		return null;
	}

	try {
		return new RegExp(pattern, normalizedFlags);
	} catch {
		return null;
	}
}

export function matchesEventFilter(
	filter: ScriptEventFilter | undefined,
	payload: ScriptEventPayload
): boolean {
	if (!filter) {
		return true;
	}

	if (filter.network) {
		const targetNet = filter.network.toLowerCase();
		const matchesNet =
			payload.network?.toLowerCase() === targetNet ||
			payload.networkUuid?.toLowerCase() === targetNet ||
			payload.networkHost?.toLowerCase() === targetNet;

		if (!matchesNet) {
			return false;
		}
	}

	if (filter.channel) {
		const targetChan = filter.channel.toLowerCase();
		const matchesChan =
			payload.channel?.toLowerCase() === targetChan ||
			payload.target?.toLowerCase() === targetChan;

		if (!matchesChan) {
			return false;
		}
	}

	if (filter.nick) {
		if (payload.nick?.toLowerCase() !== filter.nick.toLowerCase()) {
			return false;
		}
	}

	if (filter.action) {
		if (payload.action?.toLowerCase() !== filter.action.toLowerCase()) {
			return false;
		}
	}

	if (filter.tag) {
		if (payload.tag !== filter.tag) {
			return false;
		}
	}

	if (filter.dialogId) {
		if (payload.dialogId !== filter.dialogId) {
			return false;
		}
	}

	if (filter.scope) {
		if (payload.scope?.toLowerCase() !== filter.scope.toLowerCase()) {
			return false;
		}
	}

	const searchableText = payload.text ?? payload.raw ?? "";

	if (filter.contains) {
		if (!searchableText.toLowerCase().includes(filter.contains.toLowerCase())) {
			return false;
		}
	}

	if (filter.regex) {
		const regex = compileSafeFilterRegex(filter.regex, filter.regexFlags);

		if (!regex || !regex.test(searchableText)) {
			return false;
		}
	}

	return true;
}

function basePayload(network: Network, type: ScriptEventPayload["type"]): ScriptEventPayload {
	return {
		type,
		timestamp: Date.now(),
		network: network.name,
		networkUuid: network.uuid,
		networkHost: network.host,
		selfNick: network.nick,
	};
}

export function attachScriptingIrcEvents(
	client: Client,
	irc: NetworkWithIrcFramework["irc"],
	network: NetworkWithIrcFramework
) {
	const dispatch = (payload: ScriptEventPayload) => {
		try {
			client.scriptManager?.dispatchEvent(payload.type, payload);
		} catch {
			// Never let scripting errors disrupt core IRC event processing
		}
	};

	irc.on("registered", () => {
		dispatch(basePayload(network, "CONNECT"));
	});

	irc.on("close", () => {
		dispatch(basePayload(network, "DISCONNECT"));
	});

	irc.on("join", (data: any) => {
		dispatch({
			...basePayload(network, "JOIN"),
			channel: data?.channel,
			nick: data?.nick,
			ident: data?.ident,
			hostname: data?.hostname,
		});
	});

	irc.on("part", (data: any) => {
		dispatch({
			...basePayload(network, "PART"),
			channel: data?.channel,
			nick: data?.nick,
			ident: data?.ident,
			hostname: data?.hostname,
			text: data?.message,
		});
	});

	irc.on("quit", (data: any) => {
		dispatch({
			...basePayload(network, "QUIT"),
			nick: data?.nick,
			ident: data?.ident,
			hostname: data?.hostname,
			text: data?.message,
		});
	});

	irc.on("kick", (data: any) => {
		dispatch({
			...basePayload(network, "KICK"),
			channel: data?.channel,
			nick: data?.nick,
			kicked: data?.kicked,
			text: data?.message,
		});
	});

	irc.on("nick", (data: any) => {
		dispatch({
			...basePayload(network, "NICK"),
			nick: data?.nick,
			newNick: data?.new_nick,
			ident: data?.ident,
			hostname: data?.hostname,
		});
	});

	irc.on("privmsg", (data: any) => {
		const common = {
			channel: data?.target,
			target: data?.target,
			nick: data?.nick,
			ident: data?.ident,
			hostname: data?.hostname,
			text: data?.message,
		};

		dispatch({
			...basePayload(network, "PRIVMSG"),
			...common,
		});
		dispatch({
			...basePayload(network, "TEXT"),
			...common,
		});
	});

	irc.on("action", (data: any) => {
		dispatch({
			...basePayload(network, "ACTION"),
			channel: data?.target,
			target: data?.target,
			nick: data?.nick,
			ident: data?.ident,
			hostname: data?.hostname,
			text: data?.message,
		});
	});

	irc.on("notice", (data: any) => {
		dispatch({
			...basePayload(network, "NOTICE"),
			channel: data?.target,
			target: data?.target,
			nick: data?.nick,
			ident: data?.ident,
			hostname: data?.hostname,
			text: data?.message,
		});
	});

	irc.on("mode", (data: any) => {
		dispatch({
			...basePayload(network, "MODE"),
			channel: data?.target,
			target: data?.target,
			nick: data?.nick,
			modes: Array.isArray(data?.modes) ? data.modes : undefined,
		});
	});

	irc.on("topic", (data: any) => {
		dispatch({
			...basePayload(network, "TOPIC"),
			channel: data?.channel,
			nick: data?.nick,
			text: data?.topic,
		});
	});

	irc.on("invite", (data: any) => {
		dispatch({
			...basePayload(network, "INVITE"),
			channel: data?.channel,
			nick: data?.nick,
			target: data?.invited,
		});
	});

	irc.on("ctcp request", (data: any) => {
		dispatch({
			...basePayload(network, "CTCP"),
			channel: data?.target,
			target: data?.target,
			nick: data?.nick,
			ctcpType: data?.type,
			text: data?.message,
		});
	});

	irc.on("ctcp response", (data: any) => {
		dispatch({
			...basePayload(network, "CTCPREPLY"),
			channel: data?.target,
			target: data?.target,
			nick: data?.nick,
			ctcpType: data?.type,
			text: data?.message,
		});
	});

	irc.on("raw", (data: any) => {
		dispatch({
			...basePayload(network, "RAW"),
			raw: typeof data?.line === "string" ? data.line : undefined,
			direction: data?.from_server ? "in" : "out",
		});
	});
}

export function dispatchScriptingInputEvent(
	client: Client,
	network: Network,
	chan: Chan,
	rawText: string,
	cmd: string,
	args: string[]
) {
	try {
		client.scriptManager?.dispatchEvent("INPUT", {
			...basePayload(network, "INPUT"),
			channel: chan.name,
			target: chan.name,
			nick: network.nick,
			text: rawText,
			command: cmd,
			args: [...args],
		});
	} catch {
		// Never let scripting errors disrupt user input processing
	}
}
