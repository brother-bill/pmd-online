import { describe, expect, it } from 'vitest';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { InteractVerb } from '../../../shared/config/furniture-registry';
import {
    HOME_INTERACT,
    VISITOR_REFUSAL_KEY,
    homeCraftingOpening,
    homeTableOpening,
    interactCells,
    interactVerbOf,
    resolveHomeInteract,
    seatCell,
    stationsOnPlot,
    visitorRefusal,
} from './home-interact';
import { CAMP_PICKUP_KEYS } from '../../../shared/config/camp/camp-pickups.config';
import { CRAFT_STATIONS } from '../../../shared/config/craft-recipes.config';
import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import { YARD_GAME_IDS } from '../../../shared/lib/minigames/yard-games';
import { MAX_ID_CHARS, parseTableHello } from '../../multiplayer/lib/parse';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';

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
                .map(def => interactVerbOf(def))
                .filter((verb): verb is InteractVerb => !!verb),
        );
        for (const verb of declared) {
            expect(HOME_INTERACT[verb], `${verb} has no entry`).toBeDefined();
        }
        // Every entry is reachable from at least one row: a verb no piece
        // offers is a handler nobody can ever run. The one exception is
        // `pickup`, which the camp's walk-up anchors reach instead (#3303
        // step 6), and which no row may offer.
        for (const [key, spec] of Object.entries(HOME_INTERACT)) {
            expect(spec.verb).toBe(key);
            if (key === 'pickup') {
                expect(declared.has(key), 'a row offers "pickup"').toBe(false);
                continue;
            }
            expect(declared.has(key as InteractVerb), `no row offers "${key}"`).toBe(true);
        }
    });

    it('keys every verb name as a full story literal (the validator scans those)', () => {
        for (const spec of Object.values(HOME_INTERACT)) {
            // `play` alone says the piece's own name ("Chess Table") — the
            // yard's prompt over the same table — and so carries no key.
            if (spec.verb === 'play') {
                expect(spec.nameKey).toBeNull();
                continue;
            }
            // The garden's own verbs (v2's `pull`) are named in the garden's keys.
            expect(spec.nameKey).toMatch(/^story\.home\.(interact|garden)\.verb\.[a-z]+$/);
        }
    });

    it('lets a visitor look and never write (MP-1)', () => {
        expect(HOME_INTERACT.sit.visitor).toBe(true);
        expect(HOME_INTERACT.read.visitor).toBe(true);
        expect(HOME_INTERACT.sleep.visitor).toBe(false);
        expect(HOME_INTERACT.chest.visitor).toBe(false);
        expect(HOME_INTERACT.water.visitor).toBe(false);
        // The table pays whoever sat down, out of their own save.
        expect(HOME_INTERACT.play.visitor).toBe(true);
        // A station spends and delivers into the crafter's own save (doc 53 §6).
        expect(HOME_INTERACT.craft.visitor).toBe(true);
        // A pickup stamps the OWNER's camp (#3303 step 6).
        expect(HOME_INTERACT.pickup.visitor).toBe(false);
        // Pulling weeds clears a cell of the OWNER's garden (v2).
        expect(HOME_INTERACT.pull.visitor).toBe(false);
        // The Kangaskhan Rock is the owner's storage, like the chest.
        expect(HOME_INTERACT.storage.visitor).toBe(false);
        // A rung bell is a sound and a sway on the presser's own screen.
        expect(HOME_INTERACT.ring.visitor).toBe(true);
    });

    it('names the rock\'s storage as the chest\'s, and the bell stand\'s verb as Ring', () => {
        expect(HOME_INTERACT.storage.nameKey).toBe(HOME_INTERACT.chest.nameKey);
        expect(HOME_INTERACT.ring.nameKey).toBe('story.home.interact.verb.ring');
    });

    it('carries the pickup row the camp anchors prompt with (#3303 step 6)', () => {
        expect(HOME_INTERACT.pickup).toEqual({
            verb: 'pickup',
            nameKey: 'story.home.interact.verb.pickup',
            visitor: false,
        });
        // The config's copy of the prompt key is the same literal.
        expect(HOME_INTERACT.pickup.nameKey).toBe(CAMP_PICKUP_KEYS.verb);
    });

    it('refuses a visitor out loud on a verb with no piece behind it, and only a visitor', () => {
        expect(visitorRefusal('pickup', true)).toBe(VISITOR_REFUSAL_KEY);
        expect(visitorRefusal('pickup', false)).toBeUndefined();
        // The same rule `resolveHomeInteract` applies to a piece.
        for (const spec of Object.values(HOME_INTERACT)) {
            expect(visitorRefusal(spec.verb, true), spec.verb).toBe(spec.visitor ? undefined : VISITOR_REFUSAL_KEY);
            expect(visitorRefusal(spec.verb, false), spec.verb).toBeUndefined();
        }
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

    it('rings the Chimecho Bell Stand for anyone, and opens the Kangaskhan Rock for the owner only', () => {
        const bell = at('chimecho_bell_stand', 2, 2);
        const rock = at('kangaskhan_rock', 5, 2);
        expect(resolveHomeInteract(room([bell]), { x: 2, y: 2 }, OWNER)).toMatchObject({ kind: 'verb', target: { verb: { verb: 'ring' } } });
        expect(resolveHomeInteract(room([bell]), { x: 2, y: 2 }, VISITOR)).toMatchObject({ kind: 'verb', target: { verb: { verb: 'ring' } } });
        expect(resolveHomeInteract(room([rock]), { x: 5, y: 2 }, OWNER)).toMatchObject({ kind: 'verb', target: { verb: { verb: 'storage' } } });
        expect(resolveHomeInteract(room([rock]), { x: 5, y: 2 }, VISITOR)).toMatchObject({
            kind: 'refused', lineKey: VISITOR_REFUSAL_KEY, target: { verb: { verb: 'storage' } },
        });
    });

    it('reads the Expedition Map and the post box for a visitor too', () => {
        for (const id of ['expedition_map_wall', 'pelipper_post_box']) {
            const piece = at(id, 3, 3);
            expect(resolveHomeInteract(room([piece]), { x: 3, y: 3 }, VISITOR), id)
                .toMatchObject({ kind: 'verb', target: { verb: { verb: 'read' } } });
        }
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

    it('lands on a cell a piece off the grid covers, under its front middle (doc 73 H1)', () => {
        // A 2×3 bed half a tile right and a quarter down covers columns 2..4
        // and rows 1..4; the middle of its front edge is x 3.5, y 4.25.
        const placed = { ...at('bed', 2.5, 1.25), y: 1.25 };
        const r = room([placed]);
        // The probe finds it on every cell it overlaps, the partial ones too.
        expect(resolveHomeInteract(r, { x: 2, y: 1 }, OWNER)?.target.item).toBe(placed);
        expect(resolveHomeInteract(r, { x: 4, y: 4 }, OWNER)?.target.item).toBe(placed);
        expect(seatCell(resolveHomeInteract(r, { x: 2, y: 1 }, OWNER)!.target)).toEqual({ x: 3, y: 4 });
    });
});

/**
 * The Play Yard prize tables (doc 26 §5, #474): sold for tickets with the
 * blurb "Opens the same lobby the yard's does", and until this spec, read by
 * nothing — `table:` had no reader and the rows declared no `interact`.
 */
describe('home game tables — the `table:` hook', () => {
    const PRIZE_TABLES = [
        ['chess_table', 'chess'],
        ['card_table', 'concentration'],
        ['gummi_table', 'gummi-drop'],
    ] as const;

    it('every table row names a game the yard actually plays', () => {
        const tables = Object.values(FURNITURE_REGISTRY).filter(def => def.table);
        expect(tables.map(def => def.id).sort()).toEqual(
            PRIZE_TABLES.map(([id]) => id).slice().sort(),
        );
        for (const def of tables) {
            expect(YARD_GAME_IDS, def.id).toContain(def.table);
            // The game IS the verb — a row spelling both could disagree.
            expect(def.interact, def.id).toBeUndefined();
            expect(interactVerbOf(def), def.id).toBe('play');
        }
    });

    for (const [furnitureId, gameId] of PRIZE_TABLES) {
        it(`${furnitureId} opens the ${gameId} lobby, from any side of it`, () => {
            const table = at(furnitureId, 3, 2); // 2×1 from (3,2)
            expect(getFurnitureDef(furnitureId)!.footprint).toEqual({ w: 2, h: 1 });
            for (const cell of [
                { x: 3, y: 2 },
                { x: 4, y: 2 },
                { x: 4, y: 3 }, // the tile in front: adjacent, like a chair
            ]) {
                const found = resolveHomeInteract(room([table]), cell, OWNER);
                expect(found?.kind, `${furnitureId} at ${cell.x},${cell.y}`).toBe('verb');
                expect(found!.target.verb.verb).toBe('play');
                expect(homeTableOpening(found!.target.def, found!.target.item, 'owner-peer')).toEqual({
                    gameId,
                    tableId: `home:owner-peer:${table.instanceId}`,
                });
            }
        });
    }

    it('lets a visitor sit down at the host\'s table — the same table id', () => {
        const table = at('chess_table', 1, 1);
        const owner = resolveHomeInteract(room([table]), { x: 1, y: 1 }, OWNER)!;
        const visitor = resolveHomeInteract(room([table]), { x: 1, y: 1 }, VISITOR)!;
        expect(visitor.kind).toBe('verb');
        // At home `plotKey` is our own peer id; on a live visit it is the
        // owner's. Both sides land on one id, which is what seats them at
        // one board.
        expect(homeTableOpening(visitor.target.def, visitor.target.item, 'owner-peer')).toEqual(
            homeTableOpening(owner.target.def, owner.target.item, 'owner-peer'),
        );
    });

    it('keeps two tables in one house, and one table in two houses, apart', () => {
        const [a, b] = [at('chess_table', 0, 0), at('chess_table', 4, 0)];
        const def = getFurnitureDef('chess_table')!;
        const ids = new Set([
            homeTableOpening(def, a, 'house-1')!.tableId,
            homeTableOpening(def, b, 'house-1')!.tableId,
            homeTableOpening(def, a, 'house-2')!.tableId,
        ]);
        expect(ids.size).toBe(3);
    });

    it('never builds a table id the wire parser would drop', () => {
        const def = getFurnitureDef('gummi_table')!;
        const item = at('gummi_table', 0, 0);
        const longKey = `async:${'u'.repeat(80)}`;
        const { tableId } = homeTableOpening(def, item, longKey)!;
        expect(tableId.length).toBeLessThanOrEqual(MAX_ID_CHARS);
        const hello = { tableId, gameId: 'gummi-drop', hostId: 'owner-peer', seq: 0 };
        expect(parseTableHello(hello)).toEqual(hello);
        // Folded, but still this house and this piece: stable, and distinct.
        expect(homeTableOpening(def, item, longKey)!.tableId).toBe(tableId);
        expect(homeTableOpening(def, item, `${longKey}x`)!.tableId).not.toBe(tableId);
        expect(tableId.endsWith(`:${item.instanceId}`)).toBe(true);
    });

    it('leaves ordinary furniture as it was', () => {
        // A plain table is still scenery, a chair still sits, a bed still sleeps.
        expect(resolveHomeInteract(room([at('table', 0, 0)]), { x: 0, y: 0 }, OWNER)).toBeUndefined();
        expect(homeTableOpening(getFurnitureDef('table')!, at('table', 0, 0), 'owner-peer')).toBeUndefined();
        expect(
            resolveHomeInteract(room([at('stump_chair_indoors', 3, 3)]), { x: 3, y: 3 }, OWNER)?.target.verb.verb,
        ).toBe('sit');
        expect(resolveHomeInteract(room([at('bed', 2, 1)]), { x: 2, y: 1 }, OWNER)?.target.verb.verb).toBe('sleep');
        for (const def of Object.values(FURNITURE_REGISTRY)) {
            if (!def.table && !def.station) expect(interactVerbOf(def), def.id).toBe(def.interact);
        }
    });
});

/**
 * Crafting stations (doc 53 §4): a `station` row is a `craft` verb the way a
 * `table` row is a `play` one, and the dialog it opens tabs every station on
 * the whole plot — house and yard — with the pressed one selected.
 */
describe('crafting stations — the `station:` hook', () => {
    it('derives `craft` from every station row, and from nothing else', () => {
        for (const def of Object.values(FURNITURE_REGISTRY)) {
            if (def.station) {
                expect(def.interact, def.id).toBeUndefined();
                expect(interactVerbOf(def), def.id).toBe('craft');
            } else {
                expect(interactVerbOf(def), def.id).not.toBe('craft');
            }
        }
        // The Tool Rack is decor (doc 53 §4.2): no station, so no verb.
        expect(interactVerbOf(getFurnitureDef('tool_rack')!)).toBeUndefined();
    });

    it('reaches a 2×1 Crafting Table from in front of either cell', () => {
        const bench = at('crafting_table', 3, 2); // 2×1 from (3,2)
        for (const cell of [{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 4, y: 2 }]) {
            const found = resolveHomeInteract(room([bench]), cell, OWNER);
            expect(found?.kind, `${cell.x},${cell.y}`).toBe('verb');
            expect(found!.target.verb.verb).toBe('craft');
            expect(found!.target.def.station).toBe('table');
        }
    });

    it('lets a visitor craft at the host\'s station rather than refusing', () => {
        const anvil = at('anvil', 2, 2);
        const found = resolveHomeInteract(room([anvil]), { x: 2, y: 3 }, VISITOR);
        expect(found?.kind).toBe('verb');
        expect(found!.target.verb.verb).toBe('craft');
    });

    it('tabs every station kind on the plot, house and yard, in table order', () => {
        const house = room([at('loom', 0, 0), at('crafting_table', 3, 2), at('tool_rack', 6, 0)]);
        const yard = room([at('anvil', 1, 1), at('crafting_table', 5, 1)], EXTERIOR_ID);
        expect(stationsOnPlot([house, yard])).toEqual(['table', 'anvil', 'loom']);
        expect(homeCraftingOpening(getFurnitureDef('anvil')!, [house, yard])).toEqual({
            station: 'anvil',
            stations: ['table', 'anvil', 'loom'],
        });
        expect(CRAFT_STATIONS.indexOf('anvil')).toBeLessThan(CRAFT_STATIONS.indexOf('loom'));
    });

    it('always tabs the pressed station, and opens nothing for a non-station', () => {
        expect(homeCraftingOpening(getFurnitureDef('potters_wheel')!, [room([])])).toEqual({
            station: 'potter',
            stations: ['potter'],
        });
        expect(homeCraftingOpening(getFurnitureDef('tool_rack')!, [room([])])).toBeUndefined();
        expect(homeCraftingOpening(getFurnitureDef('chess_table')!, [room([])])).toBeUndefined();
    });
});

describe('the weeds pull verb (v2, doc 31 §2.4)', () => {
    it('offers Pull on both weed patches, to the owner, and refuses a visitor out loud', () => {
        for (const id of ['weeds', 'weeds_clover']) {
            const found = resolveHomeInteract(room([at(id, 2, 2)], 'yard'), { x: 2, y: 2 }, OWNER);
            expect(found).toMatchObject({ kind: 'verb', target: { verb: { verb: 'pull', nameKey: 'story.home.garden.verb.pull' } } });
            expect(resolveHomeInteract(room([at(id, 2, 2)], 'yard'), { x: 2, y: 2 }, VISITOR))
                .toMatchObject({ kind: 'refused', lineKey: VISITOR_REFUSAL_KEY });
        }
    });
});
