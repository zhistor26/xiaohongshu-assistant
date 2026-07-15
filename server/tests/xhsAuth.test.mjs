import assert from "node:assert/strict";
import test from "node:test";

import { sanitizeXhsOutput } from "../xhs/authManager.mjs";

test("redacts Xiaohongshu cookies and tokens from login output", () => {
  const sanitized = sanitizeXhsOutput("a1=secret web_session: token xsec_token='hidden' Cookie: private=value\nready");
  assert.doesNotMatch(sanitized, /secret|token xsec|hidden|private=value/);
  assert.match(sanitized, /\[redacted\]/);
  assert.match(sanitized, /ready/);
});
