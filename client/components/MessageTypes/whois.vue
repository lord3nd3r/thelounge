<template>
	<span class="content">
		<p>
			<Username :user="{nick: message.whois.nick}" />
			<span v-if="message.whois.whowas"> is offline, last information:</span>
		</p>

		<dl class="whois">
			<template v-if="message.whois.account">
				<dt>Logged in as:</dt>
				<dd>{{ message.whois.account }}</dd>
			</template>

			<dt>Host mask:</dt>
			<dd class="hostmask">
				<ParsedMessage
					:network="network"
					:text="message.whois.ident + '@' + message.whois.hostname"
				/>
			</dd>

			<template v-if="message.whois.actual_hostname">
				<dt>Actual host mask:</dt>
				<dd class="hostmask">
					<ParsedMessage
						v-if="message.whois.actual_username"
						:network="network"
						:text="message.whois.actual_username + '@' + message.whois.actual_hostname"
					/>
					<ParsedMessage
						v-else
						:network="network"
						:text="message.whois.ident + '@' + message.whois.actual_hostname"
					/>
				</dd>
			</template>

			<template v-if="whoisIps.length > 0">
				<dt>{{ whoisIps.length > 1 ? "IP addresses:" : "IP address:" }}</dt>
				<dd>
					<template v-for="(ip, idx) in whoisIps" :key="ip">
						<span v-if="idx > 0">, </span>
						<a
							:href="'https://ipinfo.io/' + encodeURIComponent(ip)"
							target="_blank"
							rel="noopener"
							>{{ ip }}</a
						>
					</template>
				</dd>
			</template>

			<template v-if="message.whois.real_name">
				<dt>Real name:</dt>
				<dd><ParsedMessage :network="network" :text="message.whois.real_name" /></dd>
			</template>

			<template v-if="message.whois.registered_nick">
				<dt>Registered nick:</dt>
				<dd>{{ message.whois.registered_nick }}</dd>
			</template>

			<template v-if="message.whois.channels">
				<dt>Channels:</dt>
				<dd><ParsedMessage :network="network" :text="message.whois.channels" /></dd>
			</template>

			<template v-if="message.whois.modes">
				<dt>Modes:</dt>
				<dd>{{ message.whois.modes }}</dd>
			</template>

			<template v-if="message.whois.special">
				<template v-for="special in message.whois.special" :key="special">
					<dt>Special:</dt>
					<dd>{{ special }}</dd>
				</template>
			</template>

			<template v-if="message.whois.operator">
				<dt>Operator:</dt>
				<dd>{{ message.whois.operator }}</dd>
			</template>

			<template v-if="message.whois.helpop">
				<dt>Available for help:</dt>
				<dd>Yes</dd>
			</template>

			<template v-if="message.whois.bot">
				<dt>Is a bot:</dt>
				<dd>Yes</dd>
			</template>

			<template v-if="message.whois.away">
				<dt>Away:</dt>
				<dd><ParsedMessage :network="network" :text="message.whois.away" /></dd>
			</template>

			<template v-if="message.whois.secure">
				<dt>Secure connection:</dt>
				<dd>Yes</dd>
			</template>

			<template v-if="message.whois.certfps">
				<template v-for="certfp in message.whois.certfps" :key="certfp">
					<dt>Certificate:</dt>
					<dd>{{ certfp }}</dd>
				</template>
			</template>

			<template v-if="message.whois.server">
				<dt>Connected to:</dt>
				<dd>
					{{ message.whois.server }} <i>({{ message.whois.server_info }})</i>
				</dd>
			</template>

			<template v-if="message.whois.logonTime">
				<dt>Connected at:</dt>
				<dd>{{ localetime(message.whois.logonTime) }}</dd>
			</template>

			<template v-if="message.whois.idle">
				<dt>Idle since:</dt>
				<dd>{{ localetime(message.whois.idleTime) }}</dd>
			</template>
		</dl>
	</span>
</template>

<script lang="ts">
import {computed, defineComponent, PropType} from "vue";
import localetime from "../../js/helpers/localetime";
import {ClientNetwork, ClientMessage} from "../../js/types";
import ParsedMessage from "../ParsedMessage.vue";
import Username from "../Username.vue";

export default defineComponent({
	name: "MessageTypeWhois",
	components: {
		ParsedMessage,
		Username,
	},
	props: {
		network: {
			type: Object as PropType<ClientNetwork>,
			required: true,
		},
		message: {
			type: Object as PropType<ClientMessage>,
			required: true,
		},
	},
	setup(props) {
		const whoisIps = computed<string[]>(() => {
			const w = props.message.whois as
				| {actual_ips?: unknown; actual_ip?: unknown}
				| undefined;

			if (Array.isArray(w?.actual_ips) && w.actual_ips.length > 0) {
				return w.actual_ips.filter(
					(ip: unknown): ip is string => typeof ip === "string" && ip.length > 0
				);
			}

			if (typeof w?.actual_ip === "string" && w.actual_ip.length > 0) {
				return [w.actual_ip];
			}

			return [];
		});

		return {
			whoisIps,
			localetime: (date: Date) => localetime(date),
		};
	},
});
</script>
