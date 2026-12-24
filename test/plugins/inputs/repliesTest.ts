import {expect, it, vi} from "vitest";
import Client from "../../../server/client";
import ClientManager from "../../../server/clientManager";
import type {NetworkWithIrcFramework} from "../../../server/models/network";
import inputs from "../../../server/plugins/inputs";

it.each(["say", "me", "notice"] as const)(
	"matches local /%s replies to the negotiated tags",
	(cmd) => {
		const client = new Client(new ClientManager());
		vi.spyOn(client, "emit").mockImplementation(() => {});
		client.connectToNetwork({host: "example.org", nick: "tester", join: "#test"}, true);
		const network = client.networks[0] as NetworkWithIrcFramework;
		const channel = network.getChannel("#test")!;
		const push = vi.spyOn(channel, "pushMessage");
		const send = vi.spyOn(network.irc, cmd === "me" ? "action" : cmd).mockReturnValue([]);
		const plugin = inputs.userInputs.get(cmd)!;
		const args = cmd === "notice" ? ["#test", "hello"] : ["hello"];

		for (const enabled of [true, false]) {
			network.serverOptions.supportsReply = enabled;
			plugin.input.call(client, network, channel, cmd, args, {replyTo: "parent"});
			expect(send).toHaveBeenLastCalledWith(
				"#test",
				"hello",
				enabled ? {"+reply": "parent"} : undefined
			);
			expect(push.mock.lastCall?.[1]).toMatchObject({
				text: "hello",
				replyTo: enabled ? "parent" : undefined,
			});
		}
	}
);
