// The open field: the one text or number field in the editor that the player is
// typing in. What's typed there isn't part of the chart until the field is
// finished, so everything that needs the whole chart (saving, printing, leaving,
// clicking something else) calls finish() first. It never decides what a value
// means: each field brings its own way to read and write the chart.

// `onTyping(typing)` says whether the open field holds something the chart doesn't.
export function createOpenField({ onTyping = () => {} } = {}) {
  let open = null; // The open field: { input, read, write, onClose }.

  // Puts what was typed in the chart, and shows what the chart made of it: a tick
  // count of 50 becomes 20, and a blank lane name goes back to the old one.
  function store({ input, read, write }) {
    const before = read();
    if (before !== null && input.value !== before) {
      write(input.value);
      input.value = read() ?? "";
    }
    onTyping(false);
  }

  function close(keep) {
    if (!open) return;
    const field = open;
    // Closed first: storing and leaving the field can both end up back here.
    open = null;
    if (keep) {
      store(field);
    } else {
      field.input.value = field.read() ?? "";
      onTyping(false);
    }
    field.input.blur();
    field.onClose();
  }

  const finish = () => close(true);
  const cancel = () => close(false);

  return {
    // Makes `input` a field that opens when it gets focus.
    // `read()` returns the chart's value as the field shows it, or null once the
    // thing it belongs to is gone. `write(value)` puts a new value in the chart,
    // or leaves the chart alone if it isn't acceptable. Both must stay tied to the
    // thing the field was made for, whatever is selected by the time they run.
    // `multiline` fields finish on Ctrl/Cmd+Enter instead of Enter.
    // `onClose` runs once the field is finished or cancelled.
    // Returns a function that opens the field right away.
    attach(input, { read, write, multiline = false, onClose = () => {} }) {
      const field = { input, read, write, onClose };
      const start = () => {
        if (open === field) return;
        finish();
        open = field;
      };
      input.addEventListener("focus", start);
      input.addEventListener("input", () => {
        start();
        onTyping(input.value !== read());
      });
      // A number field's arrows change it without leaving it.
      input.addEventListener("change", () => { if (open === field) store(field); });
      input.addEventListener("blur", () => { if (open === field) finish(); });
      input.addEventListener("keydown", (e) => {
        if (open !== field) return;
        if (e.key === "Escape") {
          e.preventDefault();
          cancel();
        } else if (e.key === "Enter" && (!multiline || e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          finish();
        }
      });
      return start;
    },

    // Puts what was typed in the chart and leaves the field.
    finish,

    // Drops what was typed and leaves the field.
    cancel,
  };
}
