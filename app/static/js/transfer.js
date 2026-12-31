// Export and import: one chart as one JSON file, so players can keep their own
// backups. A file holds the chart's name and data and never its keys, since
// files get passed around. Importing always makes a new chart with new links.
//
// `data.version` (CHART_VERSION) is the file's only version number. Adding an
// optional field needs no bump: unknown fields are kept, and format.js fills in
// missing ones. A breaking change bumps it, and must keep old files importing:
// upgrade them here, before they're checked.

import { isNewerVersion, isObject, isText, quote, readChart } from "./format.js";
import { CHART_VERSION } from "./model.js";

export const FILE_FORMAT = "character-flow-chart";
// Far above the server's 128 KiB limit on a chart, which applies to the chart
// without the file's indentation. This only keeps a wrong file from being read.
export const MAX_FILE_BYTES = 1024 * 1024;

const DAMAGED = "This chart file is damaged";
// Enough to fix a file in one go without burying the player in a list.
export const MAX_PROBLEMS = 25;

// A list cut to a length worth showing.
const cutShort = (list) => (list.length > MAX_PROBLEMS
  ? [...list.slice(0, MAX_PROBLEMS), `…and ${list.length - MAX_PROBLEMS} more`]
  : list);

// A chart file that can't be imported. `problems` lists everything wrong with it,
// so the player (or the AI assistant that edited it) can fix it all at once.
export class ChartFileError extends Error {
  constructor(message, problems = []) {
    super(message);
    this.name = "ChartFileError";
    this.problems = cutShort(problems);
  }

  // Whether the problems say more than the message, so they're worth listing.
  get hasDetails() {
    return this.problems.length > 1 || (this.problems.length === 1 && !this.message.includes(this.problems[0]));
  }
}

function damaged(problems) {
  const message = problems.length === 1 ? `${DAMAGED}: ${problems[0]}.` : `${DAMAGED} (${problems.length} problems).`;
  return new ChartFileError(message, problems);
}

// The { name, data, repairs } in a chart file's text. `repairs` lists what had to be
// changed to import it, for the player. Otherwise throws an Error that can be
// shown to the player: a ChartFileError when the file could be fixed.
export function parseChartFile(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch (err) {
    throw new ChartFileError("This file isn't valid JSON, so it may be damaged or incomplete.", [err.message]);
  }
  if (!isObject(file) || file.format !== FILE_FORMAT) {
    throw new ChartFileError("This isn't a Character Flow chart file.",
      isObject(file) ? [`its "format" is ${quote(file.format)}, not "${FILE_FORMAT}"`] : []);
  }
  const problems = [];
  let read = null;
  if (!isText(file.name) || !file.name.trim()) problems.push("it has no chart name");
  if (!isObject(file.data)) {
    problems.push("it has no chart data");
  } else {
    if (isNewerVersion(file.data.version)) {
      throw new Error("This file was made by a newer version of Character Flow. Reload this page and try again.");
    }
    read = readChart(file.data);
    problems.push(...read.problems);
  }
  if (problems.length) throw damaged(problems);
  return { name: file.name.trim(), data: read.chart, repairs: cutShort(read.repairs) };
}

// What to tell an AI assistant about a file that wouldn't import.
export function problemReport(err, origin = "https://characterflow.app") {
  const problems = err.problems?.length ? ["", "Problems:", ...err.problems.map((p) => `- ${p}`)] : [];
  return [
    `Character Flow couldn't import this chart file. ${err.message}`,
    ...problems,
    "",
    "Please fix these problems, change nothing else, and reply with the complete file as JSON.",
    `The file format is described at ${formatGuideUrl(origin)}`,
  ].join("\n");
}

// The same for a file that imported, but not quite as it was.
export function repairReport(repairs, origin = "https://characterflow.app") {
  return [
    "Character Flow imported this chart file, but had to change some of it:",
    ...repairs.map((r) => `- ${r}`),
    "",
    "Please fix these in the file, change nothing else, and reply with the complete file as JSON.",
    `The file format is described at ${formatGuideUrl(origin)}`,
  ].join("\n");
}

export async function readChartFile(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error("This file is too large to be a chart.");
  return parseChartFile(await file.text());
}

// en-CA writes dates as YYYY-MM-DD, in the player's own time zone.
export function exportFilename(name, now = new Date()) {
  const safe = name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "chart";
  return `${safe}-${now.toLocaleDateString("en-CA")}.json`;
}

// Files are often handed to an AI assistant to edit, so each one says where its
// format is described (see app/static/chart-format.md). Import ignores both notes.
export const formatGuideUrl = (origin) => `${origin}/chart-format.md`;
export const schemaUrl = (origin) => `${origin}/schema/chart-v${CHART_VERSION}.json`;

export function exportChart({ name, data }, now = new Date(), origin = "https://characterflow.app") {
  const file = {
    $schema: schemaUrl(origin),
    help: `A Character Flow chart. To edit it, read ${formatGuideUrl(origin)} first. Keep "format" and `
      + `"data.version" unchanged, keep ids unique, and reply with the whole file as JSON.`,
    format: FILE_FORMAT,
    exported_at: now.toISOString(),
    name,
    data,
  };
  return { filename: exportFilename(name, now), text: `${JSON.stringify(file, null, 2)}\n` };
}

// Downloads what's on screen, including changes that haven't autosaved yet.
export function downloadChart(record) {
  const { filename, text } = exportChart(record, new Date(), location.origin);
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
