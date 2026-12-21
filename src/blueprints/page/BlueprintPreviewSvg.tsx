import type { BlueprintPreview } from '../generator/types';
import classes from './Blueprints.module.css';

export interface BlueprintPreviewSvgProps {
  preview: BlueprintPreview;
  title: string;
}

const toPoints = (points: [number, number][]) =>
  points.map(p => p.join()).join(' ');

/** Top-down drawing, one unit per meter. */
export function BlueprintPreviewSvg({
  preview,
  title,
}: BlueprintPreviewSvgProps) {
  const { bounds: b, designer } = preview;
  const minX = Math.min(b.minX, -designer.x / 2) - 1;
  const minY = Math.min(b.minY, -designer.y / 2) - 1;
  const width = Math.max(b.maxX, designer.x / 2) + 1 - minX;
  const height = Math.max(b.maxY, designer.y / 2) + 1 - minY;
  return (
    <svg
      className={classes.preview}
      viewBox={`${minX} ${minY} ${width} ${height}`}
      role="img"
    >
      <title>{title}</title>
      <rect
        className={classes.designer}
        x={-designer.x / 2}
        y={-designer.y / 2}
        width={designer.x}
        height={designer.y}
      />
      {preview.pieces.map((piece, i) => (
        <polygon
          // biome-ignore lint/suspicious/noArrayIndexKey: pieces have no identity
          key={i}
          className={piece.kind === 'wide' ? classes.wide : classes.thin}
          points={toPoints(piece.points)}
        />
      ))}
      {preview.tracks.map((track, i) => (
        <polyline
          // biome-ignore lint/suspicious/noArrayIndexKey: tracks have no identity
          key={i}
          className={classes.track}
          points={toPoints(track)}
        />
      ))}
    </svg>
  );
}
