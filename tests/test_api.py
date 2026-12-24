import json
import re
import struct
from datetime import date
from html.parser import HTMLParser
from pathlib import Path
from xml.etree import ElementTree

import pytest

from app import create_app, db
from app.routes import MAX_DEPTH


@pytest.fixture
def app(tmp_path):
    app = create_app(str(tmp_path / "test.db"), max_charts=5)
    app.config["TESTING"] = True
    return app


@pytest.fixture
def client(app):
    return app.test_client()


SAMPLE = {
    "character": {"name": "Brakka", "abilities": [{"name": "STR", "score": 16}]},
    "boxes": [{"id": "b1", "x": 10, "y": 20, "w": 160, "h": 70, "text": "Rage?", "color": "#fde68a"}],
    "edges": [],
}


def create(client, name="A", data=None):
    resp = client.post("/api/charts", json={"name": name, "data": data or {}})
    assert resp.status_code == 201
    return resp.get_json()


def test_there_is_no_chart_list(client):
    create(client)
    assert client.get("/api/charts").status_code == 405


def test_create_returns_keys_not_id(client):
    chart = create(client, "Brakka", SAMPLE)
    assert chart["name"] == "Brakka"
    assert len(chart["edit_key"]) >= 22 and len(chart["view_key"]) >= 22
    assert chart["edit_key"] != chart["view_key"]
    assert "id" not in chart


def test_edit_round_trip(client):
    chart = create(client, "Brakka", SAMPLE)
    fetched = client.get(f"/api/edit/{chart['edit_key']}").get_json()
    assert fetched["data"] == SAMPLE
    assert fetched["view_key"] == chart["view_key"]
    assert fetched["edit_key"] == chart["edit_key"]
    assert "id" not in fetched


def test_create_requires_name(client):
    assert client.post("/api/charts", json={"name": "  "}).status_code == 400
    assert client.post("/api/charts", json={}).status_code == 400


def test_duplicate_names_allowed(client):
    a, b = create(client, "Brakka"), create(client, "Brakka")
    assert a["edit_key"] != b["edit_key"]


def test_update_data_and_rename(client):
    key = create(client)["edit_key"]
    resp = client.put(f"/api/edit/{key}", json={"data": SAMPLE})
    assert resp.get_json()["data"] == SAMPLE
    resp = client.put(f"/api/edit/{key}", json={"name": "B"})
    assert resp.get_json()["name"] == "B"
    assert resp.get_json()["data"] == SAMPLE
    assert client.put(f"/api/edit/{key}", json={"name": " "}).status_code == 400


def test_unknown_keys_are_404(client):
    assert client.get("/api/edit/nope").status_code == 404
    assert client.put("/api/edit/nope", json={"data": {}}).status_code == 404
    assert client.delete("/api/edit/nope").status_code == 404
    assert client.get("/api/view/nope").status_code == 404
    assert client.post("/api/view/nope/copy", json={"name": "x"}).status_code == 404


def test_view_key_is_read_only(client):
    chart = create(client, "A", SAMPLE)
    view = chart["view_key"]
    resp = client.get(f"/api/view/{view}")
    assert resp.get_json() == {"name": "A", "data": SAMPLE, "updated_at": chart["updated_at"]}
    # A view key can't be used as an edit key, and the view routes don't write.
    assert client.get(f"/api/edit/{view}").status_code == 404
    assert client.put(f"/api/edit/{view}", json={"name": "Defaced"}).status_code == 404
    assert client.delete(f"/api/edit/{view}").status_code == 404
    assert client.put(f"/api/view/{view}", json={"name": "Defaced"}).status_code == 405
    assert client.delete(f"/api/view/{view}").status_code == 405
    assert client.get(f"/api/edit/{chart['edit_key']}").get_json()["name"] == "A"


def test_delete(client):
    key = create(client)["edit_key"]
    assert client.delete(f"/api/edit/{key}").status_code == 204
    assert client.get(f"/api/edit/{key}").status_code == 404
    assert client.delete(f"/api/edit/{key}").status_code == 404


def test_copy_from_view_key(client):
    chart = create(client, "A", SAMPLE)
    resp = client.post(f"/api/view/{chart['view_key']}/copy", json={"name": "A copy"})
    assert resp.status_code == 201
    copy = resp.get_json()
    assert copy["data"] == SAMPLE
    assert copy["edit_key"] != chart["edit_key"]
    assert client.post(f"/api/view/{chart['view_key']}/copy", json={}).status_code == 400


def test_body_size_limit(client):
    create(client, "A", {"notes": "x" * 100_000})
    big = {"notes": "x" * (128 * 1024)}
    resp = client.post("/api/charts", json={"name": "A", "data": big})
    assert resp.status_code == 413
    assert resp.get_json() == {"error": "chart is too large"}


def budget_app(tmp_path, room):
    """An app whose byte budget leaves `room` bytes over the empty database."""
    path = str(tmp_path / "budget.db")
    db.init(path)
    conn = db.connect(path)
    used = db.used_bytes(conn)
    conn.close()
    return create_app(path, max_bytes=used + room).test_client()


def assert_out_of_space(resp):
    assert resp.status_code == 503
    assert resp.get_json()["error"].startswith("this server is out of space")


def test_byte_budget_refuses_new_charts(tmp_path):
    client = budget_app(tmp_path, 100_000)
    chart = create(client, "A", {"notes": "x" * 60_000})
    assert_out_of_space(client.post("/api/charts", json={"name": "B", "data": {"notes": "x" * 60_000}}))
    assert_out_of_space(client.post(f"/api/view/{chart['view_key']}/copy", json={"name": "A copy"}))
    create(client, "small", SAMPLE)


def test_byte_budget_refuses_growing_updates_only(tmp_path):
    client = budget_app(tmp_path, 100_000)
    key = create(client, "A", {"notes": "x" * 60_000})["edit_key"]
    assert_out_of_space(client.put(f"/api/edit/{key}", json={"data": {"notes": "x" * 120_000}}))
    assert client.put(f"/api/edit/{key}", json={"name": "Renamed"}).status_code == 200
    assert client.put(f"/api/edit/{key}", json={"data": {"notes": "x" * 50_000}}).status_code == 200
    assert client.put(f"/api/edit/{key}", json={"data": {"notes": "x" * 55_000}}).status_code == 200
    assert client.put("/api/edit/nope", json={"data": SAMPLE}).status_code == 404


def test_deleting_frees_byte_budget(tmp_path):
    client = budget_app(tmp_path, 100_000)
    key = create(client, "A", {"notes": "x" * 60_000})["edit_key"]
    assert client.delete(f"/api/edit/{key}").status_code == 204
    create(client, "B", {"notes": "x" * 60_000})


def test_chart_cap(client):
    for i in range(5):
        create(client, f"c{i}")
    resp = client.post("/api/charts", json={"name": "one more"})
    assert resp.status_code == 503
    assert resp.get_json()["error"].startswith("this server is full")


def test_security_headers(client):
    for resp in (client.get("/"), client.get("/api/view/nope")):
        assert resp.headers["Referrer-Policy"] == "no-referrer"
        assert resp.headers["X-Content-Type-Options"] == "nosniff"
        csp = resp.headers["Content-Security-Policy"]
        assert "default-src 'self'" in csp
        assert "base-uri 'none'" in csp and "form-action 'self'" in csp and "object-src 'none'" in csp


def test_hsts_only_over_https(client):
    assert "Strict-Transport-Security" not in client.get("/").headers
    secure = client.get("/", headers={"X-Forwarded-Proto": "https"})
    assert secure.headers["Strict-Transport-Security"] == "max-age=31536000"


def test_api_responses_are_not_cached(client):
    chart = create(client)
    for resp in (
        client.get(f"/api/edit/{chart['edit_key']}"),
        client.get(f"/api/view/{chart['view_key']}"),
        client.get("/api/edit/nope"),
    ):
        assert resp.headers["Cache-Control"] == "no-store"
    assert client.get("/").headers.get("Cache-Control") != "no-store"


@pytest.mark.parametrize("body", ["[1]", '"x"', "3"])
def test_non_object_body_is_400(client, body):
    chart = create(client)
    for method, url in (
        ("post", "/api/charts"),
        ("put", f"/api/edit/{chart['edit_key']}"),
        ("post", f"/api/view/{chart['view_key']}/copy"),
    ):
        resp = getattr(client, method)(url, data=body, content_type="application/json")
        assert resp.status_code == 400
        assert resp.get_json() == {"error": "body must be a JSON object"}


def nested(depth):
    """A chart body whose deepest list sits `depth` levels down (the body itself is level 1)."""
    lists = depth - 2
    return f'{{"name":"A","data":{{"x":{"[" * lists}{"]" * lists}}}}}'


def test_nesting_up_to_the_limit_is_allowed(client):
    resp = client.post("/api/charts", data=nested(MAX_DEPTH), content_type="application/json")
    assert resp.status_code == 201


@pytest.mark.parametrize("depth", [MAX_DEPTH + 1, 60_000])
def test_deeply_nested_json_is_400_not_500(client, depth):
    # 60,000 levels is about the deepest body under the size limit. It can hit Python's parser
    # limit on some versions and parse on others; both are refused.
    chart = create(client)
    for method, url in (
        ("post", "/api/charts"),
        ("put", f"/api/edit/{chart['edit_key']}"),
        ("post", f"/api/view/{chart['view_key']}/copy"),
    ):
        resp = getattr(client, method)(url, data=nested(depth), content_type="application/json")
        assert resp.status_code == 400
        assert resp.get_json() == {"error": "JSON is nested too deeply"}


def test_healthz(client):
    resp = client.get("/healthz")
    assert resp.status_code == 200 and resp.data == b"ok"


def test_index_served(client):
    resp = client.get("/")
    assert resp.status_code == 200
    assert b"Character Flow" in resp.data


class Head(HTMLParser):
    """The <head>'s meta properties and names, link rels, and JSON-LD blocks."""

    def __init__(self, html):
        super().__init__()
        self.meta, self.links, self.json_ld, self._in_ld = {}, {}, [], False
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "meta" and "content" in a:
            self.meta[a.get("property") or a.get("name")] = a["content"]
        elif tag == "link":
            self.links[a["rel"]] = a["href"]
        self._in_ld = tag == "script" and a.get("type") == "application/ld+json"

    def handle_data(self, data):
        if self._in_ld:
            self.json_ld.append(json.loads(data))
            self._in_ld = False


def assert_preview(client, head, url):
    """Link previews (Slack, Discord, social sites) have what they need, and the image is real."""
    assert head.links["canonical"] == url and head.meta["og:url"] == url
    for key in ("og:title", "og:description", "og:site_name", "og:image:alt", "description"):
        assert head.meta[key].strip(), key
    assert len(head.meta["description"]) <= 160, "search results cut longer descriptions"
    assert head.meta["twitter:card"] == "summary_large_image"
    image = head.meta["og:image"]
    assert image.startswith("https://characterflow.app/static/")
    resp = client.get(image.removeprefix("https://characterflow.app"))
    assert resp.status_code == 200 and resp.mimetype == "image/png"
    width, height = struct.unpack(">II", resp.data[16:24])
    assert (width, height) == (int(head.meta["og:image:width"]), int(head.meta["og:image:height"])) == (1200, 630)


def test_home_page_has_link_preview_and_structured_data(client):
    head = Head(client.get("/").get_data(as_text=True))
    assert_preview(client, head, "https://characterflow.app/")
    [app_info] = head.json_ld
    assert app_info["@type"] == "WebApplication" and app_info["url"] == "https://characterflow.app/"


def test_static_pages_have_link_preview(client):
    head = Head(client.get("/faq").get_data(as_text=True))
    assert_preview(client, head, "https://characterflow.app/faq")
    assert head.meta["og:title"] == "FAQ · Character Flow"


def test_static_page_links_follow_base_url(client, app):
    app.config["BASE_URL"] = "https://flow.example.org"
    head = Head(client.get("/faq").get_data(as_text=True))
    assert head.links["canonical"] == "https://flow.example.org/faq"
    assert head.meta["og:image"] == "https://flow.example.org/static/media/social-card.png"


def test_www_redirects_to_bare_domain(client):
    resp = client.get("/static/favicon.svg", base_url="https://www.characterflow.app")
    assert resp.status_code == 301
    assert resp.headers["Location"] == "https://characterflow.app/static/favicon.svg"


def test_www_redirect_keeps_https_behind_a_proxy(client):
    resp = client.get("/", base_url="http://www.characterflow.app", headers={"X-Forwarded-Proto": "https"})
    assert resp.status_code == 301
    assert resp.headers["Location"] == "https://characterflow.app/"


def test_www_redirect_keeps_the_query(client):
    resp = client.get("/?a=1&b=2", base_url="https://www.characterflow.app")
    assert resp.headers["Location"] == "https://characterflow.app/?a=1&b=2"


def test_www_redirect_ignores_other_hosts(client):
    # The Host header must not choose where visitors are sent.
    resp = client.get("/", base_url="https://www.evil.example")
    assert resp.status_code == 200


def test_www_redirect_follows_base_url(client, app):
    app.config["BASE_URL"] = "https://flow.example.org"
    resp = client.get("/x", base_url="http://www.flow.example.org")
    assert resp.status_code == 301
    assert resp.headers["Location"] == "https://flow.example.org/x"
    assert client.get("/", base_url="https://www.characterflow.app").status_code == 200


def test_static_page_uses_shared_layout(client):
    resp = client.get("/faq")
    assert resp.status_code == 200
    html = resp.get_data(as_text=True)
    assert "<title>FAQ · Character Flow</title>" in html
    assert '/static/css/app.css' in html
    assert "Content-Security-Policy" in resp.headers


def test_release_notes_match_the_changelog(client):
    """Every release on the page is a real one, with its real date, newest first."""
    html = client.get("/release-notes").get_data(as_text=True)
    noted = re.findall(r'id="v([\d.]+)">.*?Version ([\d.]+) · <time datetime="([\d-]+)">([^<]+)</time>', html, re.S)
    assert len(noted) == html.count('id="v') > 0
    changelog = (Path(__file__).parent.parent / "CHANGELOG.md").read_text()
    released = dict(re.findall(r"^## \[([\d.]+)\] - ([\d-]+)$", changelog, re.M))
    for anchor, version, day, shown in noted:
        assert anchor == version
        assert released[version] == day, version
        assert shown == f"{date.fromisoformat(day):%B} {date.fromisoformat(day).day}, {day[:4]}"
    versions = [tuple(map(int, v.split("."))) for _, v, _, _ in noted]
    assert versions == sorted(versions, reverse=True)
    assert "https://github.com/pberry/character-flow/blob/main/CHANGELOG.md" in html


def test_unknown_or_odd_page_is_404(client):
    for path in ("/nope", "/base", "/FAQ", "/faq.html", "/..%2Fbase"):
        assert client.get(path).status_code == 404, path


def test_robots_blocks_stats_and_points_to_sitemap(client):
    resp = client.get("/robots.txt")
    assert resp.status_code == 200
    assert resp.mimetype == "text/plain"
    lines = resp.get_data(as_text=True).splitlines()
    assert lines[0] == "User-agent: *"
    assert "Disallow: /stats" in lines
    assert "Sitemap: https://characterflow.app/sitemap.xml" in lines


def test_sitemap_lists_home_and_static_pages_but_not_stats(client):
    resp = client.get("/sitemap.xml")
    assert resp.status_code == 200
    assert resp.mimetype == "application/xml"
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    locs = [e.text for e in ElementTree.fromstring(resp.data).findall("s:url/s:loc", ns)]
    assert locs[0] == "https://characterflow.app/"
    assert "https://characterflow.app/faq" in locs
    assert not any("stats" in loc for loc in locs)
    # Every listed page is really served.
    for loc in locs:
        assert client.get(loc.removeprefix("https://characterflow.app")).status_code == 200, loc


def test_sitemap_and_robots_follow_base_url(client, app):
    app.config["BASE_URL"] = "https://flow.example.org"
    assert b"Sitemap: https://flow.example.org/sitemap.xml" in client.get("/robots.txt").data
    assert b"<loc>https://flow.example.org/faq</loc>" in client.get("/sitemap.xml").data


@pytest.fixture
def limited(tmp_path):
    app = create_app(str(tmp_path / "limited.db"), create_limit=2)
    return app, app.test_client()


def test_new_charts_are_rate_limited(limited):
    _app, client = limited
    create(client)
    create(client)
    resp = client.post("/api/charts", json={"name": "C"})
    assert resp.status_code == 429
    assert resp.get_json()["error"] == "too many new charts from your network; please try again in 60 minutes"
    assert int(resp.headers["Retry-After"]) > 3500
    assert resp.headers["Cache-Control"] == "no-store"


def test_copies_count_toward_the_limit(limited):
    _app, client = limited
    chart = create(client)
    assert client.post(f"/api/view/{chart['view_key']}/copy", json={"name": "B"}).status_code == 201
    assert client.post(f"/api/view/{chart['view_key']}/copy", json={"name": "C"}).status_code == 429


def test_invalid_requests_dont_use_up_the_limit(limited):
    _app, client = limited
    for _ in range(3):
        assert client.post("/api/charts", json={}).status_code == 400
        assert client.post("/api/view/nope/copy", json={"name": "B"}).status_code == 404
    create(client)
    create(client)


def test_limit_is_per_client(limited):
    _app, client = limited
    for _ in range(2):
        client.post("/api/charts", json={"name": "A"}, environ_base={"REMOTE_ADDR": "10.0.0.1"})
    resp = client.post("/api/charts", json={"name": "A"}, environ_base={"REMOTE_ADDR": "10.0.0.2"})
    assert resp.status_code == 201


def test_client_ip_header_trusted_only_when_configured(limited):
    app, client = limited
    spoof = lambda ip: client.post("/api/charts", json={"name": "A"}, headers={"Fly-Client-IP": ip})
    # Unconfigured: a client can't dodge the limit by inventing addresses.
    assert [spoof(ip).status_code for ip in ("1.1.1.1", "2.2.2.2", "3.3.3.3")] == [201, 201, 429]
    app.config["CLIENT_IP_HEADER"] = "Fly-Client-IP"
    assert spoof("4.4.4.4").status_code == 201


def test_limit_zero_turns_it_off(tmp_path):
    client = create_app(str(tmp_path / "off.db"), create_limit=0).test_client()
    for _ in range(25):
        create(client)
