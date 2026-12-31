// Reads a chart's data, from a file or from the server, into a chart the app can use.
// Every rule of the format is here once, with what happens when it's broken:
//   a problem  can't be fixed without guessing, e.g. a box with no position
//   a repair   was fixed, by filling in, changing, or leaving out as little as possible
// Importing refuses a file with problems and tells the player about repairs. A chart
// that's already stored is opened as well as it can be, without a word: what a problem
// leaves missing is filled in, and left out only when there's nothing sensible to fill
// in, since the next save makes that permanent.
//
// Leaving out something optional isn't worth mentioning, and neither are fields this
// code doesn't know: they're kept, on every part of the chart, since a later release
// may have added them.

import { badgeType } from "./badges.js";
import { isColor } from "./colors.js";
import { SIDES } from "./geometry.js";
import { GROUP_STYLES } from "./groups.js";
import { BOX_MIN_X, BOX_MIN_Y, ORIENTATIONS } from "./layout.js";
import {
  CHART_VERSION, MIN_H, MIN_W, NEW_LANE, defaultCharacter, defaultLanes, newChart, nextId, pullOntoPage, shapeSize, tickMinHeight,
} from "./model.js";
import { isShape } from "./shapes.js";
import { clampCount } from "./ticks.js";

export const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const isText = (v) => typeof v === "string";
const isId = (v) => isText(v) && v !== "";
// A value from the data, short enough to quote in a message.
export const quote = (v) => {
  const text = JSON.stringify(v) ?? String(v);
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
};

// The text in a value that should have been text, or null when words would be lost.
function asText(v, separator = ", ") {
  if (isText(v)) return v;
  if (Number.isFinite(v)) return String(v);
  if (Array.isArray(v) && v.length && v.every((part) => isText(part) || Number.isFinite(part))) return v.join(separator);
  return null;
}
const isScore = (v) => Number.isFinite(v) || (isText(v) && v.trim() !== "" && Number.isFinite(Number(v)));

const CHARACTER_LISTS = [["abilities", "ability"], ["weapons", "weapon"], ["spells", "spell"], ["features", "feature"]];

// Collects findings instead of stopping at the first one. A list that's missing is
// one problem: things that refer to it aren't reported as well.
class Reader {
  problems = [];
  repairs = [];

  // A rule that can't be repaired. Returns whether it holds.
  need(ok, problem) {
    if (!ok) this.problems.push(problem);
    return Boolean(ok);
  }

  repaired(what) {
    this.repairs.push(what);
  }

  // Reads each object in a list, with a name to call it by in messages. Returns
  // null when there's no list.
  list(list, label, read) {
    if (!this.need(Array.isArray(list), `its ${label} list is missing`)) return null;
    return this.each(list, label, read, (name) => this.need(false, `${name} is unreadable`));
  }

  each(list, label, read, unreadable) {
    const out = [];
    list.forEach((item, i) => {
      const name = `${label} ${i + 1}`;
      if (!isObject(item)) unreadable(name);
      else out.push(read({ ...item }, isId(item.id) ? `${name} (${item.id})` : name));
    });
    return out.filter(Boolean);
  }

  // For lists whose broken parts can be left out without breaking the rest.
  optionalList(list, label, read) {
    return this.each(list, label, read, (name) => this.repaired(`${name} was unreadable, so it was left out`));
  }

  // Others refer to these, so a repeated id is a problem. The first thing with it keeps
  // it. (A missing one has been reported with the thing itself.)
  fixedIds(items, label, prefix) {
    const seen = new Set();
    const repeated = new Set();
    for (const item of items) {
      if (isId(item.id) && !seen.has(item.id)) {
        seen.add(item.id);
        continue;
      }
      if (isId(item.id)) repeated.add(item.id);
      item.id = nextId(prefix, items);
      seen.add(item.id);
    }
    for (const id of repeated) this.need(false, `its ${label} id ${quote(id)} is used more than once`);
  }

  // Nothing refers to these, so a missing or repeated id is replaced with a new one.
  freeIds(items, label, prefix) {
    const seen = new Set();
    for (const item of items) {
      if (!isId(item.id) || seen.has(item.id)) {
        const old = item.id;
        item.id = nextId(prefix, items);
        this.repaired(isId(old)
          ? `more than one ${label} had the id ${quote(old)}, so one is now ${item.id}`
          : `${label.startsWith("arrow") ? "an" : "a"} ${label} had no id, so it's now ${item.id}`);
      }
      seen.add(item.id);
    }
  }

  // Optional text on a thing. `phrase` is what to call it when it isn't text.
  text(item, key, name, phrase, separator) {
    const old = item[key];
    if (isText(old)) return;
    const text = asText(old, separator);
    if (old != null) this.repaired(`${name} had ${phrase}, ${quote(old)}, so it ${text === null ? "has none" : `now has ${quote(text)}`}`);
    item[key] = text ?? ""; // Not left out, or a default would take its place.
  }

  // ---- parts of a chart ----------------------------------------------------

  character(data) {
    const character = { ...defaultCharacter(), ...(isObject(data) ? data : {}) };
    const readable = this.need(isObject(data), "its character is missing");
    this.text(character, "name", "the character", "a name that isn't text");
    this.text(character, "class", "the character", "a class that isn't text");
    if (!Number.isInteger(character.level)) this.text(character, "level", "the character", "a level that isn't a whole number or text");
    this.text(character, "notes", "the character", "notes that aren't text", "\n");
    for (const [key, label] of CHARACTER_LISTS) {
      if (readable) {
        const items = this.list(data[key], label, (item, name) => {
          this.need(isText(item.name), `${name} has no name`);
          item.name = asText(item.name) ?? "";
          if (key === "abilities") this.score(item, name);
          else this.text(item, "notes", name, "notes that aren't text", "\n");
          return item;
        });
        if (items) character[key] = items;
      }
      if (!Array.isArray(character[key])) character[key] = [];
    }
    return character;
  }

  score(ability, name) {
    if (isScore(ability.score)) return;
    if (ability.score != null) this.repaired(`${name} had a score that isn't a number, ${quote(ability.score)}, so it's now 10`);
    ability.score = 10;
  }

  // Valid badges with trimmed text. `item` is a box, lane, or tracker item.
  badges(item, name) {
    if (item.badges != null && !Array.isArray(item.badges)) this.repaired(`${name}'s badges were unreadable, so they were left out`);
    const badges = Array.isArray(item.badges) ? item.badges : [];
    item.badges = badges.flatMap((badge) => {
      if (!isObject(badge)) this.repaired(`${name} had an unreadable badge, which was left out`);
      else if (!badgeType(badge.type)) this.repaired(`${name} had a badge of an unknown type, ${quote(badge.type)}, which was left out`);
      else if (!isText(badge.text) || !badge.text.trim()) this.repaired(`${name} had a ${badge.type} badge with no text, which was left out`);
      else return [this.color({ ...badge, text: badge.text.trim() }, `${name}'s badge ${quote(badge.text)}`)];
      return [];
    });
    return item;
  }

  // The color of something that has to have one.
  ownColor(item, name, usual, now) {
    if (isColor(item.color)) return;
    if (item.color != null) this.repaired(`${name} had a color that isn't valid, ${quote(item.color)}, so it has ${now}`);
    item.color = usual;
  }

  // An optional color.
  color(item, name) {
    if (isColor(item.color)) return item;
    if (item.color != null) this.repaired(`${name} had a color that isn't valid, ${quote(item.color)}, so it has the usual one`);
    delete item.color;
    return item;
  }

  // Tick circles.
  count(item, name) {
    const count = clampCount(item.count);
    if (item.count != null && item.count !== count) this.repaired(`${name} had ${quote(item.count)} tick circles, so it now has ${count}`);
    return count;
  }

  lanes(data) {
    const lanes = this.list(data, "lane", (lane, name) => {
      this.need(isId(lane.id) && isText(lane.name) && lane.color != null, `${name} is incomplete`);
      lane.name = asText(lane.name) ?? "";
      this.ownColor(lane, name, NEW_LANE.color, "the usual one");
      return this.badges(lane, name);
    });
    if (!lanes) return null;
    this.need(data.length > 0, "it has no lanes");
    this.fixedIds(lanes, "lane", "l");
    return lanes;
  }

  // `readable` is false when the lanes had to be made up.
  boxes(data, lanes, readable) {
    const laneColors = new Map(lanes.map((l) => [l.id, l.color]));
    const boxes = this.list(data, "box", (box, name) => {
      this.need(isId(box.id), `${name} has no id`);
      if (!laneColors.has(box.lane)) {
        if (readable) this.need(false, `${name} is in lane ${quote(box.lane)}, which doesn't exist`);
        box.lane = lanes[0].id;
      }
      this.need(Number.isFinite(box.x) && Number.isFinite(box.y), `${name} has no position`);
      this.need(box.w > 0 && box.h > 0 && Number.isFinite(box.w) && Number.isFinite(box.h), `${name} has no size`);
      this.need(isText(box.text) && box.color != null, `${name} is incomplete`);
      box.text = asText(box.text, "\n") ?? "";
      this.ownColor(box, name, laneColors.get(box.lane), "its lane's");

      if (!isShape(box.shape)) {
        if (box.shape != null) this.repaired(`${name} had an unknown shape, ${quote(box.shape)}, so it's now a rectangle`);
        box.shape = "rect";
      }
      this.place(box, name);
      this.badges(box, name);
      box.count = this.count(box, name);
      if (!box.count) delete box.count;
      else if (box.h < tickMinHeight(box)) {
        box.h = tickMinHeight(box);
        this.repaired(`${name} was too short for its tick circles, so it's now taller`);
      }
      return box;
    });
    if (boxes) this.fixedIds(boxes, "box", "b");
    return boxes;
  }

  // Where a box is and how big. The page's right edge comes later, in fitPage.
  place(box, name) {
    if (!Number.isFinite(box.x)) box.x = BOX_MIN_X;
    if (!Number.isFinite(box.y)) box.y = BOX_MIN_Y;
    const usual = shapeSize(box.shape);
    for (const side of ["w", "h"]) if (!(Number.isFinite(box[side]) && box[side] > 0)) box[side] = usual[side];
    if (box.x < BOX_MIN_X || box.y < BOX_MIN_Y) {
      box.x = Math.max(box.x, BOX_MIN_X);
      box.y = Math.max(box.y, BOX_MIN_Y);
      this.repaired(`${name} was off the page, so it's been moved in`);
    }
    if (box.w < MIN_W || box.h < MIN_H) {
      box.w = Math.max(box.w, MIN_W);
      box.h = Math.max(box.h, MIN_H);
      this.repaired(`${name} was too small, so it's now bigger`);
    }
  }

  // `boxIds` is null when the boxes couldn't be read.
  edges(data, boxIds) {
    const taken = new Set();
    const edges = this.list(data, "arrow", (edge, name) => {
      let joined = true;
      for (const [key, word, usual] of [["from", "start", "right"], ["to", "end", "left"]]) {
        const end = edge[key];
        if (!this.need(isObject(end), `${name} has no ${word} (${key})`)) {
          joined = false;
          continue;
        }
        if (!boxIds) joined = false;
        else if (!this.need(boxIds.has(end.box), `${name}'s ${word} is box ${quote(end.box)}, which doesn't exist`)) joined = false;
        this.need(SIDES.includes(end.side), `${name}'s ${word} side ${quote(end.side)} isn't one of ${SIDES.join(", ")}`);
        if (!SIDES.includes(end.side)) edge[key] = { ...end, side: usual };
      }
      this.text(edge, "label", name, "a label that isn't text");
      return joined && this.allowed(edge, name, taken) && edge;
    }) || [];
    this.freeIds(edges, "arrow", "e");
    return edges;
  }

  // Whether the editor would allow this arrow, given the places already `taken`.
  allowed({ from, to, label }, name, taken) {
    const called = label ? `${name}, labeled ${quote(label)},` : name;
    const place = JSON.stringify([from.box, from.side, to.box, to.side]);
    if (from.box === to.box) this.repaired(`${called} joined a box to itself, so it was left out`);
    else if (taken.has(place)) this.repaired(`${called} joined the same sides of the same boxes as another, so it was left out`);
    else return Boolean(taken.add(place));
    return false;
  }

  sidebar(data) {
    if (data == null || !this.need(isObject(data), "its tracker column is unreadable")) return null;
    if (!Array.isArray(data.sections)) this.repaired("its tracker column had no sections, so it's empty");
    const sections = this.optionalList(Array.isArray(data.sections) ? data.sections : [], "tracker section", (section, name) => {
      if (!isText(section.name) || !section.name.trim()) {
        this.repaired(`${name} had no name, so it's now "Section"`);
        section.name = "Section";
      }
      if (!Array.isArray(section.items)) this.repaired(`${name} had no items, so it's empty`);
      section.items = this.optionalList(Array.isArray(section.items) ? section.items : [], `${name}'s item`, (item, itemName) => {
        if (!isText(item.text)) {
          this.repaired(`${itemName} had no text, so it's blank`);
          item.text = "";
        }
        item.count = this.count(item, itemName);
        return this.color(this.badges(item, itemName), itemName);
      });
      return section;
    });
    this.freeIds(sections, "tracker section", "s");
    this.freeIds(sections.flatMap((s) => s.items), "tracker item", "t");
    return { ...data, sections };
  }

  groups(data, boxIds) {
    if (data === undefined || !this.need(Array.isArray(data), "its groups are unreadable")) return [];
    const groups = this.optionalList(data, "group", (group, name) => {
      const listed = Array.isArray(group.boxes) ? group.boxes : [];
      group.boxes = [...new Set(listed)].filter((id) => boxIds.has(id));
      if (!group.boxes.length) {
        this.repaired(`${name} had no boxes that exist, so it was left out`);
        return null;
      }
      for (const id of new Set(listed)) {
        if (!boxIds.has(id)) this.repaired(`${name} listed box ${quote(id)}, which doesn't exist, so that was left out`);
      }
      if (group.label != null && !isText(group.label)) this.repaired(`${name} had a label that isn't text, ${quote(group.label)}, so it has none`);
      if (!isText(group.label)) group.label = "";
      if (!GROUP_STYLES.some((s) => s.id === group.style)) {
        if (group.style != null) this.repaired(`${name} had an unknown style, ${quote(group.style)}, so it's now a bracket`);
        group.style = "bracket";
      }
      return group;
    });
    this.freeIds(groups, "group", "g");
    return groups;
  }

  chart(data) {
    const chart = { ...newChart(), ...data };
    this.need(data.version === CHART_VERSION, `it has an unknown chart version (${quote(data.version)}; it should be ${CHART_VERSION})`);
    chart.version = CHART_VERSION;
    chart.character = this.character(data.character);
    const lanes = this.lanes(data.lanes);
    chart.lanes = lanes?.length ? lanes : defaultLanes().map((lane) => this.badges(lane));
    const boxes = this.boxes(data.boxes, chart.lanes, Boolean(lanes));
    chart.boxes = boxes || [];
    const boxIds = new Set(chart.boxes.map((b) => b.id));
    chart.edges = this.edges(data.edges, boxes && boxIds);
    chart.sidebar = this.sidebar(data.sidebar);
    chart.groups = this.groups(data.groups, boxIds);
    if (!ORIENTATIONS.includes(chart.orientation)) {
      if (chart.orientation != null) this.repaired(`its orientation was ${quote(chart.orientation)}, so it's now landscape`);
      chart.orientation = "landscape";
    }
    this.fitPage(chart);
    return chart;
  }

  // Last, since where the page ends depends on the rest of the chart.
  fitPage(chart) {
    const before = chart.boxes.map(({ x, w }) => ({ x, w }));
    pullOntoPage(chart);
    chart.boxes.forEach((box, i) => {
      if (box.w !== before[i].w) this.repaired(`box ${i + 1} (${box.id}) was too wide for the page, so it's now narrower`);
      else if (box.x !== before[i].x) this.repaired(`box ${i + 1} (${box.id}) was past the page edge, so it's been moved in`);
    });
  }
}

// Whether only newer code can read this data.
export const isNewerVersion = (version) => version > CHART_VERSION;

// { chart, problems, repairs }: a chart that's safe to use whatever `data` is, and
// what was wrong with the data, in words for the player. The chart fits the schema,
// apart from the style of its ids. With problems, it may be missing things that were
// in the data. `data` itself isn't changed.
export function readChart(data) {
  const reader = new Reader();
  const chart = reader.chart(isObject(data) ? data : {});
  return { chart, problems: reader.problems, repairs: reader.repairs };
}

// A chart that's already stored (or shipped as an example), ready to use. Throws an
// Error that can be shown to the player when only newer code can read it: a tab left
// open since before an update would drop what it doesn't know, then save the rest.
export function openChart(data) {
  if (isNewerVersion(data?.version)) {
    throw new Error("This chart was saved by a newer version of Character Flow. Reload this page, then open the chart again.");
  }
  return readChart(data).chart;
}
