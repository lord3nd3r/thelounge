import {EventEmitter} from "events";
import {beforeEach, describe, expect, it} from "vitest";
import whoisPlugin, {
	extractWhoisIpAndHost,
	parseRawIrcLine,
} from "../../../server/plugins/irc-events/whois";
import whoisInput, {clearWhoisTargets} from "../../../server/plugins/inputs/whois";
import Chan from "../../../server/models/chan";
import Network from "../../../server/models/network";
import {ChanType} from "../../../shared/types/chan";
import {MessageType} from "../../../shared/types/msg";

function createTestHarness(clientSettings: Record<string, any> = {}) {
	const irc = new EventEmitter() as any;
	irc.rawCalls = [] as any[][];

	irc.raw = (...args: any[]) => {
		irc.rawCalls.push(args);
	};

	const network: any = new Network({
		name: "TestNet",
		host: "irc.example.org",
		nick: "operme",
	});
	const chan = new Chan({id: 10, name: "#ops", type: ChanType.CHANNEL});
	network.channels.push(chan);
	network.irc = irc;

	const emitted: Array<{event: string; data: any}> = [];
	const createdQueries: Chan[] = [];

	const client: any = {
		config: {clientSettings},
		emit(event: string, data: any) {
			emitted.push({event, data});
		},
		createChannel(attr: any) {
			const c = new Chan({id: 99 + createdQueries.length, ...attr});

			c.loadMessages = () => {};

			createdQueries.push(c);
			return c;
		},
		save() {},
	};

	// Stub pushMessage on channels to capture pushed Msg objects cleanly
	const pushedByChan = new Map<number, any[]>();

	const attachPush = (c: Chan) => {
		c.pushMessage = (_client: any, msg: any) => {
			const list = pushedByChan.get(c.id) || [];
			list.push(msg);
			pushedByChan.set(c.id, list);
		};
	};

	network.channels.forEach(attachPush);
	const origCreate = client.createChannel as (attr: any) => Chan;

	client.createChannel = (attr: any) => {
		const c = origCreate(attr);
		attachPush(c);
		return c;
	};

	whoisPlugin.call(client, irc, network);

	return {irc, network, chan, client, emitted, createdQueries, pushedByChan};
}

describe("WHOIS raw IP extraction & active window routing", () => {
	beforeEach(() => {
		clearWhoisTargets();
	});

	it("parses raw IRC lines with tags, prefix, and trailing params", () => {
		const parsed = parseRawIrcLine(
			"@time=2026-12-25T12:00:00Z :irc.example.org 338 operme target :is actually user@real.host [203.0.113.5]"
		);
		expect(parsed).toEqual({
			command: "338",
			params: ["operme", "target", "is actually user@real.host [203.0.113.5]"],
		});
	});

	it("extracts IP and host from 338 3-param, 4-param, and 5-param formats", () => {
		const threeParam = extractWhoisIpAndHost([
			"operme",
			"alice",
			"is actually user@real.example [203.0.113.5]",
		]);
		expect(threeParam.ips).toEqual(["203.0.113.5"]);
		expect(threeParam.actualUsername).toBe("user");
		expect(threeParam.actualHostname).toBe("real.example");

		const fourParam = extractWhoisIpAndHost([
			"operme",
			"alice",
			"203.0.113.9",
			"actually using host",
		]);
		expect(fourParam.ips).toEqual(["203.0.113.9"]);

		const fiveParam = extractWhoisIpAndHost([
			"operme",
			"alice",
			"ident@host.example",
			"198.51.100.42",
			"Actual user@host, Actual IP",
		]);
		expect(fiveParam.ips).toEqual(["198.51.100.42"]);
		expect(fiveParam.actualUsername).toBe("ident");
		expect(fiveParam.actualHostname).toBe("host.example");
	});

	it("extracts IPv4 and IPv6 from 378 formats with or without @ and brackets", () => {
		expect(
			extractWhoisIpAndHost(["operme", "bob", "is connecting from *@198.51.100.7"]).ips
		).toEqual(["198.51.100.7"]);

		expect(
			extractWhoisIpAndHost(["operme", "bob", "is connecting from 198.51.100.8"]).ips
		).toEqual(["198.51.100.8"]);

		const parens = extractWhoisIpAndHost([
			"operme",
			"bob",
			"is connecting from *@isp.example (198.51.100.9)",
		]);
		expect(parens.ips).toEqual(["198.51.100.9"]);
		expect(parens.actualHostname).toBe("isp.example");

		expect(
			extractWhoisIpAndHost(["operme", "bob", "is connecting from user@[2001:db8::cafe]"]).ips
		).toEqual(["2001:db8::cafe"]);
	});

	it("preserves both IPv4 and IPv6 when 338 and 378 both arrive", () => {
		const {irc, network, chan, pushedByChan} = createTestHarness();
		whoisInput.input.call({} as any, network, chan, "whois", ["dual"]);

		irc.emit("raw", {
			from_server: true,
			line: ":irc.example.org 338 operme dual :is actually u@h.example [203.0.113.5]",
		});
		irc.emit("raw", {
			from_server: true,
			line: ":irc.example.org 378 operme dual :is connecting from *@h.example [2001:db8::cafe]",
		});
		irc.emit("whois", {
			nick: "dual",
			ident: "u",
			hostname: "cloak.example",
			actual_ip: "(203.0.113.5)",
			idle: 10,
			logon: 1700000000,
		});

		const msgs = pushedByChan.get(chan.id) || [];
		expect(msgs).toHaveLength(1);
		expect(msgs[0].type).toBe(MessageType.WHOIS);
		expect(msgs[0].whois.actual_ip).toBe("203.0.113.5");
		expect(msgs[0].whois.actual_ips).toEqual(["203.0.113.5", "2001:db8::cafe"]);
		expect(msgs[0].whois.actual_hostname).toBe("h.example");
	});

	it("surfaces uncloaked IP from 311 hostname when 338/378 are absent", () => {
		const {irc, network, chan, pushedByChan} = createTestHarness();
		whoisInput.input.call({} as any, network, chan, "whois", ["rawip"]);

		irc.emit("whois", {
			nick: "rawip",
			ident: "u",
			hostname: "192.0.2.55",
			idle: 5,
			logon: 1700000000,
		});

		const msgs = pushedByChan.get(chan.id) || [];
		expect(msgs).toHaveLength(1);
		expect(msgs[0].whois.actual_ip).toBe("192.0.2.55");
		expect(msgs[0].whois.actual_ips).toEqual(["192.0.2.55"]);
	});

	it("falls back to data.special if 338/378 has no parseable IP or hostname", () => {
		const {irc, network, chan, pushedByChan} = createTestHarness();
		whoisInput.input.call({} as any, network, chan, "whois", ["mystery"]);

		irc.emit("raw", {
			from_server: true,
			line: ":irc.example.org 378 operme mystery :is connecting via hidden gateway",
		});
		irc.emit("whois", {
			nick: "mystery",
			ident: "u",
			hostname: "cloak.example",
			idle: 0,
			logon: 1700000000,
		});

		const msgs = pushedByChan.get(chan.id) || [];
		expect(msgs[0].whois.special).toContain("is connecting via hidden gateway");
	});

	it("posts WHOIS to the active requesting channel by default without creating a query window", () => {
		const {irc, network, chan, createdQueries, pushedByChan} = createTestHarness();
		whoisInput.input.call({} as any, network, chan, "whois", ["targetnick"]);

		irc.emit("whois", {
			nick: "targetnick",
			ident: "u",
			hostname: "cloak.example",
			idle: 1,
			logon: 1700000000,
		});

		expect(createdQueries).toHaveLength(0);
		expect(pushedByChan.get(chan.id)).toHaveLength(1);
	});

	it("opens a query window when whoisInActiveWindow is explicitly false", () => {
		const {irc, network, chan, createdQueries, pushedByChan} = createTestHarness({
			whoisInActiveWindow: false,
		});
		whoisInput.input.call({} as any, network, chan, "whois", ["querynick"]);

		irc.emit("whois", {
			nick: "querynick",
			ident: "u",
			hostname: "cloak.example",
			idle: 1,
			logon: 1700000000,
		});

		expect(createdQueries).toHaveLength(1);
		expect(createdQueries[0].name).toBe("querynick");
		expect(pushedByChan.get(createdQueries[0].id)).toHaveLength(1);
		expect(pushedByChan.get(chan.id) || []).toHaveLength(0);
	});
});
