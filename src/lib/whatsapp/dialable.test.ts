import { describe, expect, it } from "vitest";

import { formatDialable, toDialable } from "@/lib/whatsapp/dialable";

describe("a number the phone can ring", () => {
  it("adds the country code to a bare ten-digit mobile", () => {
    // This is the bug: the stored number is ten digits, and the button was
    // producing "+9000000042", which no network routes.
    expect(toDialable("9000000042")).toBe("+919000000042");
  });

  it("leaves an already-international number alone", () => {
    expect(toDialable("919000000042")).toBe("+919000000042");
    expect(toDialable("+91 90000 00042")).toBe("+919000000042");
  });

  it("drops the trunk zero somebody typed out of habit", () => {
    expect(toDialable("09000000042")).toBe("+919000000042");
  });

  it("drops a 00 international prefix", () => {
    expect(toDialable("00919000000042")).toBe("+919000000042");
  });

  it("ignores spaces, dashes and brackets", () => {
    expect(toDialable("(900) 000-0042")).toBe("+919000000042");
  });

  it("returns nothing for something too short to dial", () => {
    // So the button can be hidden rather than opening the dialer on rubbish.
    expect(toDialable("12345")).toBeNull();
    expect(toDialable("")).toBeNull();
    expect(toDialable(null)).toBeNull();
  });
});

describe("the number as a person reads it", () => {
  it("spaces an Indian mobile", () => {
    // So it can be checked against the one written on a form.
    expect(formatDialable("9000000042")).toBe("+91 90000 00042");
  });

  it("hands back what it was given when there is nothing to dial", () => {
    expect(formatDialable("12345")).toBe("12345");
  });
});
