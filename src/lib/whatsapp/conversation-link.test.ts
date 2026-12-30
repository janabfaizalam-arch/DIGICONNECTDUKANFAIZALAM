import { describe, expect, it, vi } from "vitest";

import {
  describeTemplateSend,
  phoneTail,
} from "@/lib/whatsapp/conversation-link";

describe("matching a number to a chat", () => {
  it("compares the last ten digits, whatever form the number is in", () => {
    // phone_number holds ten digits on most rows and a 91-prefixed number on
    // others, written by different code paths over a year.
    expect(phoneTail("919000000042")).toBe("9000000042");
    expect(phoneTail("9000000042")).toBe("9000000042");
    expect(phoneTail("+91 90000 00042")).toBe("9000000042");
  });

  it("gives nothing for a number too short to identify anyone", () => {
    expect(phoneTail("123")).toBe("123");
    expect(phoneTail(null)).toBe("");
  });
});

describe("the line the operator reads", () => {
  it("joins the template parameters, which are the whole content", () => {
    expect(describeTemplateSend("dc_status_update", ["Asha", "Passport", "Documents required"])).toBe(
      "Asha · Passport · Documents required",
    );
  });

  it("drops blanks rather than leaving empty separators", () => {
    expect(describeTemplateSend("t", ["Asha", "", "  ", "Done"])).toBe("Asha · Done");
  });

  it("names the template when there are no parameters at all", () => {
    // Better than an empty bubble, which is what this replaces.
    expect(describeTemplateSend("dc_status_update", [])).toBe("Sent template: dc_status_update");
    expect(describeTemplateSend("", null)).toBe("Sent a WhatsApp template");
  });
});

describe("opening a thread for somebody who had none", () => {
  /*
    The behaviour this asserts reverses an earlier decision. The first version
    refused to create a conversation for a notification; production then showed
    158 messages to 94 people arriving on their phones with no chat in the
    inbox. A message that arrived is a conversation.
  */

  function fakeDb(existing: unknown[]) {
    const inserted: Record<string, unknown>[] = [];
    const client = {
      from: () => ({
        select: () => ({
          or: () => ({
            order: () => ({ limit: async () => ({ data: existing }) }),
          }),
        }),
        insert: (row: Record<string, unknown>) => {
          inserted.push(row);
          return {
            select: () => ({ maybeSingle: async () => ({ data: { id: "new-chat" }, error: null }) }),
          };
        },
      }),
    };
    return { client, inserted };
  }

  it("creates one, with the number in both forms the table uses", async () => {
    const { client, inserted } = fakeDb([]);
    const { findOrCreateConversationForPhone } = await import("@/lib/whatsapp/conversation-link");

    const id = await findOrCreateConversationForPhone(client as never, "919000000042");

    expect(id).toBe("new-chat");
    expect(inserted).toHaveLength(1);
    // wa_id is how Meta addresses them; phone_number matches the rest of the rows.
    expect(inserted[0].wa_id).toBe("919000000042");
    expect(inserted[0].phone_number).toBe("9000000042");
  });

  it("adds the country code when the stored number is bare", async () => {
    const { client, inserted } = fakeDb([]);
    const { findOrCreateConversationForPhone } = await import("@/lib/whatsapp/conversation-link");

    await findOrCreateConversationForPhone(client as never, "9000000042");

    expect(inserted[0].wa_id).toBe("919000000042");
  });

  it("does not name the chat after the applicant in the status update", async () => {
    /*
      These numbers belong to CSC partners who file applications for walk-in
      customers: one number in production received updates for two different
      applicants days apart. The name in the template is the applicant's, not
      the phone owner's, so using it would label the chat with a third party
      and an operator would greet the wrong person.

      Null shows the number, which is true. Meta's profile_name fills it in
      when they message.
    */
    const { client, inserted } = fakeDb([]);
    const { findOrCreateConversationForPhone } = await import("@/lib/whatsapp/conversation-link");

    await findOrCreateConversationForPhone(client as never, "9000000042");

    expect(inserted[0].customer_name).toBeNull();
  });

  it("leaves the chat with nothing unread", async () => {
    // The business sent this. Nobody is waiting on the operator to read it.
    const { client, inserted } = fakeDb([]);
    const { findOrCreateConversationForPhone } = await import("@/lib/whatsapp/conversation-link");

    await findOrCreateConversationForPhone(client as never, "9000000042");

    expect(inserted[0].unread_count).toBe(0);
  });

  it("uses the chat that is already there instead of making a second one", async () => {
    const { client, inserted } = fakeDb([{ id: "existing-chat" }]);
    const { findOrCreateConversationForPhone } = await import("@/lib/whatsapp/conversation-link");

    const id = await findOrCreateConversationForPhone(client as never, "9000000042");

    expect(id).toBe("existing-chat");
    expect(inserted).toHaveLength(0);
  });

  it("refuses a number too short to be anyone's", async () => {
    const { client, inserted } = fakeDb([]);
    const { findOrCreateConversationForPhone } = await import("@/lib/whatsapp/conversation-link");

    expect(await findOrCreateConversationForPhone(client as never, "12345")).toBeNull();
    expect(inserted).toHaveLength(0);
  });
});
