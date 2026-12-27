"use client";

import { User } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The circle that stands in for a customer's photo.
 *
 * "DP dikhnai rahi customer ki." It cannot be shown, and that is worth
 * stating plainly rather than leaving an empty grey circle to be read as a
 * fault: the WhatsApp Cloud API gives a business no access to a customer's
 * profile photo. The webhook carries their name, their number and nothing
 * else — no `profile_picture_url` exists on the Cloud API at any tier. Only
 * WhatsApp's own apps show it.
 *
 * So the circle does what WhatsApp Web does for a contact whose photo it has
 * not got: initials, on a colour of their own. The colour is the useful part
 * — it is derived from the number, so the same person is the same colour in
 * the list, the chat header and the profile every time, which is what makes a
 * chat recognisable at a glance while scrolling.
 */

/*
  The palette lives in src/app/admin-design-tokens.css, with the reasoning, for
  the same reason status tone lives in one file: colour decisions belong in one
  place. Referenced by variable so this component holds no colour of its own.
*/
const AVATAR_COLOUR_COUNT = 10;

/** Same person, same colour, everywhere and on every reload. */
function colourFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return `var(--ds-avatar-${hash % AVATAR_COLOUR_COUNT})`;
}

/**
 * Up to two letters, skipping anything that is not one.
 *
 * Names here arrive as the customer set them on WhatsApp, and people do put
 * emoji in them — a name like "Asha ✨🌸 Verma" sliced at the first two
 * characters gave a circle with half an emoji in it. Letters and digits only,
 * then: initials of the first two words where there are two, so a two-word
 * name reads as its two initials rather than the first two letters.
 */
export function initialsFor(name?: string | null): string | null {
  const words = String(name ?? "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (!words.length) return null;
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function InboxAvatar({
  name,
  phoneNumber,
  size = "md",
  muted = false,
  className,
}: {
  name?: string | null;
  phoneNumber: string;
  size?: "sm" | "md" | "lg";
  /** Dimmed in the list when a chat has nothing unread. */
  muted?: boolean;
  className?: string;
}) {
  const initials = initialsFor(name);
  const colour = colourFor(phoneNumber || String(name ?? ""));

  const box =
    size === "lg" ? "h-14 w-14 text-base" : size === "sm" ? "h-9 w-9 text-xs" : "h-10 w-10 text-xs";

  return (
    <div
      className={cn(
        "flex flex-shrink-0 items-center justify-center rounded-full font-bold text-white",
        box,
        muted && "opacity-85",
        className,
      )}
      style={{ backgroundColor: colour }}
      /*
        The initials are decoration: the name is already in the row beside it,
        and a screen reader announcing "BS" before it helps nobody.
      */
      aria-hidden="true"
    >
      {initials ?? <User className={size === "lg" ? "h-6 w-6" : "h-4 w-4"} />}
    </div>
  );
}
