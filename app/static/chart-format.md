# Character Flow chart files: a guide for AI assistants

A player has given you a **Character Flow** chart file and asked you to change it. Character Flow
(https://characterflow.app) draws a tabletop RPG character's combat turn as a flowchart. Each lane is a part of the
turn (Start of turn, Attack, Bonus Actions…), boxes are choices and actions, and arrows join them.

The player will import your reply as a **new** chart. If the file is broken, import refuses all of it. If it only has
values the app can't use, import changes them or leaves them out, and tells the player. So follow these rules exactly.

- JSON Schema: https://characterflow.app/schema/chart-v2.json
- This guide: https://characterflow.app/chart-format.md

## Rules

1. **Reply with the complete file** as one JSON code block. Don't leave anything out or write "…rest unchanged".
   The player will save your reply as a `.json` file.
2. **Keep `format` (`"character-flow-chart"`) and `data.version` (`2`) exactly as they are.** You may keep or drop
   `$schema`, `help` and `exported_at`.
3. **Change only what the player asked for.** Keep every other field and value as it is, including fields this guide
   doesn't mention.
4. **Don't invent fields or values.** Shapes, sides, badge types, group styles and orientations each come from a
   fixed list (below).
5. **Every id must be unique within its list.** A new id is the list's prefix plus one more than the highest number
   already used, e.g. after `b1`…`b7` the next box is `b8`. Never reuse a deleted item's id for something else.
6. **Keep references whole.** A box's `lane` must name a lane. An arrow's `from.box` and `to.box` must name boxes. A
   group's `boxes` must name boxes.
7. **Colors are six-digit hex**, e.g. `"#fde68a"`.

## File layout

```json
{
  "format": "character-flow-chart",
  "name": "Brakka — default tactics",
  "data": {
    "version": 2,
    "character": { … },
    "lanes": [ … ],
    "boxes": [ … ],
    "edges": [ … ],
    "sidebar": null,
    "groups": [ … ],
    "orientation": "landscape"
  }
}
```

`name` is the chart's name and must not be empty.

### character

The character sheet printed with the chart:

```json
{ "name": "Brakka", "class": "Barbarian", "level": 3,
  "abilities": [{ "name": "STR", "score": 18 }],
  "weapons": [{ "name": "Greataxe", "notes": "1d12+4" }],
  "spells": [], "features": [{ "name": "Rage", "notes": "" }],
  "notes": "Rage before moving." }
```

`notes`, here and on entries, is one string, not a list. Use `\n` for a line break.

`abilities`, `weapons`, `spells` and `features` are always lists, possibly empty, and every entry has a `name`.

### lanes (id prefix `l`)

The rows of the chart, top to bottom, in list order. There must be at least one.

```json
{ "id": "l1", "name": "Start of turn", "color": "#bbf7d0", "badges": [] }
```

### boxes (id prefix `b`)

```json
{ "id": "b1", "lane": "l1", "x": 150, "y": 20, "w": 160, "h": 70,
  "text": "Rage?", "color": "#fde68a", "shape": "diamond", "badges": [] }
```

- `lane` is the id of the lane the box is in.
- `x` and `y` are the box's top-left corner in pixels. **`y` is measured from the top of the box's own lane**, not
  the page, so a box at `y: 20` sits near the top of its lane, whatever lane that is. A lane grows taller to fit its
  boxes.
- `x` is at least `20`. The most `x + w` can be depends on `orientation` and on whether there's a `sidebar`:

  | `orientation` | `sidebar` is null | with a `sidebar` |
  | --- | --- | --- |
  | `landscape` | `980` | `780` |
  | `portrait` | `700` | `500` |

  A portrait chart with a box past its limit still imports, up to the landscape limit, but the whole chart prints
  about a quarter smaller. Start a new row in the lane instead.
- The flow reads left to right, so put a box that follows another to its right.
- `y` is at least `10`.
- Keep `x`, `y`, `w` and `h` on a 10-pixel grid.
- A new box is usually `160` × `70`. The minimum is `60` × `30`. Diamonds read best at least `160` × `90`, stars at
  least `160` × `140`, right arrows at least `180` × `80`, and up arrows at least `140` × `130`.
- Leave about 20 pixels between boxes, and don't overlap them.
- `text` is the box's label. Use `\n` for a line break. Keep it short, because it has to fit inside the box.
- `shape` is one of: `rect`, `flag`, `diamond`, `star`, `document`, `arrow-right`, `arrow-up`. Shapes have no fixed
  meaning; players often use `diamond` for a yes/no decision.
- `count` (optional) prints that many tick circles, from 1 to 20, for tracking uses in pencil. Leave it out for none.
- `badges` is a list of corner labels (see below).

Suggested box colors: yellow `#fde68a`, orange `#fed7aa`, red `#fecaca`, pink `#fbcfe8`, purple `#ddd6fe`, blue
`#bfdbfe`, green `#bbf7d0`, teal `#99f6e4`, indigo `#a5b4fc`, gray `#e5e7eb`, white `#ffffff`.

### edges: the arrows (id prefix `e`)

```json
{ "id": "e1", "from": { "box": "b1", "side": "right" }, "to": { "box": "b2", "side": "left" }, "label": "yes" }
```

- `side` is one of: `top`, `right`, `bottom`, `left`. The arrow attaches to the middle of that side.
- `label` is optional text on the arrow, such as `"yes"` or `"no"`. Use `""` for none.
- Arrows only join boxes. An arrow can't join a box to itself, and two arrows can't join the same sides of the same
  boxes. Import leaves such arrows out.
- Within a lane, go from `right` to `left`. To go to the lane below, go from `bottom` to `top`.

### badges

Small labels on a box's, lane's or tracker-column item's corners:

```json
{ "type": "cost", "text": "1 FP" }
```

`type` is one of: `cost`, `duration`, `recharge` (e.g. `"LR"`, `"SR"`), `modifier` (e.g. `"2x"`). `text` must
not be empty. `color` is optional and overrides the type's color.

### groups (id prefix `g`)

A bracket or outline drawn around related boxes, such as effects that last while raging:

```json
{ "id": "g1", "boxes": ["b1", "b2"], "label": "While raging", "style": "bracket" }
```

`style` is `bracket` or `outline`. A group needs at least one box.

### sidebar: the tracker column

`null` when there's no tracker column. Otherwise it holds sections (id prefix `s`) of items (id prefix `t`), such as
gear, resources, healing and conditions:

```json
{ "sections": [
  { "id": "s1", "name": "Resources", "items": [
    { "id": "t1", "text": "Rage", "count": 3, "badges": [], "color": "#fde68a" } ] } ] }
```

Item `count` runs from 0 to 20 tick circles. `color` is optional.

### orientation

The printed page: `landscape` or `portrait`. Portrait is narrower, so its boxes have to end sooner (see the box
limits above). When changing a chart from landscape to portrait, move the boxes past the portrait limit to a new row.

## Making changes

**Add a box** after `b2` in lane `l2`: give it the next free id, put it to the right of `b2` in the same lane, and
join it with an arrow:

```json
{ "id": "b8", "lane": "l2", "x": 330, "y": 20, "w": 160, "h": 70, "text": "Second Wind", "color": "#bfdbfe", "shape": "rect", "badges": [] }
{ "id": "e5", "from": { "box": "b2", "side": "right" }, "to": { "box": "b8", "side": "left" }, "label": "" }
```

**Change a box:** edit only the fields asked for, such as `text`, `color`, `shape` or `badges`. To move it to another
lane, change `lane`, and set `y` for its new lane.

**Delete a box:** remove it from `boxes`, **remove every edge whose `from.box` or `to.box` is that box**, and remove
its id from every group's `boxes`. Delete any group left with no boxes.

**Add a lane:** add it to `lanes` where it should appear, with the next free `l` id.

**Delete a lane:** delete or move its boxes first (see above), then remove the lane. At least one lane must remain.

## Before you reply, check

- The reply is valid JSON: no comments, no trailing commas, and double quotes.
- `format` and `data.version` are unchanged.
- All ids are unique, and every `lane`, `from.box`, `to.box` and group box names something that exists.
- Every `shape`, `side`, badge `type`, group `style` and `orientation` comes from the lists above.
- Nothing the player didn't ask to change is missing or changed.

If you can run code, validate the file against https://characterflow.app/schema/chart-v2.json.

If Character Flow says the file is damaged, or that it changed some of it, the player can copy the list back to you.
Fix exactly those problems and reply with the whole file again.
