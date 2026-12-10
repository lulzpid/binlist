import { expect, test } from "vitest";
import { UsageError } from "../src/errors";
import { luhn, normalizeDigits } from "../src/pan";

test("strips spaces and dashes", () => {
  expect(normalizeDigits("4571 73-00 0000 0000")).toBe("4571730000000000");
});

test("keeps leading zeros", () => {
  expect(normalizeDigits("002102")).toBe("002102");
});

test("rejects letters, short and long input", () => {
  expect(() => normalizeDigits("45717x")).toThrow(UsageError);
  expect(() => normalizeDigits("4571")).toThrow(UsageError);
  expect(() => normalizeDigits("1".repeat(20))).toThrow(UsageError);
});

test("luhn accepts a valid number and rejects a changed check digit", () => {
  expect(luhn("4242424242424242")).toBe(true);
  expect(luhn("4242424242424241")).toBe(false);
  expect(luhn("378282246310005")).toBe(true);
});
