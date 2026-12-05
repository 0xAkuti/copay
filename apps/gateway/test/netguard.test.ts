import { describe, expect, it } from "vitest";
import { isPublicAddress, publicFetch } from "../src/netguard.ts";

describe("upstream requests only reach public addresses", () => {
  it("classifies addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.24.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "0.0.0.0"]) expect(isPublicAddress(ip), ip).toBe(false);
    for (const ip of ["1.1.1.1", "46.38.237.219", "2606:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
  });

  it("refuses loopback and private targets, including by name", async () => {
    await expect(publicFetch("http://127.0.0.1:9/")).rejects.toThrow(/not a public address/);
    await expect(publicFetch("http://[::1]:9/")).rejects.toThrow(/not a public address/);
    await expect(publicFetch("http://localhost:9/")).rejects.toThrow();
    await expect(publicFetch("file:///etc/passwd")).rejects.toThrow(/unsupported protocol/);
  });
});
