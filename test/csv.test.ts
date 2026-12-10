import { expect, test } from "vitest";
import { parseCsv } from "../src/csv";

test("parses plain rows without a trailing empty row", () => {
  expect([...parseCsv("a,b\n1,2\n")]).toEqual([["a", "b"], ["1", "2"]]);
});

test("keeps commas, escaped quotes and newlines inside quoted fields", () => {
  const rows = [...parseCsv("x,\"BDO UNIBANK, INC.\",y\n\"say \"\"hi\"\"\",\"two\nlines\",z")];
  expect(rows).toEqual([["x", "BDO UNIBANK, INC.", "y"], ["say \"hi\"", "two\nlines", "z"]]);
});

test("handles CRLF and empty fields", () => {
  expect([...parseCsv("a,,c\r\n,,\r\n")]).toEqual([["a", "", "c"], ["", "", ""]]);
});

test("keeps a trailing empty field at end of input", () => {
  expect([...parseCsv("a,")]).toEqual([["a", ""]]);
});

test("rejects an unterminated quote", () => {
  expect(() => [...parseCsv("a,\"b\n")]).toThrow(/unterminated/);
});

test("rejects text after a closing quote", () => {
  expect(() => [...parseCsv("\"a\"b,c")]).toThrow(/unexpected character/);
});
