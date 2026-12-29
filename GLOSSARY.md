# Character Flow

The language of Character Flow, where players build a combat flowchart for one character and print it to use at the
table.

## Language

**Page edge**:
The right-hand limit that a chart's boxes can't cross. Its position depends on the chart's print orientation and on
whether it has a **Tracker column**.
_Avoid_: Canvas width, page width

**Full size**:
The print scale at which standard box text comes out at about 9pt.
_Avoid_: Full scale, scale 1

**Wide portrait chart**:
A portrait chart with at least one box past the portrait **Page edge**, so it keeps the landscape **Page edge** and
prints below **Full size**.
_Avoid_: Legacy portrait chart

**Tracker column**:
The optional column left of the lanes for what isn't part of the turn, such as gear, resource pools, and conditions.
_Avoid_: Side column, sidebar

**Unsaved changes**:
Edits to a chart that the server hasn't confirmed, including text still being typed and a save still in progress.
_Avoid_: Dirty, pending edits
