import { describe, expect, it } from 'vitest';
import { HUB_VISITOR_POOL } from '@singularity/pmd-contracts';
import LIVE from '../../../../../testing/fixtures/square-v5.json';
import POSE_BODIES from '../../../../../testing/fixtures/sprite-pose-bodies.json';
import OBJECTS from '../../../../../testing/fixtures/objects-manifest.json';
import { bodyBox, boxesOverlap } from '../../../../../testing/sprite-pose-bodies';
import type { BodyPose, SpritePoseBodies } from '../../../../../testing/sprite-pose-bodies';
import type { MapRect } from '../../../../core/scenes/district-kit/district-map';
import { SQUARE_JIRACHI_STONE, SQUARE_LAYOUT, squareV5Layout } from './square-layout';
import type { SquareLayout } from './square-layout';
import { SQUARE_TOWNSFOLK, townsfolkLook } from './square-pois';
import { parseSquareV5Contract } from './square-v5-contract';
import {
    BUILT_JIRACHI_DAYS,
    CHIMECHO,
    JIRACHI,
    KECLEON,
    WHISCASH,
    jirachiDayStation,
    jirachiStageClears,
    jirachiStageMarks,
} from './jirachi-week-cutscene';
import type { JirachiStageRole } from './jirachi-week-cutscene';

/**
 * Nobody in the square stands inside anybody else (owner 2026-11-06: on the
 * live build Jirachi slept on the crossroads stone ON TOP of the day's
 * visitor, a Lapras).
 *
 * v5's contract names no `crossroads`, so v5 had no crossroads POI and
 * `HubWorldScene` fell back to the visitor's own spot for Jirachi's stone.
 * Jirachi has its own spot on every square now (`SquareLayout.jirachiStone`),
 * and this spec stands every Pokémon the square can show at once and asks
 * whether any two of their BODIES share a pixel:
 *
 * - **Who.** Every keeper, the daily visitor as every species in
 *   `HUB_VISITOR_POOL`, every townsfolk row in every look its line sets can
 *   give it, the tree's sleeper (v5's contract) and Jirachi asleep on the
 *   stone, plus the ambient props (`layout.ambientProps`) as boxes. Where
 *   each one stands does not depend on the story (`rosterTownsfolk` lays out
 *   every row, present or not), and the story only decides WHO is there. So
 *   every one of them standing at once is a superset of every beat's square,
 *   and no overlap here means no overlap on any beat.
 * - **Where.** The shipped square (`SQUARE_LAYOUT`, the fallback) and v5 on
 *   the LIVE contract (`fixtures/square-v5.json`, byte for byte the CDN's),
 *   the square every player stands in.
 * - **What a body is.** Its opaque pixels, measured off the CDN's sheets
 *   over every frame and all eight directions (`sprite-pose-bodies.json`),
 *   because a townsfolk turns to face whoever talks to them: Idle for
 *   everybody standing, Idle facing down for a counter's keeper, who never
 *   turns, the sleep pose for a sleeper. Edges may touch.
 *
 * And the Week's own scenes: each day stages its cast around Jirachi's spot
 * (`JIRACHI_STAGE`), with the townsfolk and the sitters out of view but the
 * keepers still standing, so every mark is judged against every keeper the
 * day leaves in view, for any species the hero and the Partner can be.
 */

const BODIES = POSE_BODIES as SpritePoseBodies;
const LIVE_V5 = squareV5Layout(parseSquareV5Contract(LIVE).contract!, path => path);
const LAYOUTS: readonly SquareLayout[] = [SQUARE_LAYOUT, LIVE_V5];

const dexId = (dexNo: number | string) => String(dexNo).padStart(4, '0');
const JIRACHI_ID = dexId(JIRACHI.dexNo);

interface Actor {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    /** Every species that can stand here (the visitor: the whole pool). */
    readonly species: readonly string[];
    readonly pose: BodyPose;
}

/** The ambient props, as the boxes `createAmbientProps` draws them: centred on their point. */
function propBoxes(layout: SquareLayout): { id: string; box: MapRect }[] {
    return layout.ambientProps.map((prop, index) => {
        const sheet = OBJECTS.sheets.find(row => row.key === prop.sheet);
        if (!sheet) throw new Error(`${prop.sheet} is not in objects-manifest.json`);
        const box = { x: prop.x - sheet.frame_width / 2, y: prop.y - sheet.frame_height / 2, w: sheet.frame_width, h: sheet.frame_height };
        return { id: `prop:${index}:${prop.sheet}`, box };
    });
}

/** Every Pokémon standing in the square outside a story scene, all at once. */
function squareActors(layout: SquareLayout, opts: { jirachi: boolean }): Actor[] {
    const actors: Actor[] = [];
    for (const station of layout.stations) {
        if (!station.npcId) continue;
        actors.push({
            id: `keeper:${station.key}`,
            x: station.x,
            y: station.y + (station.behindCounter?.keeperDy ?? 0),
            species: [station.npcId],
            // A counter's keeper faces down and never turns (`createStationKeeper`).
            pose: 'idleDown',
        });
    }
    actors.push({ id: 'visitor', ...layout.visitorPoint, species: HUB_VISITOR_POOL.map(v => dexId(v.dexNo)), pose: 'idle' });
    for (const row of layout.townsfolk(SQUARE_TOWNSFOLK)) {
        const sets = row.response.kind === 'talk' ? row.response.sets : [null];
        const species = [...new Set([dexId(row.dexNo), ...sets.map(set => dexId(townsfolkLook(row, set).dexNo))])];
        actors.push({ id: `townsfolk:${row.id}`, x: row.x, y: row.y, species, pose: 'idle' });
    }
    const tree = layout.v4?.contract.sleeper;
    if (tree) actors.push({ id: 'sleeper:tree', x: tree.x, y: tree.y, species: [tree.species], pose: 'sleep' });
    if (opts.jirachi) actors.push({ id: 'sleeper:jirachi', ...layout.jirachiStone, species: [JIRACHI_ID], pose: 'sleep' });
    return actors;
}

function boxOf(species: string, pose: BodyPose, x: number, y: number): MapRect {
    const body = BODIES.sprites[species]?.[pose];
    if (!body) throw new Error(`no ${pose} body for ${species}: pnpm run emit:sprite-pose-bodies -- ${species}`);
    return bodyBox(body, x, y);
}

/**
 * The one pair allowed to stand arm to arm: the Kecleon brothers at their one
 * stall on v5, where the contract stands them 16 px apart (pinned by the
 * owner, 2026-10-22: "the TM keepers on their desk",
 * `square-v4-layout.spec.ts`). Facing down they are 22 px wide, so their
 * hands meet; their bodies do not, and the next test holds them to that gap.
 */
const SHARED_STALL: ReadonlySet<string> = new Set(['keeper:shop', 'keeper:tmshop']);
const SHARED_STALL_MIN_GAP = 16;

/** Each pair that overlaps, worded for a failure message. */
function overlapsAmong(actors: readonly Actor[], props: readonly { id: string; box: MapRect }[]): string[] {
    const found: string[] = [];
    for (const [i, a] of actors.entries()) {
        for (const b of actors.slice(i + 1)) {
            if (SHARED_STALL.has(a.id) && SHARED_STALL.has(b.id)) continue;
            for (const sa of a.species) {
                const hit = b.species.find(sb => boxesOverlap(boxOf(sa, a.pose, a.x, a.y), boxOf(sb, b.pose, b.x, b.y)));
                if (hit) {
                    found.push(`${a.id} (${sa}) at ${a.x},${a.y} and ${b.id} (${hit}) at ${b.x},${b.y}`);
                    break;
                }
            }
        }
        for (const prop of props) {
            const sa = a.species.find(s => boxesOverlap(boxOf(s, a.pose, a.x, a.y), prop.box));
            if (sa) found.push(`${a.id} (${sa}) at ${a.x},${a.y} and ${prop.id} at ${prop.box.x},${prop.box.y}`);
        }
    }
    return found;
}

describe('the square: nobody stands inside anybody', () => {
    it('measured every species the square can stand (sprite-pose-bodies.json)', () => {
        const species = new Set(LAYOUTS.flatMap(layout => squareActors(layout, { jirachi: true }).flatMap(actor => actor.species)));
        for (const id of [KECLEON, CHIMECHO, WHISCASH].map(cast => dexId(cast.dexNo))) species.add(id);
        const missing = [...species].filter(id => !BODIES.sprites[id]).sort();
        expect(missing, `pnpm run emit:sprite-pose-bodies -- ${missing.join(' ')}`).toEqual([]);
    });

    for (const layout of LAYOUTS) {
        describe(`on the ${layout.id} square`, () => {
            it('every keeper, visitor, townsfolk, sleeper and prop, with Jirachi asleep on the stone', () => {
                expect(overlapsAmong(squareActors(layout, { jirachi: true }), propBoxes(layout))).toEqual([]);
            });

            it('the Kecleon brothers at their stall stand no closer than the contract stands them', () => {
                const [a, b] = squareActors(layout, { jirachi: false }).filter(actor => SHARED_STALL.has(actor.id));
                expect(a.y).toBe(b.y);
                expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(SHARED_STALL_MIN_GAP);
            });

            it("Jirachi's stone is not the visitor's spot, nor where a fresh arrival lands", () => {
                const stone = layout.jirachiStone;
                expect(stone).not.toEqual(layout.visitorPoint);
                // The walker's 16 px body stands at sprite y..y+16; Jirachi lies 12 px either side.
                const spawn = layout.descriptor.spawnDefault;
                const jirachi = boxOf(JIRACHI_ID, 'sleep', stone.x, stone.y);
                expect(boxesOverlap(jirachi, { x: spawn.x - 16, y: spawn.y - 24, w: 32, h: 40 }), `spawn ${spawn.x},${spawn.y}`).toBe(false);
            });
        });
    }

    it("the shipped square keeps Jirachi where it always slept: a step south of the stone's centre", () => {
        expect(SQUARE_LAYOUT.jirachiStone).toBe(SQUARE_JIRACHI_STONE);
        expect(SQUARE_JIRACHI_STONE).toEqual({ x: 512, y: 315 });
    });

    it("v5 puts Jirachi on the medallion's east rim, not on the visitor (the 2026-11-06 report)", () => {
        expect(LIVE_V5.visitorPoint).toEqual({ x: 504, y: 268 });
        expect(LIVE_V5.jirachiStone).toEqual({ x: 536, y: 309 });
    });
});

describe("Jirachi's Week: every mark clear of the keepers left in view", () => {
    /** Who can stand on a mark: the hero and the Partner can be anybody the fixture measured. */
    const ANYBODY = Object.keys(BODIES.sprites);
    const CAST: Record<JirachiStageRole, readonly string[]> = {
        jirachi: [JIRACHI_ID],
        hero: ANYBODY,
        partner: ANYBODY,
        kecleon: [dexId(KECLEON.dexNo)],
        chimecho: [dexId(CHIMECHO.dexNo)],
        whiscash: [dexId(WHISCASH.dexNo)],
    };

    for (const layout of LAYOUTS) {
        const south = layout.roads.find(road => road.name === 'south')!.returnSpawn;
        for (const day of BUILT_JIRACHI_DAYS) {
            it(`day ${day} on the ${layout.id} square`, () => {
                const clears = jirachiStageClears(layout.jirachiStone, key => layout.stations.find(row => row.key === key) ?? null);
                const hidden = new Set([...clears, jirachiDayStation(day)].filter(Boolean));
                const keepers = squareActors(layout, { jirachi: false }).filter(
                    actor => actor.id === 'visitor' || (actor.id.startsWith('keeper:') && !hidden.has(actor.id.slice('keeper:'.length))),
                );
                const found: string[] = [];
                for (const mark of jirachiStageMarks(day, layout.jirachiStone, south)) {
                    // Jirachi wakes on its mark: both poses.
                    const poses: BodyPose[] = mark.role === 'jirachi' ? ['sleep', 'idle'] : ['idle'];
                    for (const keeper of keepers) {
                        const clash = CAST[mark.role].flatMap(species =>
                            poses.flatMap(pose =>
                                keeper.species
                                    .filter(k => boxesOverlap(boxOf(species, pose, mark.at.x, mark.at.y), boxOf(k, keeper.pose, keeper.x, keeper.y)))
                                    .map(k => `${species} ${pose} vs ${k}`),
                            ),
                        );
                        if (clash.length) found.push(`${mark.role} at ${mark.at.x},${mark.at.y} and ${keeper.id}: ${clash[0]}`);
                    }
                }
                expect(found).toEqual([]);
            });
        }
    }
});
