// @vitest-environment jsdom
import {shallowMount} from "@vue/test-utils";
import {expect, it} from "vitest";
import Whois from "../../../client/components/MessageTypes/whois.vue";
import type {ClientNetwork} from "../../../client/js/types";

function renderWhois(fields: Record<string, any>) {
	return shallowMount(Whois, {
		props: {
			network: {} as ClientNetwork,
			message: {
				id: 1,
				time: new Date(),
				users: [],
				whois: {nick: "alice", ident: "ident", hostname: "cloak.example", ...fields},
			},
		},
	});
}

it.each(["192.0.2.1", "2001:db8::1"])(
	"shows a server-supplied WHOIS IP without an actual hostname (%s)",
	(ip) => {
		const wrapper = renderWhois({actual_ip: ip});
		expect(wrapper.get(".whois a").text()).toBe(ip);
		expect(wrapper.text()).not.toContain("Actual host mask:");
	}
);

it("omits the IP row when WHOIS supplies only an actual host mask", () => {
	const wrapper = renderWhois({actual_username: "user", actual_hostname: "host.example"});
	expect(wrapper.text()).toContain("Actual host mask:");
	expect(wrapper.text()).not.toContain("IP address:");
	expect(wrapper.find(".whois a").exists()).toBe(false);
});

it("renders multiple IP addresses from actual_ips with URI-encoded links", () => {
	const wrapper = renderWhois({
		actual_ip: "203.0.113.5",
		actual_ips: ["203.0.113.5", "2001:db8::cafe"],
	});
	const links = wrapper.findAll(".whois a");
	expect(links).toHaveLength(2);
	expect(links[0].text()).toBe("203.0.113.5");
	expect(links[0].attributes("href")).toBe("https://ipinfo.io/203.0.113.5");
	expect(links[1].text()).toBe("2001:db8::cafe");
	expect(links[1].attributes("href")).toBe("https://ipinfo.io/2001%3Adb8%3A%3Acafe");
});
