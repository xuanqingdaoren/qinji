import { invoke } from "@tauri-apps/api/core";
import type {
  Activity,
  EggSign,
  GlobalStats,
  Track,
  TrackAnnotation,
  TrackPoint,
  TrackSnapshot,
  TrackSummary,
} from "../types";
import { mockInvoke } from "./mock";

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (inTauri) return invoke<T>(command, args);
  return mockInvoke<T>(command, args);
}

export const api = {
  createTrack(activity: Activity, name?: string) {
    return call<TrackSummary>("create_track", { activity, name: name ?? null });
  },
  appendPoints(id: string, points: TrackPoint[]) {
    return call<TrackSnapshot>("append_points", { id, points });
  },
  pauseTrack(id: string) {
    return call<TrackSnapshot>("pause_track", { id });
  },
  resumeTrack(id: string) {
    return call<TrackSnapshot>("resume_track", { id });
  },
  finishTrack(id: string) {
    return call<TrackSummary>("finish_track", { id });
  },
  discardTrack(id: string) {
    return call<void>("discard_track", { id });
  },
  getActiveTrack() {
    return call<Track | null>("get_active_track");
  },
  listTracks(query?: string, activity?: Activity | null) {
    return call<TrackSummary[]>("list_tracks", {
      query: query ?? "",
      activity: activity ?? "",
    });
  },
  getTrack(id: string) {
    return call<Track>("get_track", { id });
  },
  setRouteGeometry(id: string, geometry: string) {
    return call<void>("set_route_geometry", { id, geometry });
  },
  getAnnotations(trackId: string) {
    return call<TrackAnnotation[]>("list_annotations", { trackId });
  },
  addAnnotation(
    trackId: string,
    ts: number,
    lat: number,
    lon: number,
    photo: string,
  ) {
    return call<TrackAnnotation>("add_annotation", { trackId, ts, lat, lon, photo });
  },
  deleteAnnotation(id: string) {
    return call<void>("delete_annotation", { id });
  },
  deleteTrack(id: string) {
    return call<void>("delete_track", { id });
  },
  renameTrack(id: string, name: string) {
    return call<TrackSummary>("rename_track", { id, name });
  },
  updateNote(id: string, note: string) {
    return call<TrackSummary>("update_note", { id, note });
  },
  importGpxFile(path: string, activity?: Activity) {
    return call<Track>("import_gpx_file", { path, activity: activity ?? null });
  },
  importGpxText(content: string, name: string | null, activity?: Activity) {
    return call<Track>("import_gpx_text", { content, name, activity: activity ?? null });
  },
  exportGpxText(id: string) {
    return call<string>("export_gpx_text", { id });
  },
  saveGpxFile(id: string, path: string) {
    return call<string>("save_gpx_file", { id, path });
  },
  saveGpxToDocuments(id: string) {
    return call<string>("save_gpx_to_documents", { id });
  },
  savePoster(dataUrl: string, name: string) {
    return call<string>("save_poster", { dataUrl, name });
  },
  getStats() {
    return call<GlobalStats>("get_stats");
  },
  getEggs() {
    return call<EggSign[]>("get_eggs");
  },
  startTrackingBg(label: string) {
    if (!inTauri) return Promise.resolve();
    return invoke<void>("start_tracking_bg", { label });
  },
  stopTrackingBg() {
    if (!inTauri) return Promise.resolve();
    return invoke<void>("stop_tracking_bg");
  },
};
