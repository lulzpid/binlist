import { UsageError } from "./errors";

export const MIN_DIGITS = 5;
export const MAX_DIGITS = 19;

export function normalizeDigits(input: string): string {
  const digits = input.replace(/[\s-]/g, "");
  if (!/^\d+$/.test(digits)) {
    throw new UsageError(`Not a card number or BIN: "${input}"`);
  }
  if (digits.length < MIN_DIGITS || digits.length > MAX_DIGITS) {
    throw new UsageError(`Expected ${MIN_DIGITS} to ${MAX_DIGITS} digits, got ${digits.length}`);
  }
  return digits;
}

export function luhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}
