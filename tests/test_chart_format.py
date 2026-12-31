"""The files that help an AI assistant edit a chart file: the guide, the schema and llms.txt.

The schema must accept every chart file Character Flow writes. tests/js/schema.test.mjs checks
that its lists of shapes, sides and so on match the app's.
"""

import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

from app import create_app, stats

ROOT = Path(__file__).resolve().parent.parent
STATIC = ROOT / "app" / "static"
SCHEMA = json.loads((STATIC / "schema" / "chart-v2.json").read_text())
FIXTURE = ROOT / "tests" / "js" / "fixtures" / "chart-v2.json"
AI_URLS = {
    "/llms.txt": "text/plain",
    "/chart-format.md": "text/markdown",
    "/schema/chart-v2.json": "application/schema+json",
}


@pytest.fixture
def app(tmp_path):
    app = create_app(str(tmp_path / "test.db"))
    app.config["TESTING"] = True
    return app


@pytest.fixture
def client(app):
    return app.test_client()


def test_the_stats_page_counts_every_shape_and_badge_type():
    """stats.py lists them by hand and skips any it doesn't know."""
    defs = SCHEMA["$defs"]
    assert list(stats.SHAPES) == defs["box"]["properties"]["shape"]["enum"]
    assert list(stats.BADGES) == defs["badge"]["properties"]["type"]["enum"]


def errors(file):
    return [e.message for e in Draft202012Validator(SCHEMA).iter_errors(file)]


def test_the_schema_is_valid():
    Draft202012Validator.check_schema(SCHEMA)


def test_the_frozen_backup_matches_the_schema():
    assert errors(json.loads(FIXTURE.read_text())) == []


def test_the_tall_chart_fixture_matches_the_schema():
    assert errors(json.loads((FIXTURE.parent / "tall-landscape.json").read_text())) == []


@pytest.mark.parametrize("path", sorted((STATIC / "examples").glob("*.json")), ids=lambda p: p.name)
def test_every_example_chart_matches_the_schema(path):
    example = json.loads(path.read_text())
    assert errors({"format": "character-flow-chart", **example}) == []


@pytest.mark.parametrize("edit", [
    lambda f: f.update(format="something-else"),
    lambda f: f["data"].update(version=3),
    lambda f: f["data"]["boxes"][0].update(shape="circle"),
    lambda f: f["data"]["edges"][0]["to"].update(side="middle"),
    lambda f: f["data"]["boxes"][1]["badges"].append({"type": "damage", "text": "2d6"}),
    lambda f: f["data"]["boxes"][0].update(count=21),
    lambda f: f["data"]["boxes"][0].update(color="yellow"),
    lambda f: f["data"]["boxes"][0].pop("lane"),
    lambda f: f["data"].update(lanes=[]),
], ids=["format", "version", "shape", "side", "badge type", "count", "color", "no lane", "no lanes"])
def test_the_schema_refuses_what_import_would_refuse_or_quietly_change(edit):
    file = json.loads(FIXTURE.read_text())
    edit(file)
    assert errors(file)


@pytest.mark.parametrize("url,mimetype", AI_URLS.items())
def test_ai_files_are_served_to_anyone(client, url, mimetype):
    resp = client.get(url)
    assert resp.status_code == 200
    assert resp.mimetype == mimetype
    assert resp.headers["Access-Control-Allow-Origin"] == "*"


def test_ai_files_use_the_sites_own_address(client, app):
    app.config["BASE_URL"] = "https://flow.example.org"
    for url in AI_URLS:
        text = client.get(url).get_data(as_text=True)
        assert "characterflow.app" not in text, url
    assert json.loads(client.get("/schema/chart-v2.json").data)["$id"] == "https://flow.example.org/schema/chart-v2.json"


def test_llms_txt_links_the_guide_and_schema(client):
    text = client.get("/llms.txt").get_data(as_text=True)
    assert "https://characterflow.app/chart-format.md" in text
    assert "https://characterflow.app/schema/chart-v2.json" in text


def test_robots_never_hides_the_ai_files(client):
    disallowed = [line.split(":", 1)[1].strip() for line in client.get("/robots.txt").get_data(as_text=True).splitlines()
                  if line.startswith("Disallow:")]
    for url in AI_URLS:
        assert not any(url.startswith(path) for path in disallowed if path), url


def test_the_sitemap_lists_the_guide(client):
    assert b"<loc>https://characterflow.app/chart-format.md</loc>" in client.get("/sitemap.xml").data


def test_the_ai_editing_page_gives_a_prompt_with_this_sites_guide(client, app):
    app.config["BASE_URL"] = "https://flow.example.org"
    text = client.get("/ai-editing").get_data(as_text=True)
    assert "https://flow.example.org/chart-format.md" in text
    assert 'href="/schema/chart-v2.json"' in text
    assert 'href="/ai-editing"' in client.get("/faq").get_data(as_text=True)
