import {OfflineInputHandler} from "./index";

const commands = ["disconnect"];

const input: OfflineInputHandler = function (network, chan, cmd, args) {
	const quitMessage = args[0] ? args.join(" ") : undefined;

	network.quit(quitMessage);
	network.userDisconnected = true;

	this.save();
};

export default {
	commands,
	input,
	allowDisconnected: true as const,
};
