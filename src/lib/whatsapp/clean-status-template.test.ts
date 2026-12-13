import { it, expect } from "vitest";
import { validateTemplateDraft } from "@/lib/whatsapp/template-draft";
import { CLEAN_STATUS_TEMPLATE } from "@/lib/whatsapp/clean-status-template";
it("valid", () => { expect(validateTemplateDraft(CLEAN_STATUS_TEMPLATE)).toEqual([]); });
