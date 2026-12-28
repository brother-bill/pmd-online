import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { crowdSlots, type ArenaLayout, type Stand } from './colosseum-layout';

/**
 * Who sits where in the stands, and how each one moves (owner 2026-10-27:
 * "we don't need so many rows of a crowd … maybe halve the amount of
 * audience members … add some more variance too like legendaries or
 * shinies … you can just make them hop up and down without animating as
 * long as it feels nice").
 *
 * Pure, and THE one plan both pictures draw: the 2D crowd
 * (`ColosseumCrowd`) seats it into its GPU layers, and the 3D view reads the
 * same plan through its source, so a shiny Eevee in the second row is the
 * same Eevee in both.
 *
 * - **Half the seats** (`CROWD_FILL`), the front tiers first: the camera
 *   looks at the pit, so the rows by the pit wall stay packed and the back
 *   thins out to a few stragglers (`crowdSeats`).
 * - **Most bodies hold one frame** and move only by a smooth bob or hop
 *   (`crowdTraits`); a small share plays its real Idle loop.
 * - **Guests, seeded per bout** (`crowdCast`): a few species wear their
 *   shiny coat here and there, and now and then a legendary or a mythical
 *   takes a front seat.
 * - **The starter's fans** (doc 64 §17.3, a Renown look): a block of the
 *   north stand's front seats wears one species, when the scene asks.
 */

/** The common crowd: small and common, one Idle sheet each. */
export const CROWD_SPECIES = [
    'Pikachu', 'Eevee', 'Meowth', 'Psyduck', 'Machop', 'Marill',
    'Jigglypuff', 'Teddiursa', 'Phanpy', 'Wooper', 'Zigzagoon', 'Shinx',
    'Bidoof', 'Pidgey', 'Rattata', 'Oddish', 'Poliwag', 'Sentret',
] as const;

/**
 * The rare guests: legendaries and mythicals small enough to sit among the
 * crowd without hiding a stand (no Lugia across six seats).
 */
export const CROWD_LEGENDS = [
    'Mew', 'Celebi', 'Jirachi', 'Manaphy', 'Shaymin', 'Victini',
    'Meloetta', 'Keldeo', 'Diancie', 'Hoopa', 'Marshadow', 'Zeraora',
    'Magearna', 'Latias', 'Latios', 'Uxie', 'Mesprit', 'Azelf',
    'Raikou', 'Entei', 'Suicune', 'Darkrai', 'Cobalion', 'Virizion',
] as const;

/** The share of the seats `crowdSlots` packs that a stand fills. */
export const CROWD_FILL = 0.5;
/** A partial tier takes this share of what is left; the next tier back takes the same of the rest. */
const TAPER = 0.65;
/** Species that wear a shiny coat in a bout, and the chance a seat of one does. */
const SHINY_SPECIES_PER_BOUT = 3;
const SHINY_CHANCE = 1 / 6;
/** A legend's own chance of being shiny. */
const LEGEND_SHINY_CHANCE = 1 / 10;
/**
 * Legends only take the north stand's front tiers, this far apart at least
 * (world px): the camera always shows them, while the scoreboard covers the
 * south stand's front through a bout.
 */
const LEGEND_ROWS = 2;
const LEGEND_SPACING_PX = 140;
/** A legend is bigger than a Pikachu: the seats either side of it stay empty (world px). */
const LEGEND_ELBOW_PX = 15;
/** How many of the starter's fans sit together. */
export const CROWD_FANS = 8;
/** Two fans this far apart at most still sit side by side (world px): an aisle or a legend's place is wider. */
const FAN_GAP_PX = 20;
/** The share of the common crowd that plays its real Idle loop; the rest hold one frame. */
export const CROWD_ANIMATED_SHARE = 0.14;

/** A seat to fill: where, which tier, which stand, and its stable draw. */
export interface CrowdSeat {
    x: number;
    y: number;
    row: number;
    pick: number;
    stand: Stand;
}

/**
 * Half the seats `crowdSlots` packs, per stand, the front tiers first: each
 * tier fills whole while the stand's budget lasts, then the next takes
 * `TAPER` of what is left (a seeded scatter, not a pattern), and so on back,
 * so a stand ends in a few stragglers rather than a hard edge.
 */
export function crowdSeats(layout: Pick<ArenaLayout, 'strips'>, spacingPx: number): CrowdSeat[] {
    const out: CrowdSeat[] = [];
    for (const stand of ['north', 'south', 'west', 'east'] as const) {
        const tiers = layout.strips
            .filter(s => s.stand === stand)
            .sort((a, b) => a.row - b.row)
            .map(strip => ({ row: strip.row, slots: crowdSlots(strip, spacingPx) }));
        const total = tiers.reduce((n, t) => n + t.slots.length, 0);
        let budget = Math.round(total * CROWD_FILL);
        tiers.forEach(({ row, slots }, i) => {
            if (budget <= 0) return;
            const last = i === tiers.length - 1;
            const take = budget >= slots.length ? slots.length : last ? budget : Math.min(slots.length, Math.ceil(budget * TAPER));
            budget -= take;
            const kept = take === slots.length ? slots : scatter(slots, take, hashString(`${stand}:${row}`));
            for (const s of kept) out.push({ x: s.x, y: s.y, pick: s.pick, row, stand });
        });
    }
    // Back to front: the lower body on screen is the nearer one.
    return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

/** `take` of `items`, a seeded draw, in their own order. */
function scatter<T>(items: readonly T[], take: number, seed: number): T[] {
    const rnd = mulberry32(seed);
    const order = items.map((_, i) => ({ i, k: rnd() }));
    order.sort((a, b) => a.k - b.k);
    const keep = new Set(order.slice(0, take).map(o => o.i));
    return items.filter((_, i) => keep.has(i));
}

export type CrowdTemper = 'bob' | 'hop' | 'breathe' | 'stand' | 'sit';

/** A body's seeded traits (pure: `crowdTraits`). */
export interface CrowdTraits {
    temper: CrowdTemper;
    /** Plays its real Idle loop; otherwise it holds the loop's first frame. */
    animated: boolean;
    /** A full bob or hop (up and back), ms. */
    periodMs: number;
    /** Its height, world px (0: still). */
    amp: number;
    /** Phase offset, 0..1. */
    phase: number;
    /** Idle frame time, ms (an animated body). */
    frameMs: number;
    /** Ms between glances to a neighbour (0: never). */
    glanceEveryMs: number;
}

/**
 * A body's traits from its seat's pick. 50% bob (an eased sine), 22% hop
 * (a parabola, a body bouncing on its toes), 14% only breathe, 8% stand tall
 * and still, 6% sit low; every period, height and phase differs, and
 * `CROWD_ANIMATED_SHARE` of them play their Idle loop as well.
 */
export function crowdTraits(pick: number): CrowdTraits {
    const rnd = mulberry32((pick * 2654435761) | 0);
    const roll = rnd();
    const temper: CrowdTemper = roll < 0.5 ? 'bob' : roll < 0.72 ? 'hop' : roll < 0.86 ? 'breathe' : roll < 0.94 ? 'stand' : 'sit';
    const periodMs = temper === 'bob' ? 1000 + rnd() * 1000 : temper === 'hop' ? 560 + rnd() * 300 : 1800 + rnd() * 1200;
    const amp = temper === 'bob' ? 1 + rnd() * 1.2 : temper === 'hop' ? 1.5 + rnd() * 1.5 : temper === 'breathe' ? 0.6 : 0;
    return {
        temper,
        animated: rnd() < CROWD_ANIMATED_SHARE,
        periodMs,
        amp,
        phase: rnd(),
        frameMs: 120 + rnd() * 160,
        glanceEveryMs: rnd() < 0.3 ? 5000 + rnd() * 14000 : 0,
    };
}

/** Rise and fall of one bob or hop at `t` (0..1 of its period), 0 on the seat, 1 at the top. */
export function liftShape(temper: CrowdTemper, t: number): number {
    const u = t - Math.floor(t);
    if (temper === 'hop') return 4 * u * (1 - u);
    return (1 - Math.cos(2 * Math.PI * u)) / 2;
}

/** A cheer ripples out from the action at this speed (world px a ms). */
export const RIPPLE_PX_PER_MS = 0.45;

/** Ms a cheer takes to reach a body `dx` world px from the action. */
export function rippleDelayMs(dx: number): number {
    return Math.round(Math.abs(dx) / RIPPLE_PX_PER_MS);
}

/** Where a whole-bowl cheer (no point on the sand) starts on each stand, ms. */
export const CHEER_STAND_ORDER_MS: Record<Stand, number> = { north: 0, east: 90, south: 180, west: 270 };

/** One body's part in a cheer of `share` (0..1): when it goes up, how long a hop takes, how high. */
export interface CheerHop {
    delayMs: number;
    hopMs: number;
    amp: number;
}

/** A cheer is two hops; each is a parabola, higher for a bigger moment. */
export const CHEER_HOPS = 2;

export function cheerHop(traits: CrowdTraits, x: number, stand: Stand, share: number, atX?: number): CheerHop {
    const delayMs = (atX === undefined ? CHEER_STAND_ORDER_MS[stand] : rippleDelayMs(x - atX)) + cheerJitterMs(traits);
    return { delayMs, hopMs: cheerHopMs(traits), amp: Math.max(CHEER_MIN_AMP, cheerScale(traits) * cheerBaseAmp(share)) };
}

/** A body's own lag behind the wave, ms, so a row never rises as one. */
export const cheerJitterMs = (traits: CrowdTraits): number => (traits.phase * 160) | 0;

/** The lowest cheer hop (world px): even a sitter's shows. */
export const CHEER_MIN_AMP = 1.5;

/** A moment's base cheer height (world px): a bigger moment, a bigger hop. */
export const cheerBaseAmp = (share: number): number => 3 + 6 * share;

/** One cheer hop, up and down, ms: each body its own spring. */
export const cheerHopMs = (traits: CrowdTraits): number => Math.round(320 + traits.phase * 160);

/** A body's cheer height per unit of the moment's base height: its temper and its own spring. */
export function cheerScale(traits: CrowdTraits): number {
    // Sitters bounce least; those standing tall bounce most.
    const temper = traits.temper === 'sit' ? 0.5 : traits.temper === 'stand' ? 1.3 : 1;
    return temper * (0.75 + 0.5 * traits.phase);
}

/** One body in the plan. */
export interface CrowdBody extends CrowdSeat {
    species: string;
    shiny: boolean;
    /** A legendary or a mythical guest. */
    legend: boolean;
    traits: CrowdTraits;
}

/** One sheet the plan needs loaded: a species in a coat. */
export interface CrowdSheetNeed {
    species: string;
    shiny: boolean;
}

export interface CrowdPlan {
    /** Changes whenever a seat or a coat does (the 3D view rebuilds on it). */
    key: string;
    bodies: CrowdBody[];
    /** Every (species, coat) pair the bodies wear, commons first. */
    sheets: CrowdSheetNeed[];
}

/** Whether a sheet is one every bout's stands wear (`CROWD_SPECIES` in their usual coat); any other is a guest's. */
export const isCommonSheet = (need: CrowdSheetNeed): boolean => !need.shiny && (CROWD_SPECIES as readonly string[]).includes(need.species);

export const crowdSheetKey = (need: CrowdSheetNeed): string => `${need.species}${need.shiny ? ':shiny' : ''}`;

/**
 * The bout's crowd: the seats' own commons (a seat's species is its stable
 * pick, so the stands do not reshuffle between bouts), then the guests,
 * drawn from `seed` alone (the same bout seats the same guests on every
 * device and every visit):
 *
 * - `SHINY_SPECIES_PER_BOUT` species wear a shiny coat on about one seat in
 *   six of theirs;
 * - 0–2 legends (20% none, 50% one, 30% two; the Finale one more) in the
 *   north stand's front tiers, the seats at their elbows left empty.
 *
 * `fans` then dresses `CROWD_FANS` commons in one species (`fanSeats`). It
 * draws nothing from `seed`, so everybody else is who they would have been.
 */
export function crowdCast(
    seats: readonly CrowdSeat[],
    seed: number,
    opts: { finale?: boolean; fans?: { species: string; shiny?: boolean } | null } = {},
): CrowdPlan {
    const rnd = mulberry32(seed ^ 0x63726f77);
    const shinyFrom = new Set<string>();
    while (shinyFrom.size < Math.min(SHINY_SPECIES_PER_BOUT, CROWD_SPECIES.length)) {
        shinyFrom.add(CROWD_SPECIES[Math.floor(rnd() * CROWD_SPECIES.length)]!);
    }
    const roll = rnd();
    const legendCount = (roll < 0.2 ? 0 : roll < 0.7 ? 1 : 2) + (opts.finale ? 1 : 0);
    // Legends: the north stand's front tiers, spread out.
    const legendSeats: CrowdSeat[] = [];
    const candidates = seats.filter(s => s.row < LEGEND_ROWS && s.stand === 'north');
    for (let tries = 0; legendSeats.length < legendCount && tries < 40 && candidates.length > 0; tries++) {
        const s = candidates[Math.floor(rnd() * candidates.length)]!;
        if (legendSeats.some(l => Math.abs(l.x - s.x) < LEGEND_SPACING_PX)) continue;
        legendSeats.push(s);
    }
    const legendNames: string[] = [];
    while (legendNames.length < legendSeats.length) {
        const name = CROWD_LEGENDS[Math.floor(rnd() * CROWD_LEGENDS.length)]!;
        if (!legendNames.includes(name)) legendNames.push(name);
    }
    const legendShiny = legendSeats.map(() => rnd() < LEGEND_SHINY_CHANCE);
    const elbow = (s: CrowdSeat) =>
        legendSeats.some(l => l !== s && l.stand === s.stand && l.row === s.row && Math.abs(l.x - s.x) <= LEGEND_ELBOW_PX);

    const bodies: CrowdBody[] = [];
    for (const s of seats) {
        const li = legendSeats.indexOf(s);
        if (li >= 0) {
            const traits = crowdTraits(s.pick);
            bodies.push({ ...s, species: legendNames[li]!, shiny: legendShiny[li]!, legend: true, traits: { ...traits, animated: true } });
            continue;
        }
        if (elbow(s)) continue;
        const species = CROWD_SPECIES[s.pick % CROWD_SPECIES.length]!;
        const shiny = shinyFrom.has(species) && mulberry32(Math.imul(s.pick ^ seed, 0x85ebca6b))() < SHINY_CHANCE;
        bodies.push({ ...s, species, shiny, legend: false, traits: crowdTraits(s.pick) });
    }
    const fans = opts.fans ? { species: opts.fans.species, shiny: !!opts.fans.shiny } : null;
    if (fans) for (const b of fanSeats(bodies)) Object.assign(b, fans);
    const needs = new Map<string, CrowdSheetNeed>();
    for (const species of CROWD_SPECIES) needs.set(crowdSheetKey({ species, shiny: false }), { species, shiny: false });
    for (const b of bodies) needs.set(crowdSheetKey(b), { species: b.species, shiny: b.shiny });
    const key = `${seed}:${seats.length}:${bodies.length}${fans ? `:${crowdSheetKey(fans)}` : ''}`;
    return { key, bodies, sheets: [...needs.values()] };
}

/**
 * The fans' seats: `CROWD_FANS` commons side by side in the north stand's
 * front tier, as near its middle as they fit. Where an aisle or a legend
 * breaks every row of that many, the tightest one.
 */
function fanSeats(bodies: readonly CrowdBody[]): CrowdBody[] {
    const front = bodies.filter(b => b.stand === 'north' && b.row === 0).sort((a, b) => a.x - b.x);
    const commons = front.filter(b => !b.legend);
    if (commons.length <= CROWD_FANS) return commons;
    const middle = (front[0]!.x + front.at(-1)!.x) / 2;
    const blocks = Array.from({ length: commons.length - CROWD_FANS + 1 }, (_, i) => {
        const block = commons.slice(i, i + CROWD_FANS);
        const gap = Math.max(FAN_GAP_PX, ...block.slice(1).map((b, j) => b.x - block[j]!.x));
        return { block, gap, off: Math.abs((block[0]!.x + block.at(-1)!.x) / 2 - middle) };
    });
    return blocks.reduce((best, b) => (b.gap < best.gap || (b.gap === best.gap && b.off < best.off) ? b : best)).block;
}

/** The seed a bout's crowd is cast from: its matchup's id, or the pit before one is staged. */
export function crowdSeed(matchupId: string | null, pit: { w: number; h: number }): number {
    return hashString(matchupId ?? `pit:${pit.w}x${pit.h}`);
}
