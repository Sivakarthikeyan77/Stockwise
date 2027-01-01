import { describe, expect, it } from "vitest";
import { getPasswordChecks, isStrongPassword } from "@/lib/password-security";

describe("registration password security", () => {
  it("accepts a password that meets all four requirements", () => {
    expect(isStrongPassword("StockWise!2026Secure")).toBe(true);
    expect(getPasswordChecks("StockWise!2026Secure").every((check) => check.ok)).toBe(true);
  });

  it("rejects short passwords and passwords missing character classes", () => {
    expect(isStrongPassword("Short1!")).toBe(false);
    expect(isStrongPassword("alllowercaseletters123!")).toBe(false);
    expect(isStrongPassword("ALLUPPERCASE123!")).toBe(false);
    expect(isStrongPassword("NoNumbersOrSymbolsHere")).toBe(false);
  });
});
