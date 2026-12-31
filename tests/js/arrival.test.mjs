import { test } from "node:test";
import assert from "node:assert/strict";
import { createArrivals } from "../../app/static/js/arrival.js";

// Lets every promise that's ready run.
const flush = () => new Promise((resolve) => setImmediate(resolve));

// An answer that waits until it's told to finish.
function held() {
  let finish, fail;
  const promise = new Promise((resolve, reject) => { finish = resolve; fail = reject; });
  return { promise, finish, fail };
}

// Pages "#/a" and "#/b" load slowly; "#/" and anything in `pages` don't have to.
function setup(pages = {}) {
  const log = [];
  const loads = {};
  let hash = "#/";
  let answer = true;
  const slow = (at) => ({
    load: () => (loads[at] = held()).promise,
    show: (loaded) => { log.push(`show ${at} ${loaded}`); return { close: () => log.push(`close ${at}`) }; },
    failed: (err) => log.push(`failed ${at} ${err.message}`),
  });
  const arrivals = createArrivals({
    pageAt: (at) => pages[at] || (at === "#/" ? { show: () => { log.push("home"); } } : slow(at)),
    address: {
      current: () => hash,
      go: (to) => { if (to !== hash) { hash = to; arrivals.arrive(); } },
      restore: (to) => { hash = to; log.push(`restore ${to}`); },
    },
    confirmLeave: () => { log.push("ask"); return answer; },
  });
  return {
    arrivals, log, loads,
    at: () => hash,
    // The address changes, but `arrive` hasn't been called yet.
    address(to) { hash = to; },
    async go(to) { hash = to; arrivals.arrive(); await flush(); },
    refuse() { answer = false; },
  };
}

test("a page is shown once it has loaded, and closed on leaving", async () => {
  const { go, loads, log } = setup();
  await go("#/a");
  assert.deepEqual(log, []);
  loads["#/a"].finish("chart");
  await flush();
  await go("#/");
  assert.deepEqual(log, ["show #/a chart", "close #/a", "home"]);
});

test("a page that can't load or be shown says why, then goes home", async () => {
  const bad = { show() { throw new Error("too new"); }, failed: (err) => log.push(err.message) };
  const { go, loads, log, at } = setup({ "#/bad": bad });
  await go("#/a");
  loads["#/a"].fail(new Error("gone"));
  await flush();
  assert.equal(at(), "#/");
  await go("#/bad");
  assert.equal(at(), "#/");
  assert.deepEqual(log, ["failed #/a gone", "home", "too new", "home"]);
});

for (const outcome of ["finish", "fail"]) {
  test(`a load that ends late is dropped (${outcome})`, async () => {
    const { go, loads, log, at } = setup();
    await go("#/a");
    await go("#/b");
    loads["#/b"].finish("second");
    await flush();
    loads["#/a"][outcome](new Error("late"));
    await flush();
    assert.equal(at(), "#/b");
    assert.deepEqual(log, ["show #/b second"]);
  });
}

test("leaving and coming back to the same page still drops the first load", async () => {
  const { go, loads, log } = setup();
  await go("#/a");
  const first = loads["#/a"];
  await go("#/");
  await go("#/a");
  first.finish("old");
  await flush();
  assert.deepEqual(log, ["home"]);
  loads["#/a"].finish("new");
  await flush();
  assert.deepEqual(log, ["home", "show #/a new"]);
});

test("an action's next step is taken when the player is still there", async () => {
  const { arrivals, go, at } = setup();
  await go("#/");
  await arrivals.goAfter(async () => "#/a");
  assert.equal(at(), "#/a");
});

test("an action that finishes late is finished, but moves nobody", async () => {
  const { arrivals, go, at } = setup();
  const work = held();
  let done = false;
  await go("#/");
  const action = arrivals.goAfter(async () => { await work.promise; done = true; return "#/a"; });
  // Away and back again: it's a new visit to the same page.
  await go("#/b");
  await go("#/");
  work.finish();
  await action;
  assert.equal(done, true);
  assert.equal(at(), "#/");
});

test("an address that has changed already counts as having left", async () => {
  const { arrivals, go, address, at } = setup();
  const work = held();
  await go("#/");
  const action = arrivals.goAfter(async () => { await work.promise; return "#/a"; });
  address("#/b");
  work.finish();
  await action;
  assert.equal(at(), "#/b");
});

test("an action that fails rejects and stays put", async () => {
  const { arrivals, go, at } = setup();
  await go("#/");
  await assert.rejects(arrivals.goAfter(async () => { throw new Error("too large"); }), /too large/);
  assert.equal(at(), "#/");
});

// A page with changes to save, whose `leave` is answered by `saving`.
function unsavedPage(log) {
  const saving = held();
  return { saving, page: { show: () => ({ leave: () => saving.promise, close: () => log.push("close") }) } };
}

test("the open page saves before it's left, and later navigation waits for it", async () => {
  const closed = [];
  const { saving, page } = unsavedPage(closed);
  const { go, loads } = setup({ "#/edit": page });
  await go("#/edit");
  await go("#/a");
  await go("#/b");
  assert.deepEqual(closed, []);
  saving.finish(true);
  await flush();
  assert.deepEqual(closed, ["close"]);
  assert.deepEqual(Object.keys(loads), ["#/b"]);
});

test("a page that couldn't save is left only if the player says so", async () => {
  for (const leave of [true, false]) {
    const closed = [];
    const { saving, page } = unsavedPage(closed);
    const t = setup({ "#/edit": page });
    if (!leave) t.refuse();
    await t.go("#/edit");
    await t.go("#/");
    saving.finish(false);
    await flush();
    assert.deepEqual(t.log, leave ? ["ask", "home"] : ["ask", "restore #/edit"]);
    assert.deepEqual(closed, leave ? ["close"] : []);
  }
});

test("coming back while the save is failing stays without asking", async () => {
  const closed = [];
  const { saving, page } = unsavedPage(closed);
  const { go, log } = setup({ "#/edit": page });
  await go("#/edit");
  await go("#/");
  await go("#/edit");
  saving.finish(false);
  await flush();
  assert.deepEqual([...log, ...closed], []);
});
