import { describe, expect, it } from "vitest";

import {
  SERVICE_SHEET_HEADERS,
  applicationSourceLabel,
  findApplicationRow,
  parseSpreadsheetId,
  serviceSheetConfig,
  serviceSheetRow,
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
      "Application ID": app.id,
      Source: "Online",
      Date: "13/12/2026",
      Naam: "Janab",
      Mobile: "7007595931",
      "Mata ka naam": "Amina",
      "Gaon / Mohalla": "Orai",
      Pincode: "285123",
      City: "Atra Kalan BO",
      State: "UTTAR PRADESH",
      "Fee (₹)": "199",
      Payment: "Failed",
      Status: "Payment failed",
      "Work ID": "W-20261213-7A4923",
    });
  });

  it("labels offline entries by who made them", () => {
    expect(applicationSourceLabel({ submitted_by_role: "admin", source: "walk_in" })).toBe("Offline (Office)");
    expect(applicationSourceLabel({ agency_partner_id: "ap-1", submitted_by_role: "agency_partner" })).toBe("Offline (DC Partner)");
    expect(applicationSourceLabel({ submitted_by_role: "agent", agent_id: "ag-1" })).toBe("Offline (Agent)");
  });
});

describe("findApplicationRow", () => {
  it("finds only the system's own rows, never hand-typed ones", () => {
    const columnA = [["Application ID"], ["app-1"], [""], ["Offline entry"], ["app-2"]];
    expect(findApplicationRow(columnA, "app-2")).toBe(5);
    expect(findApplicationRow(columnA, "app-3")).toBeNull();
  });
});
