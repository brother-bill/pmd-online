import type { Gate } from '../../../shared/lib/progression-gate/gate';
import type { ZoneSlug } from '../../../shared/config/zones/zone-registry';

/**
 * The world map has no story/rank prerequisite: HubWorldScene's
 * openDungeonSelect opens it as soon as the post-quiz player reaches the
 * square. An empty all is that same always-open gate in the existing grammar.
 */
const WORLD_MAP: Gate = { kind: 'all', of: [] };
// The Clash (doc 68 A2-3d): the sky has come down, and the legendary
// destinations open with it.
const ACT_2: Gate = { kind: 'beat', beat: 'act2.clash' };
// The Observatory (doc 70 A3-7a): Act 3's campaign declares this beat
// (planned until part 2 builds the scene), so these doors open when the road
// north does.
const ACT_3: Gate = { kind: 'beat', beat: 'act3.the-road-north' };

/**
 * Display/visit access only — never a recruitment requirement.
 * Each registry slug is explicit so a new zone stays closed until reviewed.
 * Most zones open with the map; relics and legendary/sky destinations wait
 * for Act 2's Clash, and remote endgame destinations wait for Act 3, whose
 * beat has no shipped writer yet, so those rows stay closed until it lands.
 * Missing rows are closed (ZoneAccessService), including future registry rows.
 */
export const ZONE_ACCESS: Readonly<Partial<Record<ZoneSlug, Gate>>> = {
    'beau-plains': WORLD_MAP, // open: world map
    'sky-blue-plains': WORLD_MAP, // open: world map
    'sacred-field': WORLD_MAP, // open: world map
    'safari': WORLD_MAP, // open: world map
    'wild-plains': WORLD_MAP, // open: world map
    'ravaged-field': WORLD_MAP, // open: world map
    'magnetic-quarry': WORLD_MAP, // open: world map
    'thunder-meadow': WORLD_MAP, // open: world map
    'turtleshell-pond': WORLD_MAP, // open: world map
    'tadpole-pond': WORLD_MAP, // open: world map
    'healing-forest': WORLD_MAP, // open: world map
    'mushroom-forest': WORLD_MAP, // open: world map
    'transform-forest': WORLD_MAP, // open: world map
    'secretive-forest': WORLD_MAP, // open: world map
    'jungle': WORLD_MAP, // open: world map
    'mist-rise-forest': WORLD_MAP, // open: world map
    'flyaway-forest': WORLD_MAP, // open: world map
    'overgrown-forest': WORLD_MAP, // open: world map
    'energetic-forest': WORLD_MAP, // open: world map
    'scorched-plains': WORLD_MAP, // open: world map
    'crater': WORLD_MAP, // open: world map
    'volcanic-pit': WORLD_MAP, // open: world map
    'ancient-ruins': ACT_2, // after the Clash: Act 2 relic/legendary/sky destination
    'aged-chamber-an': ACT_2, // after the Clash: Act 2 relic/legendary/sky destination
    'aged-chamber-o': ACT_2, // after the Clash: Act 2 relic/legendary/sky destination
    'furnace-desert': WORLD_MAP, // open: world map
    'waterfall-lake': WORLD_MAP, // open: world map
    'mystic-lake': WORLD_MAP, // open: world map
    'rub-a-dub-river': WORLD_MAP, // open: world map
    'mt-deepgreen': WORLD_MAP, // open: world map
    'mt-cleft': WORLD_MAP, // open: world map
    'mt-moonview': WORLD_MAP, // open: world map
    'mt-discipline': WORLD_MAP, // open: world map
    'darkness-ridge': WORLD_MAP, // open: world map
    'rainbow-peak': WORLD_MAP, // open: world map
    'peanut-swamp': WORLD_MAP, // open: world map
    'poison-swamp': WORLD_MAP, // open: world map
    'echo-cave': WORLD_MAP, // open: world map
    'dragon-cave': WORLD_MAP, // open: world map
    'boulder-cave': WORLD_MAP, // open: world map
    'cryptic-cave': WORLD_MAP, // open: world map
    'decrepit-lab': WORLD_MAP, // open: world map
    'power-plant': WORLD_MAP, // open: world map
    'shallow-beach': WORLD_MAP, // open: world map
    'ice-floe-beach': WORLD_MAP, // open: world map
    'frigid-cavern': WORLD_MAP, // open: world map
    'legendary-island': ACT_2, // after the Clash: Act 2 relic/legendary/sky destination
    'southern-island': WORLD_MAP, // open: world map
    'final-island': ACT_3, // held: Act 3 remote endgame destination
    'enclosed-island': ACT_3, // held: Act 3 remote endgame destination
    'treasure-sea': WORLD_MAP, // open: world map
    'deep-sea-floor': WORLD_MAP, // open: world map
    'seafloor-cave': WORLD_MAP, // open: world map
    'seafloor-cave-glowing': WORLD_MAP, // open: world map
    'bountiful-sea': WORLD_MAP, // open: world map
    'serene-sea': WORLD_MAP, // open: world map
    'deep-sea-current': WORLD_MAP, // open: world map
    'stratos-lookout': ACT_2, // after the Clash: Act 2 relic/legendary/sky destination
    'frosty-grotto': WORLD_MAP, // open: world map
    'magma-cavern': WORLD_MAP, // open: world map
    'mt-blaze': WORLD_MAP, // open: world map
    'mt-faraway': ACT_3, // held: Act 3 remote endgame destination
    'silver-trench': ACT_3, // held: Act 3 remote endgame destination
    'mt-thunder': WORLD_MAP, // open: world map
    'northern-range': WORLD_MAP, // open: world map
    'mt-steel': WORLD_MAP, // open: world map
    'stormy-sea': WORLD_MAP, // open: world map
    'sky-tower': WORLD_MAP, // open: world map
    'sinister-woods': WORLD_MAP, // open: world map
};
