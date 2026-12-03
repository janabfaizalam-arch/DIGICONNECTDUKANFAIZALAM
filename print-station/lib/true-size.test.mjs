import { describe, expect, it } from "vitest";

import { imagePrintScript, isTrueSizeJob, lpArgs } from "./printer.mjs";

/**
 * An ID card printed at ~76% because the A4 sheet was shrunk into the
 * printer's 1-inch margins. True-size jobs now cover the whole sheet.
 */
describe("ID card sheets print at real size", () => {
  const id = { copies: 1, paper_size: "A4", color_mode: "mono", service_type: "id_copy" };
  const photo = { copies: 1, paper_size: "A4", color_mode: "color", service_type: "document" };

  it("knows which jobs are true size", () => {
    expect(isTrueSizeJob(id)).toBe(true);
    expect(isTrueSizeJob(photo)).toBe(false);
    expect(isTrueSizeJob({})).toBe(false);
  });

  it("draws an ID sheet over the whole page, not inside the margins", () => {
    const script = imagePrintScript({ filePath: "C:\\\\x.png", printerName: "HP", job: id });
    expect(script).toContain("$e.PageBounds");
    expect(script).toContain("HardMarginX");
    expect(script).not.toContain("$e.MarginBounds");
  });

  it("still fits ordinary photos inside the margins", () => {
    const script = imagePrintScript({ filePath: "C:\\\\x.png", printerName: "HP", job: photo });
    expect(script).toContain("$e.MarginBounds");
    expect(script).not.toContain("HardMarginX");
  });

  it("prints true-size sheets pixel-for-pixel on CUPS", () => {
    expect(lpArgs({ filePath: "/x.png", printerName: "P", job: id })).toContain("ppi=300");
    expect(lpArgs({ filePath: "/x.png", printerName: "P", job: photo })).not.toContain("ppi=300");
  });
});
