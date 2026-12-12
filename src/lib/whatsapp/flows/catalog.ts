/**
 * Built-in service Flows (Phase 5). Each entry is the data an admin installs
 * into `whatsapp_flow_definitions` (POST /api/admin/whatsapp/flows) after the
 * matching Flow JSON (GET /api/admin/whatsapp/flows/<key>/json) is uploaded
 * and published in WhatsApp Manager.
 *
 * What these Flows never ask for: documents, the full PAN or Aadhaar number,
 * bank details or passwords. The team collects documents later through the
 * existing application process, not over a Flow.
 */

import type { FlowConfig, FlowField, LeadFieldMap } from "@/lib/whatsapp/flows/definition";

export type CatalogFlow = {
  key: string;
  name: string;
  serviceSlug: string;
  ctaText: string;
  bodyText: string;
  sessionTtlMinutes: number;
  config: FlowConfig;
  leadFieldMap: LeadFieldMap;
};

const CONSENT_LABEL =
  "Main DigiConnect Dukan ko is seva ke liye meri jaankari use karne aur WhatsApp/call par sampark ki anumati deta hoon.";

const contactFields = (): FlowField[] => [
  { name: "city", type: "text", label: "Shahar / Gaon", required: true, maxLength: 60 },
  { name: "pincode", type: "pincode", label: "Pincode", required: true },
  {
    name: "call_time",
    type: "choice",
    label: "Call ka samay",
    required: true,
    options: [
      { id: "morning", title: "Subah (10-1)" },
      { id: "afternoon", title: "Dopahar (1-4)" },
      { id: "evening", title: "Shaam (4-7)" },
    ],
  },
  { name: "consent", type: "boolean", label: CONSENT_LABEL, required: true, requireTrue: true },
];

export const PAN_CARD_FLOW: CatalogFlow = {
  key: "pan_card_apply",
  name: "PAN Card seva",
  serviceSlug: "pan-card",
  ctaText: "PAN form bharein",
  bodyText: "Naya PAN, sudhaar ya reprint: 2 minute ka form bharein, hamari team aapko call karegi.",
  sessionTtlMinutes: 1440,
  config: {
    firstScreen: "REQUEST",
    screens: [
      {
        id: "REQUEST",
        title: "PAN Card seva",
        intro: "Apni jaankari bharein. PAN ya Aadhaar number yahan na likhein.",
        fields: [
          {
            name: "request_type",
            type: "choice",
            label: "Kya chahiye?",
            required: true,
            options: [
              { id: "new", title: "Naya PAN card" },
              { id: "correction", title: "PAN mein sudhaar" },
              { id: "reprint", title: "PAN reprint" },
            ],
          },
          { name: "full_name", type: "text", label: "Poora naam", required: true, minLength: 2, maxLength: 80 },
          { name: "father_name", type: "text", label: "Pita ka naam", required: true, minLength: 2, maxLength: 80 },
          { name: "dob", type: "date", label: "Janam tithi", required: true },
          { name: "mobile", type: "phone", label: "Mobile number", required: true },
          { name: "email", type: "email", label: "Email (optional)" },
        ],
        next: { field: "request_type", cases: { correction: "CORRECTION" }, default: "ADDRESS" },
      },
      {
        id: "CORRECTION",
        title: "Sudhaar ki jaankari",
        fields: [
          {
            name: "correction_items",
            type: "multi_choice",
            label: "Kya badalna hai?",
            required: true,
            options: [
              { id: "name", title: "Naam" },
              { id: "dob", title: "Janam tithi" },
              { id: "father_name", title: "Pita ka naam" },
              { id: "photo_signature", title: "Photo / signature" },
              { id: "address", title: "Pata" },
              { id: "gender", title: "Gender" },
            ],
          },
          {
            name: "correction_details",
            type: "long_text",
            label: "Sahi jaankari",
            maxLength: 300,
            helperText: "Kya galat hai aur sahi kya hona chahiye. PAN/Aadhaar number na likhein.",
          },
        ],
        next: "ADDRESS",
      },
      {
        id: "ADDRESS",
        title: "Sampark",
        fields: contactFields(),
        submitLabel: "Form jama karein",
      },
    ],
  },
  leadFieldMap: { name: "full_name", service: "=PAN Card", city: "city", pincode: "pincode", email: "email" },
};

export const ITR_FILING_FLOW: CatalogFlow = {
  key: "itr_filing",
  name: "ITR Filing",
  serviceSlug: "itr-filing",
  ctaText: "ITR form bharein",
  bodyText: "ITR filing ke liye 2 minute ka form bharein. Hamari team documents aur fees ki jaankari degi.",
  sessionTtlMinutes: 1440,
  config: {
    firstScreen: "BASICS",
    screens: [
      {
        id: "BASICS",
        title: "ITR Filing",
        intro: "Apni jaankari bharein. PAN number aur documents baad mein team maangegi.",
        fields: [
          { name: "full_name", type: "text", label: "Poora naam", required: true, minLength: 2, maxLength: 80 },
          { name: "mobile", type: "phone", label: "Mobile number", required: true },
          { name: "email", type: "email", label: "Email (optional)" },
          {
            name: "assessment_year",
            type: "choice",
            label: "Kis saal ka ITR?",
            required: true,
            options: [
              { id: "ay_2026_27", title: "AY 2026-27 (FY 2025-26)" },
              { id: "ay_2025_26", title: "AY 2025-26 (FY 2024-25)" },
              { id: "not_sure", title: "Pata nahi" },
            ],
          },
          {
            name: "income_sources",
            type: "multi_choice",
            label: "Aay ke srot",
            required: true,
            options: [
              { id: "salary", title: "Salary / Pension" },
              { id: "business", title: "Business / Profession" },
              { id: "house_property", title: "Ghar ka kiraya" },
              { id: "capital_gains", title: "Share / Mutual fund" },
              { id: "other", title: "Byaj / Anya" },
            ],
          },
        ],
        next: "DETAILS",
      },
      {
        id: "DETAILS",
        title: "Aay ki jaankari",
        fields: [
          {
            name: "has_form16",
            type: "choice",
            label: "Form 16 hai?",
            required: true,
            options: [
              { id: "yes", title: "Haan" },
              { id: "no", title: "Nahi" },
              { id: "not_sure", title: "Pata nahi" },
            ],
          },
          {
            name: "income_range",
            type: "choice",
            label: "Saalana aay",
            required: true,
            options: [
              { id: "below_3l", title: "3 lakh se kam" },
              { id: "3l_7l", title: "3 - 7 lakh" },
              { id: "7l_12l", title: "7 - 12 lakh" },
              { id: "12l_25l", title: "12 - 25 lakh" },
              { id: "above_25l", title: "25 lakh se zyada" },
            ],
          },
          {
            name: "notes",
            type: "long_text",
            label: "Aur kuch batana hai?",
            maxLength: 300,
            helperText: "Jaise notice aaya hai, refund atka hai. PAN/bank details na likhein.",
          },
        ],
        next: "CONTACT",
      },
      {
        id: "CONTACT",
        title: "Sampark",
        fields: contactFields(),
        submitLabel: "Form jama karein",
      },
    ],
  },
  leadFieldMap: { name: "full_name", service: "=ITR Filing", city: "city", pincode: "pincode", email: "email" },
};

export const FLOW_CATALOG: readonly CatalogFlow[] = [PAN_CARD_FLOW, ITR_FILING_FLOW];

export function findCatalogFlow(key: string): CatalogFlow | null {
  return FLOW_CATALOG.find((f) => f.key === key) ?? null;
}
