import { Injectable, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { hubVisitorForDayKey } from '@singularity/pmd-contracts';
import { SaveService } from '../../../core/services/save/save.service';
import { StoryStateService } from './story-state.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { dayKeyWeekday } from '../../../shared/lib/time/day-key';
import { PARTY_POST_KEEPERS, partyPostKeeper } from '../../../shared/lib/party-post-keeper/party-post-keeper';
import { NIB_NAME_RETURNED_BEAT, NIB_NICKNAME_CHOICE_ID, nibName } from '../lib/nib-name';
import {
    HUB_CHATTER,
    chatterLineKeys,
    chatterSpeakerAt,
    eligibleChatter,
    hubCast,
    pickChatter,
    suppressedChatterIds,
} from '../../../shared/config/town/hub-chatter';
import type {
    ChatterConditions,
    ChatterDef,
    ChatterHistoryEntry,
    ChatterState,
    HubCastId,
} from '../../../shared/config/town/hub-chatter';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';

/** One resolved line of an exchange, ready to float over its speaker. */
export interface ChatterLine {
    speaker: HubCastId;
    text: string;
}

/** A selected entry with its prose resolved — what the hub scene stages. */
export interface ChatterPlay {
    id: string;
    lines: readonly ChatterLine[];
}

/** A line the player was actually shown, for the Team Log's readable copy. */
export interface OverheardLine {
    speaker: HubCastId;
    speakerName: string;
    text: string;
}

/** How much history the suppression rules can ever look at. */
const HISTORY_CAP = 32;

/**
 * The ambient layer's brain (doc 20 §5): what the town is allowed to say
 * right now, which of it was said recently, and what the player has already
 * overheard this session.
 *
 * Everything here is LOCAL — the RxDB profile and roster, the pure tables in
 * `hub-chatter.ts`, and the device clock for the day key. There is no server
 * read in the ambient layer at all, so there is no offline fallback to author:
 * an offline player hears the same town, argued about in the same order, and
 * a failed read makes the square quiet rather than broken (`refresh()` can
 * only ever leave `state` null, and a null state says nothing).
 *
 * The scene owns presentation and timers; this service owns eligibility,
 * selection and the log. Both halves are pure enough to test without Phaser.
 */
@Injectable({ providedIn: 'root' })
export class HubChatterService {
    private readonly save = inject(SaveService);
    private readonly storyState = inject(StoryStateService);
    private readonly trans = inject(TranslationService);
    private readonly serverClock = inject(ServerClock);
    private readonly crashReports = inject(CrashReportService);

    /** Snapshot minus presence, rebuilt per hub entry; null = say nothing. */
    private snapshot: ChatterConditions | null = null;
    /** Game day key of the snapshot — half of the deterministic seed. */
    private dayKey = '';
    /** Interpolation params injected into every line ({{player}} and friends). */
    private params: Record<string, string> = {};
    /** What the town has said, newest last. */
    private history: ChatterHistoryEntry[] = [];
    /** Times each speaker pair has spoken this session — the seed's `round`. */
    private readonly rounds = new Map<string, number>();

    private readonly _overheard = signal<readonly OverheardLine[]>([]);
    /**
     * Session log of everything the player was shown, oldest first. Bubbles
     * are on a timer and live on a canvas no screen reader can reach, so this
     * is the channel that makes the layer WCAG-safe: the Team Log's town page
     * renders it, and nothing ambient is ever only readable in a bubble.
     */
    readonly overheard = this._overheard.asReadonly();

    private readonly _hushed = signal(false);
    /**
     * The town holding its tongue: nothing new is picked and an exchange in
     * flight stops at its next line. Only the test API sets it (dev and e2e
     * builds; `__pmdTestApi.hushChatter`), so a probe that measures what is
     * on screen owns the square for the duration instead of hoping nobody
     * talks; `resetGame` lifts it. Nothing in the game calls `hush`.
     */
    readonly hushed = this._hushed.asReadonly();

    hush(on: boolean): void {
        this._hushed.set(on);
    }

    /**
     * Rebuild the condition snapshot from the local save. Call on hub entry
     * and whenever something that gates a line may have changed (a station
     * dialog closing, a story beat landing). Never throws: a read that fails
     * leaves the town silent, which is a thing towns do.
     *
     * `dayKey` is the game day the town is talking on — the server clock's,
     * so two players in the square hear the same day.
     */
    async refresh(dayKey: string = this.serverClock.gameDay()): Promise<boolean> {
        try {
            const read = await this.read(dayKey);
            this.dayKey = dayKey;
            this.params = read.params;
            this.snapshot = read.conditions;
            return true;
        } catch (error) {
            // The square stays quiet.
            this.crashReports.reportRejection('hub-chatter/snapshot')(error);
            this.snapshot = null;
            return false;
        }
    }

    /**
     * The same condition snapshot, read fresh and handed back rather than
     * kept: what a townsfolk's gated line sets (`square-pois.ts`) are judged
     * against, so a `requires` means one thing on a bubble and on a talk.
     * Null when the save cannot be read — only an ungated set plays then.
     * Leaves this service's own snapshot, history and rounds alone.
     */
    async conditions(
        dayKey: string = this.serverClock.gameDay(),
    ): Promise<ChatterConditions | null> {
        try {
            return (await this.read(dayKey)).conditions;
        } catch (error) {
            // Only ungated lines.
            this.crashReports.reportRejection('hub-chatter/conditions')(error);
            return null;
        }
    }

    private async read(
        dayKey: string,
    ): Promise<{ conditions: ChatterConditions; params: Record<string, string> }> {
        const [profile, party, cast] = await Promise.all([
            this.save.getProfile(),
            this.save.getParty(),
            this.storyState.cast(),
        ]);
        const record = profile.story ?? { beats: {}, choices: {}, witnessed: {} };
        // `standing` is doc 20 §7 class 2 — declared by the content model,
        // written by nobody yet. The record schema is passthrough, so a
        // future writer needs no migration and this reader no change.
        const standing = (record as { standing?: Record<string, number> }).standing ?? {};
        return {
            params: {
                team: profile.teamName ?? '',
                player: cast?.current.hero.name ?? '',
                partner: cast?.current.partner.name ?? '',
                // `{{nib}}`, the nickname from A3-4a (doc 70 §4a: townsfolk use it).
                // "Nib" again after A4-7a (doc 71 §12).
                nib: nibName(
                    stripChoicePrefix(record.choices)[NIB_NICKNAME_CHOICE_ID] ?? null,
                    key => String(this.trans.instant(key)),
                    stripPrefix(record.beats).has(NIB_NAME_RETURNED_BEAT),
                ),
            },
            conditions: {
                rankTier: rankForRp(profile.rankPoints ?? 0).tier,
                beats: stripPrefix(record.beats),
                choices: stripChoicePrefix(record.choices),
                standing,
                // The game day's calendar weekday, not the device's.
                weekday: dayKeyWeekday(dayKey) ?? -1,
                // Deterministic from the shared table — the same answer
                // api-time would give, computed here, with no request.
                visitor: hubVisitorForDayKey(dayKey)?.species ?? null,
                partySize: party.length,
                partySpecies: new Set(party.map(entry => entry.species)),
                hasCast: cast !== null,
            },
        };
    }

    /** True once a snapshot exists (i.e. the town has anything to say). */
    ready(): boolean {
        return this.snapshot !== null;
    }

    /**
     * Choose the next thing the square says, given who is standing in it.
     * Returns null when nothing is eligible or everything eligible was said
     * too recently — silence is always an acceptable answer here.
     */
    pick(present: Iterable<HubCastId>, now: number = Date.now()): ChatterPlay | null {
        if (!this.snapshot || this._hushed()) return null;
        const state: ChatterState = { ...this.snapshot, present: new Set(present) };
        const pool = eligibleChatter(state, HUB_CHATTER);
        if (pool.length === 0) return null;

        const suppressed = suppressedChatterIds(
            this.history,
            now,
            BALANCE.hubChatterRepeatWindowMs,
            BALANCE.hubChatterRecentMemory,
        );
        // Seeding on the whole eligible pool (not one pair) keeps the draw
        // stable for a player standing in the middle of the square, where
        // several pairs are in range at once.
        const round = this.rounds.get(this.dayKey) ?? 0;
        const def = pickChatter(pool, { seed: `${this.dayKey}:${round}`, suppressed });
        if (!def) return null;

        this.rounds.set(this.dayKey, round + 1);
        this.history.push({ id: def.id, at: now });
        if (this.history.length > HISTORY_CAP) this.history = this.history.slice(-HISTORY_CAP);
        return { id: def.id, lines: this.resolve(def) };
    }

    /**
     * Record that a line was actually shown. The scene calls this as each
     * bubble appears, so the readable log never claims a line the player
     * never got (an exchange cut short by a cutscene stops here too).
     */
    noteHeard(line: ChatterLine): void {
        const entry: OverheardLine = {
            speaker: line.speaker,
            speakerName: this.castName(line.speaker),
            text: line.text,
        };
        const next = [...this._overheard(), entry];
        this._overheard.set(
            next.length > BALANCE.hubChatterLogCap
                ? next.slice(-BALANCE.hubChatterLogCap)
                : next,
        );
    }

    /** Display name for a cast member — `story.cast.<id>.name`, species fallback. */
    castName(id: HubCastId): string {
        const member = hubCast(id);
        if (!member) return id;
        // Zangoose keeps the party post from Act 3's empty post (doc 70 A3-3a).
        const beats = this.snapshot?.beats;
        if (id === 'party' && beats && partyPostKeeper(beat => beats.has(beat)) === 'zangoose') {
            return this.storyState.speciesName(PARTY_POST_KEEPERS.zangoose.species);
        }
        const key = `${member.keyBase}.name`;
        const value = this.trans.instant(key);
        return typeof value === 'string' && value !== key
            ? value
            : this.storyState.speciesName(member.species);
    }

    private resolve(def: ChatterDef): ChatterLine[] {
        return chatterLineKeys(def).map((key, index) => ({
            speaker: chatterSpeakerAt(def, index),
            text: this.text(key),
        }));
    }

    /** A missing key renders AS the key — authors see the gap (doc 14 §3). */
    private text(key: string): string {
        const value = this.trans.instant(key, this.params);
        return typeof value === 'string' ? value : key;
    }
}

/** `spine.act1.lugia` → `act1.lugia`, dropping anything else in the record. */
function stripPrefix(beats: Readonly<Record<string, boolean>>): Set<string> {
    const out = new Set<string>();
    for (const [key, value] of Object.entries(beats)) {
        if (value && key.startsWith('spine.')) out.add(key.slice('spine.'.length));
    }
    return out;
}

function stripChoicePrefix(
    choices: Readonly<Record<string, string>>,
): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(choices)) {
        out[key.startsWith('spine.') ? key.slice('spine.'.length) : key] = value;
    }
    return out;
}
