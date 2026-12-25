import {EventEmitter} from "events";
import {describe, expect, it} from "vitest";
import modePlugin, {
	hasOperMode,
	parseUserModeOperDelta,
} from "../../../server/plugins/irc-events/mode";
import connectionPlugin from "../../../server/plugins/irc-events/connection";
import Network from "../../../server/models/network";

function createOperHarness() {
	const irc = new EventEmitter() as any;
	irc.user = {nick: "operme"};
	irc.network = {
		cap: {enabled: [], isEnabled: () => false},
		options: {PREFIX: []},
	};

	irc.raw = () => {};

	const network: any = new Network({
		name: "OperNet",
		host: "irc.example.org",
		nick: "operme",
	});
	network.irc = irc;

	const emitted: Array<{event: string; data: any}> = [];
	const client: any = {
		name: "ender",
		id: "client-1",
		awayMessage: "",
		attachedClients: {},
		config: {browser: {ip: "127.0.0.1"}},
		manager: {identHandler: {addSocket: () => 0, removeSocket() {}}},
		emit(event: string, data: any) {
			emitted.push({event, data});
		},
		save() {},
	};

	network.getLobby().pushMessage = () => {};

	modePlugin.call(client, irc, network);
	connectionPlugin.call(client, irc, network);

	return {irc, network, emitted};
}

describe("Per-network isOper tracking", () => {
	it("parses raw user modes and mode deltas accurately", () => {
		expect(hasOperMode("+iowx")).toBe(true);
		expect(hasOperMode("+iwx")).toBe(false);
		expect(hasOperMode("+io-o")).toBe(false);
		expect(parseUserModeOperDelta([{mode: "+i"}, {mode: "+o"}])).toBe(true);
		expect(parseUserModeOperDelta([{mode: "-o"}])).toBe(false);
		expect(parseUserModeOperDelta([{mode: "+w"}])).toBeNull();
	});

	it("tracks oper status across 381, 221, self MODE +o/-o, and disconnect", () => {
		const {irc, network, emitted} = createOperHarness();
		expect(network.isOper).toBe(false);
		expect(network.getFilteredClone().isOper).toBe(false);

		// Numeric 381 RPL_YOUREOPER
		irc.emit("raw", {
			from_server: true,
			line: ":irc.example.org 381 operme :You are now an IRC operator",
		});
		expect(network.isOper).toBe(true);
		expect(network.getFilteredClone().isOper).toBe(true);
		expect(emitted.filter((e) => e.event === "network:oper")).toEqual([
			{event: "network:oper", data: {network: network.uuid, isOper: true}},
		]);

		// Self MODE -o
		irc.emit("mode", {
			target: "operme",
			nick: "operme",
			raw_modes: "-o",
			raw_params: [],
			modes: [{mode: "-o"}],
		});
		expect(network.isOper).toBe(false);

		// 221 RPL_UMODEIS with +iow
		irc.emit("user info", {nick: "operme", raw_modes: "+iow"});
		expect(network.isOper).toBe(true);

		// Disconnect resets isOper
		irc.emit("socket close");
		expect(network.isOper).toBe(false);

		const operEvents = emitted
			.filter((e) => e.event === "network:oper")
			.map((e) => Boolean(e.data.isOper));
		expect(operEvents).toEqual([true, false, true, false]);
	});
});
