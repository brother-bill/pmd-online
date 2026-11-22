import type { FlowerColour, FlowerSpecies, FlowerStage } from '../../../shared/config/flower-genetics';
import { flowerColourKey, flowerSpeciesKey } from '../../../shared/config/flower-genetics';
import { HOUR_MS } from '../../../shared/lib/garden/garden-growth';
import { asCrop, asFlower, CROP_RIPE_STAGE, flowerLook } from '../../../shared/lib/garden/garden';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import type { GardenGrowthStatus } from '../services/garden.service';

/**
 * What a bed says when it is inspected (#4607) — a PURE module.
 *
 * Pressing on a flower or a crop bed opens its choice list, and the list's
 * prompt is this line: the plant's name, its stage and the time to its next
 * one, and whether it drank today. "Pink Lavender. Sprout: a bud in about 9
 * hours. Not watered today." The walk-up prompt carries the stage too
 * ("Water · Sprout"). Every word is a key under `story.home.garden.status.*`
 * (or the stage and name keys the garden already has); `plot.scene.ts`
 * resolves them through `renderGardenStatus`.
 */

/** One keyed phrase. A param that is itself a phrase is translated before it is put in. */
export interface GardenStatusPhrase {
    key: string;
    params?: Readonly<Record<string, string | GardenStatusPhrase>>;
}

/** What the bed is, for its name and its words for the top rung. */
export type GardenStatusPlant =
    | { kind: 'flower'; species: FlowerSpecies; colour: FlowerColour }
    | { kind: 'crop'; nameKey: string };

/** The server clock as the status needs it: no time is shown on an untrusted one. */
export interface GardenStatusClock {
    trusted: boolean;
    nowMs: number;
}

/** The stages a bed is still climbing from. */
type GrowingStage = 'seed' | 'sprout' | 'bud';

/**
 * The name of a stage: the garden's own stage words, except that a crop's
 * top rung reads "Ripe" rather than "In bloom".
 */
export function gardenStageKey(stage: FlowerStage, crop: boolean): string {
    if (crop && stage === CROP_RIPE_STAGE) return 'story.home.garden.status.stage-ripe';
    return GARDEN_STAGE_KEYS[stage];
}

/** Spelled out, so the story-key validator can read each one. */
const GARDEN_STAGE_KEYS: Readonly<Record<FlowerStage, string>> = {
    seed: 'story.home.garden.stage.seed',
    sprout: 'story.home.garden.stage.sprout',
    bud: 'story.home.garden.stage.bud',
    bloom: 'story.home.garden.stage.bloom',
    wilted: 'story.home.garden.stage.wilted',
};

/** What the bed will be next, as the end of "Sprout: … in about 9 hours". */
const NEXT_KEYS: Readonly<Record<'sprout' | 'bud' | 'bloom' | 'ripe', string>> = {
    sprout: 'story.home.garden.status.next.sprout',
    bud: 'story.home.garden.status.next.bud',
    bloom: 'story.home.garden.status.next.bloom',
    ripe: 'story.home.garden.status.next.ripe',
};

/**
 * How long until `nextAtMs`, in words. THE rounding rule:
 *
 * - due already (a bed nobody has settled yet): "any moment now";
 * - under an hour: "in under an hour" (never "in about 0 hours");
 * - otherwise the nearest whole hour, half an hour rounding up: "in about an
 *   hour" for 1, "in about N hours" above it. 1 h 29 min is an hour,
 *   1 h 30 min is two, and 20 h is 20.
 */
export function gardenEtaPhrase(remainingMs: number): GardenStatusPhrase {
    if (!(remainingMs > 0)) return { key: 'story.home.garden.status.eta.now' };
    if (remainingMs < HOUR_MS) return { key: 'story.home.garden.status.eta.under-hour' };
    const hours = Math.round(remainingMs / HOUR_MS);
    if (hours <= 1) return { key: 'story.home.garden.status.eta.hour' };
    return { key: 'story.home.garden.status.eta.hours', params: { hours: String(hours) } };
}

function namePhrase(plant: GardenStatusPlant): GardenStatusPhrase {
    const name: GardenStatusPhrase = plant.kind === 'flower'
        ? {
            key: 'story.home.garden.status.flower-name',
            params: { colour: { key: flowerColourKey(plant.colour) }, species: { key: flowerSpeciesKey(plant.species) } },
        }
        : { key: plant.nameKey };
    return { key: 'story.home.garden.status.named', params: { name } };
}

function isGrowing(stage: FlowerStage): stage is GrowingStage {
    return stage === 'seed' || stage === 'sprout' || stage === 'bud';
}

function nextKey(next: FlowerStage, crop: boolean): string {
    if (next === 'bloom') return crop ? NEXT_KEYS.ripe : NEXT_KEYS.bloom;
    return next === 'sprout' ? NEXT_KEYS.sprout : NEXT_KEYS.bud;
}

/**
 * The status line, as its sentences in order: the name, where it stands,
 * and its water. A wilt is one sentence for both of the last two, because
 * its water is the whole of what there is to say about it: dry, tomorrow it
 * is weeds; watered, tomorrow it is a bloom again.
 */
export function gardenStatusLine(
    status: GardenGrowthStatus,
    plant: GardenStatusPlant,
    clock: GardenStatusClock,
): GardenStatusPhrase[] {
    const crop = plant.kind === 'crop';
    const lines: GardenStatusPhrase[] = [namePhrase(plant)];
    const stage: GardenStatusPhrase = { key: gardenStageKey(status.stage, crop) };
    if (status.stage === 'wilted') {
        lines.push({ key: status.watered ? 'story.home.garden.status.wilted-watered' : 'story.home.garden.status.wilted' });
        return lines;
    }
    if (isGrowing(status.stage) && status.nextStage) {
        if (!clock.trusted || status.nextAtMs === null) {
            lines.push({ key: 'story.home.garden.status.no-clock', params: { stage } });
        } else {
            lines.push({
                key: 'story.home.garden.status.growing',
                params: {
                    stage,
                    next: { key: nextKey(status.nextStage, crop) },
                    eta: gardenEtaPhrase(status.nextAtMs - clock.nowMs),
                },
            });
        }
    } else {
        lines.push({ key: 'story.home.garden.status.stage-only', params: { stage } });
    }
    lines.push({ key: status.watered ? 'story.home.garden.status.watered' : 'story.home.garden.status.not-watered' });
    return lines;
}

/** The bed a placement is, for `gardenStatusLine`; null for anything that is not one. */
export function gardenStatusPlant(item: PlacedItem, cropNameKey: string): GardenStatusPlant | null {
    const flower = asFlower(item);
    if (flower) return { kind: 'flower', species: flower.species, colour: flower.colour };
    return asCrop(item) ? { kind: 'crop', nameKey: cropNameKey } : null;
}

/** Translate one phrase, its nested params first. */
export function renderGardenPhrase(
    phrase: GardenStatusPhrase,
    t: (key: string, params?: Record<string, string>) => string,
): string {
    if (!phrase.params) return t(phrase.key);
    const params: Record<string, string> = {};
    for (const [name, value] of Object.entries(phrase.params)) {
        params[name] = typeof value === 'string' ? value : renderGardenPhrase(value, t);
    }
    return t(phrase.key, params);
}

/** The whole line, its sentences joined by a space. */
export function renderGardenStatus(
    phrases: readonly GardenStatusPhrase[],
    t: (key: string, params?: Record<string, string>) => string,
): string {
    return phrases.map(phrase => renderGardenPhrase(phrase, t)).join(' ');
}

/**
 * The walk-up prompt over a bed that takes water: "Water · Sprout",
 * "Watered · In bloom", "Water (wilting) · Wilting". The verb half reads a
 * flower's water off `flowerLook` (as its drawn mark does, so the prompt can
 * never say "Watered" over a bed drawn dry), and a crop's off its own stamp.
 * Null for anything that is not a flower or a crop.
 */
export function gardenWaterPrompt(item: PlacedItem, gardenDay: string | undefined): GardenStatusPhrase | null {
    const flower = flowerLook(item, gardenDay);
    const crop = flower ? undefined : asCrop(item);
    let stage: FlowerStage;
    let damp: boolean;
    if (flower) {
        ({ stage, damp } = flower);
    } else if (crop) {
        stage = crop.state.stage;
        damp = !!gardenDay && crop.state.wateredDay === gardenDay;
    } else {
        return null;
    }
    const verb = damp
        ? 'story.home.interact.verb.water-done'
        : stage === 'wilted' ? 'story.home.interact.verb.water-wilted' : 'story.home.interact.verb.water';
    return {
        key: 'story.home.garden.status.prompt',
        params: { verb: { key: verb }, stage: { key: gardenStageKey(stage, !flower) } },
    };
}
