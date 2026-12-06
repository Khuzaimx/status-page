# Status page

A static uptime page. No build step, no framework, no dependencies — three
files and a config. GitHub Pages serves it, so it stays up when the services
it reports on do not.

```
index.html      markup
style.css       light + dark, system fonts
app.js          fetch, render, refresh
services.json   what to watch  ← the only file you normally edit
```

## Adding a service

Everything the page shows comes from `services.json`:

```json
{
  "title": "SellerNest Status",
  "tagline": "Live health of the sync services and sites we run.",
  "refreshSeconds": 60,
  "sources": [
    { "id": "sellernest", "label": "SellerNest", "url": "https://YOUR-HOST/api/public/status/sellernest/" }
  ]
}
```

Add another object to `sources` for each further backend. Push to `main` and
Pages redeploys. A source that can't be reached is rendered as an error row
rather than thrown — one unreachable backend must not blank the whole page.

With more than one source, each service is headed by its source label, so
several products can share one page without their service names colliding.

## Before it shows data

The page is live and the SellerNest endpoint works, but they cannot talk to
each other yet. Two things have to be true of every URL in `sources`:

1. **Reachable from the public internet.** SellerNest's host currently answers
   on port 80 only from inside its own network — an upstream firewall drops
   inbound 80, so the server cannot even reach itself on its public address.
   Open the port, or put the endpoint behind something that is already public.
2. **Served over HTTPS.** Pages is HTTPS, and a browser blocks an HTTPS page
   from fetching `http://`. A plain-HTTP endpoint will fail silently in the
   console no matter how healthy it is.

A domain with a certificate in front of the backend satisfies both. Until then
`services.json` keeps a placeholder host rather than a URL that is guaranteed
to fail.

## The feed each source must serve

Any host can feed this page as long as it answers with this shape over CORS:

```json
{
  "name": "SellerNest Status",
  "status": "up",
  "history_days": 90,
  "updated_at": "2026-12-06T09:00:00Z",
  "services": [
    {
      "name": "StockWise sync",
      "group": "SJ Computers",
      "status": "up",
      "uptime": 99.2,
      "days": [{ "date": "2026-09-07", "status": "up", "checks": 16 }]
    }
  ]
}
```

- `status` is `up`, `degraded` or `down`. The worst service sets the banner.
- `days` runs oldest → newest. A day with `"status": null` means no data,
  which is drawn grey and left out of the uptime figure — a service that did
  not exist yet is not an outage.
- `uptime` may be `null` when nothing has been recorded.

SellerNest serves this at `GET /api/public/status/<slug>/`
(`backend/status_page/`). The endpoint is deliberately public and carries no
company name, account id, internal check type or error text — only the display
name an admin published, a coarse status, and the daily history.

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
