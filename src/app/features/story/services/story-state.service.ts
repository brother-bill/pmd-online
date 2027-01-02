import { Injectable, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { StoryLanternSchema, type StoryLantern } from '@singularity/pmd-contracts';
import { SaveService } from '../../../core/services/save/save.service';
import { UnlockLedgerStore } from '../../../core/services/unlock-ledger/unlock-ledger.store';
import type { PmdProfile, PmdRosterEntry, PmdStoryRecord } from '../../../core/services/database/database.service';
import { PARTNER_CANDIDATES } from '../config/partner-registry';
import type { GateSnapshot } from '../../../shared/lib/progression-gate/gate';
import type { StoryCampaign } from '../lib/campaign';
import type {
    StoryCampaignsRecord,
    StoryRecordV2,
} from '../lib/story-record';
import {
    emptyCampaignsRecord,
    migrateStoryRecord,
    stampCampaignMilestones,
} from '../lib/story-record';
import { storyClockChoiceId, storyClockClearChoiceId } from '../lib/campaign';
import type { StoryCastCoat } from '../lib/story-cast-coat';
import { NIB_NAME_RETURNED_BEAT, NIB_NICKNAME_CHOICE_ID, nibName } from '../lib/nib-name';
import { spotSeedOf } from '../../../shared/lib/sprites/spot-seed';
import { storyNamesOf } from '../lib/story-names';
import type { StoryNameRole, StoryNames } from '../lib/story-names';
import { checkNickname, validNickname } from '../../../shared/lib/team/pokemon-nickname';

/**
 * A story-cast member resolved to live roster data (evolution-safe). Hand it
 * to `spriteVariantFor` for its body: it carries every field a coat is read
 * from (`StoryCastCoat`), each absent when the roster entry has none.
 */
export interface StoryCastMember extends StoryCastCoat {
    rosterId: string;
    species: string;
    dexNo: number;
    /** What the story calls this ROLE (`story-names.ts`), not the Pokémon's own nickname. */
    name: string;
    /** The member's coat: a shiny hero is shiny in their own cutscenes. */
    shiny: boolean;
}

/** A hero + Partner pair — the shape `StoryScript` speaks through. */
export interface StoryCastPair {
    hero: StoryCastMember;
    partner: StoryCastMember;
}

/**
 * The story cast, two ways (owner 2026-09-23). Every consumer picks one on
 * purpose, and the default is `current`:
 *
 *  - `current` — who the player is fielding NOW: party slot 0 is the hero,
 *    slot 1 the Partner. A leader swap or a new partner re-casts every
 *    cutscene and portrait with it; before this, boss cutscenes kept showing
 *    the quiz starter after a swap.
 *  - `original` — the recorded anchors (doc 13 §13): the quiz starter (the
 *    body the human woke up in) and the one-time post-quiz Partner pick.
 *    Only for lines that are genuinely ABOUT them — the awakening, or the
 *    Partner noticing you look different.
 *
 * Both pairs carry the same two names, the story's own (owner 2027-01-02,
 * `story-names.ts`): a new leader takes over the protagonist's name for the
 * scene, and keeps its own nickname everywhere else.
 *
 * Read from this client's own save, so in a shared boss cutscene every
 * client casts its own leader, under its own story names.
 */
export interface StoryCast {
    original: StoryCastPair;
    current: StoryCastPair;
}

/**
 * The record as this client stores it: the contract's named fields plus the
 * v2 additions (doc 35 §8.1). The contract schema is `.passthrough()`, so the
 * extra keys survive a round-trip through api-time without a redeploy — but
 * its TYPE is narrowed to the named fields, hence this intersection.
 */
type StoredStoryRecord = PmdStoryRecord & StoryRecordV2;

const EMPTY_RECORD: StoredStoryRecord = {
    v: 2,
    beats: {},
    choices: {},
    witnessed: {},
    campaigns: emptyCampaignsRecord(),
} as StoredStoryRecord;

/**
 * The story record as stored on a profile, with every map present and the
 * version migrated forward (doc 35 §8). Pure and synchronous so it can run
 * INSIDE a `mutateProfile` critical section — every write here spreads the
 * record it read, and a beat marked from one scene while another marks a
 * choice would otherwise erase it.
 *
 * Migration on READ, not on write: a save restored from a cloud blob or
 * imported from a peer is migrated the moment it is looked at, rather than
 * the next time it happens to be written.
 */
function storyRecordOf(profile: { story?: PmdStoryRecord }): StoredStoryRecord {
    return migrateStoryRecord(profile.story) as StoredStoryRecord;
}

/**
 * Widen back to the contract type for a profile patch. A function rather than
 * an inline literal on purpose: an object literal carrying `v`/`campaigns`
 * would trip excess-property checking against `PmdStoryRecord`, and silencing
 * that with a cast at every call site is how one of them ends up casting away
 * a real mistake.
 */
function toStored(record: StoredStoryRecord): PmdStoryRecord {
    return record;
}

/** Legacy one-shot flags that predate the structured record, by act scope. */
const LEGACY_FLAGS_BY_SCOPE: Record<string, string[]> = {
    act1: ['team-alakazam-intro', 'act1-castswap-said'],
};

/**
 * Choice ids carry no act prefix (doc 15 §0: `choice.spine.bidoof-savings`),
 * so act-scoped resets need this map to find them.
 */
const CHOICES_BY_SCOPE: Record<string, string[]> = {
    act1: ['awakening-anthony', 'square-anthony-name', 'bell-response', 'bidoof-savings', 'mt-blaze-quarrel'],
};

/**
 * Structured story persistence (doc 14 §8): beats, choices and the recorded
 * story cast behind one API, mirrored to flat `storyFlags` kebab booleans
 * for legacy gates. Beat ids are passed WITHOUT the `spine.` prefix
 * (`act1.awakening`); the record stores `spine.act1.awakening` and mirrors
 * the flat flag `act1-awakening`.
 */
@Injectable({ providedIn: 'root' })
export class StoryStateService {
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);
    private readonly unlockLedger = inject(UnlockLedgerStore);

    private readonly _revision = signal(0);
    /**
     * Bumped each time a beat or a choice has been written. Nothing reads the
     * record through it — it only says "re-read": the square re-picks what
     * its townsfolk say when it moves (`HubWorldScene.refreshTownsfolkLines`),
     * because a story scene there records its choice AFTER it ends.
     */
    readonly revision = this._revision.asReadonly();

    // ─── beats ───

    async hasBeat(beat: string): Promise<boolean> {
        const record = await this.record();
        return record.beats[`spine.${beat}`] === true;
    }

    /** How many beats this save has seen, and the one marked last (a beat's key is added as it is marked); for the bug report. */
    async beatsSeen(): Promise<{ readonly last: string | null; readonly seen: number }> {
        const { beats } = await this.record();
        const seen = Object.keys(beats).filter(beat => beats[beat]);
        return { last: seen.at(-1) ?? null, seen: seen.length };
    }

    async markBeat(beat: string, owned: () => boolean = () => true): Promise<void> {
        if (!owned()) return;
        const already = await this.hasBeat(beat);
        if (!owned()) return;
        let applied = false;
        const audited = await this.save.mutateProfile(current => {
            // The profile writer may be queued behind another mutation. Check
            // visit/account/save ownership again at the commit boundary.
            if (!owned()) return { patch: {}, result: null };
            applied = true;
            const record = storyRecordOf(current);
            return {
                patch: {
                    story: toStored({
                        ...record,
                        beats: { ...record.beats, [`spine.${beat}`]: true },
                    }),
                    // Flat mirror for legacy/simple gates. Commit it alongside
                    // the canonical beat so a retired visit cannot split them.
                    storyFlags: {
                        ...current.storyFlags,
                        [beat.replace(/\./g, '-')]: true,
                    },
                },
                // The profile as it stood inside the lock, so the audit row
                // below describes the beats that were set BEFORE this one —
                // and the instant the beat was set, stamped before the write
                // lands. Every other grant path audits BEFORE it persists;
                // this one cannot (it needs the in-lock profile), so without
                // the stamp its row was dated after the snapshot read below,
                // and any row written in between — a region the beat opened,
                // whose snapshot already lists it — sorted ahead of the beat
                // and was flagged `snapshot-unsupported` for it.
                result: already ? null : { profile: current, at: new Date().toISOString() },
            };
        });
        if (!applied) return;
        this._revision.update(n => n + 1);
        // Beats gate regions, dungeons and town features (doc 21 §2.1), so a
        // beat is an unlock and gets an audit row (owner 2026-09-21). Only the
        // FIRST time: `markBeat` is idempotent and several story flows call it
        // again on re-entry, and a ledger that recorded the repeats would bury
        // the one row that meant something. Recording is best-effort by
        // contract — a failure here must never leave the beat unmarked.
        if (audited) {
            await this.unlockLedger.record(
                'story-beat',
                beat,
                await this.unlockLedger.snapshot(audited.profile),
                { occurredAt: audited.at },
            );
        }
    }

    /**
     * Take one beat back out of the record, with its flat mirror flag. The
     * story browser's flag editor (Dev tools → Story → Story browser) is
     * the only caller: a played beat is never un-played in the game, and the
     * editor only ever runs on its throwaway dev slot.
     */
    async unmarkBeat(beat: string): Promise<void> {
        await this.save.mutateProfile(current => {
            const record = storyRecordOf(current);
            const beats = { ...record.beats };
            delete beats[`spine.${beat}`];
            const storyFlags = { ...current.storyFlags };
            delete storyFlags[beat.replace(/\./g, '-')];
            return { patch: { story: toStored({ ...record, beats }), storyFlags }, result: null };
        });
        this._revision.update(n => n + 1);
    }

    // ─── key scenes witnessed (doc 68 §3.8) ───

    /**
     * Has this client seen a key scene to its end, solo or as a guest?
     * Stored as `witnessed['spine.<beat>']`, the map the record has carried
     * since v1, so no schema or contract change.
     */
    async hasWitnessed(beat: string): Promise<boolean> {
        const record = await this.record();
        return record.witnessed[`spine.${beat}`] === true;
    }

    /**
     * Record a key scene as witnessed. Idempotent, and it never touches
     * `beats`: witnessing someone else's scene as a guest counts toward the
     * act (doc 68 §3.8) but does not play the beat in this save.
     */
    async markWitnessed(beat: string, owned: () => boolean = () => true): Promise<void> {
        if (!owned()) return;
        let applied = false;
        await this.save.mutateProfile(current => {
            if (!owned()) return { patch: {}, result: null };
            const record = storyRecordOf(current);
            if (record.witnessed[`spine.${beat}`] === true) return { patch: {}, result: null };
            applied = true;
            return {
                patch: {
                    story: toStored({
                        ...record,
                        witnessed: { ...record.witnessed, [`spine.${beat}`]: true },
                    }),
                },
                result: null,
            };
        });
        if (applied) this._revision.update(n => n + 1);
    }

    // ─── story clock (doc 68 §3.7: the game day a clock-anchor beat played on) ───

    /**
     * Every recorded play day, beatId → `YYYY-MM-DD`. Stored in the
     * `choices` map under `clock.<beatId>` (`storyClockChoiceId`): a string
     * map the freeform `profile.story` object already carries, so Jirachi's
     * Week needs no RxDB schema version and no contracts change.
     */
    async clockDays(): Promise<Record<string, string>> {
        const record = await this.record();
        const prefix = `spine.${storyClockChoiceId('')}`;
        const days: Record<string, string> = {};
        for (const [key, value] of Object.entries(record.choices)) {
            if (key.startsWith(prefix) && typeof value === 'string') days[key.slice(prefix.length)] = value;
        }
        return days;
    }

    /**
     * Record (or, with null, forget) the game day a beat played on. The
     * first day wins: a beat replayed on a later day keeps its first stamp,
     * or a replay would push the next Jirachi day back. Forgetting the day
     * forgets a clear recorded after it too (`markClearedAfter`): the story
     * browser unplays a day this way, and a clear from before it was unplayed
     * must not bring the next day forward once it plays again.
     */
    async setClockDay(beat: string, dayKey: string | null, opts: { overwrite?: boolean } = {}, owned: () => boolean = () => true): Promise<void> {
        if (!owned()) return;
        const key = `spine.${storyClockChoiceId(beat)}`;
        await this.save.mutateProfile(current => {
            if (!owned()) return { patch: {}, result: null };
            const record = storyRecordOf(current);
            const choices = { ...record.choices };
            if (dayKey === null) {
                delete choices[key];
                delete choices[`spine.${storyClockClearChoiceId(beat)}`];
            } else if (choices[key] === undefined || opts.overwrite) choices[key] = dayKey;
            else return { patch: {}, result: null };
            return { patch: { story: toStored({ ...record, choices }) }, result: null };
        });
        this._revision.update(n => n + 1);
    }

    /**
     * Record that a full dungeon clear finished after each of `anchors`
     * played (owner 2026-12-06, #5705: a clear brings the next Jirachi day
     * forward). Stored under `clock-clear.<beatId>`
     * (`storyClockClearChoiceId`), value the game day of the clear. The
     * first clear wins, as `setClockDay`'s first day does: a later clear
     * changes nothing. Inside the profile write lock, like every story write.
     */
    async markClearedAfter(anchors: readonly string[], dayKey: string, owned: () => boolean = () => true): Promise<void> {
        if (!owned() || anchors.length === 0) return;
        const applied = await this.save.mutateProfile(current => {
            if (!owned()) return { patch: {}, result: false };
            const record = storyRecordOf(current);
            const choices = { ...record.choices };
            let changed = false;
            for (const anchor of anchors) {
                const key = `spine.${storyClockClearChoiceId(anchor)}`;
                if (choices[key] !== undefined) continue;
                choices[key] = dayKey;
                changed = true;
            }
            if (!changed) return { patch: {}, result: false };
            return { patch: { story: toStored({ ...record, choices }) }, result: true };
        });
        if (applied) this._revision.update(n => n + 1);
    }

    // ─── choices (doc 13 §8: tone / ripples / vows — lines change, routes never) ───

    async getChoice(choiceId: string): Promise<string | null> {
        const record = await this.record();
        return record.choices[`spine.${choiceId}`] ?? null;
    }

    /**
     * The params every story line may use beyond `{{player}}` and
     * `{{partner}}`: `{{nib}}`, the nickname from A3-4a (`nib-name.ts`).
     * The script builders and the square's chatter pass it.
     */
    async storyParams(): Promise<Record<string, string>> {
        const choice = await this.getChoice(NIB_NICKNAME_CHOICE_ID);
        const returned = await this.hasBeat(NIB_NAME_RETURNED_BEAT);
        return { nib: nibName(choice, key => String(this.trans.instant(key)), returned) };
    }

    async setChoice(choiceId: string, optionKey: string): Promise<void> {
        await this.save.mutateProfile(current => {
            const record = storyRecordOf(current);
            return {
                patch: {
                    story: toStored({
                        ...record,
                        choices: { ...record.choices, [`spine.${choiceId}`]: optionKey },
                    }),
                },
                result: null,
            };
        });
        this._revision.update(n => n + 1);
    }

    /** A confirmed local NPC answer; the caller owns the Database save barrier.
     * Recheck in the queued profile mutator, not only before the asynchronous call. */
    async setChoiceOwned(choiceId: string, optionKey: string, owned: () => boolean): Promise<boolean> {
        const recorded = await this.save.mutateProfile(current => {
            if (!owned()) return { patch: {}, result: false };
            const record = storyRecordOf(current);
            return { patch: { story: toStored({ ...record,
                choices: { ...record.choices, [`spine.${choiceId}`]: optionKey },
            }) }, result: true };
        });
        if (recorded && owned()) this._revision.update(n => n + 1);
        return recorded && owned();
    }

    // ─── the player's lantern (doc 92 §6: the story save's lantern field, this save slot's) ───

    /**
     * The lantern this save slot holds, or null for none (or one this build
     * cannot read). Nothing in the story reads it (doc 92 §2.3): the wall
     * and the festival offer do.
     */
    async lantern(): Promise<StoryLantern | null> {
        const parsed = StoryLanternSchema.safeParse((await this.record()).lantern);
        return parsed.success ? parsed.data : null;
    }

    /**
     * Rewrite the lantern from the one stored, inside the save's lock: `next`
     * gets what is there now and answers the record to keep, or `undefined`
     * to write nothing. Resolves what was written, or null when nothing was.
     */
    async updateLantern(next: (current: StoryLantern | null) => StoryLantern | undefined): Promise<StoryLantern | null> {
        return this.save.mutateProfile(current => {
            const record = storyRecordOf(current);
            const parsed = StoryLanternSchema.safeParse(record.lantern);
            const lantern = next(parsed.success ? parsed.data : null);
            if (lantern === undefined) return { patch: {}, result: null };
            return { patch: { story: toStored({ ...record, lantern }) }, result: lantern };
        });
    }

    // ─── cast (doc 13 §13: recorded, not inferred) ───

    /**
     * The story cast (see `StoryCast`): the recorded pair — hero (quiz
     * starter) + Partner (post-quiz pick) — and the pair in the party now,
     * both resolved to live roster entries so evolution and renames are free.
     * Backfills the profile stamps once for saves that predate them
     * (oldest roster entry = hero; oldest partner-registry species = Partner).
     * Returns null when no cast is resolvable yet (pre-quiz, empty roster) —
     * story scenes simply wait for the next hub visit.
     */
    async cast(): Promise<StoryCast | null> {
        const [profile, roster] = await Promise.all([
            this.save.getProfile(),
            this.save.getRoster(),
        ]);
        if (roster.length === 0) return null;

        const byAge = [...roster].sort((a, b) =>
            (a.recruitedAt ?? '').localeCompare(b.recruitedAt ?? ''),
        );

        // Each backfill claims its anchor inside the lock and reports back the
        // id that WON — a second `cast()` racing the first (two scenes waking
        // on the same hub entry) must not stamp a different hero than the one
        // it then goes on to describe.
        let hero = roster.find(r => r.id === profile.heroRosterId);
        if (!hero) {
            const candidate = byAge[0];
            const heroId = await this.save.mutateProfile(current =>
                current.heroRosterId
                    ? { patch: {}, result: current.heroRosterId }
                    : { patch: { heroRosterId: candidate.id }, result: candidate.id },
                { housekeeping: true },
            );
            hero = roster.find(r => r.id === heroId) ?? candidate;
        }

        let partner = roster.find(r => r.id === profile.partnerRosterId);
        if (!partner) {
            const heroId = hero.id;
            const candidate =
                byAge.find(
                    r => r.id !== heroId && PARTNER_CANDIDATES.includes(r.species),
                ) ?? byAge.find(r => r.id !== heroId);
            if (!candidate) return null; // solo roster — no Partner yet
            const partnerId = await this.save.mutateProfile(current =>
                current.partnerRosterId
                    ? { patch: {}, result: current.partnerRosterId }
                    : { patch: { partnerRosterId: candidate.id }, result: candidate.id },
                { housekeeping: true },
            );
            partner = roster.find(r => r.id === partnerId) ?? candidate;
        }

        return this.castOf(profile, roster, hero, partner);
    }

    /**
     * The same cast `cast()` resolves, read only: an anchor this save has not
     * stamped yet is chosen the way `cast()` would choose it, and NOT
     * written. For a reader that must never touch the save (the scene
     * ledger's replay, R86). Null when `cast()` would be.
     */
    async peekCast(): Promise<StoryCast | null> {
        const [profile, roster] = await Promise.all([this.save.getProfile(), this.save.getRoster()]);
        if (roster.length === 0) return null;
        const { hero, partner } = this.anchorsOf(profile, roster);
        return hero && partner ? this.castOf(profile, roster, hero, partner) : null;
    }

    // ─── the story's own two names (doc 13 §13, `story-names.ts`) ───

    /**
     * What the story calls its two leads, and what each name would be without
     * the player's own. Read only. Null until there is a hero and a Partner
     * to take a default from, as `cast()` is.
     */
    async storyNames(): Promise<StoryNames | null> {
        const [profile, roster] = await Promise.all([this.save.getProfile(), this.save.getRoster()]);
        const { hero, partner } = this.anchorsOf(profile, roster);
        if (!hero || !partner) return null;
        const own = storyNamesOf(profile.story);
        const reading = (role: StoryNameRole, entry: PmdRosterEntry) => {
            const byDefault = this.memberName(entry);
            return { name: own[role] ?? byDefault, own: own[role] ?? null, byDefault };
        };
        return { player: reading('player', hero), partner: reading('partner', partner) };
    }

    /**
     * The protagonist's name alone, for a scene the leader stands in for both
     * leads (`leaderStandIn`): a save with no Partner yet has no cast, and
     * still has this. Null with an empty roster.
     */
    async protagonistName(): Promise<string | null> {
        const [profile, roster] = await Promise.all([this.save.getProfile(), this.save.getRoster()]);
        const { hero } = this.anchorsOf(profile, roster);
        return storyNamesOf(profile.story).player ?? (hero ? this.memberName(hero) : null);
    }

    /**
     * Name the two leads; null (or an empty field) goes back to the default.
     * The nickname rule, both or neither: false, and nothing written, when
     * either is refused. With both cleared the record holds no `names` at
     * all. The caller marks the save dirty for sync.
     */
    async setStoryNames(names: Readonly<Record<StoryNameRole, string | null>>): Promise<boolean> {
        const player = checkNickname(names.player ?? '');
        const partner = checkNickname(names.partner ?? '');
        if (!player.ok || !partner.ok) return false;
        const kept = {
            ...(player.nickname ? { player: player.nickname } : {}),
            ...(partner.nickname ? { partner: partner.nickname } : {}),
        };
        await this.save.mutateProfile(current => {
            const { names: _former, ...record } = storyRecordOf(current);
            const next = Object.keys(kept).length > 0 ? { ...record, names: kept } : record;
            return { patch: { story: toStored(next as StoredStoryRecord) }, result: null };
        });
        // The square's townsfolk say `{{player}}` and `{{partner}}` too: they re-read.
        this._revision.update(n => n + 1);
        return true;
    }

    /**
     * What one of the team's Pokémon is called for itself: the player's
     * nickname for it (owner 2026-12-06), else its species through i18n. Its
     * name OUTSIDE the story (a camp resident, the dojo's level brief), and
     * the default of the story's two names when the original pair is asked.
     * A story scene names its leads by role instead (`cast()`,
     * `protagonistName`), never with this.
     */
    memberName(entry: Pick<PmdRosterEntry, 'species' | 'nickname'>): string {
        return validNickname(entry.nickname) ?? this.speciesName(entry.species);
    }

    /** Species display name through i18n (doc 13 §14 rule 5), species fallback. */
    speciesName(species: string): string {
        const key = `species.${species.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        const value = this.trans.instant(key);
        return typeof value === 'string' && value !== key ? value : species;
    }

    // ─── dev reset (doc 15 §2 item 2: story testing at act scale) ───

    /**
     * Wipe story beats/choices/flags — roster, bag and dungeon progress stay.
     * `scope` limits the wipe to one act or arc prefix ('act1', 'rascal');
     * omitted = everything, including quest-written flags.
     */
    async resetStory(scope?: string): Promise<void> {
        if (!scope) {
            // A full wipe names both keys outright, so the merge inside the
            // lock is enough — nothing here is derived from a prior read.
            await this.save.updateProfile({
                story: toStored({ ...EMPTY_RECORD, campaigns: emptyCampaignsRecord() }),
                storyFlags: {},
            });
            return;
        }
        const beatPrefix = `spine.${scope}.`;
        const flagPrefix = `${scope}-`;
        const legacy = LEGACY_FLAGS_BY_SCOPE[scope] ?? [];
        const scopedChoices = (CHOICES_BY_SCOPE[scope] ?? []).map(id => `spine.${id}`);
        const keep = <T>(source: Record<string, T>, drop: (key: string) => boolean) =>
            Object.fromEntries(Object.entries(source).filter(([k]) => !drop(k)));
        // A scoped reset keeps everything outside the scope, so it must filter
        // the record and the flags as they are inside the lock.
        await this.save.mutateProfile(current => {
            const record = storyRecordOf(current);
            return {
                patch: {
                    story: toStored({
                        ...record,
                        beats: keep(record.beats, k => k.startsWith(beatPrefix)),
                        choices: keep(
                            record.choices,
                            k =>
                                k.startsWith(`spine.${scope}-`) ||
                                k.startsWith(`spine.${storyClockChoiceId(scope)}.`) ||
                                k.startsWith(`spine.${storyClockClearChoiceId(scope)}.`) ||
                                scopedChoices.includes(k),
                        ),
                        witnessed: keep(record.witnessed, k => k.startsWith(beatPrefix)),
                        // The scheduling state for the campaign of the same
                        // name goes with it — a reset that left `deferred`
                        // behind would replay Act 1 with its pushes already
                        // spent, which is the one thing a story reset is for.
                        campaigns: {
                            ...record.campaigns,
                            rest: 0,
                            byId: keep(record.campaigns.byId, k => k === scope),
                        },
                    }),
                    storyFlags: keep(
                        current.storyFlags,
                        k => k.startsWith(flagPrefix) || legacy.includes(k),
                    ),
                },
                result: null,
            };
        });
    }

    // ─── internals ───

    // ─── campaign scheduling state (doc 35 §8) ───

    /**
     * The campaigns container, migrated forward on read. Scheduling state
     * only: whether a beat has PLAYED is `beats`, and nothing here can
     * contradict it (doc 35 §8).
     */
    async campaignsRecord(): Promise<StoryCampaignsRecord> {
        return (await this.record()).campaigns;
    }

    /**
     * Replace the campaigns container. The read happens inside the lock —
     * the caller computed `next` from its own earlier read, and a beat marked
     * by another scene in between must survive this write.
     */
    async setCampaignsRecord(
        next: StoryCampaignsRecord,
        owned: () => boolean = () => true,
    ): Promise<void> {
        await this.save.mutateProfile(current => owned()
            ? {
                patch: { story: toStored({ ...storyRecordOf(current), campaigns: next }) },
                result: null,
            }
            : { patch: {}, result: null });
    }

    /**
     * Seed `startedAt`/`completedAt` from the beats already present
     * (doc 35 §8.2). Derived and idempotent, so it is safe to call on every
     * hub entry; it writes nothing when nothing changed.
     */
    async stampCampaignMilestones(
        snapshot: GateSnapshot,
        campaigns: readonly StoryCampaign[],
        nowIso: string = new Date().toISOString(),
        owned: () => boolean = () => true,
    ): Promise<void> {
        await this.save.mutateProfile(current => {
            if (!owned()) return { patch: {}, result: null };
            const record = storyRecordOf(current);
            const campaignsRecord = stampCampaignMilestones(
                record.campaigns,
                campaigns,
                snapshot,
                nowIso,
            );
            if (campaignsRecord === record.campaigns) return { patch: {}, result: null };
            return {
                patch: { story: toStored({ ...record, campaigns: campaignsRecord }) },
                result: null,
            };
        });
    }

    // ─── internals ───

    /** Read-only view of the record — writers use `storyRecordOf` in-lock. */
    private async record(): Promise<StoredStoryRecord> {
        return storyRecordOf(await this.save.getProfile());
    }

    /**
     * The recorded pair, read only: an anchor this save has not stamped yet
     * is chosen the way `cast()` chooses it. `hero` is missing only with an
     * empty roster, `partner` also with a roster of one.
     */
    private anchorsOf(
        profile: Pick<PmdProfile, 'heroRosterId' | 'partnerRosterId'>,
        roster: readonly PmdRosterEntry[],
    ): { hero?: PmdRosterEntry; partner?: PmdRosterEntry } {
        const byAge = [...roster].sort((a, b) => (a.recruitedAt ?? '').localeCompare(b.recruitedAt ?? ''));
        const hero = roster.find(r => r.id === profile.heroRosterId) ?? byAge[0];
        const partner =
            roster.find(r => r.id === profile.partnerRosterId) ??
            byAge.find(r => r.id !== hero?.id && PARTNER_CANDIDATES.includes(r.species)) ??
            byAge.find(r => r.id !== hero?.id);
        return { hero, partner };
    }

    /** Both pairs, each member under its ROLE's name: the player's own, else the original member's. */
    private castOf(
        profile: Pick<PmdProfile, 'story'>,
        roster: readonly PmdRosterEntry[],
        hero: PmdRosterEntry,
        partner: PmdRosterEntry,
    ): StoryCast {
        const own = storyNamesOf(profile.story);
        const names = {
            hero: own.player ?? this.memberName(hero),
            partner: own.partner ?? this.memberName(partner),
        };
        const named = (pair: { hero: PmdRosterEntry; partner: PmdRosterEntry }): StoryCastPair => ({
            hero: this.member(pair.hero, names.hero),
            partner: this.member(pair.partner, names.partner),
        });
        return { original: named({ hero, partner }), current: named(this.currentPair(roster, hero, partner)) };
    }

    /**
     * The party as it stands: slot 0 speaks as the hero, slot 1 as the
     * Partner. A solo party has no slot 1, so the Partner is whichever of the
     * recorded pair is not leading — the story Partner, still on the roster
     * (it cannot be released), or the quiz starter when the player leads
     * AS the story Partner. Story scenes are written for two voices, and a
     * stranger from storage would be a worse stand-in than either.
     */
    private currentPair(
        roster: readonly PmdRosterEntry[],
        originalHero: PmdRosterEntry,
        originalPartner: PmdRosterEntry,
    ): { hero: PmdRosterEntry; partner: PmdRosterEntry } {
        const hero = roster.find(r => r.partySlot === 0) ?? originalHero;
        const partner =
            roster.find(r => r.partySlot === 1 && r.id !== hero.id) ??
            (hero.id === originalPartner.id ? originalHero : originalPartner);
        return { hero, partner };
    }

    private member(entry: PmdRosterEntry, name: string): StoryCastMember {
        // A Spinda saved before seeds derives its spots from its roster id, which a cast member does not carry as `id`.
        const spotSeed = spotSeedOf(entry);
        return {
            rosterId: entry.id,
            species: entry.species,
            dexNo: entry.dexNo,
            name,
            shiny: entry.shiny === true,
            ...(entry.arrivedAs ? { arrivedAs: entry.arrivedAs } : {}),
            ...(entry.forme ? { forme: entry.forme, moves: entry.moves } : {}),
            ...(entry.look ? { look: entry.look } : {}),
            ...(spotSeed !== null ? { spotSeed } : {}),
            ...(entry.gender ? { gender: entry.gender } : {}),
        };
    }
}
