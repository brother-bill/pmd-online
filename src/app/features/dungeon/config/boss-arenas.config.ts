import type { ZoneSlug } from '../../../shared/config/zones/zone-registry';

/** Dungeon ids → imported paintings; variants share their parent's arena. */
export const BOSS_ARENAS: Readonly<Record<string, ZoneSlug | undefined>> = {
    'mt-thunder': 'mt-thunder',
    'mt-blaze': 'mt-blaze',
    'mt-faraway': 'mt-faraway',
    'northern-range': 'northern-range',
    'stormy-sea': 'stormy-sea',
    'magma-cavern': 'magma-cavern',
    'sky-tower': 'sky-tower',
    'mt-steel': 'mt-steel',
    'magma-cavern-pit': 'magma-cavern',
    'mt-steel-depths': 'mt-steel',
    'northern-range-peak': 'northern-range',
};

// Silver Trench, Frosty Grotto and Sinister Woods have no dungeon row.
// The import contains 11 arenas, not 12: no twelfth arena was brought in.
