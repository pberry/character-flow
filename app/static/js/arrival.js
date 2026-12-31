// Decides which page is open. It asks the open page before leaving it, loads the
// next one, and drops whatever comes back late: a page, its error message, or a
// finished action's next step, when the player has gone somewhere else since. It
// never touches the page or the browser's address itself, so it's tested without one.

// `pageAt(hash)` describes the page at an address: { load, show, failed }.
//   load()       optional; fetches what the page needs.
//   show(loaded) draws the page. Returns { leave, close }, both optional: `leave`
//                saves what's left and says whether everything was saved, and
//                `close` unhooks the page.
//   failed(err)  tells the player why load or show didn't work. They then go home.
// `address` is { current(), go(hash), restore(hash) }: `restore` puts back the
// address of a page the player decided to stay on.
// `confirmLeave()` asks whether to leave without the changes that couldn't be saved.
export function createArrivals({ pageAt, address, confirmLeave, home = "#/" }) {
  let page = null;
  let shownHash = "";
  let leaving = false;
  let arrivals = 0; // Goes up each time a page is opened.

  // Returns a function that says whether the player has gone somewhere else since.
  // The address changes a moment before `arrive` hears of it, so that counts too.
  function departure() {
    const mine = arrivals;
    const from = address.current();
    return () => mine !== arrivals || address.current() !== from;
  }

  async function mayLeave() {
    if (!page?.leave) return true;
    leaving = true;
    const saved = await page.leave();
    leaving = false;
    if (saved) return true;
    if (address.current() === shownHash) return false;
    if (confirmLeave()) return true;
    address.restore(shownHash);
    return false;
  }

  return {
    // Opens the page at the current address. Call it whenever the address changes.
    async arrive() {
      // While the open page is still saving, later navigation waits; the address is read again after.
      if (leaving || !(await mayLeave())) return;
      page?.close?.();
      page = null;
      shownHash = address.current();
      arrivals++;

      const isLate = departure();
      const { load, show, failed } = pageAt(shownHash);
      try {
        const loaded = load && await load();
        if (isLate()) return;
        page = show(loaded) || null;
      } catch (err) {
        if (isLate()) return;
        failed?.(err);
        address.go(home);
      }
    },

    // Does something slow, then goes to the address it returns, unless the player has
    // left by then. The work itself is always finished. Rejects if it fails.
    async goAfter(work) {
      const isLate = departure();
      const hash = await work();
      if (!isLate()) address.go(hash);
    },
  };
}
