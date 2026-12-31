// Reads a chart's data, from a file or from the server, into a chart the app can use.
// Every rule of the format is here once, with what happens when it's broken:
//   a problem  can't be fixed without guessing, e.g. a box with no position
//   a repair   was fixed, by filling in, changing, or leaving out as little as possible
// Importing refuses a file with problems and tells the player about repairs. A chart
// that's already stored is opened as well as it can be, without a word.
//
// Leaving out something optional isn't worth mentioning, and neither are fields this
// code doesn't know: they're kept, on every part of the chart, since a later release
// may have added them.

import { badgeType } from "./badges.js";
import { isColor } from "./colors.js";
import { SIDES } from "./geometry.js";
import { GROUP_STYLES } from "./groups.js";
import { ORIENTATIONS } from "./layout.js";
import { CHART_VERSION, defaultCharacter, defaultLanes, newChart, nextId, pullOntoPage, tickMinHeight } from "./model.js";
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

  // Returns the ids of things that others refer to, which therefore can't be changed.
  fixedIds(items, label) {
    const seen = new Set();
    const repeated = new Set();
    for (const { id } of items) (seen.has(id) ? repeated : seen).add(id);
    for (const id of repeated) this.need(false, `its ${label} id ${quote(id)} is used more than once`);
    return seen;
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

  // ---- parts of a chart ----------------------------------------------------

  character(data) {
    const character = { ...defaultCharacter(), ...(isObject(data) ? data : {}) };
    const readable = this.need(isObject(data), "its character is missing");
    for (const [key, label] of CHARACTER_LISTS) {
      if (readable) {
        const items = this.list(data[key], label, (item, name) => {
          this.need(isText(item.name), `${name} has no name`);
          return item;
        });
        if (items) character[key] = items;
      }
      if (!Array.isArray(character[key])) character[key] = [];
    }
    return character;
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
      this.need(isText(lane.id) && isText(lane.name) && isText(lane.color), `${name} is incomplete`);
      return this.badges(lane, name);
    });
    if (!lanes) return null;
    this.need(data.length > 0, "it has no lanes");
    this.fixedIds(lanes, "lane");
    return lanes;
  }

  // `readable` is false when the lanes had to be made up.
  boxes(data, lanes, readable) {
    const laneIds = new Set(lanes.map((l) => l.id));
    const boxes = this.list(data, "box", (box, name) => {
      this.need(isText(box.id), `${name} has no id`);
      if (!laneIds.has(box.lane)) {
        if (readable) this.need(false, `${name} is in lane ${quote(box.lane)}, which doesn't exist`);
        box.lane = lanes[0].id;
      }
      this.need(Number.isFinite(box.x) && Number.isFinite(box.y), `${name} has no position`);
      this.need(box.w > 0 && box.h > 0 && Number.isFinite(box.w) && Number.isFinite(box.h), `${name} has no size`);
      this.need(isText(box.text) && isText(box.color), `${name} is incomplete`);

      if (!isShape(box.shape)) {
        if (box.shape != null) this.repaired(`${name} had an unknown shape, ${quote(box.shape)}, so it's now a rectangle`);
        box.shape = "rect";
      }
      this.badges(box, name);
      box.count = this.count(box, name);
      if (!box.count) delete box.count;
      else if (box.h < tickMinHeight(box)) {
        box.h = tickMinHeight(box);
        this.repaired(`${name} was too short for its tick circles, so it's now taller`);
      }
      return box;
    });
    if (boxes) this.fixedIds(boxes, "box");
    return boxes;
  }

  // `boxIds` is null when the boxes couldn't be read.
  edges(data, boxIds) {
    const edges = this.list(data, "arrow", (edge, name) => {
      let joined = true;
      for (const [key, word] of [["from", "start"], ["to", "end"]]) {
        const end = edge[key];
        if (!this.need(isObject(end), `${name} has no ${word} (${key})`)) {
          joined = false;
          continue;
        }
        if (!boxIds) joined = false;
        else if (!this.need(boxIds.has(end.box), `${name}'s ${word} is box ${quote(end.box)}, which doesn't exist`)) joined = false;
        this.need(SIDES.includes(end.side), `${name}'s ${word} side ${quote(end.side)} isn't one of ${SIDES.join(", ")}`);
      }
      return joined && edge;
    }) || [];
    this.freeIds(edges, "arrow", "e");
    return edges;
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
    chart.character = this.character(data.character);
    const lanes = this.lanes(data.lanes);
    chart.lanes = lanes?.length ? lanes : defaultLanes();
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
// what was wrong with the data, in words for the player. With problems, the chart
// may be missing things that were in the data.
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
