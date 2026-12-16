import { ImageResponse } from "next/og";

/**
 * The share card for WhatsApp, Facebook and search previews.
 *
 * Latin text only: the default font in `next/og` has no Devanagari, and a card
 * of empty boxes is worse than an English one. Drawn, not photographed, so it
 * costs nothing to keep.
 */
export const alt = "CM KAMAL Yojana UP 2026 — ₹20,000 assistance and up to ₹10 lakh interest-free loan";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          color: "white",
          background: "radial-gradient(120% 110% at 8% -20%, #6b1d63 0%, #3b0f3f 45%, #2a0a2e 75%, #1d0720 100%)",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 26, fontWeight: 700, color: "#fbcfe8", letterSpacing: 4 }}>
          UTTAR PRADESH · WOMEN · 2026
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 84, fontWeight: 800, lineHeight: 1.05 }}>CM KAMAL Yojana</div>
          <div style={{ display: "flex", fontSize: 44, fontWeight: 700, marginTop: 18, color: "#fde68a" }}>
            ₹20,000 assistance + up to ₹10 lakh interest-free loan
          </div>
          <div style={{ display: "flex", fontSize: 30, marginTop: 22, color: "rgba(255,255,255,0.8)" }}>
            Eligibility · How to apply · Form help
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 28 }}>
          <div style={{ display: "flex", fontWeight: 800 }}>DigiConnect Dukan</div>
          <div style={{ display: "flex", color: "rgba(255,255,255,0.7)" }}>Private assistance · not a government site</div>
        </div>
      </div>
    ),
    size,
  );
}
