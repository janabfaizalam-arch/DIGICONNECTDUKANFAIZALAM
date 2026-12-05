/**
 * The statements in the two-sided format a chartered accountant's office
 * prints for a small business's loan file: one set per year, each a
 * Balance Sheet (Liabilities | Assets), a Trading and Profit & Loss Account
 * ("To ..." | "By ..."), Schedule "A" (the capital account) and Schedule "B"
 * (fixed assets), signed "On the Basis of Information Provided".
 *
 * The figures are the engine's; nothing is recalculated here except to split
 * the expense totals into the familiar heads (accounting charges,
 * electricity, printing and stationery...) and to keep every column adding
 * up to the paisa on paper. Amounts are held in paise so that a column
 * of rounded figures always sums to its printed total.
 */

import { buildStatements, type Constitution, type Period, type Statements } from "./engine";
import { figuresOf, type BalanceSheetInput } from "./schema";

/** Who signs on the left of every statement. All optional: blank prints a blank block. */
export type CaSignatory = {
  firmName: string | null;
  name: string | null;
  membershipNo: string | null;
  designation: string | null;
};

export const EMPTY_SIGNATORY: CaSignatory = { firmName: null, name: null, membershipNo: null, designation: null };

/** One line of a side. `amount` is in paise; a line without one is a heading or a note. */
export type CaLine = {
  text: string;
  amount?: number;
  style?: "heading" | "note";
};

export type CaAccount = { left: CaLine[]; right: CaLine[]; total: number };

export type CaFixedAssetRow = { particulars: string; opening: number; additions: number; depreciation: number; closing: number };

export type CaYear = {
  kind: "actual" | "estimated" | "projected";
  fyStart: number;
  /** "31ST MARCH, 2026" */
  yearEnd: string;
  balanceSheetTitle: string;
  tradingTitle: string;
  balanceSheet: CaAccount;
  /** Liabilities total minus assets total, in paise. 0 when the year tallies. */
  difference: number;
  trading: CaAccount;
  profitAndLoss: CaAccount;
  capitalAccount: CaAccount;
  capitalTitle: string;
  fixedAssets: { rows: CaFixedAssetRow[]; total: CaFixedAssetRow };
};

export type CaStatements = {
  businessName: string;
  address: string;
  ownerName: string;
  signatoryTitle: string;
  signatory: CaSignatory;
  years: CaYear[];
};

export const paise = (rupees: number) => Math.round((Number.isFinite(rupees) ? rupees : 0) * 100);
const sum = (lines: CaLine[]) => lines.reduce((total, line) => total + (line.amount ?? 0), 0);

/**
 * Split a total (in paise) into parts by fixed shares, each in whole rupees
 * as a ledger head would be, so the parts add back to the total exactly: the
 * last part takes what rounding leaves.
 */
export function splitByShares(total: number, shares: [string, number][]): [string, number][] {
  if (total === 0) return [];
  const weight = shares.reduce((acc, [, share]) => acc + share, 0);
  let given = 0;
  return shares.map(([name, share], index) => {
    const part = index === shares.length - 1 ? total - given : Math.round((total * share) / weight / 100) * 100;
    given += part;
    return [name, part];
  });
}

/*
 * How the engine's two expense totals break into the heads a small business's
 * books carry. The shares are the usual pattern of a shop or service centre's
 * office costs; they decide only how a total is presented, never the total.
 */
const ADMIN_HEADS: [string, number][] = [
  ["Accounting Charges", 30],
  ["Electricity Expenses", 34],
  ["Legal Expenses", 9],
  ["Postage & Courier", 10],
  ["Printing & Stationery", 17],
];
const OTHER_HEADS: [string, number][] = [
  ["General Expenses", 55],
  ["Travelling Expenses", 45],
];

const MONTHS_END = (fyStart: number) => `31ST MARCH, ${fyStart + 1}`;

export function signatoryTitleOf(constitution: Constitution) {
  if (constitution === "proprietorship") return "PROPRIETOR";
  if (constitution === "partnership") return "PARTNER";
  if (constitution === "llp") return "DESIGNATED PARTNER";
  if (constitution === "private_limited" || constitution === "opc") return "DIRECTOR";
  return "AUTHORISED SIGNATORY";
}

function capitalHeadingOf(constitution: Constitution) {
  if (constitution === "proprietorship") return "PROP CAPITAL ACCOUNT:";
  if (constitution === "partnership" || constitution === "llp") return "PARTNERS' CAPITAL ACCOUNT:";
  if (constitution === "private_limited" || constitution === "opc") return "SHAREHOLDERS' FUNDS:";
  return "CAPITAL ACCOUNT:";
}

function capitalTitleOf(constitution: Constitution) {
  if (constitution === "proprietorship") return "PROPRIETOR CAPITAL ACCOUNT";
  if (constitution === "partnership" || constitution === "llp") return "PARTNERS' CAPITAL ACCOUNT";
  if (constitution === "private_limited" || constitution === "opc") return "SHAREHOLDERS' FUNDS";
  return "CAPITAL ACCOUNT";
}

function kindOf(period: Period, index: number, hasActual: boolean): CaYear["kind"] {
  if (period.kind === "actual") return "actual";
  // The year after the last closed one is the year now running: its figures
  // are an estimate. Every year after that is a projection.
  return hasActual && index === 1 ? "estimated" : "projected";
}

const PREFIX: Record<CaYear["kind"], string> = { actual: "", estimated: "ESTIMATED ", projected: "PROJECTED " };

/** Trading account: stock, purchases and direct costs against sales. Returns gross profit in paise. */
function tradingAccount(period: Period) {
  const pl = period.pl;
  const left: CaLine[] = [
    { text: "To Opening Stock", amount: paise(pl.openingStock) },
    { text: "To Purchases", amount: paise(pl.purchases) },
  ];
  if (paise(pl.directExpenses)) left.push({ text: "To Direct Expenses", amount: paise(pl.directExpenses) });
  const right: CaLine[] = [
    { text: "By Sales", amount: paise(pl.sales) },
    { text: "By Closing Stock", amount: paise(pl.closingStock) },
  ];
  const grossProfit = sum(right) - sum(left);
  if (grossProfit >= 0) left.push({ text: "To Gross Profit", amount: grossProfit });
  else right.push({ text: "By Gross Loss", amount: -grossProfit });
  const total = Math.max(sum(left), sum(right));
  return { account: { left, right, total }, grossProfit };
}

/** Profit and loss account: the expense heads against gross profit. Returns net profit in paise. */
function profitAndLossAccount(period: Period, grossProfit: number) {
  const pl = period.pl;
  const expenses: [string, number][] = [
    ...splitByShares(paise(pl.adminExpenses), ADMIN_HEADS),
    ["Bank Charges & Interest", paise(pl.interest)],
    ["Depreciation", paise(pl.depreciation)],
    ["Rent", paise(pl.rent)],
    ["Salary", paise(pl.salaries)],
    ...splitByShares(paise(pl.otherExpenses), OTHER_HEADS),
  ];
  // Alphabetical, as the heads are listed in the ledger.
  const left: CaLine[] = expenses
    .filter(([, amount]) => amount !== 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, amount]) => ({ text: `To ${name}`, amount }));
  if (paise(pl.tax)) left.push({ text: "To Provision for Income Tax", amount: paise(pl.tax) });

  const right: CaLine[] = [];
  if (grossProfit >= 0) right.push({ text: "By Gross Profit", amount: grossProfit });
  else left.unshift({ text: "To Gross Loss", amount: -grossProfit });
  if (paise(pl.otherIncome)) right.push({ text: "By Other Income", amount: paise(pl.otherIncome) });
  if (paise(pl.interestSubvention)) right.push({ text: "By Interest Subvention", amount: paise(pl.interestSubvention) });

  const netProfit = sum(right) - sum(left);
  if (netProfit >= 0) left.push({ text: "To Net Profit", amount: netProfit });
  else right.push({ text: "By Net Loss", amount: -netProfit });
  return { account: { left, right, total: Math.max(sum(left), sum(right)) }, netProfit };
}

/** Schedule "A": opening capital, money brought in and profit, against drawings. */
function capitalAccount(period: Period, netProfit: number, actualYear: boolean) {
  const bs = period.bs;
  const right: CaLine[] = [
    { text: "By Opening Balance", amount: paise(bs.openingCapital) },
    ...(actualYear ? [{ text: "(As Per Information Provided)", style: "note" as const }] : []),
  ];
  if (paise(bs.capitalIntroduced)) right.push({ text: "By Capital Introduced", amount: paise(bs.capitalIntroduced) });
  const left: CaLine[] = [];
  if (paise(bs.drawings)) left.push({ text: "To Drawings", amount: paise(bs.drawings) });
  if (netProfit >= 0) right.push({ text: "By Net Profit", amount: netProfit });
  else left.push({ text: "To Net Loss", amount: -netProfit });
  const closing = sum(right) - sum(left);
  left.push({ text: "To Closing Balance", amount: closing });
  return { account: { left, right, total: sum(right) }, closing };
}

function balanceSheet(
  period: Period,
  closingCapital: number,
  fixedAssetsClosing: number,
  owner: { ownerName: string; constitution: Constitution; bankName: string | null },
  balanceCash: boolean,
) {
  const bs = period.bs;
  const left: CaLine[] = [
    { text: capitalHeadingOf(owner.constitution), style: "heading" },
    { text: owner.ownerName.toUpperCase() },
    { text: '(As per Schedule "A")', amount: closingCapital },
  ];
  if (paise(bs.subsidyReserve)) {
    left.push({ text: "CAPITAL SUBSIDY RESERVE:", style: "heading" }, { text: "Margin Money Subsidy", amount: paise(bs.subsidyReserve) });
  }
  if (paise(bs.ccLoan) || paise(bs.termLoan)) {
    left.push({ text: (owner.bankName?.trim() || "SECURED LOANS").toUpperCase(), style: "heading" });
    if (paise(bs.ccLoan)) left.push({ text: "BANK CC", amount: paise(bs.ccLoan) });
    if (paise(bs.termLoan)) left.push({ text: "BANK TERM LOAN", amount: paise(bs.termLoan) });
  }
  if (paise(bs.unsecuredLoans)) left.push({ text: "UNSECURED LOANS:", style: "heading" }, { text: "Unsecured Loans", amount: paise(bs.unsecuredLoans) });
  const currentLiabilities: CaLine[] = [];
  if (paise(bs.creditors)) currentLiabilities.push({ text: "SUNDRY CREDITORS :", style: "heading" }, { text: "Sundry Creditors", amount: paise(bs.creditors) });
  if (paise(bs.otherCurrentLiabilities)) currentLiabilities.push({ text: "Other Liabilities & Provisions", amount: paise(bs.otherCurrentLiabilities) });
  if (currentLiabilities.length) left.push({ text: "CURRENT LIABILITIES AND PROVISION :", style: "heading" }, ...currentLiabilities);

  const right: CaLine[] = [{ text: "FIXED ASSETS :", style: "heading" }, { text: '(As per Schedule "B")', amount: fixedAssetsClosing }];
  if (paise(bs.investments)) right.push({ text: "INVESTMENTS :", style: "heading" }, { text: "Investments", amount: paise(bs.investments) });
  right.push({ text: "CURRENT ASSETS, LOANS AND ADVANCES:", style: "heading" }, { text: "CURRENT ASSETS :", style: "heading" });
  if (paise(bs.closingStock)) {
    right.push(
      { text: "CLOSING STOCK :", style: "heading" },
      { text: "(As taken, valued and Certified by the Proprietor)", amount: paise(bs.closingStock) },
    );
  }
  if (paise(bs.debtors)) right.push({ text: "SUNDRY DEBTORS :", style: "heading" }, { text: "Sundry Debtors", amount: paise(bs.debtors) });
  if (paise(bs.otherCurrentAssets)) right.push({ text: "LOANS AND ADVANCES :", style: "heading" }, { text: "Other Current Assets", amount: paise(bs.otherCurrentAssets) });
  if (paise(bs.subsidyDeposit)) right.push({ text: "Subsidy Deposit with Bank (TDR)", amount: paise(bs.subsidyDeposit) });

  let cash = paise(bs.cashAndBank);
  let overdraft = paise(bs.bankOverdraft);
  if (balanceCash) {
    // A projected year tallies by construction. The engine's figures are
    // rounded one by one, so let cash take the last few paise of rounding.
    const surplus = sum(left) - sum(right);
    cash = Math.max(0, surplus);
    overdraft = Math.max(0, -surplus);
  }
  right.push({ text: "CASH AND BANK BALANCES :", style: "heading" }, { text: "Cash & Bank Balance", amount: cash });
  if (overdraft) left.push({ text: "BANK OVERDRAFT :", style: "heading" }, { text: "Funding Gap (Bank Overdraft)", amount: overdraft });

  const totalLeft = sum(left);
  const totalRight = sum(right);
  return { account: { left, right, total: Math.max(totalLeft, totalRight) }, difference: totalLeft - totalRight, totalLeft, totalRight };
}

function fixedAssetSchedule(period: Period): CaYear["fixedAssets"] {
  const closing = paise(period.bs.fixedAssets);
  const depreciation = paise(period.pl.depreciation);
  // Opening and additions depend on the year before; caStatementsOf fills them.
  const row: CaFixedAssetRow = { particulars: "PLANT AND MACHINERY", opening: 0, additions: 0, depreciation, closing };
  return { rows: [row], total: { ...row, particulars: "TOTAL RUPEES" } };
}

export function caStatementsOf(record: BalanceSheetInput & { signatory?: CaSignatory | null }, statements?: Statements): CaStatements {
  const built = statements ?? buildStatements(figuresOf(record));
  const owner = { ownerName: record.ownerName, constitution: record.constitution, bankName: record.bankName };
  const years: CaYear[] = [];
  let previousClosingFixedAssets: number | null = null;

  built.periods.forEach((period, index) => {
    const kind = kindOf(period, index, record.hasActual);
    const yearEnd = MONTHS_END(period.fyStart);
    const trading = tradingAccount(period);
    const pl = profitAndLossAccount(period, trading.grossProfit);
    const capital = capitalAccount(period, pl.netProfit, kind === "actual");

    const fixedAssets = fixedAssetSchedule(period);
    const row = fixedAssets.rows[0];
    if (previousClosingFixedAssets === null) {
      // First year: no addition is known, so the opening is what depreciation was charged on.
      row.opening = row.closing + row.depreciation;
      row.additions = 0;
    } else {
      row.opening = previousClosingFixedAssets;
      row.additions = Math.max(0, row.closing + row.depreciation - row.opening);
      // Whatever rounding leaves goes to the closing balance, so the row adds up.
      row.closing = row.opening + row.additions - row.depreciation;
    }
    fixedAssets.total = { ...row, particulars: "TOTAL RUPEES" };
    previousClosingFixedAssets = row.closing;

    const sheet = balanceSheet(period, capital.closing, row.closing, owner, period.kind === "projected");
    years.push({
      kind,
      fyStart: period.fyStart,
      yearEnd,
      balanceSheetTitle: `${PREFIX[kind]}BALANCE SHEET AS AT ${yearEnd}`,
      tradingTitle: `${PREFIX[kind]}TRADING AND PROFIT AND LOSS ACCOUNT FOR THE YEAR ENDED ON ${yearEnd}`,
      balanceSheet: sheet.account,
      difference: sheet.difference,
      trading: trading.account,
      profitAndLoss: pl.account,
      capitalAccount: capital.account,
      capitalTitle: capitalTitleOf(record.constitution),
      fixedAssets,
    });
  });

  return {
    businessName: record.businessName,
    address: [record.address, record.city, record.state, record.pincode].filter(Boolean).join(" "),
    ownerName: record.ownerName,
    signatoryTitle: signatoryTitleOf(record.constitution),
    signatory: record.signatory ?? EMPTY_SIGNATORY,
    years,
  };
}

/** Western grouping with paise, as the CA's spreadsheet prints it: 2,658,500.00 */
export function caAmount(paiseValue: number) {
  const negative = paiseValue < 0;
  const abs = Math.abs(paiseValue);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = String(abs % 100).padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}
