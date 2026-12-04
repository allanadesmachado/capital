import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAmount } from "../src/lib/parse";

test("valores em reais no texto", () => {
  assert.equal(parseAmount("gastei r$ 32 no almoco"), 32);
  assert.equal(parseAmount("recebi r$ 1.500 de um cliente"), 1500);
  assert.equal(parseAmount("gastei 85 reais no mercado"), 85);
  assert.equal(parseAmount("paguei 89,90 de academia"), 89.9);
  assert.equal(parseAmount("recebi 1,5 mil"), 1500);
  assert.equal(parseAmount("recebi r$ 12.345,67"), 12345.67);
  assert.equal(parseAmount("almocei"), null);
});
