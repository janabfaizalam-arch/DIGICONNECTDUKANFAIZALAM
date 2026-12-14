"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { buildWhatsAppUrl } from "@/lib/whatsapp";

/**
 * The apply page for someone not signed in: name and mobile, then straight
 * into the form. No signup page, no password now — the login details arrive
 * on WhatsApp with the payment confirmation.
 */
export function ApplyQuickStart({
  serviceTitle,
  loginHref,
}: {
  serviceTitle: string;
  loginHref: string;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/apply/quick-start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, mobile }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; kind?: string; error?: string };
      if (data.ok) {
        router.refresh();
        return;
      }
      if (data.kind === "existing") {
        setExisting(true);
      } else {
        setError(data.error || "Abhi dikkat aa rahi hai, thodi der baad try karein.");
      }
    } catch {
      setError("Internet check karke dobara try karein.");
    }
    setBusy(false);
  }

  const inputClass =
    "h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100";

  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-md flex-col justify-center px-4 py-10">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-sm font-medium text-blue-700">DigiConnect Dukan</p>
        <h1 className="mt-1 text-xl font-semibold text-slate-900">{serviceTitle}</h1>
        <p className="mt-1 text-sm text-slate-600">Naam aur mobile number likhiye, phir form bhariye aur payment kijiye.</p>

        {existing ? (
          <div className="mt-5 space-y-3">
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              Is number par aapka account pehle se bana hai. Login karke aage badhiye, ya WhatsApp par message bhejiye — hum
              aapko seedha form ka link bhej denge.
            </p>
            <a
              href={loginHref}
              className="flex h-12 items-center justify-center rounded-xl bg-blue-600 text-base font-semibold text-white"
            >
              Login karein
            </a>
            <a
              href={buildWhatsAppUrl(`Hi, mujhe ${serviceTitle} ke liye apply karna hai`)}
              className="flex h-12 items-center justify-center rounded-xl border border-green-600 text-base font-semibold text-green-700"
            >
              WhatsApp par link paayein
            </a>
            <button type="button" onClick={() => setExisting(false)} className="w-full text-sm text-slate-500 underline">
              Doosra number likhein
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-4">
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-slate-700">Aapka naam</span>
              <input
                className={inputClass}
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                required
                minLength={2}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-slate-700">Mobile number (WhatsApp)</span>
              <input
                className={inputClass}
                value={mobile}
                onChange={(event) => setMobile(event.target.value.replace(/\D/g, "").slice(0, 10))}
                inputMode="numeric"
                autoComplete="tel-national"
                placeholder="10 ankon ka number"
                required
                pattern="[6-9][0-9]{9}"
              />
            </label>
            {error ? <p className="text-sm text-red-600">{error}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-base font-semibold text-white disabled:opacity-70"
            >
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
              Aage badhein
            </button>
            <p className="text-center text-xs text-slate-500">
              Payment ke baad confirmation aur login details aapke WhatsApp par aayengi.
            </p>
            <a href={loginHref} className="block text-center text-sm text-blue-700 underline">
              Pehle se account hai? Login karein
            </a>
          </form>
        )}
      </div>
    </main>
  );
}
