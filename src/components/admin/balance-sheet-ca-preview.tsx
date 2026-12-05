import { caAmount, type CaAccount, type CaLine, type CaStatements, type CaYear } from "@/lib/balance-sheets/ca-format";
import { cn } from "@/lib/utils";

/**
 * The CA-format statements on screen, from the same data the PDF prints: per
 * year a Balance Sheet, a Trading and P&L Account and Schedules A and B.
 */

function Side({ lines }: { lines: CaLine[] }) {
  return (
    <div className="divide-y divide-transparent">
      {lines.map((line, index) => (
        <div key={index} className="flex items-baseline justify-between gap-3 py-0.5">
          <span
            className={cn(
              line.style === "heading" && "font-bold underline",
              line.style === "note" && "text-[12px] text-ds-text-muted",
            )}
          >
            {line.text}
          </span>
          {line.amount !== undefined ? <span className="shrink-0 tabular-nums">{caAmount(line.amount)}</span> : null}
        </div>
      ))}
    </div>
  );
}

function Account({ account, headings }: { account: CaAccount; headings: [string, string] }) {
  return (
    <div className="grid gap-x-6 sm:grid-cols-2">
      {[account.left, account.right].map((lines, index) => (
        <div key={index} className="flex flex-col">
          <div className="mb-1 flex justify-between border-y border-ds-border py-1 text-[12px] font-bold uppercase tracking-wide">
            <span>{headings[index]}</span>
            <span>Rs. P.</span>
          </div>
          <div className="flex-1">
            <Side lines={lines} />
          </div>
          <div className="mt-2 flex justify-between border-y-2 border-double border-ds-border py-1 font-bold">
            <span>TOTAL RUPEES</span>
            <span className="tabular-nums">{caAmount(account.total)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function Year({ year }: { year: CaYear }) {
  const fa = year.fixedAssets.total;
  return (
    <details className="rounded-ds-xl border border-ds-border bg-ds-surface" open={year.kind === "actual"}>
      <summary className="cursor-pointer px-4 py-3 text-[14px] font-bold text-ds-text-primary">{year.balanceSheetTitle}</summary>
      <div className="space-y-6 border-t border-ds-border px-4 py-4 text-[13px]">
        <Account account={year.balanceSheet} headings={["Liabilities", "Assets"]} />
        {year.difference !== 0 ? (
          <p className="font-semibold text-ds-danger">Liabilities aur assets mein Rs. {caAmount(Math.abs(year.difference))} ka antar hai.</p>
        ) : null}
        <div>
          <h4 className="mb-2 font-bold">{year.tradingTitle}</h4>
          <Account account={year.trading} headings={["Particulars", "Particulars"]} />
          <div className="mt-3">
            <Account account={year.profitAndLoss} headings={["Particulars", "Particulars"]} />
          </div>
        </div>
        <div>
          <h4 className="mb-2 font-bold">Schedule &quot;A&quot; — {year.capitalTitle}</h4>
          <Account account={year.capitalAccount} headings={["Particulars", "Particulars"]} />
        </div>
        <div className="overflow-x-auto touch-pan-y">
          <h4 className="mb-2 font-bold">Schedule &quot;B&quot; — Fixed Assets</h4>
          <table className="w-full min-w-[520px] text-right tabular-nums">
            <thead className="border-y border-ds-border text-[12px] uppercase">
              <tr>
                <th className="py-1 text-left">Particulars</th>
                <th>Op. balance</th>
                <th>Additions</th>
                <th>Depreciation</th>
                <th>Clo. balance</th>
              </tr>
            </thead>
            <tbody>
              {year.fixedAssets.rows.map((row) => (
                <tr key={row.particulars}>
                  <td className="py-1 text-left">{row.particulars}</td>
                  <td>{caAmount(row.opening)}</td>
                  <td>{caAmount(row.additions)}</td>
                  <td>{caAmount(row.depreciation)}</td>
                  <td>{caAmount(row.closing)}</td>
                </tr>
              ))}
              <tr className="border-y-2 border-double border-ds-border font-bold">
                <td className="py-1 text-left">TOTAL RUPEES</td>
                <td>{caAmount(fa.opening)}</td>
                <td>{caAmount(fa.additions)}</td>
                <td>{caAmount(fa.depreciation)}</td>
                <td>{caAmount(fa.closing)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}

export function CaFormatPreview({ statements }: { statements: CaStatements }) {
  return (
    <section className="space-y-3" aria-label="Balance sheet, CA format">
      <h2 className="text-[15px] font-bold text-ds-text-primary">Balance sheet (CA format, jaisa PDF mein chhapega)</h2>
      {statements.years.map((year) => (
        <Year key={year.fyStart} year={year} />
      ))}
    </section>
  );
}
