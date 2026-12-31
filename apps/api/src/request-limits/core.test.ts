import { describe, expect, it } from "vitest";
import { callerAddress } from "./core";

const header = "lovekeep-caller-address";
const source = { kind: "header", name: header } as const;
const socketAddress = "10.0.0.7";

describe("callerAddress", () => {
  it.each(["203.0.113.1", "2001:db8::1", "::ffff:203.0.113.1"])("is the one address in the configured header: %s", (address) => {
    expect(callerAddress({ source, headers: { [header]: address }, addressWithoutHeader: socketAddress })).toBe(address);
    expect(callerAddress({ source, headers: { [header]: [address] }, addressWithoutHeader: socketAddress })).toBe(address);
  });

  it.each([
    { name: "is absent", value: undefined },
    { name: "is empty", value: "" },
    { name: "is repeated", value: ["203.0.113.1", "203.0.113.2"] },
    { name: "repeats one address", value: ["203.0.113.1", "203.0.113.1"] },
    { name: "holds a list", value: "203.0.113.1, 203.0.113.2" },
    { name: "holds words", value: "not-an-address" },
    { name: "holds an address with a port", value: "203.0.113.1:443" },
    { name: "holds a range", value: "203.0.113.0/24" },
    { name: "holds an address with a zone of the caller's choosing", value: "fe80::1%anything" },
  ])("is the socket's address when the configured header $name", ({ value }) => {
    expect(callerAddress({ source, headers: { [header]: value }, addressWithoutHeader: socketAddress })).toBe(socketAddress);
  });

  it("is the socket's address when the configured header is absent, whatever X-Forwarded-For says", () => {
    expect(callerAddress({ source, headers: { "x-forwarded-for": "203.0.113.1" }, addressWithoutHeader: socketAddress })).toBe(socketAddress);
  });

  it("is the socket's address when no header is configured, whatever the headers say", () => {
    const headers = { [header]: "203.0.113.1", "x-forwarded-for": "203.0.113.2" };

    expect(callerAddress({ source: { kind: "socket" }, headers, addressWithoutHeader: socketAddress })).toBe(socketAddress);
  });
});
