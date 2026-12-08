---
title: Call budget for live mode
subtitle: How Django decides a call before it leaves the process
lang: en
glossary:
  Gate: The single function every outbound HTTP call must pass before httpx sends it
  Lease: A reserved slice of provider budget. Spend it only if the request is actually sent
  Single-flight: One in-flight fetch for a cache key. Later callers wait for that result instead of calling again
  Location-call: Open-Meteo's unit of cost. One coordinate inside a batch counts as one call, not the HTTP request
---

~~~hero
{
  "kicker": "Django live path",
  "title": "No provider call leaves Django until the gate can pay for it",
  "body": "Live mode stays a normal HTTP request. The new piece is a [[Gate]] in front of OSRM, Open-Meteo, Photon, and Nominatim. It spends cache first, reserves a [[Lease]], and refuses the network when the bucket is empty.",
  "tags": ["inside the request", "shared cache", "no job queue"]
}
~~~

~~~metrics
{
  "title": "Ceilings we keep, under the published caps",
  "items": [
    { "label": "OSRM", "value": "1 / 1.1s", "note": "public demo allows 1/s", "spark": [1, 1, 1, 1, 1] },
    { "label": "Open-Meteo / min", "value": "480", "note": "provider cap is 600 [[Location-call]]s", "spark": [80, 160, 320, 480, 480] },
    { "label": "Open-Meteo / day", "value": "8,000", "note": "provider cap is 10,000 per IP", "spark": [1, 2, 4, 6, 8] },
    { "label": "Nominatim", "value": "1 / 1.1s", "note": "usage policy is 1 request/s", "spark": [1, 1, 1, 1, 1] }
  ]
}
~~~

~~~splitPanel
{
  "variant": "quote",
  "quote": "A 429 is a planning failure. The gate should run out of budget before the provider does.",
  "attribution": "Call rule for analyze_live_routes"
}
~~~

~~~layeredArchitecture
{
  "title": "The view never talks to a provider. The planner asks the gate.",
  "stage": { "width": 1180, "height": 560 },
  "lanes": [
    { "id": "edge", "title": "Request", "subtitle": "one POST, still synchronous" },
    { "id": "plan", "title": "Planners", "subtitle": "decide the minimum work" },
    { "id": "gate", "title": "Gate", "subtitle": "Django cache, shared by workers" },
    { "id": "net", "title": "Providers", "subtitle": "called only with a lease" }
  ],
  "nodes": [
    { "id": "view", "lane": "edge", "row": 0, "kind": "api", "title": "analyze_routes_view", "body": "validate, then live or demo" },
    { "id": "routes", "lane": "plan", "row": 0, "kind": "worker", "title": "Route planner", "body": "dirs cache, then 1 road" },
    { "id": "wx", "lane": "plan", "row": 1, "kind": "worker", "title": "Weather planner", "body": "cold points only" },
    { "id": "geo", "lane": "plan", "row": 2, "kind": "worker", "title": "Place planner", "body": "hubs, then one geocoder" },
    { "id": "admit", "lane": "gate", "row": 0, "kind": "data", "title": "admit()", "body": "token buckets + cooldown" },
    { "id": "flight", "lane": "gate", "row": 1, "kind": "data", "title": "single-flight", "body": "inflight:{key}" },
    { "id": "osrm", "lane": "net", "row": 0, "kind": "provider", "title": "OSRM", "body": "1 call, vias if a token remains" },
    { "id": "meteo", "lane": "net", "row": 1, "kind": "provider", "title": "Open-Meteo", "body": "one batch, ≤ admitted points" },
    { "id": "geoapi", "lane": "net", "row": 2, "kind": "provider", "title": "Photon → Nominatim", "body": "stop at the first hit" }
  ],
  "edges": [
    { "from": "view", "to": "routes", "step": 1, "label": "live" },
    { "from": "view", "to": "wx", "step": 2, "label": "after roads" },
    { "from": "routes", "to": "admit", "step": 3, "label": "cost 1" },
    { "from": "wx", "to": "admit", "step": 4, "label": "cost = cold points" },
    { "from": "geo", "to": "admit", "step": 5, "label": "cost 1" },
    { "from": "admit", "to": "flight", "style": "dashed", "label": "same key waits" },
    { "from": "admit", "to": "osrm", "step": 6, "label": "lease" },
    { "from": "admit", "to": "meteo", "step": 7, "label": "lease" },
    { "from": "admit", "to": "geoapi", "style": "dashed", "label": "search only" }
  ]
}
~~~

~~~flow
{
  "title": "A live trip spends cache, then one road call, then only the cold forecast points",
  "nodes": [
    { "label": "Coords in", "note": "skip geocode when lng/lat exist" },
    { "label": "dirs: cache", "note": "hit returns 0 OSRM calls" },
    { "label": "Admit 1 road", "note": "via probes only if a token is left" },
    { "label": "wxpt: cache", "note": "drop points we already stored" },
    { "label": "Admit cold set", "note": "min(80, minute left, day left)" },
    { "label": "Score here", "note": "nearest forecast fills the gaps" }
  ]
}
~~~

~~~motionStage
{
  "title": "140 forecast points become 1 request for 48",
  "body": "Same trip, second click. Roads are cached. Only new weather points ask the gate.",
  "stage": { "width": 1180, "height": 460 },
  "objects": [
    { "id": "req", "type": "window", "x": 40, "y": 70, "w": 280, "h": 250, "title": "POST /api/route-analyses/", "body": "Chicago → Dallas\ninterval 10 mi\nmode live" },
    { "id": "osrm", "type": "metric", "x": 370, "y": 60, "w": 220, "h": 120, "label": "OSRM calls", "value": "0" },
    { "id": "wx", "type": "metric", "x": 620, "y": 60, "w": 240, "h": 120, "label": "Weather locations", "value": "0" },
    { "id": "day", "type": "metric", "x": 890, "y": 60, "w": 240, "h": 120, "label": "Day bucket left", "value": "8,000", "opacity": 0.45 },
    { "id": "status", "type": "badge", "x": 370, "y": 230, "w": 280, "h": 48, "title": "Planning" },
    { "id": "note", "type": "note", "x": 680, "y": 220, "w": 450, "h": 140, "body": "Nothing has left the process.", "opacity": 0.4 }
  ],
  "steps": [
    {
      "title": "Plan, do not call",
      "body": "The view has a valid body. Both meters are still zero.",
      "states": {
        "req": { "status": "active" },
        "status": { "title": "Planning" },
        "note": { "opacity": 1, "body": "Nothing has left the process." }
      }
    },
    {
      "title": "Roads are already cached",
      "body": "dirs: hits. The OSRM meter stays at 0.",
      "states": {
        "osrm": { "value": "0", "emphasis": "success" },
        "status": { "title": "Route cache hit" },
        "note": { "opacity": 1, "body": "No OSRM token is taken." }
      }
    },
    {
      "title": "92 points are already warm",
      "body": "140 checkpoints round to the wxpt cache. 92 are warm. 48 are cold.",
      "states": {
        "wx": { "value": "48 cold", "emphasis": "focus" },
        "status": { "title": "48 need weather" },
        "note": { "opacity": 1, "body": "Warm points are free. They do not touch the bucket." }
      }
    },
    {
      "title": "The gate can pay for 48",
      "body": "48 is under the minute cap and the day cap. One lease covers the batch.",
      "states": {
        "wx": { "value": "48 leased", "emphasis": "focus" },
        "day": { "opacity": 1, "value": "7,952" },
        "status": { "title": "Lease granted" },
        "note": { "opacity": 1, "body": "Day bucket drops by the location count, not by 1." }
      }
    },
    {
      "title": "One HTTP call, then local scoring",
      "body": "Open-Meteo is called once. Every checkpoint copies the nearest stored hour.",
      "states": {
        "req": { "title": "200 route-weather-v1", "body": "3 routes\nscored locally", "emphasis": "success" },
        "status": { "title": "Sent 1 weather call", "emphasis": "success" },
        "note": { "opacity": 1, "body": "A second identical POST waits on single-flight and sends nothing." }
      }
    }
  ]
}
~~~

~~~matrix
{
  "title": "Each provider has a unit, a ceiling, and a refusal that still returns a trip",
  "search": true,
  "columns": [
    { "key": "provider", "label": "Provider", "minWidth": "150px" },
    { "key": "unit", "label": "What we count", "minWidth": "160px" },
    { "key": "cap", "label": "Our ceiling", "minWidth": "140px" },
    { "key": "when", "label": "When the bucket is empty", "minWidth": "280px" },
    { "key": "http", "label": "User still gets", "width": "150px" }
  ],
  "rows": [
    {
      "provider": "OSRM",
      "unit": "1 HTTP call",
      "cap": "1 each 1.1s, max 3 per trip",
      "when": "Return the roads already in hand. Skip via probes.",
      "http": { "badge": "200", "tone": "success" }
    },
    {
      "provider": "Open-Meteo",
      "unit": "1 [[Location-call]] per coordinate",
      "cap": "480 / min · 4,000 / hour · 8,000 / day",
      "when": "Thin the cold set to whatever is left. Nearest hour fills the rest.",
      "http": { "badge": "200", "tone": "success" }
    },
    {
      "provider": "Open-Meteo, day empty",
      "unit": "same location-calls",
      "cap": "0 left until UTC midnight",
      "when": "Do not call. Cooldown key `budget:wx:day:stop`.",
      "http": { "badge": "429", "tone": "warning" }
    },
    {
      "provider": "Photon",
      "unit": "1 HTTP call",
      "cap": "2 / s",
      "when": "Serve the hub list. Do not continue to a worldwide retry.",
      "http": { "badge": "200", "tone": "success" }
    },
    {
      "provider": "Nominatim",
      "unit": "1 HTTP call",
      "cap": "1 each 1.1s",
      "when": "Only if Photon returned nothing and a token exists.",
      "http": { "badge": "200", "tone": "success" }
    }
  ]
}
~~~

~~~splitPanel
{
  "variant": "2col",
  "title": "Two planners, one admit() function",
  "items": [
    {
      "kicker": "Routes",
      "title": "Buy the first road. Treat alternates as optional.",
      "list": [
        "`dirs:` hit → cost 0",
        "Miss → [[Lease]] of 1 for the primary OSRM call",
        "A via probe needs its own lease",
        "Denied lease: keep the routes already parsed",
        "Cache the list for 30 minutes, including a short `NO_ROUTE`"
      ]
    },
    {
      "kicker": "Weather",
      "title": "Pay only for coordinates that are not in wxpt.",
      "list": [
        "Round to 3 decimals, then subtract cache hits",
        "`admit(\"open-meteo\", len(cold))`",
        "Granted count can be smaller than requested",
        "Space the granted points along the corridor",
        "Write `wxpt:` only for points we actually fetched"
      ]
    }
  ]
}
~~~

~~~decisionTree
{
  "title": "admit() answers before httpx is opened",
  "items": [
    { "level": 0, "condition": "Cooldown key is set", "result": "Deny. Provider already said stop." },
    { "level": 0, "condition": "[[Single-flight]] lock exists for this key", "result": "Wait up to 8s for the other caller’s cache write." },
    { "level": 0, "condition": "Bucket can cover the full cost", "result": "Grant the lease. Caller may send." },
    { "level": 0, "condition": "Bucket can cover part of a weather batch", "result": "Grant the smaller count. Planner thins." },
    { "level": 0, "condition": "Bucket cannot cover one road or one search", "result": "Deny. Route planner degrades; search uses hubs." },
    { "level": 1, "condition": "Weather day bucket is also empty", "result": "429 RATE_LIMITED. Hint: Demo, or wait until tomorrow." }
  ]
}
~~~

~~~codeAnnotation
{
  "title": "The only new call site is admit(). Providers stay behind it.",
  "code": "lease = admit(\"open-meteo\", cost=len(cold))\nif lease.granted == 0 and lease.reason == \"day\":\n    raise UpstreamRateLimitError(\"Weather budget is spent for today.\")\nfetch_these = thin(cold, lease.granted)\ntry:\n    payload = http_get(OPEN_METEO, fetch_these)\n    lease.spend()\nfinally:\n    lease.release_unspent()",
  "annotations": [
    { "ref": "admit", "body": "Reads three counters in Django cache: minute, hour, and day. Returns a granted count, which may be less than cost." },
    { "ref": "lease.spend", "body": "Increments the counters by the number of locations actually sent. A denied or cancelled lease increments nothing." },
    { "ref": "release_unspent", "body": "If the process crashes after admit and before send, the reservation expires with the cache TTL. No refund loop." }
  ]
}
~~~

~~~matrix
{
  "title": "Cache keys are the budget. Valkey makes the two Gunicorn workers share them.",
  "columns": [
    { "key": "key", "label": "Key", "minWidth": "240px" },
    { "key": "ttl", "label": "TTL", "width": "110px" },
    { "key": "holds", "label": "Holds", "minWidth": "280px" },
    { "key": "where", "label": "Shared?", "width": "140px" }
  ],
  "rows": [
    { "key": "`budget:osrm:next`", "ttl": "2s", "holds": "Monotonic time of the next legal OSRM call", "where": { "badge": "Valkey", "tone": "accent" } },
    { "key": "`budget:wx:min:{yyyymmddHHMM}`", "ttl": "120s", "holds": "Location-calls spent this minute", "where": { "badge": "Valkey", "tone": "accent" } },
    { "key": "`budget:wx:hour:{yyyymmddHH}`", "ttl": "2h", "holds": "Location-calls spent this hour", "where": { "badge": "Valkey", "tone": "accent" } },
    { "key": "`budget:wx:day:{yyyymmdd}`", "ttl": "26h", "holds": "Location-calls spent this UTC day", "where": { "badge": "Valkey", "tone": "accent" } },
    { "key": "`budget:wx:day:stop`", "ttl": "until UTC midnight", "holds": "Set when Open-Meteo says the daily quota is gone", "where": { "badge": "Valkey", "tone": "warning" } },
    { "key": "`inflight:{provider}:{hash}`", "ttl": "20s", "holds": "[[Single-flight]] lock. Second caller waits.", "where": { "badge": "Valkey", "tone": "accent" } },
    { "key": "`dirs:` and `wxpt:`", "ttl": "30m / 10m", "holds": "The answers. A hit never reaches admit().", "where": { "badge": "already there", "tone": "success" } }
  ]
}
~~~

~~~kanban
{
  "title": "What lands in the Django tree, and what stays out",
  "columns": [
    {
      "title": "Add",
      "icon": "+",
      "tone": "success",
      "items": [
        "`routing/services/budget.py` — admit, spend, cooldown",
        "Route planner calls admit before each OSRM request",
        "Weather planner subtracts `wxpt:` hits, then admits the rest",
        "Geocode planner admits Photon, then Nominatim, and stops",
        "View maps a hard day-stop to 429 `RATE_LIMITED`"
      ]
    },
    {
      "title": "Leave alone",
      "icon": "–",
      "tone": "info",
      "items": [
        "No Celery, cron, or background worker",
        "Demo mode still makes zero provider calls",
        "Risk math in `routing/domain/risk.py` stays local",
        "The browser still makes one POST per trip",
        "SQLite stays unused"
      ]
    },
    {
      "title": "Required for two workers",
      "icon": "!",
      "tone": "warning",
      "items": [
        "Coolify already has Valkey via `CACHE_URL`",
        "Render’s two Gunicorn workers need that same URL",
        "Without it, each worker keeps a private bucket and can still overshoot"
      ]
    }
  ]
}
~~~
