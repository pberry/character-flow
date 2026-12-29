import { test } from "node:test";
import assert from "node:assert/strict";
import { AUTOSAVE_MS, LEAVE_WAIT_MS, MAX_RETRY_MS, RETRY_MS, createSaver } from "../../app/static/js/saving.js";

// Lets every promise that's ready run.
const flush = () => new Promise((resolve) => setImmediate(resolve));

function fakeClock() {
  let now = 0, nextId = 1;
  const timers = new Map();
  return {
    setTimeout(fn, ms) { timers.set(nextId, { fn, at: now + ms }); return nextId++; },
    clearTimeout(id) { timers.delete(id); },
    get waiting() { return timers.size; },
    async tick(ms) {
      now += ms;
      for (const [id, t] of [...timers]) if (t.at <= now && timers.delete(id)) t.fn();
      await flush();
    },
  };
}

// A saver whose server answers with whatever `server.answer` does.
function setup() {
  const chart = { n: 0 };
  const clock = fakeClock();
  const server = { answer: async () => {}, got: [] };
  const states = [];
  const saver = createSaver(chart, {
    clock,
    onState: (s) => states.push(s),
    send: (fields) => { server.got.push(structuredClone(fields)); return server.answer(); },
  });
  const edit = () => { chart.n++; saver.edited(); };
  return { chart, clock, server, saver, states, edit, state: () => states.at(-1) };
}

const offline = async () => { throw new TypeError("Failed to fetch"); };
const refuse = (status, message) => async () => { throw Object.assign(new Error(message), { status }); };
// An answer that waits until it's told to finish.
function held() {
  let finish, fail;
  const promise = new Promise((resolve, reject) => { finish = resolve; fail = reject; });
  return { answer: () => promise, finish, fail };
}

test("edits are saved once, after the last one", async () => {
  const { clock, server, saver, edit, state } = setup();
  edit();
  await clock.tick(AUTOSAVE_MS - 1);
  edit();
  await clock.tick(AUTOSAVE_MS - 1);
  assert.equal(server.got.length, 0);
  assert.equal(state().kind, "unsaved");
  await clock.tick(1);
  assert.deepEqual(server.got, [{ data: { n: 2 } }]);
  assert.equal(state().kind, "saved");
  assert.equal(saver.hasUnsaved(), false);
});

test("a chart is unsaved while its save is still on the way", async () => {
  const { server, saver, edit, state } = setup();
  const save = held();
  server.answer = save.answer;
  edit();
  saver.saveNow();
  await flush();
  assert.equal(state().kind, "saving");
  assert.equal(saver.hasUnsaved(), true);
  save.finish();
  await flush();
  assert.equal(saver.hasUnsaved(), false);
});

test("an edit during a save is saved after it, never at the same time", async () => {
  const { clock, server, saver, edit, state } = setup();
  const first = held();
  server.answer = first.answer;
  edit();
  saver.saveNow();
  await flush();
  edit();
  await clock.tick(AUTOSAVE_MS);
  assert.equal(server.got.length, 1);
  server.answer = async () => {};
  first.finish();
  await flush();
  assert.deepEqual(server.got.map((g) => g.data.n), [1, 2]);
  assert.equal(state().kind, "saved");
});

test("an edit made during a save that works stays unsaved until its own save", async () => {
  const { server, saver, edit, state } = setup();
  const first = held();
  server.answer = first.answer;
  saver.saveNow();
  await flush();
  edit();
  first.finish();
  await flush();
  assert.equal(state().kind, "unsaved");
  assert.equal(saver.hasUnsaved(), true);
});

test("saveNow sends the chart even when no edit was reported", async () => {
  const { server, saver } = setup();
  await saver.saveNow();
  assert.equal(server.got.length, 1);
});

test("a failed save is not safe to leave, and nothing is lost by staying", async () => {
  const { clock, server, saver, edit, state } = setup();
  server.answer = offline;
  edit();
  assert.equal(await saver.settle(), false);
  assert.equal(saver.hasUnsaved(), true);
  assert.equal(state().kind, "retrying");
  server.answer = async () => {};
  await clock.tick(RETRY_MS);
  assert.deepEqual(server.got.at(-1), { data: { n: 1 } });
  assert.equal(state().kind, "saved");
  assert.equal(await saver.settle(), true);
});

test("settling saves the last edit without waiting for autosave", async () => {
  const { server, saver, edit } = setup();
  edit();
  assert.equal(await saver.settle(), true);
  assert.equal(server.got.length, 1);
  assert.equal(await saver.settle(), true);
  assert.equal(server.got.length, 1, "nothing left to send");
});

test("settling gives up on a save that hangs", async () => {
  const { clock, server, saver, edit } = setup();
  server.answer = held().answer;
  edit();
  let safe = null;
  saver.settle().then((v) => { safe = v; });
  await flush();
  await clock.tick(LEAVE_WAIT_MS - 1);
  assert.equal(safe, null);
  await clock.tick(1);
  assert.equal(safe, false);
});

test("retries wait longer each time, up to a limit, and start over after one works", async () => {
  const { clock, server, saver, edit } = setup();
  const fails = async (wait) => {
    const before = server.got.length;
    await clock.tick(wait - 1);
    assert.equal(server.got.length, before, `waits ${wait}`);
    await clock.tick(1);
    assert.equal(server.got.length, before + 1, `retries at ${wait}`);
  };
  server.answer = refuse(503, "out of space");
  edit();
  await fails(AUTOSAVE_MS);
  for (const wait of [5000, 10000, 20000, 40000, MAX_RETRY_MS, MAX_RETRY_MS]) await fails(wait);
  server.answer = async () => {};
  await saver.saveNow();
  server.answer = offline;
  await saver.saveNow();
  await fails(RETRY_MS);
});

test("back online, a waiting retry happens at once", async () => {
  const { server, saver, edit, state } = setup();
  server.answer = offline;
  edit();
  await saver.settle();
  server.answer = async () => {};
  saver.retryNow();
  await flush();
  assert.equal(state().kind, "saved");
  saver.retryNow();
  await flush();
  assert.equal(server.got.length, 2, "nothing to retry");
});

for (const [status, reason] of [[404, "not found"], [413, "chart is too large"]]) {
  test(`a refusal that won't clear up (${status}) isn't retried until the next edit`, async () => {
    const { clock, server, saver, edit, state } = setup();
    server.answer = refuse(status, reason);
    edit();
    await clock.tick(AUTOSAVE_MS);
    assert.deepEqual(state(), { kind: "failed", reason });
    assert.equal(clock.waiting, 0);
    saver.retryNow();
    await flush();
    assert.equal(server.got.length, 1);
    edit();
    assert.equal(state().kind, "failed", "the reason stays up while they fix it");
    server.answer = async () => {};
    await clock.tick(AUTOSAVE_MS);
    assert.equal(state().kind, "saved");
  });
}

test("text being typed counts as unsaved but isn't sent", async () => {
  const { server, saver, state } = setup();
  saver.setTyping(true);
  assert.equal(state().kind, "unsaved");
  assert.equal(saver.hasUnsaved(), true);
  assert.equal(await saver.settle(), false);
  saver.setTyping(false);
  assert.equal(state().kind, "saved");
  assert.equal(server.got.length, 0);
});

test("a rename waits for the save before it, and its failure doesn't stop later saves", async () => {
  const { server, saver, edit } = setup();
  const save = held();
  server.answer = save.answer;
  edit();
  saver.saveNow();
  const renamed = saver.rename("Brakka");
  await flush();
  assert.equal(server.got.length, 1);
  server.answer = refuse(400, "name cannot be empty");
  save.finish();
  await assert.rejects(renamed, /name cannot be empty/);
  assert.deepEqual(server.got[1], { name: "Brakka" });
  server.answer = async () => {};
  edit();
  assert.equal(await saver.settle(), true);
});

test("after closing, nothing more is sent or reported", async () => {
  const { clock, server, saver, states, edit } = setup();
  const save = held();
  server.answer = save.answer;
  edit();
  saver.saveNow();
  await flush();
  saver.close();
  const reported = states.length;
  save.fail(new TypeError("Failed to fetch"));
  await flush();
  await clock.tick(MAX_RETRY_MS);
  assert.equal(server.got.length, 1);
  assert.equal(states.length, reported);
});
