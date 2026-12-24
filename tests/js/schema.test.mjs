// The schema and the format guide for AI assistants list the app's shapes, sides
// and so on by hand. These tests fail when the app's lists change, until the
// schema and app/static/chart-format.md are brought up to date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BADGE_TYPES } from "../../app/static/js/badges.js";
import { SIDES } from "../../app/static/js/geometry.js";
import { GROUP_STYLES } from "../../app/static/js/groups.js";
import { BOX_MAX_RIGHT, BOX_MIN_X, BOX_MIN_Y, ORIENTATIONS, portraitMaxRight } from "../../app/static/js/layout.js";
import { CHART_VERSION, MIN_H, MIN_W } from "../../app/static/js/model.js";
import { SHAPES } from "../../app/static/js/shapes.js";
import { SIDE_W } from "../../app/static/js/sidebar.js";
import { MAX_COUNT } from "../../app/static/js/ticks.js";
import { FILE_FORMAT } from "../../app/static/js/transfer.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = JSON.parse(read("../../app/static/schema/chart-v2.json"));
const guide = read("../../app/static/chart-format.md");
const defs = schema.$defs;
const ids = (list) => list.map((item) => item.id);

test("the schema knows this version of the file format", () => {
  assert.equal(schema.properties.format.const, FILE_FORMAT);
  assert.equal(defs.chart.properties.version.const, CHART_VERSION);
  assert.match(schema.$id, new RegExp(`chart-v${CHART_VERSION}\\.json$`));
});

test("the schema's lists match the app's", () => {
  assert.deepEqual(defs.box.properties.shape.enum, ids(SHAPES));
  assert.deepEqual(defs.end.properties.side.enum, SIDES);
  assert.deepEqual(defs.badge.properties.type.enum, ids(BADGE_TYPES));
  assert.deepEqual(defs.group.properties.style.enum, ids(GROUP_STYLES));
  assert.deepEqual(defs.chart.properties.orientation.enum, ORIENTATIONS);
});

test("the schema's limits match the app's", () => {
  assert.equal(defs.count.maximum, MAX_COUNT);
  assert.equal(defs.box.properties.x.minimum, BOX_MIN_X);
  assert.equal(defs.box.properties.y.minimum, BOX_MIN_Y);
  assert.equal(defs.box.properties.w.minimum, MIN_W);
  assert.equal(defs.box.properties.h.minimum, MIN_H);
  assert.equal(defs.box.properties.w.maximum, BOX_MAX_RIGHT - BOX_MIN_X);
});

test("the guide lists every value the app accepts", () => {
  for (const value of [...ids(SHAPES), ...SIDES, ...ids(BADGE_TYPES), ...ids(GROUP_STYLES), ...ORIENTATIONS]) {
    assert.ok(guide.includes(`\`${value}\``), value);
  }
});

test("the guide's limits match the app's", () => {
  for (const limit of [BOX_MIN_X, BOX_MIN_Y, BOX_MAX_RIGHT, BOX_MAX_RIGHT - SIDE_W,
    portraitMaxRight({ sidebar: null }), portraitMaxRight({ sidebar: {} }), MIN_W, MIN_H, MAX_COUNT]) {
    assert.ok(guide.includes(`\`${limit}\``), String(limit));
  }
  assert.ok(guide.includes(`\`"${FILE_FORMAT}"\``));
  assert.ok(guide.includes(`(\`${CHART_VERSION}\`)`));
});
