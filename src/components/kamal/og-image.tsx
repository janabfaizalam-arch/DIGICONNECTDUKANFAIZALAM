import { ImageResponse } from "next/og";

export const KAMAL_OG_SIZE = { width: 1200, height: 630 };
export const KAMAL_OG_ALT = "CM KAMAL योजना — फ़ॉर्म FREE में भरें, WhatsApp पर | DigiConnect Dukan";

/**
 * The 1200×630 share card. Drawn by next/og at build time, so there is no
 * image file to keep in sync. Latin text only: the bundled OG font has no
 * Devanagari glyphs, and the Hindi lives in the title and description.
 */
export function renderKamalOgImage() {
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
          background: "linear-gradient(135deg, #fff6ee 0%, #ffeef4 55%, #eaf4ff 100%)",
          color: "#10213d",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 30, fontWeight: 700, color: "#003f9e" }}>DigiConnect Dukan</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 84, fontWeight: 800, lineHeight: 1.05 }}>CM KAMAL Yojana</div>
          <div style={{ display: "flex", fontSize: 54, fontWeight: 700, marginTop: 12 }}>
            <span>Form filling&nbsp;</span>
            <span style={{ color: "#f74a01" }}>100% FREE</span>
          </div>
          <div style={{ display: "flex", fontSize: 32, marginTop: 20, color: "#334155" }}>
            For women of Uttar Pradesh, age 18–60 · on WhatsApp
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div
            style={{
              display: "flex",
              background: "#0f7a3d",
              color: "#ffffff",
              borderRadius: 20,
              padding: "18px 32px",
              fontSize: 34,
              fontWeight: 700,
            }}
          >
            WhatsApp 75710 62710
          </div>
          <div style={{ display: "flex", fontSize: 22, color: "#475569" }}>Private service centre, not a govt. department</div>
        </div>
      </div>
    ),
    KAMAL_OG_SIZE,
  );
}
