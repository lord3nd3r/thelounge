import {once} from "node:events";
import {createServer, type AddressInfo, type Socket} from "node:net";
import {createInterface} from "node:readline";
import {expect, it, vi} from "vitest";
import Client from "../../server/client";
import ClientManager from "../../server/clientManager";
import {ChanState} from "../../shared/types/chan";

it("exchanges messages and rejoins the channel after a loopback IRC reconnect", async () => {
	const host = "127.0.0.1";
	const waitFor = (check: () => void) => vi.waitFor(check, {timeout: 5000});
	const lines: string[] = [];
	let peer: Socket | undefined;
	const server = createServer((socket) => {
		peer = socket;
		createInterface({input: socket}).on("line", (line) => {
			lines.push(line);

			if (line.startsWith("CAP LS")) {
				socket.write(":local CAP * LS :\r\n");
			} else if (line === "CAP END") {
				socket.write(
					":local 001 tester :Welcome\r\n:local 005 tester MONITOR=10 :supported\r\n"
				);
			} else if (/^JOIN #test$/i.test(line)) {
				socket.write(":tester!user@local JOIN #test\r\n");
			} else if (line.startsWith("WHO #test")) {
				socket.write(":local 315 tester #test :End of WHO\r\n");
			} else if (line === "PRIVMSG #test :hello world") {
				socket.write(":alice!user@local PRIVMSG #test :hello back\r\n");
			} else if (line.startsWith("QUIT")) {
				socket.end();
			}
		});
	});

	const manager = new ClientManager();
	manager.identHandler = {addSocket: vi.fn(() => 1), removeSocket: vi.fn()};
	const client = new Client(manager);
	const emit = vi.spyOn(client, "emit").mockImplementation(() => {});
	vi.spyOn(client, "save").mockImplementation(() => {});

	server.listen(0, host);
	await once(server, "listening");

	try {
		const {port} = server.address() as AddressInfo;
		client.connectToNetwork({host, port, tls: false, nick: "tester"});
		const network = client.networks[0];
		const lobby = network.getLobby().id;
		await waitFor(() => expect(network.serverOptions.MONITOR).toBe(10));
		expect(lines).toContain("NICK tester");
		expect(network.getNetworkStatus().connected).toBe(true);

		client.input({target: lobby, text: "/join #test"});
		await waitFor(() => expect(network.getChannel("#test")?.state).toBe(ChanState.JOINED));
		const channel = network.getChannel("#test")!;
		client.input({target: channel.id, text: "hello world"});

		await waitFor(() =>
			expect(emit).toHaveBeenCalledWith(
				"msg",
				expect.objectContaining({
					chan: channel.id,
					msg: expect.objectContaining({text: "hello back"}),
				})
			)
		);

		expect(lines).toContain("PRIVMSG #test :hello world");

		client.input({target: lobby, text: "/disconnect test complete"});
		await waitFor(() => expect(channel.state).toBe(ChanState.PARTED));
		expect(lines).toContain("QUIT :test complete");
		expect(network.userDisconnected).toBe(true);
		expect(network.serverOptions.MONITOR).toBeNull();
		expect(manager.identHandler.removeSocket).toHaveBeenCalledWith(1);

		client.input({target: lobby, text: "/connect"});
		await waitFor(() => expect(channel.state).toBe(ChanState.JOINED));
		expect(network.userDisconnected).toBe(false);
		expect(network.serverOptions.MONITOR).toBe(10);
		expect(lines.filter((line) => /^JOIN #test$/i.test(line))).toHaveLength(2);

		client.input({target: lobby, text: "/disconnect"});
		await waitFor(() => expect(manager.identHandler.removeSocket).toHaveBeenCalledTimes(2));
	} finally {
		if (!client.networks[0]?.userDisconnected) {
			client.networks[0]?.quit();
		}

		peer?.destroy();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
});
