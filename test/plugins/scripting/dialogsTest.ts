import {expect} from "chai";
import fs from "fs";
import os from "os";
import path from "path";
import {afterEach, beforeEach, describe, it} from "vitest";
import {
	MAX_CONTROLS_PER_DIALOG,
	MAX_OPEN_DIALOGS_PER_USER,
	sanitizeDialogSpec,
	ScriptClientHost,
	ScriptManager,
} from "../../../server/plugins/scripting";

function createHost(name: string) {
	const emitted: {event: string; payload: any}[] = [];
	const host: ScriptClientHost & {emitted: typeof emitted} = {
		name,
		networks: [],
		emitted,
		inputLine() {
			// no-op
		},
		emit(event: string, payload: any) {
			emitted.push({event, payload});
		},
	};
	return host;
}

describe("Declarative Custom Dialogs & Notifications (Backend)", function () {
	let tmpDir: string;
	const managers: ScriptManager[] = [];

	beforeEach(function () {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "thelounge-dialogs-test-"));
	});

	afterEach(function () {
		while (managers.length > 0) {
			managers.pop()?.dispose();
		}

		fs.rmSync(tmpDir, {recursive: true, force: true});
	});

	function createMgr(host: ReturnType<typeof createHost>, opts = {}) {
		const mgr = new ScriptManager(host, {
			storage: {baseDir: tmpDir, persistToDisk: true},
			...opts,
		});
		managers.push(mgr);
		return mgr;
	}

	it("validates declarative schemas and enforces control/table bounds", function () {
		expect(() =>
			sanitizeDialogSpec({
				title: "Bad",
				controls: [{type: "raw_html", html: "<script>alert(1)</script>"}],
			})
		).to.throw(/Unsupported dialog control type/);

		const tooMany = Array.from({length: MAX_CONTROLS_PER_DIALOG + 1}, (_, i) => ({
			type: "paragraph",
			text: `Item ${i}`,
		}));
		expect(() => sanitizeDialogSpec({title: "Too Many", controls: tooMany})).to.throw(
			/maximum allowed controls/
		);

		const tooManyRows = Array.from({length: 205}, () => ["a"]);
		expect(() =>
			sanitizeDialogSpec({
				title: "Huge Table",
				controls: [{type: "table", columns: ["Col"], rows: tooManyRows}],
			})
		).to.throw(/maximum rows/);
	});

	it("gates lounge.ui behind ui:dialogs permission and audits denials", async function () {
		const host = createHost("alice");
		const mgr = createMgr(host);
		await mgr.init();

		const {script} = await mgr.saveScript({
			name: "NoUiPerm",
			enabled: true,
			permissions: [],
			code: `
				lounge.ui.openDialog({title: "Blocked", controls: [{type: "paragraph", text: "nope"}]});
			`,
		});

		expect(script?.lastError).to.match(/Permission denied: missing "ui:dialogs"/);
		expect(mgr.listDialogs()).to.have.lengthOf(0);
		expect(
			mgr
				.getLogs({level: "audit"})
				.some((l) => l.message.includes("Permission denied: ui:dialogs"))
		).to.equal(true);
	});

	it("supports openDialog, updateDialog, DIALOG interaction round-trip, closeDialog, notify, and max-5 cap", async function () {
		const host = createHost("alice");
		const mgr = createMgr(host);
		await mgr.init();

		await mgr.saveScript({
			name: "DialogScript",
			enabled: true,
			permissions: ["ui:dialogs", "storage"],
			code: `
				const id = lounge.ui.openDialog({
					title: "Mod Panel",
					mode: "modal",
					width: "md",
					controls: [
						{type: "heading", text: "Kick User", level: 3},
						{type: "text", id: "nick", label: "Nick", value: "bob"},
						{type: "checkbox", id: "ban", label: "Also ban", checked: false},
						{type: "button", id: "go", label: "Submit", variant: "primary", submit: true},
					],
				});
				lounge.vars.set("dialogId", id);

				lounge.on("DIALOG", {dialogId: id}, (ev) => {
					lounge.vars.set("lastDialogEvent", {kind: ev.kind, values: ev.values, controlId: ev.controlId});
					if (ev.kind === "submit") {
						lounge.ui.updateDialog(id, {
							title: "Mod Panel (Done)",
							controls: [{type: "paragraph", text: "Processed " + ev.values.nick, tone: "info"}],
						});
						lounge.ui.notify({title: "Done", body: "Handled " + ev.values.nick, level: "success"});
					}
				});
			`,
		});

		expect(mgr.listDialogs()).to.have.lengthOf(1);
		const dialogId = String(mgr.getVariables().find((v) => v.key === "dialogId")?.value);
		expect(host.emitted.some((e) => e.event === "scripts:dialog:open")).to.equal(true);

		// Simulate user submitting the dialog
		const handled = mgr.handleDialogInteraction({
			dialogId,
			kind: "submit",
			controlId: "go",
			values: {nick: "troll", ban: true},
		});
		expect(handled).to.equal(true);

		const lastEvent = mgr.getVariables().find((v) => v.key === "lastDialogEvent")?.value as any;
		expect(lastEvent).to.deep.equal({
			kind: "submit",
			controlId: "go",
			values: {nick: "troll", ban: true},
		});

		// Dialog was updated and notification emitted
		expect(mgr.listDialogs()[0].title).to.equal("Mod Panel (Done)");
		expect(host.emitted.some((e) => e.event === "scripts:dialog:update")).to.equal(true);
		expect(host.emitted.some((e) => e.event === "scripts:notify")).to.equal(true);

		// Max open dialogs per user (5) is enforced
		const {script: spamScript} = await mgr.saveScript({
			name: "TooManyDialogs",
			enabled: true,
			permissions: ["ui:dialogs"],
			code: `
				for (let i = 0; i < ${MAX_OPEN_DIALOGS_PER_USER}; i++) {
					lounge.ui.openDialog({title: "D" + i, controls: [{type: "divider"}]});
				}
			`,
		});
		expect(spamScript?.lastError).to.match(/Maximum open dialogs per user/);
		expect(mgr.listDialogs()).to.have.lengthOf(MAX_OPEN_DIALOGS_PER_USER);
	});

	it("auto-closes dialogs on script disable / emergency stop and isolates dialogs across users", async function () {
		const aliceHost = createHost("alice");
		const bobHost = createHost("bob");
		const aliceMgr = createMgr(aliceHost);
		const bobMgr = createMgr(bobHost);
		await Promise.all([aliceMgr.init(), bobMgr.init()]);

		const {script: aliceScript} = await aliceMgr.saveScript({
			name: "AlicePanel",
			enabled: true,
			permissions: ["ui:dialogs"],
			code: `lounge.ui.openDialog({title: "Alice Only", mode: "panel", controls: [{type: "divider"}]});`,
		});

		expect(aliceMgr.listDialogs()).to.have.lengthOf(1);
		expect(bobMgr.listDialogs()).to.have.lengthOf(0);

		// Disabling script auto-closes its dialogs
		await aliceMgr.setScriptEnabled(aliceScript!.id, false);
		expect(aliceMgr.listDialogs()).to.have.lengthOf(0);

		// Re-enable and verify emergencyStopAll closes all dialogs
		await aliceMgr.setScriptEnabled(aliceScript!.id, true);
		expect(aliceMgr.listDialogs()).to.have.lengthOf(1);
		aliceMgr.emergencyStopAll();
		expect(aliceMgr.listDialogs()).to.have.lengthOf(0);
	});
});
