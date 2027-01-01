import { describe, expect, it } from "vitest";
import { allowedPaths, ROLE_HOME, ROLE_LABEL } from "@/lib/portals";

describe("StockWise portal access matrix", () => {
  it("keeps owner access comprehensive", () => {
    const paths = allowedPaths("owner");
    expect(paths).toContain("/settings");
    expect(paths).toContain("/reports");
    expect(paths).toContain("/sales");
    expect(paths).toContain("/portal");
  });

  it("keeps manager away from owner-only reports and settings", () => {
    const paths = allowedPaths("manager");
    expect(paths).toContain("/purchases");
    expect(paths).toContain("/pos");
    expect(paths).not.toContain("/reports");
    expect(paths).not.toContain("/settings");
    expect(paths).not.toContain("/sales");
  });

  it("limits restocking employees to receiving and inventory workflows", () => {
    const paths = allowedPaths("restocking_employee");
    expect(paths).toContain("/purchases");
    expect(paths).toContain("/ai");
    expect(paths).not.toContain("/pos");
    expect(paths).not.toContain("/sales");
    expect(paths).not.toContain("/settings");
  });

  it("limits billing employees to checkout and their bill history", () => {
    const paths = allowedPaths("billing_employee");
    expect(paths).toEqual(["/portal", "/pos", "/sales"]);
    expect(paths).not.toContain("/purchases");
    expect(paths).not.toContain("/reports");
    expect(paths).not.toContain("/settings");
  });

  it("provides a landing route and label for every role", () => {
    for (const role of ["owner", "manager", "restocking_employee", "billing_employee"] as const) {
      expect(allowedPaths(role)).toContain(ROLE_HOME[role]);
      expect(ROLE_LABEL[role].length).toBeGreaterThan(0);
    }
  });
});
