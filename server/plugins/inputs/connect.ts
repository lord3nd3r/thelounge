import Config from "../../config";
import Msg from "../../models/msg";
import {OfflineInputHandler} from "./index";
import {MessageType} from "../../../shared/types/msg";

const commands = ["connect", "server"];

const input: OfflineInputHandler = function (network, chan, cmd, args) {
	if (args.length === 0) {
		network.userDisconnected = false;
		this.save();

		const irc = network.irc;

		if (!irc) {
			return;
		}

		if (irc.connected) {
			chan.pushMessage(
				this,
				new Msg({
					type: MessageType.ERROR,
					text: "You are already connected.",
				})
			);
			return;
		}

		irc.connect();

		return;
	}

	let port = args[1] || "";
	const tls = port[0] === "+";

	if (tls) {
		port = port.substring(1);
	}

	const host = args[0];
	this.connectToNetwork({
		host,
		port,
		tls,
		rejectUnauthorized: Config.values.defaults.rejectUnauthorized,
	});

	return true;
};

export default {
	commands,
	input,
	allowDisconnected: true as const,
};
