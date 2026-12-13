import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    canLinkAt,
    canMoveSlot,
    chainBlockAt,
    chainForMove,
    chainGlyph,
    chainFrom,
    joinMoves,
    joinRefusal,
    linkAccuracyScale,
    linkBoxRequiredAt,
    linksAfterAppend,
    moveSlot,
    normalizeMoveLinks,
    reorderParallel,
    storedMovesetAfterStep,
    toggleMoveLink,
} from './move-links';

/**
 * The link model (doc 30 §1.6). Everything here is about the two properties
 * the shape was chosen for: an illegal chain cannot be expressed, and a
 * moveset that moves underneath the flags cannot leave them pointing at
 * nothing.
 */
const MOVES = ['Ember', 'Scratch', 'Growl', 'Smokescreen'];

describe('normalizeMoveLinks', () => {
    it('has one flag per GAP, not one per move', () => {
        expect(normalizeMoveLinks(MOVES)).toHaveLength(MOVES.length - 1);
        expect(normalizeMoveLinks(['Ember'])).toEqual([]);
        expect(normalizeMoveLinks([])).toEqual([]);
    });

    it('trims flags a shrunken moveset no longer has gaps for', () => {
        // The save was written with four moves; the Pokémon has two now.
        expect(normalizeMoveLinks(['Ember', 'Scratch'], [true, true, true])).toEqual([true]);
    });

    it('fills a moveset that grew with unlinked gaps', () => {
        expect(normalizeMoveLinks(MOVES, [true])).toEqual([true, false, false]);
    });

    it('coerces anything that is not exactly true to false', () => {
        const ragged = [1, 'yes', null, undefined] as unknown as boolean[];
        expect(normalizeMoveLinks(MOVES, ragged)).toEqual([false, false, false]);
    });

    it('keeps a chain of the WHOLE moveset: four moves, as in Explorers of Sky', () => {
        // Owner, 2026-12-10: the cap went from 3 to 4, so a full moveset
        // links end to end and none of its three gaps comes off.
        expect(BALANCE.maxLinkedMoves).toBe(4);
        expect(normalizeMoveLinks(MOVES, [true, true, true])).toEqual([true, true, true]);
        expect(chainForMove(MOVES, [true, true, true], 'Ember')).toEqual(MOVES);
    });

    it('cuts a chain longer than the cap, keeping its head', () => {
        // Only a moveset over four (never the player's) can pass the cap:
        // the fourth gap, which would make five, comes off.
        const six = ['a', 'b', 'c', 'd', 'e', 'f'];
        expect(normalizeMoveLinks(six, [true, true, true, true, false])).toEqual([
            true, true, true, false, false,
        ]);
    });

    it('lets a cut chain start a fresh one after the break', () => {
        const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
        // Six straight links: the cap stops the first run at four moves,
        // and the run restarts from there rather than everything after the
        // cut going unlinked forever.
        expect(normalizeMoveLinks(seven, [true, true, true, true, true, true])).toEqual([
            true, true, true, false, true, true,
        ]);
    });
});

describe('chainFrom / chainForMove', () => {
    it('is the slot alone when nothing is linked', () => {
        expect(chainFrom(MOVES, [false, false, false], 0)).toEqual([0]);
        expect(chainForMove(MOVES, [false, false, false], 'Ember')).toEqual(['Ember']);
    });

    it('walks forward through a run of links', () => {
        expect(chainForMove(MOVES, [true, true, false], 'Ember')).toEqual([
            'Ember',
            'Scratch',
            'Growl',
        ]);
    });

    it('fires from the MIDDLE of a chain forward, never backward', () => {
        // EoS does not reach back to a move the player has already passed.
        expect(chainForMove(MOVES, [true, true, false], 'Scratch')).toEqual([
            'Scratch',
            'Growl',
        ]);
    });

    it('never yields more moves than the cap', () => {
        const six = ['a', 'b', 'c', 'd', 'e', 'f'];
        expect(chainFrom(six, [true, true, true, true, true], 0)).toHaveLength(
            BALANCE.maxLinkedMoves,
        );
    });

    it('answers a move the Pokémon does not have with just that move', () => {
        expect(chainForMove(MOVES, [true, true, false], 'Surf')).toEqual(['Surf']);
    });

    it('answers an out-of-range slot with nothing at all', () => {
        expect(chainFrom(MOVES, [], -1)).toEqual([]);
        expect(chainFrom(MOVES, [], 9)).toEqual([]);
    });
});

describe('canLinkAt / toggleMoveLink', () => {
    it('refuses a gap that has no move after it', () => {
        expect(canLinkAt(MOVES, [false, false, false], MOVES.length - 1)).toBe(false);
        expect(canLinkAt(MOVES, [false, false, false], -1)).toBe(false);
    });

    it('refuses a link that would join two runs past the cap', () => {
        // Slots 0-2 are a chain and 3-4 are a chain; joining them is five.
        const five = ['a', 'b', 'c', 'd', 'e'];
        expect(canLinkAt(five, [true, true, false, true], 2)).toBe(false);
        expect(toggleMoveLink(five, [true, true, false, true], 2)).toEqual([true, true, false, true]);
    });

    it('allows a link that lands exactly ON the cap: two pairs make a four-chain', () => {
        expect(canLinkAt(MOVES, [true, false, true], 1)).toBe(true);
        expect(toggleMoveLink(MOVES, [true, false, true], 1)).toEqual([true, true, true]);
    });

    it('always allows turning a link off, even inside a full chain', () => {
        expect(canLinkAt(MOVES, [true, true, false], 0)).toBe(true);
        expect(toggleMoveLink(MOVES, [true, true, false], 0)).toEqual([false, true, false]);
    });

    it('never mutates the array it was handed', () => {
        const links = [false, false, false];
        const next = toggleMoveLink(MOVES, links, 0);
        expect(links).toEqual([false, false, false]);
        expect(next).toEqual([true, false, false]);
    });
});

describe('linkAccuracyScale', () => {
    it('charges nothing for an ordinary single move', () => {
        expect(linkAccuracyScale(1)).toBe(1);
    });

    it('taxes every cast in a chain the same, however long it is', () => {
        expect(linkAccuracyScale(2)).toBe(BALANCE.linkedMoveAccuracyScale);
        expect(linkAccuracyScale(3)).toBe(BALANCE.linkedMoveAccuracyScale);
    });
});

describe('linksAfterAppend', () => {
    it('lands a newly learned move unlinked', () => {
        const before = ['Ember', 'Scratch'];
        const after = [...before, 'Growl'];
        expect(linksAfterAppend(after, normalizeMoveLinks(before, [true]))).toEqual([
            true,
            false,
        ]);
    });
});

describe('linkBoxRequiredAt (the Link Box, owner 2026-09-22)', () => {
    it('charges a box for a link made in a dungeon', () => {
        expect(BALANCE.linkBoxRequiredInDungeon).toBe(true);
        expect(linkBoxRequiredAt('dungeon')).toBe(true);
    });

    it('never charges one at a hub counter — Sky parity', () => {
        // The relearner station arranges nothing: it swaps a move in place and
        // PRESERVES the flags around the slot. If a counter ever grows a Link
        // Moves page, this flag is what decides whether it costs, and it
        // shipping false is the documented default.
        expect(BALANCE.linkBoxRequiredAtCounter).toBe(false);
        expect(linkBoxRequiredAt('counter')).toBe(false);
    });

    it('reads the flags rather than hard-coding the answer', () => {
        // `as const` is a compile-time assertion, not `Object.freeze`, so the
        // flags really are writable — and restored in a `finally` for the
        // reason `item-registry.spec.ts` spells out: `isolate: false` shares
        // this module object with every spec in the worker.
        const flags = BALANCE as unknown as {
            linkBoxRequiredInDungeon: boolean;
            linkBoxRequiredAtCounter: boolean;
        };
        const dungeon = flags.linkBoxRequiredInDungeon;
        const counter = flags.linkBoxRequiredAtCounter;
        try {
            flags.linkBoxRequiredInDungeon = false;
            flags.linkBoxRequiredAtCounter = true;
            expect(linkBoxRequiredAt('dungeon')).toBe(false);
            expect(linkBoxRequiredAt('counter')).toBe(true);
        } finally {
            flags.linkBoxRequiredInDungeon = dungeon;
            flags.linkBoxRequiredAtCounter = counter;
        }
    });
});

describe('moveSlot (reordering, owner 2026-12-04)', () => {
    const PP = [25, 35, 40, 20];

    it('swaps two unlinked neighbors, PP travelling with each move', () => {
        const moved = moveSlot(MOVES, [false, false, false], PP, 2, -1);
        expect(moved?.moves).toEqual(['Ember', 'Growl', 'Scratch', 'Smokescreen']);
        expect(moved?.pp).toEqual([25, 40, 35, 20]);
        expect(moved?.links).toEqual([false, false, false]);
        expect(moved?.to).toBe(1);
        expect(moved?.order).toEqual([0, 2, 1, 3]);
    });

    it('moves down as well as up', () => {
        const moved = moveSlot(MOVES, [], PP, 0, 1);
        expect(moved?.moves).toEqual(['Scratch', 'Ember', 'Growl', 'Smokescreen']);
        expect(moved?.pp).toEqual([35, 25, 40, 20]);
        expect(moved?.to).toBe(1);
    });

    it('refuses a step off either end of the list', () => {
        expect(moveSlot(MOVES, [], PP, 0, -1)).toBeNull();
        expect(moveSlot(MOVES, [], PP, 3, 1)).toBeNull();
        expect(moveSlot(MOVES, [], PP, -1, 1)).toBeNull();
        expect(moveSlot(MOVES, [], PP, 4, -1)).toBeNull();
        expect(moveSlot([], [], undefined, 0, 1)).toBeNull();
        expect(moveSlot(['Ember'], [], undefined, 0, 1)).toBeNull();
    });

    it('carries a whole chain when any move of it is moved', () => {
        // Scratch + Growl are linked; asking to move EITHER of them up moves
        // both, and the link comes along.
        const links = [false, true, false];
        for (const from of [1, 2]) {
            const moved = moveSlot(MOVES, links, PP, from, -1);
            expect(moved?.moves).toEqual(['Scratch', 'Growl', 'Ember', 'Smokescreen']);
            expect(moved?.links).toEqual([true, false, false]);
            expect(moved?.pp).toEqual([35, 40, 25, 20]);
            expect(moved?.to).toBe(from - 1);
        }
    });

    it('jumps a single move over a whole chain in one step', () => {
        // Ember steps down past the Scratch + Growl chain, not into it.
        const moved = moveSlot(MOVES, [false, true, false], PP, 0, 1);
        expect(moved?.moves).toEqual(['Scratch', 'Growl', 'Ember', 'Smokescreen']);
        expect(moved?.links).toEqual([true, false, false]);
        expect(moved?.to).toBe(2);
        // And back up over it from below.
        const back = moveSlot(MOVES, [true, true, false], PP, 3, -1);
        expect(back?.moves).toEqual(['Smokescreen', 'Ember', 'Scratch', 'Growl']);
        expect(back?.links).toEqual([false, true, true]);
        expect(back?.pp).toEqual([20, 25, 35, 40]);
        expect(back?.to).toBe(0);
    });

    it('swaps two chains whole, keeping both links', () => {
        const moved = moveSlot(MOVES, [true, false, true], PP, 2, -1);
        expect(moved?.moves).toEqual(['Growl', 'Smokescreen', 'Ember', 'Scratch']);
        expect(moved?.links).toEqual([true, false, true]);
        expect(moved?.pp).toEqual([40, 20, 25, 35]);
        expect(moved?.to).toBe(0);
    });

    it('never breaks or makes a link: every chain keeps its members in order', () => {
        const chainsOf = (moves: readonly string[], links: readonly boolean[]) => {
            const chains: string[] = [];
            let current = moves[0] ?? '';
            for (let i = 1; i < moves.length; i++) {
                if (links[i - 1]) current += `+${moves[i]}`;
                else {
                    chains.push(current);
                    current = moves[i];
                }
            }
            chains.push(current);
            return chains.sort();
        };
        const all: boolean[][] = [];
        for (let mask = 0; mask < 8; mask++) all.push([0, 1, 2].map(bit => (mask & (1 << bit)) !== 0));
        for (const links of all) {
            const legal = normalizeMoveLinks(MOVES, links);
            for (let from = 0; from < MOVES.length; from++) {
                for (const step of [-1, 1] as const) {
                    const moved = moveSlot(MOVES, legal, PP, from, step);
                    expect(moved !== null).toBe(canMoveSlot(MOVES, legal, from, step));
                    if (!moved) continue;
                    expect(chainsOf(moved.moves, moved.links)).toEqual(chainsOf(MOVES, legal));
                    expect(moved.moves[moved.to]).toBe(MOVES[from]);
                    // PP stays with its move, whatever moved.
                    moved.moves.forEach((name, i) => expect(moved.pp?.[i]).toBe(PP[MOVES.indexOf(name)]));
                }
            }
        }
    });

    it('cannot step a chain that already touches the end it is moving towards', () => {
        // Growl is the middle of a chain that starts at the top: no room above.
        expect(canMoveSlot(MOVES, [true, true, false], 1, -1)).toBe(false);
        expect(moveSlot(MOVES, [true, true, false], PP, 1, -1)).toBeNull();
        expect(canMoveSlot(MOVES, [true, true, false], 1, 1)).toBe(true);
    });

    it('reads the chain the cap left, not the raw flags', () => {
        // Five raw links over the cap of four: the last gap is cut, so
        // 'e' is its own move and can step up past the chain.
        const five = ['a', 'b', 'c', 'd', 'e'];
        const moved = moveSlot(five, [true, true, true, true], undefined, 4, -1);
        expect(moved?.moves).toEqual(['e', 'a', 'b', 'c', 'd']);
        expect(moved?.links).toEqual([false, true, true, true]);
    });

    it('leaves PP absent when none was given, and never mutates its inputs', () => {
        const moves = [...MOVES];
        const links = [true, false, false];
        const pp = [...PP];
        const moved = moveSlot(moves, links, undefined, 3, -1);
        expect(moved?.pp).toBeUndefined();
        moveSlot(moves, links, pp, 3, -1);
        expect(moves).toEqual(MOVES);
        expect(links).toEqual([true, false, false]);
        expect(pp).toEqual(PP);
    });

    it('reorders any other parallel data (the ally switches, a flag per move) by `order`', () => {
        const flags = [true, false, false, true];
        const moved = moveSlot(MOVES, [], PP, 3, -1);
        expect(reorderParallel(flags, moved?.order ?? [])).toEqual([true, false, true, false]);
        expect(reorderParallel(MOVES, moved?.order ?? [])).toEqual(moved?.moves);
    });
});

describe('chainBlockAt', () => {
    it('reads both ways from any slot of a chain', () => {
        expect(chainBlockAt(MOVES, [false, true, true], 2)).toEqual({ start: 1, end: 3 });
        expect(chainBlockAt(MOVES, [false, true, true], 0)).toEqual({ start: 0, end: 0 });
    });
});

/**
 * Linking ANY two moves (Discord feedback 2026-12-04: "if u got a move u
 * wanna link on slot 1 and 4 youre cooked?"; owner 2026-12-10). A link is
 * still one gap between neighbors, so the second move's chain is brought to
 * sit under the first move's chain, and exactly one gap turns on.
 */
describe('joinMoves (link any two moves)', () => {
    const PP = [25, 35, 40, 20];
    const NONE = [false, false, false];

    it('links slot 1 with slot 4 by moving slot 4 up under slot 1', () => {
        const joined = joinMoves(MOVES, NONE, PP, 0, 3);
        expect(joined?.moves).toEqual(['Ember', 'Smokescreen', 'Scratch', 'Growl']);
        expect(joined?.links).toEqual([true, false, false]);
        expect(joined?.pp).toEqual([25, 20, 35, 40]);
        expect(joined?.order).toEqual([0, 3, 1, 2]);
        expect(joined).toMatchObject({ to: 1, firstAt: 0, gap: 0, reordered: true });
        expect(chainForMove(joined!.moves, joined!.links, 'Ember')).toEqual(['Ember', 'Smokescreen']);
    });

    it('fires in the order picked: slot 4 then slot 1 brings slot 1 down under slot 4', () => {
        const joined = joinMoves(MOVES, NONE, PP, 3, 0);
        expect(joined?.moves).toEqual(['Scratch', 'Growl', 'Smokescreen', 'Ember']);
        expect(joined?.links).toEqual([false, false, true]);
        expect(joined?.pp).toEqual([35, 40, 20, 25]);
        expect(joined).toMatchObject({ to: 3, firstAt: 2, gap: 2, reordered: true });
        expect(chainForMove(joined!.moves, joined!.links, 'Smokescreen')).toEqual(['Smokescreen', 'Ember']);
    });

    it('moves nothing when the two are already neighbors', () => {
        const joined = joinMoves(MOVES, NONE, PP, 1, 2);
        expect(joined?.moves).toEqual(MOVES);
        expect(joined?.links).toEqual([false, true, false]);
        expect(joined?.pp).toEqual(PP);
        expect(joined).toMatchObject({ to: 2, firstAt: 1, gap: 1, reordered: false });
    });

    it('brings the partner chain whole, from its head, and breaks no link', () => {
        // Growl + Smokescreen are linked; Ember picks Smokescreen.
        const joined = joinMoves(MOVES, [false, false, true], PP, 0, 3);
        expect(joined?.moves).toEqual(['Ember', 'Growl', 'Smokescreen', 'Scratch']);
        expect(joined?.links).toEqual([true, true, false]);
        expect(joined?.to).toBe(2);
    });

    it('extends a chain from its foot, with a move from above it', () => {
        // Scratch + Growl are linked; Growl (the foot) picks Ember (above).
        const joined = joinMoves(MOVES, [false, true, false], PP, 2, 0);
        expect(joined?.moves).toEqual(['Scratch', 'Growl', 'Ember', 'Smokescreen']);
        expect(joined?.links).toEqual([true, true, false]);
        expect(chainForMove(joined!.moves, joined!.links, 'Scratch')).toEqual(['Scratch', 'Growl', 'Ember']);
    });

    it('builds a four-move chain from scattered picks, one link a pick: three links in all', () => {
        // Smokescreen, then Ember, then Growl, then Scratch: none of them
        // neighbors when picked. Each join turns exactly ONE gap on, which is
        // what a Link Box pays for, so the full chain costs length - 1 = 3.
        let moves: string[] = [...MOVES];
        let links: boolean[] = [...NONE];
        let pp: number[] = [...PP];
        const pick = (first: string, second: string) => {
            const before = links.filter(Boolean).length;
            const joined = joinMoves(moves, links, pp, moves.indexOf(first), moves.indexOf(second))!;
            expect(joined, `${first} + ${second}`).not.toBeNull();
            expect(joined.links.filter(Boolean).length).toBe(before + 1);
            ({ moves, links } = joined);
            pp = joined.pp!;
        };
        pick('Smokescreen', 'Ember');
        pick('Ember', 'Growl');
        pick('Growl', 'Scratch');
        expect(moves).toEqual(['Smokescreen', 'Ember', 'Growl', 'Scratch']);
        expect(links).toEqual([true, true, true]);
        expect(links.filter(Boolean)).toHaveLength(BALANCE.maxLinkedMoves - 1);
        expect(chainForMove(moves, links, 'Smokescreen')).toEqual(moves);
        // PP travelled with every move through all three joins.
        expect(pp).toEqual(moves.map(name => PP[MOVES.indexOf(name)]));
    });

    it('refuses a pair it cannot join, and says why', () => {
        expect(joinRefusal(MOVES, NONE, 1, 1)).toBe('same');
        expect(joinRefusal(MOVES, [true, true, false], 0, 2)).toBe('same-chain');
        expect(joinRefusal(MOVES, NONE, 0, 4)).toBe('out-of-range');
        expect(joinRefusal(MOVES, NONE, -1, 0)).toBe('out-of-range');
        const five = ['a', 'b', 'c', 'd', 'e'];
        // A three-chain and a two-chain would make five, past the cap.
        expect(joinRefusal(five, [true, true, false, true], 2, 3)).toBe('too-long');
        expect(joinMoves(five, [true, true, false, true], undefined, 2, 3)).toBeNull();
        expect(joinRefusal(MOVES, NONE, 0, 3)).toBeNull();
    });

    it('agrees with joinRefusal on every pair, and only ever adds one link', () => {
        for (let mask = 0; mask < 8; mask++) {
            const links = [0, 1, 2].map(bit => (mask & (1 << bit)) !== 0);
            for (let first = 0; first < 4; first++) {
                for (let second = 0; second < 4; second++) {
                    const joined = joinMoves(MOVES, links, PP, first, second);
                    expect(joined !== null).toBe(joinRefusal(MOVES, links, first, second) === null);
                    if (!joined) continue;
                    expect(joined.links.filter(Boolean).length).toBe(links.filter(Boolean).length + 1);
                    expect(joined.moves[joined.firstAt]).toBe(MOVES[first]);
                    expect(joined.moves[joined.to]).toBe(MOVES[second]);
                    expect(chainForMove(joined.moves, joined.links, MOVES[first])).toContain(MOVES[second]);
                    joined.moves.forEach((name, i) => expect(joined.pp?.[i]).toBe(PP[MOVES.indexOf(name)]));
                }
            }
        }
    });

    it('never mutates what it is given', () => {
        const moves = [...MOVES];
        const links = [...NONE];
        const pp = [...PP];
        joinMoves(moves, links, pp, 0, 3);
        expect(moves).toEqual(MOVES);
        expect(links).toEqual(NONE);
        expect(pp).toEqual(PP);
    });
});

describe('storedMovesetAfterStep (the team desk, owner 2026-12-04)', () => {
    const maxPpOf = (move: string) => ({ Ember: 25, Scratch: 35, Growl: 40, Smokescreen: 20 })[move] ?? 10;

    it('reorders moves, links and PP together', () => {
        const patch = storedMovesetAfterStep(
            { moves: MOVES, pp: [1, 2, 3, 4], moveLinks: [false, false, true] },
            0,
            1,
            maxPpOf,
        );
        expect(patch).toEqual({
            moves: ['Scratch', 'Ember', 'Growl', 'Smokescreen'],
            moveLinks: [false, false, true],
            pp: [2, 1, 3, 4],
        });
    });

    it('leaves PP absent for a rested Pokémon, and no links as no links', () => {
        const patch = storedMovesetAfterStep({ moves: MOVES }, 3, -1, maxPpOf);
        expect(patch).toEqual({
            moves: ['Ember', 'Scratch', 'Smokescreen', 'Growl'],
            moveLinks: [false, false, false],
        });
    });

    it('fills a short PP array with each missing move\'s full PP before it moves', () => {
        // Slot 3 (Smokescreen) has no saved PP: it is rested, so 20, wherever it lands.
        const patch = storedMovesetAfterStep({ moves: MOVES, pp: [5, 6, 7] }, 3, -1, maxPpOf);
        expect(patch?.pp).toEqual([5, 6, 20, 7]);
    });

    it('refuses a step off the end', () => {
        expect(storedMovesetAfterStep({ moves: MOVES }, 0, -1, maxPpOf)).toBeNull();
    });
});

describe('chainGlyph', () => {
    it('draws the top, middle and foot of a chain, and nothing outside one', () => {
        const links = [false, true, true];
        expect([0, 1, 2, 3].map(i => chainGlyph(links, i))).toEqual(['', '┌', '├', '└']);
    });
});
