import {describe, expect, it} from "vitest";
import {
	expandAlias,
	expandContextVariables,
	expandTemplate,
	parseJsonObject,
} from "../../../server/plugins/inputs/customization";

describe("input customization templates", () => {
	it("parses only bounded JSON objects", () => {
		expect(parseJsonObject('{"hello":"say hi"}')).toEqual({hello: "say hi"});
		expect(parseJsonObject("[]")).toEqual({});
		expect(parseJsonObject("not json")).toEqual({});
	});

	it("substitutes known values and leaves unknown placeholders intact", () => {
		expect(expandTemplate("msg {{nick}} {{missing}}", {nick: "alice"})).toBe(
			"msg alice {{missing}}"
		);
	});

	it("expands user variables from built in context without recursive evaluation", () => {
		expect(
			expandContextVariables(
				{greeting: "Hello {{nick}}", unsafe: "{{greeting}}"},
				{
					nick: "alice",
				}
			)
		).toEqual({nick: "alice", greeting: "Hello alice", unsafe: "{{greeting}}"});
	});

	it("expands alias positional and rest arguments", () => {
		expect(expandAlias("msg {{nick}} $1 ($*)", ["hello", "there"], {nick: "alice"})).toBe(
			"msg alice hello (hello there)"
		);
	});
});
