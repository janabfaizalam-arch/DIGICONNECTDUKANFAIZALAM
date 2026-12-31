/**
 * The engine and PDF against a CM-YUVA DPR a chartered accountant filed: a
 * service unit (tent house on hire), 4.70 lakh = machinery 4.20 + working
 * capital 0.50, 10% own contribution, term loan 3.78 and working capital
 * loan 0.45 at 10%, a four-year loan with the state paying all the interest
 * for four years, and 10% margin money subsidy (0.47) held for the whole
 * projection. The promoter and unit here are made up; the figures are the
 * file's.
 *
 * What the file does, and this pins:
 * - one column a year of the loan: four years, not five;
 * - the term loan in four equal yearly instalments of 0.95 (the last 0.93);
 * - the interest refunded by the state shown as other income, the full
 *   interest paid to the bank kept in the expenditure;
 * - the DSCR on the full bank interest (term loan + working capital), since
 *   the unit pays it all and is reimbursed: (cash accrual + interest) /
 *   (interest + instalment), averaged year by year;
 * - the subsidy on both sides of the balance sheet every year.
 *
 * One known difference: the file prints interest of 0.42 on 3.78 at 10%
 * (that is 11.1%); this engine charges 10% of the opening balance, 0.38.
 */

import { describe, expect, it } from "vitest";

import { loadPdfParse } from "@/lib/balance-sheets/pdf-text";

import { emptyDpr } from "./defaults";
import { buildDpr, type DprInput } from "./engine";
import { renderProjectReportPdf } from "./pdf";
import type { ProjectReportRecord } from "./store";
import { applyTemplate, asBankFormat } from "./templates";

const lakh = (v: number) => Math.round(v / 1000) / 100;

function tentHouse(): DprInput {
  const base: DprInput = {
    ...emptyDpr(new Date("2026-11-08")),
    businessName: "Example Tent House",
    district: "Jhansi",
    scheme: "cmyuva",
    constitution: "proprietorship",
    premises: "owned",
    promoters: [{ ...emptyDpr().promoters[0], name: "Sunita Devi", fatherName: "Ram Prasad" }],
    ownContributionPct: 10,
    workingCapitalOverride: 50000,
    termLoanInterestPct: 10,
    ccInterestPct: 10,
    tenureYears: 4,
    years: 4,
    bankFormat: true,
    moratoriumMonths: 0,
    repaymentFrequency: "yearly",
    repaymentMethod: "equal_principal",
  };
  return asBankFormat(applyTemplate(base, "tent-house", 470000, (i) => buildDpr(i).cost.total));
}

describe("CM-YUVA DPR, as the CA files it", () => {
  const input = tentHouse();
  const report = buildDpr(input);

  it("costs 4.70 = machinery 4.20 + working capital 0.50, financed 0.47 / 3.78 / 0.45", () => {
    expect(report.cost.total).toBe(470000);
    expect(report.cost.lines.map((l) => [l.kind, l.amount])).toEqual([["machinery", 420000]]);
    expect(report.cost.workingCapital).toBe(50000);
    expect(report.means.ownContribution).toBe(47000);
    expect(report.means.termLoan).toBe(378000);
    expect(report.means.ccLimit).toBe(45000);
    expect(report.means.subsidy).toBe(47000);
  });

  it("projects four years and repays the term loan in four yearly instalments", () => {
    expect(report.years).toHaveLength(4);
    const r = report.repayment.slice(0, 4);
    expect(r.map((y) => lakh(y.opening))).toEqual([3.78, 2.83, 1.88, 0.93]);
    expect(r.map((y) => lakh(y.principal))).toEqual([0.95, 0.95, 0.95, 0.93]);
    expect(r[3].closing).toBe(0);
  });

  it("depreciates machinery at 15% WDV: 0.63, 0.54, 0.46, 0.39", () => {
    expect(report.years.map((y) => lakh(y.depreciation))).toEqual([0.63, 0.54, 0.46, 0.39]);
  });

  it("refunds all the interest for four years and keeps the subsidy on both sides", () => {
    for (const y of report.years) {
      expect(y.interestSubvention).toBeCloseTo(y.termLoanInterest + y.ccInterest, 0);
      expect(y.subsidyReserve).toBe(47000);
      expect(y.subsidyDeposit).toBe(47000);
      expect(y.tax).toBe(0);
    }
  });

  it("works the DSCR on the full bank interest, averaged year by year", () => {
    for (const y of report.years) {
      const interest = y.termLoanInterest + y.ccInterest;
      expect(y.dscr).toBeCloseTo((y.cashAccrual + interest) / (interest + y.principalRepaid), 2);
    }
    const mean = report.years.reduce((s, y) => s + (y.dscr ?? 0), 0) / report.years.length;
    expect(report.averageDscr).toBeCloseTo(mean, 2);
  });

  it("reconciles every statement", () => {
    expect(report.errors).toEqual([]);
    expect(Object.values(report.checks).every(Boolean)).toBe(true);
  });

  it("prints the interest subsidy as other income and both subsidy lines on the glance sheet", async () => {
    const record: ProjectReportRecord = {
      id: "00000000-0000-0000-0000-000000000002",
      reference: "DIGI-DPR-00002",
      status: "final",
      input,
      createdAt: "2026-11-08T00:00:00Z",
      updatedAt: "2026-11-08T00:00:00Z",
    };
    const pdf = await renderProjectReportPdf(record);
    const { PDFParse } = await loadPdfParse();
    const parser = new PDFParse({ data: new Uint8Array(pdf) });
    const text = (await parser.getText()).text.replace(/\s+/g, " ");
    await parser.destroy();
    expect(text).toContain("CM-YUVA");
    expect(text).toContain("other income (Subsidy On interest)");
    expect(text).toContain("Government Subsidy on Contribution");
    expect(text).toContain("0.47 LACS (10% on total Project Cost)");
    expect(text).toContain("Government Subsidy on Interest");
    expect(text).not.toContain("Less: Interest Subvention");
    expect(text).not.toContain("Unit Name");
  });
});

/**
 * A second CM-YUVA file: one e-rickshaw, 2.00 lakh = vehicle 1.85 + working
 * capital 0.15, 10% own contribution, term loan 1.67 and working capital loan
 * 0.14 at 10%, repaid over five years. Promoter and unit made up.
 */
describe("CM-YUVA e-rickshaw DPR", () => {
  const base: DprInput = {
    ...emptyDpr(new Date("2026-12-31")),
    businessName: "Example E-Rickshaw Service",
    district: "Jhansi",
    scheme: "cmyuva",
    promoters: [{ ...emptyDpr().promoters[0], name: "Mohan Lal", fatherName: "Shyam Lal" }],
    ownContributionPct: 10,
    workingCapitalOverride: 15000,
    termLoanInterestPct: 10,
    ccInterestPct: 10,
    tenureYears: 5,
    years: 5,
    bankFormat: true,
    moratoriumMonths: 0,
    repaymentFrequency: "yearly",
    repaymentMethod: "equal_principal",
  };
  const report = buildDpr(asBankFormat(applyTemplate(base, "e-rickshaw", 200000, (i) => buildDpr(i).cost.total)));

  it("costs 2.00 = vehicle 1.85 + working capital 0.15, financed 0.20 / 1.67 / 0.14", () => {
    expect(report.cost.total).toBe(200000);
    expect(report.cost.lines.map((l) => l.amount)).toEqual([185000]);
    expect(report.cost.workingCapital).toBe(15000);
    expect(lakh(report.means.ownContribution)).toBe(0.2);
    expect(lakh(report.means.termLoan)).toBe(1.67);
    expect(lakh(report.means.ccLimit)).toBe(0.14);
    expect(lakh(report.means.subsidy)).toBe(0.2);
  });

  it("repays 1.67 in five yearly instalments with interest at 10% and 15% WDV on the vehicle", () => {
    expect(report.years).toHaveLength(5);
    expect(report.repayment.slice(0, 5).map((y) => lakh(y.principal))).toEqual([0.33, 0.33, 0.33, 0.33, 0.35]);
    expect(lakh(report.repayment[0].interest)).toBe(0.17);
    expect(report.years.map((y) => lakh(y.depreciation))).toEqual([0.28, 0.24, 0.2, 0.17, 0.14]);
  });

  it("pays its way and reconciles", () => {
    expect(report.errors).toEqual([]);
    expect(Object.values(report.checks).every(Boolean)).toBe(true);
    expect(report.minimumDscr!).toBeGreaterThanOrEqual(1.2);
  });
});
