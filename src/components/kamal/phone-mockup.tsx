import type { ChatLine } from "./content";

/**
 * A WhatsApp-style phone, drawn in plain markup so it renders on the server
 * with no client JS. Decorative only: every caller marks it `aria-hidden`,
 * because the same words are on the page as real text.
 */
export function PhoneFrame({
  children,
  glass = false,
  compact = false,
}: {
  children: React.ReactNode;
  glass?: boolean;
  compact?: boolean;
}) {
  return (
    <div
      className={`relative mx-auto ${compact ? "w-[240px]" : "w-[260px] sm:w-[280px]"} rounded-[2.6rem] p-2.5 shadow-[0_40px_80px_-30px_rgba(0,29,95,0.45),0_12px_30px_-12px_rgba(0,29,95,0.25)] ${
        glass ? "bg-white/55 ring-1 ring-white/70 backdrop-blur-xl" : "bg-[var(--dc-ink)]"
      }`}
    >
      <div className="relative overflow-hidden rounded-[2.1rem] bg-[#efe7dc]">
        <div className="flex items-center gap-2.5 bg-[#075e54] px-4 pb-3 pt-6 text-white">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[11px] font-black text-[var(--dc-blue-mid)]">
            DC
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-[13px] font-bold">DigiConnect Dukan</span>
            <span className="block text-[10.5px] text-white/80">online</span>
          </span>
        </div>
        <div
          className={`flex flex-col justify-end gap-2 px-3 py-4 ${compact ? "h-[210px]" : "h-[320px] sm:h-[340px]"}`}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export function ChatBubbles({ lines }: { lines: ChatLine[] }) {
  return (
    <>
      {lines.map((line, index) => (
        <p
          key={index}
          className={`max-w-[85%] rounded-xl px-3 py-2 text-[13px] leading-snug text-[#111b21] shadow-sm ${
            line.from === "user" ? "self-end rounded-tr-sm bg-[#d9fdd3]" : "self-start rounded-tl-sm bg-white"
          }`}
        >
          {line.text}
        </p>
      ))}
    </>
  );
}
