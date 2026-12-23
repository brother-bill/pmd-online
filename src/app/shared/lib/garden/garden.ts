import {
    FLOWER_PLANTED_AT_MAX_MS,
    gameDayKey,
    gameDayStart,
    hashString,
    mulberry32,
    parseDayKey,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import {
    FLOWER_COLOUR_TINT,
    FLOWER_SPECIES_DEFS,
    FLOWER_SPECIES_ROW,
    FLOWER_STAGE_DRAW,
    FLOWER_STAGE_LADDER,
    FLOWER_ROW_SEED_GENES,
    RADIANT_MARK,
    SPECIAL_MARK,
    WEEDS_CLOVER_FURNITURE_ID,
    WEEDS_FURNITURE_ID,
    flowerColour,
    flowerSpeciesOf,
    isFlowerSpecies,
    isGenotype,
    isHybridColour,
    isRadiantGenes,
    lociOf,
    wildRowFor,
} from '../../config/flower-genetics';
import type {
    FlowerColour,
    FlowerSpecies,
    FlowerStage,
} from '../../config/flower-genetics';
import { getFurnitureDef } from '../../config/furniture-registry';
import { CROPS, cropOf } from '../../config/crops.config';
import type { CropId } from '../../config/crops.config';
import { chance, pick } from '../util/rng';
import { chebyshev } from '../grid/grid-util';
import { EXTERIOR_ID, cellKey, footprintCells, isWallCell, roomBlocked, roomSlotCap } from '../home-layout/placement';
import { formatDayKey } from '../time/day-key';
import type { Cell, PlacedItem, RoomLayout } from '../home-layout/placement';
import type { PmdGardenRecord } from '../../types/records/garden';
import type { GardenEvent, GardenTendMark } from '../../types/records/garden';
import { NO_HELPERS, breedChance, luckyCharmBonus, seasonModifiers, startsRadiantChain, tendBonus } from './garden-tend';
import type { GardenHelpers } from './garden-tend';
import {
    anchoredPlantedAt,
    bloomedAtMs,
    boostCeiling,
    growMsFor,
    isGrowingStage,
    settleGrowthFields,
    wateredBoostMs,
    withBoost,
} from './garden-growth';

/**
 * The garden: genes, stages, watering and the day roll (design doc 31 §2.1,
 * ticket D4) — a PURE module, in the shape `fishing-records.ts` set.
 *
 * Everything a flower DOES is decided here: nothing in this file reads a
 * clock, a database, a scene or the network. The caller passes the day key it
 * resolved and the layout it holds, and gets back a new layout plus a
 * description of what happened, which is what makes a four-day wilt timeline
 * and a 10,000-draw Punnett check unit tests rather than a playtest.
 *
 * ## Three rules that are load-bearing, and why
 *
 * **1. The RNG is the plot's, never `gameplayRng`.** Doc 31 §2.1 says so
 * outright, and the reason is that the day roll is REPLAYABLE: it happens
 * when you walk onto the plot, so a player who closes the tab and comes back
 * runs it again on the same day boundary. A global stream would hand them a
 * different garden every reload, which is a reroll button. Every draw here
 * comes from `mulberry32(hash(plotSeed : dayKey : …))`, so the same boundary
 * on the same plot always produces the same seedlings — and the stream is
 * private, so nothing about a garden can shift a dungeon's sequence.
 *
 * **2. The game day owns the day.** Which day it is comes from
 * `ServerClock.gameDay()` (02:00 America/New_York), through
 * DailyCycleService; this file only does calendar arithmetic on the key it
 * is handed. A saved pointer may be ahead after an old-version nap or a
 * clock correction; it is never rolled back. Watering first resolves missed
 * days so it cannot overwrite yesterday.
 *
 * **3. A wilt is recoverable; only the day after it is not.** Doc 31 §2.1:
 * three dry days wilts, "one more day dies to a `Weeds` prop". So watering a
 * wilted flower on its wilt day brings it back — which matters because the
 * ten beds are also ORNAMENTS somebody bought to decorate a yard, and a
 * decoration that silently turns into weeds while you are in a dungeon is a
 * punishment nobody agreed to. The one-day grace is the whole difference.
 *
 * ## Growth runs on the server clock (#4607)
 *
 * A planted bed is a seed (a dirt mound) that grows over its row's
 * `growHours` of SERVER time, `garden-growth.ts`'s rule: watering is no
 * longer what grows it, only what speeds it (the can, rain and a Grass-type
 * resident each take `wateredBoostHours` off, once a game day) and what
 * keeps a bloom from wilting. The instant is always handed in: a boundary
 * of the day roll (`gameDayStart`, so a catch-up is the same garden as daily
 * visits) or the trusted `ServerClock.now()` the service settles at
 * (`settleGrowth`). A bed with no `plantedAt` (planted on an untrusted
 * clock, or growing in a save from before #4607) does not grow until its
 * first trusted settle anchors it on the rung it stands on.
 *
 * ## Crops (doc 58 §4.2, item 4)
 *
 * A crop bed (`CROPS`, crops.config.ts) is a bed that grows an ITEM. It rides
 * the flower's own state — `genes: '000'`, a stage, the water and birth
 * stamps, `plantedAt` and `boostMs` — so the contract, the snapshot clamp and
 * the editor carry it with no change, and it climbs the same ladder on the
 * same clock, rain included: seed → sprout → bud → `bloom`, which for a crop
 * means RIPE. Everything else a flower does, a crop does not: it never
 * pollinates, never wilts and never turns to weeds, and `asFlower` refuses
 * it, so neither the breeding code nor the Ledger can ever see one.
 */

// ─── state on a placement ───

/**
 * What a flower placement carries (doc 31 §2.1's `state: {genes, stage,
 * wateredDay, birthDay}`).
 *
 * Small and flat on purpose: it rides `HomePlacementSchema` to the server, it
 * rides the party snapshot to a visitor, and it is re-clamped by
 * `sanitizePlaced` on the way in. Nothing here is a roster id, an item or a
 * number anything spends — MP-1 (doc 22 §6) holds because there is nothing in
 * the shape worth forging.
 */
export interface FlowerState {
    /**
     * Three digits, `rYW` — see `flower-genetics.ts` for the encoding — and,
     * on a radiant flower (v2), `RADIANT_MARK` after them.
     */
    genes: string;
    stage: FlowerStage;
    /** Garden day key this flower was last watered (or rained on). */
    wateredDay?: string;
    /** Garden day key it was planted or bred. */
    birthDay?: string;
    /**
     * Epoch ms on the server's clock it was planted at (#4607), or the start
     * of the game day it was bred on. Absent on a bed planted on an untrusted
     * clock, until its first trusted settle anchors it, and on every bloom
     * from before #4607 (those never needed one).
     */
    plantedAt?: number;
    /** Growth watering and Compost took off, in ms (`garden-growth.ts`'s bound). */
    boostMs?: number;
}

/** A placement that is a flower, with its state resolved. */
export interface Flower {
    item: PlacedItem;
    species: FlowerSpecies;
    state: FlowerState;
    colour: FlowerColour;
}

/**
 * The state a camp-seeded or starter bed starts with, or undefined for
 * anything that is not a flower: already GROWN, a bloom watered on `dayKey`.
 *
 * Only for beds the player did not plant: the camp's own beds
 * (`plantedFlower` from `seedCampFlowers`), the F3 starter garden and the
 * many 2D/3D spec fixtures that want a flower standing there. A bed the
 * PLAYER plants is `sownBedState` (#4607): a mound that grows on the server
 * clock. A crop is planted either way, so it starts as a seed here too.
 */
export function initialFlowerState(
    furnitureId: string,
    dayKey: string,
): FlowerState | undefined {
    // A crop is PLANTED, not bought grown: it starts as a seed, and unwatered
    // — the first watering is the player's, or the first rain's.
    if (cropOf(furnitureId)) return { genes: CROP_GENES, stage: 'seed', birthDay: dayKey };
    const species = flowerSpeciesOf(furnitureId);
    if (!species) return undefined;
    return {
        genes: FLOWER_ROW_SEED_GENES[furnitureId] ?? '111',
        stage: 'bloom',
        birthDay: dayKey,
        // Bought bloomed and watered on the day it was planted: the shop's
        // flowers arrive healthy, and the first dry day is tomorrow.
        wateredDay: dayKey,
    };
}

/**
 * The state a bed the PLAYER plants starts with (#4607), or undefined for
 * anything that is neither a flower nor a crop: a `seed` (the dirt mound),
 * unwatered, born on `dayKey`, with `plantedAt` the server instant it went
 * in. A bought bed placed from the editor or storage, a crop bed and a
 * replanted harvest all start here.
 *
 * `plantedAtMs` is undefined when the clock is not trusted: the bed is still
 * a mound, and its first trusted settle gives it a `plantedAt` from then
 * (`settleGrowth`), so a device clock never grows anything.
 */
export function sownBedState(
    furnitureId: string,
    plantedAtMs: number | undefined,
    dayKey: string,
): FlowerState | undefined {
    const crop = !!cropOf(furnitureId);
    if (!crop && !flowerSpeciesOf(furnitureId)) return undefined;
    const state: FlowerState = {
        genes: crop ? CROP_GENES : FLOWER_ROW_SEED_GENES[furnitureId] ?? '111',
        stage: 'seed',
        birthDay: dayKey,
    };
    const at = plantedAtOrUndefined(plantedAtMs);
    if (at !== undefined) state.plantedAt = at;
    return state;
}

/**
 * A placement with its flower state stamped on, if it is a flower and has
 * none yet — otherwise the SAME object, untouched.
 *
 * `asFlower` refuses a placement whose `state` does not sanitize, so a bed
 * minted without one is not a flower at all: it never grows, never breeds,
 * never glints, and the water verb answers "there is nothing to water here".
 * `HomeEditorStore.candidate` stamps a bought bed at the moment it is
 * placed; the camp-seeded beds (`seedYardPlacements`, doc 33 §2) skip the
 * editor entirely and went unstamped until 2026-09-20 — which on a fresh
 * save is every flower the player owns.
 *
 * Idempotent on purpose: seeding is stamped per terrain, but a caller that
 * runs twice must not reset a bed the owner has been watering for a week.
 */
export function plantedFlower(item: PlacedItem, dayKey: string): PlacedItem {
    if (item.state) return item;
    const state = initialFlowerState(item.furnitureId, dayKey);
    return state ? { ...item, state } : item;
}

/** The flower a placement is, or undefined. Unknown rows are not flowers. */
export function asFlower(item: PlacedItem): Flower | undefined {
    const species = flowerSpeciesOf(item.furnitureId);
    if (!species) return undefined;
    const state = sanitizeFlowerState(item.state, item.furnitureId);
    if (!state) return undefined;
    return { item, species, state, colour: flowerColour(species, state.genes) };
}

/** A placement that is a crop bed, with its state resolved. */
export interface Crop {
    item: PlacedItem;
    crop: CropId;
    state: FlowerState;
}

/** A crop's genotype: always this, because a crop has none. */
export const CROP_GENES = '000';

/** The rung a crop is ripe on — the ladder's top, which a flower calls bloom. */
export const CROP_RIPE_STAGE: FlowerStage = 'bloom';

/** The crop a placement is, or undefined. Like `asFlower`, stateless is not one. */
export function asCrop(item: PlacedItem): Crop | undefined {
    const crop = cropOf(item.furnitureId);
    if (!crop) return undefined;
    const state = sanitizeFlowerState(item.state, item.furnitureId);
    if (!state) return undefined;
    return { item, crop, state };
}

const STAGES = new Set<string>([...FLOWER_STAGE_LADDER, 'wilted']);
/** A crop never wilts, so `wilted` on one is as unknown as any other stage. */
const CROP_STAGES = new Set<string>(FLOWER_STAGE_LADDER);

/**
 * Clamp anything at all into a `FlowerState`, or null.
 *
 * The gate `sanitizePlaced` calls (doc 31 §2.1: "clamped, never trusted from
 * a peer"), and the same one the editor's hydrate uses on our own save —
 * because a save written by a later build is exactly as unknown as a peer's
 * message. Genes are held to three ASCII digits 0–2 (plus, v2, the one
 * radiant mark) so a genotype can only ever index a table row that exists; a stage outside the union falls back to
 * `seed` (the harmless end of the ladder, never `bloom`, which would hand a
 * sender a free ledger entry); day keys are length-bounded strings and are
 * never parsed here.
 *
 * A row whose furniture is neither a flower nor a crop loses its state
 * entirely: state is a fact about a plant, and a sofa carrying one is a
 * payload, not a sofa. A crop's genes are always `CROP_GENES`, whatever was
 * sent, and its stages stop at the ripe rung — a crop never wilts.
 */
export function sanitizeFlowerState(
    value: unknown,
    furnitureId: string,
    nowMs?: number,
): FlowerState | null {
    const crop = !!cropOf(furnitureId);
    if (!crop && !flowerSpeciesOf(furnitureId)) return null;
    // An array is an object too, and a crop never reads its genes to refuse one.
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    const raw = value as Record<string, unknown>;

    const genesRaw = typeof raw['genes'] === 'string' ? raw['genes'] : '';
    const genes = crop ? CROP_GENES : genesRaw;
    if (!isGenotype(genes)) return null;

    const stageRaw = raw['stage'];
    const stage = (typeof stageRaw === 'string' && (crop ? CROP_STAGES : STAGES).has(stageRaw)
        ? stageRaw
        : 'seed') as FlowerStage;

    const out: FlowerState = { genes, stage };
    const watered = dayKeyOrUndefined(raw['wateredDay']);
    if (watered) out.wateredDay = watered;
    const birth = dayKeyOrUndefined(raw['birthDay']);
    if (birth) out.birthDay = birth;
    // #4607's two numbers. `plantedAt` is the contract's integer instant, and
    // with `nowMs` (a peer's layout) no more than a few minutes ahead of it:
    // a bed planted "next year" would sit as a mound forever, and one a
    // little ahead is a visitor's clock a little behind the owner's.
    let planted = plantedAtOrUndefined(raw['plantedAt']);
    if (planted !== undefined && nowMs !== undefined && Number.isFinite(nowMs)) {
        planted = Math.min(planted, Math.max(0, Math.round(nowMs + BALANCE.gardenGrowth.plantedAtSlackMs)));
    }
    if (planted !== undefined) out.plantedAt = planted;
    const boostRaw = raw['boostMs'];
    if (typeof boostRaw === 'number' && Number.isFinite(boostRaw) && boostRaw > 0) {
        // Never more growth than the bed takes in all: a boost alone stops at 1.
        out.boostMs = Math.min(Math.trunc(boostRaw), boostCeiling({ stage }, 0, growMsFor(furnitureId)));
    }
    return out;
}

/** A contract-shaped `plantedAt` (an integer instant a `Date` can hold), or undefined. */
function plantedAtOrUndefined(value: unknown): number | undefined {
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
    const ms = Math.trunc(value);
    return ms >= 0 && ms <= FLOWER_PLANTED_AT_MAX_MS ? ms : undefined;
}

/**
 * A stored day key, or undefined.
 *
 * Shape-checked rather than length-truncated: every consumer either compares
 * it for equality or subtracts two of them, and a half-truncated `'2026-09-1'`
 * would quietly become a date 8 days off instead of being ignored.
 */
function dayKeyOrUndefined(value: unknown): string | undefined {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
}

// ─── how a flower draws ───

/**
 * Everything the renderer needs to draw one flower, and nothing about Phaser.
 *
 * Pure and here rather than in `placed-props.ts` for the reason `furniture-
 * draw.ts` exists at all (doc 31 §2.3, D2): the failure mode is a picture —
 * a seed drawn at full size, a wilted bloom drawn healthy, a glint that never
 * goes out — and a picture produces no error, no log line and no signal
 * except a human looking at the screen. A spec can hold this.
 */
export interface FlowerLook {
    stage: FlowerStage;
    colour: FlowerColour;
    /** Tint to lay over the strip, desaturation already applied. */
    tint: number;
    /** Multiplier on the drawn size — a seed is small. */
    scale: number;
    alpha: number;
    /** Hold the sway on frame 0 (a seed does not sway; a wilt cannot). */
    still: boolean;
    /**
     * Doc 31 §2.1: "a watered flower carries `Aqua_Ring` frame 0 as a glint
     * until the day rolls". Only on a BLOOM: the point of the glint is to say
     * "this one is done and drinking", and a watered seed says it by growing
     * tomorrow.
     *
     * A bloom that glints is also, by the rules in `rollGarden`, a bloom that
     * BREEDS tonight — the glint and "eligible to pollinate" are the same
     * fact, which is why the cue is worth loading.
     */
    glint: boolean;
    /**
     * This plant drank today, at ANY stage — the glint's wider sibling.
     *
     * The glint answers "will this one breed tonight"; `damp` answers "have I
     * already watered this one", which is the question a player standing over
     * twelve beds with a can actually has. A watered seed, sprout or bud gets
     * no glint by design, so before 2026-09-20 two thirds of a growing garden
     * gave no sign at all that the can had been there — and the only other
     * feedback watering has is a particle sequence that lasts half a second.
     *
     * True on a WILTED flower too: watering one is what brings it back, so
     * "this one has been saved" is the most load-bearing damp mark there is.
     */
    damp: boolean;
    /**
     * v2: a radiant flower (`RADIANT_MARK` on its genes). Drawn with a
     * sparkle over the colour tint; the colour itself is unchanged, so the
     * mark is never carried by colour alone.
     */
    radiant: boolean;
}

/** Mix a colour toward grey — what "desaturated tint" means in one number. */
function desaturated(tint: number, amount: number): number {
    const grey = 0x8a8a8a;
    const mix = (shift: number): number => {
        const a = (tint >> shift) & 0xff;
        const b = (grey >> shift) & 0xff;
        return Math.round(a + (b - a) * amount) << shift;
    };
    return mix(16) | mix(8) | mix(0);
}

/**
 * How this placement draws today, or null when it is not a flower.
 *
 * The glint follows the last resolved daily boundary, so it turns off when
 * yesterday's watering has been consumed by the overnight roll.
 */
export function flowerLook(item: PlacedItem, gardenDay?: string): FlowerLook | null {
    const flower = asFlower(item);
    if (!flower) return null;
    const draw = FLOWER_STAGE_DRAW[flower.state.stage];
    const base = FLOWER_COLOUR_TINT[flower.colour];
    return {
        stage: flower.state.stage,
        colour: flower.colour,
        tint: draw.desaturate ? desaturated(base, 0.65) : base,
        scale: draw.scale,
        alpha: draw.alpha,
        still: draw.still,
        glint:
            flower.state.stage === 'bloom' &&
            !!gardenDay &&
            flower.state.wateredDay === gardenDay,
        damp: !!gardenDay && flower.state.wateredDay === gardenDay,
        radiant: isRadiantGenes(flower.state.genes),
    };
}

// ─── day-key arithmetic ───

/**
 * Calendar-day arithmetic on a `YYYY-MM-DD` key — a date label, not an
 * instant.
 *
 * Parse at UTC midnight, a zone-free origin that avoids daylight saving
 * offsets when replaying the history of a closed client. `parseDayKey`
 * round-trips, so an impossible date (`2026-02-31`) is null, not a roll-over.
 */
function dayKeyToUtc(key: string): number | null {
    return parseDayKey(key)?.getTime() ?? null;
}

const DAY_MS = 86_400_000;

/** `key` plus `days` calendar days. Invalid in, same key out. */
export function dayKeyAdd(key: string, days: number): string {
    const time = dayKeyToUtc(key);
    return time === null ? key : formatDayKey(new Date(time + days * DAY_MS));
}

/**
 * Whole days from `from` to `to`; negative when `to` is earlier. Zero when
 * either key is unparseable, which reads as "no time has passed" — the safe
 * direction for a timer that kills things.
 */
export function daysBetweenKeys(from: string, to: string): number {
    const a = dayKeyToUtc(from);
    const b = dayKeyToUtc(to);
    if (a === null || b === null) return 0;
    return Math.round((b - a) / DAY_MS);
}

/** The later of two day keys; an unparseable one never wins. */
export function laterDayKey(a: string, b: string): string {
    return daysBetweenKeys(a, b) > 0 ? b : a;
}

// ─── the records (doc 31 §2.1's Garden Ledger) ───

export function emptyGardenRecord(): PmdGardenRecord {
    return { firstBloom: {}, wild: [] };
}

/** The Ledger's key for one species-colour. Spelled once. */
export function bloomKey(species: FlowerSpecies, colour: FlowerColour): string {
    return `${species}:${colour}`;
}

/** Preserve a future legacy pointer or clock correction without rolling back. */
export function gardenDayKey(rec: PmdGardenRecord, dailyDay: string): string {
    return rec.rolledDay ? laterDayKey(dailyDay, rec.rolledDay) : dailyDay;
}

// ─── genetics ───

/** Split `'012'` (or a radiant `'012+'`) into its three loci. Malformed reads as `[0,0,0]`. */
export function parseGenes(genes: string): [number, number, number] {
    if (!isGenotype(genes)) return [0, 0, 0];
    const loci = lociOf(genes);
    return [Number(loci[0]), Number(loci[1]), Number(loci[2])];
}

export function formatGenes(loci: readonly number[]): string {
    return loci.map(n => Math.max(0, Math.min(2, Math.trunc(n)))).join('');
}

/**
 * One locus, inherited: a parent carrying `dose` dominant alleles out of two
 * hands on a dominant one with probability `dose / 2`.
 *
 * That IS Mendel, in the only form a three-genotype locus has — 0 always
 * gives recessive, 2 always gives dominant, 1 is the coin flip that makes the
 * whole system interesting. Exactly one draw is consumed per call, which is
 * the determinism contract `rng.ts` states for the gameplay stream and which
 * this private stream keeps for the same reason: a spec that counts draws has
 * to be able to.
 */
function inheritAllele(dose: number, rng: () => number): number {
    return chance(dose / 2, rng) ? 1 : 0;
}

/**
 * Cross two genotypes: one allele per locus from each parent, summed back
 * into a dose. Six draws, always in locus order, so the same seed crosses the
 * same pair the same way. The child never inherits the radiant mark: a
 * radiant seed comes only from the radiant chain (`pollinate`).
 */
export function crossGenes(a: string, b: string, rng: () => number): string {
    const left = parseGenes(a);
    const right = parseGenes(b);
    const child: number[] = [];
    for (let locus = 0; locus < 3; locus++) {
        child.push(inheritAllele(left[locus], rng) + inheritAllele(right[locus], rng));
    }
    return formatGenes(child);
}

/**
 * Cross two flowers of one species: `crossGenes`, and then the species'
 * `specialCross`. The pair is judged by its loci, so a gold rose is as good
 * a parent as the black one it came from. The extra draw is taken only for
 * such a pair, so no other pair's result moves.
 */
export function crossFlowers(species: FlowerSpecies, a: string, b: string, rng: () => number): string {
    const child = crossGenes(a, b, rng);
    const parents = FLOWER_SPECIES_DEFS[species].specialCross?.parents;
    if (!parents) return child;
    const special = [a, b, child].every(genes => flowerColour(species, lociOf(genes)) === parents);
    return special && chance(BALANCE.gardenV2.specialCrossChance, rng) ? `${child}${SPECIAL_MARK}` : child;
}

// ─── the day's sky ───

/**
 * Whether it rained on the plot on a given day (doc 31 §2.1: "rain weather on
 * the plot counts as watering").
 *
 * Doc 31 §2.1 says "the weather system from A3 already knows the day's
 * weather". It does not: A3 shipped the seven dungeon SKIES as overlay art
 * (doc 17), and a floor's weather is the dungeon store's — there is no
 * outdoor day-weather anywhere in the game today. So D4 mints the one fact it
 * was promised and nothing more: a seeded, per-plot, per-day boolean, on the
 * same stream as the breeding rolls so a reload cannot re-roll the sky any
 * more than it can re-roll a seedling. Drawing that sky over the plot is an
 * overworld-weather feature and is deliberately NOT in this ticket; what is
 * here is the RULE, and the roll summary says out loud that it rained, so the
 * player is never left wondering why the garden drank by itself.
 */
export function rainedOn(plotSeed: number, dayKey: string): boolean {
    return chance(BALANCE.plotRainChance, mulberry32(hashString(`rain:${plotSeed}:${dayKey}`)));
}

// ─── stages ───

/** The next rung up the ladder; a bloom stays a bloom. */
export function advanceStage(stage: FlowerStage): FlowerStage {
    // A wilted flower that gets watered comes back as a BLOOM rather than
    // climbing from wherever it fell: it never lost its stage, it lost its
    // looks (doc 31 §2.1 wilts "frame 0, desaturated" — the plant is intact).
    if (stage === 'wilted') return 'bloom';
    const index = FLOWER_STAGE_LADDER.indexOf(stage);
    if (index < 0) return 'seed';
    return FLOWER_STAGE_LADDER[Math.min(index + 1, FLOWER_STAGE_LADDER.length - 1)];
}

/**
 * Dry days as of `today`: how long since this flower last drank.
 *
 * Measured from `wateredDay`, falling back to `birthDay` — a bred seed that
 * has never been watered still ages — and from `today` itself when it has
 * neither, which reads as "planted just now" and is the only forgiving
 * direction for a missing field.
 *
 * With `growMs` (#4607), a bloom's or a wilt's count starts no earlier than
 * the game day it opened (`openedDay`): growth no longer needs water, so a
 * mound nobody watered opens with its birth day long behind it, and a bloom
 * must not open already three days dry.
 */
export function dryDays(state: FlowerState, today: string, growMs?: number): number {
    let since = state.wateredDay ?? state.birthDay;
    const opened = growMs === undefined ? undefined : openedDay(state, growMs);
    if (opened && (!since || daysBetweenKeys(since, opened) > 0)) since = opened;
    return since ? Math.max(0, daysBetweenKeys(since, today)) : 0;
}

/**
 * The game day a bloom (or a wilt) opened on, from its `plantedAt`
 * (`bloomedAtMs`), or undefined: not open yet, or a bloom from before #4607,
 * which never said.
 */
export function openedDay(state: FlowerState, growMs: number): string | undefined {
    if (state.stage !== 'bloom' && state.stage !== 'wilted') return undefined;
    const at = bloomedAtMs(state, growMs);
    if (at === null || !Number.isFinite(at) || Math.abs(at) > FLOWER_PLANTED_AT_MAX_MS) return undefined;
    return gameDayKey(new Date(at));
}

// ─── settling growth (#4607) ───

export interface GrowthSettleResult {
    /** The room after settling. The SAME object when nothing moved. */
    room: RoomLayout;
    /** A `grew` or `bloomed` per flower that climbed (a crop raises none, as on the roll). */
    events: GardenEvent[];
}

export interface GrowthSettleOptions {
    /**
     * Give a growing bed with no `plantedAt` one, at the start of the rung it
     * stands on (`anchoredPlantedAt`). The live settle on a TRUSTED clock
     * does; the day roll's boundary settle never does, because a bed that
     * was planted offline must not be anchored to a boundary in the past.
     */
    migrate?: boolean;
}

/**
 * Settle every growing bed in `room` at `nowMs`: each climbs to the rung its
 * growth has reached (`settleGrowthFields`), never down, and with `migrate`
 * a bed with no `plantedAt` is anchored where it stands first. Blooms,
 * wilts, weeds and every other piece are untouched.
 *
 * The caller vouches for `nowMs`: a trusted `ServerClock.now()`, or a day
 * boundary of the roll. Nothing here reads a clock.
 */
export function settleGrowth(room: RoomLayout, nowMs: number, options: GrowthSettleOptions = {}): GrowthSettleResult {
    const settled = settlePlaced(room.placed, nowMs, options.migrate === true);
    return { room: settled.changed ? { ...room, placed: settled.placed } : room, events: settled.events };
}

function settlePlaced(
    placed: PlacedItem[],
    nowMs: number,
    migrate: boolean,
): { placed: PlacedItem[]; events: GardenEvent[]; changed: boolean } {
    const events: GardenEvent[] = [];
    let changed = false;
    const out = placed.map(item => {
        const flower = asFlower(item);
        const state = flower?.state ?? asCrop(item)?.state;
        if (!state || !isGrowingStage(state.stage)) return item;
        const growMs = growMsFor(item.furnitureId);
        let next = state;
        if (next.plantedAt === undefined) {
            if (!migrate) return item;
            next = { ...next, plantedAt: anchoredPlantedAt(next.stage, nowMs, growMs) };
        }
        next = settleGrowthFields(next, nowMs, growMs);
        if (next === state) return item;
        changed = true;
        if (flower && next.stage !== state.stage) {
            events.push({
                kind: next.stage === 'bloom' ? 'bloomed' : 'grew',
                instanceId: item.instanceId,
                species: flower.species,
                colour: flower.colour,
                stage: next.stage,
                ...(next.stage === 'bloom' && isRadiantGenes(next.genes) ? { radiant: true } : {}),
            });
        }
        return { ...item, state: next };
    });
    return { placed: changed ? out : placed, events, changed };
}

// ─── the day roll ───

export interface GardenRollResult {
    /** The room after the roll. The SAME object when nothing changed. */
    room: RoomLayout;
    /** The garden's new day pointer. */
    dayKey: string;
    events: GardenEvent[];
    /** Days on which rain did the watering, in order. */
    rainDays: string[];
}

export interface GardenRollOptions {
    room: RoomLayout;
    blockedGround?: ReadonlySet<string>;
    /** Home tier — the slot cap a new seedling must fit inside. */
    tier: number;
    /** The plot's stored breeding seed. */
    plotSeed: number;
    /** Where the pointer is now (`rec.rolledDay`, or today on a first run). */
    from: string;
    /** Where it should end up: the daily service's resolved day. */
    to: string;
    /**
     * The `?debug` weather override (the F3 menu's Garden panel): true rains
     * on every boundary rolled, false on none. Absent, the plot's own seeded
     * weather (`rainedOn`), which is the only thing a live roll ever passes.
     */
    rain?: boolean;
    /**
     * v2: what tended each flower (`PmdGardenRecord.tended`): the can, the
     * visitors, the Compost. A mark counts on the night of its own day only.
     */
    tended?: Readonly<Record<string, GardenTendMark>>;
    /** v2: what the residents do (`gardenHelpers`). Absent, nobody helps. */
    helpers?: GardenHelpers;
    /** v2: seasonal breed bonus. Off, the roll is D4's to the draw. */
    seasons?: boolean;
    /** v2: neglect sprouts weeds. Off, the roll is D4's to the draw. */
    weeds?: boolean;
    /**
     * v2: the bag holds a Lucky Charm (`carriesLuckyCharm`), which adds
     * `luckyCharmBonus` to every breed and clone roll. Off, the roll is D4's
     * to the draw.
     */
    luckyCharm?: boolean;
}

/**
 * Roll the garden forward from `from` to `to`, one day boundary at a time.
 *
 * Each boundary is this sequence, in this order and no other:
 *
 *  1. **Who drank?** A bed watered on the day that is ENDING, or any bed at
 *     all if it rained that day. Rain stamps the water and, on a growing
 *     bed, adds the watered boost (#4607), once a game day like the can.
 *  2. **Growth.** Every growing bed with a `plantedAt` is settled at the
 *     boundary's instant (`gameDayStart` of the morning arrived at), on
 *     `garden-growth.ts`'s server-time rule: watering no longer grows a bed,
 *     it only speeds it. A bed with no `plantedAt` waits for the live,
 *     trusted settle (`settleGrowth` with `migrate`).
 *  3. **Pollination.** Watered BLOOMS pair up and may drop a seed. A bloom
 *     is a parent from the day AFTER it opens: it must have been open since
 *     the ending day began, so one that opened during it (settled just
 *     above) waits a night, which is what stops one seed from cascading into
 *     a full bed in a few days. A bred seed is planted at the start of its
 *     birth day.
 *  4. **Thirst.** A watered wilt comes back as a bloom, after pollination
 *     so it is no parent tonight. Dryness is re-measured against the new
 *     day, counted from no earlier than the day a bloom opened: three dry
 *     days wilts a bloom, four turns it into weeds.
 *
 * A crop takes steps 1 and 2 only, and raises no event: a `GardenEvent`
 * names a flower species, and its `bloomed` feeds the Ledger.
 *
 * v2 (doc 31 §2.4) adds, each only when its option is passed, so a roll
 * without them is D4's draw for draw:
 *
 *  0. **Helpers.** Before anything drinks, Grass-type residents water the
 *     thirstiest flowers that would not drink (`helpers.waters` of them).
 *  3. **Pollination** reads each parent's tend mark (can, visitors), the Bug
 *     residents, the season and a carried Lucky Charm into its chance, and a
 *     hybrid-genotype bloom watered with a radiant can may give a radiant
 *     seed.
 *  5. **Weeds.** A flower `neglectDays` dry may sprout a weed patch beside it,
 *     now and then a clover patch.
 *  6. **Honey.** A Combee resident beside a room of `honeyBlooms` blooms.
 *
 * Returns the same `room` object when nothing at all moved, so a caller can
 * skip the write (and the sync, and the visitor notify) on the overwhelmingly
 * common "nothing has changed" path.
 */
export function rollGarden(options: GardenRollOptions): GardenRollResult {
    const { tier, plotSeed } = options;
    const target = options.to;
    let placed = options.room.placed;
    const day = options.from;
    const events: GardenEvent[] = [];
    const rainDays: string[] = [];

    const total = daysBetweenKeys(day, target);
    if (total <= 0) {
        return { room: options.room, dayKey: laterDayKey(day, target), events, rainDays };
    }
    // Replay every missed day, including its seeded rain. Truncating this
    // history makes an offline garden differ from one visited every morning.
    const boundaries = total;
    let cursor = day;

    for (let step = 0; step < boundaries; step++) {
        const eventStart = events.length;
        const ending = cursor;
        const next = step === boundaries - 1 ? target : dayKeyAdd(cursor, 1);
        const rain = options.rain ?? rainedOn(plotSeed, ending);
        if (rain) rainDays.push(ending);
        // The boundary's own instant (#4607): 02:00 New York on the morning
        // we arrive at. Growth is settled THERE, never at "now", which is
        // what makes a catch-up the garden daily visits would have grown.
        const atMs = dayStartMs(next);
        // A parent must have been open the whole of the ending day.
        const endingStart = dayStartMs(ending);

        const planted = (state: FlowerState): boolean => !state.birthDay || state.birthDay <= ending;
        const drank = (state: FlowerState): boolean => planted(state) && (rain || state.wateredDay === ending);

        // (0) v2: the Grass-type residents' round, before anyone drinks.
        const helpers = options.helpers ?? NO_HELPERS;
        if (!rain && helpers.waters > 0) {
            const helped = residentsWater(placed, ending, helpers, drank, atMs);
            placed = helped.placed;
            events.push(...helped.events);
        }

        // (1) the rain: every bed drinks, and a growing one is boosted the
        // way the can would have boosted it. Rain waters a bed without
        // anybody stamping it, so the stamp is written here as well: without
        // it the flower would be three days dry the morning after a storm.
        if (rain) placed = rainedBeds(placed, ending, atMs, planted);

        // (2) growth, at the boundary.
        if (atMs !== null) {
            const settled = settlePlaced(placed, atMs, false);
            placed = settled.placed;
            events.push(...settled.events);
        }

        // (3) pollination, among blooms open since before the ending day.
        const bred = pollinate({
            placed,
            room: options.room,
            tier,
            plotSeed,
            dayKey: next,
            ending,
            endingStart,
            drank,
            blockedGround: options.blockedGround,
            tended: options.tended,
            bonus: helpers.breedBonus +
                (options.seasons ? seasonModifiers(ending).breedBonus : 0) +
                luckyCharmBonus(options.luckyCharm === true),
        });

        const grown: PlacedItem[] = [];
        for (const item of placed) {
            const flower = asFlower(item);
            if (!flower || !planted(flower.state)) {
                grown.push(item);
                continue;
            }
            let state = flower.state;

            // (4) a watered wilt comes back as the bloom it never stopped
            // being (doc 31 §2.1 wilts "frame 0, desaturated" — the plant is
            // intact). After pollination, so it is no parent tonight.
            if (state.stage === 'wilted' && drank(state)) {
                state = { ...state, stage: 'bloom', wateredDay: ending };
                events.push({
                    kind: 'bloomed',
                    instanceId: item.instanceId,
                    species: flower.species,
                    colour: flower.colour,
                    stage: 'bloom',
                    ...(isRadiantGenes(state.genes) ? { radiant: true } : {}),
                });
            }

            // (5) thirst, against the day we are arriving at
            const dry = dryDays(state, next, growMsFor(item.furnitureId));
            if (state.stage === 'wilted' && dry >= BALANCE.flowerDeathDays) {
                events.push({
                    kind: 'died',
                    instanceId: item.instanceId,
                    species: flower.species,
                    colour: flower.colour,
                });
                // Doc 31 §2.1: it "dies to a `Weeds` prop" — the placement
                // survives so the yard keeps its shape and the slot stays
                // yours; what stands in it is weeds until you clear them.
                // The state goes with the flower: weeds have no genes, and a
                // dead plant's genotype left on the row would breed.
                grown.push({
                    instanceId: item.instanceId,
                    furnitureId: WEEDS_FURNITURE_ID,
                    x: item.x,
                    y: item.y,
                    rot: 0,
                    layer: 'floor',
                });
                continue;
            }
            if (state.stage === 'bloom' && dry >= BALANCE.flowerWiltDays) {
                state = { ...state, stage: 'wilted' };
                events.push({
                    kind: 'wilted',
                    instanceId: item.instanceId,
                    species: flower.species,
                    colour: flower.colour,
                });
            }

            grown.push(state === flower.state ? item : { ...item, state });
        }

        for (const child of bred) {
            grown.push(child.item);
            events.push({
                kind: 'seeded',
                instanceId: child.item.instanceId,
                species: child.species,
                colour: child.colour,
                cell: { x: child.item.x, y: child.item.y },
                ...(child.radiant ? { radiant: true } : {}),
            });
        }

        // (5) v2: neglect, measured against the morning we arrive at.
        if (options.weeds) {
            const sprouted = sproutWeeds({
                placed: grown, room: options.room, tier, plotSeed, dayKey: next,
                blockedGround: options.blockedGround,
            });
            for (const weed of sprouted) {
                grown.push(weed.item);
                events.push({
                    kind: 'weeds',
                    instanceId: weed.item.instanceId,
                    species: weed.beside,
                    cell: { x: weed.item.x, y: weed.item.y },
                    ...(weed.clover ? { clover: true } : {}),
                });
            }
        }

        // (6) v2: honey beside a full bed.
        if (helpers.honey) {
            const honey = honeyLeft(grown, options.room.id, plotSeed, next);
            if (honey) events.push(honey);
        }

        for (let index = eventStart; index < events.length; index++) events[index].dayKey = next;
        placed = grown;
        cursor = next;
    }

    // Rain on a bloom changes only its water stamp, with no growth event.
    const changed = placed.length !== options.room.placed.length ||
        placed.some((item, index) => item !== options.room.placed[index]);
    return {
        room: changed ? { ...options.room, placed } : options.room,
        dayKey: target,
        events,
        rainDays,
    };
}

/**
 * Rain over one boundary: every bed planted by the ending day and not yet
 * watered on it drinks — the stamp, and on a growing bed the watered boost at
 * the boundary's instant, as the can gives it once a game day. A crop
 * drinks the same way; it simply has no thirst to save it from.
 */
function rainedBeds(
    placed: PlacedItem[],
    ending: string,
    atMs: number | null,
    planted: (state: FlowerState) => boolean,
): PlacedItem[] {
    return placed.map(item => {
        const state = (asFlower(item) ?? asCrop(item))?.state;
        if (!state || !planted(state) || state.wateredDay === ending) return item;
        return { ...item, state: wateredState(state, item.furnitureId, ending, atMs) };
    });
}

/**
 * `state` watered on `dayKey` at `atMs` (#4607): the stamp, and a growing
 * bed's `wateredBoostHours` within the boost's bound. With no instant (an
 * untrusted clock) or no `plantedAt` yet, the stamp alone: the boost is
 * growth, and only a trusted clock moves growth.
 */
export function wateredState(state: FlowerState, furnitureId: string, dayKey: string, atMs: number | null): FlowerState {
    const stamped: FlowerState = { ...state, wateredDay: dayKey };
    return atMs === null ? stamped : withBoost(stamped, wateredBoostMs(), atMs, growMsFor(furnitureId));
}

// ─── harvest ───

/** What one ripe bed of each crop pays (doc 58 §4.2). */
const CROP_YIELD: Record<CropId, number> = {
    reviver: BALANCE.homeCrops.reviverYield,
};

export interface CropHarvest {
    /** The room with the harvested bed back at `seed`. */
    room: RoomLayout;
    itemId: string;
    qty: number;
}

/**
 * Harvest a ripe crop: what it pays, and the room with the bed replanted.
 *
 * Null when the placement is missing, is not a crop or is not ripe — nothing
 * to harvest is not an error. The reset drops the water stamp and the boost
 * (a fresh mound, planted at `nowMs`) and keeps the birth day. The daily cap and
 * the grant are the caller's (doc 58 §4.2: `home.harvest`, the grant
 * ledger); this is only the rule.
 */
export function harvestCrop(room: RoomLayout, instanceId: string, nowMs: number | null = null): CropHarvest | null {
    const index = room.placed.findIndex(item => item.instanceId === instanceId);
    const crop = index >= 0 ? asCrop(room.placed[index]) : undefined;
    if (!crop || crop.state.stage !== CROP_RIPE_STAGE) return null;

    // Replanted on the spot (#4607): a mound again, growing from `nowMs` (a
    // trusted instant), or from its first trusted settle when there is none.
    const state: FlowerState = { genes: CROP_GENES, stage: 'seed' };
    if (crop.state.birthDay) state.birthDay = crop.state.birthDay;
    if (nowMs !== null) state.plantedAt = Math.max(0, Math.round(nowMs));
    const placed = room.placed.map((item, at) => (at === index ? { ...item, state } : item));
    return { room: { ...room, placed }, itemId: CROPS[crop.crop].itemId, qty: CROP_YIELD[crop.crop] };
}

// ─── pollination ───

interface PollinateOptions {
    placed: readonly PlacedItem[];
    room: RoomLayout;
    tier: number;
    plotSeed: number;
    /** The day the children are BORN on (the morning after the pairing). */
    dayKey: string;
    /** The day that is ENDING: the day a tend mark must be for. */
    ending: string;
    /** When the ending day began: a parent must have been open since (null: no gate). */
    endingStart: number | null;
    drank: (state: FlowerState) => boolean;
    blockedGround?: ReadonlySet<string>;
    /** v2: tend marks, by instance id. */
    tended?: Readonly<Record<string, GardenTendMark>>;
    /** v2: the bonus every attempt gets tonight (Bug residents, the season). */
    bonus: number;
}

/** One seedling `pollinate` dropped. */
interface BredChild {
    item: PlacedItem;
    species: FlowerSpecies;
    colour: FlowerColour;
    radiant: boolean;
}

/**
 * Each watered bloom gets one attempt per day. Adjacent, watered blooms of
 * the same species cross; without an available partner the bloom clones.
 * Parents participate once, including failed attempts. Children start as
 * seeds and cannot participate on their birthday. Every choice uses a private
 * plot/day/parent stream and one draw per helper, independent of combat RNG.
 *
 * v2: the chance is the base plus the pair's best tend bonus (can, visitors)
 * plus `bonus`, through `breedChance`'s cap — the SAME draw, so a garden with
 * no bonus breeds exactly as it did. The radiant roll is a draw on its own
 * stream, made only when a parent starts the radiant chain, so it can never
 * shift what the main stream picks.
 */
function pollinate(options: PollinateOptions): BredChild[] {
    const { placed, room, plotSeed, dayKey, drank, ending, endingStart, tended } = options;

    // A bloom is a parent from the day AFTER it opens: one that opened
    // during the ending day (#4607 settles it at the boundary, just before
    // this) waits a night, as one opened by the morning roll always did. A
    // bloom from before #4607 never said when it opened, and is a parent.
    const openAllDay = (flower: Flower): boolean => {
        const at = bloomedAtMs(flower.state, growMsFor(flower.item.furnitureId));
        return at === null || endingStart === null || at <= endingStart;
    };
    const parents = placed
        .map(item => asFlower(item))
        .filter((flower): flower is Flower => !!flower)
        .filter(flower => flower.state.stage === 'bloom' && drank(flower.state) && openAllDay(flower));
    if (parents.length === 0) return [];

    const cap = roomSlotCap(options.tier, room);
    let used = placed.length;
    const taken = new Set<string>(options.blockedGround);
    const out: BredChild[] = [];
    const usedParents = new Set<string>();
    let counter = 0;

    for (const parent of parents) {
        if (used >= cap || out.length >= BALANCE.flowerSpreadLimit) break;
        if (usedParents.has(parent.item.instanceId)) continue;
        const partners = parents.filter(
            other =>
                other.item.instanceId !== parent.item.instanceId &&
                !usedParents.has(other.item.instanceId) &&
                (FLOWER_SPECIES_DEFS[parent.species].pollenSpecies as readonly string[]).includes(other.species) &&
                flowersTouch(parent.item, other.item),
        );

        // One stream per PAIRING, seeded by the plot, the day and the parent.
        // Not one stream for the whole roll: a per-parent seed means adding a
        // flower to the far side of the yard cannot change what the flowers by
        // the gate did, which is the difference between "reproducible" and
        // "reproducible as long as nothing else moved".
        const rng = mulberry32(
            hashString(`garden:${plotSeed}:${dayKey}:${parent.item.instanceId}`),
        );
        const partner = pick(partners.length ? partners : [parent], rng);

        usedParents.add(parent.item.instanceId);
        usedParents.add(partner.item.instanceId);

        const cells = breedingCells(room, placed, parent.item, partner.item, taken);
        if (cells.length === 0) continue;
        const cell = pick(cells, rng);

        const cloning = partner === parent;
        const pairBonus = Math.max(
            tendBonus(tended?.[parent.item.instanceId], ending),
            cloning ? 0 : tendBonus(tended?.[partner.item.instanceId], ending),
        );
        const base = cloning ? BALANCE.flowerCloneChance : BALANCE.flowerBreedChance;
        if (!chance(breedChance(base, pairBonus + options.bonus), rng)) continue;

        let genes = cloning ? parent.state.genes : crossFlowers(parent.species, parent.state.genes, partner.state.genes, rng);
        const species = parent.species;
        const chain = [parent, partner].some(p =>
            startsRadiantChain(p.species, p.state.genes, tended?.[p.item.instanceId], ending),
        );
        if (
            !isRadiantGenes(genes) &&
            chain &&
            chance(
                BALANCE.gardenV2.radiantChance,
                mulberry32(hashString(`radiant:${plotSeed}:${dayKey}:${parent.item.instanceId}`)),
            )
        ) {
            genes = `${lociOf(genes)}${RADIANT_MARK}`;
        }
        const furnitureId = FLOWER_SPECIES_ROW[species];
        const item: PlacedItem = {
            // A counter, never Date.now() (doc 22 §4) — and namespaced by the
            // day so a reload's identical re-roll produces identical ids
            // rather than a second copy beside the first.
            instanceId: `${furnitureId}-seed-${dayKey}-${counter++}`,
            furnitureId,
            x: cell.x,
            y: cell.y,
            rot: 0,
            layer: 'floor',
            // Planted the instant its birth day began (#4607), so a reload's
            // re-roll plants it at the same instant.
            state: { genes, stage: 'seed', birthDay: dayKey, ...bredPlantedAt(dayKey) },
        };
        taken.add(cellKey(cell.x, cell.y));
        used++;
        out.push({ item, species, colour: flowerColour(species, genes), radiant: isRadiantGenes(genes) });
    }
    return out;
}

/** A bred seed's `plantedAt`: the start of its birth day, or nothing for a key that is not a date. */
function bredPlantedAt(dayKey: string): { plantedAt?: number } {
    const start = dayStartMs(dayKey);
    return start === null ? {} : { plantedAt: start };
}

/**
 * `gameDayStart(dayKey)` in epoch ms, or null, remembered: it bisects over
 * the zone rules, and a catch-up roll asks for two a boundary. A pure
 * function of its key, so one memo per worker is the same answer everywhere.
 */
const DAY_START_MEMO = new Map<string, number | null>();
const DAY_START_MEMO_MAX = 1024;
function dayStartMs(dayKey: string): number | null {
    const known = DAY_START_MEMO.get(dayKey);
    if (known !== undefined) return known;
    const start = gameDayStart(dayKey)?.getTime() ?? null;
    if (DAY_START_MEMO.size >= DAY_START_MEMO_MAX) DAY_START_MEMO.clear();
    DAY_START_MEMO.set(dayKey, start);
    return start;
}

// ─── v2: residents, weeds, honey ───

/**
 * The Grass-type residents' watering round for one night: the `waters`
 * thirstiest flowers that would not drink tonight get a water stamp for the
 * ending day. Thirstiest first (most dry days), a wilted flower before a
 * bloom of the same thirst, then instance id, so the choice is stable. No
 * draw at all: a resident is reliable, which is what makes one worth housing.
 */
function residentsWater(
    placed: PlacedItem[],
    ending: string,
    helpers: GardenHelpers,
    drank: (state: FlowerState) => boolean,
    atMs: number | null,
): { placed: PlacedItem[]; events: GardenEvent[] } {
    const dry = (flower: Flower): number => dryDays(flower.state, ending, growMsFor(flower.item.furnitureId));
    const thirsty = placed
        .map(item => asFlower(item))
        .filter((flower): flower is Flower =>
            !!flower && (!flower.state.birthDay || flower.state.birthDay <= ending) && !drank(flower.state))
        .sort((a, b) =>
            (dry(b) - dry(a)) ||
            (Number(b.state.stage === 'wilted') - Number(a.state.stage === 'wilted')) ||
            a.item.instanceId.localeCompare(b.item.instanceId))
        .slice(0, helpers.waters);
    if (thirsty.length === 0) return { placed, events: [] };
    const by = new Map(thirsty.map((flower, index) => [flower.item.instanceId, helpers.waterers[index]]));
    const events: GardenEvent[] = thirsty.map(flower => ({
        kind: 'helped',
        instanceId: flower.item.instanceId,
        species: flower.species,
        colour: flower.colour,
        by: by.get(flower.item.instanceId),
    }));
    return {
        // The resident's water is the can's: the stamp, and a growing bed's boost.
        placed: placed.map(item => by.has(item.instanceId)
            ? { ...item, state: wateredState(asFlower(item)!.state, item.furnitureId, ending, atMs) }
            : item),
        events,
    };
}

/**
 * The one patch of weeds a placement needs (doc 31 §2.1's `Weeds` prop), or
 * its clover twin (`weeds_clover`), which pays a Lucky Clover when pulled.
 */
function weedsAt(instanceId: string, cell: Cell, clover = false): PlacedItem {
    const furnitureId = clover ? WEEDS_CLOVER_FURNITURE_ID : WEEDS_FURNITURE_ID;
    return { instanceId, furnitureId, x: cell.x, y: cell.y, rot: 0, layer: 'floor' };
}

/**
 * Neglect (v2): each flower `neglectDays` or more dry as of `dayKey` may
 * sprout a weed patch on a free cell beside it, `perRoomPerDay` at most,
 * inside the slot cap. One stream per flower and day, so a weed beside the
 * gate cannot move because a flower by the pond was watered. The season
 * scales the chance (winter grows none).
 *
 * A patch that comes up is a clover patch with `luckyCloverChance` (times
 * the season's `cloverFactor`), drawn from a stream of its own, so the
 * clover never moves a weed and a weed never moves a clover.
 */
function sproutWeeds(options: {
    placed: PlacedItem[];
    room: RoomLayout;
    tier: number;
    plotSeed: number;
    dayKey: string;
    blockedGround?: ReadonlySet<string>;
}): { item: PlacedItem; beside: FlowerSpecies; clover: boolean }[] {
    const rules = BALANCE.gardenV2.weeds;
    const season = seasonModifiers(options.dayKey);
    const odds = rules.chance * season.weedFactor;
    if (odds <= 0) return [];
    const cloverOdds = rules.luckyCloverChance * season.cloverFactor;
    const cap = roomSlotCap(options.tier, options.room);
    let used = options.placed.length;
    const taken = new Set<string>(options.blockedGround);
    const out: { item: PlacedItem; beside: FlowerSpecies; clover: boolean }[] = [];
    const neglected = options.placed
        .map(item => asFlower(item))
        .filter((flower): flower is Flower =>
            !!flower && dryDays(flower.state, options.dayKey, growMsFor(flower.item.furnitureId)) >= rules.neglectDays);
    for (const flower of neglected) {
        if (used >= cap || out.length >= rules.perRoomPerDay) break;
        const rng = mulberry32(hashString(`weeds:${options.plotSeed}:${options.dayKey}:${flower.item.instanceId}`));
        if (!chance(odds, rng)) continue;
        const cells = breedingCells(options.room, options.placed, flower.item, flower.item, taken);
        if (cells.length === 0) continue;
        const cell = pick(cells, rng);
        taken.add(cellKey(cell.x, cell.y));
        used++;
        const cloverRng = mulberry32(hashString(`clover:${options.plotSeed}:${options.dayKey}:${flower.item.instanceId}`));
        const clover = chance(cloverOdds, cloverRng);
        out.push({
            item: weedsAt(`${WEEDS_FURNITURE_ID}-${options.dayKey}-${out.length}`, cell, clover),
            beside: flower.species,
            clover,
        });
    }
    return out;
}

/**
 * Honey (v2): a Combee-line resident leaves Honey beside a room with at
 * least `honeyBlooms` blooms, with `honeyChance` a night. One stream per
 * room and day. The event is the receipt; the service grants the item
 * (`honey:<room>:<day>`, idempotent).
 */
function honeyLeft(placed: readonly PlacedItem[], roomId: string, plotSeed: number, dayKey: string): GardenEvent | null {
    const rules = BALANCE.gardenV2.helpers;
    const blooms = placed.map(item => asFlower(item)).filter((f): f is Flower => !!f && f.state.stage === 'bloom');
    if (blooms.length < rules.honeyBlooms) return null;
    if (!chance(rules.honeyChance, mulberry32(hashString(`honey:${plotSeed}:${dayKey}:${roomId}`)))) return null;
    return { kind: 'honey', instanceId: blooms[0].item.instanceId, species: blooms[0].species, roomId };
}

/** Do two placements touch, diagonals included (the 8-neighbourhood)? */
export function flowersTouch(a: PlacedItem, b: PlacedItem): boolean {
    const defA = getFurnitureDef(a.furnitureId);
    const defB = getFurnitureDef(b.furnitureId);
    if (!defA || !defB) return false;
    const cellsB = footprintCells(defB, b);
    for (const cellA of footprintCells(defA, a)) {
        for (const cellB of cellsB) {
            if (chebyshev(cellA, cellB) <= 1) return true;
        }
    }
    return false;
}

/**
 * Where a child of this pair could land: empty, unblocked floor next to BOTH
 * parents where the room allows it, and next to either when it does not.
 *
 * "Adjacent to the pair" is read as "between them" first — a seedling that
 * appears in the gap the two parents are leaning over is the picture doc 31
 * §2.1 is describing — and widened to "beside one of them" only when the pair
 * is diagonal and shares no free cell, which is otherwise a pairing that
 * could never breed at all.
 *
 * Sorted by row then column, so the candidate list is the same on every
 * client and the seeded pick lands on the same cell.
 */
export function breedingCells(
    room: RoomLayout,
    placed: readonly PlacedItem[],
    a: PlacedItem,
    b: PlacedItem,
    alsoTaken: ReadonlySet<string> = new Set(),
): Cell[] {
    const blocked = roomBlocked({ ...room, placed: [...placed] });
    const occupied = new Set<string>(alsoTaken);
    // The FLOOR layer is what a flower stands on, and one item per layer per
    // cell is the editor's own rule (`validatePlacement`) — a seedling that
    // ignored it would be a piece the editor can never pick up.
    for (const item of placed) {
        const def = getFurnitureDef(item.furnitureId);
        if (!def || def.layer !== 'floor') continue;
        for (const cell of footprintCells(def, item)) occupied.add(cellKey(cell.x, cell.y));
    }

    const near = (item: PlacedItem): Set<string> => {
        const def = getFurnitureDef(item.furnitureId);
        const out = new Set<string>();
        if (!def) return out;
        for (const cell of footprintCells(def, item)) {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    out.add(cellKey(cell.x + dx, cell.y + dy));
                }
            }
        }
        return out;
    };

    const nearA = near(a);
    const nearB = near(b);
    const free = (key: string): boolean => {
        const [x, y] = key.split(',').map(Number);
        if (x < 0 || y < 0 || x >= room.w || y >= room.h) return false;
        if (room.id !== EXTERIOR_ID && isWallCell(room, { x, y })) return false;
        if (occupied.has(key) || blocked.has(key)) return false;
        return true;
    };

    const both = [...nearA].filter(key => nearB.has(key) && free(key));
    const either = both.length > 0 ? both : [...new Set([...nearA, ...nearB])].filter(free);
    return either
        .map(key => {
            const [x, y] = key.split(',').map(Number);
            return { x, y };
        })
        .sort((p, q) => (p.y - q.y) || (p.x - q.x));
}

// ─── the Garden Ledger ───

export interface LedgerUpdate {
    rec: PmdGardenRecord;
    /** Species-colours entered for the first time, in the order seen. */
    firstBlooms: { species: FlowerSpecies; colour: FlowerColour }[];
    /** Yard tickets owed for hybrid first blooms (and, v2, first radiant blooms). */
    tickets: number;
    /** Species whose set completed on THIS update (their Wild row unlocks). */
    completed: FlowerSpecies[];
    /** v2: species whose first radiant flower bloomed on THIS update. */
    firstRadiant: FlowerSpecies[];
}

/**
 * Record what bloomed, exactly once each (doc 31 §2.1's "one entry per
 * species-colour first bloomed, like the fish record").
 *
 * Idempotent by construction: an entry that exists is never rewritten, so
 * re-running the same roll — which a reload does — pays nothing twice. That
 * is the only guard the ticket payout has, and it is the right one: the
 * alternative (a `paid[]` list beside the ledger) would be a second record of
 * the same fact, free to disagree with the first.
 *
 * Nothing here sells anything, and nothing here touches a stat. Doc 31 §2.1:
 * "Nothing sells — bag pressure and the market stay untouched."
 */
export function recordBlooms(
    rec: PmdGardenRecord,
    blooms: readonly { species: FlowerSpecies; colour: FlowerColour; dayKey?: string; radiant?: boolean }[],
    dayKey: string,
): LedgerUpdate {
    const firstBloom = { ...rec.firstBloom };
    const firstBlooms: { species: FlowerSpecies; colour: FlowerColour }[] = [];
    const radiant = { ...(rec.radiant ?? {}) };
    const firstRadiant: FlowerSpecies[] = [];
    let tickets = 0;

    for (const bloom of blooms) {
        // v2: the radiant Ledger is per species, once ever, like a hybrid.
        if (bloom.radiant && !radiant[bloom.species]) {
            radiant[bloom.species] = bloom.dayKey ?? dayKey;
            firstRadiant.push(bloom.species);
            tickets += BALANCE.gardenV2.radiantTickets;
        }
        const key = bloomKey(bloom.species, bloom.colour);
        if (firstBloom[key]) continue;
        firstBloom[key] = bloom.dayKey ?? dayKey;
        firstBlooms.push({ species: bloom.species, colour: bloom.colour });
        if (isHybridColour(bloom.species, bloom.colour)) {
            tickets += BALANCE.flowerHybridTickets;
        }
    }

    const wild = [...rec.wild];
    const completed: FlowerSpecies[] = [];
    for (const bloom of firstBlooms) {
        if (wild.includes(bloom.species)) continue;
        if (!speciesComplete({ ...rec, firstBloom }, bloom.species)) continue;
        wild.push(bloom.species);
        completed.push(bloom.species);
    }

    if (firstBlooms.length === 0 && firstRadiant.length === 0) {
        return { rec, firstBlooms, tickets: 0, completed, firstRadiant };
    }
    return {
        rec: { ...rec, firstBloom, wild, ...(firstRadiant.length ? { radiant } : {}) },
        firstBlooms,
        tickets,
        completed,
        firstRadiant,
    };
}

/** Has every colour of a species been bloomed at least once? */
export function speciesComplete(rec: PmdGardenRecord, species: FlowerSpecies): boolean {
    return FLOWER_SPECIES_DEFS[species].colours.every(
        colour => !!rec.firstBloom[bloomKey(species, colour)],
    );
}

/** One Ledger row, as the Team Log draws it. */
export interface LedgerRow {
    species: FlowerSpecies;
    colour: FlowerColour;
    hybrid: boolean;
    /** The day it first bloomed, or undefined while it is still unknown. */
    day?: string;
}

/**
 * Every species-colour there is, found or not, in species then colour order.
 *
 * The unfound ones are rows too — a collection page that only lists what you
 * have is a page that cannot tell you what is left, which is the whole reason
 * the fish record shows its gaps.
 */
export function ledgerRows(rec: PmdGardenRecord): LedgerRow[] {
    const out: LedgerRow[] = [];
    for (const def of Object.values(FLOWER_SPECIES_DEFS)) {
        // A retired species shows only to a player who grew it: a page of
        // gaps nobody can fill is not a collection.
        if (def.retired && !def.colours.some(colour => rec.firstBloom[bloomKey(def.id, colour)])) continue;
        for (const colour of def.colours) {
            out.push({
                species: def.id,
                colour,
                hybrid: def.hybrids.includes(colour),
                day: rec.firstBloom[bloomKey(def.id, colour)],
            });
        }
    }
    return out;
}

/** The Wild rows this save has earned, for the Wares shelf. */
export function unlockedWildRows(rec: PmdGardenRecord): string[] {
    return rec.wild
        .filter(isFlowerSpecies)
        .filter(species => !FLOWER_SPECIES_DEFS[species].retired)
        .map(wildRowFor)
        .sort();
}
