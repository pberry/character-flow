# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.14.1] - 2026-12-31

### Fixed
- An imported chart always opens. A file with, for example, character notes written as a list used to import without a
  word, and then the chart it made could never be opened. Charts already stuck that way open again.
- Import no longer keeps these without saying so. It now changes them or leaves them out, and lists them:
  - character details, notes, and arrow labels that aren't text (a list of lines becomes text), and ability scores that
    aren't numbers
  - boxes off the left or top of the page, or smaller than 60 × 30
  - box and lane colors that aren't six-digit hex
  - arrows from a box to itself, and second arrows joining the same sides of the same boxes
- Opening a stored chart with a broken part, such as an arrow on an unknown side, fills the part in instead of failing.

## [1.14.0] - 2026-12-31

### Added
- **Undo and redo in the editor**, with ↶ and ↷ at the top, Ctrl/Cmd+Z, and Ctrl/Cmd+Shift+Z or Ctrl+Y. They cover the
  last 100 edits to the chart since it was opened ([#9](https://github.com/pberry/character-flow/issues/9)).

## [1.13.0] - 2026-12-31

### Added
- **Import says what it had to change.** Values the app can't use, such as an unknown shape or badge type, more than
  20 tick circles, or a box past the page edge, used to be changed without a word. The chart still imports, and the
  dialog that shows its new links lists every change, with a button to copy the list for a chatbot
  ([#43](https://github.com/pberry/character-flow/issues/43)).

### Fixed
- Tracker sections, tracker items, and groups without an id are kept and given one. Import used to drop them, and so
  did opening a chart.
- Arrows, groups, tracker sections, and tracker items that share an id get their own, so editing one no longer changes
  another.

### Changed
- The rules of the chart format have their own module, `format.js`, used by both importing and opening.

## [1.12.9] - 2026-12-31

### Fixed
- A save in the middle of resizing a box no longer stores the half-finished size. If the page was closed before the
  drag ended, the chart kept that size.

### Changed
- Every drag on the chart is a preview until it's dropped. Moving, resizing, and drawing arrows share one module,
  `drag.js`, tested without a browser.

## [1.12.8] - 2026-12-31

### Fixed
- Actions that change nothing no longer count as edits, so they aren't saved: picking the color, shape, or group style
  something already has, drawing an arrow that's already there, or nudging a box that's against the edge.
- A box move that the browser cancels part-way puts the box back behind the ones it was behind.

### Changed
- What's selected, and every edit to a chart, has its own module, `session.js`, tested without a browser. The canvas
  only draws, handles the pointer, and asks questions.

## [1.12.7] - 2026-12-31

### Fixed
- Creating, importing, or copying a chart, or saving the questionnaire, no longer pulls you off the page you went to
  while waiting for a slow server. A chart made that way is still listed on the home page.

### Changed
- Opening and leaving pages has its own module, `arrival.js`, so one rule covers every page and action.

## [1.12.6] - 2026-12-30

### Fixed
- Clicking a box that's partly covered by another brings it to the front and now saves that, so the chart reloads and
  prints the way it looked. The new order used to be lost unless something else changed too
  ([#66](https://github.com/pberry/character-flow/issues/66)).

## [1.12.5] - 2026-12-30

### Fixed
- A chart that loads slowly no longer opens over the page you went to in the meantime, and neither does its error
  message ([#68](https://github.com/pberry/character-flow/issues/68)).

## [1.12.4] - 2026-12-30

### Fixed
- A box resize that the browser cancels part-way, for example when it takes over a touch gesture, puts the old size
  back. The new size used to stay on screen without being saved
  ([#67](https://github.com/pberry/character-flow/issues/67)).

## [1.12.3] - 2026-12-30

### Fixed
- **A tab left open since before an update can't damage a chart saved in a newer format.** It now refuses to open the
  chart and says to reload the page, as importing a file already did. No newer format exists yet; this has to be in
  place before one does ([#69](https://github.com/pberry/character-flow/issues/69)).
- Fields added by later releases are kept on groups, badges, and the tracker column with its sections and items. They
  were already kept everywhere else.

## [1.12.2] - 2026-12-30

### Fixed
- **Text being typed in a toolbar field is no longer lost.** Reloading or going back while typing a lane, section, or
  group name, badge text, or a tick count used to drop it without a word, with the status showing "Saved". It's now
  handled like text typed in a box: the status says "Unsaved changes", leaving saves it, and reloading warns.
- Clicking a color or button straight after typing in a toolbar field now works the first time, and Tab moves on to the
  next control.
- Printing with Ctrl/Cmd+P includes text still being typed.
- A blank lane or section name puts the old name back in the field, instead of leaving the field empty.
- Clearing a badge's text and then clicking the next badge on the same box selects the badge that was clicked.

### Changed
- Escape in a toolbar field puts the old value back and leaves the field.

## [1.12.1] - 2026-12-29

### Fixed
- **A tick count or badge text goes to the box it was typed for.** Clicking another box straight from the field used to
  put the tick count on that box instead, and drop the badge text.
- Backspace, Delete, and the arrow keys no longer change the chart behind the Links dialog.
- Enter on a focused toolbar button presses it, instead of opening the selected box's text.

## [1.12.0] - 2026-12-29

### Added
- Failed saves try again by themselves when the cause can clear up (offline, a dropped connection, or a server error),
  waiting longer each time, and at once when the browser is back online. The status says when that's happening. For
  other failures it gives the reason and suggests Export.
- Ctrl/Cmd+S works while typing in a box or toolbar field, and keeps what was typed.

### Fixed
- **Leaving the editor after a failed save no longer loses changes silently.** The app asks first, and staying keeps
  everything. It asks after 5 seconds when a save hangs.
- Reloading or closing the tab warns about text still being typed in a box, and about a save still in progress.

## [1.11.1] - 2026-12-29

### Fixed
- The `/stats` page no longer fails for everyone when one chart holds malformed data, such as a box shape that isn't
  text or a level like "²". Those values are now skipped.

## [1.11.0] - 2026-12-24

### Added
- A release notes page at `/release-notes`, linked from every footer: what each feature release added for players, in
  plain words, with a link to this changelog for the rest.

## [1.10.0] - 2026-12-24

### Added
- **Tall charts print on several pages.** A chart that would print below 70% scale on one page now splits between
  lanes onto as few pages as keep it readable, each with the character header and notes. The tracker column prints
  on page 1. The editor marks where each printed page ends. Charts that fit on one page print as before
  ([#45](https://github.com/pberry/character-flow/issues/45)).

### Changed
- **Portrait prints at full size.** Portrait has its own, narrower page edge (three standard boxes across, or two beside
  the tracker column), so its text is as large as landscape's, about 9pt instead of 7pt. Switching orientation never
  moves a box: a chart with boxes past the portrait edge still prints smaller, as before, and the editor shows where
  the edge is and how many boxes are past it. Existing portrait charts whose boxes all fit now print larger
  ([#49](https://github.com/pberry/character-flow/issues/49)).
- Adding the tracker column to a portrait chart no longer moves boxes that fit the landscape page.
- The chart format guide gives AI assistants the box limits for portrait.
- The column left of the lanes is now called the **tracker column** everywhere. The app used to call it the side column.
  Chart files don't change ([#51](https://github.com/pberry/character-flow/issues/51)).
- The home page video shows the current editor.
- Litestream, which backs up the hosted database, is updated from 0.5.17 to 0.5.21
  ([#44](https://github.com/pberry/character-flow/issues/44)).
- The Docker image runs Python 3.15 instead of 3.14.

## [1.9.0] - 2026-11-09

### Added
- **Edit a chart with an AI chatbot.** A new page, `/ai-editing`, explains how to give an exported chart to ChatGPT,
  Gemini, Claude or another chatbot, describe the changes, and import the result. It includes a prompt to copy and is
  linked from the home page and the FAQ.
- A format guide written for AI assistants (`/chart-format.md`), a JSON Schema for chart files
  (`/schema/chart-v2.json`), and `/llms.txt` pointing at both.

### Changed
- Exported files now start with `$schema` and a short `help` note saying where the format is described. Older files
  still import.
- A file that won't import now lists every problem at once instead of only the first, names boxes, lanes and arrows by
  their ids, and offers **Copy problems for your chatbot**.

## [1.8.0] - 2026-11-06

### Added
- **Tick circles on boxes.** Select a box and type a number (up to 20) in "Tick circles" in the toolbar to print that
  many empty circles under its text, for marking uses in pencil. They're off by default. They stay inside the box,
  clear of arrows and badges, and the box grows to fit them.
- The stats page counts how many charts use tick circles on boxes.

## [1.7.0] - 2026-11-01

### Added
- The Feedback link now appears in the home page footer too.

## [1.6.0] - 2026-10-31

### Added
- **Export** in the editor downloads a chart as a JSON file, so you can keep your own backup. Files never include
  the chart's edit or view links, so they're safe to share.
- **Import a chart** on the home page turns an exported file back into a chart. It always makes a new chart with new
  links, and a damaged file is refused with a message saying what's wrong, without creating anything.
- A Feedback link in the footer of the FAQ and stats pages.

## [1.5.0] - 2026-10-27

### Added
- Links to Character Flow now show a preview card (title, description, and a picture of a chart) when pasted into
  Slack, Discord, or social sites. View links get the same card; the chart itself stays private.
- Canonical URLs, Open Graph tags, and a clearer search description on the home page and the FAQ, plus schema.org
  app details on the home page.

## [1.4.0] - 2026-10-27

### Added
- `/sitemap.xml` for search engines, listing the home page and every static page, including the FAQ. New pages
  are added to it automatically.
- `/robots.txt`, which points crawlers at the sitemap and asks them not to crawl `/stats`.

## [1.3.1] - 2026-10-25

### Security
- The server refuses new charts, copies, and saves that grow a chart (503, "out of space") once the database
  reaches a 256 MiB budget, so the 1 GB Fly volume can't fill up ([#23](https://github.com/pberry/character-flow/issues/23)).
  Saves that keep a chart the same size or smaller still work. Set `CHARFLOW_MAX_BYTES` to change it.

### Changed
- Requests over 128 KiB are refused (413), down from 1 MiB. The largest real chart is about 11 KB.

## [1.3.0] - 2026-10-24

### Added
- A stats page at `/stats`, linked from the footer: how many charts have been made, new charts per week, typical
  chart size, which features, shapes, and badges get used, and character level ranges. It shows numbers only, never anything
  players type.

### Security
- The Docker build checks the Litestream download against its pinned SHA-256 before installing it, and fails
  on a mismatch ([#24](https://github.com/pberry/character-flow/issues/24)).
- A monthly workflow opens an issue when a new Litestream release is out, since Dependabot doesn't track it
  and the version and checksums are updated by hand.

## [1.2.0] - 2026-10-24

### Added
- The home page shows a short looping video of a chart being built for Sable Quickfingers, a level 5 rogue. It
  stays paused for players who prefer reduced motion. `scripts/record_demo.py` re-records it after UI changes.
- An example chart for Sable, linked from the home page's "Start a chart" panel (`#/example/sable`), so new
  players can see a finished chart and make their own editable copy instead of starting from a blank page.

### Security
- Each client can make 20 new charts (creates and copies) an hour, so one script can't fill the server
  ([#19](https://github.com/pberry/character-flow/issues/19)). Past that it gets a 429 saying when to try again.
  Set `CHARFLOW_CREATE_LIMIT` to change it.
- GitHub Actions are pinned to commit SHAs and the Docker base images to digests, with Dependabot proposing
  updates monthly ([#25](https://github.com/pberry/character-flow/issues/25)).

## [1.1.0] - 2026-10-24

### Added
- An FAQ page at `/faq`, linked from the home page footer.
- Static pages: drop an HTML file in `app/templates/pages/` and it's served at `/<name>` with the site's styles,
  header, and footer.

## [1.0.2] - 2026-10-24

### Fixed
- A request body that isn't a JSON object, or nests more than 64 levels deep, is now refused with a 400 instead of
  failing with a 500 or being stored.

### Security
- The `www.` redirect only applies to the host in `CHARFLOW_BASE_URL`, so a forged `Host` header can't send
  visitors to another site.
- Responses over HTTPS send `Strict-Transport-Security`.
- API responses send `Cache-Control: no-store`, so edit keys aren't kept in browser or proxy caches.
- The Content-Security-Policy adds `object-src 'none'`, `base-uri 'none'`, and `form-action 'self'`.

## [1.0.1] - 2026-10-24

### Fixed
- `www.characterflow.app` now redirects straight to `https://characterflow.app`, not to `http://` first.

## [1.0.0] - 2026-10-24

### Added
- Charts now have a private **edit link** and a shareable, read-only **view link**, shown when a chart is created
  and from the new **Links** button in the editor. The view link opens the chart as it prints, with Print and
  **Make a copy**.
- A home page that explains what Character Flow is, who it's for, and how links work, with page metadata and an
  icon.
- Hosting on Fly.io at characterflow.app: a `fly.toml`, Litestream backups to a Tigris bucket, and GitHub Actions
  for CI on every pull request and deploys from release tags.
- `python -m app.admin` lists charts and reissues lost edit links.
- `/healthz` for health checks.
- Arrow keys nudge the selected box or boxes one grid step; Shift+arrow moves five. Boxes stay in their lane
  ([#17](https://github.com/pberry/character-flow/issues/17)).

### Changed
- **Breaking:** old `#/chart/<id>` links no longer work. Existing charts get new keys when the database is upgraded,
  and the operator hands out new links with `python -m app.admin reset-link`.
- The home page lists only the charts opened in this browser, not every chart on the server.
- Chart names no longer have to be unique.
- Gunicorn access logs no longer include request paths, which now contain chart keys.

### Security
- Charts can only be read or changed with their keys, and only a hash of each edit key is stored.
- Requests over 1MB are refused, and the total number of charts is capped (`CHARFLOW_MAX_CHARTS`).
- Responses send `Content-Security-Policy`, `Referrer-Policy: no-referrer`, and `X-Content-Type-Options` headers.

## [0.10.0] - 2026-10-21

### Added
- Charts can print in portrait as well as landscape
  ([#15](https://github.com/pberry/character-flow/issues/15)). Use the Landscape / Portrait buttons next to Print.
  Portrait fits a much taller chart on the page, printed a little smaller. The bottom-of-page line follows the
  choice, which is saved with the chart.

### Changed
- Charts now store `orientation`. Older charts load as landscape.

## [0.9.0] - 2026-10-21

### Added
- Automatic backups: a `backup` service in `compose.yaml` snapshots the database every hour into `./backups/` on
  the host. Unchanged data is skipped, and old snapshots are thinned out (the newest 48, plus one a day for 90 days).
  The README explains how to restore one.
- Tracker items in the side column can have a color, picked from the same swatches as boxes. Items stay white
  unless you pick one.
- Badges can be selected: click one on the chart or its chip in the toolbar. A selected badge can have its text
  edited, get its own color (or "Default" for its type's color), or be removed with Delete. Escape goes back to its box.
- Lane headers can have badges. Select a lane's flag and use the badge buttons. The flag shrinks to keep its badges
  inside the lane.
- The character's notes print in a strip under the chart. With notes, the chart area is a little shorter, and the
  editor's bottom-of-page line moves up to match.

### Changed
- Charts now store `badges` on lanes. Older charts load with none.
- Clicking a badge chip in the toolbar now selects the badge instead of opening a text prompt (double-clicking a badge
  still edits its text).

## [0.8.0] - 2026-10-16

### Added
- Groups: a bracket (open on the left) or outline around related boxes, with an optional label. Shift-click boxes to
  select several, then "Group". The line follows its boxes when they move, and prints.
- Shift-click to select several boxes; "Delete boxes" deletes them all.

### Changed
- Charts now store `groups`. Older charts load with none.

### Fixed
- The toolbar no longer shows a stray "null" when nothing is selected in a chart with a side column (since 0.7.0).
- The chart no longer jumps up or down when selecting something changes the toolbar's height.

## [0.7.0] - 2026-10-16

### Added
- Tracker side column for gear, resources, healing, and conditions, added from the toolbar. Sections can be renamed,
  reordered, added, and deleted. Items stack automatically and have text, tick circles to mark in pencil, and badges.
  The column prints with the chart.

### Changed
- Adding the side column narrows the lanes by 200 units (four standard boxes per row instead of five) so the print
  scale stays the same; boxes past the new edge are pulled back in.
- Charts now store `sidebar` (null when there's no column). Older charts load without one.

### Fixed
- Two clicks in the same spot with an edit in between no longer count as a double-click.

## [0.6.0] - 2026-10-16

### Added
- Badges on boxes: cost (circle), duration (pill), recharge (plus), and modifier (triangle), each on its own corner.
  Add them from the box toolbar; double-click a badge or use its toolbar chip to edit or remove it. Badges print.
- Long badge text wraps onto short lines, and lanes grow to fit badges hanging below a box.

### Changed
- The box toolbar wraps onto a second row when it doesn't fit.
- Boxes now store `badges`. Older charts load with none.

## [0.5.0] - 2026-10-16

### Added
- Box shapes: rectangle, flag, diamond, star, document (wavy bottom), right arrow, and up arrow, picked from the
  box toolbar. Arrows attach where each side's midpoint meets the shape's outline, and shapes print.
- Switching to a diamond, star, or arrow grows a too-small box to fit the shape.
- `PRD.md`: goals, requirements, decisions log, and roadmap. It's a living document.
- `CLAUDE.md`: repo instructions to keep PRD, README, and CHANGELOG updated alongside code changes.
- `.gitignore` entry for the local Meren reference mock-up PDF.

### Changed
- Lane headers are drawn as flags, marking the start of each swim lane.
- The "Decision?" palette card starts as a diamond.
- Boxes now store a `shape`. Older charts load with rectangles.

## [0.4.0] - 2026-10-14

### Added
- Fixed page width: the canvas shows the printed page's right edge, and boxes can't be dragged or resized past it.
- Cards clicked into a lane wrap to a new row in that lane when the row is full (about five boxes per row).
- A "Bottom of the printed page" guide that turns red when the lanes run past it, meaning the chart will print smaller.

### Changed
- Print always uses the full page width, so every chart that fits the page prints at the same, readable scale.
- Cards added next to the selected box use the same 40-unit spacing as cards added to the end of a lane.
- Charts loaded with boxes beyond the page edge have them pulled back onto the page.

## [0.3.0] - 2026-10-14

### Added
- Swim lanes. New charts start with Start of turn, Attack, Bonus Actions, Reactions, and Other Actions.
  Lanes grow automatically to fit their boxes.
- Lane editing: click a lane header to rename, recolor, move up/down, add a lane below, or delete it
  (with its boxes); "+ Add lane" under the last lane; double-click a header to rename.
- Drag boxes between lanes, with the target lane highlighted while dragging.
- With a lane selected, clicking palette cards adds them to the end of that lane.
- "Blank box" palette card that takes the color of the lane it lands in.
- Teal and Indigo box colors.

### Changed
- Chart data format v2: charts have `lanes`, and each box has a `lane` with `y` measured from the
  lane's top. Older charts aren't migrated (the database was reset for this release).
- Palette "Flow" group is now "Decision?" and "Blank box" (lanes replace Start/End cards).
- Arrow labels draw above boxes so short arrows don't hide them.
- Print and "Fit" include the lane headers.
- README: documented all editor shortcuts, "Edit character", project layout, and known limitations;
  the local (non-Docker) run example now uses port 8000.

## [0.2.0] - 2026-10-14

### Added
- Dockerfile and `compose.yaml`: runs under gunicorn as a non-root user, on host port 5050 by default
  (`CHARFLOW_PORT` overrides it), with the SQLite database stored in a named volume.
- Docker usage, backup, and update instructions in the README.

### Changed
- gunicorn is now a runtime dependency.

## [0.1.0] - 2026-10-13

### Added
- Flask + SQLite JSON API for saving named flowcharts (list, create, get, update/rename, delete, copy).
- Chart list: create, open, rename, duplicate, delete.
- Character questionnaire: name, class, level, editable ability scores with computed modifiers,
  weapons, spells, features, notes.
- Sidebar palette built from the questionnaire, with generic flow cards; drag or click to add.
- Left-to-right flowchart editor: colored boxes with editable multi-line text, move, resize,
  snap to grid, pan and zoom.
- Arrows anchored only at side midpoints, routed with right angles, follow boxes as they move,
  optional labels.
- Suggested arrows shown faintly for the selected box; click to accept. Suggestions never pass
  through another box.
- Autosave plus Save button and Ctrl/Cmd+S.
- Print to a single landscape letter page with a character summary header (Save as PDF works from
  the print dialog).
- Python API tests, Node logic tests, and Playwright end-to-end tests.
