"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, FileText, Image as ImageIcon, Mic, Paperclip, Send, Trash2 } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Everything the composer can send that is not words.
 *
 * "Customer ko na pdf bhej pa rahe, na image, na voice note." The composer
 * had a text box and a template picker and nothing else, so this is new
 * rather than broken.
 *
 * Kept out of the thread file because the thread is already long, and
 * because recording is a state machine — idle, recording, ready to send,
 * cancelled — that reads better with its own file than folded into a
 * component whose main job is drawing bubbles.
 */

/**
 * What a voice note can be recorded as, best first.
 *
 * WhatsApp takes aac, mp4, mpeg, amr and ogg. It does NOT take webm, which
 * is exactly what Chrome's MediaRecorder produces by default — so this asks
 * for a format WhatsApp accepts and, if the browser has none, says so
 * instead of recording something that cannot be delivered.
 *
 * Safari and iOS give `audio/mp4`, which is why this works on the phone the
 * complaint came from.
 */
const VOICE_TYPES = ["audio/mp4", "audio/aac", "audio/mpeg", "audio/ogg;codecs=opus", "audio/ogg"];

function pickVoiceType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const type of VOICE_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return type;
    } catch {
      /* some browsers throw rather than return false */
    }
  }
  return null;
}

function formatSeconds(total: number): string {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export type AttachProps = {
  disabled: boolean;
  busy: boolean;
  onSendFile: (file: File) => Promise<void>;
  onError: (message: string) => void;
};

export function InboxComposerAttach({ disabled, busy, onSendFile, onError }: AttachProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);

  const photoRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const cancelledRef = useRef(false);
  const tickRef = useRef<number | null>(null);

  /* Every track must be stopped, or the phone keeps its microphone light on. */
  const releaseMic = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (tickRef.current !== null) {
      window.clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }, []);

  useEffect(() => releaseMic, [releaseMic]);

  const handlePicked = useCallback(
    async (input: HTMLInputElement | null) => {
      const file = input?.files?.[0];
      if (input) input.value = ""; // so picking the same file twice still fires
      if (!file) return;
      setMenuOpen(false);
      await onSendFile(file);
    },
    [onSendFile],
  );

  const startRecording = useCallback(async () => {
    if (disabled || busy) return;

    const mimeType = pickVoiceType();
    if (!mimeType) {
      onError("This browser cannot record a voice note WhatsApp accepts. Attach an audio file instead.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      cancelledRef.current = false;
      chunksRef.current = [];

      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onstop = () => {
        releaseMic();
        setRecording(false);
        const wasCancelled = cancelledRef.current;
        const parts = chunksRef.current;
        chunksRef.current = [];
        if (wasCancelled || parts.length === 0) return;

        const blob = new Blob(parts, { type: mimeType });
        // A tap that produced almost nothing is a mis-tap, not a message.
        if (blob.size < 1024) return;

        const extension = mimeType.includes("mp4") ? "m4a" : mimeType.includes("ogg") ? "ogg" : "mp3";
        void onSendFile(new File([blob], `voice-note.${extension}`, { type: mimeType.split(";")[0] }));
      };

      recorder.start();
      setRecording(true);
      setSeconds(0);
      tickRef.current = window.setInterval(() => setSeconds((n) => n + 1), 1000);
    } catch {
      releaseMic();
      onError("Microphone access was refused, so a voice note cannot be recorded.");
    }
  }, [busy, disabled, onError, onSendFile, releaseMic]);

  const stopRecording = useCallback((cancel: boolean) => {
    cancelledRef.current = cancel;
    try {
      recorderRef.current?.stop();
    } catch {
      /* already stopped */
    }
  }, []);

  if (recording) {
    return (
      <div className="flex flex-1 items-center gap-2 rounded-full bg-ds-danger-soft px-3 py-2 ring-1 ring-ds-danger-border">
        <span className="flex h-2 w-2 flex-shrink-0 animate-pulse rounded-full bg-ds-danger" aria-hidden="true" />
        <span className="flex-1 text-xs font-bold tabular-nums text-ds-danger">
          Recording {formatSeconds(seconds)}
        </span>
        <button
          type="button"
          onClick={() => stopRecording(true)}
          aria-label="Discard recording"
          className="ds-pressable ds-focusable inline-flex h-8 w-8 items-center justify-center rounded-full text-ds-danger hover:bg-ds-danger-border/40"
        >
          <Trash2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => stopRecording(false)}
          aria-label="Send voice note"
          className="ds-pressable ds-focusable inline-flex h-8 w-8 items-center justify-center rounded-full bg-ds-success text-white"
        >
          <Send className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <>
      {/*
        Two inputs, not one. `capture` on the photo input opens the camera
        straight away on a phone, which is what an operator standing with a
        customer's document actually wants; a single input with a wide accept
        list opens a file browser instead.
      */}
      <input
        ref={photoRef}
        type="file"
        accept="image/jpeg,image/png,video/mp4"
        className="hidden"
        onChange={() => void handlePicked(photoRef.current)}
      />
      <input
        ref={docRef}
        type="file"
        className="hidden"
        onChange={() => void handlePicked(docRef.current)}
      />

      <div className="relative flex-shrink-0">
        {menuOpen && (
          <>
            {/* Tapping anywhere else closes it, as a sheet should. */}
            <button
              type="button"
              aria-label="Close attachment menu"
              className="fixed inset-0 z-10 cursor-default"
              onClick={() => setMenuOpen(false)}
            />
            <div className="absolute bottom-12 left-0 z-20 w-44 overflow-hidden rounded-2xl bg-ds-surface-elevated shadow-ds-lg ring-1 ring-ds-border">
              <button
                type="button"
                onClick={() => photoRef.current?.click()}
                className="ds-pressable ds-focusable flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs font-semibold text-ds-text-primary hover:bg-ds-surface-sunken"
              >
                <ImageIcon className="h-4 w-4 text-ds-primary" aria-hidden="true" />
                Photo or video
              </button>
              <button
                type="button"
                onClick={() => docRef.current?.click()}
                className="ds-pressable ds-focusable flex w-full items-center gap-2.5 border-t border-ds-border px-3 py-2.5 text-left text-xs font-semibold text-ds-text-primary hover:bg-ds-surface-sunken"
              >
                <FileText className="h-4 w-4 text-ds-primary" aria-hidden="true" />
                Document
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void startRecording();
                }}
                className="ds-pressable ds-focusable flex w-full items-center gap-2.5 border-t border-ds-border px-3 py-2.5 text-left text-xs font-semibold text-ds-text-primary hover:bg-ds-surface-sunken"
              >
                <Mic className="h-4 w-4 text-ds-primary" aria-hidden="true" />
                Voice note
              </button>
            </div>
          </>
        )}

        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          disabled={disabled || busy}
          aria-expanded={menuOpen}
          aria-label="Attach a photo, document or voice note"
          title="Attach a photo, document or voice note"
          className={cn(
            "ds-pressable ds-focusable inline-flex h-10 w-10 items-center justify-center rounded-full",
            menuOpen
              ? "bg-ds-primary-soft text-ds-primary"
              : "text-ds-text-muted hover:bg-ds-surface-sunken hover:text-ds-primary",
            (disabled || busy) && "opacity-40",
          )}
        >
          {busy ? <Camera className="h-5 w-5 animate-pulse" /> : <Paperclip className="h-5 w-5" />}
        </button>
      </div>
    </>
  );
}
