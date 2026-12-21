import { KAMAL_OG_ALT, KAMAL_OG_SIZE, renderKamalOgImage } from "@/components/kamal/og-image";

export const alt = KAMAL_OG_ALT;
export const size = KAMAL_OG_SIZE;
export const contentType = "image/png";

export default function Image() {
  return renderKamalOgImage();
}
