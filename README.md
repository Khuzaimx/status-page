# Status page

A static uptime page. No build step, no framework, no dependencies — three
files and a config. GitHub Pages serves it, so it stays up when the services
it reports on do not.

```
index.html           markup
style.css            light + dark, system fonts
app.js               fetch, render, refresh
sw.js                service worker — caches the shell, never the status
manifest.webmanifest installable-app metadata
icons/               app icons
services.json        what to watch  ← the only file you normally edit
```

Installable: open it in Chrome and use **Install** (desktop) or *Add to Home
screen* (Android), and it runs in its own window. The service worker caches
only the page itself — never the status data, because a cached status page
would show green through an outage, which is worse than no page at all.

## Groups

Two levels, both collapsible and open by default:

```
SellerNest          ← one per source in services.json
  SJ Store          ← one per `group` in that source's feed
    Price push
    Sync
  StockWise
    Item sync
```

Every head carries the worst status beneath it, so a collapsed section still
shows trouble. Sub-sections appear in the order the feed sends them, which is
the order an admin set — not alphabetical, which would put "SJ Store" above
"SellerNest" on a capital letter. A service with no `group` hangs directly off
its source.

Colour means status and nothing else: a green, amber or red mark on this page
is never decoration.

## Adding a service

Everything the page shows comes from `services.json`:

```json
{
  "title": "SellerNest Status",
  "tagline": "Live health of the sync services and sites we run.",
  "refreshSeconds": 60,
  "sources": [
    { "id": "sellernest", "label": "SellerNest", "url": "https://sellernest.greenlooperp.com/api/public/status/sellernest/" }
  ]
}
```

Add another object to `sources` for each further backend. Push to `main` and
Pages redeploys. A source that can't be reached is rendered as an error row
rather than thrown — one unreachable backend must not blank the whole page.

With more than one source, each service is headed by its source label, so
several products can share one page without their service names colliding.

## The feed each source must serve

Any host can feed this page as long as it answers with this shape over CORS:

```json
{
  "name": "SellerNest Status",
  "status": "up",
  "slot_count": 50,
  "updated_at": "2026-12-06T09:00:00Z",
  "services": [
    {
      "name": "Price push",
      "group": "SJ Store",
      "status": "up",
      "uptime": 98.0,
      "period_minutes": 90,
      "window": "3d",
      "slots": [{ "at": "2026-12-06T07:30:00Z", "status": "up", "checks": 1 }]
    }
  ]
}
```

- `status` is `up`, `degraded` or `down`. The worst service sets the banner.
- **One slot is one expected run**, `period_minutes` wide, oldest → newest.
  A slot with `"status": null` means no data — the run is still in its window,
  or the check did not exist yet — and is left out of `uptime`. A finished slot
  with `"checks": 0` is an outage: the run never started.
- `window` is how far back the whole bar reaches, already humanised (`6h`, `3d`).
- `uptime` is the share of answered slots that were healthy, or `null`.

SellerNest serves this at `GET /api/public/status/<slug>/`
(`backend/status_page/`). The endpoint is deliberately public and carries no
company name, account id, internal check type or error text — only the display
name an admin published, a coarse status, and the run history.

## Publishing a SellerNest page

```
manage.py seed_status_page --org <external_int_id> --slug sellernest --name "SellerNest Status"
```

That creates the page **private** and lists the org's visible monitor checks as
services. Review the display names — they are what the public sees — then
re-run with `--publish`. Nothing is ever exposed by existing: the page must be
public *and* each check must have been added to it.

## Running it locally

Needs a server, not `file://`, because it fetches `services.json`:

```
python3 -m http.server 8080
```
