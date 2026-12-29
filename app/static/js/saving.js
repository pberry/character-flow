// Saves one open chart. It knows what hasn't reached the server yet, saves it
// shortly after the last edit, one request at a time, and tries again after
// failures that can clear up by themselves. It never touches the page: the
// editor reports edits and shows the state, and the router asks whether it's
// safe to leave.

export const AUTOSAVE_MS = 2000;
export const RETRY_MS = 5000; // Doubles after each failure, up to the maximum.
export const MAX_RETRY_MS = 60000;
export const LEAVE_WAIT_MS = 5000;

// No status means the request never got an answer: offline, or a dropped
// connection. Other refusals (deleted, too large) would only be refused again.
const canClearUp = (err) => !err.status || err.status >= 500 || err.status === 408 || err.status === 429;

// `send(fields)` sends { data } or { name } to the server, and rejects on failure.
// `onState({ kind, reason })` gets "saved", "unsaved", "saving", "retrying" or "failed".
export function createSaver(chart, { send, onState = () => {}, clock = globalThis }) {
  let pending = false; // Edits that no request has picked up yet, or whose request failed.
  let sending = false;
  let typing = false;
  let failure = null; // The last save's failure, until one works: { retrying, reason }.
  let retryMs = RETRY_MS;
  let timer = null;
  let closed = false;
  let queue = Promise.resolve();

  const hasUnsaved = () => pending || sending || typing;

  function report() {
    if (closed) return;
    if (sending) onState({ kind: "saving" });
    else if (failure) onState({ kind: failure.retrying ? "retrying" : "failed", reason: failure.reason });
    else onState({ kind: hasUnsaved() ? "unsaved" : "saved" });
  }

  function saveIn(ms) {
    clock.clearTimeout(timer);
    timer = clock.setTimeout(save, ms);
  }

  async function attempt() {
    if (!pending || closed) return;
    pending = false;
    sending = true;
    report();
    try {
      await send({ data: chart });
      failure = null;
      retryMs = RETRY_MS;
    } catch (err) {
      pending = true;
      failure = { retrying: canClearUp(err), reason: err.message };
      if (failure.retrying && !closed) {
        saveIn(retryMs);
        retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
      }
    }
    sending = false;
    report();
  }

  function save() {
    clock.clearTimeout(timer);
    queue = queue.then(attempt);
    return queue;
  }

  return {
    hasUnsaved,

    // The chart changed.
    edited() {
      pending = true;
      saveIn(AUTOSAVE_MS);
      report();
    },

    // Whether text is being typed that isn't part of the chart yet.
    setTyping(value) {
      if (typing === value) return;
      typing = value;
      report();
    },

    // Always sends the chart, in case it changed without being reported.
    saveNow() {
      pending = true;
      return save();
    },

    // The browser is back online: no need to wait for the next try.
    retryNow() {
      if (pending && failure?.retrying) save();
    },

    // Waits its turn behind a save, so answers arrive in order. Rejects on failure.
    rename(name) {
      const renamed = queue.then(() => send({ name }));
      queue = renamed.catch(() => {});
      return renamed;
    },

    // Saves what's left and says whether everything reached the server. Doesn't
    // wait long for a request that hangs.
    async settle() {
      if (pending) save();
      if (hasUnsaved()) {
        let giveUp;
        await Promise.race([queue, new Promise((resolve) => { giveUp = clock.setTimeout(resolve, LEAVE_WAIT_MS); })]);
        clock.clearTimeout(giveUp);
      }
      return !hasUnsaved();
    },

    // Stops saving, and drops whatever is still unsaved.
    close() {
      closed = true;
      clock.clearTimeout(timer);
    },
  };
}
