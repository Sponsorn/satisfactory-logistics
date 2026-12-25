export interface MapArea {
  name: string;
  /** Biomes are the large regions. Places are smaller spots inside them. */
  kind: 'biome' | 'place';
  /** Label position in world meters. */
  x: number;
  y: number;
}

/** Names and label positions from the biome map on satisfactory.wiki.gg. */
export const MAP_AREAS: readonly MapArea[] = [
  { name: 'Rocky Desert', kind: 'biome', x: -2370, y: -690 },
  { name: 'Crater Lakes', kind: 'biome', x: -730, y: -570 },
  { name: 'Northern Forest', kind: 'biome', x: 470, y: -860 },
  { name: 'Desert Canyons', kind: 'biome', x: 1720, y: -800 },
  { name: 'Maze Canyons', kind: 'biome', x: 1120, y: -520 },
  { name: 'Lake Forest', kind: 'biome', x: 430, y: -250 },
  { name: 'Titan Forest', kind: 'biome', x: 1660, y: -130 },
  { name: 'Dune Desert', kind: 'biome', x: 3100, y: -1800 },
  { name: 'Swamp', kind: 'biome', x: 2630, y: 480 },
  { name: 'Spire Coast', kind: 'biome', x: 380, y: -1920 },
  { name: 'Red Bamboo Fields', kind: 'biome', x: 110, y: 350 },
  { name: 'Red Jungle', kind: 'biome', x: -690, y: 720 },
  { name: 'Jungle Spires', kind: 'biome', x: -1540, y: 1290 },
  { name: 'Western Dune Forest', kind: 'biome', x: -750, y: 1240 },
  { name: 'Western Beaches', kind: 'biome', x: -2500, y: 950 },
  { name: 'Eastern Dune Forest', kind: 'biome', x: 960, y: 920 },
  { name: 'Snaketree Forest', kind: 'biome', x: -410, y: 1680 },
  { name: 'Grass Fields', kind: 'biome', x: -440, y: 2450 },
  { name: 'Southern Forest', kind: 'biome', x: 600, y: 2150 },
  { name: 'Blue Crater', kind: 'biome', x: 1330, y: 1830 },
  { name: 'Abyss Cliffs', kind: 'biome', x: 2100, y: 1790 },
  { name: 'Forgotten Beach', kind: 'place', x: -1800, y: -1930 },
  { name: 'Rockiest Desert', kind: 'place', x: -1650, y: -1790 },
  { name: 'Coral Valley', kind: 'place', x: -1900, y: -1660 },
  { name: 'Green Valley', kind: 'place', x: -1030, y: -1560 },
  { name: 'Savanna', kind: 'place', x: -1560, y: -1170 },
  { name: 'Rockier Desert', kind: 'place', x: -1690, y: -180 },
  { name: 'Red Jungle Pillars', kind: 'place', x: -1620, y: 70 },
  { name: 'Bamboo Maze', kind: 'place', x: -600, y: 50 },
  { name: 'Muddy Slopes', kind: 'place', x: -820, y: 380 },
  { name: 'Beach Islands', kind: 'place', x: -2420, y: 660 },
  { name: 'Dune Road', kind: 'place', x: -1220, y: 880 },
  { name: 'Long Beach', kind: 'place', x: -1660, y: 1730 },
  { name: 'Spirewall', kind: 'place', x: -450, y: -1890 },
  { name: 'Spire Islands', kind: 'place', x: 350, y: -2230 },
  { name: 'The Great Canyon', kind: 'place', x: 530, y: -1450 },
  { name: 'Western Slopes', kind: 'place', x: -330, y: -1170 },
  { name: 'Desert Spires', kind: 'place', x: 1340, y: -1910 },
  { name: 'Desert Mountain Plateaus', kind: 'place', x: 1710, y: -1480 },
  { name: 'Western Oasis', kind: 'place', x: 2610, y: -2440 },
  { name: 'Eastern Oasis', kind: 'place', x: 3350, y: -2230 },
  { name: 'Big Crater', kind: 'place', x: 3660, y: -2720 },
  { name: 'Dunes', kind: 'place', x: 2780, y: -1580 },
  { name: 'Dune Desert Maze', kind: 'place', x: 3650, y: -1130 },
  { name: 'Southern Oasis', kind: 'place', x: 2910, y: -720 },
  { name: 'Desert Beach', kind: 'place', x: 3550, y: -710 },
  { name: 'Titan Flats', kind: 'place', x: 2380, y: -310 },
  { name: 'Northern Swampland', kind: 'place', x: 2610, y: -10 },
  { name: 'Southern Swampland', kind: 'place', x: 2210, y: 950 },
  { name: 'Titan River Valley', kind: 'place', x: 1110, y: 540 },
  { name: 'Coin Tree Forest', kind: 'place', x: 1460, y: 1140 },
  { name: 'Grass Fields Crater', kind: 'place', x: 210, y: 1750 },
];
