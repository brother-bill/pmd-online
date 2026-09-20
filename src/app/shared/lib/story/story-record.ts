/**
 * The versioned story record (doc 35 §8).
 *
 * The record lives on the profile as `profile.story`. It is a freeform object
 * in the RxDB schema and a `.passthrough()` object in `PmdStoryRecordSchema`
 * (pmd-contracts), which is what lets this module add fields without an RxDB
 * schema version, a contracts change or an api-time redeploy.
 *
 * THE RULE THAT MAKES THIS SAFE (doc 35 §8): the campaign layer adds
 * SCHEDULING state, never TRUTH state. Whether a beat has happened is, and
 * stays, `beats['spine.<id>'] === true`. Nothing here can re-show a beat a
 * player has seen, because "seen" is not stored here at all.
 */
import type { GateSnapshot } from '../progression/gate';
import type { StoryCampaign } from './campaign';
import { isCampaignComplete, isCampaignStarted } from './campaign';

/** Bumped when the record's SHAPE changes, not when content is added. */
export const STORY_RECORD_VERSION = 2;

/** Per-campaign scheduling state. Every field is optional and defaults sanely. */
export interface StoryCampaignState {
    /** beatId → qualifying moments waited at its home (doc 35 §2.2 step 3). */
    waiting?: Record<string, number>;
    /** beatId → times the player dismissed its push (doc 35 §3). */
    deferred?: Record<string, number>;
    /** ISO stamp — first beat of this campaign played. */
    startedAt?: string;
    /** ISO stamp — campaign first observed complete. */
    completedAt?: string;
}

export interface StoryCampaignsRecord {
    /** Moments remaining before another PUSH may land (doc 35 §5 brake 2). */
    rest: number;
    byId: Record<string, StoryCampaignState>;
}

/**
 * The record as this client understands it. `beats`/`choices`/`witnessed` are
 * unchanged from v1; `v` and `campaigns` are the v2 additions.
 *
 * Unknown keys are not modelled here but ARE preserved: every function in
 * this module spreads what it was given (doc 35 §8.3).
 */
export interface StoryRecordV2 {
    v: number;
    beats: Record<string, boolean>;
    choices: Record<string, string>;
    witnessed: Record<string, boolean>;
    campaigns: StoryCampaignsRecord;
}

/** The v1 shape (and the shape a brand-new save has). */
export interface StoryRecordV1 {
    beats?: Record<string, boolean>;
    choices?: Record<string, string>;
    witnessed?: Record<string, boolean>;
}

export function emptyCampaignsRecord(): StoryCampaignsRecord {
    return { rest: 0, byId: {} };
}

function asRecord<T>(value: unknown): Record<string, T> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? ({ ...(value as Record<string, T>) })
        : {};
}

/**
 * Read the campaigns container out of a raw record, defaulting every field.
 * Tolerant on purpose: a hand-edited save, a truncated sync blob or a field
 * written by a client that spells `rest` differently must leave the player
 * with a working story, not a crash on hub entry.
 */
export function campaignsRecordOf(raw: unknown): StoryCampaignsRecord {
    const source = (raw as { campaigns?: unknown } | null | undefined)?.campaigns;
    if (typeof source !== 'object' || source === null) return emptyCampaignsRecord();
    const container = source as { rest?: unknown; byId?: unknown };
    const rest = typeof container.rest === 'number' && container.rest > 0 ? container.rest : 0;
    const byIdRaw = asRecord<unknown>(container.byId);
    const byId: Record<string, StoryCampaignState> = {};
    for (const [id, state] of Object.entries(byIdRaw)) {
        byId[id] = campaignStateOf(state);
    }
    return { rest, byId };
}

export function campaignStateOf(raw: unknown): StoryCampaignState {
    if (typeof raw !== 'object' || raw === null) return {};
    const state = raw as StoryCampaignState;
    const out: StoryCampaignState = {
        waiting: asRecord<number>(state.waiting),
        deferred: asRecord<number>(state.deferred),
    };
    if (typeof state.startedAt === 'string') out.startedAt = state.startedAt;
    if (typeof state.completedAt === 'string') out.completedAt = state.completedAt;
    return out;
}

/** The record's version — absent means v1, the shape that shipped first. */
export function storyRecordVersion(raw: unknown): number {
    const v = (raw as { v?: unknown } | null | undefined)?.v;
    return typeof v === 'number' && Number.isFinite(v) ? v : 1;
}

/**
 * v1 → v2, on READ (doc 35 §8.1). Pure, idempotent and lossless:
 *
 *  - It spreads whatever it was handed, so fields this client has never heard
 *    of survive a round-trip through it (doc 35 §8.3).
 *  - A record already at or ABOVE this version is returned untouched — an
 *    older client must never migrate a newer record down.
 *  - It back-fills NOTHING about which beats have played. It does not need
 *    to: the beats are already in `beats`, and that is the only place the
 *    director looks. A save mid-Act-1 therefore needs no migration at all to
 *    keep its progress, which is the property that makes this safe.
 *
 * `campaigns` and `stamp` are separated so that the stamping pass (which
 * needs a registry and a snapshot) is optional — a migration must be able to
 * run before the registry is populated.
 */
export function migrateStoryRecord<T extends object>(raw: T | null | undefined): T & StoryRecordV2 {
    const source = (raw ?? {}) as Record<string, unknown>;
    const version = storyRecordVersion(source);
    const base = {
        ...source,
        beats: asRecord<boolean>(source['beats']),
        choices: asRecord<string>(source['choices']),
        witnessed: asRecord<boolean>(source['witnessed']),
    } as T & StoryRecordV2;

    if (version >= STORY_RECORD_VERSION) {
        // Already current (or newer): keep the version it declares and only
        // normalise the container so readers can rely on its shape.
        base.v = version;
        base.campaigns = campaignsRecordOf(source);
        return base;
    }
    base.v = STORY_RECORD_VERSION;
    base.campaigns = campaignsRecordOf(source);
    return base;
}

/**
 * Seed `startedAt`/`completedAt` from the beats already present (doc 35 §8.2).
 *
 * Derived, therefore idempotent, therefore safe to run on every read: a save
 * that finished Act 1 before campaigns existed reads as complete on the first
 * frame, and its post-main campaigns are available at the next hub entry
 * rather than after some invisible re-trigger.
 *
 * Returns the SAME object when nothing changed, so a caller can skip the
 * write — the story record is on the profile, and a write per hub entry that
 * changes nothing is a write per hub entry.
 */
export function stampCampaignMilestones(
    record: StoryCampaignsRecord,
    campaigns: readonly StoryCampaign[],
    snapshot: GateSnapshot,
    nowIso: string,
): StoryCampaignsRecord {
    let changed = false;
    const byId = { ...record.byId };
    for (const campaign of campaigns) {
        const state = byId[campaign.id] ?? {};
        let next = state;
        if (next.startedAt === undefined && isCampaignStarted(campaign, snapshot)) {
            next = { ...next, startedAt: nowIso };
        }
        if (next.completedAt === undefined && isCampaignComplete(campaign, snapshot)) {
            next = { ...next, completedAt: nowIso };
        }
        if (next !== state) {
            byId[campaign.id] = next;
            changed = true;
        }
    }
    return changed ? { ...record, byId } : record;
}

/** One campaign's state, defaulted — never returns undefined. */
export function campaignState(
    record: StoryCampaignsRecord,
    campaignId: string,
): StoryCampaignState {
    return record.byId[campaignId] ?? {};
}

export function beatWaiting(state: StoryCampaignState, beatId: string): number {
    return state.waiting?.[beatId] ?? 0;
}

export function beatDeferrals(state: StoryCampaignState, beatId: string): number {
    return state.deferred?.[beatId] ?? 0;
}
