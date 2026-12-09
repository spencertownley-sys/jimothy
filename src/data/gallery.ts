import { LEVELS } from '../levels/LevelDef';

/** Every geoduck in the game: three per level (a bonus room's geoduck belongs to its parent level). */
export const TOTAL_GEODUCKS = LEVELS.filter((l) => !l.parent && l.file).length * 3;

export interface GalleryCard {
  /** image under public/assets/story */
  image: string;
  title: string;
  lore: string;
  /** geoducks needed to unlock it */
  need: number;
}

/** Concept art and lore, one card every few geoducks; the last needs all of them. */
export const GALLERY: GalleryCard[] = [
  { image: 'den', need: 1, title: 'The Cedar', lore: 'A mossy Ballard cedar, a gaze of raccoons, and one very squished Jimothy at the end of the row. Home, until the notice went up.' },
  { image: 'porch', need: 3, title: 'Under the Porch', lore: "Jimothy's legs are long. The gap under the porch was not. That's how he missed the truck." },
  { image: 'truck', need: 6, title: 'Luxe Micro-Lofts', lore: 'Studios from $2,950. Raccoons not included. Then very much not included, and driven away in a crate.' },
  { image: 'locks_truck', need: 9, title: 'The Locks', lore: 'Boats go up, boats go down, and the salmon go wherever they like. The truck went over the bridge.' },
  { image: 'goose_gang', need: 12, title: 'The Goose Gang', lore: 'Golden Gardens belongs to the geese. Ask anyone. Better yet, ask the geese.' },
  { image: 'market', need: 15, title: 'Market Morning', lore: 'Flowers, fish, mini doughnuts, and a raccoon doing his best impression of a tourist.' },
  { image: 'fishmonger', need: 18, title: 'Heads Up', lore: "If a salmon flies past your ear here, that's just customer service." },
  { image: 'gumwall', need: 21, title: 'The Gum Wall', lore: 'Sticky, colourful, faintly minty. Do not lick. Jimothy licked.' },
  { image: 'waterfront', need: 24, title: 'Waterfront Run', lore: 'The seagulls have trained their whole lives for one fry. Jimothy has trained for none.' },
  { image: 'center', need: 27, title: 'Seattle Center', lore: 'The fountain plays music on the hour. Jimothy plays in the fountain.' },
  { image: 'line', need: 30, title: 'The Line', lore: 'Everyone here is waiting for something. Jimothy is waiting for somebody to drop a fry.' },
  { image: 'sunday', need: 33, title: 'Sunday Market', lore: 'Vintage lamps, hand-knit socks, and a very large statue keeping an eye on everyone.' },
  { image: 'troll', need: 36, title: 'The Bridge Troll', lore: 'Grumpy, enormous, and, it turns out, excellent at bus-stop small talk.' },
  { image: 'ferry', need: 39, title: 'Walk-On Passenger', lore: 'No ticket, no problem. Walk like you belong and nobody checks a raccoon.' },
  { image: 'cedar', need: 42, title: 'Home', lore: 'A new cedar with a view of the mountain, and the whole gaze back together. Mom saved him a spot.' },
  { image: 'postcard_all', need: TOTAL_GEODUCKS, title: 'Every Last Geoduck', lore: `All ${TOTAL_GEODUCKS} of them. Nobody asked for this many clams. Jimothy is very proud anyway.` },
];
