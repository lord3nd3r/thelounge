<template>
	<div class="scripts-panel">
		<h3>Starter Script Examples</h3>
		<p class="scripts-muted">
			Load any starter example directly into the Script Editor to customize and save.
		</p>

		<div class="scripts-examples-grid">
			<div v-for="example in examples" :key="example.id" class="scripts-example-card">
				<h4>{{ example.name }}</h4>
				<p class="scripts-muted">{{ example.description }}</p>
				<div class="scripts-item-meta">
					<span v-for="perm in example.permissions" :key="perm" class="scripts-perm-pill">
						{{ perm }}
					</span>
				</div>
				<button
					type="button"
					class="btn btn-small scripts-btn-primary"
					@click="$emit('load-example', example)"
				>
					Load Example
				</button>
			</div>
		</div>

		<div class="scripts-divider"></div>

		<h3>QuickJS Sandbox API Reference (<code>lounge</code>)</h3>
		<div class="scripts-docs-grid">
			<div class="scripts-doc-card">
				<h4>Events (<code>lounge.on</code> / <code>lounge.off</code>)</h4>
				<p class="scripts-muted">
					<code>lounge.on(eventType, [filter], callback)</code> returns a listener ID.
				</p>
				<p>
					<strong>Events:</strong>
					<code>CONNECT</code>, <code>DISCONNECT</code>, <code>JOIN</code>,
					<code>PART</code>, <code>QUIT</code>, <code>KICK</code>, <code>NICK</code>,
					<code>TEXT</code>, <code>ACTION</code>, <code>NOTICE</code>,
					<code>PRIVMSG</code>, <code>MODE</code>, <code>TOPIC</code>,
					<code>INVITE</code>, <code>CTCP</code>, <code>CTCPREPLY</code>,
					<code>RAW</code> (requires <code>events:raw</code>), <code>TIMER</code>,
					<code>INPUT</code>, <code>MENU</code>, <code>DIALOG</code> (declarative dialog
					interactions).
				</p>
				<p>
					<strong>Filter keys:</strong>
					<code>network</code>, <code>channel</code>, <code>nick</code>,
					<code>contains</code>, <code>regex</code>, <code>regexFlags</code>,
					<code>action</code>, <code>scope</code>.
				</p>
			</div>

			<div class="scripts-doc-card">
				<h4>IRC Actions (<code>lounge.irc</code>)</h4>
				<ul>
					<li>
						<code>lounge.irc.say(network, target, message)</code> <em>(irc:send)</em>
					</li>
					<li>
						<code>lounge.irc.action(network, target, message)</code> <em>(irc:send)</em>
					</li>
					<li>
						<code>lounge.irc.notice(network, target, message)</code> <em>(irc:send)</em>
					</li>
					<li>
						<code>lounge.irc.command(network, target, cmd)</code> <em>(irc:command)</em>
					</li>
					<li><code>lounge.irc.raw(network, rawLine)</code> <em>(irc:raw)</em></li>
					<li><code>lounge.irc.getNetworks()</code> <em>(read-only snapshot)</em></li>
				</ul>
			</div>

			<div class="scripts-doc-card">
				<h4>Variables, Timers, IPC &amp; Logging</h4>
				<ul>
					<li><code>lounge.vars.get/set/delete/keys</code> <em>(storage)</em></li>
					<li>
						<code>lounge.timers.setTimeout/setInterval/clear/list</code>
						<em>(timers)</em>
					</li>
					<li>
						<code>lounge.bus.on/off/emit</code> <em>(scripts:ipc, same-user only)</em>
					</li>
					<li><code>lounge.log.debug/info/warn/error(...)</code></li>
					<li>
						<code>lounge.ui.openDialog/updateDialog/closeDialog/notify</code>
						<em>(ui:dialogs)</em>
					</li>
					<li>
						<code>lounge.meta</code> (<code>scriptId</code>, <code>scriptName</code>,
						<code>permissions</code>)
					</li>
				</ul>
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent} from "vue";
import {SCRIPT_EXAMPLES} from "../../js/helpers/scriptsImportExport";

export default defineComponent({
	name: "ApiDocsTab",
	emits: ["load-example"],
	setup() {
		return {
			examples: SCRIPT_EXAMPLES,
		};
	},
});
</script>
