# Character Flow — Product Requirements

> **Living document.** Update this file whenever a goal, decision, or requirement changes, in the same change
> that implements it. Record *why* a decision was made, not just what. Last updated for **v1.14.1**.

## Problem

Generic "what can I do on my turn" combat flowcharts don't fit a specific character. Character Flow lets a player
build a character-specific combat flowchart and print it to keep at the table.

## Users

- **Players and game masters, no accounts.** Anyone can make a chart. A chart belongs to whoever holds its edit link.
- **Real players use it now** (since 2026-10-20), so losing a saved chart is the worst failure the app can have.
  Defacing someone else's chart must not be possible.
- **Public** at [characterflow.app](https://characterflow.app), hosted on Fly.io. Running costs must stay at a
  few dollars a month.

## Goals

1. Answer a short questionnaire about the character and get a palette of that character's options.
2. Build a turn flowchart as **swim lanes** (one lane per part of the turn), using LucidChart-style boxes and
   arrows, with as little friction as possible.
3. Print the chart on 8.5x11 color paper, landscape or portrait, **readable at the table**, on as many pages as that
   takes.
4. Save charts and come back to them later with a private link, and share a read-only link with the table.
5. Explain itself on the home page to people who have never heard of it.

## Non-goals (for now)

- Accounts, passwords, or sign-in. Links replace them.
- Real-time collaboration.
- Version history ([#9](https://github.com/pberry/character-flow/issues/9)). Use Duplicate as a snapshot.
- Rules knowledge: the app is **system-agnostic** and doesn't validate anything against D&D rules.

## Requirements

### Intro questionnaire
- Asks for the character's name, class, and level; ability scores; weapons; spells; features; and free-form notes.
- **Free text throughout.** The only computation is ability modifiers, `floor((score - 10) / 2)`.
- Ability names can be edited (system-agnostic). The defaults are STR, DEX, CON, INT, WIS, and CHA.
- Answers feed **only the palette**. The canvas starts empty, and re-editing the character never changes
  boxes already on the canvas.
- Can be reopened at any time with "Edit character".

### Canvas
- **Swim lanes** run top to bottom. The defaults are Start of turn, Attack, Bonus Actions, Reactions, and
  Other Actions. You can rename, recolor, reorder, add, and remove lanes. A chart always has at least one lane.
- Lane height adjusts automatically to fit the lane's boxes.
- Flow inside a lane runs left to right.
- **Boxes** have a color, a shape, and editable multi-line text (the first line is bold), and you can move and
  resize them. Arrows follow boxes when they move.
- **Shapes**: rectangle (default), flag, diamond, star, document, right arrow, up arrow. They tell boxes apart and
  carry no enforced meaning. Arrows meet the outline at each side's midpoint. Lane headers are flags, and the
  "Decision?" card starts as a diamond.
- A box **keeps its color** when moved to another lane. The lane color is only the default for "Blank box" cards.
- **Badges** on box corners show cost, duration, recharge, or a modifier: free text, with a shape, color, and
  corner per type (circle top right, pill top left, plus bottom right, triangle bottom left). A badge can be
  selected and given its own color; otherwise it uses its type's. Badges attach to boxes, tracker items, and lane
  headers. On shaped boxes they sit on the outline nearest their corner, and lanes grow to fit them. On a lane header
  they stack inward and the flag shrinks to keep them inside the lane.
- **Tick circles on boxes** (off by default): a box can have up to 20 empty circles to mark uses in pencil, the same
  as tracker items. They sit inside the outline under the text, in centered rows that fit the shape and step around
  the corner badges, so they never meet an arrow. The box grows to fit them and keeps its room for text.
- **Arrows** anchor only at the **midpoint of a box side**. You can add a label to an arrow (e.g. yes/no).
- **Suggested arrows**: when a box is selected, faint dashed arrows to nearby boxes appear; one click makes a
  suggestion real. Suggestions that would cross another box are not offered.
- **Fixed page width** (v0.4.0). The canvas is one printed page wide and boxes can't go past the page edge, which
  depends on the orientation and the tracker column.
  When cards are clicked into a full row they **wrap to a new row** in that lane. Boxes already placed are
  **never rearranged automatically**, because hand placement (branches, alignment) is part of the chart.
- A **page-bottom guide** shows where the printed page ends and turns red when lanes run past it.

- **Groups** draw a bracket (open on the left) or outline around related boxes, with an optional label. Build one
  by Shift-clicking boxes and choosing "Group". The line is computed from its boxes, so it follows them.

### Tracker column
- An optional **tracker column** left of the lanes holds what isn't part of the turn: gear, resource pools, healing,
  and conditions. It starts with those four sections, which can be renamed, reordered, added, and deleted.
- **Items stack automatically** in their section (no hand placement). An item has text, up to 20 **tick circles**
  to mark in pencil, badges, and an optional color (white by default).
- The column **takes its width from the lanes** (200 units, about four boxes per row instead of five, or two
  instead of three in portrait), so the print scale is unchanged. Boxes past the narrower edge are pulled back in,
  except in portrait, where the chart goes wide instead.

### Saving and links
- Charts are saved in SQLite. Names don't have to be unique. Charts can be renamed, duplicated, and deleted.
- Changes autosave 2 seconds after the last edit. Ctrl/Cmd+S saves immediately, even while typing.
- **Unsaved changes are never dropped silently.** They include text still being typed and a save still in progress.
  Leaving the editor saves them first, and asks before leaving without them if that fails or takes over 5 seconds.
  Reloading or closing the tab warns.
- A failed save tries again by itself when the cause can clear up (offline, a dropped connection, a server error):
  after 5 seconds, then twice as long each time up to a minute, and at once when the browser is back online. Other
  failures (the chart was deleted or is too large) show the reason and suggest Export.
- Each chart has an **edit link** and a **view link**, both with 128-bit random keys in the URL fragment. The
  edit link reads, saves, renames, and deletes; the view link only reads, prints, and copies. Only a hash of the
  edit key is stored. Unknown keys get a 404.
- There is **no list of all charts** in the app. The home page lists the charts this browser has opened. A new
  chart opens with a "bookmark your chart" dialog, and the editor's Links button shows both links.
- A lost edit link can be replaced by the operator (`python -m app.admin reset-link`), never looked up.
- Abuse limits: request bodies up to 128 KiB, a cap on the total number of charts, a budget on the database's
  size, and a per-client hourly limit on new charts and copies.

### Export and import
- Players can keep their own backups, since there's no account to recover a chart from. Each chart exports from the
  editor as its own JSON file, holding its name and data and **never its keys**.
- Importing a file from the home page always creates a **new chart with new links**. It never overwrites a chart.
- Import never changes or drops anything without saying so. Files are checked in the browser before anything is
  created. A file with something that can't be fixed without guessing, such as a box with no position, is refused, and
  the player is told what's wrong. Values the app can't use are changed as little as possible, and the player gets a
  list of the changes. A chart that imports always opens. The server's usual limits (body size, chart count, hourly limit) still apply.
- **Every exported file must keep importing, forever.** The chart's `version` is the file's version. Optional new
  fields need no bump; a breaking change bumps `CHART_VERSION` and adds an upgrade from the old version, for files
  and for charts already stored. A frozen version 2 fixture test fails if that's skipped.
- **Older code never opens a newer chart**, from a file, a link, or an example. It says to reload instead. Fields it
  doesn't know in a chart of its own version are kept, on every part of the chart.

### Editing with an AI chatbot
- A player can export a chart, give the file to any AI chatbot or agent (ChatGPT, Gemini, Claude…), describe the
  changes they want, and import the reply as a new chart ([#42](https://github.com/pberry/character-flow/issues/42)).
- The format is documented for AI assistants at `/chart-format.md`, with a JSON Schema at `/schema/chart-v2.json`
  and an `/llms.txt` pointing at both. `/ai-editing` explains the steps to players and gives a prompt to copy.
- Every exported file says where its guide and schema are (`$schema` and `help`), so it explains itself even to a
  chatbot that can't open links.
- A file that won't import lists every problem at once (up to 25) and can be copied as a report for the chatbot,
  so one round trip fixes it. The list of what an import changed can be copied the same way.
- A file the schema accepts must import without losing anything. Tests keep the schema and guide in step with the
  app.

### Hosting and backups
- Fly.io, one machine that stops when idle, with SQLite on a volume. Deploys run from GitHub Actions when a
  release tag is pushed, after the tests pass and a volume snapshot is taken.
- Litestream streams the database to a Tigris bucket (Fly's object storage) and restores an empty volume from it. Fly keeps daily volume
  snapshots for 30 days.
- Locally, the Docker setup still snapshots the database every hour into a host folder outside the data volume.
  Unchanged data isn't snapshotted again. The newest 48 snapshots are kept, plus the last one of each day for 90
  days.

### Home page
- Says what the app is, who it's for, and how it works, and explains links instead of accounts.
- Shows a short, silent, looping video of a chart being built (paused for players who prefer reduced motion),
  recorded by a script so it can be refreshed after UI changes. Room for more screenshots or videos.
- Links to an example chart (the one in the video), shown read-only with Print and Make a copy, so a new player
  doesn't have to start from a blank page.

### Static pages
- Hand-written HTML pages (starting with an FAQ) share the app's styles, header, and footer.
- A release notes page (`/release-notes`) describes, in plain words, the releases that gave players something new,
  newest first. Everything else is left to `CHANGELOG.md`, which it links to on GitHub.
- Adding a page means adding one file; there is no CMS or in-app editing.
- Every public page (home, FAQ, other static pages) has a title, a search description under about 155
  characters, a canonical URL, and Open Graph tags with a 1200×630 preview image, so links unfurl well in Slack,
  Discord, and social sites. The home page also has schema.org `WebApplication` data.
- `/sitemap.xml` lists the home page, every static page (including the FAQ), and the chart format guide, without a
  separate list to keep in sync. `/robots.txt` links to it and disallows `/stats`.

### Stats page
- A public page at `/stats`, linked from every footer, shows how the app is used: charts created (all time, last
  7 and 30 days), charts edited in the last week, new charts per week for 12 weeks, typical chart size, how many
  charts use each feature, box shapes, badge types, and character level ranges.
- **Anonymous by design.** It shows numbers only, never anything players type: no chart or character names,
  classes, box or badge text, and no keys.
- Numbers are recomputed at most every 5 minutes (`CHARFLOW_STATS_TTL`), so the page can't be used to make the
  server reread every chart on each request.

### Printing
- The browser's Print button produces letter pages with a character summary header, usually just one. Use
  "Save as PDF" in the print dialog to get a PDF.
- Each chart has a print orientation, landscape (the default) or portrait, saved with the chart.
  Each has its own page edge, and both print at full size. Switching orientation never moves a box.
- A **wide portrait chart**, one with a box past the portrait page edge, keeps the landscape page edge and prints at
  about 75%. The editor marks the portrait edge and says how many boxes are past it. The chart narrows once they all
  fit, after the action that did it is finished.
- Charts that fit the page print at a fixed scale, so 14px box text prints at about 9pt. Taller charts are scaled
  down to fit on one page, as long as that keeps at least 70% of that scale.
- Charts taller than that print on several pages, split between lanes (a lane is never cut in two): as few pages
  as possible, then the split whose smallest page prints largest. A page may still shrink to 70% of full size
  (about 6pt box text), counting a wide portrait chart's smaller start; a single lane too tall for that gets a page
  of its own and shrinks to fit. Every page has the character header and the notes.
  The tracker column prints only on page 1, so page 1 holds every lane alongside it. Arrows and group brackets
  that cross a page break are cut at the break. The editor draws a line where each printed page ends.
- Colors print, because `print-color-adjust: exact` is set.
- The character's notes print in a strip under the chart (up to four lines). The chart area gives up that height
  only when there are notes, and the editor's page-bottom guide moves up to match.

## Decisions log

| Date | Decision | Why |
| --- | --- | --- |
| 2026-10-14 | Flask + stdlib sqlite3 + vanilla JS/SVG, no build step | Boring technology for a hobby project, easy to maintain |
| 2026-10-14 | Chart stored as one JSON blob per row | Keeps the schema trivial while the data model evolves |
| 2026-10-14 | Intro answers feed only the palette | The player stays in control of what goes on the chart |
| 2026-10-14 | Free text, system-agnostic | Works for any edition or game; avoids encoding rules |
| 2026-10-14 | Print scales to one landscape page | One sheet at the table is the whole point |
| 2026-10-14 | Docker on host port 5050 | Port 5000 (and 8080) are already in use on the host |
| 2026-10-14 | Swim lanes, editable, with five defaults; automatic lane height | Matches how the player's Lucidchart mock-up is organized |
| 2026-10-14 | Box keeps its color across lanes | "Let the user figure it out": color often means something other than the lane |
| 2026-10-14 | Data format v2 with a fresh database, no migration | No real data existed yet |
| 2026-10-14 | Fixed page width, wrap new cards, no automatic reflow, page-bottom guide | Keep printouts readable; respect hand placement |
| 2026-10-16 | Box shapes (flag, diamond, star, document, block arrow) suggest a use but carry no enforced meaning | The mock-up picked shapes to tell boxes apart, not for their ISO flowchart meanings |
| 2026-10-16 | Four badge types, each with its own shape: cost (circle), duration (not a circle), recharge (plus), modifier (triangle) | The mock-up drew cost and duration as the same circle; separate shapes keep them distinct in print |
| 2026-10-16 | Lane headers drawn as flags | The player described the start of a swim lane as a flag |
| 2026-10-16 | Arrows meet a shape's outline, not its bounding box | Arrows ending in empty space beside a star point or diamond edge look wrong |
| 2026-10-16 | One corner per badge type: cost top right, duration top left, recharge bottom right, modifier bottom left | Corners keep badges off the side midpoints where arrows attach; cost and recharge match the mock-up |
| 2026-10-16 | Duration badge is a pill | Fits text better than an hourglass and still reads differently from the cost circle |
| 2026-10-16 | Side column takes its width from the lanes, not the print scale | Readable text at the table matters more than a fifth box per row |
| 2026-10-16 | Side column is a structured list (sections of auto-stacked items), not free-placed boxes | Less fiddly to edit, consistent printouts, and real tick circles for resource counts |
| 2026-10-16 | Groups get a label, not badges | Keeps the earlier "badges on boxes only" decision; a label like "While attuned" covers the mock-up's use |
| 2026-10-16 | Group outline is computed from its boxes, never stored | It follows boxes for free and can't drift out of date |
| 2026-10-16 | Multi-select with Shift-click (no drag-to-select yet) | Smallest change that makes grouping possible; matches Lucidchart |
| 2026-10-16 | Badges attach to boxes only, not lanes or rows | Keep it simple for now |
| 2026-10-16 | No border-weight styling | Thick borders in the mock-up were accidental |
| 2026-10-20 | Hourly database snapshots by a separate backup container, into a host folder | Real players now; backups must survive a deleted volume, and a separate read-only container can't damage the live data or slow the app |
| 2026-10-20 | Snapshots use SQLite's online backup API and skip unchanged data | Safe while the app runs, and quiet weeks don't push older snapshots out |
| 2026-10-20 | Tracker items get an optional color from the same swatches as boxes | Player feedback; reusing the box swatches keeps printed colors consistent |
| 2026-10-20 | Badges are selectable, and a selected badge can override its type's color | Player feedback; the shape still identifies the type, so color is free for the player's own meaning |
| 2026-10-20 | Clicking a badge selects it, but dragging it still moves its box | Selecting badges shouldn't make boxes harder to move |
| 2026-10-20 | Lane headers can have badges (reverses "badges on boxes only") | Player request; header badges stack inward and the flag shrinks so they never spill into other lanes or onto boxes |
| 2026-10-20 | Notes print in a strip under the chart, which gets shorter only when there are notes | The player chose this over the header (too little room) or a second page (one sheet at the table) |
| 2026-10-21 | Per-chart print orientation; portrait keeps the canvas width and prints smaller | Tall charts shrank too much on a landscape page. Keeping the width means no boxes move when switching, at the cost of smaller text in portrait |
| 2026-10-23 | Host publicly on Fly.io (one auto-stopping machine plus a volume) | Cost is the main constraint. The app stays Flask and SQLite with no rewrite, and idle time costs almost nothing |
| 2026-10-23 | Secret edit and view links instead of accounts | No sign-up for players, but charts can't be found or defaced by strangers. A view link lets the table see a chart without being able to change it |
| 2026-10-23 | Store only a hash of edit keys | A leaked database or backup can't be used to edit charts. The cost is that a lost link can be reissued but not recovered |
| 2026-10-23 | Chart names are no longer unique; no global chart list | On a public site, one player's "Meren" must not block another's, and nobody should see other people's charts |
| 2026-10-23 | The home page lists charts from the browser's local storage | Returning players find their charts without accounts or a server-side list |
| 2026-10-23 | Litestream to a Tigris bucket on Fly, plus Fly volume snapshots | The hourly backup container can't run on a machine that sleeps, and Litestream runs only while the app does. Tigris over Cloudflare R2: one account, and `fly storage create` sets the keys, at the cost of keeping backups with the same provider as the data |
| 2026-10-23 | Deploy from release tags in GitHub Actions, with a volume snapshot first | Matches the existing release habit (check the docs, then tag). Migrations touch the only copy of players' data |
| 2026-10-23 | SQLite WAL mode only when `CHARFLOW_WAL=1` | Litestream needs WAL, but the local backup container reads the database from a read-only mount, which WAL can break |
| 2026-10-24 | Release public hosting as v1.0.0, not v0.11.0 | It's the first public release, and it breaks old `#/chart/<id>` links, so a major version marks both |
| 2026-10-24 | Fix the audit's low-severity findings now; track the storage budget, Litestream checksum, and digest pinning as issues | The header, redirect, and parsing fixes are small and testable. The other three change capacity limits, the image build, or CI, so each gets its own change ([#23](https://github.com/pberry/character-flow/issues/23), [#24](https://github.com/pberry/character-flow/issues/24), [#25](https://github.com/pberry/character-flow/issues/25)) |
| 2026-10-24 | Example charts ship as static JSON (`app/static/examples/<name>.json`) at `#/example/<name>`, not as a database chart behind a view link | A view link would only work on the one server whose database holds that chart; a static file works on every install, is versioned with the code, and is regenerated with the demo video so the two always match |
| 2026-10-24 | Home page demo is an MP4 recorded by a Playwright script, not a GIF or hand-made screen capture | Playwright is already a dev dependency and records video directly; MP4 is about a tenth the size of an equivalent GIF and sharper. A script keeps the demo reproducible when the UI changes. Uses a made-up rogue so no real player's character is shown |
| 2026-10-24 | Static pages are Jinja templates extending one base layout, served at `/<name>` | The FAQ is the first of possibly several pages. Flask already ships Jinja, so pages share one head and footer with no new dependency, build step, or CMS; the owner writes the HTML |
| 2026-10-24 | Pin actions by commit SHA and base images by digest, updated by monthly Dependabot PRs | A moved tag in the deploy job could take over the app with `FLY_API_TOKEN`. Dependabot keeps the pins from going stale, so base-image security fixes still arrive, as reviewable PRs |
| 2026-10-24 | Pin Litestream's SHA-256 per architecture, with a monthly workflow that opens an issue for new releases | The binary runs with the Tigris keys and reads the whole database, so a replaced release asset must fail the build ([#24](https://github.com/pberry/character-flow/issues/24)). Dependabot can't track a version in an `ARG`; an issue was chosen over a watch notification so the reminder lives with the repo, and over Renovate to avoid a second update bot |
| 2026-10-24 | Cap the database at 256 MiB (`CHARFLOW_MAX_BYTES`) of used pages, and request bodies at 128 KiB | 5000 charts × 1 MiB could fill the 1 GB volume and break saves for everyone ([#23](https://github.com/pberry/character-flow/issues/23)). Used pages (`page_count` − `freelist_count`) are read in constant time and count real disk use, unlike summing `length(data)` on every write. A quarter of the volume leaves room for the WAL and Litestream's copy of it. Saves that don't grow a chart are always allowed, so a full server never traps a player's edits. The largest real chart is about 11 KB, so 128 KiB leaves over 10× room |
| 2026-10-24 | Limit new charts to 20 per client IP per sliding hour, counted in memory | One machine with one worker sees every request, so no new dependency or store is needed. The hour is generous enough for a GM making charts for a table on shared Wi-Fi, yet one IP can't fill the 5000-chart cap. The client IP header is trusted only when configured, so it can't be forged around the limit off Fly |
| 2026-10-24 | Public `/stats` page with counts only, server-rendered with CSS bars, cached for 5 minutes | Owner request to see how many charts exist and how they're used, without tracking anyone. Counts come from the charts already stored, so there's no analytics service, cookie, or new table. Nothing players type is shown, not even common class names behind a threshold (owner's call): one person could make enough charts to put their own text on a public page, and free text can identify a player. CSS bars instead of a chart library keep the no-build, no-dependency rule |
| 2026-10-21 | Arrow keys nudge selected boxes within their lane (10px, Shift 50px); lanes and other selections don't nudge | Player request for fine positioning. Crossing lanes stays a drag so a stray keypress can't move a box to a different lane; multi-selections move as a unit so their spacing is kept |
| 2026-10-27 | Sitemap built from `templates/pages/`; robots.txt disallows `/stats` | New pages can't be left out of the sitemap. Stats are changing numbers, not content worth indexing |
| 2026-10-27 | Every view link previews as the same site card, not the chart | Unfurlers don't send the URL fragment, so a per-chart card would need path links like `/view/<key>`. That would put keys in server and proxy logs and in third-party unfurl services, reversing the "keys never reach the server" design. Owner chose to keep keys private |
| 2026-10-31 | One JSON file per chart for export, no whole-browser archive | Owner's call. It matches how charts are reached (one link each), and the file is useful only to Character Flow, so a simple, documented JSON shape is enough |
| 2026-10-31 | Importing always creates a new chart with new links | Restoring must never overwrite anyone's chart, and a file is not proof of owning a chart: files omit keys so they can be shared |
| 2026-10-31 | Exports carry no edit or view key | Players will pass files around, and an edit key in one would let anyone who sees it change or delete the original |
| 2026-10-31 | Reuse `data.version` as the file's version, with a `format` marker, not a second version number | Stored charts and files are the same data, so two numbers would only drift. It was already written to every chart but never read. A newer file is refused with "reload this page", since a stale tab is the likely cause |
| 2026-11-06 | Boxes can have tick circles, off by default, up to 20 like tracker items | Player request: track uses of an ability on the chart itself, not only in the side column. The same cap keeps a box readable and matches the column |
| 2026-11-06 | Box tick circles go inside the box under the text, not outside on an edge | Arrows attach at all four side midpoints (top and bottom too, for vertical branch arrows) and badges hold the four corners, so no outside edge is free. Inside the outline nothing can overlap, and it matches the tracker items |
| 2026-11-06 | Setting tick circles resizes the box; rows fit the shape and step around badges | A box keeps its room for text, and narrow shapes (diamond, star) get shorter rows instead of circles spilling over the outline |
| 2026-11-06 | The count is typed into a number field, not set with +/− buttons | Arbitrary counts up to 20 are quicker to type, and the field's arrows still step by one |
| 2026-11-09 | Exports describe themselves for AI assistants, and the guide is also published | Owner's call ([#42](https://github.com/pberry/character-flow/issues/42)). Many chatbots won't open a link unless the player pastes it, so the file itself carries a short note and the guide's URL. Agents and tools that can browse or validate get the full guide and schema |
| 2026-11-09 | Hand-written JSON Schema, kept honest by tests, not generated | No build step and no generator dependency. Node tests compare its lists and limits with the app's constants, and pytest validates the fixture and examples against it. It is stricter than import where import would quietly change data (unknown shapes or badge types, counts over 20) |
| 2026-11-09 | Fix files by listing every import problem and copying them for the chatbot, not with a validator service | Owner's call. It reuses the browser checks, keeping the 2026-10-31 decision of no server-side validation, and the player is already in the chat with the assistant that made the file |
| 2026-11-09 | robots.txt unchanged; the sitemap lists `/chart-format.md` | Anything not disallowed is already crawlable, and robots.txt can't list allowed URLs. A test fails if the AI files are ever disallowed. `llms.txt` is found at its well-known path, and the schema is linked from every file |
| 2026-10-31 | Imports are validated strictly in the browser, not on the server | `normalizeChart` is forgiving by design, but it crashes on some bad data and silently drops other content, which is wrong for a backup: a player must find out the file is damaged, not lose boxes unnoticed. The API has always accepted any object and can only be used to spoil a caller's own new chart, so a server copy of the rules would be a second thing to keep in step with no safety gained |
| 2026-12-08 | Tall charts print on several pages, split between lanes, once one page would print below 70% scale | A player's seven-lane chart printed at 31% (about 3pt text) in landscape and 58% of the smaller portrait page; its boxes alone cover more than a page, so no rearranging could fit it. Shrinking onto one page was right for slightly-too-tall charts, so they still do. Whole lanes per page keep each part of a turn readable in one place. Notes repeat on each page because their strip is set aside on every page anyway. Supersedes "scaled down rather than spilling onto a second" |
| 2026-12-24 | The print goal is a chart that's readable at the table, on as many pages as that takes, not one sheet | We started simple but have to expand to meet players' needs. Supersedes "one sheet at the table is the whole point" (2026-10-14). We control only the page we lay out, not what the player picks in the print dialog, so text sizes assume its default scale |
| 2026-12-24 | Portrait gets its own, narrower page edge and prints at full size. A chart with boxes past that edge stays a wide portrait chart, about 75% size, and Portrait is never disabled ([#49](https://github.com/pberry/character-flow/issues/49)) | Portrait text was always about 7pt. One rule for every chart means no special case for older ones, nothing players can do today is taken away, and no boxes move. Supersedes "portrait keeps the canvas width" (2026-10-21) |
| 2026-12-24 | The page edge is worked out from the boxes, not saved, and changes only after an action is finished | No new field in a file format we support forever, and the edge can't jump in the middle of a drag. The cost is that going wide again means switching to landscape first |
| 2026-12-24 | Adding the tracker column in portrait makes the chart wide if its boxes no longer fit | Pulling boxes back to the narrower edge would stack them on top of each other |
| 2026-12-24 | One smallest printed text size, about 6pt, before a chart splits onto more pages, in every mode | The 70% limit is relative, so wide portrait could have printed at about 4.7pt, against the readability goal |
| 2026-12-24 | "Tracker column" is the one name for the column left of the lanes; the file format keeps its `sidebar` field ([#51](https://github.com/pberry/character-flow/issues/51)) | The app and docs used three names for it. Renaming the field would stop older files importing |
| 2026-12-24 | Release notes are a hand-written static page covering feature releases, not generated from the changelog and not limited to semver majors | Owner's request for a public page. The changelog is written for developers and lists everything; players want the highlights. By semver only 1.0.0 is a major release, so "major" here means it gave players something new. A test checks each version and date against the changelog |
| 2026-12-29 | Leaving the editor with changes that can't be saved asks first, rather than blocking or keeping a copy in the browser | Changes were lost without a word, the worst failure the app can have. Blocking would trap a player whose chart was deleted or is too large to ever save. A browser copy is safer still but needs rules for when it and the server disagree, so it's a separate issue ([#58](https://github.com/pberry/character-flow/issues/58)) |
| 2026-12-29 | Failed saves retry by themselves only when the cause can clear up | Being offline or a server error passes, and players shouldn't have to notice. A deleted or too-large chart would only be refused again, so the player is told why instead |
| 2026-12-30 | Every text and number field in the editor follows the same rules: leaving, printing, and saving finish it, Escape drops what was typed, and a blank required name goes back to the old one | Each caller decided for itself what to do with typing, so two releases in a row fixed some cases and missed others, and toolbar text could still be lost. One module (`open-field.js`) now owns the rules. The questionnaire has no autosave, so it's a separate question ([#64](https://github.com/pberry/character-flow/issues/64)) |
| 2026-12-30 | Finishing a toolbar field doesn't rebuild the toolbar, unless the selection changes | Rebuilding replaced the button being clicked, so the click did nothing |
| 2026-12-30 | Stored charts from a newer version are refused, before any newer version exists ([#69](https://github.com/pberry/character-flow/issues/69)) | A tab left open since before an update would drop what it doesn't know and save the rest over the chart. Tabs already running old code can't be fixed later, so the check has to be out well ahead of version 3 |
| 2026-12-30 | Clicking a covered box saves it in front; clicking a box that nothing covers isn't an edit ([#66](https://github.com/pberry/character-flow/issues/66)) | What's saved and printed has to match the screen. Counting every click as an edit would save charts nobody changed, and could overwrite another tab's work |
| 2026-12-31 | An action that finishes after the player has gone elsewhere is still completed, but doesn't move them. A chart made that way is listed on the home page, and its links are shown when it's first opened | The chart already exists on the server, so hiding it would lose it, and being pulled off a page is worse than opening the chart from the list. One module (`arrival.js`) owns the rule: 1.12.5 fixed it for pages that load and missed five actions |
| 2026-12-31 | Every edit to an open chart goes through one module (`session.js`), which compares the chart before and after to decide whether it was an edit | Each command had to remember to report itself: 1.12.6 fixed one that didn't, and several reported edits that changed nothing, against the 2026-12-30 rule for clicks. Comparing the whole chart is simple and quick enough at this size, and gives undo ([#9](https://github.com/pberry/character-flow/issues/9)) one place to start from |
| 2026-12-31 | Dragging never changes the chart; only the drop does | Resizing changed it on every move, so cancelling needed its own undo (1.12.4), the page edge had to be held by hand, and an autosave could store a half-finished size. As a preview (`drag.js`), all three go away |
| 2026-12-31 | Import changes values it can't use and lists the changes, rather than refusing the file ([#43](https://github.com/pberry/character-flow/issues/43)) | Owner's call. A wrong shape shouldn't cost a player the whole import, but they have to find out. Narrows "a file imports completely or not at all": what can't be fixed without guessing is still refused. Missing and repeated ids that nothing refers to are replaced, so nothing is dropped over an id. A test puts junk in every field of the fixture and fails if a change goes unreported |
| 2026-12-31 | Undo keeps whole copies of the chart in the open page: the last 100 edits, gone when the chart is closed ([#9](https://github.com/pberry/character-flow/issues/9)) | Charts are small, and the editing session already copies the chart around each edit, so no command needs its own way back. Going back past a reload is what saved versions would be for. Quick nudges are undone together, since holding an arrow key would otherwise fill the list |
| 2026-12-31 | A chart that's been read can always be used: import repairs and lists wrongly typed text, off-page or tiny boxes, colors that aren't hex, and arrows the editor wouldn't allow. Text is converted when no words would be lost | Import accepted a list as notes, a likely chatbot mistake, and the chart it made could never be opened. Blanking the text would throw away the player's words. The junk test now also uses every resulting chart and checks it against the schema |
| 2026-12-31 | Opening a stored chart fills in what import would refuse, and leaves something out only when there's nothing sensible to fill in | The next save makes whatever was opened permanent. Refusing isn't an option: the player has no file to fix |

## Roadmap

Shipped from the mock-up: box shapes and flag lane headers ([#3](https://github.com/pberry/character-flow/issues/3), v0.5.0);
badges on boxes ([#2](https://github.com/pberry/character-flow/issues/2), v0.6.0); tracker column
([#1](https://github.com/pberry/character-flow/issues/1), v0.7.0); grouping brackets
([#4](https://github.com/pberry/character-flow/issues/4), v0.8.0). Those were all the items from the player's
Lucidchart mock-up of Meren (a Wood Elf Monk, Warrior of the Elements, level 3), which is kept out of the repo.

Shipped in v0.9.0, once real players were using it: automatic database backups
([#10](https://github.com/pberry/character-flow/issues/10)), and from player feedback, colors for tracker items
([#11](https://github.com/pberry/character-flow/issues/11)), badges on lane headers
([#12](https://github.com/pberry/character-flow/issues/12)), custom badge colors
([#13](https://github.com/pberry/character-flow/issues/13)), and printed notes
([#14](https://github.com/pberry/character-flow/issues/14)).

Shipped in v0.10.0: portrait printing for tall charts ([#15](https://github.com/pberry/character-flow/issues/15)).

Shipped in v1.0.0: public hosting at characterflow.app with secret edit and view links, a new home page, and
arrow-key nudging for selected boxes ([#17](https://github.com/pberry/character-flow/issues/17)).

Shipped in v1.6.0: chart export and import for players' own backups.

Shipped in v1.8.0, from player feedback: tick circles on boxes ([#41](https://github.com/pberry/character-flow/pull/41)).

Shipped in v1.9.0: editing a chart with an AI chatbot ([#42](https://github.com/pberry/character-flow/issues/42)).

Shipped in v1.10.0, to make charts readable at the table: tall charts print on several pages
([#45](https://github.com/pberry/character-flow/issues/45)), and portrait prints at full size with its own page edge
([#49](https://github.com/pberry/character-flow/issues/49)). The column left of the lanes is now called the tracker column
everywhere ([#51](https://github.com/pberry/character-flow/issues/51)).

Shipped in v1.11.0: a release notes page for players.

Shipped in v1.11.1: one malformed chart can no longer break the stats page.

Shipped in v1.12.0: failed saves try again, and leaving the editor never drops unsaved changes without asking.

Shipped in v1.12.1: toolbar fields and keyboard shortcuts no longer change the wrong box.

Shipped in v1.12.2: text being typed in a toolbar field is never dropped silently.

Shipped in v1.12.3: a tab running older code can't open, and so can't damage, a chart in a newer format.

Shipped in v1.12.4: a box resize the browser cancels puts the old size back.

Shipped in v1.12.5: a page that loads slowly no longer opens over the one the player went to instead.

Shipped in v1.12.6: bringing a covered box to the front is saved.

Shipped in v1.12.7: an action that finishes late doesn't move the player.

Shipped in v1.12.8: actions that change nothing aren't edits.

Shipped in v1.12.9: a drag changes the chart only when it's dropped.

Shipped in v1.13.0: import says what it had to change ([#43](https://github.com/pberry/character-flow/issues/43)).

Shipped in v1.14.0: undo and redo ([#9](https://github.com/pberry/character-flow/issues/9)).

Shipped in v1.14.1: a chart that imports always opens.

Tracked as GitHub issues:
- [#5](https://github.com/pberry/character-flow/issues/5) Questionnaire: choose a lane per weapon, spell, or feature
- [#6](https://github.com/pberry/character-flow/issues/6) Route arrows around boxes
- [#7](https://github.com/pberry/character-flow/issues/7) Keep lane headers visible when panning
- [#8](https://github.com/pberry/character-flow/issues/8) Touch support
- [#9](https://github.com/pberry/character-flow/issues/9) Version history (undo shipped in v1.14.0)
- [#46](https://github.com/pberry/character-flow/issues/46) Show the printed text size next to the Print button
- [#47](https://github.com/pberry/character-flow/issues/47) Compact color legend in place of a color-key lane
- [#58](https://github.com/pberry/character-flow/issues/58) Keep a copy of unsaved changes in the browser when a save fails
- [#59](https://github.com/pberry/character-flow/issues/59) Warn when the same chart is being edited in two places
- [#64](https://github.com/pberry/character-flow/issues/64) Questionnaire: leaving it part-way drops the answers without asking
- [#74](https://github.com/pberry/character-flow/issues/74) Bug: questionnaire text typed after a failed save can be lost
- [#75](https://github.com/pberry/character-flow/issues/75) Bug: clicking a suggested arrow while a field is open can add a different one
- [#76](https://github.com/pberry/character-flow/issues/76) Bug: a badge can be mixed up with another thing's when an imported lane and box share an id
- [#77](https://github.com/pberry/character-flow/issues/77) Bug: renaming a chart during an autosave can restore older data

## Constraints

- Python with `uv`-managed virtual environments. Tests are required for every change: pytest for the API and
  end-to-end tests, and `npm test` (Node's built-in runner) for the pure JavaScript logic.
- Small commits and semver tags. Introduce ADRs as the project approaches 2.0; until then this decisions log
  serves that purpose.
- Any port you choose must be confirmed free on the host first.
- Hosting costs stay at a few dollars a month. Prefer scale-to-zero and free tiers over always-on services.
