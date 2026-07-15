import assert from "node:assert/strict";
import test from "node:test";

import { isBlockedAddress, safeFetch, validateRemoteUrl } from "../security/safeRemoteUrl.mjs";

test("blocks private, loopback and documentation addresses", () => {
  for (const address of ["127.0.0.1", "10.0.0.1", "172.20.1.2", "192.168.1.1", "169.254.169.254", "203.0.113.1", "::1", "fd00::1", "fe80::1", "2001:db8::1"]) {
    assert.equal(isBlockedAddress(address), true, address);
  }
  assert.equal(isBlockedAddress("8.8.8.8"), false);
  assert.equal(isBlockedAddress("2606:4700:4700::1111"), false);
});

test("rejects non-HTTPS public providers", async () => {
  await assert.rejects(
    validateRemoteUrl("http://api.example.com/v1", {
      lookup: async () => [{ address: "8.8.8.8", family: 4 }],
    }),
    /HTTPS/,
  );
});

test("rejects DNS names resolving to private addresses", async () => {
  await assert.rejects(
    validateRemoteUrl("https://provider.example/v1", {
      lookup: async () => [{ address: "192.168.10.5", family: 4 }],
    }),
    /内网或保留地址/,
  );
});

test("allows a public HTTPS provider", async () => {
  const url = await validateRemoteUrl("https://provider.example/v1#secret", {
    lookup: async () => [{ address: "1.1.1.1", family: 4 }],
  });
  assert.equal(url.toString(), "https://provider.example/v1");
});

test("allows an explicitly configured private provider", async () => {
  const url = await validateRemoteUrl("http://ollama.internal:11434/v1", {
    allowedPrivateHosts: new Set(["ollama.internal"]),
  });
  assert.equal(url.toString(), "http://ollama.internal:11434/v1");
});

test("rejects redirects to another origin before forwarding credentials", async () => {
  const headers = new Headers({ location: "https://other.example/v1" });
  await assert.rejects(
    safeFetch(
      "https://provider.example/v1",
      { headers: { Authorization: "Bearer secret" } },
      {
        lookup: async () => [{ address: "1.1.1.1", family: 4 }],
        fetchImpl: async () => ({ status: 302, headers }),
      },
    ),
    /跨站重定向/,
  );
});
