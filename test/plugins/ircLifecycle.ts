import {once} from "node:events";
import {createServer, type AddressInfo, type Socket} from "node:net";
import {createInterface} from "node:readline";
import {expect, it, vi} from "vitest";
import tls from "node:tls";
import {md, pki} from "node-forge";
import Client from "../../server/client";
import ClientManager from "../../server/clientManager";
import {ChanState} from "../../shared/types/chan";

const host = "127.0.0.1";

function loopbackCertificate() {
	const keys = pki.rsa.generateKeyPair(2048);
	const cert = pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = "01";
	cert.validity.notBefore = new Date(Date.now() - 60000);
	cert.validity.notAfter = new Date(Date.now() + 3600000);
	cert.setSubject([{name: "commonName", value: "IRC test server"}]);
	cert.setIssuer(cert.subject.attributes);
	cert.setExtensions([{name: "subjectAltName", altNames: [{type: 7, ip: host}]}]);
	cert.sign(keys.privateKey, md.sha256.create());
	return {key: pki.privateKeyToPem(keys.privateKey), cert: pki.certificateToPem(cert)};
}

it("exchanges messages and rejoins the channel after a loopback IRC reconnect", async () => {
	await exerciseConnection();
});

it.runIf(typeof tls.setDefaultCACertificates === "function")(
	"registers and reconnects over TLS with a trusted certificate",
	async () => {
		const credentials = loopbackCertificate();
		const original = tls.getCACertificates();

		try {
			tls.setDefaultCACertificates([credentials.cert]);
			await exerciseConnection(credentials);
		} finally {
			tls.setDefaultCACertificates(original);
		}
	}
);

it("rejects an untrusted TLS server before /connect registers", async () => {
	const accepted = vi.fn((socket: tls.TLSSocket) => socket.destroy());
	const server = tls.createServer(loopbackCertificate(), accepted);
	const manager = new ClientManager();
	manager.identHandler = {addSocket: vi.fn(), removeSocket: vi.fn()};
	const client = new Client(manager);
	vi.spyOn(client, "emit").mockImplementation(() => {});
	vi.spyOn(client, "save").mockImplementation(() => {});
	const source = client.networkFromConfig({host: "example.org"});
	client.networks.push(source);
	server.listen(0, host);
	await once(server, "listening");

	try {
		const {port} = server.address() as AddressInfo;
		client.input({target: source.getLobby().id, text: `/connect ${host} +${port}`});
		const network = client.networks[1];
		const closed = vi.fn();
		network.irc!.once("socket close", closed);
		await vi.waitFor(() => expect(closed).toHaveBeenCalled(), {timeout: 5000});
		const [error] = closed.mock.calls[0];
		expect(error).toMatchObject({code: "DEPTH_ZERO_SELF_SIGNED_CERT"});
		expect(accepted).not.toHaveBeenCalled();
		expect(network.getNetworkStatus().connected).toBe(false);
	} finally {
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
});

async function exerciseConnection(credentials?: tls.TlsOptions) {
	const waitFor = (check: () => void) => vi.waitFor(check, {timeout: 5000});
	const lines: string[] = [];
	let peer: Socket | undefined;
	let capabilities = "";

	const accept = (socket: Socket) => {
		peer = socket;
		createInterface({input: socket}).on("line", (line) => {
			lines.push(line);

			if (line.startsWith("CAP LS")) {
				socket.write(`:local CAP * LS :${capabilities}\r\n`);
			} else if (line.startsWith("CAP REQ :")) {
				socket.write(`:local CAP * ACK :${line.slice(9)}\r\n`);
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
	};

	const server = credentials ? tls.createServer(credentials, accept) : createServer(accept);

	const manager = new ClientManager();
	manager.identHandler = {addSocket: vi.fn(() => 1), removeSocket: vi.fn()};
	const client = new Client(manager);
	const emit = vi.spyOn(client, "emit").mockImplementation(() => {});
	vi.spyOn(client, "save").mockImplementation(() => {});

	server.listen(0, host);
	await once(server, "listening");

	try {
		const {port} = server.address() as AddressInfo;
		client.connectToNetwork({
			host,
			port,
			tls: !!credentials,
			rejectUnauthorized: true,
			nick: "tester",
		});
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

		// A continuation line is text even when it looks like a command.
		const paste = {target: channel.id, text: "example code\r\n/me waves\nend marker"};
		client.input(paste);
		await waitFor(() => expect(lines).toContain("PRIVMSG #test :end marker"));
		expect(lines.filter((line) => line.startsWith("PRIVMSG")).slice(-3)).toEqual([
			"PRIVMSG #test :example code",
			"PRIVMSG #test :/me waves",
			"PRIVMSG #test :end marker",
		]);

		client.input({target: lobby, text: "/disconnect test complete"});
		await waitFor(() => expect(channel.state).toBe(ChanState.PARTED));
		expect(lines).toContain("QUIT :test complete");
		expect(network.userDisconnected).toBe(true);
		expect(network.serverOptions.MONITOR).toBeNull();
		expect(manager.identHandler.removeSocket).toHaveBeenCalledWith(1);

		// Negotiate batching and replies on the second connection.
		capabilities = "batch message-tags draft/multiline=max-bytes=4096,max-lines=3";
		client.input({target: lobby, text: "/connect"});
		await waitFor(() => expect(channel.state).toBe(ChanState.JOINED));
		expect(network.userDisconnected).toBe(false);
		expect(network.serverOptions.MONITOR).toBe(10);
		expect(lines.filter((line) => /^JOIN #test$/i.test(line))).toHaveLength(2);

		client.input({...paste, replyTo: "parent"});
		await waitFor(() => expect(lines.some((line) => line.startsWith("BATCH -"))).toBe(true));
		const batch = lines.slice(-5);
		const id = batch[4].slice("BATCH -".length);
		expect(batch).toEqual([
			`@+reply=parent BATCH +${id} draft/multiline #test`,
			`@batch=${id} PRIVMSG #test :example code`,
			`@batch=${id} PRIVMSG #test :/me waves`,
			`@batch=${id} PRIVMSG #test :end marker`,
			`BATCH -${id}`,
		]);

		// The server allows three frames. A longer reply falls back to tagged messages.
		client.input({target: channel.id, text: "one\ntwo\nthree\nfour", replyTo: "parent"});
		await waitFor(() => expect(lines).toContain("@+reply=parent PRIVMSG #test four"));
		expect(lines.slice(-4)).toEqual(
			["one", "two", "three", "four"].map((line) => `@+reply=parent PRIVMSG #test ${line}`)
		);

		client.input({target: lobby, text: "/disconnect"});
		await waitFor(() => expect(manager.identHandler.removeSocket).toHaveBeenCalledTimes(2));
	} finally {
		if (!client.networks[0]?.userDisconnected) {
			client.networks[0]?.quit();
		}

		peer?.destroy();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
}
