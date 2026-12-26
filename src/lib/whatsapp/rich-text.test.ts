import { describe, expect, it } from "vitest";

import { parseWhatsAppText, plainWhatsAppText, type RichToken } from "@/lib/whatsapp/rich-text";

/** A readable shape for what the parser produced. */
function shape(tokens: RichToken[]): string {
  return tokens
    .map((token) => {
      if (token.type === "text") return token.value;
      if (token.type === "link") return `[link:${token.href}](${token.value})`;
      if (token.type === "mono") return `\`${token.value}\``;
      return `<${token.type}>${shape(token.children)}</${token.type}>`;
    })
    .join("");
}

describe("WhatsApp's markers", () => {
  it("reads bold, italic and strikethrough", () => {
    expect(shape(parseWhatsAppText("*bold*"))).toBe("<bold>bold</bold>");
    expect(shape(parseWhatsAppText("_italic_"))).toBe("<italic>italic</italic>");
    expect(shape(parseWhatsAppText("~gone~"))).toBe("<strike>gone</strike>");
  });

  it("reads the bot's own greeting the way the customer sees it", () => {
    // Straight from the CM KAMAL opener.
    expect(shape(parseWhatsAppText("🙏 नमस्ते! *CM KAMAL योजना* का फ़ॉर्म"))).toBe(
      "🙏 नमस्ते! <bold>CM KAMAL योजना</bold> का फ़ॉर्म",
    );
  });

  it("nests one inside another", () => {
    expect(shape(parseWhatsAppText("*bold and _italic_ here*"))).toBe(
      "<bold>bold and <italic>italic</italic> here</bold>",
    );
  });

  it("leaves monospace contents alone", () => {
    expect(shape(parseWhatsAppText("```a *b* c```"))).toBe("`a *b* c`");
  });
});

describe("a marker is only a marker where WhatsApp says it is", () => {
  it("leaves arithmetic and spaced asterisks as text", () => {
    // `2 * 3 * 4` would otherwise come out bold, which is how a formatter
    // that reaches for a regular expression gets this wrong.
    expect(shape(parseWhatsAppText("2 * 3 * 4"))).toBe("2 * 3 * 4");
  });

  it("leaves snake_case identifiers alone", () => {
    expect(shape(parseWhatsAppText("login_otp and signup_otp"))).toBe("login_otp and signup_otp");
  });

  it("leaves an unclosed marker as text", () => {
    expect(shape(parseWhatsAppText("*not closed"))).toBe("*not closed");
  });

  it("does not open on a space just inside", () => {
    expect(shape(parseWhatsAppText("* not bold *"))).toBe("* not bold *");
  });
});

describe("links are tappable", () => {
  it("finds a full URL", () => {
    expect(shape(parseWhatsAppText("dekhein https://digiconnectdukan.in/apply"))).toBe(
      "dekhein [link:https://digiconnectdukan.in/apply](https://digiconnectdukan.in/apply)",
    );
  });

  it("gives a bare domain a scheme", () => {
    expect(shape(parseWhatsAppText("www.digiconnectdukan.in"))).toBe(
      "[link:https://www.digiconnectdukan.in](www.digiconnectdukan.in)",
    );
  });

  it("keeps a sentence's full stop out of the link", () => {
    // Otherwise the href ends in "." and the page 404s.
    expect(shape(parseWhatsAppText("portal digiconnectdukan.in."))).toBe(
      "portal [link:https://digiconnectdukan.in](digiconnectdukan.in).",
    );
  });

  it("does not turn an abbreviation into a link", () => {
    expect(shape(parseWhatsAppText("aadhaar, voter ID etc."))).toBe("aadhaar, voter ID etc.");
  });

  it("finds a link inside bold", () => {
    expect(shape(parseWhatsAppText("*https://x.in/a*"))).toBe(
      "<bold>[link:https://x.in/a](https://x.in/a)</bold>",
    );
  });
});

describe("the plain reading, for a preview line", () => {
  it("drops the markers and keeps the words", () => {
    expect(plainWhatsAppText("🙏 *CM KAMAL* ka form _FREE_ hai")).toBe("🙏 CM KAMAL ka form FREE hai");
  });
});
