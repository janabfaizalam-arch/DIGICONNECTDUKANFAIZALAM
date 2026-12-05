"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, Image as ImageIcon, Loader2, RotateCw, ScanLine, Sparkles, X } from "lucide-react";

import { enhanceCanvas } from "@/lib/print/card-enhance";
import { detectCardQuad, warpToCard, type Point, type Quad } from "@/lib/print/card-scan";
import { loadImage } from "@/lib/print/compose-sheet";
import { toPrintableImage } from "@/lib/print/printable-image";
import { cn } from "@/lib/utils";

/**
 * Photographing an ID card well, on a cheap phone, in a shop.
 *
 *  1. The camera opens straight away, with a card-shaped frame to line the
 *     card up in. (Or the customer picks a photo from the gallery.)
 *  2. The card is found and squared up automatically — tilted or shot at an
 *     angle, it comes out flat, at the true ID-1 proportion, and enhanced.
 *  3. If the automatic crop is off, the customer drags the four corners
 *     themselves, with a magnifier under the finger, rotates it, and sees the
 *     result before accepting it.
 *
 * Everything happens on the phone. Nothing leaves it until the customer pays.
 */

const ID1_ASPECT = 85.6 / 53.98;
/** Long edge of the finished card: ~415 dpi at 85.6 mm, sharper than any printer needs. */
const FINAL_LONG_EDGE = 1400;
/** Long edge we keep of the source photo: plenty for a 1400 px card, kind to memory. */
const SOURCE_LONG_EDGE = 2600;

export type CardSource = { canvas: HTMLCanvasElement; quad: Quad };
export type CardResult = { canvas: HTMLCanvasElement; source: CardSource; turns: number; enhance: boolean };

/* ─────────────────────────────────────────────────────────────────────────
   Helpers
   ───────────────────────────────────────────────────────────────────────── */

function downscaled(source: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const scale = Math.min(1, SOURCE_LONG_EDGE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** A centred card-shaped quad, used when nothing better is known. */
export function insetQuad(width: number, height: number, fraction = 0.08): Quad {
  const w = width * (1 - fraction * 2);
  let h = w / ID1_ASPECT;
  let cw = w;
  if (h > height * (1 - fraction * 2)) {
    h = height * (1 - fraction * 2);
    cw = h * ID1_ASPECT;
  }
  const x = (width - cw) / 2;
  const y = (height - h) / 2;
  return [
    { x, y },
    { x: x + cw, y },
    { x: x + cw, y: y + h },
    { x, y: y + h },
  ];
}

export function renderCard(source: CardSource, turns: number, enhance: boolean, longEdge = FINAL_LONG_EDGE): HTMLCanvasElement | null {
  const flat = warpToCard(source.canvas, source.canvas.width, source.canvas.height, source.quad, {
    longEdge,
    quarterTurns: turns,
  });
  if (!flat) return null;
  return enhance ? enhanceCanvas(flat) : flat;
}

/** A picked file → a source with the card found in it (or a sensible default). */
export async function sourceFromFile(file: File): Promise<CardSource> {
  const image = await loadImage(await toPrintableImage(file));
  const canvas = downscaled(image.element, image.width, image.height);
  const quad = detectCardQuad(canvas, canvas.width, canvas.height) ?? insetQuad(canvas.width, canvas.height);
  return { canvas, quad };
}

/* ─────────────────────────────────────────────────────────────────────────
   1. Camera
   ───────────────────────────────────────────────────────────────────────── */

export function CardCamera({
  sideLabel,
  onCaptured,
  onClose,
  onSkip,
}: {
  sideLabel: string;
  onCaptured: (source: CardSource) => void;
  onClose: () => void;
  /** Shown for the back side: "only the front". */
  onSkip?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const nativeCamera = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"starting" | "live" | "unavailable" | "processing">("starting");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera api");
        const media = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (cancelled) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = media;
        if (video.current) {
          video.current.srcObject = media;
          await video.current.play().catch(() => undefined);
        }
        setState("live");
      } catch {
        // Denied, no camera, or an in-app browser without camera access: the
        // phone's own camera app (via the file input) still works.
        if (!cancelled) setState("unavailable");
      }
    })();
    return () => {
      cancelled = true;
      stream.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const fromFile = async (file: File | undefined) => {
    if (!file) return;
    setState("processing");
    try {
      onCaptured(await sourceFromFile(file));
    } catch {
      setState(stream.current ? "live" : "unavailable");
    }
  };

  const shoot = () => {
    const v = video.current;
    const guide = frame.current;
    if (!v || !guide || !v.videoWidth) return;
    setState("processing");

    const canvas = downscaled(v, v.videoWidth, v.videoHeight);

    // Where the on-screen guide sits in the video's own pixels. The video is
    // shown object-fit: cover, so it is scaled up and cropped to the screen.
    const box = v.getBoundingClientRect();
    const g = guide.getBoundingClientRect();
    const scale = Math.max(box.width / canvas.width, box.height / canvas.height);
    const offsetX = (box.width - canvas.width * scale) / 2;
    const offsetY = (box.height - canvas.height * scale) / 2;
    const toVideo = (x: number, y: number): Point => ({
      x: (x - box.left - offsetX) / scale,
      y: (y - box.top - offsetY) / scale,
    });
    const guideQuad: Quad = [
      toVideo(g.left, g.top),
      toVideo(g.right, g.top),
      toVideo(g.right, g.bottom),
      toVideo(g.left, g.bottom),
    ];

    // The card's real edges when they can be found; otherwise the customer
    // lined it up with the guide, so the guide is a very good crop already.
    const found = detectCardQuad(canvas, canvas.width, canvas.height);
    onCaptured({ canvas, quad: found ?? guideQuad });
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <input ref={gallery} type="file" accept="image/*" className="sr-only" onChange={(e) => { void fromFile(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={nativeCamera} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { void fromFile(e.target.files?.[0]); e.target.value = ""; }} />

      <div className="flex items-center justify-between px-4 pb-3 pt-[max(16px,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} aria-label="Band kijiye" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10">
          <X className="h-5 w-5" />
        </button>
        <p className="text-[15px] font-semibold">{sideLabel}</p>
        {onSkip ? (
          <button type="button" onClick={onSkip} className="h-10 rounded-full bg-white/10 px-4 text-[13px] font-medium">
            Sirf front
          </button>
        ) : (
          <span className="w-10" />
        )}
      </div>

      <div className="relative flex-1 overflow-hidden">
        <video ref={video} playsInline muted className={cn("absolute inset-0 h-full w-full object-cover", state === "live" || state === "processing" ? "opacity-100" : "opacity-0")} />

        {/* Card-shaped guide, with everything outside it dimmed. */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div
            ref={frame}
            className="relative w-[88%] max-w-[560px] rounded-2xl"
            style={{ aspectRatio: `${ID1_ASPECT}`, boxShadow: "0 0 0 9999px rgba(0,0,0,.55)" }}
          >
            {[
              "left-0 top-0 border-l-4 border-t-4 rounded-tl-2xl",
              "right-0 top-0 border-r-4 border-t-4 rounded-tr-2xl",
              "right-0 bottom-0 border-r-4 border-b-4 rounded-br-2xl",
              "left-0 bottom-0 border-l-4 border-b-4 rounded-bl-2xl",
            ].map((corner) => (
              <span key={corner} className={cn("absolute h-10 w-10 border-white", corner)} />
            ))}
          </div>
        </div>

        <p className="absolute inset-x-0 top-6 px-6 text-center text-[14px] font-medium text-white/90">
          {state === "unavailable"
            ? "Camera yahan nahi khul paya — neeche se photo lijiye"
            : "Card ko frame ke andar rakhiye · tirchha ho to bhi chalega"}
        </p>

        {state === "starting" || state === "processing" ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin" />
          </div>
        ) : null}
      </div>

      <div className="flex items-center justify-around px-6 pb-[max(24px,env(safe-area-inset-bottom))] pt-5">
        <button type="button" onClick={() => gallery.current?.click()} className="flex w-20 flex-col items-center gap-1 text-[12px] text-white/80">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10">
            <ImageIcon className="h-5 w-5" />
          </span>
          Gallery
        </button>

        {state === "unavailable" ? (
          <button type="button" onClick={() => nativeCamera.current?.click()} className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-white text-slate-900" aria-label="Camera se photo">
            <Camera className="h-7 w-7" />
          </button>
        ) : (
          <button
            type="button"
            onClick={shoot}
            disabled={state !== "live"}
            aria-label="Photo lijiye"
            className="h-[76px] w-[76px] rounded-full border-[5px] border-white bg-white/20 transition active:scale-95 disabled:opacity-40"
          />
        )}

        <span className="w-20" />
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   2. Editor: auto result, manual corners, rotate, enhance
   ───────────────────────────────────────────────────────────────────────── */

export function CardEditor({
  source: initial,
  initialTurns = 0,
  initialEnhance = true,
  sideLabel,
  onDone,
  onRetake,
  onClose,
}: {
  source: CardSource;
  initialTurns?: number;
  initialEnhance?: boolean;
  sideLabel: string;
  onDone: (result: CardResult) => void;
  onRetake: () => void;
  onClose: () => void;
}) {
  const [quad, setQuad] = useState<Quad>(initial.quad);
  const [turns, setTurns] = useState(initialTurns);
  const [enhance, setEnhance] = useState(initialEnhance);
  const [manual, setManual] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLCanvasElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);

  const { canvas } = initial;

  // Draw the photo once into the visible canvas.
  useEffect(() => {
    const target = photo.current;
    if (!target) return;
    target.width = canvas.width;
    target.height = canvas.height;
    target.getContext("2d")?.drawImage(canvas, 0, 0);
  }, [canvas, manual]);

  // A fast, small preview of the finished card whenever anything changes.
  useEffect(() => {
    if (dragging !== null) return;
    const id = requestAnimationFrame(() => {
      const out = renderCard({ canvas, quad }, turns, enhance, 720);
      setPreview(out ? out.toDataURL("image/jpeg", 0.85) : null);
    });
    return () => cancelAnimationFrame(id);
  }, [canvas, quad, turns, enhance, dragging]);

  const pointAt = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = photo.current!.getBoundingClientRect();
      return {
        x: Math.min(canvas.width, Math.max(0, ((clientX - rect.left) / rect.width) * canvas.width)),
        y: Math.min(canvas.height, Math.max(0, ((clientY - rect.top) / rect.height) * canvas.height)),
      };
    },
    [canvas],
  );

  const drawLoupe = (point: Point) => {
    const lc = loupe.current?.getContext("2d");
    if (!lc || !loupe.current) return;
    const size = loupe.current.width;
    const zoom = 3;
    const span = size / zoom;
    lc.fillStyle = "#000";
    lc.fillRect(0, 0, size, size);
    const pxPerCss = canvas.width / photo.current!.getBoundingClientRect().width;
    const s = span * pxPerCss;
    lc.drawImage(canvas, point.x - s / 2, point.y - s / 2, s, s, 0, 0, size, size);
    lc.strokeStyle = "#22c55e";
    lc.lineWidth = 2;
    lc.beginPath();
    lc.moveTo(size / 2, 0);
    lc.lineTo(size / 2, size);
    lc.moveTo(0, size / 2);
    lc.lineTo(size, size / 2);
    lc.stroke();
  };

  const onPointerDown = (index: number) => (event: React.PointerEvent) => {
    event.preventDefault();
    (event.target as Element).setPointerCapture(event.pointerId);
    setDragging(index);
    drawLoupe(quad[index]);
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (dragging === null) return;
    const point = pointAt(event.clientX, event.clientY);
    setQuad((current) => {
      const next = [...current] as Quad;
      next[dragging] = point;
      return next;
    });
    drawLoupe(point);
  };

  const autoDetect = () => {
    const found = detectCardQuad(canvas, canvas.width, canvas.height);
    setQuad(found ?? initial.quad);
  };

  const accept = () => {
    setBusy(true);
    // Let the spinner paint before the full-size warp.
    setTimeout(() => {
      const out = renderCard({ canvas, quad }, turns, enhance);
      setBusy(false);
      if (out) onDone({ canvas: out, source: { canvas, quad }, turns, enhance });
    }, 30);
  };

  const pct = (p: Point) => ({ left: `${(p.x / canvas.width) * 100}%`, top: `${(p.y / canvas.height) * 100}%` });

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0b0f1a] text-white">
      <div className="flex items-center justify-between px-4 pb-3 pt-[max(16px,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} aria-label="Band kijiye" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10">
          <X className="h-5 w-5" />
        </button>
        <p className="text-[15px] font-semibold">{sideLabel}</p>
        <button type="button" onClick={onRetake} className="h-10 rounded-full bg-white/10 px-4 text-[13px] font-medium">
          Dobara photo
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4">
        {manual ? (
          <>
            <p className="mb-2 text-center text-[13px] text-white/70">Hare kone card ke chaaron kono par kheenchiye</p>
            <div ref={stage} className="relative mx-auto w-full max-w-[560px] touch-none select-none" onPointerMove={onPointerMove} onPointerUp={() => setDragging(null)} onPointerCancel={() => setDragging(null)}>
              <canvas ref={photo} className="block h-auto w-full rounded-xl" />
              <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${canvas.width} ${canvas.height}`} preserveAspectRatio="none">
                <polygon points={quad.map((p) => `${p.x},${p.y}`).join(" ")} fill="rgba(34,197,94,.15)" stroke="#22c55e" strokeWidth={canvas.width / 220} />
              </svg>
              {quad.map((point, index) => (
                <button
                  key={index}
                  type="button"
                  aria-label={`Kona ${index + 1}`}
                  onPointerDown={onPointerDown(index)}
                  className="absolute -ml-6 -mt-6 flex h-12 w-12 items-center justify-center"
                  style={pct(point)}
                >
                  <span className={cn("h-6 w-6 rounded-full border-[3px] border-white bg-emerald-500 shadow-lg", dragging === index && "scale-125")} />
                </button>
              ))}
              <canvas
                ref={loupe}
                width={150}
                height={150}
                className={cn("pointer-events-none absolute left-2 top-2 h-[110px] w-[110px] rounded-full border-2 border-white shadow-xl", dragging === null && "hidden")}
              />
            </div>
          </>
        ) : null}

        <p className="mb-2 mt-4 text-center text-[13px] text-white/70">Print me aisa aayega</p>
        <div className="mx-auto w-full max-w-[560px] overflow-hidden rounded-xl bg-white p-2">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Card preview" className="block h-auto w-full rounded-md" />
          ) : (
            <div className="flex aspect-[1.585] items-center justify-center text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          )}
        </div>
        <p className="mt-2 text-center text-[12px] text-white/50">Asli size: 85.6 × 54 mm (ID card standard)</p>
      </div>

      <div className="grid grid-cols-3 gap-2 px-4 pt-4">
        <ToolButton active={manual} onClick={() => setManual((m) => !m)} icon={ScanLine} label={manual ? "Kone chhupaiye" : "Kone theek karo"} />
        <ToolButton onClick={() => setTurns((t) => (t + 1) % 4)} icon={RotateCw} label="Ghumaiye" />
        <ToolButton active={enhance} onClick={() => setEnhance((e) => !e)} icon={Sparkles} label={enhance ? "Saaf: ON" : "Saaf: OFF"} />
      </div>
      {manual ? (
        <button type="button" onClick={autoDetect} className="mx-4 mt-2 h-10 rounded-xl bg-white/5 text-[13px] text-white/80">
          Auto crop dobara chalaiye
        </button>
      ) : null}

      <div className="px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-3">
        <button type="button" onClick={accept} disabled={busy || !preview} className="flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-white py-3.5 text-[15px] font-semibold text-slate-900 disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          Ye theek hai
        </button>
      </div>
    </div>
  );
}

function ToolButton({ onClick, icon: Icon, label, active }: { onClick: () => void; icon: typeof X; label: string; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-[11.5px] font-medium transition", active ? "bg-white text-slate-900" : "bg-white/10 text-white")}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );
}
