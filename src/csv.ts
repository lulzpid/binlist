const QUOTE = 34;
const COMMA = 44;
const LF = 10;
const CR = 13;

export function* parseCsv(text: string): Generator<string[]> {
  const n = text.length;
  let i = 0;
  let row: string[] = [];
  while (i < n) {
    let field: string;
    if (text.charCodeAt(i) === QUOTE) {
      field = "";
      i++;
      for (;;) {
        const q = text.indexOf("\"", i);
        if (q === -1) throw new Error("CSV: unterminated quoted field");
        field += text.slice(i, q);
        if (text.charCodeAt(q + 1) !== QUOTE) {
          i = q + 1;
          break;
        }
        field += "\"";
        i = q + 2;
      }
    } else {
      let j = i;
      while (j < n) {
        const c = text.charCodeAt(j);
        if (c === COMMA || c === LF || c === CR) break;
        j++;
      }
      field = text.slice(i, j);
      i = j;
    }
    row.push(field);
    if (i < n) {
      const c = text.charCodeAt(i);
      if (c === COMMA) {
        i++;
        if (i < n) continue;
        row.push("");
      } else if (c === CR && text.charCodeAt(i + 1) === LF) {
        i += 2;
      } else if (c === LF || c === CR) {
        i++;
      } else {
        throw new Error(`CSV: unexpected character at offset ${i}`);
      }
    }
    yield row;
    row = [];
  }
}
