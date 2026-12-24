import {expect, vi} from "vitest";
import Client from "../../server/client";
import ClientManager from "../../server/clientManager";
import inputs from "../../server/plugins/inputs";

const initialCommands = inputs.getCommands();

describe("built-in plugins", () => {
	it("includes commands and aliases in the first command list", () => {
		expect(initialCommands).toEqual(
			expect.arrayContaining(["/msg", "/say", "/connect", "/mute"])
		);
	});

	it("attaches IRC listeners during network setup", () => {
		const client = new Client(new ClientManager());
		vi.spyOn(client, "emit").mockImplementation(() => {});

		// Startup defers the actual connection, so no socket is opened.
		client.connectToNetwork(
			{host: "example.org", port: 6667, nick: "tester", channels: []},
			true
		);

		const irc = client.networks[0].irc!;
		expect(irc.listenerCount("socket connected")).toBe(1);
		expect(irc.listenerCount("away")).toBeGreaterThan(0);
	});

	it("allows local commands without an IRC client and rejects network commands", () => {
		const client = new Client(new ClientManager());
		vi.spyOn(client, "emit").mockImplementation(() => {});
		vi.spyOn(client, "save").mockImplementation(() => {});
		const network = client.networkFromConfig({host: "example.org", join: "#test"});
		client.networks.push(network);
		const channel = network.getChannel("#test")!;
		const pushMessage = vi.spyOn(channel, "pushMessage");
		const part = vi.spyOn(client, "part").mockImplementation(() => {});

		client.inputLine({target: channel.id, text: "/raw WHOIS tester"});
		expect(pushMessage).toHaveBeenCalledWith(
			client,
			expect.objectContaining({
				text: expect.stringContaining("not connected"),
			})
		);

		client.inputLine({target: channel.id, text: "/nick tester"});
		expect(network.nick).toBe("tester");

		client.inputLine({target: channel.id, text: "/part"});
		expect(part).toHaveBeenCalledWith(network, channel);
	});
});
