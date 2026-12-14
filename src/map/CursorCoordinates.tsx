import type L from 'leaflet';
import { useEffect, useState } from 'react';
import { useMap } from 'react-leaflet';
import { formatInGameCoords, formatPreciseCoords } from './coordinateFormat';
import { latLngToGame } from './coords';
import classes from './WorldMapView.module.css';

/** Coordinates under the mouse, in the in-game map's format and in precise centimeters. */
export function CursorCoordinates() {
  const map = useMap();
  const [position, setPosition] = useState<{ x: number; y: number } | null>(
    null,
  );

  useEffect(() => {
    const onMove = (event: L.LeafletMouseEvent) =>
      setPosition(latLngToGame(event.latlng));
    const onLeave = () => setPosition(null);
    map.on('mousemove', onMove);
    map.on('mouseout', onLeave);
    return () => {
      map.off('mousemove', onMove);
      map.off('mouseout', onLeave);
    };
  }, [map]);

  if (!position) return null;
  return (
    <div
      className={classes.cursorCoords}
      data-tutorial-id="map-cursor-coordinates"
    >
      <div>
        <span className={classes.cursorCoordsLabel}>In-game</span>{' '}
        {formatInGameCoords(position.x, position.y)}
      </div>
      <div className={classes.cursorCoordsPrecise}>
        <span className={classes.cursorCoordsLabel}>Precise (cm)</span>{' '}
        {formatPreciseCoords(position.x, position.y)}
      </div>
    </div>
  );
}
