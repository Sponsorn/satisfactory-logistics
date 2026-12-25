import L from 'leaflet';
import { useEffect, useState } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';
import { useStore } from '@/core/zustand';
import { gameToLatLng } from '../coords';
import { MAP_AREAS } from './mapAreas';

/** Below this zoom the names of places overlap each other. */
const PLACES_MIN_ZOOM = 3;
const CM_PER_METER = 100;

export function AreaNamesLayer(): null {
  const map = useMap();
  const isVisible = useStore(state => state.map?.areaNamesVisible ?? true);
  const [showPlaces, setShowPlaces] = useState(
    map.getZoom() >= PLACES_MIN_ZOOM,
  );
  useMapEvents({
    zoomend: () => setShowPlaces(map.getZoom() >= PLACES_MIN_ZOOM),
  });

  useEffect(() => {
    if (!isVisible) return;
    const layer = L.layerGroup();
    for (const { name, kind, x, y } of MAP_AREAS) {
      if (kind === 'place' && !showPlaces) continue;
      L.marker(gameToLatLng(x * CM_PER_METER, y * CM_PER_METER), {
        icon: L.divIcon({
          html: `<span>${name}</span>`,
          className: `map-area-name map-area-name--${kind}`,
          iconSize: [0, 0],
        }),
        interactive: false,
        keyboard: false,
        // Above the dense resource icons. Clicks still pass through.
        zIndexOffset: 10_000,
      }).addTo(layer);
    }
    layer.addTo(map);
    return () => {
      layer.removeFrom(map);
    };
  }, [map, isVisible, showPlaces]);

  return null;
}
