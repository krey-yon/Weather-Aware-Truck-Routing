import { asPresetLaneId, type DataMode, type LocationValue, type PresetLaneId } from "./types";

export interface PresetLane {
  id: PresetLaneId;
  label: string;
  tag: string;
  mode: DataMode;
  origin: LocationValue;
  destination: LocationValue;
}

export const SPOTTER_PRESET_LANES: PresetLane[] = [
  {
    id: asPresetLaneId("trenton-buffalo-demo"),
    label: "Trenton, NJ → Buffalo, NY",
    tag: "Demo storm",
    mode: "demo",
    origin: { name: "Trenton, NJ", lng: -74.7429, lat: 40.2171 },
    destination: { name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 },
  },
  {
    id: asPresetLaneId("trenton-buffalo-live"),
    label: "Trenton, NJ → Buffalo, NY",
    tag: "Live OSRM",
    mode: "live",
    origin: { name: "Trenton, NJ", lng: -74.7429, lat: 40.2171 },
    destination: { name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 },
  },
  {
    id: asPresetLaneId("champaign-chicago"),
    label: "Champaign, IL → Chicago, IL",
    tag: "Live OSRM",
    mode: "live",
    origin: { name: "Champaign, IL", lng: -88.2434, lat: 40.1164 },
    destination: { name: "Chicago, IL", lng: -87.6298, lat: 41.8781 },
  },
  {
    id: asPresetLaneId("woodruff-athens"),
    label: "Woodruff, SC → Athens, TN",
    tag: "Live OSRM",
    mode: "live",
    origin: { name: "Woodruff, SC", lng: -82.0373, lat: 34.7393 },
    destination: { name: "Athens, TN", lng: -84.593, lat: 35.4429 },
  },
  {
    id: asPresetLaneId("aberdeen-athol"),
    label: "Aberdeen, WA → Athol, ID",
    tag: "Live OSRM",
    mode: "live",
    origin: { name: "Aberdeen, WA", lng: -123.8157, lat: 46.9754 },
    destination: { name: "Athol, ID", lng: -116.7074, lat: 47.9463 },
  },
];
