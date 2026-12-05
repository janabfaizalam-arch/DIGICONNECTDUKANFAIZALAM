import { describe, expect, it } from "vitest";

import { caAmount, caStatementsOf, paise, splitByShares } from "./ca-format";
import { defaultProjection, emptyActual } from "./engine";
import type { BalanceSheetInput } from "./schema";

/**
 * The figures of a reference file a CA's office prepared for a small service
 * centre (FY 2025-26), under a made-up name and address. The statements must
 * come out to the same totals as that file.
 */
const reference: BalanceSheetInput = {
  businessName: "Example Seva Kendra",
  ownerName: "Ramesh Kumar",
  constitution: "proprietorship",
  natureOfBusiness: null,
  pan: null,
  gstin: null,
  udyamNumber: null,
  address: "12 Station Road",
  city: "Jhansi",
  state: "Uttar Pradesh",
  pincode: "284001",
  mobile: null,
  email: null,
  bankName: "Indian Bank",
  loanPurpose: null,
  loanAmount: null,
  signatory: { firmName: "Example & Co.", name: "A. Accountant", membershipNo: "123456", designation: "Proprietor" },
  baseYear: 2025,
  hasActual: true,
  actual: {
    ...emptyActual(),
    sales: 2658500,
    openingStock: 37000,
    purchases: 1975926,
    closingStock: 103524,
    salaries: 48000,
    adminExpenses: 8000 + 9370 + 2300 + 2648 + 3558,
    otherExpenses: 8347,
    interest: 1256,
    depreciation: 28125,
    openingCapital: 147206,
    drawings: 300000,
    fixedAssets: 159375,
    debtors: 447667,
    cashAndBank: 86453,
    termLoan: 96750,
    ccLoan: 171958,
    creditors: 43611,
  },
  projection: {
    ...defaultProjection(),
    years: 2,
    year1Sales: 2800000,
    newFixedAssets: 50000,
    existingLoanRepaymentPerYear: 30000,
    existingCcLimit: 180000,
    drawingsPerYear: 350000,
    drawingsGrowthPct: 8.6,
  },
  status: "draft",
};

describe("CA format", () => {
  const ca = caStatementsOf(reference);
  const [actual, estimated, projected] = ca.years;

  it("prints one set per year: actual, estimated, then projected", () => {
    expect(ca.years.map((y) => y.kind)).toEqual(["actual", "estimated", "projected"]);
    expect(actual.balanceSheetTitle).toBe("BALANCE SHEET AS AT 31ST MARCH, 2026");
    expect(actual.tradingTitle).toBe("TRADING AND PROFIT AND LOSS ACCOUNT FOR THE YEAR ENDED ON 31ST MARCH, 2026");
    expect(estimated.balanceSheetTitle).toBe("ESTIMATED BALANCE SHEET AS AT 31ST MARCH, 2027");
    expect(projected.tradingTitle).toBe("PROJECTED TRADING AND PROFIT AND LOSS ACCOUNT FOR THE YEAR ENDED ON 31ST MARCH, 2028");
  });

  it("matches the reference file's actual year to the rupee", () => {
    expect(actual.trading.total).toBe(paise(2762024));
    expect(actual.trading.left.find((l) => l.text === "To Gross Profit")?.amount).toBe(paise(749098));
    expect(actual.profitAndLoss.total).toBe(paise(749098));
    expect(actual.profitAndLoss.left.find((l) => l.text === "To Net Profit")?.amount).toBe(paise(637494));
    expect(actual.capitalAccount.total).toBe(paise(784700));
    expect(actual.capitalAccount.left.find((l) => l.text === "To Closing Balance")?.amount).toBe(paise(484700));
    expect(actual.balanceSheet.total).toBe(paise(797019));
    expect(actual.difference).toBe(0);
    expect(actual.fixedAssets.total).toMatchObject({ opening: paise(187500), additions: 0, depreciation: paise(28125), closing: paise(159375) });
  });

  it("shows the bank's loans under the bank's name", () => {
    const texts = actual.balanceSheet.left.map((l) => l.text);
    expect(texts).toContain("INDIAN BANK");
    expect(actual.balanceSheet.left.find((l) => l.text === "BANK CC")?.amount).toBe(paise(171958));
    expect(actual.balanceSheet.left.find((l) => l.text === "BANK TERM LOAN")?.amount).toBe(paise(96750));
  });

  it("calculates the later years the way the reference does", () => {
    // CC at its full limit, the term loan down by one instalment a year.
    expect(estimated.balanceSheet.left.find((l) => l.text === "BANK CC")?.amount).toBe(paise(180000));
    expect(estimated.balanceSheet.left.find((l) => l.text === "BANK TERM LOAN")?.amount).toBe(paise(66750));
    expect(projected.balanceSheet.left.find((l) => l.text === "BANK TERM LOAN")?.amount).toBe(paise(36750));
    // Depreciation at 15% WDV on the opening value plus additions.
    expect(estimated.fixedAssets.total).toMatchObject({ opening: paise(159375), additions: paise(50000), depreciation: paise(31406.25), closing: paise(177968.75) });
    expect(projected.fixedAssets.total.opening).toBe(paise(177968.75));
    // Opening capital is last year's closing capital.
    expect(estimated.capitalAccount.right[0].amount).toBe(paise(484700));
    expect(estimated.capitalAccount.left.find((l) => l.text === "To Drawings")?.amount).toBe(paise(350000));
  });

  it("adds up on every page of every year, to the paisa", () => {
    const sum = (lines: { amount?: number }[]) => lines.reduce((t, l) => t + (l.amount ?? 0), 0);
    for (const year of ca.years) {
      for (const account of [year.trading, year.profitAndLoss, year.capitalAccount, year.balanceSheet]) {
        expect(sum(account.left), year.balanceSheetTitle).toBe(account.total);
        expect(sum(account.right), year.balanceSheetTitle).toBe(account.total);
      }
      const fa = year.fixedAssets.total;
      expect(fa.opening + fa.additions - fa.depreciation).toBe(fa.closing);
      // Schedule A's closing balance is what the balance sheet shows.
      expect(year.balanceSheet.left.find((l) => l.text === '(As per Schedule "A")')?.amount).toBe(
        year.capitalAccount.left.find((l) => l.text === "To Closing Balance")?.amount,
      );
    }
  });

  it("splits a total into heads that add back exactly", () => {
    const parts = splitByShares(2587601, [["a", 1], ["b", 1], ["c", 1]]);
    expect(parts.reduce((t, [, v]) => t + v, 0)).toBe(2587601);
  });

  it("prints amounts the way the CA's spreadsheet does", () => {
    expect(caAmount(paise(2658500))).toBe("2,658,500.00");
    expect(caAmount(paise(177969.55))).toBe("177,969.55");
    expect(caAmount(0)).toBe("0.00");
  });
});
