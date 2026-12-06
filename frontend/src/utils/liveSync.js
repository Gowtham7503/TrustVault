const CHANNEL_NAME = "trustvault_live_sync";
const STORAGE_KEY = "tv_live_sync_ts";
const LOCAL_EVENT = "trustvault:live-sync";

function getChannel() {
  if (typeof window === "undefined" || typeof window.BroadcastChannel !== "function") {
    return null;
  }
  try {
    return new window.BroadcastChannel(CHANNEL_NAME);
  } catch {
    return null;
  }
}

export function emitLiveSync(detail = {}) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(LOCAL_EVENT, { detail }));
  } catch {
    // Ignore custom event errors
  }

  const ch = getChannel();
  if (ch) {
    try {
      ch.postMessage({ ...detail, ts: Date.now() });
    } catch {
      // Ignore postMessage errors
    } finally {
      ch.close();
    }
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, String(Date.now()));
  } catch {
    // Ignore restricted localStorage contexts
  }
}

/**
 * Subscribe a callback to instant cross-tab/in-tab live sync events, focus/visibility
 * wakeups, and active visible-tab polling with an in-flight overlap guard.
 */
export function subscribeLivePolling(
  callback,
  { intervalMs = 1500, enabled = true, immediate = false } = {}
) {
  if (!enabled || typeof window === "undefined") return () => {};

  let active = true;
  let inFlight = false;

  const runSync = async () => {
    if (!active || inFlight || document.hidden) return;
    inFlight = true;
    try {
      await callback();
    } finally {
      inFlight = false;
    }
  };

  if (immediate) {
    runSync();
  }

  const onVisibleOrSignal = () => {
    if (!document.hidden) runSync();
  };

  const onStorage = (e) => {
    if (e.key === STORAGE_KEY && !document.hidden) {
      runSync();
    }
  };

  const ch = getChannel();
  if (ch) {
    ch.addEventListener("message", onVisibleOrSignal);
  }

  const timer = window.setInterval(runSync, intervalMs);
  window.addEventListener("focus", onVisibleOrSignal);
  window.addEventListener("online", onVisibleOrSignal);
  window.addEventListener(LOCAL_EVENT, onVisibleOrSignal);
  window.addEventListener("storage", onStorage);
  document.addEventListener("visibilitychange", onVisibleOrSignal);

  return () => {
    active = false;
    window.clearInterval(timer);
    window.removeEventListener("focus", onVisibleOrSignal);
    window.removeEventListener("online", onVisibleOrSignal);
    window.removeEventListener(LOCAL_EVENT, onVisibleOrSignal);
    window.removeEventListener("storage", onStorage);
    document.removeEventListener("visibilitychange", onVisibleOrSignal);
    if (ch) {
      ch.removeEventListener("message", onVisibleOrSignal);
      ch.close();
    }
  };
}
