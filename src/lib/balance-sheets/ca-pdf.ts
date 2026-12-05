import "server-only";

import PDFDocument from "pdfkit";

import { caAmount, caStatementsOf, type CaAccount, type CaLine, type CaStatements, type CaYear } from "@/lib/balance-sheets/ca-format";
import type { BalanceSheetRecord } from "@/lib/balance-sheets/store";

/**
 * The statements as a chartered accountant's office prints them for a small
 * business's loan file, three pages a year:
 *
 *   1. Balance Sheet, Liabilities on the left and Assets on the right;
 *   2. Trading and Profit and Loss Account, "To" on the left, "By" on the right;
 *   3. Schedule "A" (capital account) and Schedule "B" (fixed assets).
 *
 * Portrait, Helvetica, black rules in one outer frame, totals boxed, and the
 * "On the Basis of Information Provided" block for the CA beside the
 * business's own signature — the layout a bank officer is used to reading.
 */

const MARGIN = 40;
const FONT = "Helvetica";
const BOLD = "Helvetica-Bold";
const INK = "#000000";
const SIZE = 8;
const LINE = 11.5;

type Doc = PDFKit.PDFDocument;

function pdfBuffer(doc: Doc) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}

const frameLeft = MARGIN;
const frameWidth = (doc: Doc) => doc.page.width - MARGIN * 2;

/** Four columns: particulars | Rs. P. | particulars | Rs. P. */
function columns(doc: Doc) {
  const width = frameWidth(doc);
  const amount = width * 0.17;
  const label = width / 2 - amount;
  const x0 = frameLeft;
  return { width, label, amount, x: [x0, x0 + label, x0 + label + amount, x0 + label * 2 + amount, x0 + width] };
}

function hline(doc: Doc, x1: number, x2: number, y: number, weight = 0.8) {
  doc.lineWidth(weight).strokeColor(INK).moveTo(x1, y).lineTo(x2, y).stroke();
}

function vline(doc: Doc, x: number, y1: number, y2: number, weight = 0.8) {
  doc.lineWidth(weight).strokeColor(INK).moveTo(x, y1).lineTo(x, y2).stroke();
}

function header(doc: Doc, ca: CaStatements, title: string | null) {
  const width = frameWidth(doc);
  let y = MARGIN + 6;
  doc.fillColor(INK).font(BOLD).fontSize(13).text(ca.businessName.toUpperCase(), frameLeft, y, { width, align: "center", underline: true });
  y = doc.y + 1;
  if (ca.address && title) {
    doc.font(BOLD).fontSize(6.5).text(ca.address.toUpperCase(), frameLeft, y, { width, align: "center", underline: true });
    y = doc.y + 1;
  }
  if (title) {
    doc.font(BOLD).fontSize(title.length > 70 ? 7 : 9).text(title, frameLeft, y, { width, align: "center", underline: true });
    y = doc.y;
  }
  return y + 10;
}

function headingRow(doc: Doc, y: number, labels: [string, string, string, string]) {
  const c = columns(doc);
  hline(doc, c.x[0], c.x[4], y);
  hline(doc, c.x[0], c.x[4], y + 15);
  [1, 2, 3].forEach((i) => vline(doc, c.x[i], y, y + 15));
  doc.font(BOLD).fontSize(SIZE);
  labels.forEach((label, i) => {
    const isAmount = i % 2 === 1;
    doc.text(label, c.x[i] + 3, y + 4, { width: c.x[i + 1] - c.x[i] - 6, align: isAmount ? "right" : "center", characterSpacing: isAmount ? 0 : 1.5 });
  });
  return y + 15 + 6;
}

/** One side of an account; returns where it ended. */
function drawSide(doc: Doc, lines: CaLine[], labelX: number, labelWidth: number, amountX: number, amountWidth: number, top: number) {
  let y = top;
  for (const line of lines) {
    const heading = line.style === "heading";
    doc.font(heading ? BOLD : FONT).fontSize(SIZE).fillColor(INK);
    const height = Math.max(LINE, doc.heightOfString(line.text, { width: labelWidth - 6 }) + 3.5);
    doc.text(line.text, labelX + 3, y + 2, { width: labelWidth - 6, underline: heading });
    if (line.amount !== undefined) {
      doc.font(FONT).fontSize(SIZE).text(caAmount(line.amount), amountX, y + height - LINE + 2, { width: amountWidth - 4, align: "right" });
    }
    y += height;
  }
  return y;
}

/** The body of a two-sided account, ruled down the middle and between label and amount. */
function accountBody(doc: Doc, account: Pick<CaAccount, "left" | "right">, top: number) {
  const c = columns(doc);
  const leftEnd = drawSide(doc, account.left, c.x[0], c.label, c.x[1], c.amount, top);
  const rightEnd = drawSide(doc, account.right, c.x[2], c.label, c.x[3], c.amount, top);
  return Math.max(leftEnd, rightEnd);
}

function totalRow(doc: Doc, y: number, total: number) {
  const c = columns(doc);
  const top = y + 8;
  doc.font(BOLD).fontSize(SIZE).fillColor(INK);
  doc.text("TOTAL RUPEES", c.x[0] + 3, top + 4, { width: c.label - 6, align: "center" });
  doc.text("TOTAL RUPEES", c.x[2] + 3, top + 4, { width: c.label - 6, align: "center" });
  for (const x of [c.x[1], c.x[3]]) {
    doc.lineWidth(0.8).rect(x + 2, top, c.amount - 4, 15).stroke();
    doc.text(caAmount(total), x, top + 4, { width: c.amount - 6, align: "right" });
  }
  return top + 15 + 6;
}

function signatures(doc: Doc, ca: CaStatements, top: number, withCa = true) {
  const width = frameWidth(doc);
  const leftWidth = width * 0.5;
  const s = ca.signatory;
  let y = top + 10;
  doc.font(BOLD).fontSize(SIZE + 0.5).fillColor(INK);
  if (withCa) {
    const caLines = ["On the Basis of Information Provided"];
    if (s.firmName) caLines.push(`For ${s.firmName.toUpperCase()}`, "Chartered Accountants,");
    caLines.forEach((line) => {
      doc.text(line, frameLeft, y, { width: leftWidth - 20, align: "right" });
      y += LINE;
    });
  }
  doc.text(ca.businessName.toUpperCase(), frameLeft + leftWidth, top + 10, { width: width - leftWidth - 4, align: "right" });
  doc.text(ca.signatoryTitle, frameLeft + leftWidth, top + 70, { width: width - leftWidth - 4, align: "right" });

  let end = top + 70 + LINE;
  if (withCa) {
    y = top + 100;
    const signLines = [s.name ? `(${s.name.toUpperCase()})` : "", s.name ? (s.designation || "Proprietor").toUpperCase() : "", s.membershipNo ? `M.No.${s.membershipNo}` : ""].filter(Boolean);
    signLines.forEach((line) => {
      doc.text(line, frameLeft, y, { width: leftWidth * 0.75, align: "center" });
      y += LINE;
    });
    end = Math.max(end, y);
  }
  return end + 10;
}

function frame(doc: Doc, bottom: number) {
  doc.lineWidth(0.8).strokeColor(INK).rect(frameLeft, MARGIN, frameWidth(doc), bottom - MARGIN).stroke();
}

function balanceSheetPage(doc: Doc, ca: CaStatements, year: CaYear) {
  let y = header(doc, ca, year.balanceSheetTitle);
  y = headingRow(doc, y, ["LIABILITIES", "Rs.  P.", "ASSETS", "Rs.  P."]);
  const bodyTop = y - 6;
  const end = accountBody(doc, year.balanceSheet, y);
  const c = columns(doc);
  const totalsEnd = totalRow(doc, end, year.balanceSheet.total);
  [1, 2, 3].forEach((i) => vline(doc, c.x[i], bodyTop, totalsEnd));
  hline(doc, c.x[0], c.x[4], totalsEnd);
  if (year.difference !== 0) {
    doc.font(BOLD).fontSize(SIZE).fillColor("#b00000").text(
      `Note: Liabilities and Assets differ by Rs. ${caAmount(Math.abs(year.difference))}. Correct the figures before this is final.`,
      frameLeft + 4,
      totalsEnd + 4,
      { width: frameWidth(doc) - 8 },
    );
    doc.fillColor(INK);
  }
  frame(doc, signatures(doc, ca, totalsEnd + (year.difference ? 14 : 0)));
}

function tradingPage(doc: Doc, ca: CaStatements, year: CaYear) {
  let y = header(doc, ca, year.tradingTitle);
  y = headingRow(doc, y, ["PARTICULARS", "Rs.  P.", "PARTICULARS", "Rs.  P."]);
  const bodyTop = y - 6;
  const c = columns(doc);
  let end = accountBody(doc, year.trading, y);
  end = totalRow(doc, end, year.trading.total);
  end = accountBody(doc, year.profitAndLoss, end + 2);
  const totalsEnd = totalRow(doc, end, year.profitAndLoss.total);
  [1, 2, 3].forEach((i) => vline(doc, c.x[i], bodyTop, totalsEnd));
  hline(doc, c.x[0], c.x[4], totalsEnd);
  frame(doc, signatures(doc, ca, totalsEnd));
}

function scheduleTitle(doc: Doc, y: number, left: string, right: string) {
  const width = frameWidth(doc);
  doc.font(BOLD).fontSize(SIZE + 0.5).fillColor(INK);
  doc.text(left, frameLeft + 3, y, { width: width / 2, underline: true });
  doc.text(right, frameLeft + width / 2, y, { width: width / 2 - 4, align: "right", underline: true });
  return y + 18;
}

function schedulesPage(doc: Doc, ca: CaStatements, year: CaYear) {
  const c = columns(doc);
  let y = header(doc, ca, null);
  hline(doc, c.x[0], c.x[4], y - 4);

  // Schedule "A": the capital account.
  y = scheduleTitle(doc, y, 'SCHEDULE "A"', year.capitalTitle);
  y = headingRow(doc, y, ["PARTICULARS", "Rs.  P.", "PARTICULARS", "Rs.  P."]);
  let end = accountBody(doc, year.capitalAccount, y);
  end = totalRow(doc, end, year.capitalAccount.total);
  hline(doc, c.x[0], c.x[4], end + 6);

  // Schedule "B": fixed assets, five columns.
  y = scheduleTitle(doc, end + 18, 'SCHEDULE "B"', "FIXED ASSETS");
  const width = frameWidth(doc);
  const first = width * 0.28;
  const rest = (width - first) / 4;
  const xs = [frameLeft, frameLeft + first, frameLeft + first + rest, frameLeft + first + rest * 2, frameLeft + first + rest * 3, frameLeft + width];
  hline(doc, xs[0], xs[5], y);
  hline(doc, xs[0], xs[5], y + 15);
  doc.font(BOLD).fontSize(SIZE);
  ["PARTICULARS", "OP.BALANCE", "ADDITIONS", "DEPRECIATION", "CLO.BALANCE"].forEach((label, i) => {
    doc.text(label, xs[i] + 3, y + 4, { width: xs[i + 1] - xs[i] - 6, align: i === 0 ? "center" : "right" });
  });
  y += 24;
  const cells = (row: CaYear["fixedAssets"]["total"]) => [row.particulars, caAmount(row.opening), caAmount(row.additions), caAmount(row.depreciation), caAmount(row.closing)];
  for (const row of year.fixedAssets.rows) {
    doc.font(FONT).fontSize(SIZE);
    cells(row).forEach((value, i) => doc.text(value, xs[i] + 3, y, { width: xs[i + 1] - xs[i] - 6, align: i === 0 ? "left" : "right" }));
    y += LINE + 4;
  }
  y += 4;
  doc.font(BOLD).fontSize(SIZE);
  cells(year.fixedAssets.total).forEach((value, i) => {
    if (i > 0) doc.lineWidth(0.8).rect(xs[i] + 2, y - 4, xs[i + 1] - xs[i] - 4, 15).stroke();
    doc.text(value, xs[i] + 3, y, { width: xs[i + 1] - xs[i] - 6, align: "right" === "right" && i === 0 ? "center" : "right" });
  });
  y += 20;
  hline(doc, xs[0], xs[5], y);

  frame(doc, signatures(doc, ca, y, false));
}

function watermark(doc: Doc) {
  const range = doc.bufferedPageRange();
  for (let index = range.start; index < range.start + range.count; index += 1) {
    doc.switchToPage(index);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.save();
    doc.rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] });
    doc.font(BOLD).fontSize(110).fillColor("#000000").fillOpacity(0.06).text("DRAFT", 0, doc.page.height / 2 - 55, { width: doc.page.width, align: "center" });
    doc.restore();
    doc.fillOpacity(1);
    doc.page.margins.bottom = bottom;
  }
}

/** The CA-format statements for one balance sheet record. */
export async function renderCaFormatPdf(record: BalanceSheetRecord) {
  const ca = caStatementsOf(record);
  const doc = new PDFDocument({
    size: "A4",
    margin: MARGIN,
    bufferPages: true,
    info: { Title: `${record.businessName} - Balance Sheet`, Author: "DigiConnect Dukan" },
  });

  ca.years.forEach((year, index) => {
    if (index > 0) doc.addPage();
    balanceSheetPage(doc, ca, year);
    doc.addPage();
    tradingPage(doc, ca, year);
    doc.addPage();
    schedulesPage(doc, ca, year);
  });

  if (record.status === "draft") watermark(doc);
  return pdfBuffer(doc);
}
