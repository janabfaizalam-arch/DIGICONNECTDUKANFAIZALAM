import "server-only";

import { after } from "next/server";

import { processCommunicationOutbox } from "@/lib/communications/processor";

/**
 * Send what was just queued, without making the caller wait for it.
 *
 * The outbox exists so that queueing a message and delivering it are separate
 * jobs: delivery can fail, be retried, be suppressed, and none of that should
 * happen inside the request that pressed the button. But separate was taken to
 * mean later, and until now the only thing that moved a queued row was a cron
 * — so pressing Send meant watching nothing happen for up to ten minutes with
 * no way to tell a slow queue from a broken one.
 *
 * `after` runs the drain once the response has already gone back, so the
 * screen answers immediately and the messages leave a moment later rather than
 * on the next tick of a timer.
 *
 * It is deliberately bounded. A broadcast can be hundreds of rows and this
 * borrows the request's remaining runtime, so it sends what it can and leaves
 * the rest to the cron, which still runs every minute. Claiming is leased in
 * the processor, so a drain overlapping the cron takes different rows rather
 * than sending anything twice.
 */
export function drainOutboxAfterResponse(
  reason: string,
  options?: { batchSize?: number; timeBudgetMs?: number },
): void {
  after(async () => {
    try {
      const summary = await processCommunicationOutbox({
        batchSize: options?.batchSize ?? 30,
        timeBudgetMs: options?.timeBudgetMs ?? 20_000,
      });

      console.info("[outbox-drain] after response", {
        reason,
        claimed: summary.claimed,
        sent: summary.sent,
        retryable: summary.retryable,
        failed: summary.failed,
        configurationRequired: summary.configurationRequired,
      });
    } catch (error) {
      // Never surfaced to the caller — the response has already gone. The rows
      // stay queued and the cron will come for them, so the cost of this
      // failing is a delay, not a lost message.
      console.error("[outbox-drain] failed after response", {
        reason,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}
