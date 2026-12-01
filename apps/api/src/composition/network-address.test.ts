import type { NetworkInterfaceInfo } from "node:os";
import { describe, expect, it } from "vitest";
import { externalIPv4Among } from "./network-address";

const address = (overrides: Partial<NetworkInterfaceInfo>): NetworkInterfaceInfo =>
  ({
    address: "192.168.1.20",
    netmask: "255.255.255.0",
    family: "IPv4",
    mac: "00:00:00:00:00:00",
    internal: false,
    cidr: "192.168.1.20/24",
    ...overrides,
  }) as NetworkInterfaceInfo;

describe("externalIPv4Among", () => {
  it("finds the first external IPv4 address across the interfaces", () => {
    expect(
      externalIPv4Among({
        lo0: [address({ address: "127.0.0.1", internal: true })],
        en0: [address({ address: "fe80::1", family: "IPv6" }), address({ address: "192.168.1.20" })],
        en1: [address({ address: "10.0.0.5" })],
      }),
    ).toBe("192.168.1.20");
  });

  it("skips interfaces the machine lists without addresses", () => {
    expect(externalIPv4Among({ utun0: undefined, en0: [address({ address: "10.0.0.5" })] })).toBe("10.0.0.5");
  });

  it("finds nothing on a machine with only loopback and IPv6", () => {
    expect(
      externalIPv4Among({
        lo0: [address({ address: "127.0.0.1", internal: true })],
        en0: [address({ address: "fe80::1", family: "IPv6" })],
      }),
    ).toBeUndefined();
  });
});
