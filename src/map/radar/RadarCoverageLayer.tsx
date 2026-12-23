import L from 'leaflet';
import { useEffect, useMemo } from 'react';
import { useMap } from 'react-leaflet';
import { useStore } from '@/core/zustand';
import { formatInGameCoords } from '../coordinateFormat';
import {
  gameToLatLng,
  IMAGE_SIZE,
  WORLD_X_MAX,
  WORLD_X_MIN,
  WORLD_Y_MIN,
} from '../coords';
import { DEFAULT_RADAR_SUGGESTION_COUNT } from '../store/mapSlice';
import landMask from './landMask.json';
import {
  createLandGrid,
  findRadarTowers,
  RADAR_RANGE_CM,
  type RadarSuggestion,
  suggestRadarTowers,
} from './radarCoverage';

const WORLD_WIDTH_CM = WORLD_X_MAX - WORLD_X_MIN;
const RANGE_MAP_UNITS = (RADAR_RANGE_CM / WORLD_WIDTH_CM) * IMAGE_SIZE;

const LAND_GRID = createLandGrid(landMask.rows, {
  originX: WORLD_X_MIN,
  originY: WORLD_Y_MIN,
  cellCm: WORLD_WIDTH_CM / landMask.rows[0].length,
});

const BUILT_RING: L.CircleMarkerOptions = {
  color: '#22b8cf',
  weight: 2,
  fillOpacity: 0.12,
  interactive: false,
};
const SUGGESTED_RING: L.CircleMarkerOptions = {
  color: '#fcc419',
  weight: 2,
  dashArray: '6 6',
  fillOpacity: 0.05,
  interactive: false,
};

function buildPopupHtml(suggestion: RadarSuggestion, rank: number): string {
  return `
    <div class="map-marker-popup">
      <div class="map-marker-popup__header">
        <div class="map-marker-popup__title">
          <div class="map-marker-popup__name">Suggested radar tower ${rank}</div>
        </div>
      </div>
      <dl class="map-marker-popup__stats">
        <dt>In-game</dt><dd>${formatInGameCoords(suggestion.x, suggestion.y)}</dd>
        <dt>New land</dt><dd>${suggestion.addedAreaKm2.toFixed(2)} km²</dd>
        <dt>Land covered so far</dt><dd>${(suggestion.totalCoverage * 100).toFixed(1)}%</dd>
      </dl>
    </div>
  `;
}

/**
 * Draws the range of every radar tower in the loaded save, and numbered
 * suggestions for where to build more.
 */
export function RadarCoverageLayer() {
  const map = useMap();
  const showRanges = useStore(s => s.map?.radarRangesVisible ?? true);
  const showSuggestions = useStore(s => s.map?.radarSuggestionsVisible ?? true);
  const suggestionCount = useStore(
    s => s.map?.radarSuggestionCount ?? DEFAULT_RADAR_SUGGESTION_COUNT,
  );
  const infrastructure = useStore(s =>
    s.mapInfrastructure.gameId === s.games.selected
      ? s.mapInfrastructure.infrastructure
      : null,
  );

  const towers = useMemo(
    () => findRadarTowers(infrastructure),
    [infrastructure],
  );
  // Autosaves replace `infrastructure` even when no tower changed. A stable key
  // avoids redrawing, which would close an open popup.
  const towersKey = JSON.stringify(towers);

  useEffect(() => {
    if (!showRanges) return;
    const layer = L.layerGroup();
    for (const tower of JSON.parse(towersKey) as typeof towers) {
      L.circle(gameToLatLng(tower.x, tower.y), {
        ...BUILT_RING,
        radius: RANGE_MAP_UNITS,
      }).addTo(layer);
    }
    layer.addTo(map);
    return () => {
      layer.removeFrom(map);
    };
  }, [map, showRanges, towersKey]);

  const suggestions = useMemo(
    () =>
      showSuggestions
        ? suggestRadarTowers(
            LAND_GRID,
            JSON.parse(towersKey) as typeof towers,
            suggestionCount,
          )
        : [],
    [showSuggestions, suggestionCount, towersKey],
  );

  useEffect(() => {
    const layer = L.layerGroup();
    suggestions.forEach((suggestion, index) => {
      const rank = index + 1;
      const position = gameToLatLng(suggestion.x, suggestion.y);
      L.circle(position, {
        ...SUGGESTED_RING,
        radius: RANGE_MAP_UNITS,
      }).addTo(layer);
      L.marker(position, {
        icon: L.divIcon({
          html: String(rank),
          className: 'map-radar-suggestion',
          iconSize: [24, 24],
        }),
        title: `Suggested radar tower ${rank}`,
        zIndexOffset: 500,
      })
        .bindPopup(buildPopupHtml(suggestion, rank), { offset: [0, -4] })
        .addTo(layer);
    });
    layer.addTo(map);
    return () => {
      layer.removeFrom(map);
    };
  }, [map, suggestions]);

  return null;
}
