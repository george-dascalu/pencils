import { test } from "node:test";
import assert from "node:assert/strict";
import { keepsWork, hasUnsentWork } from "../public/unsent-work.js";

test("a reload for a new release waits while a module reports work kept in memory", () => {
  assert.equal(hasUnsentWork(), false);
  let drafts = 0;
  keepsWork(() => drafts > 0);
  assert.equal(hasUnsentWork(), false);
  drafts = 1;
  assert.equal(hasUnsentWork(), true);
  drafts = 0;
  assert.equal(hasUnsentWork(), false);
  // A check that fails must hold the reload back, not let it through.
  const broken = () => { throw new Error("gone"); };
  keepsWork(broken);
  assert.equal(hasUnsentWork(), true);
});
