export interface LiveSyncEvent {
  type: "report_submitted" | "crew_assigned" | "work_started" | "task_resolved";
  ticketCode?: string;
  label?: string;
  ts: number;
}

const CHANNEL_NAME = "pravah-live-sync";

export function broadcastLiveSync(
  type: LiveSyncEvent["type"],
  meta?: { ticketCode?: string; label?: string }
): void {
  if (typeof window === "undefined") return;
  const payload: LiveSyncEvent = {
    type,
    ticketCode: meta?.ticketCode,
    label: meta?.label,
    ts: Date.now(),
  };
  try {
    if ("BroadcastChannel" in window) {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Non-blocking on restricted webviews
  }
}

export function subscribeLiveSync(
  onEvent: (event: LiveSyncEvent) => void
): () => void {
  if (typeof window === "undefined" || !("BroadcastChannel" in window)) {
    return () => {};
  }
  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = (ev) => {
      if (ev.data && typeof ev.data === "object") {
        onEvent(ev.data as LiveSyncEvent);
      }
    };
  } catch {
    ch = null;
  }
  return () => {
    ch?.close();
  };
}
