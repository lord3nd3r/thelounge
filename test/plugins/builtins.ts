import {expect, vi} from "vitest";
import Client from "../../server/client";
import ClientManager from "../../server/clientManager";
import Config from "../../server/config";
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

	it.each([true, false])(
		"passes the certificate verification default (%s) to /server",
		(verify) => {
			const client = new Client(new ClientManager());
			const source = client.networkFromConfig({host: "example.org"});
			client.networks.push(source);
			const connect = vi.spyOn(client, "connectToNetwork").mockImplementation(() => {});
			const original = Config.values.defaults.rejectUnauthorized;

			try {
				Config.values.defaults.rejectUnauthorized = verify;
				client.input({target: source.getLobby().id, text: "/server irc.example.org +6697"});
				expect(connect).toHaveBeenCalledWith({
					host: "irc.example.org",
					port: "6697",
					tls: true,
					rejectUnauthorized: verify,
				});
			} finally {
				Config.values.defaults.rejectUnauthorized = original;
			}
		}
	);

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

	it("expands a custom alias and context variables through normal command dispatch", () => {
		const client = new Client(new ClientManager());
		vi.spyOn(client, "emit").mockImplementation(() => {});
		const network = client.networkFromConfig({host: "example.org"});
		client.networks.push(network);
		const channel = network.getLobby();
		client.config.clientSettings.customAliases = JSON.stringify({setnick: "nick {{chosen}}"});
		client.config.clientSettings.contextVariables = JSON.stringify({chosen: "{{arg1}}"});

		client.inputLine({target: channel.id, text: "/setnick newnick"});

		expect(network.nick).toBe("newnick");
	});

	it("keeps built-in command precedence over a custom alias", () => {
		const client = new Client(new ClientManager());
		vi.spyOn(client, "emit").mockImplementation(() => {});
		const network = client.networkFromConfig({host: "example.org"});
		client.networks.push(network);
		const channel = network.getLobby();
		client.config.clientSettings.customAliases = JSON.stringify({nick: "away should-not-run"});

		client.inputLine({target: channel.id, text: "/nick actualnick"});

		expect(network.nick).toBe("actualnick");
	});

	it("allows a bounded chain of custom aliases", () => {
		const client = new Client(new ClientManager());
		vi.spyOn(client, "emit").mockImplementation(() => {});
		const network = client.networkFromConfig({host: "example.org"});
		client.networks.push(network);
		const channel = network.getLobby();
		client.config.clientSettings.customAliases = JSON.stringify({
			setnick: "rename $*",
			rename: "nick $1",
		});

		client.inputLine({target: channel.id, text: "/setnick chainnick"});

		expect(network.nick).toBe("chainnick");
	});
});

describe("multiline input", () => {
	it("preserves command sequences and leaves the caller's input unchanged", () => {
		const client = new Client(new ClientManager());
		const dispatch = vi.spyOn(client, "inputLine").mockImplementation(() => {});
		const data = Object.freeze({target: 1, text: "/away busy\r\n\n/nick tester"});

		client.input(data);

		expect(dispatch.mock.calls).toEqual([
			[{target: 1, text: "/away busy"}],
			[{target: 1, text: "/nick tester"}],
		]);
	});

	it("keeps escaped commands and their continuation lines together", () => {
		const client = new Client(new ClientManager());
		const dispatch = vi.spyOn(client, "inputLine").mockImplementation(() => {});
		const data = {target: 1, text: "//me waves\n/away busy", replyTo: "parent"};

		client.input(data);

		expect(dispatch).toHaveBeenCalledExactlyOnceWith(data);
	});
});
