/**
 * CM KAMAL Yojana — the facts the landing page prints.
 *
 * Mukhyamantri Karmasheel Atmanirbhar Mahila Labh Yojana, Uttar Pradesh.
 * Announced 11 Dec 2026, cabinet-approved 12 Dec, portal (cmkamal.up.gov.in)
 * opened 14–15 Dec 2026. Gathered from public reporting in December 2026;
 * where sources disagreed (loan structure, closing date) the copy says
 * "as announced" and points the reader to the official portal rather than
 * picking a side. Keep it that way when updating.
 */

export const CM_KAMAL_SUPPORT_PHONE = "+917007595931";
export const CM_KAMAL_WHATSAPP_NUMBER = "917007595931";
export const CM_KAMAL_OFFICIAL_PORTAL = "https://cmkamal.up.gov.in";

export const CM_KAMAL_FULL_NAME = "Mukhyamantri Karmasheel Atmanirbhar Mahila Labh Yojana";
export const CM_KAMAL_FULL_NAME_HI = "मुख्यमंत्री कर्मशील आत्मनिर्भर महिला लाभ योजना";

export const COMPLIANCE_NOTE =
  "DigiConnect Dukan is a private assistance service and is not affiliated with the Government of Uttar Pradesh. Registration on the official portal is free. Our fee covers document checking, form filling and follow-up only. Selection, verification and payment of the grant are decided solely by the government.";

export const SCHEME_TERMS = [
  { label: "Grant", value: "₹20,000", note: "Non-repayable, two instalments" },
  { label: "1st instalment", value: "₹10,000", note: "By DBT after verification" },
  { label: "Business loan", value: "Up to ₹10 lakh", note: "Interest & collateral free, as announced" },
  { label: "Age", value: "18–60 yrs", note: "As on 1 Jan 2027" },
] as const;

export const KEY_DATES = [
  { date: "11 Dec 2026", title: "Scheme announced", text: "Announced by the Chief Minister in the UP Legislative Council." },
  { date: "12 Dec 2026", title: "Cabinet approval", text: "Approved by the UP Cabinet under the Women & Child Development Department." },
  { date: "15 Dec 2026", title: "Online registration opens", text: "cmkamal.up.gov.in opens for Aadhaar eKYC based applications." },
  { date: "22 Dec 2026*", title: "Reported last date", text: "Widely reported closing date. Check the official portal for extensions." },
] as const;

export const ELIGIBLE = [
  "Woman aged 18 to 60 years (as on 1 January 2027)",
  "Permanent resident of Uttar Pradesh",
  "Name on the UP voter list (EPIC, or Form-6 receipt if pending)",
  "Active Aadhaar-seeded, DBT-enabled bank account in her own name",
  "Only one woman per family can apply",
  "SHG members, BC Sakhi, Vidyut Sakhi, ration card holders and pensioners can apply",
] as const;

export const NOT_ELIGIBLE = [
  "Applicant or husband pays income tax",
  "Regular government, PSU or local body employees and their families",
  "Elected representatives and their wives (Gram Panchayat members excepted)",
  "Applicants who are not on the UP electoral roll",
] as const;

export const BENEFITS = [
  { title: "₹20,000 grant", text: "Starting capital for a small business, paid straight to your bank account through DBT in two ₹10,000 instalments." },
  { title: "Free skill training", text: "Training in the trade you choose. The second instalment follows training and trade selection." },
  { title: "Interest-free business loan", text: "Collateral-free loan support from banks to grow the business, as announced by the state." },
  { title: "Self-employment", text: "16 work sectors to choose from — tailoring, dairy, food processing, retail, agriculture, services and more." },
] as const;

export const SECTORS = [
  "Tailoring & boutique",
  "Dairy & animal husbandry",
  "Food processing",
  "Kirana & retail",
  "Agriculture & horticulture",
  "Beauty & wellness",
  "Handicraft & handloom",
  "MSME & manufacturing",
  "Services & repair",
  "Others",
] as const;

export const DOCUMENTS = [
  { name: "Aadhaar card", note: "Mobile number linked for OTP" },
  { name: "Voter ID (EPIC)", note: "Or Form-6 receipt if pending" },
  { name: "Bank passbook", note: "Own name, Aadhaar-seeded, DBT active" },
  { name: "Family ID / Ration card", note: "UP Parivar ID auto-fetches" },
  { name: "Passport photo", note: "Recent, clear background" },
  { name: "Caste / SHG / BPL proof", note: "Only if applicable" },
] as const;

export const PORTAL_STEPS = [
  { title: "Aadhaar eKYC", text: "Enter 12-digit Aadhaar, give consent and verify OTP." },
  { title: "Family & voter details", text: "Family ID fetches automatically; choose EPIC or Form-6." },
  { title: "Address", text: "Rural/urban, district, tehsil, block and gram panchayat." },
  { title: "Business choice", text: "Pick your sector and business activity." },
  { title: "Declaration & submit", text: "Tick self-declarations, verify mobile OTP, submit and save the acknowledgement." },
] as const;

export const WHAT_WE_DO = [
  { title: "Eligibility check", text: "We confirm age, residency, voter list and family rules before you apply — no wasted attempts." },
  { title: "Name-match audit", text: "Aadhaar, voter ID and bank names must match. We spot mismatches that cause rejection." },
  { title: "DBT & seeding check", text: "We confirm your account is Aadhaar-seeded and DBT-enabled so the money can actually land." },
  { title: "Form filling", text: "Correct sector, business choice and declarations filled with you, on the official portal only." },
  { title: "Acknowledgement & tracking", text: "You get the reference number and we track status and update you on WhatsApp." },
  { title: "Loan & training guidance", text: "Help preparing for the training step and the bank loan stage once announced." },
] as const;

export const SAFETY_TIPS = [
  "Apply only on cmkamal.up.gov.in — a fake site (cmkamalyojna.com) was reported to the cyber cell.",
  "Government registration is free. Nobody can guarantee selection.",
  "Never share your OTP or bank PIN with anyone, including us.",
  "Report fraud on 1930 or cybercrime.gov.in.",
] as const;

export const FAQS = [
  {
    question: "What is CM KAMAL Yojana? (सीएम कमल योजना क्या है?)",
    answer: `CM KAMAL Yojana — ${CM_KAMAL_FULL_NAME} (${CM_KAMAL_FULL_NAME_HI}) — is an Uttar Pradesh government scheme launched in December 2026 to help women start their own business. Eligible women get a ₹20,000 grant in two instalments, free skill training and access to interest-free business loans.`,
  },
  {
    question: "How much money will I get under CM KAMAL Yojana?",
    answer: "₹20,000 as a non-repayable grant, paid by DBT in two instalments of ₹10,000. The first comes after verification and approval; the second after skill training and trade selection. Interest-free, collateral-free business loan support (reported up to ₹10 lakh in stages) is separate and subject to bank assessment.",
  },
  {
    question: "Who is eligible for CM KAMAL Yojana?",
    answer: "Women aged 18–60 (as on 1 Jan 2027) who are permanent residents of Uttar Pradesh, are on the state voter list and hold an Aadhaar-seeded bank account in their own name. Only one woman per family can apply. Income-tax payers (applicant or husband) and regular government employees' families are not eligible.",
  },
  {
    question: "How to apply online for CM KAMAL Yojana? (कमल योजना ऑनलाइन आवेदन कैसे करें?)",
    answer: "Visit cmkamal.up.gov.in, enter your Aadhaar and complete OTP eKYC, confirm your family ID and voter details, fill your address and business choice, tick the declarations and submit. Keep the acknowledgement number. DigiConnect Dukan can fill it with you and check your documents first.",
  },
  {
    question: "What is the last date to apply?",
    answer: "Online registration opened on 15 December 2026. The widely reported closing date is 22 December 2026, though some reports differ. Always confirm the current date on the official portal — apply early to avoid portal rush.",
  },
  {
    question: "What documents are required?",
    answer: "Aadhaar card with linked mobile, voter ID (or Form-6 receipt), bank passbook of an Aadhaar-seeded DBT account in your own name, UP Family ID/ration card and a photo. Caste, SHG or BPL proof only if applicable.",
  },
  {
    question: "Is there any fee to apply?",
    answer: "Registration on the government portal is free. DigiConnect Dukan is a private assistance service; our fee is only for document checks, form filling and follow-up. You can always apply yourself for free.",
  },
  {
    question: "My Aadhaar OTP is not coming. What should I do?",
    answer: "Make sure the mobile number is linked to Aadhaar and has signal; retry after some time as the portal has heavy traffic. If the number is not linked, update it at an Aadhaar Seva Kendra first. Our team can help you check this before applying.",
  },
  {
    question: "Can a married woman apply if her husband is a government employee?",
    answer: "No. Families of regular government, PSU and local body employees are excluded, as are families where the applicant or husband pays income tax.",
  },
  {
    question: "How will I know my application status?",
    answer: "Use the status (स्थिति देखें) option on cmkamal.up.gov.in with your reference number. If you apply through us, we track it and update you on WhatsApp.",
  },
  {
    question: "When will the first ₹10,000 come?",
    answer: "After block/tehsil verification and district approval, the first instalment is paid by DBT. The state said it aims to begin payments by late December 2026, but timing depends on the government.",
  },
  {
    question: "Does DigiConnect Dukan guarantee selection?",
    answer: "No. Selection and payment are decided only by the Government of Uttar Pradesh. We make sure your application is complete and correct, which avoids the most common rejections.",
  },
] as const;

/** Words a related blog post would carry, for the guides band. */
export const ARTICLE_TOPICS = ["kamal", "कमल", "mahila", "women scheme", "yojana"] as const;
