/**
 * What an Egg hatches into (doc 91 §4, §5.2, §6), as pure rules over the
 * Egg's id, so the same Egg always hatches the same way: reopening the
 * dialog, a reload between the writes or a second device cannot reroll a
 * move, the coat or the egg item.
 *
 * Every draw here is a stream of its own, seeded from the Egg's id and
 * salted per question (`mixSeed`), never the gameplay RNG stream, which a
 * hatch in town must not move.
 *
 * The level-1 moves and the egg-move pool are passed in (the dungeon's
 * learnsets read the dex, a lazy chunk), so this file stays free of Angular
 * and of the dex.
 */
import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EOS_EXCLUSIVE_ITEMS } from '../../../../shared/config/exclusive-items/eos-exclusive-items.generated';
import type { EosExclusiveItem } from '../../../../shared/config/exclusive-items/exclusive-item-source';
import { speciesGenders } from '../../../../shared/lib/pokemon-data/pmd-species-adapter';
import { mixSeed } from '../../../../shared/lib/util/rng';

/** A move slot count: four, as everywhere. */
const MOVE_SLOTS = 4;

/** Salts: one stream per question asked of an Egg's id. */
export const EGG_MOVE_DRAW = 0x0e66_0001;
export const EGG_ITEM_DRAW = 0x0e66_0002;
export const EGG_COAT_DRAW = 0x0e66_0003;

/** The seed every draw of this Egg starts from. */
export function eggSeed(eggId: string): number {
    return hashString(`egg-hatch:${eggId}`);
}

/** A uniform draw in [0, 1) off this Egg's stream for `salt`. */
function draw(seed: number, salt: number): () => number {
    return mulberry32(mixSeed(seed, salt));
}

/** The moves a hatchling knows, and which of them are egg moves. */
export interface HatchMoves {
    readonly moves: string[];
    readonly eggMoves: string[];
}

/**
 * The hatchling's moves (doc 91 §5.2): its level-1 moves, then every empty
 * slot filled with a different egg move it does not know already. A
 * hatchling that knows four moves at level 1 gets one egg move, in its last
 * slot (EoS caps it at one; doc 91 decided it always gets that one).
 *
 * `pool` is `eggMovesFor` (already the base form's list, implemented moves
 * only). With `enabled` false (`BALANCE.eggMovesEnabled`) or an empty pool,
 * the level-1 moves alone.
 */
export function hatchMoves(
    levelOne: readonly string[],
    pool: readonly string[],
    seed: number,
    enabled: boolean = BALANCE.eggMovesEnabled,
): HatchMoves {
    const known = [...new Set(levelOne)].slice(0, MOVE_SLOTS);
    const candidates = enabled ? [...new Set(pool)].filter(move => !known.includes(move)) : [];
    if (candidates.length === 0) return { moves: known, eggMoves: [] };
    const want = known.length >= MOVE_SLOTS ? 1 : MOVE_SLOTS - known.length;
    // A partial Fisher-Yates over the pool: `want` distinct moves, each draw
    // uniform over what is left.
    const random = draw(seed, EGG_MOVE_DRAW);
    const deck = [...candidates];
    const eggMoves: string[] = [];
    for (let i = 0; i < deck.length && eggMoves.length < want; i++) {
        const j = i + Math.floor(random() * (deck.length - i));
        [deck[i], deck[j]] = [deck[j], deck[i]];
        eggMoves.push(deck[i]);
    }
    const kept = known.length >= MOVE_SLOTS ? known.slice(0, MOVE_SLOTS - eggMoves.length) : known;
    return { moves: [...kept, ...eggMoves], eggMoves };
}

/** The egg item a baby of `species` can hatch with (doc 91 §6), or null. */
export function eggItemRow(species: string): EosExclusiveItem | null {
    return (
        EOS_EXCLUSIVE_ITEMS.find(
            row => row.group === 'egg' && row.sources.some(source => source.kind === 'egg' && source.species === species),
        ) ?? null
    );
}

/**
 * The item id an exclusive item has in the bag: its name in the registry's
 * snake_case (`Thundershard` → `thundershard`, `Fallen Star` →
 * `fallen_star`). EG-7 gives each one its registry row under this id.
 */
export function exclusiveItemId(name: string): string {
    return name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
}

/**
 * The egg item this hatchling brings, or null (doc 91 §6). Only one of the
 * fifteen babies with an egg item, never a female of a species that has
 * both genders (EoS: a female Pichu never brings a Thundershard), and then
 * only when the Egg's own draw falls under `chance` (owner 2026-12-13: a
 * random chance, not always). Drawn from the Egg's id, so it is drawn once.
 */
export function hatchItem(
    egg: { readonly species: string; readonly gender: 'M' | 'F' | null },
    seed: number,
    chance: number = BALANCE.eggs.itemChance,
): string | null {
    const row = eggItemRow(egg.species);
    if (!row) return null;
    if (egg.gender === 'F' && speciesGenders(egg.species).length > 1) return null;
    return draw(seed, EGG_ITEM_DRAW)() < chance ? exclusiveItemId(row.name) : null;
}

/**
 * The hatchling's coat on the client (doc 91 §4): a new recruit's rule, the
 * wild spawn's `BALANCE.shinySpawnChance`, drawn from the Egg's id. For a
 * signed-in player the register rolls the coat and the client shows the
 * register's; this is a guest's, or one the register will never mint.
 */
export function hatchShiny(seed: number, odds: number = BALANCE.shinySpawnChance): boolean {
    return draw(seed, EGG_COAT_DRAW)() < odds;
}

/**
 * The roster id a hatchling gets when no register uuid is had: one per
 * Egg, so a hatch that is retried after its roster write lands finds the
 * same Pokémon instead of adding a second (`SaveService.addToRoster` with an
 * id already held is a no-op).
 */
export function hatchRosterId(egg: { readonly id: string; readonly species: string }): string {
    const slug = egg.species.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return `${slug}-egg-${(hashString(egg.id) >>> 0).toString(36)}`;
}
