// @vitest-environment jsdom
import {expect, vi} from "vitest";
import io from "socket.io-client";

vi.mock("socket.io-client", () => ({default: vi.fn()}));

describe("socket transports", () => {
	afterEach(() => {
		delete document.body.dataset.transports;
		vi.resetModules();
		vi.clearAllMocks();
	});

	it("defaults to polling and websocket without server settings", async () => {
		await import("../../../client/js/socket");
		expect(io).toHaveBeenCalledWith(
			expect.objectContaining({transports: ["polling", "websocket"]})
		);
	});

	it("uses the configured transports", async () => {
		document.body.dataset.transports = '["websocket"]';
		await import("../../../client/js/socket");
		expect(io).toHaveBeenCalledWith(expect.objectContaining({transports: ["websocket"]}));
	});
});
