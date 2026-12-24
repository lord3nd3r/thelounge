import fs from "fs";
import os from "os";
import path from "path";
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
});
