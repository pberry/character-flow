"""Browser tests for the main flow. Run with `uv run pytest tests/e2e`
(uses installed Google Chrome by default, see pyproject.toml; or run
`uv run playwright install chromium` and drop that option)."""

import json
import os
import re
import urllib.request

import pytest
from jsonschema import Draft202012Validator
from playwright.sync_api import Page, expect


def chart_data(base, edit_key):
    with urllib.request.urlopen(f"{base}/api/edit/{edit_key}") as resp:
        return json.load(resp)["data"]


def box_center(page, box_id):
    bb = page.locator(f'[data-box="{box_id}"] .box-rect').bounding_box()
    return bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2


def create_character(page: Page, base):
    page.goto(base)
    page.get_by_label("New chart name").fill("Brakka")
    page.get_by_role("button", name="Create chart").click()
    expect(page.get_by_text("Tell me about your character")).to_be_visible()
    page.get_by_placeholder("Brakka Stonefist").fill("Brakka")
    page.get_by_placeholder("Fighter").fill("Barbarian")
    page.get_by_label("Score").first.fill("18")
    expect(page.locator(".mod").first).to_have_text("+4")
    page.get_by_placeholder("Longsword").fill("Greataxe")
    page.get_by_placeholder("+5 to hit, 1d8+3 slashing").fill("1d12+4")
    page.get_by_placeholder("Second Wind").fill("Rage")
    page.get_by_role("button", name="Save & open flowchart →").click()
    expect(page.locator(".chart-name")).to_have_text("Brakka")
    # A new chart opens with its links, since they're the only way back to it.
    expect(page.get_by_text("Bookmark your chart")).to_be_visible()
    page.get_by_role("button", name="Done").click()
    assert re.search(r"#/edit/[\w-]{22,}$", page.url)
    return page.url.rsplit("/", 1)[-1]


def lane_header(page, lane_id):
    return page.locator(f'[data-lane="{lane_id}"]')


def drag(page, start, end):
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(*end, steps=8)
    page.mouse.up()


def test_full_flow(page: Page, live_server):
    chart_id = create_character(page, live_server)
    page.on("dialog", lambda d: d.accept())

    # New charts start with the five default swim lanes, top to bottom.
    expect(page.locator(".lane-name")).to_have_text(
        ["Start of turn", "Attack", "Bonus Actions", "Reactions", "Other Actions"]
    )

    # Palette came from the questionnaire.
    expect(page.locator(".card", has_text="Greataxe")).to_be_visible()
    expect(page.locator(".summary")).to_contain_text("STR +4")

    # Select the Attack lane and click cards into it; the second card lands
    # to the right of the first (which is selected after it's added).
    lane_header(page, "l2").click()
    expect(page.get_by_label("Lane name")).to_have_value("Attack")
    page.locator(".card", has_text="Greataxe").click()
    page.locator(".card", has_text="Decision?").click()
    # Bonus Actions lane: a blank card takes the lane's color.
    lane_header(page, "l3").click()
    page.locator(".card", has_text="Rage").click()
    page.locator(".card", has_text="Blank box").click()
    expect(page.locator("[data-box]")).to_have_count(4)

    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")
    data = chart_data(live_server, chart_id)
    lanes = {b["id"]: b["lane"] for b in data["boxes"]}
    assert lanes == {"b1": "l2", "b2": "l2", "b3": "l3", "b4": "l3"}
    b2 = next(b for b in data["boxes"] if b["id"] == "b2")
    b1 = next(b for b in data["boxes"] if b["id"] == "b1")
    assert b2["x"] > b1["x"] + b1["w"]
    assert next(b for b in data["boxes"] if b["id"] == "b4")["color"] == "#bfdbfe"

    # Selecting b1 suggests arrows to its right-hand neighbour (b2) and the box
    # below it in the next lane (b3); clicking one makes it real.
    page.mouse.click(*box_center(page, "b1"))
    expect(page.locator('[data-ghost][data-from="b1"][data-to="b2"]')).to_have_count(1)
    expect(page.locator('[data-ghost][data-from="b1"][data-to="b3"]')).to_have_count(1)
    # Overlapping suggestions can share screen points, so target this one directly.
    page.locator('[data-ghost][data-to="b2"] .ghost-hit').dispatch_event("pointerdown", {"button": 0})
    expect(page.locator("[data-edge]")).to_have_count(1)

    # Manual arrow across lanes: Rage (Bonus Actions) top -> Decision (Attack).
    anchor = page.locator('[data-box="b3"] [data-anchor="top"]').bounding_box()
    drag(page, (anchor["x"] + 6, anchor["y"] + 6), box_center(page, "b2"))
    expect(page.locator("[data-edge]")).to_have_count(2)

    # Drag Decision (b2) down into the Reactions lane.
    reactions = lane_header(page, "l4").bounding_box()
    x, y = box_center(page, "b2")
    drag(page, (x, y), (x, reactions["y"] + reactions["height"] / 2))

    # Resizing b1 taller grows the Attack lane and pushes later lanes down.
    page.mouse.click(*box_center(page, "b1"))
    before = lane_header(page, "l3").bounding_box()["y"]
    handle = page.locator('[data-box="b1"] [data-resize]').bounding_box()
    hx, hy = handle["x"] + 5, handle["y"] + 5
    drag(page, (hx, hy), (hx, hy + 150))
    assert lane_header(page, "l3").bounding_box()["y"] > before + 100

    # Recolor and edit text.
    page.get_by_role("button", name="Indigo").click()
    page.mouse.dblclick(*box_center(page, "b1"))
    page.locator(".box-editor").fill("Greataxe\n+5/1d12+4")
    page.keyboard.press("Control+Enter")
    expect(page.locator('[data-box="b1"]')).to_contain_text("+5/1d12+4")

    # Rename a lane from the toolbar, add one, move it up, then delete it.
    lane_header(page, "l5").click()
    page.get_by_label("Lane name").fill("Movement & Other")
    page.keyboard.press("Enter")
    expect(lane_header(page, "l5")).to_contain_text("Movement & Other")
    page.get_by_role("button", name="Add lane below").click()
    expect(page.locator(".lane-name")).to_have_count(6)
    page.get_by_role("button", name="Move lane up").click()
    expect(page.locator(".lane-name").nth(4)).to_have_text("New lane")
    page.get_by_role("button", name="Delete lane").click()
    expect(page.locator(".lane-name")).to_have_count(5)

    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")

    data = chart_data(live_server, chart_id)
    boxes = {b["id"]: b for b in data["boxes"]}
    assert boxes["b2"]["lane"] == "l4"
    assert boxes["b1"]["color"] == "#a5b4fc"
    assert boxes["b1"]["text"] == "Greataxe\n+5/1d12+4"
    assert boxes["b1"]["h"] >= 200
    assert [l["name"] for l in data["lanes"]][-1] == "Movement & Other"
    assert len(data["edges"]) == 2

    # The arrow into b2 still ends at b2's left midpoint in its new lane.
    edge = next(e for e in data["edges"] if e["from"]["box"] == "b1")
    b2_rect = page.locator('[data-box="b2"] .box-rect').bounding_box()
    end = page.evaluate(
        """id => {
          const path = document.querySelector(`[data-edge="${id}"] .edge-line`);
          const p = path.getPointAtLength(path.getTotalLength());
          const m = path.getScreenCTM();
          return [p.x * m.a + m.e, p.y * m.d + m.f];
        }""",
        edge["id"],
    )
    assert abs(end[0] - b2_rect["x"]) < 2
    assert abs(end[1] - (b2_rect["y"] + b2_rect["height"] / 2)) < 2

    # Reload: everything persisted.
    page.reload()
    expect(page.locator("[data-box]")).to_have_count(4)
    expect(page.locator("[data-edge]")).to_have_count(2)
    expect(page.locator(".lane-name").last).to_have_text("Movement & Other")

    # Deleting a lane removes its boxes and their arrows (confirm is accepted).
    lane_header(page, "l3").click()
    page.keyboard.press("Delete")
    expect(page.locator("[data-box]")).to_have_count(2)
    expect(page.locator("[data-edge]")).to_have_count(1)


def test_print_sheet_fits_page(page: Page, live_server):
    create_character(page, live_server)
    lane_header(page, "l2").click()
    page.locator(".card", has_text="Greataxe").click()
    lane_header(page, "l3").click()
    page.locator(".card", has_text="Rage").click()
    page.evaluate("window.print = () => {}")
    page.get_by_role("button", name="Print").click()
    page.emulate_media(media="print")
    sheet_svg = page.locator("#print-sheet .chart-svg")
    expect(sheet_svg).to_be_visible()
    expect(page.locator("#app")).to_be_hidden()
    expect(page.locator("#print-sheet")).to_contain_text("Barbarian")
    expect(page.locator("#print-sheet [data-box]")).to_have_count(2)
    expect(page.locator("#print-sheet .lane-name")).to_have_count(5)
    pdf = page.pdf(format="Letter", landscape=True, print_background=True, prefer_css_page_size=True)
    assert len(re.findall(rb"/Type\s*/Page(?!s)", pdf)) == 1
    if out := os.environ.get("CHARFLOW_PDF_OUT"):
        with open(out, "wb") as f:
            f.write(pdf)


def test_print_notes(page: Page, live_server):
    create_character(page, live_server)
    page.evaluate("window.print = () => {}")
    # No notes: no strip, and the full-height page guide.
    page.get_by_role("button", name="Print").click()
    expect(page.locator("#print-sheet .print-notes")).to_have_count(0)
    expect(page.locator("#print-sheet")).not_to_contain_text("null")
    expect(page.locator(".page-bottom-label")).to_have_text("Bottom of the printed page")
    full_h = float(page.locator(".page-bottom").get_attribute("y1"))

    # Notes from the questionnaire print under the chart, even long ones on one page.
    page.get_by_role("link", name="Edit character").click()
    long_notes = "Stay at range; Luck before saves.\n" + "Rage when two or more enemies are adjacent. " * 30
    page.get_by_placeholder("Tactics, personality, anything to remember in a fight").fill(long_notes)
    page.get_by_role("button", name="Save & open flowchart →").click()
    expect(page.locator(".page-bottom-label")).to_have_text("Bottom of the printed page (notes print below)")
    assert float(page.locator(".page-bottom").get_attribute("y1")) < full_h

    page.evaluate("window.print = () => {}")
    page.get_by_role("button", name="Print").click()
    notes = page.locator("#print-sheet .print-notes")
    expect(notes).to_contain_text("Stay at range; Luck before saves.")
    page.emulate_media(media="print")
    svg = page.locator("#print-sheet .chart-svg").bounding_box()
    box = notes.bounding_box()
    assert abs(svg["height"] - 6 * 96) < 2, "the chart gives up the strip's height"
    assert box["y"] >= svg["y"] + svg["height"] - 1, "notes sit under the chart"
    pdf = page.pdf(format="Letter", landscape=True, print_background=True, prefer_css_page_size=True)
    assert len(re.findall(rb"/Type\s*/Page(?!s)", pdf)) == 1


def test_print_portrait(page: Page, live_server):
    chart_id = create_character(page, live_server)
    expect(page.get_by_role("button", name="Landscape")).to_have_attribute("aria-pressed", "true")
    landscape_h = float(page.locator(".page-bottom").get_attribute("y1"))

    # Portrait moves the page-bottom guide down, and saves with the chart.
    page.get_by_role("button", name="Portrait").click()
    expect(page.get_by_role("button", name="Portrait")).to_have_attribute("aria-pressed", "true")
    expect(page.get_by_role("button", name="Landscape")).to_have_attribute("aria-pressed", "false")
    assert float(page.locator(".page-bottom").get_attribute("y1")) > 1.3 * landscape_h
    expect(page.locator(".portrait-edge")).to_have_count(0)
    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")
    assert chart_data(live_server, chart_id)["orientation"] == "portrait"
    page.reload()
    expect(page.get_by_role("button", name="Portrait")).to_have_attribute("aria-pressed", "true")

    # It prints on one portrait page, the chart filling the page width.
    page.evaluate("window.print = () => {}")
    page.get_by_role("button", name="Print").click()
    expect(page.locator("#print-sheet")).to_have_class(re.compile(r"\bportrait\b"))
    page.emulate_media(media="print")
    svg = page.locator("#print-sheet .chart-svg").bounding_box()
    assert abs(svg["width"] - 7.7 * 96) < 2
    assert abs(svg["height"] - 9.3 * 96) < 2
    pdf = page.pdf(print_background=True, prefer_css_page_size=True)
    assert len(re.findall(rb"/Type\s*/Page(?!s)", pdf)) == 1
    width, height = map(float, re.search(rb"/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)", pdf).groups())
    assert (round(width), round(height)) == (612, 792), "letter portrait"

    # Back to landscape for the next print.
    page.emulate_media(media="screen")
    page.get_by_role("button", name="Landscape").click()
    page.get_by_role("button", name="Print").click()
    expect(page.locator("#print-sheet")).not_to_have_class(re.compile(r"\bportrait\b"))
    page.emulate_media(media="print")
    pdf = page.pdf(print_background=True, prefer_css_page_size=True)
    width, height = map(float, re.search(rb"/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)", pdf).groups())
    assert (round(width), round(height)) == (792, 612), "letter landscape"


def test_portrait_page_edge(page: Page, live_server):
    chart_id = create_character(page, live_server)

    def boxes():
        page.get_by_role("button", name="Save").click()
        expect(page.locator(".status")).to_have_text("Saved")
        return chart_data(live_server, chart_id)["boxes"]

    def edge():
        return float(page.locator(".page-edge").get_attribute("x1"))

    # Four boxes in a row fit landscape, but the fourth is past the portrait edge.
    lane_header(page, "l2").click()
    for _ in range(4):
        page.locator(".card", has_text="Greataxe").click()
    before = boxes()
    page.get_by_role("button", name="Portrait").click()
    label = page.locator(".portrait-edge-label")
    expect(label).to_have_text("Portrait page edge: 1 box past it, so this prints smaller")
    assert edge() == 1000
    assert [b["x"] for b in boxes()] == [b["x"] for b in before], "switching moves nothing"

    # Printing never shows the editor's line.
    page.evaluate("window.print = () => {}")
    page.get_by_role("button", name="Print").click()
    expect(page.locator("#print-sheet .portrait-edge")).to_have_count(0)
    wide_view = float(page.locator("#print-sheet .chart-svg").get_attribute("viewBox").split()[2])
    page.evaluate("document.getElementById('print-sheet').replaceChildren()")  # it repeats the box ids

    # Dragging it inside narrows the page on the drop, not during the drag.
    x, y = box_center(page, "b4")
    x1, y1 = box_center(page, "b1")
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x1, y1 + 200, steps=8)
    expect(label).to_have_text("Portrait page edge: every box fits")
    assert edge() == 1000
    page.mouse.up()
    expect(label).to_have_count(0)
    assert edge() == 720

    # Now it prints at full size, and boxes stop at the portrait edge.
    page.get_by_role("button", name="Print").click()
    view = float(page.locator("#print-sheet .chart-svg").get_attribute("viewBox").split()[2])
    assert (round(wide_view), round(view)) == (1158, 878)
    page.evaluate("document.getElementById('print-sheet').replaceChildren()")
    x, y = box_center(page, "b4")
    drag(page, (x, y), (x + 2000, y))
    b4 = next(b for b in boxes() if b["id"] == "b4")
    assert b4["x"] + b4["w"] == 700

    # The tracker column needs more room than that, so the chart goes wide again.
    placed = [b["x"] for b in boxes()]
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Add tracker column").click()
    expect(label).to_have_text("Portrait page edge: 2 boxes past it, so this prints smaller")
    assert [b["x"] for b in boxes()] == placed


def test_resizing_holds_the_page_edge_until_the_drop(page: Page, live_server):
    create_character(page, live_server)
    lane_header(page, "l2").click()
    for _ in range(4):
        page.locator(".card", has_text="Greataxe").click()
    page.get_by_role("button", name="Portrait").click()
    # b4 runs from 620 to 780. Narrow it to fit, then widen it again in one drag.
    handle = page.locator('[data-box="b4"] [data-resize]').bounding_box()
    hx, hy = handle["x"] + handle["width"] / 2, handle["y"] + handle["height"] / 2
    scale = page.locator('[data-box="b4"] .box-rect').bounding_box()["width"] / 160
    label = page.locator(".portrait-edge-label")
    page.mouse.move(hx, hy)
    page.mouse.down()
    page.mouse.move(hx - 90 * scale, hy, steps=5)
    expect(label).to_have_text("Portrait page edge: every box fits")
    page.mouse.move(hx + 40 * scale, hy, steps=5)
    expect(label).to_have_text("Portrait page edge: 1 box past it, so this prints smaller")
    page.mouse.move(hx - 90 * scale, hy, steps=5)
    page.mouse.up()
    expect(label).to_have_count(0)
    assert float(page.locator(".page-edge").get_attribute("x1")) == 720


def test_print_tall_chart_on_several_pages(page: Page, live_server):
    # A made-up chart over three landscape pages tall (tests/js/fixtures/tall-landscape.json).
    content = open(os.path.join(os.path.dirname(__file__), "..", "js", "fixtures", "tall-landscape.json"), "rb").read()
    import_file(page, live_server, "tall-landscape.json", content)
    page.get_by_role("button", name="Done").click()
    expect(page.locator(".chart-name")).to_have_text("Tall landscape chart")

    # The editor marks where each printed page ends, in place of the page-bottom line.
    expect(page.locator(".page-bottom")).to_have_count(0)
    expect(page.locator(".page-break-label")).to_have_text(["End of printed page 1 of 3", "End of printed page 2 of 3"])

    # Each page has the header, its own lanes, and the notes.
    page.evaluate("window.print = () => {}")
    page.get_by_role("button", name="Print").click()
    pages = page.locator("#print-sheet .print-page")
    expect(pages).to_have_count(3)
    expect(pages.locator(".print-title")).to_have_text(
        [f"Tall landscape chart · page {n} of 3" for n in (1, 2, 3)])
    expect(pages.locator(".print-notes")).to_have_count(3)
    page.emulate_media(media="print")
    for i in range(3):
        svg = pages.nth(i).locator(".chart-svg").bounding_box()
        assert abs(svg["height"] - 6 * 96) < 2
    pdf = page.pdf(print_background=True, prefer_css_page_size=True)
    assert len(re.findall(rb"/Type\s*/Page(?!s)", pdf)) == 3

    # Portrait fits it on two pages.
    page.emulate_media(media="screen")
    page.get_by_role("button", name="Portrait").click()
    expect(page.locator(".page-break-label")).to_have_text(["End of printed page 1 of 2"])
    page.get_by_role("button", name="Print").click()
    expect(page.locator("#print-sheet .print-page")).to_have_count(2)
    page.emulate_media(media="print")
    pdf = page.pdf(print_background=True, prefer_css_page_size=True)
    assert len(re.findall(rb"/Type\s*/Page(?!s)", pdf)) == 2

    # The view page draws the chart on screen and again for printing. Each copy has
    # ids of its own, so every printed page's clip and arrowheads point at itself.
    page.emulate_media(media="screen")
    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")
    page.get_by_role("button", name="Links").click()
    view_link = page.get_by_label("View link").input_value()
    page.get_by_role("button", name="Done").click()
    page.goto(view_link)
    page.evaluate("window.print = () => {}")
    page.get_by_role("button", name="Print").click()
    expect(page.locator(".view-sheet .print-page")).to_have_count(2)
    expect(page.locator("#print-sheet .print-page")).to_have_count(2)
    ids = page.evaluate("[...document.querySelectorAll('[id]')].map((e) => e.id)")
    assert len(ids) == len(set(ids)), "no id is used twice"


def test_cards_wrap_at_page_edge(page: Page, live_server):
    chart_id = create_character(page, live_server)

    # Seven cards into one lane: five fit across the page, then they wrap.
    lane_header(page, "l2").click()
    for _ in range(7):
        page.locator(".card", has_text="Greataxe").click()
    expect(page.locator("[data-box]")).to_have_count(7)
    expect(page.locator(".page-bottom-label")).to_have_text("Bottom of the printed page")

    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")
    boxes = chart_data(live_server, chart_id)["boxes"]
    assert all(b["lane"] == "l2" for b in boxes)
    assert max(b["x"] + b["w"] for b in boxes) <= 980
    rows = sorted({b["y"] for b in boxes})
    assert len(rows) == 2
    assert sum(b["y"] == rows[0] for b in boxes) == 5

    # Dragging a box far to the right stops it at the page edge.
    last = boxes[-1]["id"]
    x, y = box_center(page, last)
    drag(page, (x, y), (x + 2000, y))
    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")
    moved = next(b for b in chart_data(live_server, chart_id)["boxes"] if b["id"] == last)
    assert moved["x"] + moved["w"] == 980


def test_box_shapes(page: Page, live_server):
    chart_id = create_character(page, live_server)

    # Lane headers are drawn as flags.
    expect(page.locator('[data-lane="l1"] path.lane-header-rect')).to_have_count(1)

    # The Decision? card starts as a diamond; other cards are rectangles.
    lane_header(page, "l2").click()
    page.locator(".card", has_text="Decision?").click()
    page.locator(".card", has_text="Greataxe").click()
    expect(page.locator('[data-box="b1"] path.box-rect')).to_have_count(1)
    expect(page.locator('[data-box="b2"] rect.box-rect')).to_have_count(1)

    # The selected box (b2) changes shape from the toolbar and grows to fit a star.
    expect(page.get_by_role("button", name="Rectangle")).to_have_attribute("aria-pressed", "true")
    page.get_by_role("button", name="Star").click()
    expect(page.get_by_role("button", name="Star")).to_have_attribute("aria-pressed", "true")
    expect(page.locator('[data-box="b2"] path.box-rect')).to_have_count(1)

    # Diamonds can change shape too.
    page.mouse.click(*box_center(page, "b1"))
    page.get_by_role("button", name="Up arrow").click()

    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")
    boxes = {b["id"]: b for b in chart_data(live_server, chart_id)["boxes"]}
    assert boxes["b1"]["shape"] == "arrow-up"
    assert boxes["b2"]["shape"] == "star"
    assert boxes["b2"]["h"] >= 140

    # Shapes survive a reload and print.
    page.reload()
    expect(page.locator('[data-box="b2"] path.box-rect')).to_have_count(1)
    page.evaluate("window.print = () => {}")
    page.get_by_role("button", name="Print").click()
    expect(page.locator("#print-sheet [data-box] path.box-rect")).to_have_count(2)


def test_badges(page: Page, live_server):
    chart_id = create_character(page, live_server)
    answers = []
    page.on("dialog", lambda d: d.accept(answers.pop(0)) if answers else d.dismiss())

    lane_header(page, "l3").click()
    page.locator(".card", has_text="Rage").click()

    # Add a cost, a recharge, and a second recharge badge to the selected box.
    answers.extend(["1 FP", "SR", "LR"])
    page.get_by_role("button", name="Add cost badge").click()
    page.get_by_role("button", name="Add recharge badge").click()
    page.get_by_role("button", name="Add recharge badge").click()
    expect(page.locator('[data-box="b1"] [data-badge]')).to_have_count(3)
    expect(page.locator('[data-box="b1"] .badge-cost .badge-text')).to_have_text("1 FP")

    # The cost badge sits on the top-right corner.
    box = page.locator('[data-box="b1"] .box-rect').bounding_box()
    badge = page.locator('[data-box="b1"] .badge-cost .badge-shape').bounding_box()
    assert abs(badge["x"] + badge["width"] / 2 - (box["x"] + box["width"])) < 3
    assert abs(badge["y"] + badge["height"] / 2 - box["y"]) < 3

    # Double-click a badge to edit it; remove one from the toolbar.
    answers.append("2 FP")
    x, y = (badge["x"] + badge["width"] / 2, badge["y"] + badge["height"] / 2)
    page.mouse.dblclick(x, y)
    expect(page.locator('[data-box="b1"] .badge-cost .badge-text')).to_have_text("2 FP")
    # The badge is now selected; Escape goes back to its box.
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Remove recharge badge SR").click()
    expect(page.locator('[data-box="b1"] [data-badge]')).to_have_count(2)

    # Cancelling the prompt adds nothing.
    page.get_by_role("button", name="Add duration badge").click()
    expect(page.locator('[data-box="b1"] [data-badge]')).to_have_count(2)

    # Click a badge to select it, then give it a color and change it back.
    cost = page.locator('[data-box="b1"] .badge-cost')
    cost.click()
    expect(page.locator(".toolbar")).to_contain_text("Cost badge")
    expect(cost).to_have_class(re.compile(r"\bselected\b"))
    expect(page.get_by_label("Badge text")).to_have_value("2 FP")
    page.get_by_role("button", name="Green", exact=True).click()
    expect(cost.locator(".badge-shape")).to_have_attribute("fill", "#bbf7d0")
    page.get_by_role("button", name="Default color").click()
    expect(cost.locator(".badge-shape")).to_have_attribute("fill", "#c7d2fe")
    page.get_by_role("button", name="Blue", exact=True).click()
    # Edit its text from the toolbar.
    page.get_by_label("Badge text").fill("3 FP")
    page.keyboard.press("Enter")
    expect(cost.locator(".badge-text")).to_have_text("3 FP")
    # Escape goes back to the box; a chip selects the badge again.
    page.keyboard.press("Escape")
    expect(page.get_by_role("button", name="Delete box")).to_be_visible()
    page.get_by_role("button", name="Select recharge badge LR").click()
    expect(page.locator(".toolbar")).to_contain_text("Recharge badge")
    # Delete removes only the badge; the box stays and is selected.
    page.keyboard.press("Delete")
    expect(page.locator('[data-box="b1"] [data-badge]')).to_have_count(1)
    expect(page.get_by_role("button", name="Delete box")).to_be_visible()
    answers.append("LR")
    page.get_by_role("button", name="Add recharge badge").click()

    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")
    box_data = chart_data(live_server, chart_id)["boxes"][0]
    assert box_data["badges"] == [{"type": "cost", "text": "3 FP", "color": "#bfdbfe"}, {"type": "recharge", "text": "LR"}]

    # Badges survive a reload and print.
    page.reload()
    expect(page.locator('[data-box="b1"] [data-badge]')).to_have_count(2)
    page.evaluate("window.print = () => {}")
    page.get_by_role("button", name="Print").click()
    expect(page.locator("#print-sheet .badge")).to_have_count(2)
    expect(page.locator("#print-sheet .badge-cost .badge-shape")).to_have_attribute("fill", "#bfdbfe")


def test_box_tick_circles(page: Page, live_server):
    chart_id = create_character(page, live_server)
    lane_header(page, "l2").click()
    page.locator(".card", has_text="Greataxe").click()
    expect(page.locator('[data-box="b1"] .tick')).to_have_count(0)
    h0 = page.locator('[data-box="b1"] .box-rect').bounding_box()["height"]

    # Typed in the box toolbar; the box grows to fit them under its text.
    count = page.get_by_label("Tick circles")
    expect(count).to_have_value("")
    count.fill("5")
    count.press("Enter")
    expect(page.locator('[data-box="b1"] .tick')).to_have_count(5)
    assert page.locator('[data-box="b1"] .box-rect').bounding_box()["height"] > h0
    expect(page.get_by_label("Tick circles")).to_have_value("5")

    # Stepping keeps the same field focused, so it can be stepped again
    # (rebuilding the toolbar used to swap the field out mid-click).
    # Keys go to whatever has focus (page.keyboard doesn't refocus the field),
    # and a marker shows it's the very same element, not a rebuilt one. The
    # spinner arrows themselves are drawn differently per platform, so they
    # aren't clicked by position here.
    count = page.get_by_label("Tick circles")
    count.click()
    count.evaluate("el => { el.dataset.marker = 'same' }")
    for _ in range(5):
        page.keyboard.press("ArrowUp")
    expect(page.locator('[data-box="b1"] .tick')).to_have_count(10)
    page.keyboard.press("ArrowDown")
    expect(page.locator('[data-box="b1"] .tick')).to_have_count(9)
    expect(count).to_have_value("9")
    expect(count).to_be_focused()
    expect(count).to_have_attribute("data-marker", "same")
    count.fill("5")
    count.press("Enter")
    expect(page.locator('[data-box="b1"] .tick')).to_have_count(5)

    # Clearing the field removes them and shrinks the box back.
    count = page.get_by_label("Tick circles")
    count.fill("")
    count.press("Enter")
    expect(page.locator('[data-box="b1"] .tick')).to_have_count(0)
    assert page.locator('[data-box="b1"] .box-rect').bounding_box()["height"] == h0
    assert "count" not in chart_data_after_save(page, live_server, chart_id)["boxes"][0]

    # The cap holds, and it all saves, reloads, and prints.
    count = page.get_by_label("Tick circles")
    count.fill("50")
    count.press("Enter")
    expect(page.locator('[data-box="b1"] .tick')).to_have_count(20)
    expect(count).to_have_value("20")
    assert chart_data_after_save(page, live_server, chart_id)["boxes"][0]["count"] == 20
    page.reload()
    expect(page.locator('[data-box="b1"] .tick')).to_have_count(20)
    page.evaluate("window.print = () => {}")
    page.get_by_role("button", name="Print").click()
    expect(page.locator('#print-sheet [data-box="b1"] .tick')).to_have_count(20)


def test_lane_header_badges(page: Page, live_server):
    chart_id = create_character(page, live_server)
    answers = []
    page.on("dialog", lambda d: d.accept(answers.pop(0)) if answers else d.dismiss())

    lane_header(page, "l1").click()
    answers.extend(["1/turn", "10 min"])
    page.get_by_role("button", name="Add cost badge").click()
    page.get_by_role("button", name="Add duration badge").click()
    header = page.locator('#app [data-lane="l1"]')
    expect(header.locator("[data-badge]")).to_have_count(2)

    # The badges stay inside the lane and left of the boxes.
    band = page.locator("#app .lane-band").first.bounding_box()
    for i in range(2):
        b = header.locator(f'[data-badge="{i}"] .badge-shape').bounding_box()
        assert b["y"] >= band["y"] - 1 and b["y"] + b["height"] <= band["y"] + band["height"] + 1
        assert b["x"] >= band["x"] - 1

    # Clicking a header badge selects it; double-clicking edits it.
    header.locator('[data-badge="0"]').click()
    expect(page.locator(".toolbar")).to_contain_text("Cost badge")
    page.get_by_role("button", name="Pink", exact=True).click()
    answers.append("2/turn")
    b = header.locator('[data-badge="0"] .badge-shape').bounding_box()
    page.mouse.dblclick(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    expect(header.locator('[data-badge="0"] .badge-text')).to_have_text("2/turn")
    page.keyboard.press("Escape")
    expect(page.get_by_label("Lane name")).to_have_value("Start of turn")

    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")
    lane = chart_data(live_server, chart_id)["lanes"][0]
    assert lane["badges"] == [{"type": "cost", "text": "2/turn", "color": "#fbcfe8"}, {"type": "duration", "text": "10 min"}]

    page.reload()
    expect(page.locator('#app [data-lane="l1"] [data-badge]')).to_have_count(2)
    page.evaluate("window.print = () => {}")
    page.get_by_role("button", name="Print").click()
    expect(page.locator('#print-sheet [data-lane="l1"] .badge')).to_have_count(2)


def test_tracker_column(page: Page, live_server):
    chart_id = create_character(page, live_server)
    answers = []
    page.on("dialog", lambda d: d.accept(answers.pop(0)) if answers else d.accept())

    # A box near the right edge gets pulled in when the column narrows the lanes.
    lane_header(page, "l2").click()
    for _ in range(5):
        page.locator(".card", has_text="Greataxe").click()
    page.keyboard.press("Escape")

    expect(page.locator("[data-section]")).to_have_count(0)
    page.get_by_role("button", name="Add tracker column").click()
    expect(page.locator("[data-section]")).to_have_count(4)
    expect(page.locator(".section-name")).to_have_text(["Gear", "Resources", "Healing", "Conditions"])
    expect(page.get_by_role("button", name="Add tracker column")).to_have_count(0)
    # With nothing selected, the toolbar doesn't show a stray "null" for the hidden button.
    page.keyboard.press("Escape")
    expect(page.locator(".toolbar")).not_to_contain_text("null")

    # Add an item to Resources and type its text in place.
    page.locator('[data-section="s2"]').click()
    expect(page.get_by_label("Section name")).to_have_value("Resources")
    page.get_by_role("button", name="Add item", exact=True).click()
    page.locator(".box-editor").fill("Focus Points")
    page.keyboard.press("Control+Enter")
    expect(page.locator('[data-item="t1"]')).to_contain_text("Focus Points")

    # Three tick circles and a recharge badge.
    for _ in range(3):
        page.get_by_role("button", name="More tick circles").click()
    expect(page.locator('[data-item="t1"] .tick')).to_have_count(3)
    page.get_by_role("button", name="Fewer tick circles").click()
    expect(page.locator('[data-item="t1"] .tick')).to_have_count(2)
    answers.append("SR")
    page.get_by_role("button", name="Add recharge badge").click()
    expect(page.locator('[data-item="t1"] [data-badge]')).to_have_count(1)

    # Color the item.
    expect(page.locator('[data-item="t1"] .item-rect')).to_have_attribute("fill", "#fff")
    page.get_by_role("button", name="Red", exact=True).click()
    expect(page.locator('[data-item="t1"] .item-rect')).to_have_attribute("fill", "#fecaca")

    # A second item below it, then rename the section.
    page.get_by_role("button", name="Add item below").click()
    page.locator(".box-editor").fill("Luck Points")
    page.keyboard.press("Control+Enter")
    page.locator('[data-section="s2"]').click()
    page.get_by_label("Section name").fill("Pools")
    page.keyboard.press("Enter")
    expect(page.locator('[data-section="s2"] .section-name')).to_have_text("Pools")

    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")
    data = chart_data(live_server, chart_id)
    pools = data["sidebar"]["sections"][1]
    assert pools["name"] == "Pools"
    assert pools["items"] == [
        {"id": "t1", "text": "Focus Points", "count": 2, "badges": [{"type": "recharge", "text": "SR"}], "color": "#fecaca"},
        {"id": "t2", "text": "Luck Points", "count": 0, "badges": []},
    ]
    # The fifth box no longer fit across the row and was pulled in from the edge.
    assert max(b["x"] + b["w"] for b in data["boxes"]) <= 780

    # The column survives a reload and prints.
    page.reload()
    expect(page.locator("[data-item]")).to_have_count(2)
    page.evaluate("window.print = () => {}")
    page.get_by_role("button", name="Print").click()
    expect(page.locator("#print-sheet .tracker-item")).to_have_count(2)
    expect(page.locator('#print-sheet [data-item="t1"] .item-rect')).to_have_attribute("fill", "#fecaca")
    page.emulate_media(media="print")
    pdf = page.pdf(format="Letter", landscape=True, print_background=True, prefer_css_page_size=True)
    assert len(re.findall(rb"/Type\s*/Page(?!s)", pdf)) == 1
    page.emulate_media(media="screen")

    # Removing the column (confirmed) gives the lanes their width back.
    page.locator("#app .side-band").click(position={"x": 100, "y": 5})
    page.get_by_role("button", name="Remove tracker column").click()
    expect(page.locator("#app [data-section]")).to_have_count(0)
    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")
    assert chart_data(live_server, chart_id)["sidebar"] is None


def test_groups(page: Page, live_server):
    chart_id = create_character(page, live_server)
    answers = []
    page.on("dialog", lambda d: d.accept(answers.pop(0)) if answers else d.accept())

    lane_header(page, "l2").click()
    for _ in range(3):
        page.locator(".card", has_text="Greataxe").click()

    # Shift-click builds a multi-selection; "Group" draws a bracket around it.
    page.mouse.click(*box_center(page, "b1"))
    page.keyboard.down("Shift")
    page.mouse.click(*box_center(page, "b2"))
    page.keyboard.up("Shift")
    expect(page.locator(".toolbar")).to_contain_text("2 boxes selected")
    expect(page.locator('[data-box="b1"].selected, [data-box="b2"].selected')).to_have_count(2)
    page.get_by_role("button", name="Group", exact=True).click()
    expect(page.locator("[data-group]")).to_have_count(1)
    expect(page.get_by_role("button", name="Bracket")).to_have_attribute("aria-pressed", "true")

    # The bracket surrounds both boxes.
    line = page.locator('[data-group="g1"] .group-line').bounding_box()
    b1 = page.locator('[data-box="b1"] .box-rect').bounding_box()
    b2 = page.locator('[data-box="b2"] .box-rect').bounding_box()
    assert line["x"] < b1["x"] and line["x"] + line["width"] > b2["x"] + b2["width"]
    assert line["y"] < b1["y"] and line["y"] + line["height"] > b1["y"] + b1["height"]

    # Label, style, and adding the third box with shift-click while the group is selected.
    page.get_by_label("Group label").fill("While raging")
    page.keyboard.press("Enter")
    expect(page.locator('[data-group="g1"] .group-label')).to_have_text("While raging")
    page.get_by_role("button", name="Outline").click()
    page.keyboard.down("Shift")
    page.mouse.click(*box_center(page, "b3"))
    page.keyboard.up("Shift")
    expect(page.locator(".toolbar")).to_contain_text("3 boxes")

    # The group follows a box when it moves.
    before = page.locator('[data-group="g1"] .group-line').bounding_box()
    x, y = box_center(page, "b3")
    drag(page, (x, y), (x, y + 120))
    after = page.locator('[data-group="g1"] .group-line').bounding_box()
    assert after["height"] > before["height"] + 60

    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")
    data = chart_data(live_server, chart_id)
    assert data["groups"] == [{"id": "g1", "boxes": ["b1", "b2", "b3"], "label": "While raging", "style": "outline"}]

    # Selecting changes the toolbar's height, but the chart stays still on screen.
    box_before = page.locator('[data-box="b1"] .box-rect').bounding_box()
    page.mouse.click(*box_center(page, "b1"))
    expect(page.get_by_role("button", name="Delete box")).to_be_visible()
    lane_header(page, "l1").click()
    expect(page.get_by_label("Lane name")).to_be_visible()
    box_after = page.locator('[data-box="b1"] .box-rect').bounding_box()
    assert abs(box_after["y"] - box_before["y"]) < 1

    # Clicking the group's line selects it; double-clicking edits the label.
    answers.append("While attuned")
    gl = page.locator('[data-group="g1"] .group-line').bounding_box()
    page.mouse.dblclick(gl["x"] + gl["width"] / 3, gl["y"] + gl["height"] - 1)
    expect(page.locator('[data-group="g1"] .group-label')).to_have_text("While attuned")
    expect(page.locator(".toolbar")).to_contain_text("Ungroup")

    # Prints, then ungroup leaves the boxes.
    page.evaluate("window.print = () => {}")
    page.get_by_role("button", name="Print").click()
    expect(page.locator("#print-sheet .group")).to_have_count(1)
    page.get_by_role("button", name="Ungroup").click()
    expect(page.locator("#app [data-group]")).to_have_count(0)
    expect(page.locator("#app [data-box]")).to_have_count(3)


def test_arrow_keys_nudge_boxes(page: Page, live_server):
    chart_id = create_character(page, live_server)
    lane_header(page, "l2").click()
    page.locator(".card", has_text="Greataxe").click()
    page.locator(".card", has_text="Rage").click()
    start = {b["id"]: b for b in chart_data_after_save(page, live_server, chart_id)["boxes"]}

    # One grid step per arrow press, five with Shift.
    page.mouse.click(*box_center(page, "b1"))
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Shift+ArrowDown")
    b1 = {b["id"]: b for b in chart_data_after_save(page, live_server, chart_id)["boxes"]}["b1"]
    assert (b1["x"], b1["y"], b1["lane"]) == (start["b1"]["x"] + 10, start["b1"]["y"] + 60, "l2")

    # A multi-selection moves together.
    page.keyboard.down("Shift")
    page.mouse.click(*box_center(page, "b2"))
    page.keyboard.up("Shift")
    page.keyboard.press("ArrowLeft")
    boxes = {b["id"]: b for b in chart_data_after_save(page, live_server, chart_id)["boxes"]}
    assert boxes["b1"]["x"] == start["b1"]["x"]
    assert boxes["b2"]["x"] == start["b2"]["x"] - 10

    # Lanes don't move.
    lane_header(page, "l2").click()
    page.keyboard.press("ArrowDown")
    data = chart_data_after_save(page, live_server, chart_id)
    assert [lane["id"] for lane in data["lanes"]][:2] == ["l1", "l2"]
    assert {b["id"]: b for b in data["boxes"]} == boxes


def chart_data_after_save(page, base, chart_id):
    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")
    return chart_data(base, chart_id)


def test_links_home_list_and_view_page(page: Page, live_server):
    edit_key = create_character(page, live_server)
    page.on("dialog", lambda d: d.accept() if d.type != "prompt" else d.accept("Brakka (copy)"))
    lane_header(page, "l2").click()
    page.locator(".card", has_text="Greataxe").click()
    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")

    # The Links dialog shows both links; the view link is a different key.
    page.get_by_role("button", name="Links").click()
    edit_link = page.get_by_label("Edit link").input_value()
    view_link = page.get_by_label("View link").input_value()
    assert edit_link.endswith(f"#/edit/{edit_key}")
    view_key = view_link.rsplit("/", 1)[-1]
    assert view_key != edit_key
    page.get_by_role("button", name="Done").click()

    # Home lists the chart from this browser, and nothing else.
    page.get_by_role("link", name="← Home").click()
    expect(page.locator(".chart-link")).to_have_text(["Brakka"])

    # The view page draws the chart with no editing controls, and the old id URLs go home.
    page.goto(view_link)
    expect(page.locator(".view-sheet [data-box]")).to_have_count(1)
    expect(page.get_by_text("View only")).to_be_visible()
    expect(page.get_by_role("button", name="Edit character")).to_have_count(0)
    expect(page.locator(".palette")).to_have_count(0)
    expect(page.locator(".view-sheet")).not_to_contain_text("edit")
    assert edit_key not in page.content()

    # "Make a copy" opens a new, separately editable chart.
    page.get_by_role("button", name="Make a copy").click()
    expect(page.get_by_text("Bookmark your chart")).to_be_visible()
    page.get_by_role("button", name="Done").click()
    copy_key = page.url.rsplit("/", 1)[-1]
    assert copy_key not in (edit_key, view_key)
    expect(page.locator(".chart-name")).to_have_text("Brakka (copy)")
    assert len(chart_data(live_server, copy_key)["boxes"]) == 1

    page.goto(f"{live_server}/#/chart/1")
    expect(page.get_by_role("button", name="Create chart")).to_be_visible()


def test_deleted_chart_leaves_home_list(page: Page, live_server):
    edit_key = create_character(page, live_server)
    page.on("dialog", lambda d: d.accept("Renamed"))
    page.get_by_role("link", name="← Home").click()
    expect(page.locator(".chart-link")).to_have_count(1)
    req = urllib.request.Request(f"{live_server}/api/edit/{edit_key}", method="DELETE")
    urllib.request.urlopen(req)
    page.get_by_role("button", name="Rename").click()
    expect(page.locator(".error")).to_contain_text("no longer exists")
    expect(page.locator(".chart-link")).to_have_count(0)


def export_file(page: Page):
    with page.expect_download() as download:
        page.get_by_role("button", name="Export").click()
    return download.value


def import_file(page: Page, base, name, content):
    page.goto(base + "/#/")
    page.get_by_label("Chart file to import").set_input_files(
        {"name": name, "mimeType": "application/json", "buffer": content})


def test_export_and_import_a_chart(page: Page, live_server):
    edit_key = create_character(page, live_server)
    page.get_by_text("Greataxe", exact=True).click()
    expect(page.locator("[data-box]")).to_have_count(1)
    view_key = page.evaluate("JSON.parse(localStorage['charflow.recent'])[0].view_key")

    # Exports what's on screen at once, before autosave has run.
    assert chart_data(live_server, edit_key)["boxes"] == []
    download = export_file(page)
    assert re.fullmatch(r"Brakka-\d{4}-\d{2}-\d{2}\.json", download.suggested_filename)
    content = open(download.path(), "rb").read()
    file = json.loads(content)
    assert file["name"] == "Brakka"
    assert [b["text"] for b in file["data"]["boxes"]] == ["Greataxe\n1d12+4"]
    assert edit_key.encode() not in content and view_key.encode() not in content
    # It points an AI assistant at this site's guide and schema, and the schema accepts it.
    assert file["$schema"] == live_server + "/schema/chart-v2.json"
    assert live_server + "/chart-format.md" in file["help"]
    schema = json.loads(urllib.request.urlopen(file["$schema"]).read())
    assert list(Draft202012Validator(schema).iter_errors(file)) == []

    # Importing makes a new chart with new links, and leaves the original alone.
    import_file(page, live_server, download.suggested_filename, content)
    expect(page.get_by_text("Bookmark your chart")).to_be_visible()
    page.get_by_role("button", name="Done").click()
    expect(page.locator(".chart-name")).to_have_text("Brakka")
    expect(page.locator("[data-box]")).to_have_count(1)
    new_key = page.url.rsplit("/", 1)[-1]
    assert new_key != edit_key
    assert chart_data(live_server, new_key)["boxes"] == file["data"]["boxes"]

    page.goto(live_server + "/#/")
    expect(page.locator(".chart-link", has_text="Brakka")).to_have_count(2)


def test_import_refuses_a_broken_file(page: Page, live_server):
    edit_key = create_character(page, live_server)
    content = open(export_file(page).path(), "rb").read()

    import_file(page, live_server, "cut-off.json", content[:40])
    expect(page.locator(".error")).to_contain_text("isn't valid JSON")
    import_file(page, live_server, "other.json", b'{"hello": "world"}')
    expect(page.locator(".error")).to_contain_text("isn't a Character Flow chart file")
    file = json.loads(content)
    file["data"]["boxes"] = [None]
    import_file(page, live_server, "damaged.json", json.dumps(file).encode())
    expect(page.locator(".error")).to_contain_text("damaged")

    # Nothing was created, and the same input still accepts a repaired file.
    expect(page.locator(".chart-link")).to_have_count(1)
    expect(page).to_have_url(live_server + "/#/")
    page.get_by_label("Chart file to import").set_input_files(
        {"name": "other.json", "mimeType": "application/json", "buffer": content})
    expect(page.get_by_text("Bookmark your chart")).to_be_visible()
    assert page.url.rsplit("/", 1)[-1] != edit_key


def test_import_lists_every_problem_to_hand_back_to_an_ai(page: Page, live_server):
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    create_character(page, live_server)
    page.get_by_text("Greataxe", exact=True).click()
    expect(page.locator("[data-box]")).to_have_count(1)
    file = json.loads(open(export_file(page).path(), "rb").read())
    file["data"]["boxes"][0]["lane"] = "l9"
    del file["data"]["boxes"][0]["x"]
    del file["data"]["lanes"][1]["color"]

    import_file(page, live_server, "edited.json", json.dumps(file).encode())
    expect(page.locator("p.error")).to_have_text("This chart file is damaged (3 problems).")
    expect(page.locator(".problems li")).to_have_text([
        "lane 2 (l2) is incomplete",
        'box 1 (b1) is in lane "l9", which doesn\'t exist',
        "box 1 (b1) has no position",
    ])
    page.get_by_role("button", name="Copy problems for your chatbot").click()
    expect(page.get_by_role("button", name="Copied")).to_be_visible()
    report = page.evaluate("navigator.clipboard.readText()")
    assert "- box 1 (b1) has no position" in report
    assert report.endswith(live_server + "/chart-format.md")

    # One problem is named in the message alone, but can still be copied.
    file["data"]["boxes"][0]["x"] = 20
    file["data"]["lanes"][1]["color"] = "#fecaca"
    import_file(page, live_server, "edited.json", json.dumps(file).encode())
    expect(page.locator("p.error")).to_have_text("This chart file is damaged: box 1 (b1) is in lane \"l9\", which doesn't exist.")
    expect(page.locator(".problems")).to_be_hidden()
    expect(page.get_by_role("button", name="Copy problems for your chatbot")).to_be_visible()


def test_undo_and_redo(page: Page, live_server):
    chart_id = open_chart_with_box(page, live_server)
    undo, redo = page.get_by_role("button", name="Undo"), page.get_by_role("button", name="Redo")
    boxes, text = page.locator("[data-box]"), page.locator('[data-box="b1"]')
    # Undo takes back what was done since the chart was opened.
    page.reload()
    expect(boxes).to_have_count(1)
    expect(undo).to_be_disabled()
    expect(redo).to_be_disabled()

    page.mouse.dblclick(*box_center(page, "b1"))
    page.locator(".box-editor").fill("Longbow")
    # In a text field the browser's own undo applies, not the chart's.
    page.locator(".box-editor").press("ControlOrMeta+z")
    expect(page.locator(".box-editor")).to_be_visible()
    page.locator(".box-editor").fill("Longbow")
    undo.click()  # Finishes the text, then takes it back.
    expect(text).to_contain_text("Greataxe")
    redo.click()
    expect(text).to_contain_text("Longbow")
    expect(redo).to_be_disabled()

    page.mouse.click(*box_center(page, "b1"))
    page.keyboard.press("Delete")
    expect(boxes).to_have_count(0)
    page.keyboard.press("ControlOrMeta+z")
    expect(boxes).to_have_count(1)
    page.keyboard.press("ControlOrMeta+Shift+Z")
    expect(boxes).to_have_count(0)
    page.keyboard.press("ControlOrMeta+z")

    # The page buttons follow, and what's undone is saved.
    page.get_by_role("button", name="Portrait").click()
    page.keyboard.press("ControlOrMeta+z")
    expect(page.get_by_role("button", name="Landscape")).to_have_attribute("aria-pressed", "true")
    expect(page.locator(".status")).to_have_text("Saved")
    data = chart_data(live_server, chart_id)
    assert (data["orientation"], [b["text"] for b in data["boxes"]]) == ("landscape", ["Longbow"])


def test_import_says_what_it_had_to_change(page: Page, live_server):
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    create_character(page, live_server)
    page.get_by_text("Greataxe", exact=True).click()
    expect(page.locator("[data-box]")).to_have_count(1)
    file = json.loads(open(export_file(page).path(), "rb").read())
    file["data"]["boxes"][0]["shape"] = "<b>blob</b>"
    file["data"]["boxes"][0]["badges"] = [{"type": "zap", "text": "x"}]
    changes = [
        'box 1 (b1) had an unknown shape, "<b>blob</b>", so it\'s now a rectangle',
        'box 1 (b1) had a badge of an unknown type, "zap", which was left out',
    ]

    import_file(page, live_server, "edited.json", json.dumps(file).encode())
    dialog = page.locator("dialog")
    expect(dialog).to_contain_text("Bookmark your chart")
    expect(dialog.locator(".repairs li")).to_have_text(changes)
    dialog.get_by_role("button", name="Copy these for your chatbot").click()
    expect(dialog.get_by_role("button", name="Copied")).to_be_visible()
    report = page.evaluate("navigator.clipboard.readText()")
    assert all(f"- {c}\n" in report for c in changes)
    assert report.endswith(live_server + "/chart-format.md")
    dialog.get_by_role("button", name="Done").click()
    expect(page.locator("[data-box]")).to_have_count(1)

    # Only said once: the chart is saved with the changes.
    page.get_by_role("button", name="Links").click()
    expect(dialog).to_contain_text("Links to this chart")
    expect(dialog.locator(".repairs")).to_have_count(0)


def test_a_chart_with_notes_as_a_list_opens(page: Page, live_server):
    """Import used to accept this file, then the chart it made could never be opened."""
    with open("tests/js/fixtures/chart-v2.json", "rb") as f:
        file = json.load(f)
    file["data"]["character"]["notes"] = ["Rage first", "Save Ki"]
    import_file(page, live_server, "edited.json", json.dumps(file).encode())
    expect(page.locator("dialog .repairs li")).to_have_count(1)
    page.locator("dialog").get_by_role("button", name="Done").click()
    expect(page.locator("[data-box]")).to_have_count(2)

    # Charts stored that way before the fix open too.
    request = urllib.request.Request(
        live_server + "/api/charts", method="POST", headers={"Content-Type": "application/json"},
        data=json.dumps({"name": "Stuck", "data": file["data"]}).encode())
    with urllib.request.urlopen(request) as response:
        key = json.load(response)["edit_key"]
    page.goto(f"{live_server}/#/edit/{key}")
    expect(page.locator(".toolbar, header").first).to_be_visible()
    expect(page.locator("[data-box]")).to_have_count(2)


def test_no_html_injection_sinks():
    """Chart text from strangers shows up on view pages, so it must never be
    parsed as HTML (it could read edit links from localStorage)."""
    js = os.path.join(os.path.dirname(__file__), "..", "..", "app", "static", "js")
    for name in os.listdir(js):
        source = open(os.path.join(js, name)).read()
        for sink in ("innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval("):
            assert sink not in source, f"{sink} in {name}"


def test_home_page_explains_itself(page: Page, live_server):
    page.goto(live_server)
    expect(page.get_by_role("heading", name="Character Flow")).to_be_visible()
    for heading in ("Start a chart", "How it works", "Who it's for", "No accounts. Your link is your key."):
        expect(page.get_by_role("heading", name=heading)).to_be_visible()
    # Nothing from other people, and no empty recent section.
    expect(page.locator(".recent")).to_be_hidden()
    assert "Character Flow" in page.title()
    assert page.locator('meta[name="description"]').get_attribute("content")


def test_home_page_demo_video(page: Page, live_server):
    page.goto(live_server)
    video = page.locator(".media video")
    expect(video).to_have_attribute("src", "/static/media/demo.mp4")
    expect(video).to_have_attribute("aria-label", re.compile("Sable Quickfingers"))
    # Plays silently on a loop, like a GIF, and the files are actually served.
    assert video.evaluate("v => v.muted && v.loop && v.autoplay")
    page.wait_for_function("document.querySelector('.media video').readyState >= 2")
    for path in ("/static/media/demo.mp4", "/static/media/demo.png"):
        assert page.request.get(live_server + path).ok


def test_home_page_demo_video_respects_reduced_motion(page: Page, live_server):
    page.emulate_media(reduced_motion="reduce")
    page.goto(live_server)
    video = page.locator(".media video")
    expect(video).to_have_attribute("poster", "/static/media/demo.png")
    assert video.evaluate("v => !v.autoplay && v.paused")


def test_example_chart_from_home_page(page: Page, live_server):
    page.goto(live_server)
    page.get_by_role("link", name="See an example chart for Sable the rogue").click()
    expect(page.locator(".chart-name")).to_have_text("Sable Quickfingers")
    sheet = page.locator(".view-sheet")
    for text in ("Start of turn", "Attack", "Hidden?", "Sneak Attack"):
        expect(sheet.get_by_text(text).first).to_be_visible()

    # A copy is an ordinary editable chart with the example's boxes and arrows.
    page.on("dialog", lambda d: d.accept("Sable, my copy"))
    page.get_by_role("button", name="Make a copy").click()
    expect(page.get_by_text("Bookmark your chart")).to_be_visible()
    page.get_by_role("button", name="Done").click()
    expect(page.locator(".chart-name")).to_have_text("Sable, my copy")
    edit_key = page.url.rsplit("/", 1)[-1]
    data = chart_data(live_server, edit_key)
    assert [l["name"] for l in data["lanes"]] == ["Start of turn", "Attack"]
    assert (len(data["boxes"]), len(data["edges"])) == (5, 4)


def test_missing_example_goes_home(page: Page, live_server):
    page.on("dialog", lambda d: d.accept())
    page.goto(live_server + "/#/example/nobody")
    expect(page.get_by_role("heading", name="Start a chart")).to_be_visible()


def test_home_footer_matches_the_other_pages(page: Page, live_server):
    """The home page's footer is built in main.js, apart from base.html's."""
    links = 'el => el.map(a => [a.textContent, a.getAttribute("href")])'
    page.goto(live_server)
    home = page.locator(".site-footer a").evaluate_all(links)
    page.goto(live_server + "/faq")
    assert home == page.locator(".site-footer a").evaluate_all(links)
    assert ["Feedback", "mailto:feedback@characterflow.app?Subject=Feedback"] in home


def test_faq_page_from_home_footer(page: Page, live_server):
    page.goto(live_server)
    page.locator(".site-footer").get_by_role("link", name="FAQ").click()
    expect(page.get_by_role("heading", name="Frequently asked questions")).to_be_visible()
    # Same stylesheet as the app, and the brand leads back home.
    assert page.evaluate("getComputedStyle(document.body).backgroundColor") == "rgb(246, 245, 242)"
    page.get_by_role("link", name="Character Flow").click()
    expect(page.get_by_role("heading", name="Start a chart")).to_be_visible()


def test_release_notes_page_from_home_footer(page: Page, live_server):
    page.goto(live_server)
    page.locator(".site-footer").get_by_role("link", name="Release notes").click()
    expect(page.get_by_role("heading", name="Release notes", exact=True)).to_be_visible()
    # Its links into the app work from a static page.
    page.get_by_role("link", name="See the example").click()
    expect(page.locator(".chart-name")).to_contain_text("Sable")


def test_stats_page_from_home_footer(page: Page, live_server):
    page.goto(live_server)
    page.locator(".site-footer").get_by_role("link", name="Stats").click()
    expect(page.get_by_role("heading", name="Stats", exact=True)).to_be_visible()


def open_chart_with_box(page, base):
    """A saved chart with one box, open in the editor. Returns its edit key."""
    chart_id = create_character(page, base)
    page.locator(".card", has_text="Greataxe").first.click()
    page.get_by_role("button", name="Save").click()
    expect(page.locator(".status")).to_have_text("Saved")
    return chart_id


def test_leaving_after_a_failed_save_asks_first(page: Page, live_server):
    chart_id = open_chart_with_box(page, live_server)
    editor_url = page.url
    asked = []
    answer = {"leave": False}

    def on_dialog(d):
        asked.append(d.message)
        d.accept() if answer["leave"] else d.dismiss()
    page.on("dialog", on_dialog)

    page.context.set_offline(True)
    page.locator(".card", has_text="Rage").first.click()
    page.get_by_role("link", name="Home").click()
    expect(page.locator(".status")).to_have_text("Not saved. Trying again…")
    page.wait_for_url(editor_url)
    assert asked == ["Your last changes aren't saved. Leave without them?"]
    expect(page.locator("[data-box]")).to_have_count(2)

    # Back online, the edit saves itself, and leaving no longer asks.
    page.context.set_offline(False)
    expect(page.locator(".status")).to_have_text("Saved")
    assert len(chart_data(live_server, chart_id)["boxes"]) == 2
    page.get_by_role("link", name="Home").click()
    expect(page.get_by_label("New chart name")).to_be_visible()
    assert len(asked) == 1

    # Leaving anyway drops the edit.
    page.goto(editor_url)
    expect(page.locator("[data-box]")).to_have_count(2)
    answer["leave"] = True
    page.context.set_offline(True)
    page.locator(".card", has_text="Rage").first.click()
    page.get_by_role("link", name="Home").click()
    expect(page.get_by_label("New chart name")).to_be_visible()
    assert len(asked) == 2
    page.context.set_offline(False)
    assert len(chart_data(live_server, chart_id)["boxes"]) == 2


def test_text_being_typed_is_covered_by_saving(page: Page, live_server):
    chart_id = open_chart_with_box(page, live_server)
    page.locator("[data-box]").first.dblclick()
    page.locator(".box-editor").fill("Greataxe, reckless")
    expect(page.locator(".status")).to_have_text("Unsaved changes")
    page.keyboard.press("ControlOrMeta+s")
    expect(page.locator(".status")).to_have_text("Saved")
    assert chart_data(live_server, chart_id)["boxes"][0]["text"] == "Greataxe, reckless"

    # Reloading in the middle of typing warns.
    page.locator("[data-box]").first.dblclick()
    page.locator(".box-editor").press_sequentially("Half a thought")
    warnings = []

    def on_dialog(d):
        warnings.append(d.type)
        d.accept()
    page.on("dialog", on_dialog)
    page.reload()
    assert warnings == ["beforeunload"]


def open_chart_with_two_boxes(page, base):
    """Returns the edit key and the ids of the Greataxe and Rage boxes."""
    chart_id = open_chart_with_box(page, base)
    page.locator(".card", has_text="Rage").first.click()
    first, second = chart_data_after_save(page, base, chart_id)["boxes"]
    assert first["text"].startswith("Greataxe") and second["text"].startswith("Rage")
    return chart_id, first["id"], second["id"]


def test_toolbar_fields_apply_to_the_box_they_were_typed_for(page: Page, live_server):
    chart_id, axe, rage = open_chart_with_two_boxes(page, live_server)

    def saved():
        return {b["id"]: b for b in chart_data_after_save(page, live_server, chart_id)["boxes"]}

    # Clicking another box straight from the field, with no Enter or Tab first.
    page.mouse.click(*box_center(page, axe))
    page.get_by_label("Tick circles").fill("5")
    page.mouse.click(*box_center(page, rage))
    boxes = saved()
    assert boxes[axe]["count"] == 5
    assert "count" not in boxes[rage]
    # The click still selected the other box.
    expect(page.get_by_label("Tick circles")).to_have_value("")

    page.once("dialog", lambda d: d.accept("1 Rage"))
    page.get_by_role("button", name="Add cost badge").click()
    page.locator(f'[data-box="{rage}"] [data-badge]').click()
    page.get_by_label("Badge text").fill("2 Rage")
    page.mouse.click(*box_center(page, axe))
    boxes = saved()
    assert [b["text"] for b in boxes[rage]["badges"]] == ["2 Rage"]
    assert not boxes[axe].get("badges")


def test_shortcuts_leave_dialogs_and_buttons_alone(page: Page, live_server):
    _, axe, _ = open_chart_with_two_boxes(page, live_server)
    page.mouse.click(*box_center(page, axe))
    page.get_by_role("button", name="Links").click()
    page.get_by_role("button", name="Done").focus()
    page.keyboard.press("Backspace")
    page.keyboard.press("Delete")
    page.keyboard.press("ArrowRight")
    expect(page.locator("[data-box]")).to_have_count(2)
    expect(page.locator(".status")).to_have_text("Saved")
    page.keyboard.press("Enter")
    expect(page.locator("dialog")).to_have_count(0)

    # Enter presses the focused button; it doesn't edit the selected box.
    page.get_by_role("button", name="Fit").focus()
    page.keyboard.press("Enter")
    expect(page.locator(".box-editor")).to_have_count(0)
    # Delete still removes the box after a toolbar button was used.
    page.keyboard.press("Delete")
    expect(page.locator("[data-box]")).to_have_count(1)


def dialogs_accepted(page):
    """Accepts every dialog from here on. Returns the list their types are added to."""
    types = []

    def accept(d):
        types.append(d.type)
        d.accept()
    page.on("dialog", accept)
    return types


def type_in_lane_name(page, text):
    lane_header(page, "l2").click()
    page.get_by_label("Lane name").fill(text)
    expect(page.locator(".status")).to_have_text("Unsaved changes")


def test_reloading_while_typing_in_a_toolbar_field_warns(page: Page, live_server):
    open_chart_with_box(page, live_server)
    dialogs = dialogs_accepted(page)
    type_in_lane_name(page, "Attack twice")
    page.reload()
    assert dialogs == ["beforeunload"]


def test_going_back_while_typing_in_a_toolbar_field_saves_it(page: Page, live_server):
    chart_id = open_chart_with_box(page, live_server)
    page.goto(f"{live_server}/#/")
    page.goto(f"{live_server}/#/edit/{chart_id}")
    dialogs = dialogs_accepted(page)
    type_in_lane_name(page, "Attack twice")
    page.go_back()
    expect(page.get_by_label("New chart name")).to_be_visible()
    assert dialogs == []
    assert chart_data(live_server, chart_id)["lanes"][1]["name"] == "Attack twice"


def test_one_click_after_typing_keeps_the_text_and_presses_the_button(page: Page, live_server):
    chart_id = open_chart_with_box(page, live_server)
    type_in_lane_name(page, "Attack twice")
    page.locator('.toolbar .swatch[title="Purple"]').click()
    lane = chart_data_after_save(page, live_server, chart_id)["lanes"][1]
    assert lane["name"] == "Attack twice"
    expect(page.locator('.toolbar .swatch[title="Purple"]')).to_have_class(re.compile("active"))

    # Tab goes on to the next control instead of losing its place.
    page.get_by_label("Lane name").fill("Attack")
    page.keyboard.press("Tab")
    assert page.evaluate("document.activeElement.closest('.toolbar') !== null")


def test_printing_includes_what_is_being_typed(page: Page, live_server):
    open_chart_with_box(page, live_server)
    type_in_lane_name(page, "Attack twice")
    page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
    expect(page.locator("#print-sheet .lane-name").nth(1)).to_have_text("Attack twice")
    page.locator("[data-box]").first.dblclick()
    page.locator(".box-editor").fill("Greataxe, reckless")
    page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
    expect(page.locator("#print-sheet .box-text")).to_have_text("Greataxe, reckless")


def test_escape_and_blank_names_put_the_old_name_back(page: Page, live_server):
    chart_id = open_chart_with_box(page, live_server)
    name = page.get_by_label("Lane name")
    type_in_lane_name(page, "Oops")
    page.keyboard.press("Escape")
    expect(name).to_have_value("Attack")
    expect(name).not_to_be_focused()
    expect(page.locator(".status")).to_have_text("Saved")
    name.fill("")
    page.keyboard.press("Enter")
    expect(name).to_have_value("Attack")
    # Now that no field is open, Escape deselects the lane.
    page.keyboard.press("Escape")
    expect(name).to_have_count(0)
    assert chart_data_after_save(page, live_server, chart_id)["lanes"][1]["name"] == "Attack"


def test_clearing_a_badge_then_clicking_the_next_one_selects_it(page: Page, live_server):
    chart_id = open_chart_with_box(page, live_server)
    page.mouse.click(*box_center(page, "b1"))
    for text in ("1 Rage", "2 Ki"):
        page.once("dialog", lambda d, text=text: d.accept(text))
        page.get_by_role("button", name="Add cost badge").click()
    badges = page.locator('[data-box="b1"] [data-badge]')
    expect(badges).to_have_count(2)
    badges.nth(0).click()
    page.get_by_label("Badge text").fill("")
    badges.nth(1).click()
    expect(badges).to_have_count(1)
    expect(page.get_by_label("Badge text")).to_have_value("2 Ki")
    assert [b["text"] for b in chart_data_after_save(page, live_server, chart_id)["boxes"][0]["badges"]] == ["2 Ki"]


def test_a_chart_from_a_newer_version_is_refused_and_left_alone(page: Page, live_server):
    chart_id = open_chart_with_box(page, live_server)
    page.get_by_role("link", name="Home").click()
    data = chart_data(live_server, chart_id)
    data["version"] += 1
    req = urllib.request.Request(f"{live_server}/api/edit/{chart_id}", json.dumps({"data": data}).encode(),
                                 {"Content-Type": "application/json"}, method="PUT")
    with urllib.request.urlopen(req) as resp:
        view_key = json.load(resp)["view_key"]

    messages = []

    def on_dialog(d):
        messages.append(d.message)
        d.accept()
    page.on("dialog", on_dialog)
    for path in (f"edit/{chart_id}", f"edit/{chart_id}/intro", f"view/{view_key}"):
        # The home page stays on screen meanwhile, so wait for the message itself.
        with page.expect_event("dialog"):
            page.evaluate("path => { location.hash = `#/${path}`; }", path)
        page.wait_for_function("location.hash === '#/'")
        expect(page.get_by_label("New chart name")).to_be_visible()
    assert len(messages) == 3
    assert all("newer version of Character Flow" in m for m in messages)
    # Still listed, to open again after reloading.
    expect(page.locator(f'a[href="#/edit/{chart_id}"]').first).to_be_visible()
    assert chart_data(live_server, chart_id) == data


def test_a_cancelled_resize_puts_the_size_back(page: Page, live_server):
    chart_id = open_chart_with_box(page, live_server)
    page.mouse.click(*box_center(page, "b1"))
    rect = page.locator('[data-box="b1"] .box-rect')
    before = rect.bounding_box()
    handle = page.locator('[data-box="b1"] [data-resize]').bounding_box()
    x, y = handle["x"] + handle["width"] / 2, handle["y"] + handle["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 80, y + 60, steps=4)
    assert rect.bounding_box()["width"] > before["width"]

    # A save in the middle of the drag doesn't pick up the size so far.
    page.keyboard.press("ControlOrMeta+s")
    expect(page.locator(".status")).to_have_text("Saved")
    page.locator(".canvas-wrap svg").first.dispatch_event("pointercancel")
    page.mouse.up()
    assert rect.bounding_box() == before
    # The chart never changed, so there's nothing to save.
    expect(page.locator(".status")).to_have_text("Saved")
    box = chart_data(live_server, chart_id)["boxes"][0]
    assert (box["w"], box["h"]) == (160, 70)


def test_a_page_that_loads_late_is_dropped(page: Page, live_server):
    chart_id = open_chart_with_box(page, live_server)
    view_key = page.evaluate("JSON.parse(localStorage.getItem('charflow.recent'))[0].view_key")
    page.goto(live_server + "/#/")
    home = page.get_by_label("New chart name")
    expect(home).to_be_visible()
    dialogs = dialogs_accepted(page)
    held = []
    page.route(re.compile("/api/(edit|view)/|/static/examples/"), lambda route: held.append(route))

    def go(path):
        page.evaluate("path => { location.hash = path; }", path)

    def go_and_hold(path):
        """Goes to a page, and returns its request without answering it."""
        count = len(held)
        with page.expect_request(re.compile("/api/|/static/examples/")):
            go(path)
        while len(held) == count:
            page.wait_for_timeout(10)
        return held[-1]

    def answer(route, **reply):
        with page.expect_event("requestfinished"):
            route.fulfill(**reply) if reply else route.continue_()
        page.wait_for_timeout(200)  # Time to show a page that shouldn't be shown.

    # Back home before the page arrives, or fails to.
    for path in (f"#/edit/{chart_id}", f"#/edit/{chart_id}/intro", f"#/view/{view_key}", "#/example/sable"):
        for reply in ({}, {"status": 404, "json": {"error": "Not found"}}):
            late = go_and_hold(path)
            go("#/")
            page.wait_for_function("location.hash === '#/'")
            answer(late, **reply)
            expect(home).to_be_visible()
            assert dialogs == [], path

    # Two pages opened quickly: the last one asked for wins, whichever answers first.
    late = go_and_hold(f"#/edit/{chart_id}")
    answer(go_and_hold(f"#/view/{view_key}"))
    expect(page.get_by_text("View only")).to_be_visible()
    answer(late)
    expect(page.get_by_text("View only")).to_be_visible()
    expect(page.locator(".editor")).to_have_count(0)


@pytest.mark.parametrize("action", ["create", "import", "copy a view", "copy an example", "save answers"])
def test_an_action_that_finishes_late_does_not_move_the_player(page: Page, live_server, action):
    chart_id = open_chart_with_box(page, live_server)
    view_key = page.evaluate("JSON.parse(localStorage.getItem('charflow.recent'))[0].view_key")
    start, elsewhere = {
        "copy a view": (f"#/view/{view_key}", "#/example/sable"),
        "copy an example": ("#/example/sable", f"#/view/{view_key}"),
        "save answers": (f"#/edit/{chart_id}/intro", "#/example/sable"),
    }.get(action, ("#/", "#/example/sable"))
    page.goto(live_server + "/" + start)
    held = []
    page.route("**/api/**", lambda route: route.continue_() if route.request.method == "GET" else held.append(route))

    if action == "create":
        page.get_by_label("New chart name").fill("Made late")
        page.get_by_role("button", name="Create chart").click()
    elif action == "import":
        page.get_by_label("Chart file to import").set_input_files("tests/js/fixtures/chart-v2.json")
    elif action == "save answers":
        page.get_by_role("button", name="Save & open flowchart").click()
    else:
        page.once("dialog", lambda d: d.accept("Copied late"))
        page.get_by_role("button", name="Make a copy").click()
    while not held:
        page.wait_for_timeout(10)

    # Somewhere else, and then home, before the server answers.
    page.evaluate("path => { location.hash = path; }", elsewhere)
    page.wait_for_function("path => location.hash === path", arg=elsewhere)
    page.evaluate("location.hash = '#/'")
    charts = page.locator(".chart-list li")
    expect(charts).to_have_count(1)
    with page.expect_event("requestfinished"):
        held.pop().continue_()
    page.wait_for_timeout(200)  # Time to go somewhere it shouldn't.
    assert page.evaluate("location.hash") == "#/"
    # A chart made meanwhile exists, so it's listed.
    expect(charts).to_have_count(1 if action == "save answers" else 2)


def test_actions_that_change_nothing_are_not_edits(page: Page, live_server):
    chart_id, axe, rage = open_chart_with_two_boxes(page, live_server)
    status = page.locator(".status")
    before = chart_data(live_server, chart_id)
    page.mouse.click(*box_center(page, axe))
    page.locator(".toolbar .swatch.active").click()
    page.locator(".toolbar .shape-btn.active").click()
    expect(status).to_have_text("Saved")

    # A move the browser cancels leaves the box where it was, and behind the other one.
    page.wait_for_timeout(500)  # Not a double-click.
    x, y = box_center(page, axe)
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 60, y + 60, steps=4)
    assert box_center(page, axe) != (x, y)
    expect(page.locator("[data-box]").last).to_have_attribute("data-box", axe)
    page.locator(".canvas-wrap svg").first.dispatch_event("pointercancel")
    page.mouse.up()
    assert box_center(page, axe) == (x, y)
    expect(page.locator("[data-box]").last).to_have_attribute("data-box", rage)
    expect(status).to_have_text("Saved")
    assert chart_data_after_save(page, live_server, chart_id) == before


def test_clicking_a_covered_box_saves_it_in_front(page: Page, live_server):
    chart_id, axe, rage = open_chart_with_two_boxes(page, live_server)
    status = page.locator(".status")

    def saved_order():
        return [b["id"] for b in chart_data(live_server, chart_id)["boxes"]]

    # Boxes that don't overlap: selecting one isn't an edit.
    page.mouse.click(*box_center(page, axe))
    expect(status).to_have_text("Saved")
    assert saved_order() == [axe, rage]

    # Drag Rage partly over the axe, which leaves the axe's left side showing.
    x, y = box_center(page, axe)
    drag(page, box_center(page, rage), (x + 60, y))
    chart_data_after_save(page, live_server, chart_id)
    page.mouse.click(x - 40, y)
    expect(status).to_have_text("Unsaved changes")
    expect(status).to_have_text("Saved")
    assert saved_order() == [rage, axe]

    # It's in front now, so clicking it again changes nothing.
    page.wait_for_timeout(500)  # Not a double-click.
    page.mouse.click(x - 40, y)
    expect(status).to_have_text("Saved")

    # A double-click on a covered box still edits its text.
    rx, ry = box_center(page, rage)
    page.mouse.dblclick(rx + 40, ry)
    expect(page.locator(".box-editor")).to_have_value(re.compile("^Rage"))
