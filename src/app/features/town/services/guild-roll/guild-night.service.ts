import { DOCUMENT, DestroyRef, Injectable, Injector, computed, effect, inject, untracked } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { GuildNight } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { documentLocale } from '../../../../shared/lib/util/intl-locale';
import { isRecord } from '../../../../shared/lib/util/is-record';
import { daysUntil, nightPhase, timeWords } from '../../lib/guild-night/guild-night';
import { NIGHT_ACTIVITY_KEYS } from '../../lib/guild-night/guild-night-keys';
import type { GuildOutcome } from './guild-roll.model';
import { GuildNightCollectService } from './guild-night-collect.service';
import { GuildRollService } from './guild-roll.service';

/** The night this account last heard each line about, on this device: `{ day, started }`, each a `startsAt`. */
const TOLD_KEY = 'pmd.guild.night.';

type NightLine = 'day' | 'started';
type Told = Partial<Record<NightLine, string>>;

/**
 * The guild night's lines over the game. Two are about the night (doc 102 §4
 * idea 7), each once a night, by the night's own `startsAt`:
 *
 *  - **On its day**, on entering the square, for every member: what and when.
 *  - **Once it has started**, for a member who said "I'll come": wherever
 *    they are when it does, or on entering the square while it is on.
 *
 * Nothing is said to or about a member who has not answered. A guild with no
 * night, a server that sends none and a guest hear nothing.
 *
 * The third is the thank-you for a reward collected in the square (doc 107
 * §8). `GuildNightCollectService` has added the Poké by then; the line only
 * waits for a square with no other notice up.
 *
 * What was told is a note for this player alone, per account and device, in
 * localStorage. Losing it repeats a line and no more.
 */
@Injectable({ providedIn: 'root' })
export class GuildNightService {
    private readonly guilds = inject(GuildRollService);
    private readonly auth = inject(PmdAuthService);
    private readonly clock = inject(GAME_CLOCK);
    private readonly rewards = inject(GuildNightCollectService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);

    /** The guild's night as last read; null with none, or none known. */
    private readonly next = computed<GuildNight | null>(() => this.guilds.mine()?.membership?.night?.next ?? null);

    private started = false;
    private timer: ReturnType<typeof setTimeout> | undefined;
    /** Is the player still in the square they entered? Asked while that entry's line waits for its turn. */
    private inSquare: (() => boolean) | null = null;
    /** The last visit to the square, for the thank-you, which waits for one. */
    private visit: (() => boolean) | null = null;
    /** Poké this account was given and not yet told about. */
    private thanks: { userId: number; poke: number } | null = null;
    /** This account's guild was last read here at this time. */
    private read: { userId: number; at: number } | null = null;
    /** The night that was read again when it started. */
    private confirmed: string | null = null;
    /** This service's own notice, which a later one of its own may replace. */
    private noticeId: number | null = null;
    /** `Told` of `userId`, kept here too for a device that stores nothing. */
    private told: { userId: number; lines: Told } | null = null;

    /** Arm the start of the night. Idempotent; the game host calls it at boot. */
    start(): void {
        if (this.started) return;
        this.started = true;
        effect(() => {
            this.next();
            this.userId();
            untracked(() => this.arm());
        }, { injector: this.injector });
        this.destroyRef.onDestroy(() => clearTimeout(this.timer));
    }

    /**
     * The player entered the square: read the guild again unless that was
     * just done, say the line that is due, and collect a reward that is
     * ready. Somebody waiting for a guildmate is read every time, since the
     * reward is theirs from then on. `alive` is this visit's.
     * Never rejects, and nothing should wait for it.
     */
    async enteredSquare(alive: () => boolean): Promise<void> {
        const userId = this.userId();
        if (userId === null) return;
        const now = this.clock.now().getTime();
        const waiting = this.guilds.mine()?.nightReward?.state === 'waiting';
        if (waiting || this.read?.userId !== userId || now - this.read.at >= BALANCE.guildNight.rereadMs) {
            if ((await this.guilds.loadMine()).ok) this.read = { userId, at: now };
        }
        if (!alive()) return;
        this.inSquare = alive;
        this.visit = alive;
        this.sayWhatIsDue();
        this.arm();
        const poke = await this.rewards.collect();
        if (poke === 0) return;
        const untold = this.thanks?.userId === userId ? this.thanks.poke : 0;
        this.thanks = { userId, poke: untold + poke };
        this.sayWhatIsDue();
        this.arm();
    }

    /** "I'll come" to `night`, or not after all. Said while it is on, there is no start left to announce. */
    async answer(night: GuildNight, coming: boolean): Promise<GuildOutcome> {
        const outcome = await this.guilds.answerNight({ startsAt: night.startsAt, coming });
        if (outcome === 'ok' && coming && nightPhase(night, this.clock.now()) === 'on') this.markTold(night, ['day', 'started']);
        return outcome;
    }

    /** Look again at the start of the night, or soon while a line waits for its turn; not at all with nothing to say. */
    private arm(): void {
        clearTimeout(this.timer);
        this.timer = undefined;
        const thanking = this.thanks !== null && this.visit?.() === true;
        const night = this.next();
        if (!night && !thanking) return;
        const now = this.clock.now();
        const awaited = night !== null && this.isComing(night) && nightPhase(night, now) !== 'over' && !this.wasTold('started', night);
        if (!awaited && !thanking && this.inSquare === null) return;
        // Never one long timer: a device that sleeps stops counting it.
        const left = awaited ? Date.parse(night.startsAt) - now.getTime() : 0;
        const wait = left > 0 ? Math.min(left, BALANCE.guildNight.checkMs) : BALANCE.guildNight.checkMs;
        this.timer = setTimeout(() => void this.check(), wait);
    }

    private async check(): Promise<void> {
        const night = this.next();
        // Once more as it starts: it may have been moved or stopped since it was read.
        if (night && this.confirmed !== night.startsAt && nightPhase(night, this.clock.now()) === 'on') {
            this.confirmed = night.startsAt;
            await this.guilds.loadMine();
        }
        this.sayWhatIsDue();
        this.arm();
    }

    /** One line at most, and none over somebody else's notice or in a tab nobody is looking at: `arm` looks again. */
    private sayWhatIsDue(): void {
        if (this.document.hidden || (this.notices.shown() && this.notices.current()?.id !== this.noticeId)) return;
        if (this.sayThanks()) return;
        const here = this.inSquare?.() ?? false;
        this.inSquare = null;
        const night = this.next();
        if (!night) return;
        const now = this.clock.now();
        const phase = nightPhase(night, now);
        if (phase === 'on' && this.isComing(night) && !this.wasTold('started', night)) {
            this.markTold(night, ['day', 'started']);
            this.show(this.t('story.guild_roll.night.started'));
        } else if (here && phase !== 'over' && daysUntil(new Date(night.startsAt), now) === 0 && !this.wasTold('day', night)) {
            this.markTold(night, ['day']);
            this.show(this.t('story.guild_roll.night.today', {
                activity: this.t(NIGHT_ACTIVITY_KEYS[night.activity]),
                time: timeWords(new Date(night.startsAt), documentLocale(this.document)),
            }));
        }
    }

    /** The thank-you, in the square and over no notice at all, the night's own included. True when it was said. */
    private sayThanks(): boolean {
        if (this.thanks !== null && this.thanks.userId !== this.userId()) this.thanks = null;
        if (this.thanks === null || this.notices.shown() || this.visit?.() !== true) return false;
        const amount = new Intl.NumberFormat(documentLocale(this.document)).format(this.thanks.poke);
        this.thanks = null;
        this.show(this.t('story.guild_roll.night.reward.thanks', { amount }));
        // Not one a later line of this service may replace: it is said once.
        this.noticeId = null;
        return true;
    }

    private show(text: string): void {
        this.noticeId = this.notices.show({ text, dismissLabel: this.t('story.guild_roll.night.dismiss') }).id;
    }

    private isComing(night: GuildNight): boolean {
        const userId = this.userId();
        return userId !== null && night.coming.includes(userId);
    }

    private userId(): number | null {
        return this.auth.isSignedIn() ? this.auth.user()?.id ?? null : null;
    }

    // ── what was told ──

    private wasTold(line: NightLine, night: GuildNight): boolean {
        const at = this.toldLines()[line];
        return at !== undefined && Date.parse(at) === Date.parse(night.startsAt);
    }

    private markTold(night: GuildNight, lines: readonly NightLine[]): void {
        const userId = this.userId();
        if (userId === null) return;
        const told: Told = { ...this.toldLines(), ...Object.fromEntries(lines.map(line => [line, night.startsAt])) };
        this.told = { userId, lines: told };
        try {
            localStorage.setItem(`${TOLD_KEY}${userId}`, JSON.stringify(told));
        } catch {
            /* storage full or blocked: `told` still holds it for this session */
        }
    }

    private toldLines(): Told {
        const userId = this.userId();
        if (userId === null) return {};
        if (this.told?.userId !== userId) this.told = { userId, lines: readTold(userId) };
        return this.told.lines;
    }

    private t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}

function readTold(userId: number): Told {
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(`${TOLD_KEY}${userId}`) ?? '{}');
        if (!isRecord(stored)) return {};
        const { day, started } = stored;
        return { ...(typeof day === 'string' ? { day } : {}), ...(typeof started === 'string' ? { started } : {}) };
    } catch {
        return {};
    }
}
