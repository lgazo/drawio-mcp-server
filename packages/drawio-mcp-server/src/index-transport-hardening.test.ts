import { deriveAllowedHosts } from "./index.js";

describe("deriveAllowedHosts", () => {
  test("default loopback host with port", () => {
    expect(deriveAllowedHosts("127.0.0.1", 3000)).toEqual([
      "localhost",
      "localhost:3000",
      "127.0.0.1",
      "127.0.0.1:3000",
      "[::1]",
      "[::1]:3000",
    ]);
  });

  test("undefined host still allows loopback names", () => {
    expect(deriveAllowedHosts(undefined, 4000)).toEqual([
      "localhost",
      "localhost:4000",
      "127.0.0.1",
      "127.0.0.1:4000",
      "[::1]",
      "[::1]:4000",
    ]);
  });

  test("explicit LAN host adds its forms", () => {
    expect(deriveAllowedHosts("192.168.1.5", 3000)).toContain("192.168.1.5");
    expect(deriveAllowedHosts("192.168.1.5", 3000)).toContain(
      "192.168.1.5:3000",
    );
  });

  test("IPv6 host is bracketed", () => {
    expect(deriveAllowedHosts("::1", 3000)).toContain("[::1]:3000");
  });

  test("wildcard host adds no extra entries", () => {
    const hosts = deriveAllowedHosts("0.0.0.0", 3000);
    expect(hosts).not.toContain("0.0.0.0");
    expect(hosts).not.toContain("0.0.0.0:3000");
  });

  test("port 0 emits bare forms only", () => {
    const hosts = deriveAllowedHosts("127.0.0.1", 0);
    expect(hosts).toEqual(["localhost", "127.0.0.1", "[::1]"]);
  });

  test("allowed hosts add their bare and port forms", () => {
    const hosts = deriveAllowedHosts("127.0.0.1", 3000, ["myserver.lan"]);
    expect(hosts).toContain("myserver.lan");
    expect(hosts).toContain("myserver.lan:3000");
  });

  test("allowed hosts work with a wildcard bind", () => {
    const hosts = deriveAllowedHosts("0.0.0.0", 3000, ["myserver.lan"]);
    expect(hosts).toContain("myserver.lan:3000");
    expect(hosts).not.toContain("0.0.0.0");
  });

  test("allowed hosts emit bare forms only at port 0", () => {
    const hosts = deriveAllowedHosts("127.0.0.1", 0, ["myserver.lan"]);
    expect(hosts).toContain("myserver.lan");
    expect(hosts).not.toContain("myserver.lan:0");
  });

  test("multiple allowed hosts keep order", () => {
    const hosts = deriveAllowedHosts(
      "127.0.0.1",
      3000,
      ["myserver.lan", "other.example.com"],
    );
    expect(hosts).toEqual([
      "localhost",
      "localhost:3000",
      "127.0.0.1",
      "127.0.0.1:3000",
      "[::1]",
      "[::1]:3000",
      "myserver.lan",
      "myserver.lan:3000",
      "other.example.com",
      "other.example.com:3000",
    ]);
  });

  test("undefined allowed hosts behave as before", () => {
    expect(deriveAllowedHosts("127.0.0.1", 3000, undefined)).toEqual(
      deriveAllowedHosts("127.0.0.1", 3000),
    );
  });
});
