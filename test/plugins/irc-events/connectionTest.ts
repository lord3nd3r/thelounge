import {expect, it, vi} from "vitest";
import Client from "../../../server/client";
import ClientManager from "../../../server/clientManager";
import type {NetworkWithIrcFramework} from "../../../server/models/network";
import connection from "../../../server/plugins/irc-events/connection";

it("cancels pending startup commands and joins when a connection closes", () => {
	const client = new Client(new ClientManager());
	vi.spyOn(client, "emit").mockImplementation(() => {});
	const input = vi.spyOn(client, "input").mockImplementation(() => {});
	const network = client.networkFromConfig({
		host: "example.org",
		commands: ["/away busy"],
		join: "#test",
	}) as NetworkWithIrcFramework;
	network.createIrcFramework(client);
	const irc = network.irc;
	const join = vi.spyOn(irc, "join").mockImplementation(() => {});
	connection.call(client, network.irc, network);

	vi.useFakeTimers();

	try {
		irc.emit("registered");
		vi.advanceTimersByTime(500);
		irc.emit("socket close");
		irc.emit("registered");
		vi.advanceTimersByTime(500);
		expect(input).not.toHaveBeenCalled();
		vi.advanceTimersByTime(500);
		expect(input).toHaveBeenCalledExactlyOnceWith({
			target: network.getLobby().id,
			text: "/away busy",
		});
		expect(join).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1000);
		expect(join).toHaveBeenCalledTimes(1);
	} finally {
		vi.useRealTimers();
	}
});
