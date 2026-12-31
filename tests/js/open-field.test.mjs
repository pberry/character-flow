import { test } from "node:test";
import assert from "node:assert/strict";
import { createOpenField } from "../../app/static/js/open-field.js";

// Stands in for an <input>: like the browser, it fires "change" and then "blur"
// when it's left, and only when it had focus.
class FakeInput extends EventTarget {
  constructor(value) {
    super();
    this.value = value;
    this.focused = false;
  }
  fire(type, props = {}) { this.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), props)); }
  focus() { this.focused = true; this.atFocus = this.value; this.fire("focus"); }
  blur() {
    if (!this.focused) return;
    this.focused = false;
    if (this.value !== this.atFocus) this.fire("change");
    this.fire("blur");
  }
  type(value) { this.value = value; this.fire("input"); }
  press(key, props) { this.fire("keydown", { key, ...props }); }
}

// A lane-name field: blank names are refused, and names are trimmed.
function setup() {
  const typing = [];
  const fields = createOpenField({ onTyping: (t) => typing.push(t) });
  const writes = [];
  const add = (lane, options = {}) => {
    const input = new FakeInput(lane.name);
    const open = fields.attach(input, {
      read: () => (lane.gone ? null : lane.name),
      write: (value) => { writes.push(value); if (value.trim()) lane.name = value.trim(); },
      ...options,
    });
    return { input, open };
  };
  const lane = { name: "Attack" };
  return { fields, typing, writes, add, lane, ...add(lane), isTyping: () => typing.at(-1) ?? false };
}

test("finishing puts what was typed in the chart, once, and leaves the field", () => {
  const { fields, input, lane, writes, isTyping } = setup();
  input.focus();
  input.type("Attack!");
  assert.equal(isTyping(), true);
  assert.equal(lane.name, "Attack");
  fields.finish();
  assert.equal(lane.name, "Attack!");
  assert.equal(input.focused, false);
  assert.equal(isTyping(), false);
  fields.finish();
  assert.deepEqual(writes, ["Attack!"]);
});

test("leaving the field finishes it", () => {
  const { input, lane, writes, isTyping } = setup();
  input.focus();
  input.type("Attack!");
  input.blur();
  assert.equal(lane.name, "Attack!");
  assert.deepEqual(writes, ["Attack!"]);
  assert.equal(isTyping(), false);
});

test("nothing is written when nothing changed", () => {
  const { fields, input, writes, isTyping } = setup();
  fields.finish();
  input.focus();
  input.type("Attack!");
  input.type("Attack");
  assert.equal(isTyping(), false);
  fields.finish();
  assert.deepEqual(writes, []);
});

test("Escape drops what was typed and shows the chart's value", () => {
  const { input, lane, writes, isTyping } = setup();
  input.focus();
  input.type("Oops");
  input.press("Escape");
  assert.equal(input.value, "Attack");
  assert.equal(input.focused, false);
  assert.equal(lane.name, "Attack");
  assert.deepEqual(writes, []);
  assert.equal(isTyping(), false);
});

test("Enter finishes a one-line field", () => {
  const { input, lane } = setup();
  input.focus();
  input.type("Attack!");
  input.press("Enter");
  assert.equal(lane.name, "Attack!");
  assert.equal(input.focused, false);
});

test("Enter stays in a multiline field, and Ctrl or Cmd with Enter finishes it", () => {
  for (const props of [{ ctrlKey: true }, { metaKey: true }]) {
    const { add } = setup();
    const box = { name: "Greataxe" };
    const { input } = add(box, { multiline: true });
    input.focus();
    input.type("Greataxe, reckless");
    input.press("Enter");
    assert.equal(box.name, "Greataxe");
    assert.equal(input.focused, true);
    input.press("Enter", props);
    assert.equal(box.name, "Greataxe, reckless");
  }
});

test("a value the chart refuses or tidies up shows as the chart has it", () => {
  const { fields, input, lane } = setup();
  input.focus();
  input.type("  ");
  fields.finish();
  assert.equal(input.value, "Attack");
  input.focus();
  input.type(" Move ");
  fields.finish();
  assert.equal(input.value, "Move");
  assert.equal(lane.name, "Move");
});

test("a number field's arrows store each step without leaving the field", () => {
  const { input, writes, isTyping } = setup();
  input.focus();
  input.type("1");
  input.fire("change");
  assert.equal(input.focused, true);
  assert.equal(isTyping(), false);
  input.type("2");
  input.fire("change");
  input.blur();
  assert.deepEqual(writes, ["1", "2"]);
});

test("opening another field finishes the first one for its own lane", () => {
  const { add, input, lane } = setup();
  const other = { name: "Reactions" };
  const second = add(other);
  input.focus();
  input.type("Attack!");
  second.open();
  assert.equal(lane.name, "Attack!");
  assert.equal(other.name, "Reactions");
  assert.equal(input.focused, false);
});

test("typing for something that's gone is dropped", () => {
  const { fields, input, lane, writes, isTyping } = setup();
  input.focus();
  input.type("Attack!");
  lane.gone = true;
  fields.finish();
  assert.deepEqual(writes, []);
  assert.equal(isTyping(), false);
});

test("onClose runs once, however the field is closed", () => {
  for (const how of ["finish", "cancel"]) {
    const { fields, add } = setup();
    let closed = 0;
    const { input } = add({ name: "Greataxe" }, { onClose: () => { closed++; input.blur(); fields.finish(); } });
    input.focus();
    input.type("Longsword");
    fields[how]();
    assert.equal(closed, 1);
  }
});
