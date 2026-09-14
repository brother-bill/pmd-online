import { describe, expect, it } from 'vitest';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../config/furniture-registry';
import type { InteractVerb } from '../../config/furniture-registry';
import {
    HOME_INTERACT,
    VISITOR_REFUSAL_KEY,
    interactCells,
    resolveHomeInteract,
    seatCell,
} from './home-interact';
import { EXTERIOR_ID } from './placement';
import type { PlacedItem, RoomLayout } from './placement';

/**
 * The walk-up verbs (design doc 31 §2.3, ticket D2).
 *
 * Two things are being pinned here, and they fail differently:
 *
 *  - The DISPATCH. `interact` has been declared on rows since doc 22 and
 *    handled nowhere; the failure mode of getting this wrong is a key that
 *    does nothing, which no runtime check has ever caught.
 *  - MP-1. A visitor may look and never write (doc 22 §6). The failure mode
 *    there is worse than a dead key: it is a guest advancing somebody else's
 *    day or opening their storage, so every verb states its side and this
 *    spec walks all of them rather than the two that are interesting.
 */

let counter = 0;
function at(furnitureId: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0): PlacedItem {
    const def = getFurnitureDef(furnitureId)!;
    return {
        instanceId: `${furnitureId}-${++counter}`,
        furnitureId,
        x,
        y,
        rot,
        layer: def.layer,
    };
}

function room(placed: PlacedItem[], id = 'room-0'): RoomLayout {
    return { id, w: 8, h: 6, placed };
}

const OWNER = { readOnly: false };
const VISITOR = { readOnly: true };

describe('HOME_INTERACT — the verb table', () => {
    it('names every verb the registry can declare, and nothing else', () => {
        const declared = new Set(
            Object.values(FURNITURE_REGISTRY)
                .map(def => def.interact)
                .filter((verb): verb is InteractVerb => !!verb),
        );
        for (const verb of declared) {
            expect(HOME_INTERACT[verb], `${verb} has no entry`).toBeDefined();
        }
        // Every entry is reachable from at least one row: a verb no piece
        // offers is a handler nobody can ever run.
        for (const [key, spec] of Object.entries(HOME_INTERACT)) {
            expect(spec.verb).toBe(key);
            expect(declared.has(key as InteractVerb), `no row offers "${key}"`).toBe(true);
        }
    });

    it('keys every verb name as a full story literal (the validator scans those)', () => {
        for (const spec of Object.values(HOME_INTERACT)) {
            expect(spec.nameKey).toMatch(/^story\.home\.interact\.verb\.[a-z]+$/);
        }
    });

    it('lets a visitor look and never write (MP-1)', () => {
        expect(HOME_INTERACT.sit.visitor).toBe(true);
        expect(HOME_INTERACT.read.visitor).toBe(true);
        expect(HOME_INTERACT.sleep.visitor).toBe(false);
        expect(HOME_INTERACT.chest.visitor).toBe(false);
        expect(HOME_INTERACT.water.visitor).toBe(false);
    });
});

describe('resolveHomeInteract — which piece the key is aimed at', () => {
    it('takes the piece under the cursor first', () => {
        const chair = at('stump_chair_indoors', 3, 3);
        const found = resolveHomeInteract(room([chair]), { x: 3, y: 3 }, OWNER);
        expect(found?.kind).toBe('verb');
        expect(found!.target.item.instanceId).toBe(chair.instanceId);
        expect(found!.target.verb.verb).toBe('sit');
        expect(found!.target.adjacent).toBe(false);
    });

    it('reaches a piece on the next tile over, and says it was adjacent', () => {
        const chair = at('stump_chair_indoors', 3, 3);
        const found = resolveHomeInteract(room([chair]), { x: 3, y: 4 }, OWNER);
        expect(found?.target.item.instanceId).toBe(chair.instanceId);
        expect(found?.target.adjacent).toBe(true);
    });

    it('reaches any cell of a multi-cell piece, not just its anchor', () => {
        const bed = at('bed', 2, 1); // 2×3 from (2,1)
        for (const cell of [
            { x: 2, y: 1 },
            { x: 3, y: 3 },
            { x: 2, y: 3 },
        ]) {
            expect(resolveHomeInteract(room([bed]), cell, OWNER)?.target.verb.verb).toBe('sleep');
        }
    });

    it('does not reach diagonally — "next to" means what the door path means', () => {
        const chair = at('stump_chair_indoors', 3, 3);
        expect(resolveHomeInteract(room([chair]), { x: 4, y: 4 }, OWNER)).toBeUndefined();
    });

    it('is undefined with nothing in reach, so the scene keeps its own key', () => {
        // This is the signal that lets E still mean "leave the house".
        expect(resolveHomeInteract(room([]), { x: 1, y: 1 }, OWNER)).toBeUndefined();
        expect(
            resolveHomeInteract(room([at('table', 0, 0)]), { x: 6, y: 5 }, OWNER),
        ).toBeUndefined();
    });

    it('ignores furniture with no verb at all', () => {
        // A table is furniture you walk up to and cannot do anything with.
        expect(getFurnitureDef('table')!.interact).toBeUndefined();
        expect(resolveHomeInteract(room([at('table', 3, 3)]), { x: 3, y: 3 }, OWNER))
            .toBeUndefined();
    });

    it('resolves the same way whichever order the pieces were placed in', () => {
        const chair = at('stump_chair_indoors', 3, 2);
        const chest = at('chest', 3, 4);
        const forward = resolveHomeInteract(room([chair, chest]), { x: 3, y: 3 }, OWNER);
        const reversed = resolveHomeInteract(room([chest, chair]), { x: 3, y: 3 }, OWNER);
        // Up is probed before down (`interactCells`), so the chair wins both
        // times. Which piece answers a press may never depend on which one
        // the player happened to buy first.
        expect(forward!.target.item.furnitureId).toBe('stump_chair_indoors');
        expect(reversed!.target.item.furnitureId).toBe('stump_chair_indoors');
    });

    it('probes the cursor cell, then up, down, left, right', () => {
        expect(interactCells({ x: 2, y: 2 })).toEqual([
            { x: 2, y: 2 },
            { x: 2, y: 1 },
            { x: 2, y: 3 },
            { x: 1, y: 2 },
            { x: 3, y: 2 },
        ]);
    });
});

describe('resolveHomeInteract — the visitor rules (MP-1)', () => {
    it('lets a visitor sit in somebody elses chair', () => {
        const found = resolveHomeInteract(
            room([at('stump_chair_indoors', 3, 3)]),
            { x: 3, y: 3 },
            VISITOR,
        );
        expect(found?.kind).toBe('verb');
    });

    it('lets a visitor read the notice board', () => {
        const found = resolveHomeInteract(
            room([at('mission_board', 1, 1)], EXTERIOR_ID),
            { x: 1, y: 1 },
            VISITOR,
        );
        expect(found?.kind).toBe('verb');
        expect(found!.target.verb.verb).toBe('read');
    });

    it('refuses sleep, storage and watering OUT LOUD rather than silently', () => {
        const cases: [string, InteractVerb][] = [
            ['bed', 'sleep'],
            ['chest', 'chest'],
            ['flowers_town_1', 'water'],
        ];
        for (const [id, verb] of cases) {
            const found = resolveHomeInteract(room([at(id, 2, 2)]), { x: 2, y: 2 }, VISITOR);
            expect(found?.kind, id).toBe('refused');
            expect(found!.target.verb.verb, id).toBe(verb);
            // A refusal carries the line to SAY — never prose, never silence
            // (doc 22 §10 / WCAG 4.1.3).
            expect(found?.kind === 'refused' ? found.lineKey : null).toBe(VISITOR_REFUSAL_KEY);
        }
    });
});

describe('seatCell — where a sitter actually lands', () => {
    it('is the seats own cell for a one-cell chair', () => {
        expect(seatCell(resolveHomeInteract(
            room([at('stump_chair_indoors', 4, 2)]),
            { x: 4, y: 2 },
            OWNER,
        )!.target)).toEqual({ x: 4, y: 2 });
    });

    it('is the FRONT row of a multi-cell piece, never its back row', () => {
        // You sit on the near edge of a two-row piece; sitting on its back
        // row would put the leader behind their own furniture. A bed is the
        // deepest seatable thing in the catalogue (2×3), so it is the one
        // that shows the difference.
        const bed = resolveHomeInteract(room([at('bed', 2, 1)]), { x: 2, y: 1 }, OWNER)!.target;
        expect(seatCell(bed)).toEqual({ x: 3, y: 3 });
    });

    it('stays inside a rotated piece', () => {
        // rot 1 swaps the axes: the same bed is 3 wide and 2 deep.
        const bed = resolveHomeInteract(room([at('bed', 2, 1, 1)]), { x: 2, y: 1 }, OWNER)!.target;
        expect(seatCell(bed)).toEqual({ x: 3, y: 2 });
    });
});
