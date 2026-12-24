import {nextTick} from "vue";
import socket from "../socket";
import {store} from "../store";

socket.on("history:around:results", async ({chan, messages}) => {
	const channel = store.getters.findChannel(chan)?.channel;

	if (!channel) {
		return;
	}

	for (const message of messages) {
		const duplicate = channel.messages.some(
			(existing) =>
				(existing.msgid && existing.msgid === message.msgid) ||
				(new Date(existing.time).getTime() === new Date(message.time).getTime() &&
					existing.type === message.type &&
					existing.from?.nick === message.from?.nick &&
					existing.text === message.text)
		);

		if (!duplicate) {
			channel.messages.push(message);
		}
	}

	channel.messages.sort(
		(left, right) =>
			new Date(left.time).getTime() - new Date(right.time).getTime() || left.id - right.id
	);
	channel.moreHistoryAvailable = true;
	await nextTick();
});
