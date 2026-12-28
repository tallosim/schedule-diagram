import {
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibre,
  type MapGeoJSONFeature,
  NavigationControl,
  type StyleSpecification,
  setWorkerUrl,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef, useState } from 'react';
import type { Base } from '../data.ts';
import { useTexts } from '../i18n/index.ts';
import type { LonLat } from '../shared/geo.ts';
import type { TrainRoute } from './train.ts';

// MapLibre looks for its worker beside its own file, where a bundled build has none.
setWorkerUrl(workerUrl);

const STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};
const HUNGARY: [number, number, number, number] = [16.0, 45.7, 23.0, 48.65];

const palette = (dark: boolean) =>
  dark
    ? { bg: '#15181d', line: '#8fa3bf', idle: '#4a4f57', accent: '#ff6b81', halo: '#15181d', text: '#e8eaed' }
    : { bg: '#f1f2f4', line: '#3d5573', idle: '#b9bec6', accent: '#c4183c', halo: '#ffffff', text: '#1b2430' };

export interface MapPopup {
  x: number;
  y: number;
  /** Station index, when a station was clicked */
  station?: number;
  /** Line ids under the pointer */
  lines: string[];
}

interface Props {
  base: Base;
  dark: boolean;
  /** Geometry of the shown section */
  selected: LonLat[];
  /** The whole way of one train, drawn over the section */
  train: TrainRoute | null;
  /** Stations picked as A, via, B */
  marked: { station: number; label: string }[];
  /** Move the map to a station; a new object each time */
  focus: { station: number } | null;
  /** Height of the map's upper part that lies under the search card, px */
  covered: () => number;
  onPick: (popup: MapPopup) => void;
  onMove: () => void;
}

async function background(dark: boolean): Promise<{ style: StyleSpecification; ok: boolean }> {
  try {
    const res = await fetch(STYLES[dark ? 'dark' : 'light'], { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(String(res.status));
    const style = (await res.json()) as StyleSpecification;
    // No place, road or water names: the only names on the map are the stations'.
    return { style: { ...style, layers: style.layers.filter((l) => l.type !== 'symbol') }, ok: true };
  } catch {
    // Without tiles the railway lines are still a usable map.
    const paint = { 'background-color': palette(dark).bg };
    return {
      style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint }] },
      ok: false,
    };
  }
}

const lineString = (coordinates: LonLat[]) => ({
  type: 'Feature' as const,
  properties: {},
  geometry: { type: 'LineString' as const, coordinates },
});

export function MapView({ base, dark, selected, train, marked, focus, covered, onPick, onMove }: Props) {
  const t = useTexts();
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre | null>(null);
  const [failed, setFailed] = useState(false);
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);
  const handlers = useRef({ covered, onPick, onMove });
  handlers.current = { covered, onPick, onMove };
  const camera = useRef<{ center: LonLat; zoom: number } | null>(null);

  useEffect(() => {
    let gone = false;
    let instance: MapLibre | null = null;
    background(dark).then(({ style, ok }) => {
      if (gone || !box.current) return;
      setFailed(!ok);
      const m = new MapLibre({
        container: box.current,
        style,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
        minZoom: 5,
        maxZoom: 16,
        ...(camera.current ?? { bounds: HUNGARY, fitBoundsOptions: { padding: 16 } }),
      });
      instance = m;
      m.touchZoomRotate.disableRotation();
      m.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
      m.on('load', () => {
        if (gone) return;
        addLayers(m, base, dark, ok);
        // On a small map the open credits hide the lines. The button still opens them, and the
        // footer always names OpenStreetMap.
        if (m.getContainer().clientHeight < 300) {
          m.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
        }
        setMap(m);
      });
      m.on('movestart', (e) => {
        setHover(null);
        if (e.originalEvent) handlers.current.onMove();
      });
      m.on('moveend', () => {
        const c = m.getCenter();
        camera.current = { center: [c.lng, c.lat], zoom: m.getZoom() };
      });

      const under = (x: number, y: number, layers: string[], r = 0) =>
        m.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], { layers });
      const distinct = (features: MapGeoJSONFeature[]) =>
        [...new Map(features.map((f) => [f.properties.id as string, f])).values()];

      m.on('mousemove', (e) => {
        if (!m.getLayer('rail-hit')) return;
        const { x, y } = e.point;
        const [station] = under(x, y, ['stations'], 4);
        const lines = distinct(under(x, y, ['rail-hit']));
        m.getCanvas().style.cursor = station || lines.length ? 'pointer' : '';
        m.setFilter('rail-hover', ['in', ['get', 'id'], ['literal', station ? [] : lines.map((l) => l.properties.id)]]);
        const text = station
          ? (station.properties.name as string)
          : lines.map((l) => `${l.properties.ref} ${l.properties.name}`).join('\n');
        setHover(text ? { x, y, text } : null);
      });
      m.on('mouseout', () => setHover(null));
      m.on('click', (e) => {
        if (!m.getLayer('rail-hit')) return;
        const { x, y } = e.point;
        const [station] = under(x, y, ['stations'], 8);
        const lines = distinct(under(x, y, ['rail-hit'])).map((l) => l.properties.id as string);
        setHover(null);
        handlers.current.onPick({ x, y, station: station?.properties.index as number | undefined, lines });
      });
    });
    return () => {
      gone = true;
      setMap(null);
      instance?.remove();
    };
  }, [base, dark]);

  useEffect(() => {
    if (!map) return;
    const data = { type: 'FeatureCollection' as const, features: selected.length ? [lineString(selected)] : [] };
    (map.getSource('selected') as GeoJSONSource).setData(data);
    (map.getSource('train') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: train ? [lineString(train.line)] : [],
    });
    (map.getSource('train-stops') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: (train?.stops ?? []).map(({ station, end }) => {
        const { name, lon, lat } = base.network.stations[station];
        return { type: 'Feature', properties: { name, end }, geometry: { type: 'Point', coordinates: [lon, lat] } };
      }),
    });
    if (train) {
      // Looked up here, because the category's colour changes with the theme, and so does the map
      const css = getComputedStyle(document.documentElement);
      const color = train.train.color?.[0] ?? css.getPropertyValue(`--cat-${train.train.c}`).trim();
      map.setPaintProperty('train', 'line-color', color);
      map.setPaintProperty('train-stops', 'circle-stroke-color', color);
    }
    const shown = train?.line.length ? train.line : selected;
    if (!shown.length) return;
    const bounds = shown.reduce((b, p) => b.extend(p), new LngLatBounds(shown[0], shown[0]));
    // The map may have just shrunk to make room for the diagram, which it would notice too late.
    map.resize();
    const height = map.getContainer().clientHeight;
    const edge = Math.min(48, height * 0.12);
    // Keep the section clear of the search card, unless that leaves too little of the map.
    const top = Math.min(edge + handlers.current.covered(), height * 0.6);
    const padding = { top, right: edge, bottom: edge, left: edge };
    map.fitBounds(bounds, { padding, maxZoom: 12, duration: 700 });
  }, [map, selected, train, base]);

  useEffect(() => {
    if (!map) return;
    (map.getSource('marked') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: marked.map(({ station, label }) => ({
        type: 'Feature',
        properties: { label },
        geometry: { type: 'Point', coordinates: [base.network.stations[station].lon, base.network.stations[station].lat] },
      })),
    });
  }, [map, marked, base]);

  useEffect(() => {
    if (!map || !focus) return;
    const s = base.network.stations[focus.station];
    map.flyTo({ center: [s.lon, s.lat], zoom: Math.max(map.getZoom(), 10.5), duration: 700 });
  }, [map, focus, base]);

  return (
    <div className="map">
      <div ref={box} className="map-canvas" role="region" aria-label={t.map} />
      {failed && <p className="map-note">{t.mapFailed}</p>}
      {hover && (
        <div className="map-hover" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          {hover.text}
        </div>
      )}
    </div>
  );
}

function addLayers(m: MapLibre, base: Base, dark: boolean, glyphs: boolean) {
  const c = palette(dark);
  m.addSource('rail', {
    type: 'geojson',
    data: base.shapes,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  });
  m.addSource('selected', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  m.addSource('train', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  m.addSource('train-stops', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  m.addSource('marked', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  // Bigger stations first, so their labels win when space is short.
  const weight = new Map<number, number>();
  for (const line of base.network.lines) {
    for (const s of line.stations) weight.set(s, (weight.get(s) ?? 0) + line.trains);
  }
  m.addSource('stations', {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: base.network.stations.map((s, index) => ({
        type: 'Feature',
        properties: { index, name: s.name, rank: -(weight.get(index) ?? 0) },
        geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
      })),
    },
  });
  const active = ['has', 'id'] as ['has', string];
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
  m.addLayer({
    id: 'rail-idle',
    type: 'line',
    source: 'rail',
    filter: ['!', active],
    paint: { 'line-color': c.idle, 'line-width': 1.2 },
  });
  m.addLayer({
    id: 'rail',
    type: 'line',
    source: 'rail',
    filter: active,
    layout: round,
    paint: { 'line-color': c.line, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.8, 10, 3, 14, 4] },
  });
  m.addLayer({
    id: 'rail-hover',
    type: 'line',
    source: 'rail',
    filter: ['in', ['get', 'id'], ['literal', []]],
    layout: round,
    paint: { 'line-color': c.accent, 'line-width': 4, 'line-opacity': 0.55 },
  });
  m.addLayer({
    id: 'selected',
    type: 'line',
    source: 'selected',
    layout: round,
    paint: { 'line-color': c.accent, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 4, 12, 6] },
  });
  // The outline keeps the feed's yellow visible on the light map and its black on the dark one.
  m.addLayer({
    id: 'train-edge',
    type: 'line',
    source: 'train',
    layout: round,
    paint: { 'line-color': c.text, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 6.5, 12, 9] },
  });
  m.addLayer({
    id: 'train',
    type: 'line',
    source: 'train',
    layout: round,
    paint: { 'line-color': c.accent, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 4, 12, 6] },
  });
  // An invisible wide line makes thin tracks easy to hit, also with a finger.
  m.addLayer({
    id: 'rail-hit',
    type: 'line',
    source: 'rail',
    filter: active,
    paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 16 },
  });
  m.addLayer({
    id: 'stations',
    type: 'circle',
    source: 'stations',
    minzoom: 8,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 2.2, 12, 5],
      'circle-color': c.halo,
      'circle-stroke-color': c.line,
      'circle-stroke-width': 1.5,
    },
  });
  if (glyphs) {
    m.addLayer({
      id: 'station-names',
      type: 'symbol',
      source: 'stations',
      minzoom: 8.5,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 11.5,
        'text-offset': [0, 0.9],
        'text-anchor': 'top',
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
    });
  }
  m.addLayer({
    id: 'train-stops',
    type: 'circle',
    source: 'train-stops',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, ['case', ['get', 'end'], 4.5, 1.8], 11, ['case', ['get', 'end'], 6.5, 4.5]],
      'circle-color': c.halo,
      'circle-stroke-color': c.accent,
      'circle-stroke-width': ['case', ['get', 'end'], 2.5, 1],
    },
  });
  if (glyphs) {
    m.addLayer({
      id: 'train-ends',
      type: 'symbol',
      source: 'train-stops',
      filter: ['get', 'end'],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 12.5,
        'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
        'text-radial-offset': 0.8,
      },
      paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.8 },
    });
  }
  m.addLayer({
    id: 'marked',
    type: 'circle',
    source: 'marked',
    paint: { 'circle-radius': 7, 'circle-color': c.accent, 'circle-stroke-color': c.halo, 'circle-stroke-width': 2.5 },
  });
}
