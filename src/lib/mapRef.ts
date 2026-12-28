import type { Map as MapLibreMap } from "maplibre-gl";

let activeMap: MapLibreMap | null = null;

export function setActiveMap(map: MapLibreMap | null): void {
  activeMap = map;
}

export function getActiveMap(): MapLibreMap | null {
  return activeMap;
}
