---
title: How Route Weather uses data, APIs, and the map
subtitle: Data first, then each backend path, then maps and the city field
lang: en
glossary:
  ETA: Estimated arrival time at a checkpoint, computed from departure plus driving time along the route
  HGV: Heavy goods vehicle — OpenRouteService truck driving profile
  OSRM: Open Source Routing Machine, the free driving router at router.project-osrm.org
  Photon: Komoot's free geocoder over OpenStreetMap, used when no paid key is set
  Checkpoint: A sample point every 10, 25, or 50 miles where weather is scored
---

~~~hero
{
  "title": "Two datasets feed one score: a hand-built storm, or live roads plus hourly weather",
  "body": "The browser never calls Photon, OSRM, Mapbox, or Open-Meteo itself. It talks only to the Django API. Django picks the data source from the mode and from which keys are set.",
  "tags": ["data", "APIs", "MapLibre", "city field"]
}
~~~

~~~matrix
{
  "id": "endpoints",
  "title": "Twelve paths, four views — slash and no-slash hit the same function",
  "body": "Nothing else is mounted. No admin, no auth route. Every response sends `X-API-Contract: route-weather-v1`.",
  "search": true,
  "columns": [
    { "key": "method", "label": "Method", "width": "88px" },
    { "key": "path", "label": "Path", "minWidth": "220px" },
    { "key": "view", "label": "View", "minWidth": "160px" },
    { "key": "job", "label": "What it does", "minWidth": "280px" }
  ],
  "rows": [
    { "group": "Canonical — what the UI calls" },
    {
      "method": { "badge": "GET", "tone": "info" },
      "path": "`/api/health/`",
      "view": "`health_view`",
      "job": "`status`, `service`, `timestamp_utc`"
    },
    {
      "method": { "badge": "GET", "tone": "info" },
      "path": "`/api/schema/`",
      "view": "`schema_view`",
      "job": "OpenAPI 3.1 document, cached 1 hour"
    },
    {
      "method": { "badge": "GET", "tone": "info" },
      "path": "`/api/locations/`",
      "view": "`geocode_view`",
      "job": "City search. UI sends `q`, `page=1`, `page_size=6`"
    },
    {
      "method": { "badge": "POST", "tone": "accent" },
      "path": "`/api/route-analyses/`",
      "view": "`analyze_routes_view`",
      "job": "Scores up to 3 corridors. Optional `Idempotency-Key`"
    },
    { "group": "Aliases — same views, older names" },
    {
      "method": { "badge": "GET", "tone": "info" },
      "path": "`/api/geocode/`",
      "view": "`geocode_view`",
      "job": "Same handler as `/api/locations/`"
    },
    {
      "method": { "badge": "POST", "tone": "accent" },
      "path": "`/api/routes/analyze/`",
      "view": "`analyze_routes_view`",
      "job": "Same handler as `/api/route-analyses/`"
    },
    { "group": "No-slash twins — registered on purpose" },
    {
      "method": { "badge": "GET", "tone": "info" },
      "path": "`/api/health`",
      "view": "`health_view`",
      "job": "Same as `/api/health/`"
    },
    {
      "method": { "badge": "GET", "tone": "info" },
      "path": "`/api/schema`",
      "view": "`schema_view`",
      "job": "Same as `/api/schema/`"
    },
    {
      "method": { "badge": "GET", "tone": "info" },
      "path": "`/api/locations`",
      "view": "`geocode_view`",
      "job": "Same as `/api/locations/`"
    },
    {
      "method": { "badge": "POST", "tone": "accent" },
      "path": "`/api/route-analyses`",
      "view": "`analyze_routes_view`",
      "job": "Same as `/api/route-analyses/`"
    },
    {
      "method": { "badge": "GET", "tone": "info" },
      "path": "`/api/geocode`",
      "view": "`geocode_view`",
      "job": "Same as `/api/geocode/`"
    },
    {
      "method": { "badge": "POST", "tone": "accent" },
      "path": "`/api/routes/analyze`",
      "view": "`analyze_routes_view`",
      "job": "Same as `/api/routes/analyze/`"
    }
  ]
}
~~~

~~~splitPanel
{
  "variant": "2col",
  "title": "Only two calls carry a payload. The other ten are health, schema, or aliases.",
  "items": [
    {
      "kicker": "GET /api/locations/",
      "title": "q, page, page_size or limit",
      "list": [
        "`q` up to 160 characters. Under 2 characters returns an empty page, not an error.",
        "`page` defaults to 1, max 20. `page_size` and `limit` are 1–8, default 5.",
        "200 returns `results` plus `pagination`. 400 is a bad query param.",
        "Browser cache 15 minutes. Server cache 1 hour per query."
      ]
    },
    {
      "kicker": "POST /api/route-analyses/",
      "title": "origin, destination, departure, load",
      "list": [
        "Body: `origin`, `destination` (name or lat/lng), `departure_time`, `load_weight_lbs` 0–200000.",
        "`interval_miles` is 10, 25, or 50. `mode` is `demo` or `live`.",
        "200 is the scored routes. 400 validation or geocoding. 409 key in progress. 422 reused key or no road. 502 weather or routing is down.",
        "Response is `Cache-Control: no-store`."
      ]
    }
  ]
}
~~~

~~~metrics
{
  "title": "What is stored before any outside API is called",
  "items": [
    { "label": "Built-in cities", "value": "61", "note": "US_CITY_FALLBACKS in geocoding.py" },
    { "label": "Hub chips in the UI", "value": "8", "note": "POPULAR_FREIGHT_HUBS" },
    { "label": "Demo corridors", "value": "3", "note": "Hand-drawn NJ–NY polylines" },
    { "label": "Forecast hours on the map", "value": "0–48", "note": "49 heatmap frames" },
    { "label": "Sample spacing", "value": "10 / 25 / 50 mi", "note": "Same sampler in demo and live" }
  ]
}
~~~

~~~splitPanel
{
  "variant": "2col",
  "title": "Demo data is invented geometry and a math storm. Live data is roads and a forecast.",
  "items": [
    {
      "kicker": "Demo data",
      "title": "Trenton to Buffalo is baked in",
      "body": "Three polylines live in `demo.py`. Distances and times are fixed: 374 mi / 6h 52m, 392 mi / 7h 10m, 412 mi / 6h 32m. Weather is a formula of snowbands over the Mohawk Valley, Lake Erie, the Catskills, and the western Alleghenies. Default departure is **2026-12-08 06:00 ET**.",
      "list": [
        "No routing API and no Open-Meteo call",
        "Same checkpoint sampler and risk rules as live",
        "If the stops are not Trenton and Buffalo, the three lines are stretched between the new coordinates"
      ]
    },
    {
      "kicker": "Live data",
      "title": "Coordinates go out, scored routes come back",
      "body": "Origin and destination must already have latitude and longitude. Django asks a router for up to three driving lines, samples checkpoints, then asks Open-Meteo for wind, rain, snow, and temperature at those points.",
      "list": [
        "Departure must sit from 1 day ago through 14 days ahead",
        "Missing forecast hours become Unknown, never Low",
        "Routes cache 30 minutes. Weather caches 10 minutes. Geocodes cache 1 hour."
      ]
    }
  ]
}
~~~

~~~matrix
{
  "title": "Every object the app actually passes around",
  "search": true,
  "columns": [
    { "key": "object", "label": "Object", "minWidth": "160px" },
    { "key": "where", "label": "Lives in", "minWidth": "200px" },
    { "key": "fields", "label": "Fields that matter", "minWidth": "280px" },
    { "key": "use", "label": "Used for", "minWidth": "200px" }
  ],
  "rows": [
    {
      "object": "Trip request",
      "where": "`POST /api/route-analyses/`",
      "fields": "`mode`, origin, destination, `departure_time`, `load_weight_lbs`, `interval_miles`",
      "use": "Starts scoring"
    },
    {
      "object": "Location",
      "where": "Combobox and URL",
      "fields": "`name`, `lat`, `lng`. Optional `label`.",
      "use": "A stop is real only with both coordinates"
    },
    {
      "object": "City fallback",
      "where": "`US_CITY_FALLBACKS`",
      "fields": "label, county subtitle, `place_type: City`, lng, lat",
      "use": "Offline match and search backfill"
    },
    {
      "object": "Alias / ZIP",
      "where": "`FREIGHT_QUERY_ALIASES`, `FREIGHT_POSTAL_FALLBACKS`",
      "fields": "`chi` → Chicago. `08608` → Trenton. `M5V` → Toronto.",
      "use": "Dispatcher shorthand"
    },
    {
      "object": "Route line",
      "where": "Router or `demo.py`",
      "fields": "GeoJSON `[lng, lat]`, miles, seconds, road step markers",
      "use": "Map line and ETA math"
    },
    {
      "object": "[[Checkpoint]]",
      "where": "`sample_route_checkpoints`",
      "fields": "mile, label, `eta_utc`, wind mph, rain in/hr, snow in/hr, temp °F, risk",
      "use": "Table, dots, recommendation"
    },
    {
      "object": "Heatmap frame",
      "where": "`build_heatmap_frames`",
      "fields": "Up to 60 corridor points × hours 0–48. Each point: intensity and risk.",
      "use": "Map color while you scrub time"
    },
    {
      "object": "URL trip",
      "where": "Query string",
      "fields": "`mode`, `o`/`olat`/`olng`, `d`/`dlat`/`dlng`, `dep`, `lb`, `int`",
      "use": "Reload keeps the same trip"
    }
  ]
}
~~~

~~~flow
{
  "title": "Live scoring turns two coordinates into ranked corridors",
  "nodes": [
    { "label": "Resolve stops", "note": "Use lat/lng if present, else geocode the name" },
    { "label": "Fetch roads", "note": "ORS truck, else Mapbox, else OSRM" },
    { "label": "Sample miles", "note": "A checkpoint every 10, 25, or 50 miles" },
    { "label": "Fetch weather", "note": "Open-Meteo, 80 points per request" },
    { "label": "Match ETA", "note": "Nearest hour within 90 minutes" },
    { "label": "Score load", "note": "Wind, rain, snow, payload weight" },
    { "label": "Rank routes", "note": "No-travel miles, then severe, high, average, time" }
  ]
}
~~~

~~~splitPanel
{
  "variant": "quote",
  "quote": "Route scores stay locked to each truck's arrival time. The map scrubber only changes the color overlay.",
  "attribution": "0–48h playback in RouteMap.tsx"
}
~~~

~~~layeredArchitecture
{
  "title": "The browser hits Django. Django is the only client of the outside APIs.",
  "stage": { "width": 1180, "height": 640 },
  "lanes": [
    { "id": "ui", "title": "Browser", "subtitle": "React, never holds API keys" },
    { "id": "api", "title": "Django", "subtitle": "routing/api + services" },
    { "id": "place", "title": "Place lookup", "subtitle": "only while typing" },
    { "id": "road", "title": "Roads", "subtitle": "one provider wins" },
    { "id": "wx", "title": "Weather and tiles", "subtitle": "forecast plus basemap" }
  ],
  "nodes": [
    { "id": "combo", "lane": "ui", "row": 0, "kind": "client", "title": "City / hub field", "body": "GET /api/locations/" },
    { "id": "analyze", "lane": "ui", "row": 1, "kind": "client", "title": "Analyze button", "body": "POST /api/route-analyses/" },
    { "id": "map", "lane": "ui", "row": 2, "kind": "client", "title": "MapLibre map", "body": "Draws the JSON it already has" },
    { "id": "django", "lane": "api", "row": 1, "kind": "api", "title": "Route Weather API", "body": "Cache, validate, rank" },
    { "id": "photon", "lane": "place", "row": 0, "kind": "external", "title": "Photon", "body": "Primary geocoder" },
    { "id": "nominatim", "lane": "place", "row": 1, "kind": "external", "title": "Nominatim", "body": "If Photon fails" },
    { "id": "cities", "lane": "place", "row": 2, "kind": "data", "title": "61-city list", "body": "Aliases, ZIPs, backfill" },
    { "id": "ors", "lane": "road", "row": 0, "kind": "external", "title": "ORS HGV", "body": "Only with ORS_API_KEY" },
    { "id": "mapbox", "lane": "road", "row": 1, "kind": "external", "title": "Mapbox driving", "body": "Only with a token" },
    { "id": "osrm", "lane": "road", "row": 2, "kind": "external", "title": "Public OSRM", "body": "Zero-key default" },
    { "id": "meteo", "lane": "wx", "row": 0, "kind": "external", "title": "Open-Meteo", "body": "Hourly forecast" },
    { "id": "carto", "lane": "wx", "row": 2, "kind": "external", "title": "Carto Voyager", "body": "Basemap style JSON" }
  ],
  "edges": [
    { "from": "combo", "to": "django", "step": 1, "label": "search" },
    { "from": "django", "to": "photon", "step": 2, "label": "geocode" },
    { "from": "photon", "to": "nominatim", "label": "if empty", "style": "dashed" },
    { "from": "django", "to": "cities", "label": "promote hubs" },
    { "from": "analyze", "to": "django", "step": 3, "label": "score" },
    { "from": "django", "to": "ors", "step": 4, "label": "truck roads" },
    { "from": "ors", "to": "mapbox", "label": "if no routes", "style": "dashed" },
    { "from": "mapbox", "to": "osrm", "label": "if no routes", "style": "dashed" },
    { "from": "django", "to": "meteo", "step": 5, "label": "forecast" },
    { "from": "map", "to": "carto", "step": 6, "label": "tiles" }
  ]
}
~~~

~~~matrix
{
  "title": "Each API has one job. Paid keys are optional.",
  "sortable": true,
  "filters": [
    { "key": "key", "label": "Key", "options": ["None", "Optional"] }
  ],
  "columns": [
    { "key": "api", "label": "API", "minWidth": "170px" },
    { "key": "job", "label": "What it returns", "minWidth": "200px" },
    { "key": "how", "label": "How we call it", "minWidth": "240px" },
    { "key": "why", "label": "Why this one", "minWidth": "240px" },
    { "key": "key", "label": "Key", "width": "110px" }
  ],
  "rows": [
    {
      "api": "[[Photon]]",
      "job": "City and place matches",
      "how": "`GET photon.komoot.io/api/?q=` with a North America box",
      "why": "Free OpenStreetMap search. Works with zero keys.",
      "key": { "badge": "None", "tone": "success" }
    },
    {
      "api": "Nominatim",
      "job": "Same place search",
      "how": "`GET nominatim.openstreetmap.org/search` with a User-Agent",
      "why": "Backup when Photon is down or returns nothing.",
      "key": { "badge": "None", "tone": "success" }
    },
    {
      "api": "ORS Geocode",
      "job": "Places in US and CA",
      "how": "`GET api.openrouteservice.org/geocode/search`",
      "why": "Tried first only when `ORS_API_KEY` is set.",
      "key": { "badge": "Optional", "tone": "warning" }
    },
    {
      "api": "OpenRouteService HGV",
      "job": "Up to 3 truck routes",
      "how": "`POST /v2/directions/driving-hgv/geojson`",
      "why": "Truck profile, not a car profile. First choice for freight.",
      "key": { "badge": "Optional", "tone": "warning" }
    },
    {
      "api": "Mapbox Directions",
      "job": "Driving alternatives plus turn steps",
      "how": "`GET api.mapbox.com/directions/v5/mapbox/driving/`",
      "why": "Second choice if ORS is missing or errors. Still a car profile.",
      "key": { "badge": "Optional", "tone": "warning" }
    },
    {
      "api": "[[OSRM]]",
      "job": "Driving line, alternatives, step times",
      "how": "`GET router.project-osrm.org/route/v1/driving/`",
      "why": "Default so Live mode works with no billing account.",
      "key": { "badge": "None", "tone": "success" }
    },
    {
      "api": "Open-Meteo",
      "job": "Hourly wind, rain, snow, temp",
      "how": "`GET api.open-meteo.com/v1/forecast` in mph, inches, °F",
      "why": "Free hourly grid. Checkpoint [[ETA]] picks the nearest hour.",
      "key": { "badge": "None", "tone": "success" }
    },
    {
      "api": "Carto Voyager",
      "job": "Basemap style",
      "how": "MapLibre loads `basemaps.cartocdn.com/.../voyager-gl-style/style.json`",
      "why": "Free vector basemap. The map does not need a Mapbox token.",
      "key": { "badge": "None", "tone": "success" }
    }
  ]
}
~~~

~~~decisionTree
{
  "title": "Road provider order is fixed: truck API, then Mapbox, then free OSRM",
  "items": [
    { "level": 0, "condition": "ORS_API_KEY is set", "result": "Ask driving-hgv for 3 alternatives" },
    { "level": 1, "condition": "ORS returned nothing and MAPBOX_ACCESS_TOKEN is set", "result": "Ask Mapbox driving with alternatives and steps" },
    { "level": 1, "condition": "Still no routes", "result": "Ask public OSRM with alternatives=3" },
    { "level": 2, "condition": "Fewer than 3 distinct roads and the trip is at least 10 miles", "result": "Probe perpendicular via-points through OSRM" },
    { "level": 2, "condition": "A candidate's midpoint is within 4.5 miles and length within 5 miles", "result": "Drop it as a duplicate" },
    { "level": 0, "condition": "mode is demo", "result": "Skip every road API and use the three baked corridors" }
  ]
}
~~~

~~~splitPanel
{
  "variant": "lr",
  "ratio": "1:2",
  "title": "The map draws our GeoJSON. It does not ask a routing API.",
  "left": {
    "kicker": "MapLibre GL",
    "title": "WebGL canvas",
    "body": "If WebGL is missing, the URL has `map=2d`, or the basemap fails, `FallbackCorridorMap` draws the same lines in SVG."
  },
  "right": {
    "title": "Layers, bottom to top",
    "list": [
      "Carto Voyager land, water, and roads — context only",
      "Weather heatmap — one GeoJSON source, swapped in memory for the scrubbed hour",
      "Up to three route lines — white casing plus a colored stroke. Click selects that route.",
      "Selected-route glow — wider blue blur on the active corridor",
      "Checkpoint dots — color is the risk at that truck's ETA, not the scrubbed hour",
      "Dashed flow animation on the selected line"
    ]
  }
}
~~~

~~~splitPanel
{
  "variant": "3col",
  "title": "Three things on the map come from three different clocks",
  "items": [
    {
      "kicker": "Basemap",
      "title": "Carto is always 'now'",
      "body": "Streets and water do not change with the forecast slider. They only orient the driver."
    },
    {
      "kicker": "Heatmap",
      "title": "Slider is a weather clock",
      "body": "Play and the scrubber swap hour 0 through 48. Scores in the table do not move."
    },
    {
      "kicker": "Dots and rank",
      "title": "Dots use arrival time",
      "body": "A checkpoint 200 miles out uses the forecast near its ETA, within 90 minutes. Farther than that is Unknown."
    }
  ]
}
~~~

~~~motionStage
{
  "title": "Typing a city does not count until a row with coordinates is chosen",
  "stage": { "width": 1100, "height": 460 },
  "objects": [
    { "id": "field", "type": "window", "x": 40, "y": 70, "w": 340, "h": 150, "title": "Origin", "body": "Empty. Pin is gray. No request yet.", "status": "idle" },
    { "id": "list", "type": "card", "x": 40, "y": 240, "w": 340, "h": 170, "title": "Suggestions", "body": "Closed", "opacity": 0.35 },
    { "id": "net", "type": "note", "x": 440, "y": 90, "w": 280, "h": 120, "title": "Network", "body": "Idle. One character never leaves the browser.", "opacity": 0.45 },
    { "id": "state", "type": "badge", "x": 780, "y": 100, "w": 250, "h": 64, "title": "Unverified", "body": "name only", "emphasis": "warning" },
    { "id": "coord", "type": "metric", "x": 780, "y": 190, "w": 250, "h": 120, "value": "—", "label": "lat, lng", "opacity": 0.4 }
  ],
  "steps": [
    {
      "title": "One letter stays local",
      "body": "“c” matches hub labels that start with or contain c. Chicago and Champaign appear. No API.",
      "states": {
        "field": { "title": "Origin", "body": "Text is c. Dropdown opens.", "status": "active" },
        "list": { "opacity": 1, "title": "Local hubs", "body": "Chicago, IL · Champaign, IL" },
        "net": { "opacity": 0.45, "body": "Still idle." },
        "state": { "title": "Unverified", "emphasis": "warning" }
      }
    },
    {
      "title": "Two letters wait 200 ms",
      "body": "useGeocodeSearch debounces, then TanStack Query calls GET /api/locations/?q=ch&page_size=6.",
      "states": {
        "field": { "body": "Text is ch. Spinner replaces the pin.", "status": "active" },
        "list": { "title": "Searching…", "body": "Previous local rows hide while the request runs." },
        "net": { "opacity": 1, "title": "GET /api/locations/", "body": "Django: Photon, then Nominatim, then the 61-city list." },
        "state": { "title": "Unverified", "emphasis": "warning" },
        "coord": { "value": "—", "opacity": 0.4 }
      }
    },
    {
      "title": "API rows replace the hub list",
      "body": "If Photon returns places, those rows are what you see. Hubs are not mixed in on top.",
      "states": {
        "list": { "title": "API results", "body": "Chicago, IL — Cook County\nChampaign, IL — Champaign County" },
        "net": { "body": "Cached 15 min in the browser, 1 hour on the server." },
        "field": { "body": "Text is Chicago. Still no coordinates.", "status": "active" }
      }
    },
    {
      "title": "A click locks the coordinate",
      "body": "Enter or a row sets name, lat, and lng. The check turns green. The dropdown closes.",
      "states": {
        "field": { "title": "Origin", "body": "Chicago, IL", "status": "success" },
        "list": { "opacity": 0.35, "title": "Closed", "body": "Query cache kept for the next keystroke." },
        "net": { "opacity": 0.45, "body": "No further search while the value stays verified." },
        "state": { "title": "Verified", "body": "finite lat and lng", "emphasis": "success" },
        "coord": { "opacity": 1, "value": "41.878, -87.630", "label": "lat, lng" }
      }
    },
    {
      "title": "Any edit drops the coordinate",
      "body": "onChange sends { name } only. Analyze refuses the stop until a row is picked again.",
      "states": {
        "field": { "body": "Chicago, I — check disappears", "status": "warning" },
        "list": { "opacity": 1, "title": "Searching again", "body": "New query after 200 ms." },
        "state": { "title": "Unverified", "body": "lat and lng cleared", "emphasis": "warning" },
        "coord": { "opacity": 0.4, "value": "—" },
        "net": { "opacity": 1, "body": "Fresh GET /api/locations/" }
      }
    }
  ]
}
~~~

~~~splitPanel
{
  "variant": "4col",
  "title": "The dropdown has four looks. Empty focus shows nothing.",
  "items": [
    {
      "kicker": "1 character",
      "title": "Hub filter only",
      "body": "Prefix matches first, then labels that merely contain the letter. The eight UI hubs are Trenton, Buffalo, Chicago, Joliet, Champaign, Detroit, Denver, Dallas."
    },
    {
      "kicker": "2+ characters",
      "title": "Server search",
      "body": "Results from `/api/locations/` replace the local list. Queries shorter than 2 characters return an empty page and never hit Photon."
    },
    {
      "kicker": "API down",
      "title": "Amber banner plus hubs",
      "body": "The field says Location search unavailable and still offers hub labels that match the text."
    },
    {
      "kicker": "No rows",
      "title": "Empty copy",
      "body": "No locations found. Hint asks for city and state, for example Denver, CO. Typed text alone cannot be analyzed."
    }
  ]
}
~~~

~~~codeAnnotation
{
  "title": "A verified stop is a name plus finite coordinates",
  "code": "function isVerifiedLocation(loc) {\n  return Boolean(\n    loc.name.trim() &&\n    Number.isFinite(loc.lat) &&\n    Number.isFinite(loc.lng)\n  );\n}\n\nonChangeText(v) {\n  onChange({ name: v }); // lat and lng dropped\n}\n\nonPick(item) {\n  onChange({\n    name: item.label,\n    label: item.label,\n    lng: item.lng,\n    lat: item.lat\n  });\n}",
  "annotations": [
    { "ref": "isVerifiedLocation", "body": "The green check, the URL params, and Analyze all use this test." },
    { "ref": "onChange({ name: v })", "body": "Editing the text on purpose forgets the old pin so a half-typed city cannot keep Chicago's coordinates." },
    { "ref": "item.lat", "body": "Only a picked row, a preset lane, or a URL with olat/olng writes coordinates." }
  ]
}
~~~

~~~flow
{
  "title": "What Django does with the letters after the debounce",
  "nodes": [
    { "label": "Reject junk", "note": "Under 2 characters, or characters that look like injection" },
    { "label": "Expand slang", "note": "chi, nyc, dfw, and 12 ZIP or postal codes" },
    { "label": "ORS geocode", "note": "Only with a key, limited to US and CA" },
    { "label": "Photon", "note": "North America box first, then worldwide" },
    { "label": "Nominatim", "note": "Same country bias, then worldwide" },
    { "label": "Promote hubs", "note": "Exact city, alias, or ZIP jumps to row 1" },
    { "label": "Backfill", "note": "61-city list fills the page if the APIs were short" }
  ]
}
~~~

~~~evidenceBoard
{
  "title": "Why the stack is shaped this way",
  "items": [
    { "label": "ZERO KEY", "title": "Live mode must run without a credit card", "body": "Photon, Nominatim, public OSRM, Open-Meteo, and Carto Voyager are the path when ORS_API_KEY and MAPBOX_ACCESS_TOKEN are blank." },
    { "label": "TRUCK", "title": "ORS is first because it has an HGV profile", "body": "Mapbox and OSRM are car driving. OSRM also flags forest, BLM, and dirt step names, and very slow long trips, as a truck warning." },
    { "label": "HUBS", "title": "Freight cities stay available when search is down", "body": "The UI list covers the preset lanes. The server list covers those plus ports, border towns, and Canadian hubs, with airport-style aliases." },
    { "label": "MAP", "title": "MapLibre plus Carto avoids a Mapbox GL token", "body": "Mapbox is only a directions fallback. The picture of the road is Carto. Route geometry is our own GeoJSON." },
    { "label": "TIME", "title": "Two clocks stay separate on purpose", "body": "Scrubbing the map shows the storm moving. The recommended route still uses weather at each checkpoint's ETA." }
  ]
}
~~~
