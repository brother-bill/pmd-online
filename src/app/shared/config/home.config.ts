import { BALANCE } from './balance.config';

/**
 * Home-building tiers (doc 22 §1–§4, T2a). Five tiers as data; only tier 0
 * (the campsite) renders in T2a — tiers 1–4 are listed on the Charter page
 * (T0) as forgotten, with Persian's hint lines, until their tickets land.
 *
 * Gates are pure data evaluated against the local save (doc 21 §6 OFF-1:
 * no gate may read the network).
 */
export type HomeGate =
    /** A story beat on the local save (StoryStateService.hasBeat id). */
    | { kind: 'beat'; beat: string }
    /** Owning the previous tier (loan settled through Persian). */
    | { kind: 'tier'; tier: number };

export interface HomeTierDef {
    id: 'campsite' | 'cabin' | 'house' | 'extension' | 'yard';
    /** 0-based tier index — pmdHome.tier stores this number. */
    tier: 0 | 1 | 2 | 3 | 4;
    unlock: HomeGate;
    /** Persian Bank loan in Poké (0 = free). Numbers live in BALANCE. */
    loanPoke: number;
    /** Display-name i18n key. */
    nameKey: string;
    /** Persian's Charter hint line (T0) — absent for the free tier. */
    hintKey?: string;
}

/**
 * The beat Persian's grant cutscene marks when he hands over the west-road
 * plot (doc 22 §2). It is the campsite's gate AND the scene's own "already
 * played" guard, so it has exactly one writer — see the note on
 * `FeatureGateService`, which used to be a second one.
 */
export const PLOT_GRANT_BEAT = 'square.plot';

export const HOME_TIERS: readonly HomeTierDef[] = [
    {
        id: 'campsite',
        tier: 0,
        unlock: { kind: 'beat', beat: PLOT_GRANT_BEAT },
        loanPoke: 0,
        nameKey: 'story.home.tier0.name',
    },
    {
        id: 'cabin',
        tier: 1,
        unlock: { kind: 'tier', tier: 0 },
        loanPoke: BALANCE.homeLoanTier1,
        nameKey: 'story.home.tier1.name',
        hintKey: 'story.home.persian.tier1.hint',
    },
    {
        id: 'house',
        tier: 2,
        unlock: { kind: 'tier', tier: 1 },
        loanPoke: BALANCE.homeLoanTier2,
        nameKey: 'story.home.tier2.name',
        hintKey: 'story.home.persian.tier2.hint',
    },
    {
        id: 'extension',
        tier: 3,
        unlock: { kind: 'tier', tier: 2 },
        loanPoke: BALANCE.homeLoanTier3,
        nameKey: 'story.home.tier3.name',
        hintKey: 'story.home.persian.tier3.hint',
    },
    {
        id: 'yard',
        tier: 4,
        unlock: { kind: 'tier', tier: 3 },
        loanPoke: BALANCE.homeLoanTier4,
        nameKey: 'story.home.tier4.name',
        hintKey: 'story.home.persian.tier4.hint',
    },
] as const;

/** What a gate evaluates against — everything comes from the local save. */
export interface HomeGateContext {
    hasBeat(beat: string): boolean;
    /** Highest tier owned, -1 when the player has no home yet. */
    ownedTier: number;
}

export function homeGateSatisfied(gate: HomeGate, ctx: HomeGateContext): boolean {
    switch (gate.kind) {
        case 'beat':
            return ctx.hasBeat(gate.beat);
        case 'tier':
            return ctx.ownedTier >= gate.tier;
    }
}

export function homeTier(tier: number): HomeTierDef | undefined {
    return HOME_TIERS.find(t => t.tier === tier);
}
