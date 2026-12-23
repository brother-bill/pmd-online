/**
 * Doc 06 section 3.11's TM rule (rule A, owner 2026-12-12), derived from the
 * dex and held against `SCARLET_VIOLET_TM_LIST` in `item-registry.ts`.
 *
 * A move gets a Scarlet and Violet disc when all three hold:
 *
 *   1. Scarlet and Violet teach it by TM: some species in the game's dex has
 *      a `9M` source for it (the base game's TMs and both DLCs').
 *   2. No Mystery Dungeon table already decides it: a move those tables sell
 *      is already a row of `TM_LIST`, and one they have that this game left
 *      out stays out (`MYSTERY_DUNGEON_LEFT_OUT`, doc 06 section 3.10).
 *   3. The engine performs it as its rule says: `isMoveImplemented`, nothing
 *      in `WITHHELD_MOVE_REASONS`, and its doc-83 check reads `same`
 *      (`checkIfReached`, the audit's own `classify`).
 *
 * So a held move whose doc-83 check clears, or a move the engine learns to
 * perform, fails here until its row is added, and a row the rule no longer
 * admits fails until it is taken out.
 *
 * It runs in `pnpm run test` (`test:tm-rule`), on node's runner because the
 * doc-83 audit is a script: `pnpm run test:dir scripts/tm-rule.spec.ts`.
 */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { checkIfReached } from './audit-move-mechanics.ts';
import { ITEM_REGISTRY, SCARLET_VIOLET_TM_MOVES, getItemDef, tmItemId } from '../src/app/shared/config/item-registry.ts';
import { WITHHELD_MOVE_REASONS, isMoveImplemented } from '../src/app/features/dungeon/lib/turn-system/move-support.ts';
import { pmdGenerations } from '../src/app/shared/lib/pokemon-data/pmd-generations.ts';

/**
 * The moves a Mystery Dungeon TM table has and this game left out, each for
 * the reason doc 06 section 3.10 gives. Vacuum-Cut and Wide Slash are left
 * out too, but the dex has no row for either.
 */
const MYSTERY_DUNGEON_LEFT_OUT: readonly string[] = ['Cut', 'Nature Power', 'Recycle', 'Skill Swap', 'Sleep Talk', 'Snatch', 'Stealth Rock'];

/**
 * Rows sold before the rule that no Mystery Dungeon table has: the catalog
 * pass's (doc 06 section 3.9). They are Scarlet and Violet TMs, so the rule
 * keeps them where they are (#6499).
 */
const KEPT_BY_THE_RULE: readonly string[] = ['Agility', 'Air Slash', 'Bug Buzz'];

/**
 * Moves the rule admits whose disc waits on @singularity/pmd-contracts: a
 * new disc changes the Trade Post's generated tables
 * (`libs/pmd-shared/pmd-contracts/src/market-items.generated.ts`, from
 * `pnpm run generate:market-items`), which ship from pmd-shared, so the row
 * lands with that regeneration. #6320's check cleared Ice Spinner and Stored
 * Power on 2026-12-13, and they went on sale with theirs. Crash damage on a
 * miss (#6485) cleared Supercell Slam on 2026-12-14, and it went on sale with
 * its own on 2026-12-19. The screen break (#7114) cleared Psychic Fangs on
 * 2026-12-19, and Throat Chop's status, the floor's reach (Expanding Force
 * and Grassy Glide) and the status on a target whose stats rose this turn
 * (Alluring Voice and Burning Jealousy; all #7114) cleared theirs the same
 * day; all six went on sale together with theirs (#7114). None waits now.
 */
const AWAITING_CONTRACTS: readonly string[] = [];

/** The price Sky gives every TM past TM50, which a Scarlet and Violet disc takes. */
const SCARLET_VIOLET_PRICE = 6500;

/** Every move some species in the game's dex learns from a Scarlet and Violet TM. */
async function scarletVioletTmMoves(): Promise<Set<string>> {
    const gen = pmdGenerations.get(9);
    const moves = new Set<string>();
    for (const species of gen.species) {
        const learnable = await gen.learnsets.learnable(species.name);
        for (const [id, sources] of Object.entries(learnable ?? {})) {
            if (!sources.some(source => source.startsWith('9M'))) continue;
            const move = gen.moves.get(id);
            if (move) moves.add(move.name);
        }
    }
    return moves;
}

/** Clauses 1 and 3: the Scarlet and Violet TM moves the engine performs as their rule says. */
async function performableScarletVioletMoves(): Promise<Set<string>> {
    const performable = [...(await scarletVioletTmMoves())].filter(
        move => isMoveImplemented(move) && WITHHELD_MOVE_REASONS[move] === undefined,
    );
    const checks = checkIfReached(performable);
    return new Set(performable.filter(move => checks.get(move) === 'same'));
}

/** The moves of every disc on sale (a retired disc is not). */
function soldTmMoves(): Set<string> {
    return new Set(
        Object.values(ITEM_REGISTRY).flatMap(item =>
            item.category === 'tm' && !item.retired && item.effect.kind === 'teach-move' ? [item.effect.move] : [],
        ),
    );
}

const sorted = (moves: Iterable<string>) => [...moves].sort((a, b) => a.localeCompare(b, 'en'));

test('the Scarlet and Violet rows are exactly the moves the rule admits', async () => {
    const admitted = await performableScarletVioletMoves();
    const rows = new Set(SCARLET_VIOLET_TM_MOVES);
    assert.equal(rows.size, SCARLET_VIOLET_TM_MOVES.length, 'a Scarlet and Violet row is listed twice');
    // Clause 2: every other row on sale is a Mystery Dungeon table's (or kept
    // by the rule), so the rule does not add it again.
    const decided = new Set([...soldTmMoves()].filter(move => !rows.has(move)));
    for (const move of MYSTERY_DUNGEON_LEFT_OUT) decided.add(move);
    for (const move of AWAITING_CONTRACTS) {
        assert.ok(admitted.has(move), `${move} is waiting on its disc but the rule no longer admits it`);
        if (!rows.has(move)) decided.add(move);
    }
    const expected = [...admitted].filter(move => !decided.has(move));
    assert.deepEqual(sorted(SCARLET_VIOLET_TM_MOVES), sorted(expected));
    // The 120 of doc 06 section 3.11, the six its 2026-12-13 checks cleared,
    // Heat Wave, Stored Power and Ice Spinner (#6320), Supercell Slam (#6485)
    // and #7114's six; more only as a held move's check clears.
    assert.ok(rows.size >= 136, `at least the 136 sold since #7114's six; got ${rows.size}`);
});

test('the rule keeps the catalog pass\'s three non-Mystery Dungeon rows and brings Heat Wave back', async () => {
    const admitted = await performableScarletVioletMoves();
    const sold = soldTmMoves();
    for (const move of [...KEPT_BY_THE_RULE, 'Heat Wave']) {
        assert.ok(admitted.has(move), `${move} is no longer a Scarlet and Violet TM the engine performs`);
        assert.ok(sold.has(move), `${move} is not on sale`);
    }
    assert.ok(SCARLET_VIOLET_TM_MOVES.includes('Heat Wave'));
    // Same id as the retired disc, so a saved bag's copy is the item on sale.
    assert.equal(getItemDef('tm_heat_wave')?.retired, undefined);
    assert.equal(getItemDef('tm_heat_wave')?.shopWeight, 1);
});

test('the rule leaves out what a Mystery Dungeon table left out, what the engine cannot do, and what doc 83 holds', async () => {
    const svMoves = await scarletVioletTmMoves();
    const rows = new Set(SCARLET_VIOLET_TM_MOVES);
    for (const move of MYSTERY_DUNGEON_LEFT_OUT) assert.ok(!rows.has(move), move);
    // Scarlet and Violet TMs the engine cannot perform (doc 06 section 3.11).
    for (const move of ['Baton Pass', 'Trick', 'Spikes', 'Toxic Spikes', 'Dragon Cheer']) {
        assert.ok(svMoves.has(move), `${move} is no longer a Scarlet and Violet TM`);
        assert.ok(!rows.has(move), move);
    }
    // Held for doc 83: a check that found a difference, or no check yet
    // (doc 06 section 3.11's Open items).
    const held: Record<string, 'differs'> = {
        Poltergeist: 'differs',
    };
    const checks = checkIfReached(Object.keys(held));
    for (const [move, check] of Object.entries(held)) {
        assert.ok(svMoves.has(move), `${move} is no longer a Scarlet and Violet TM`);
        assert.equal(checks.get(move), check, move);
        assert.ok(!rows.has(move), move);
    }
    // The six whose checks read `same` on 2026-12-13 are sold.
    for (const move of ['Fire Pledge', 'Grass Pledge', 'Water Pledge', 'Flip Turn', 'Temper Flare', 'Tera Blast']) {
        assert.ok(rows.has(move), move);
    }
    // The two #6320's check cleared on 2026-12-13, Supercell Slam, which
    // crash damage on a miss (#6485) cleared on 2026-12-14, and the six
    // #7114 cleared on 2026-12-19 read `same` and are sold since the contract
    // regeneration for their discs.
    const sinceCleared = [
        'Stored Power', 'Ice Spinner', 'Supercell Slam',
        'Psychic Fangs', 'Throat Chop', 'Expanding Force', 'Grassy Glide', 'Alluring Voice', 'Burning Jealousy',
    ];
    const cleared = checkIfReached(sinceCleared);
    for (const move of sinceCleared) {
        assert.equal(cleared.get(move), 'same', move);
        assert.ok(rows.has(move), move);
    }
    // Any still waiting on the regeneration read `same` too
    // (`AWAITING_CONTRACTS`, empty since #7114's six went on sale).
    const waiting = checkIfReached([...AWAITING_CONTRACTS]);
    for (const move of AWAITING_CONTRACTS) assert.equal(waiting.get(move), 'same', move);
});

test('a Scarlet and Violet disc costs 6,500 and takes its tier from the move', () => {
    const gen = pmdGenerations.get(9);
    for (const move of SCARLET_VIOLET_TM_MOVES) {
        const item = getItemDef(tmItemId(move));
        const dex = gen.moves.get(move);
        assert.ok(item && dex, move);
        const tier = dex.category === 'Status' ? 1 : dex.basePower >= 100 ? 3 : 2;
        assert.equal(item.tmTier, tier, `${move}: tier`);
        assert.equal(item.buyPrice, SCARLET_VIOLET_PRICE, `${move}: price`);
        assert.equal(item.shopWeight, 1, `${move}: on the purple Kecleon's roll`);
    }
});
