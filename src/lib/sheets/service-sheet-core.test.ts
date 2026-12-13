import { describe, expect, it } from "vitest";

import {
  NOTES_COLUMN_INDEX,
  SERVICE_SHEET_HEADERS,
  SYSTEM_ID_COLUMN_INDEX,
  applicationSourceLabel,
  carryOverV1Rows,
  columnLetter,
  findApplicationRow,
  carryOverRows,
  hasCurrentHeaders,
  isOwnLayout,
  sheetPaymentToDb,
  sheetStatusToDb,
  isV1Layout,
  parseSpreadsheetId,
  serviceSheetConfig,
  serviceSheetRow,
  summaryRows,
} from "@/lib/sheets/service-sheet-core";

const SHEET_ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd";

describe("serviceSheetConfig", () => {
  it("accepts a pasted URL or a bare id, and defaults the tab", () => {
    expect(parseSpreadsheetId(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=0`)).toBe(SHEET_ID);
    expect(serviceSheetConfig({ google_sheet_id: SHEET_ID })).toEqual({ spreadsheetId: SHEET_ID, tab: "Applications" });
    expect(serviceSheetConfig({ google_sheet_id: SHEET_ID, google_sheet_tab: "Online" })?.tab).toBe("Online");
  });

  it("is off for services without a sheet", () => {
    expect(serviceSheetConfig(null)).toBeNull();
    expect(serviceSheetConfig({ apply_simple_form: true })).toBeNull();
    expect(serviceSheetConfig({ google_sheet_id: "not a sheet" })).toBeNull();
  });
});

describe("serviceSheetRow", () => {
  const app = {
    id: "7a492369-4556-42af-b12e-7e62dd91feb4",
    work_id: "W-20261213-7A4923",
    status: "payment_failed",
    payment_status: "failed",
    total_amount: 199,
    submitted_by_role: "customer",
    application_source: "customer_self",
    created_at: "2026-12-13T07:32:51.401666+00:00",
    customer_details: { name: "Janab", mobile: "7007595931", address: "Orai", city: "Atra Kalan BO" },
    form_data: { pincode: "285123", state: "UTTAR PRADESH", district: "", "Mata ka naam": "Amina" },
  };

  it("lays the application out under the headers", () => {
    const row = serviceSheetRow(app, new Date("2026-12-13T08:00:00Z"));
    expect(row).toHaveLength(SERVICE_SHEET_HEADERS.length);
    const byHeader = Object.fromEntries(SERVICE_SHEET_HEADERS.map((h, i) => [h, row[i]]));
    expect(byHeader).toMatchObject({
      "Ref No": expect.stringMatching(/^[A-Z]+-261213-7A49$/),
      "System ID": app.id,
      "Team Notes": null,
      Sync: "Failed|Payment failed",
      Source: "Online",
      Date: "13/12/2026",
      Naam: "Janab",
      Mobile: "7007595931",
      "Mata ka naam": "Amina",
      "Gaon / Mohalla": "Orai",
      Pincode: "285123",
      City: "Atra Kalan BO",
      State: "Uttar Pradesh",
      Fee: 199,
      Payment: "Failed",
      Status: "Payment failed",
      "Work ID": "W-20261213-7A4923",
    });
  });

  it("labels offline entries by who made them", () => {
    expect(applicationSourceLabel({ submitted_by_role: "admin", source: "walk_in" })).toBe("Offline (Office)");
    expect(applicationSourceLabel({ agency_partner_id: "ap-1", submitted_by_role: "agency_partner" })).toBe("Online (DC Partner)");
    expect(applicationSourceLabel({ submitted_by_role: "agent", agent_id: "ag-1" })).toBe("Offline (Agent)");
  });
});

describe("findApplicationRow", () => {
  it("finds only the system's own rows, never hand-typed ones", () => {
    const systemIds = [["System ID"], ["app-1"], [""], ["Offline entry"], ["app-2"]];
    expect(findApplicationRow(systemIds, "app-2")).toBe(5);
    expect(findApplicationRow(systemIds, "app-3")).toBeNull();
  });
});

describe("layout", () => {
  it("keeps the notes column for people and the key column last", () => {
    expect(SERVICE_SHEET_HEADERS[NOTES_COLUMN_INDEX]).toBe("Team Notes");
    expect(SYSTEM_ID_COLUMN_INDEX).toBe(SERVICE_SHEET_HEADERS.length - 2);
    expect(SERVICE_SHEET_HEADERS.at(-1)).toBe("Sync");
    expect(SERVICE_SHEET_HEADERS.indexOf("Pincode")).toBe(SERVICE_SHEET_HEADERS.indexOf("Mobile") + 1);
    expect(columnLetter(0)).toBe("A");
    expect(columnLetter(25)).toBe("Z");
    expect(columnLetter(26)).toBe("AA");
  });

  it("tells the new layout from the old one", () => {
    expect(hasCurrentHeaders(SERVICE_SHEET_HEADERS)).toBe(true);
    expect(isV1Layout(["Application ID", "Source", "Date"])).toBe(true);
    expect(isOwnLayout(["Ref No", "Date"])).toBe(true);
    expect(isOwnLayout(["Name", "Phone"])).toBe(false);
    expect(hasCurrentHeaders(["Application ID", "Source"])).toBe(false);
    expect(isV1Layout(SERVICE_SHEET_HEADERS)).toBe(false);
  });

  it("builds summary formulas against the tab", () => {
    const rows = summaryRows("CM KAMAL Yojna");
    expect(rows.length).toBeGreaterThan(5);
    for (const [, formula] of rows) {
      expect(formula.startsWith("=")).toBe(true);
      expect(formula).toContain("'CM KAMAL Yojna'!");
    }
  });
});

describe("carryOverV1Rows", () => {
  it("keeps hand-typed rows and drops the system's own", () => {
    const v1 = [
      ["Application ID", "Source", "Date", "Naam", "Mobile", "Mata ka naam", "Gaon / Mohalla", "Pincode", "City", "District", "State", "Fee (₹)"],
      ["7a492369-4556-42af-b12e-7e62dd91feb4", "Online", "13/12/2026", "Janab"],
      ["", "Offline (Office)", "13/12/2026", "Ramesh", "9000000000", "Sita", "", "", "", "", "", "199"],
      [""],
    ];
    const rows = carryOverV1Rows(v1);
    expect(rows).toHaveLength(1);
    const byHeader = Object.fromEntries(SERVICE_SHEET_HEADERS.map((h, i) => [h, rows[0][i]]));
    expect(byHeader).toMatchObject({ Naam: "Ramesh", Mobile: "9000000000", "Mata ka naam": "Sita", Fee: "199", "System ID": "" });
  });
});

describe("carryOverRows", () => {
  it("keeps Team Notes of system rows by id and moves hand rows", () => {
    const old = [
      ["Ref No", "Naam", "Mobile", "Team Notes", "System ID"],
      ["CKY-1", "Janab", "7007595931", "call back", "7a492369-4556-42af-b12e-7e62dd91feb4"],
      ["", "Rani Sahu", "7881107281", "", ""],
    ];
    const { handRows, notesById } = carryOverRows(old);
    expect(notesById.get("7a492369-4556-42af-b12e-7e62dd91feb4")).toBe("call back");
    expect(handRows).toHaveLength(1);
    expect(handRows[0][SERVICE_SHEET_HEADERS.indexOf("Naam")]).toBe("Rani Sahu");
  });
});

describe("sheet choices back to the system", () => {
  it("maps Status and Payment picked in the sheet", () => {
    expect(sheetStatusToDb("Form jama")).toBe("submitted_to_department");
    expect(sheetStatusToDb("Documents required")).toBe("documents_required");
    expect(sheetStatusToDb("whatever")).toBeNull();
    expect(sheetPaymentToDb("Cash")).toEqual({ status: "paid", cash: true });
    expect(sheetPaymentToDb("Unpaid")).toEqual({ status: "pending", cash: false });
    expect(sheetPaymentToDb("")).toBeNull();
  });
});
