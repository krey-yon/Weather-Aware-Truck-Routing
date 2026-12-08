from __future__ import annotations

import hashlib
import logging
import re
import unicodedata
from typing import Any

import httpx
from django.conf import settings
from django.core.cache import cache

from routing.domain.validators import sanitize_text, validate_lng_lat
from routing.services.budget import (
    admit,
    claim_single_flight,
    release_single_flight,
    wait_single_flight,
)

logger = logging.getLogger(__name__)
GEOCODE_HTTP_TIMEOUT = httpx.Timeout(3.5, connect=2.0)

US_CITY_FALLBACKS: list[dict[str, Any]] = [
    {"name": "Trenton, NJ", "label": "Trenton, NJ", "subtitle": "Mercer County, New Jersey, US", "place_type": "City", "lng": -74.7429, "lat": 40.2171},
    {"name": "Buffalo, NY", "label": "Buffalo, NY", "subtitle": "Erie County, New York, US", "place_type": "City", "lng": -78.8784, "lat": 42.8864},
    {"name": "Newark, NJ", "label": "Newark, NJ", "subtitle": "Essex County, New Jersey, US", "place_type": "City", "lng": -74.1724, "lat": 40.7357},
    {"name": "Philadelphia, PA", "label": "Philadelphia, PA", "subtitle": "Philadelphia County, Pennsylvania, US", "place_type": "City", "lng": -75.1652, "lat": 39.9526},
    {"name": "Scranton, PA", "label": "Scranton, PA", "subtitle": "Lackawanna County, Pennsylvania, US", "place_type": "City", "lng": -75.6624, "lat": 41.4090},
    {"name": "Binghamton, NY", "label": "Binghamton, NY", "subtitle": "Broome County, New York, US", "place_type": "City", "lng": -75.9180, "lat": 42.0987},
    {"name": "Syracuse, NY", "label": "Syracuse, NY", "subtitle": "Onondaga County, New York, US", "place_type": "City", "lng": -76.1474, "lat": 43.0481},
    {"name": "Rochester, NY", "label": "Rochester, NY", "subtitle": "Monroe County, New York, US", "place_type": "City", "lng": -77.6109, "lat": 43.1566},
    {"name": "Erie, PA", "label": "Erie, PA", "subtitle": "Erie County, Pennsylvania, US", "place_type": "City", "lng": -80.0851, "lat": 42.1292},
    {"name": "Harrisburg, PA", "label": "Harrisburg, PA", "subtitle": "Dauphin County, Pennsylvania, US", "place_type": "City", "lng": -76.8867, "lat": 40.2732},
    {"name": "Allentown, PA", "label": "Allentown, PA", "subtitle": "Lehigh County, Pennsylvania, US", "place_type": "City", "lng": -75.4902, "lat": 40.6084},
    {"name": "Pittsburgh, PA", "label": "Pittsburgh, PA", "subtitle": "Allegheny County, Pennsylvania, US", "place_type": "City", "lng": -79.9959, "lat": 40.4406},
    {"name": "Cleveland, OH", "label": "Cleveland, OH", "subtitle": "Cuyahoga County, Ohio, US", "place_type": "City", "lng": -81.6944, "lat": 41.4993},
    {"name": "Columbus, OH", "label": "Columbus, OH", "subtitle": "Franklin County, Ohio, US", "place_type": "City", "lng": -82.9988, "lat": 39.9612},
    {"name": "Indianapolis, IN", "label": "Indianapolis, IN", "subtitle": "Marion County, Indiana, US", "place_type": "City", "lng": -86.1581, "lat": 39.7684},
    {"name": "Louisville, KY", "label": "Louisville, KY", "subtitle": "Jefferson County, Kentucky, US", "place_type": "City", "lng": -85.7585, "lat": 38.2527},
    {"name": "Chicago, IL", "label": "Chicago, IL", "subtitle": "Cook County, Illinois, US", "place_type": "City", "lng": -87.6298, "lat": 41.8781},
    {"name": "Milwaukee, WI", "label": "Milwaukee, WI", "subtitle": "Milwaukee County, Wisconsin, US", "place_type": "City", "lng": -87.9065, "lat": 43.0389},
    {"name": "Detroit, MI", "label": "Detroit, MI", "subtitle": "Wayne County, Michigan, US", "place_type": "City", "lng": -83.0458, "lat": 42.3314},
    {"name": "Minneapolis, MN", "label": "Minneapolis, MN", "subtitle": "Hennepin County, Minnesota, US", "place_type": "City", "lng": -93.2650, "lat": 44.9778},
    {"name": "Des Moines, IA", "label": "Des Moines, IA", "subtitle": "Polk County, Iowa, US", "place_type": "City", "lng": -93.6250, "lat": 41.5868},
    {"name": "Omaha, NE", "label": "Omaha, NE", "subtitle": "Douglas County, Nebraska, US", "place_type": "City", "lng": -95.9345, "lat": 41.2565},
    {"name": "Kansas City, MO", "label": "Kansas City, MO", "subtitle": "Jackson County, Missouri, US", "place_type": "City", "lng": -94.5786, "lat": 39.0997},
    {"name": "St. Louis, MO", "label": "St. Louis, MO", "subtitle": "St. Louis, Missouri, US", "place_type": "City", "lng": -90.1994, "lat": 38.6270},
    {"name": "Memphis, TN", "label": "Memphis, TN", "subtitle": "Shelby County, Tennessee, US", "place_type": "City", "lng": -90.0490, "lat": 35.1495},
    {"name": "Nashville, TN", "label": "Nashville, TN", "subtitle": "Davidson County, Tennessee, US", "place_type": "City", "lng": -86.7816, "lat": 36.1627},
    {"name": "Denver, CO", "label": "Denver, CO", "subtitle": "Denver County, Colorado, US", "place_type": "City", "lng": -104.9903, "lat": 39.7392},
    {"name": "Salt Lake City, UT", "label": "Salt Lake City, UT", "subtitle": "Salt Lake County, Utah, US", "place_type": "City", "lng": -111.8910, "lat": 40.7608},
    {"name": "Phoenix, AZ", "label": "Phoenix, AZ", "subtitle": "Maricopa County, Arizona, US", "place_type": "City", "lng": -112.0740, "lat": 33.4484},
    {"name": "Las Vegas, NV", "label": "Las Vegas, NV", "subtitle": "Clark County, Nevada, US", "place_type": "City", "lng": -115.1398, "lat": 36.1699},
    {"name": "Reno, NV", "label": "Reno, NV", "subtitle": "Washoe County, Nevada, US", "place_type": "City", "lng": -119.8138, "lat": 39.5296},
    {"name": "Los Angeles, CA", "label": "Los Angeles, CA", "subtitle": "Los Angeles County, California, US", "place_type": "City", "lng": -118.2437, "lat": 34.0522},
    {"name": "San Francisco, CA", "label": "San Francisco, CA", "subtitle": "San Francisco County, California, US", "place_type": "City", "lng": -122.4194, "lat": 37.7749},
    {"name": "Portland, OR", "label": "Portland, OR", "subtitle": "Multnomah County, Oregon, US", "place_type": "City", "lng": -122.6765, "lat": 45.5152},
    {"name": "Seattle, WA", "label": "Seattle, WA", "subtitle": "King County, Washington, US", "place_type": "City", "lng": -122.3321, "lat": 47.6062},
    {"name": "Dallas, TX", "label": "Dallas, TX", "subtitle": "Dallas County, Texas, US", "place_type": "City", "lng": -96.7970, "lat": 32.7767},
    {"name": "Houston, TX", "label": "Houston, TX", "subtitle": "Harris County, Texas, US", "place_type": "City", "lng": -95.3698, "lat": 29.7604},
    {"name": "Laredo, TX", "label": "Laredo, TX", "subtitle": "Webb County, Texas, US", "place_type": "City", "lng": -99.5075, "lat": 27.5064},
    {"name": "El Paso, TX", "label": "El Paso, TX", "subtitle": "El Paso County, Texas, US", "place_type": "City", "lng": -106.4850, "lat": 31.7619},
    {"name": "Atlanta, GA", "label": "Atlanta, GA", "subtitle": "Fulton County, Georgia, US", "place_type": "City", "lng": -84.3880, "lat": 33.7490},
    {"name": "Savannah, GA", "label": "Savannah, GA", "subtitle": "Chatham County, Georgia, US", "place_type": "City", "lng": -81.0998, "lat": 32.0809},
    {"name": "Charlotte, NC", "label": "Charlotte, NC", "subtitle": "Mecklenburg County, North Carolina, US", "place_type": "City", "lng": -80.8431, "lat": 35.2271},
    {"name": "Jacksonville, FL", "label": "Jacksonville, FL", "subtitle": "Duval County, Florida, US", "place_type": "City", "lng": -81.6557, "lat": 30.3322},
    {"name": "Miami, FL", "label": "Miami, FL", "subtitle": "Miami-Dade County, Florida, US", "place_type": "City", "lng": -80.1918, "lat": 25.7617},
    {"name": "Boston, MA", "label": "Boston, MA", "subtitle": "Suffolk County, Massachusetts, US", "place_type": "City", "lng": -71.0589, "lat": 42.3601},
    {"name": "Albany, NY", "label": "Albany, NY", "subtitle": "Albany County, New York, US", "place_type": "City", "lng": -73.7562, "lat": 42.6526},
    {"name": "New York, NY", "label": "New York, NY", "subtitle": "New York County, New York, US", "place_type": "City", "lng": -74.0060, "lat": 40.7128},
    {"name": "Joliet, IL", "label": "Joliet, IL", "subtitle": "Will County, Illinois, US", "place_type": "City", "lng": -88.0817, "lat": 41.5250},
    {"name": "Champaign, IL", "label": "Champaign, IL", "subtitle": "Champaign County, Illinois, US", "place_type": "City", "lng": -88.2434, "lat": 40.1164},
    {"name": "Toronto, ON", "label": "Toronto, ON", "subtitle": "Ontario, CA", "place_type": "City", "lng": -79.3832, "lat": 43.6532},
    {"name": "Montreal, QC", "label": "Montreal, QC", "subtitle": "Quebec, CA", "place_type": "City", "lng": -73.5673, "lat": 45.5017},
    {"name": "Windsor, ON", "label": "Windsor, ON", "subtitle": "Ontario, CA", "place_type": "City", "lng": -83.0364, "lat": 42.3149},
    {"name": "Vancouver, BC", "label": "Vancouver, BC", "subtitle": "British Columbia, CA", "place_type": "City", "lng": -123.1207, "lat": 49.2827},
    {"name": "Calgary, AB", "label": "Calgary, AB", "subtitle": "Alberta, CA", "place_type": "City", "lng": -114.0719, "lat": 51.0447},
    {"name": "Winnipeg, MB", "label": "Winnipeg, MB", "subtitle": "Manitoba, CA", "place_type": "City", "lng": -97.1384, "lat": 49.8951},
    {"name": "Ottawa, ON", "label": "Ottawa, ON", "subtitle": "Ontario, CA", "place_type": "City", "lng": -75.6972, "lat": 45.4215},
    {"name": "Hamilton, ON", "label": "Hamilton, ON", "subtitle": "Ontario, CA", "place_type": "City", "lng": -79.8711, "lat": 43.2557},
    {"name": "Woodruff, SC", "label": "Woodruff, SC", "subtitle": "Spartanburg County, South Carolina, US", "place_type": "City", "lng": -82.0373, "lat": 34.7393},
    {"name": "Athens, TN", "label": "Athens, TN", "subtitle": "McMinn County, Tennessee, US", "place_type": "City", "lng": -84.5930, "lat": 35.4429},
    {"name": "Aberdeen, WA", "label": "Aberdeen, WA", "subtitle": "Grays Harbor County, Washington, US", "place_type": "City", "lng": -123.8157, "lat": 46.9754},
    {"name": "Athol, ID", "label": "Athol, ID", "subtitle": "Kootenai County, Idaho, US", "place_type": "City", "lng": -116.7074, "lat": 47.9463},
]

US_STATE_ABBR = {
    "Alabama": "AL", "Alaska": "AK", "Arizona": "AZ", "Arkansas": "AR",
    "California": "CA", "Colorado": "CO", "Connecticut": "CT", "Delaware": "DE",
    "Florida": "FL", "Georgia": "GA", "Hawaii": "HI", "Idaho": "ID",
    "Illinois": "IL", "Indiana": "IN", "Iowa": "IA", "Kansas": "KS",
    "Kentucky": "KY", "Louisiana": "LA", "Maine": "ME", "Maryland": "MD",
    "Massachusetts": "MA", "Michigan": "MI", "Minnesota": "MN", "Mississippi": "MS",
    "Missouri": "MO", "Montana": "MT", "Nebraska": "NE", "Nevada": "NV",
    "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM", "New York": "NY",
    "North Carolina": "NC", "North Dakota": "ND", "Ohio": "OH", "Oklahoma": "OK",
    "Oregon": "OR", "Pennsylvania": "PA", "Rhode Island": "RI", "South Carolina": "SC",
    "South Dakota": "SD", "Tennessee": "TN", "Texas": "TX", "Utah": "UT",
    "Vermont": "VT", "Virginia": "VA", "Washington": "WA", "West Virginia": "WV",
    "Wisconsin": "WI", "Wyoming": "WY",
}

CA_PROVINCE_ABBR = {
    "Alberta": "AB",
    "British Columbia": "BC",
    "Manitoba": "MB",
    "New Brunswick": "NB",
    "Newfoundland and Labrador": "NL",
    "Nova Scotia": "NS",
    "Northwest Territories": "NT",
    "Nunavut": "NU",
    "Ontario": "ON",
    "Prince Edward Island": "PE",
    "Quebec": "QC",
    "Québec": "QC",
    "Saskatchewan": "SK",
    "Yukon": "YT",
}

REGION_ABBR = {**US_STATE_ABBR, **CA_PROVINCE_ABBR}

FREIGHT_QUERY_ALIASES: dict[str, str] = {
    "la": "Los Angeles, CA",
    "l.a.": "Los Angeles, CA",
    "nyc": "New York, NY",
    "sf": "San Francisco, CA",
    "slc": "Salt Lake City, UT",
    "dfw": "Dallas, TX",
    "kc": "Kansas City, MO",
    "okc": "Oklahoma City, OK",
    "phx": "Phoenix, AZ",
    "phl": "Philadelphia, PA",
    "philly": "Philadelphia, PA",
    "atl": "Atlanta, GA",
    "chi": "Chicago, IL",
    "det": "Detroit, MI",
    "msp": "Minneapolis, MN",
    "pdx": "Portland, OR",
    "sea": "Seattle, WA",
    "mia": "Miami, FL",
    "hou": "Houston, TX",
    "mem": "Memphis, TN",
    "ind": "Indianapolis, IN",
    "indy": "Indianapolis, IN",
    "clt": "Charlotte, NC",
    "mtl": "Montreal, QC",
    "tor": "Toronto, ON",
}

FREIGHT_POSTAL_FALLBACKS: dict[str, str] = {
    "08608": "Trenton, NJ",
    "14202": "Buffalo, NY",
    "16501": "Erie, PA",
    "10001": "New York, NY",
    "60601": "Chicago, IL",
    "90001": "Los Angeles, CA",
    "75201": "Dallas, TX",
    "80202": "Denver, CO",
    "30303": "Atlanta, GA",
    "M5V": "Toronto, ON",
    "H2Y": "Montreal, QC",
    "N9A": "Windsor, ON",
}


NORTH_AMERICA_BBOX = "-168.0,18.0,-52.0,72.0"

_SETTLEMENT_PLACE_TYPES = {
    "city",
    "town",
    "village",
    "hamlet",
    "locality",
    "district",
    "borough",
    "suburb",
    "county",
    "state",
    "administrative",
}


_SUSPICIOUS_QUERY_RE = re.compile(r"[<>;{}=`\x00]|--|/\*|\*/|%00")
_US_ZIP_RE = re.compile(r"^\d{5}(?:-\d{4})?$")
_CA_POSTAL_RE = re.compile(r"^[A-Za-z]\d[A-Za-z](?:[ -]?\d[A-Za-z]\d)?$")


def _is_postal_query(query: str) -> bool:
    cleaned = query.strip()
    return bool(_US_ZIP_RE.match(cleaned) or _CA_POSTAL_RE.match(cleaned))


def _is_suspicious_or_non_place_query(query: str) -> bool:
    if not query or _SUSPICIOUS_QUERY_RE.search(query):
        return True
    if _is_postal_query(query):
        return False
    return not any(ch.isalpha() for ch in query)


def _fold_accents(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value)
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def _prefer_global_geocode(query: str) -> bool:
    lowered = query.lower()
    if any(ord(ch) > 127 for ch in query):
        return True
    intl_suffixes = (", uk", "united kingdom", ", gb", ", de", "germany", ", fr", "france")
    return any(token in lowered for token in intl_suffixes)


class GeocodingError(Exception):
    pass


def _normalize_place_type(raw: str | None) -> str:
    val = (raw or "").strip().lower()
    mapping = {
        "city": "City",
        "town": "Town",
        "village": "Town",
        "hamlet": "Town",
        "county": "County",
        "state": "State",
        "region": "State",
        "district": "Area",
        "locality": "Area",
        "borough": "Area",
        "suburb": "Area",
        "neighbourhood": "Area",
        "neighborhood": "Area",
        "aerodrome": "Airport",
        "airport": "Airport",
        "postcode": "Postal",
        "street": "Address",
        "house": "Address",
        "address": "Address",
    }
    return mapping.get(val, "Place")


def _build_subtitle(name: str, parts: list[str | None]) -> str:
    name_cmp = name.strip().lower()
    seen: set[str] = {name_cmp}
    cleaned_parts: list[str] = []
    for raw in parts:
        part = (raw or "").strip()
        if not part:
            continue
        key = part.lower()
        if key in seen:
            continue
        seen.add(key)
        cleaned_parts.append(part)
    return ", ".join(cleaned_parts)


def _format_photon_feature(feature: dict[str, Any]) -> tuple[int, dict[str, Any]] | None:
    props = feature.get("properties") or {}
    coords = (feature.get("geometry") or {}).get("coordinates") or []
    if len(coords) < 2:
        return None
    pair = validate_lng_lat(coords[0], coords[1])
    if pair is None:
        return None
    raw_name = props.get("name") or props.get("city") or props.get("county")
    name = sanitize_text(raw_name, 120) if raw_name else ""
    state = sanitize_text(props.get("state"), 80) if props.get("state") else None
    county = sanitize_text(props.get("county"), 80) if props.get("county") else None
    country_code = sanitize_text(props.get("countrycode"), 16) if props.get("countrycode") else None
    country = country_code or (sanitize_text(props.get("country"), 80) if props.get("country") else None)
    if not name:
        return None

    state_short = REGION_ABBR.get(state, state) if state else None
    if state_short and name.lower() != state_short.lower() and name.lower() != str(state).lower():
        label = sanitize_text(f"{name}, {state_short}", 160)
    elif country and name.lower() != str(country).lower():
        label = sanitize_text(f"{name}, {country}", 160)
    else:
        label = name

    subtitle = sanitize_text(
        _build_subtitle(name, [county, state, country_code.upper() if country_code else props.get("country")]),
        160,
    )
    raw_type = props.get("type") or props.get("osm_value")
    place_type = _normalize_place_type(raw_type)
    tier = 0 if str(raw_type or "").strip().lower() in _SETTLEMENT_PLACE_TYPES else 1

    return tier, {
        "name": label,
        "label": label,
        "subtitle": subtitle,
        "place_type": place_type,
        "lng": round(pair[0], 5),
        "lat": round(pair[1], 5),
    }


def _format_nominatim_item(item: dict[str, Any]) -> dict[str, Any] | None:
    pair = validate_lng_lat(item.get("lon"), item.get("lat"))
    if pair is None:
        return None
    lng = round(pair[0], 5)
    lat = round(pair[1], 5)

    addr = item.get("address") or {}
    display = sanitize_text(item.get("display_name") or "", 200)
    raw_primary = (
        addr.get("city")
        or addr.get("town")
        or addr.get("village")
        or addr.get("hamlet")
        or item.get("name")
        or (display.split(",")[0].strip() if display else "")
    )
    primary = sanitize_text(raw_primary, 120) if raw_primary else ""
    if not primary:
        return None

    state = sanitize_text(addr.get("state"), 80) if addr.get("state") else None
    county = sanitize_text(addr.get("county"), 80) if addr.get("county") else None
    country_code = addr.get("country_code")
    country_upper = (
        sanitize_text(str(country_code).upper(), 16)
        if country_code
        else (sanitize_text(addr.get("country"), 80) if addr.get("country") else None)
    )
    state_short = REGION_ABBR.get(state, state) if state else None

    if state_short and primary.lower() != state_short.lower():
        label = sanitize_text(f"{primary}, {state_short}", 160)
    elif country_upper and primary.lower() != str(country_upper).lower():
        label = sanitize_text(f"{primary}, {country_upper}", 160)
    else:
        parts = [p.strip() for p in display.split(",") if p.strip()]
        label = sanitize_text(", ".join(parts[:2]) if len(parts) >= 2 else primary, 160)

    subtitle = sanitize_text(_build_subtitle(primary, [county, state, country_upper]), 160)
    place_type = _normalize_place_type(item.get("addresstype") or item.get("type"))
    return {
        "name": label,
        "label": label,
        "subtitle": subtitle,
        "place_type": place_type,
        "lng": lng,
        "lat": lat,
    }


def _lookup_hub_by_label(label: str) -> dict[str, Any] | None:
    target = label.strip().lower()
    for city in US_CITY_FALLBACKS:
        if city["label"].lower() == target:
            return city
    return None


def _lookup_postal_fallback(query: str) -> dict[str, Any] | None:
    cleaned = query.strip()
    if _US_ZIP_RE.match(cleaned):
        zip5 = cleaned[:5]
        hub_label = FREIGHT_POSTAL_FALLBACKS.get(zip5)
        return _lookup_hub_by_label(hub_label) if hub_label else None
    if _CA_POSTAL_RE.match(cleaned):
        fsa = re.sub(r"[ -]", "", cleaned).upper()[:3]
        hub_label = FREIGHT_POSTAL_FALLBACKS.get(fsa)
        return _lookup_hub_by_label(hub_label) if hub_label else None
    return None


def _match_fallback_cities(query: str, limit: int) -> list[dict[str, Any]]:
    q = query.strip().lower()
    if not q:
        return []

    postal_hit = _lookup_postal_fallback(query)
    if postal_hit is not None:
        return [postal_hit][:limit]

    alias_label = FREIGHT_QUERY_ALIASES.get(q)
    alias_hit = _lookup_hub_by_label(alias_label) if alias_label else None

    exact_city: list[dict[str, Any]] = []
    prefix_matches: list[dict[str, Any]] = []
    substring_matches: list[dict[str, Any]] = []
    include_county = "county" in q

    for city in US_CITY_FALLBACKS:
        if alias_hit is not None and city["label"] == alias_hit["label"]:
            continue
        lbl = city["label"].lower()
        city_part = lbl.split(",")[0].strip()
        if city_part == q or lbl == q:
            exact_city.append(city)
        elif lbl.startswith(q):
            prefix_matches.append(city)
        elif q in lbl or (include_county and q in str(city.get("subtitle", "")).lower()):
            substring_matches.append(city)

    combined = ([alias_hit] if alias_hit else []) + exact_city + prefix_matches + substring_matches
    return combined[:limit]


def _append_unique(
    results: list[dict[str, Any]],
    seen: set[str],
    item: dict[str, Any],
) -> None:
    key = item["label"].strip().lower()
    if key and key not in seen:
        seen.add(key)
        results.append(item)


def _fetch_photon_features(
    client: httpx.Client,
    cleaned: str,
    limit: int,
    headers: dict[str, str],
    bbox: str | None,
) -> list[dict[str, Any]]:
    params: dict[str, Any] = {"q": cleaned, "limit": max(limit * 2, 10), "lang": "en"}
    if bbox:
        params["bbox"] = bbox
    resp = client.get(f"{settings.PHOTON_BASE_URL}/api/", params=params, headers=headers)
    resp.raise_for_status()
    parsed: list[tuple[int, int, dict[str, Any]]] = []
    for idx, feat in enumerate(resp.json().get("features", [])):
        res = _format_photon_feature(feat)
        if res:
            tier, item = res
            parsed.append((tier, idx, item))
    parsed.sort(
        key=lambda entry: (
            0 if entry[2]["label"].split(",")[0].strip().lower() == cleaned.lower() else 1,
            entry[0],
            entry[1],
        )
    )
    deduped: list[dict[str, Any]] = []
    seen: set[str] = set()
    for _, _, item in parsed:
        _append_unique(deduped, seen, item)
    return deduped


def _fetch_nominatim_items(
    client: httpx.Client,
    cleaned: str,
    limit: int,
    headers: dict[str, str],
    countrycodes: str | None,
) -> list[dict[str, Any]]:
    params: dict[str, Any] = {
        "q": cleaned,
        "format": "jsonv2",
        "addressdetails": 1,
        "limit": max(limit * 2, 8),
    }
    if countrycodes:
        params["countrycodes"] = countrycodes
    resp = client.get(f"{settings.NOMINATIM_BASE_URL}/search", params=params, headers=headers)
    resp.raise_for_status()
    deduped: list[dict[str, Any]] = []
    seen: set[str] = set()
    for raw in resp.json():
        formatted = _format_nominatim_item(raw)
        if formatted:
            _append_unique(deduped, seen, formatted)
    return deduped


_GEOCODE_STORE_LIMIT = 24
_GEOCODE_NEGATIVE_TTL = 120


def _offline_alias_or_postal(query: str) -> list[dict[str, Any]]:
    postal_hub = _lookup_postal_fallback(query)
    if postal_hub is not None:
        return [postal_hub]
    alias_label = FREIGHT_QUERY_ALIASES.get(query.strip().lower())
    if not alias_label:
        return []
    hub = _lookup_hub_by_label(alias_label)
    return [hub] if hub is not None else []


def _provider_ready(provider: str) -> bool:
    """Spend one search token, or refuse without calling the provider."""
    lease = admit(provider, 1, wait=False)
    if lease.granted == 0:
        lease.release_unspent()
        return False
    lease.spend()
    return True


def geocode_query(query: str, limit: int = 5) -> list[dict[str, Any]]:
    cleaned = query.strip()
    if len(cleaned) < 2 or _is_suspicious_or_non_place_query(cleaned):
        return []

    requested = limit
    # One stored list serves both the search page (24) and resolve_location (1).
    limit = max(limit, _GEOCODE_STORE_LIMIT)
    cache_key = "geocode:v4:" + hashlib.sha256(cleaned.lower().encode()).hexdigest()[:24]
    cached = cache.get(cache_key)
    if isinstance(cached, list):
        return cached[:requested]

    offline = _offline_alias_or_postal(cleaned)
    if offline:
        cache.set(cache_key, offline, timeout=3600)
        return offline[:requested]

    digest = cache_key.removeprefix("geocode:v4:")
    owner = claim_single_flight("geocode", digest)
    if not owner:
        wait_single_flight("geocode", digest)
        cached = cache.get(cache_key)
        if isinstance(cached, list):
            return cached[:requested]
        owner = claim_single_flight("geocode", digest)
    try:
        q_lower = cleaned.lower()
        alias_label = FREIGHT_QUERY_ALIASES.get(q_lower)
        search_text = alias_label or cleaned
        postal_hub = _lookup_postal_fallback(cleaned)

        results: list[dict[str, Any]] = []
        seen: set[str] = set()
        headers = {"User-Agent": "RouteWeatherTruckApp/1.0"}

        # 1. OpenRouteService Geocode if configured
        if settings.ORS_API_KEY:
            try:
                with httpx.Client(timeout=GEOCODE_HTTP_TIMEOUT) as client:
                    resp = client.get(
                        "https://api.openrouteservice.org/geocode/search",
                        params={
                            "api_key": settings.ORS_API_KEY,
                            "text": search_text,
                            "size": limit,
                            "boundary.country": "US,CA",
                        },
                        headers=headers,
                    )
                    resp.raise_for_status()
                    for feat in resp.json().get("features", []):
                        coords = (feat.get("geometry") or {}).get("coordinates") or []
                        props = feat.get("properties") or {}
                        label = sanitize_text(props.get("label") or props.get("name"), 160)
                        pair = validate_lng_lat(coords[0], coords[1]) if len(coords) >= 2 else None
                        if label and pair is not None:
                            name = sanitize_text(props.get("name") or label, 120)
                            subtitle = sanitize_text(
                                _build_subtitle(
                                    name,
                                    [props.get("county"), props.get("region"), props.get("country_a")],
                                ),
                                160,
                            )
                            _append_unique(
                                results,
                                seen,
                                {
                                    "name": label,
                                    "label": label,
                                    "subtitle": subtitle,
                                    "place_type": _normalize_place_type(props.get("layer")),
                                    "lng": round(pair[0], 5),
                                    "lat": round(pair[1], 5),
                                },
                            )
            except Exception as exc:
                logger.warning("ORS geocoding lookup failed: %s", type(exc).__name__)
                results = []
                seen = set()

        # 2. Photon (Komoot OpenStreetMap) primary zero-key geocoder
        prefer_global = _prefer_global_geocode(search_text)
        folded = _fold_accents(search_text)
        if not results and _provider_ready("photon"):
            try:
                with httpx.Client(timeout=GEOCODE_HTTP_TIMEOUT) as client:
                    primary_bbox = None if prefer_global else NORTH_AMERICA_BBOX
                    photon_items = _fetch_photon_features(
                        client, search_text, limit, headers, primary_bbox
                    )
                    if not photon_items and folded != search_text and _provider_ready("photon"):
                        photon_items = _fetch_photon_features(
                            client, folded, limit, headers, primary_bbox
                        )
                    # A normal North American miss stops here. A third, worldwide
                    # Photon call is only useful when the query already looks international.
                    if (
                        not photon_items
                        and prefer_global
                        and primary_bbox is not None
                        and _provider_ready("photon")
                    ):
                        photon_items = _fetch_photon_features(client, search_text, limit, headers, None)
                    for item in photon_items:
                        _append_unique(results, seen, item)
            except Exception as exc:
                logger.warning("Photon geocoding lookup failed: %s", type(exc).__name__)
                results = []
                seen = set()

        # 3. Nominatim fallback
        if not results and _provider_ready("nominatim"):
            try:
                with httpx.Client(timeout=GEOCODE_HTTP_TIMEOUT) as client:
                    primary_cc = None if prefer_global else "us,ca"
                    nom_items = _fetch_nominatim_items(client, search_text, limit, headers, primary_cc)
                    if (
                        not nom_items
                        and prefer_global
                        and primary_cc is not None
                        and _provider_ready("nominatim")
                    ):
                        nom_items = _fetch_nominatim_items(client, search_text, limit, headers, None)
                    for item in nom_items:
                        _append_unique(results, seen, item)
            except Exception as exc:
                logger.warning("Nominatim geocoding lookup failed: %s", type(exc).__name__)
                results = []
                seen = set()

        # 4. Promote exact freight hub/alias/postal matches to #1 and backfill up to limit
        exact_priority: list[dict[str, Any]] = []
        if postal_hub is not None:
            exact_priority.append(postal_hub)
        if alias_label:
            hub = _lookup_hub_by_label(alias_label)
            if hub:
                exact_priority.append(hub)
        for city in US_CITY_FALLBACKS:
            if city["label"].split(",")[0].strip().lower() == q_lower:
                exact_priority.append(city)

        if exact_priority:
            first_label = results[0]["label"].strip().lower() if results else ""
            if not any(item["label"].strip().lower() == first_label for item in exact_priority):
                promoted: list[dict[str, Any]] = []
                promoted_seen: set[str] = set()
                for item in exact_priority:
                    _append_unique(promoted, promoted_seen, item)
                for item in results:
                    _append_unique(promoted, promoted_seen, item)
                results = promoted
                seen = promoted_seen

        if len(results) < limit:
            for fallback_item in _match_fallback_cities(cleaned, limit):
                _append_unique(results, seen, fallback_item)
                if len(results) >= limit:
                    break

        final_results = results[:limit]
        cache.set(
            cache_key,
            final_results,
            timeout=3600 if final_results else _GEOCODE_NEGATIVE_TTL,
        )
        return final_results[:requested]
    finally:
        if owner:
            release_single_flight("geocode", digest)


def resolve_location(value: str | dict[str, Any]) -> dict[str, Any]:
    if isinstance(value, dict):
        lng = value.get("lng")
        lat = value.get("lat")
        name = str(value.get("name") or value.get("label") or "").strip()
        if lng is not None and lat is not None:
            return {
                "name": name or f"{float(lat):.3f}, {float(lng):.3f}",
                "lng": float(lng),
                "lat": float(lat),
            }
        if name:
            value = name

    if not isinstance(value, str) or not value.strip():
        raise GeocodingError("Location name or coordinates are required.")
    if _is_suspicious_or_non_place_query(value.strip()):
        raise GeocodingError(f"Could not geocode invalid location query: {value[:80]}")

    fallback = _match_fallback_cities(value, 1)
    if fallback and fallback[0]["label"].lower() == value.strip().lower():
        return fallback[0]

    matches = geocode_query(value, limit=1)
    if not matches:
        raise GeocodingError(f"Could not geocode location: {value}")
    return matches[0]
