import {describe, expect, it} from "vitest";
import {translateMircScript} from "../../../shared/scripting/mircTranslator";

describe("mIRC script translator", () => {
	it("translates aliases, identifiers, and multi-command alias blocks", () => {
		const src = [
			"[aliases]",
			"n0=greet /say Hello $1 in $chan on $network from $me",
			"alias slap { /me slaps $1 with a trout | /say Sorry $1- }",
		].join("\n");

		const res = translateMircScript(src, "my-aliases");

		expect(res.stats.aliasCount).toBe(2);
		expect(res.aliases.greet).toBe("/say Hello $1 in {{channel}} on {{network}} from {{me}}");
		expect(res.aliases.slap).toEqual({
			commands: ["/me slaps $1 with a trout", "/say Sorry $*"],
		});
	});

	it("translates mIRC menu popups with nested submenus and separators", () => {
		const src = [
			"menu nicklist,query {",
			"  Whois:/whois $$1",
			"  -",
			"  Moderation",
			"  .Kick:/kick # $nick Behave",
			"  .Op & Voice:/mode # +o $nick | /mode # +v $nick",
			"}",
		].join("\n");

		const res = translateMircScript(src, "mod-popups");

		expect(res.popups.length).toBe(6); // 3 top-level items * 2 scopes
		const nicklistWhois = res.popups.find((p) => p.scope === "nicklist" && p.label === "Whois");
		expect(nicklistWhois?.command).toBe("/whois {{nick}}");

		const nicklistSep = res.popups.find(
			(p) => p.scope === "nicklist" && p.type === "separator"
		);
		expect(nicklistSep).toBeTruthy();

		const modSub = res.popups.find(
			(p) => p.scope === "nicklist" && p.type === "submenu" && p.label === "Moderation"
		);
		expect(modSub?.items?.length).toBe(2);
		expect(modSub?.items?.[0].command).toBe("/kick {{channel}} {{nick}} Behave");
		expect(modSub?.items?.[1].commands).toEqual([
			"/mode {{channel}} +o {{nick}}",
			"/mode {{channel}} +v {{nick}}",
		]);
	});

	it("translates remote events (TEXT, JOIN, NOTICE, ACTION) and suggests least-privilege permissions", () => {
		const src = [
			"on *:TEXT:*!ping*:#test:{",
			"  if ($nick != $me) msg $chan Pong $nick!",
			"  inc %pings",
			"}",
			"on *:JOIN:#welcome:{",
			"  notice $nick Welcome to $chan!",
			"}",
			"on *:ACTION:*waves*:#test:{",
			"  me waves back at $nick",
			"}",
		].join("\n");

		const res = translateMircScript(src, "bot-remotes");

		expect(res.stats.remoteEventCount).toBe(3);
		expect(res.scriptCode).toContain('lounge.on("TEXT"');
		expect(res.scriptCode).toContain('lounge.on("JOIN"');
		expect(res.scriptCode).toContain('lounge.on("ACTION"');
		expect(res.scriptCode).toContain("lounge.irc.say(ev.network, ev.channel");
		expect(res.scriptCode).toContain("lounge.irc.notice(ev.network, ev.nick");
		expect(res.scriptCode).toContain("lounge.irc.action(ev.network, ev.channel");
		expect(res.scriptCode).toContain('lounge.vars.set("pings"');
		expect(res.suggestedPermissions).toContain("irc:send");
		expect(res.suggestedPermissions).toContain("storage");
	});

	it("warns transparently on unsupported mIRC commands and events", () => {
		const src = [
			"on *:TEXT:*:#chan:{",
			"  /dll evil.dll Run",
			"  /sockopen s example.com 80",
			"  echo safe log $nick",
			"}",
			"on *:START:{",
			"  echo started",
			"}",
		].join("\n");

		const res = translateMircScript(src, "unsafe-mirc");

		expect(res.warnings.length).toBeGreaterThanOrEqual(3);
		expect(res.warnings.some((w) => w.includes("/dll"))).toBe(true);
		expect(res.warnings.some((w) => w.includes("/sockopen"))).toBe(true);
		expect(res.warnings.some((w) => w.includes("START"))).toBe(true);
		expect(res.scriptCode).toContain("// Unsupported mIRC command: /dll evil.dll Run");
		expect(res.scriptCode).toContain("lounge.log.info(");
	});
});
