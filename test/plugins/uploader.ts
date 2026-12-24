import fs from "fs";
import os from "os";
import path from "path";
import type {Request, Response} from "express";
import type {Socket} from "socket.io";
import Uploader from "../../server/plugins/uploader";

describe("Uploader file type detection", function () {
	let tempDir: string;

	beforeAll(function () {
		tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "thelounge-uploader-"));
	});

	afterAll(function () {
		fs.rmSync(tempDir, {recursive: true, force: true});
	});

	it("detects binary image content and UTF-8 text", async function () {
		const imagePath = path.join(tempDir, "image.png");
		const textPath = path.join(tempDir, "text.txt");
		fs.copyFileSync(path.resolve("client/public/img/logo-grey-bg-120x120px.png"), imagePath);
		fs.writeFileSync(textPath, "hello upload\n");

		expect(await Uploader.getFileType(imagePath)).toBe("image/png");
		expect(await Uploader.getFileType(textPath)).toBe("text/plain");
	});

	it("keeps one pending upload token per socket and clears it on disconnect", function () {
		const handlers = new Map<string, (...args: unknown[]) => void>();
		const emitted: Array<{event: string; args: unknown[]}> = [];
		const socket = {
			on(event: string, callback: (...args: unknown[]) => void) {
				handlers.set(event, callback);
				return this;
			},
			emit(event: string, ...args: unknown[]) {
				emitted.push({event, args});
				return true;
			},
		} as unknown as Socket;

		new Uploader(socket);

		const attemptUpload = (token: string) => {
			const response = {
				statusCode: 0,
				body: undefined as {error: string} | undefined,
				status(statusCode: number) {
					this.statusCode = statusCode;
					return this;
				},
				json(body: {error: string}) {
					this.body = body;
					return this;
				},
			};

			Uploader.routeUploadFile(
				{
					params: {token},
					headers: {"content-type": "application/json"},
				} as unknown as Request,
				response as unknown as Response
			);

			return response.body?.error;
		};

		const auth = handlers.get("upload:auth");
		expect(auth).toBeDefined();
		auth!();
		const firstToken = emitted.at(-1)?.args[0] as string;
		auth!();
		const secondToken = emitted.at(-1)?.args[0] as string;

		expect(attemptUpload(firstToken)).toBe("Invalid upload token");
		expect(attemptUpload(secondToken)).toBe("Unsupported Content Type");

		handlers.get("disconnect")!();
		expect(attemptUpload(secondToken)).toBe("Invalid upload token");
	});
});
