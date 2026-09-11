import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { SaveService } from '../save/save.service';
import type { PmdRosterEntry, PmdStoryRecord } from '../database/database.service';
import { PARTNER_CANDIDATES } from '../../../shared/config/partner-registry';

/** A story-cast member resolved to live roster data (evolution-safe). */
export interface StoryCastMember {
    rosterId: string;
    species: string;
    dexNo: number;
    /** Display name — `species.<slug>` i18n key when present, else the species. */
    name: string;
}

export interface StoryCast {
    hero: StoryCastMember;
    partner: StoryCastMember;
}

const EMPTY_RECORD: PmdStoryRecord = { beats: {}, choices: {}, witnessed: {} };

/**
 * The story record as stored on a profile, with every map present. Pure and
 * synchronous so it can run INSIDE a `mutateProfile` critical section — every
 * write here spreads the record it read, and a beat marked from one scene
 * while another marks a choice would otherwise erase it.
 */
function storyRecordOf(profile: { story?: PmdStoryRecord }): PmdStoryRecord {
    return {
        beats: profile.story?.beats ?? {},
        choices: profile.story?.choices ?? {},
        witnessed: profile.story?.witnessed ?? {},
    };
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
    act1: ['awakening-anthony', 'bell-response', 'bidoof-savings'],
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

    // ─── beats ───

    async hasBeat(beat: string): Promise<boolean> {
        const record = await this.record();
        return record.beats[`spine.${beat}`] === true;
    }

    async markBeat(beat: string): Promise<void> {
        await this.save.mutateProfile(current => {
            const record = storyRecordOf(current);
            return {
                patch: {
                    story: { ...record, beats: { ...record.beats, [`spine.${beat}`]: true } },
                },
                result: null,
            };
        });
        // Flat mirror for legacy/simple gates: 'act1.awakening' → 'act1-awakening'
        await this.save.setStoryFlag(beat.replace(/\./g, '-'));
    }

    // ─── choices (doc 13 §8: tone / ripples / vows — lines change, routes never) ───

    async getChoice(choiceId: string): Promise<string | null> {
        const record = await this.record();
        return record.choices[`spine.${choiceId}`] ?? null;
    }

    async setChoice(choiceId: string, optionKey: string): Promise<void> {
        await this.save.mutateProfile(current => {
            const record = storyRecordOf(current);
            return {
                patch: {
                    story: {
                        ...record,
                        choices: { ...record.choices, [`spine.${choiceId}`]: optionKey },
                    },
                },
                result: null,
            };
        });
    }

    // ─── cast (doc 13 §13: recorded, not inferred) ───

    /**
     * The story cast — hero (quiz starter) + Partner (post-quiz pick),
     * resolved to live roster entries so evolution and renames are free.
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
            );
            partner = roster.find(r => r.id === partnerId) ?? candidate;
        }

        return { hero: this.member(hero), partner: this.member(partner) };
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
            await this.save.updateProfile({ story: { ...EMPTY_RECORD }, storyFlags: {} });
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
                    story: {
                        beats: keep(record.beats, k => k.startsWith(beatPrefix)),
                        choices: keep(
                            record.choices,
                            k => k.startsWith(`spine.${scope}-`) || scopedChoices.includes(k),
                        ),
                        witnessed: keep(record.witnessed, k => k.startsWith(beatPrefix)),
                    },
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

    /** Read-only view of the record — writers use `storyRecordOf` in-lock. */
    private async record(): Promise<PmdStoryRecord> {
        return storyRecordOf(await this.save.getProfile());
    }

    private member(entry: PmdRosterEntry): StoryCastMember {
        return {
            rosterId: entry.id,
            species: entry.species,
            dexNo: entry.dexNo,
            name: this.speciesName(entry.species),
        };
    }
}
