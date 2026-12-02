import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    inject,
    signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { BattleSfxService } from '../../../../core/services/battle-sfx/battle-sfx.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';
import { FANFARE_SOURCES } from '../../../../shared/config/sfx-sources.config';
import { AppEvents, EventBus } from '../../../../shared/events';
import { mergeLevelUps, queueLevelUp, statDelta } from '../../lib/progression/level-up-summary';
import { LEVEL_UP_STAT_KEYS, type LevelUpStatKey, type LevelUpSummary } from '../../../../shared/types/level-up';
import { DungeonHudPortraitComponent } from '../hud/leader-panel/hud-portrait.component';
import { HudAnnouncerService } from '../hud/hud-announcer.service';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';

/**
 * The panel's beats, in ms (owner brief 2026-11-04: "a very fast cute
 * effect"). Pop in, tick the level, drop the six rows in top to bottom,
 * hold, fade. The whole intro is ~1.3 s, the hold 2 s.
 */
export const LEVEL_UP_TIMING = {
    /** The level number's whole tick from old to new, however many levels. */
    levelTickMs: 320,
    /** When the first stat row starts to fade in. */
    firstRowMs: 380,
    /** The gap between two rows. */
    rowStaggerMs: 110,
    /** One row's own fade-in. */
    rowFadeMs: 200,
    /** How long the full panel stays up once the last row is in. */
    holdMs: 2000,
    /** The fade out. */
    outMs: 200,
} as const;

/**
 * Two sounds, both already on the CDN: PMDO's level-up fanfare
 * (`sound/fanfare/LevelUp.ogg`, 1.76 s, the dump's own `Fanfare/LevelUp`,
 * with an MP3 twin after it for iOS before 18.4: `FANFARE_SOURCES`)
 * and the menu blip every list already ticks with (`menuSelect`, queued
 * game-wide by the preloader). The fanfare is ~6.5 LU hotter than
 * `Item.ogg`, which the reward scene plays at 0.5, so 0.25 sits it level.
 * Both go through Phaser's sound manager, whose global volume is the
 * player's master x SFX setting; a missing file is silently skipped.
 */
export const LEVEL_UP_SOUNDS = {
    fanfare: { key: 'fanfareLevelUp', path: FANFARE_SOURCES.levelUp, volume: 0.25 },
    tick: { key: 'menuSelect', volume: UI_SFX_VOLUME.menuNav * 0.6 },
} as const;

/** Stat row labels: the log's own stat names, the HUD's "HP". */
const STAT_LABEL_KEYS: Record<LevelUpStatKey, string> = {
    hp: 'dungeon.hud.hp',
    atk: 'dungeon.log.stat.name.atk',
    def: 'dungeon.log.stat.name.def',
    spAtk: 'dungeon.log.stat.name.spAtk',
    spDef: 'dungeon.log.stat.name.spDef',
    speed: 'dungeon.log.stat.name.speed',
};

type Phase = 'in' | 'out';

/**
 * The level-up celebration (owner brief 2026-11-04): a small panel with the
 * Pokémon's face, its name, "Lv. 5 > 6" ticking up, then the six stats
 * dropping in top to bottom with their "+N" and a sparkle each.
 *
 * Fed by `AppEvents.LEVEL_UP`, which the engine raises only for OUR team
 * (the leader and the allies this client runs; never a remote peer, never a
 * foe), and never sent to the party. Several level-ups queue, one panel at
 * a time; a body that levels again while its panel waits (or shows) gets
 * the one panel widened, 5 > 6 and 6 > 7 reading as 5 > 7.
 *
 * Never in the way: `pointer-events: none`, nothing focusable, no key is
 * swallowed. Once the rows are in, any key, click or pad button puts it
 * away early (the input still reaches the game). Input during the ~1.3 s
 * intro is ignored, so a player mid-fight still sees what grew.
 *
 * Placed centre-top of the HUD's design space, under the floor pill and its
 * banner: the team portraits are being moved (doc 69 §3) and expose no
 * stable anchor yet. The panel is `aria-hidden`: its words go once to the
 * HUD's live region (`HudAnnouncerService`) as one sentence, which is what
 * a screen reader should hear, rather than a region that vanishes in 3 s.
 *
 * Reduced motion (the app's setting, which defaults to the system's, plus
 * the media query as a floor): no pop, no tick, no sparkles; the panel and
 * every row appear at once and the hold is the same.
 */
@Component({
    selector: 'app-level-up-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [DungeonHudPortraitComponent],
    host: {
        'aria-hidden': 'true',
        '[class.reduced]': 'reduced()',
        '(document:keydown)': 'onInput()',
        '(document:pointerdown)': 'onInput()',
    },
    template: `
        <!-- A @for over at most one entry, tracked by a show counter: each
             panel is a fresh view, so its CSS animations play from the top. -->
        @for (shown of showing(); track shown.seq) {
        @let panel = shown.panel;
        <div class="panel" [class.out]="phase() === 'out'" [attr.data-level-up]="panel.id">
            <div class="face-wrap">
                <app-dungeon-hud-portrait class="face" [species]="panel.species" [shiny]="panel.shiny" />
                @if (!reduced()) {
                <span class="burst b1"></span><span class="burst b2"></span><span class="burst b3"></span>
                <span class="burst b4"></span>
                }
            </div>
            <div class="body">
                <p class="title">{{ t('dungeon.hud.level_up.title') }}</p>
                <p class="name">{{ panel.name }}</p>
                <p class="level">
                    <span class="lv">{{ t('dungeon.hud.level_up.level') }}</span>
                    <span class="from">{{ panel.fromLevel }}</span>
                    <span class="arrow"></span>
                    <span class="to" [class.ticking]="shownLevel() !== panel.toLevel">{{ shownLevel() }}</span>
                </p>
            </div>
            <ul class="stats">
                @for (row of rows(); track row.key; let i = $index) {
                <li class="row" [style.--row-delay.ms]="rowDelay(i)">
                    <span class="stat">{{ row.label }}</span>
                    <span class="was">{{ row.from }}</span>
                    <span class="arrow small"></span>
                    <span class="now">{{ row.to }}</span>
                    <span class="gain" [class.zero]="row.delta === 0">+{{ row.delta }}</span>
                    @if (!reduced() && row.delta > 0) {
                    <span class="sparkle"></span>
                    }
                </li>
                }
            </ul>
        </div>
        }
    `,
    styles: [
        `
            @use '../hud/dungeon-hud-chrome' as chrome;

            /* Design space (inside .overlay-wrapper): raw 1920x1080 px, font
               sizes times --ui-font-scale. Centre-top, under the floor pill
               and the banner slot. */
            /* Beside the leader's portrait, just right of the dungeon HUD's
               party panel (its edge and leader row are published by the
               HUD overlay as --dhud-side-edge / --dhud-leader-top, open or
               collapsed; the top centre on a phone, and wherever it is mounted
               outside that HUD). */
            :host {
                position: absolute;
                top: var(--dhud-leader-top, 150px);
                left: var(--dhud-side-edge, 50%);
                transform: translateX(var(--dhud-levelup-shift, -50%));
                z-index: 5;
                pointer-events: none;
            }

            .panel {
                @include chrome.panel-frame;
                display: grid;
                grid-template-columns: auto minmax(0, 1fr);
                grid-template-areas:
                    'face body'
                    'stats stats';
                column-gap: 16px;
                row-gap: 10px;
                width: 380px;
                padding: 14px 36px 16px 18px;
                border-color: var(--pmd-gold);
                animation: panel-pop 260ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
            }

            .panel.out {
                animation: panel-out 200ms ease-in both;
            }

            .face-wrap {
                grid-area: face;
                position: relative;
                width: 96px;
                height: 96px;
            }

            .face {
                width: 96px;
                height: 96px;
                border: 2px solid var(--pmd-gold);
                border-radius: 10px;
            }

            .body {
                grid-area: body;
                display: flex;
                flex-direction: column;
                justify-content: center;
                min-width: 0;
                gap: 2px;
            }

            .body p {
                margin: 0;
                line-height: chrome.$line-height;
            }

            .title {
                color: var(--pmd-gold);
                font-size: calc(22px * var(--ui-font-scale, 1));
                animation: title-bounce 420ms 120ms ease-out both;
            }

            .name {
                color: var(--dhud-text);
                font-size: calc(18px * var(--ui-font-scale, 1));
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .level {
                display: flex;
                align-items: center;
                gap: 6px;
                color: var(--dhud-text-dim);
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .level .to {
                color: var(--pmd-gold);
                display: inline-block;
            }

            .level .to.ticking {
                animation: tick 90ms ease-out infinite;
            }

            /* The ">" between two numbers, drawn so it never depends on a
               glyph the game font may not have. Decoration only. */
            .arrow {
                width: 0;
                height: 0;
                border-top: 5px solid transparent;
                border-bottom: 5px solid transparent;
                border-left: 7px solid var(--pmd-gold);
            }

            .arrow.small {
                border-top-width: 4px;
                border-bottom-width: 4px;
                border-left-width: 6px;
                border-left-color: var(--dhud-text-dim);
            }

            .stats {
                grid-area: stats;
                list-style: none;
                margin: 0;
                padding: 8px 0 0;
                border-top: 1px solid var(--dhud-frame-soft);
                display: grid;
                gap: 3px;
            }

            .row {
                position: relative;
                display: grid;
                grid-template-columns: minmax(0, 1fr) 44px 10px 44px 48px;
                align-items: center;
                column-gap: 6px;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                animation: row-in 200ms ease-out both;
                animation-delay: var(--row-delay, 0ms);
            }

            .stat {
                color: var(--dhud-text);
            }

            .was {
                color: var(--dhud-text-dim);
                text-align: right;
            }

            .now {
                color: var(--dhud-text);
                text-align: right;
            }

            .gain {
                color: var(--pmd-gold);
                text-align: right;
            }

            .gain.zero {
                color: var(--dhud-text-dim);
            }

            /* One four-point star per row, flashing as its row lands. */
            .sparkle {
                position: absolute;
                right: -30px;
                top: 50%;
                width: 28px;
                height: 28px;
                margin-top: -14px;
                background: var(--pmd-gold);
                clip-path: polygon(50% 0, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0 50%, 38% 38%);
                animation: sparkle 480ms ease-out both;
                animation-delay: var(--row-delay, 0ms);
            }

            /* The portrait's burst: four stars thrown out as the panel pops. */
            .burst {
                position: absolute;
                left: 50%;
                top: 50%;
                width: 34px;
                height: 34px;
                margin: -17px 0 0 -17px;
                background: var(--pmd-gold-bright);
                clip-path: polygon(50% 0, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0 50%, 38% 38%);
                animation: burst 640ms 60ms ease-out both;
            }
            .b1 { --bx: -58px; --by: -52px; }
            .b2 { --bx: 62px; --by: -46px; }
            .b3 { --bx: -54px; --by: 50px; }
            .b4 { --bx: 58px; --by: 56px; }

            @keyframes panel-pop {
                from { opacity: 0; transform: translateY(-10px) scale(0.6); }
                to { opacity: 1; transform: none; }
            }
            @keyframes panel-out {
                from { opacity: 1; transform: none; }
                to { opacity: 0; transform: translateY(-8px) scale(0.96); }
            }
            @keyframes title-bounce {
                0% { transform: scale(0.6); }
                60% { transform: scale(1.12); }
                100% { transform: none; }
            }
            @keyframes tick {
                from { transform: translateY(-3px); }
                to { transform: none; }
            }
            @keyframes row-in {
                from { opacity: 0; transform: translateY(-6px); }
                to { opacity: 1; transform: none; }
            }
            @keyframes sparkle {
                0% { opacity: 0; transform: scale(0) rotate(0deg); }
                45% { opacity: 1; transform: scale(1.2) rotate(45deg); }
                100% { opacity: 0; transform: scale(0.4) rotate(90deg); }
            }
            @keyframes burst {
                0% { opacity: 0; transform: translate(0, 0) scale(0.2); }
                30% { opacity: 1; }
                100% { opacity: 0; transform: translate(var(--bx), var(--by)) scale(0.9) rotate(90deg); }
            }

            /* Phone: the same panel, tightened. */
            :host-context(.phone) .panel {
                width: 300px;
                padding: 10px 12px 12px;
            }

            /* Reduced motion: everything at once, nothing moves. */
            :host(.reduced) .panel,
            :host(.reduced) .title,
            :host(.reduced) .row,
            :host(.reduced) .level .to.ticking {
                animation: none;
            }
            @media (prefers-reduced-motion: reduce) {
                .panel,
                .panel.out,
                .title,
                .row,
                .level .to.ticking,
                .sparkle,
                .burst {
                    animation: none;
                }
                .sparkle,
                .burst {
                    display: none;
                }
            }
        `,
    ],
})
export class LevelUpPanelComponent {
    private readonly trans = inject(TranslationService);
    private readonly sfx = inject(BattleSfxService);
    private readonly blips = inject(LibSoundFxService);
    private readonly ui = inject(UiSettingsService);
    private readonly announcer = inject(HudAnnouncerService);
    private readonly store = inject(DungeonTurnStore);

    protected readonly reduced = this.ui.reduceMotion;
    private readonly shown = signal<{ panel: LevelUpSummary; seq: number } | null>(null);
    protected readonly showing = computed(() => {
        const shown = this.shown();
        return shown ? [shown] : [];
    });
    private seq = 0;
    protected readonly phase = signal<Phase>('in');
    protected readonly shownLevel = signal(0);

    protected readonly introMs =
        LEVEL_UP_TIMING.firstRowMs + LEVEL_UP_TIMING.rowStaggerMs * (LEVEL_UP_STAT_KEYS.length - 1) + LEVEL_UP_TIMING.rowFadeMs;

    protected readonly rows = computed(() => {
        const panel = this.shown()?.panel;
        if (!panel) return [];
        return LEVEL_UP_STAT_KEYS.map(key => ({
            key,
            label: this.t(STAT_LABEL_KEYS[key]),
            from: panel.stats[key].from,
            to: panel.stats[key].to,
            delta: statDelta(panel.stats[key]),
        }));
    });

    /** Panels waiting their turn behind the one on screen. */
    private queue: LevelUpSummary[] = [];
    private timers: ReturnType<typeof setTimeout>[] = [];
    private tickTimer?: ReturnType<typeof setInterval>;
    /**
     * Input puts the panel away only once the intro is over. Published to
     * the store (`levelUpDismissible`) so the dungeon's click walk can tell
     * the press that puts the panel away from one that walks.
     */
    private dismissibleNow = false;
    private get dismissible(): boolean {
        return this.dismissibleNow;
    }
    private set dismissible(on: boolean) {
        this.dismissibleNow = on;
        this.store.setLevelUpDismissible(on);
    }

    constructor() {
        const onLevelUp = (summary: LevelUpSummary) => this.enqueue(summary);
        EventBus.on(AppEvents.LEVEL_UP, onLevelUp);
        inject(LibGamepadService)
            .buttonEvents()
            .pipe(takeUntilDestroyed())
            .subscribe(event => {
                if (event.type === 'down') this.onInput();
            });
        inject(DestroyRef).onDestroy(() => {
            EventBus.off(AppEvents.LEVEL_UP, onLevelUp);
            this.clearTimers();
            this.dismissible = false;
        });
    }

    protected rowDelay(index: number): number {
        return this.reduced() ? 0 : LEVEL_UP_TIMING.firstRowMs + index * LEVEL_UP_TIMING.rowStaggerMs;
    }

    protected onInput(): void {
        if (!this.shown() || !this.dismissible || this.phase() === 'out') return;
        this.dismiss();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private enqueue(summary: LevelUpSummary): void {
        const showing = this.shown()?.panel;
        if (showing && showing.id === summary.id && this.phase() === 'in') {
            // The same body levelled again mid-panel: widen this one and
            // run it again from the top, so the new numbers get their beat.
            this.show(mergeLevelUps(showing, summary));
            return;
        }
        this.queue = queueLevelUp(this.queue, summary);
        if (!showing) this.next();
    }

    private next(): void {
        const [head, ...rest] = this.queue;
        this.queue = rest;
        if (head) this.show(head);
        else this.shown.set(null);
    }

    private show(panel: LevelUpSummary): void {
        this.clearTimers();
        this.dismissible = false;
        this.phase.set('in');
        this.shown.set({ panel, seq: ++this.seq });
        this.announce(panel);
        void this.sfx.playAsset(LEVEL_UP_SOUNDS.fanfare.key, LEVEL_UP_SOUNDS.fanfare.path, {
            volume: LEVEL_UP_SOUNDS.fanfare.volume,
        });

        const reduced = this.reduced();
        if (reduced) {
            this.shownLevel.set(panel.toLevel);
        } else {
            this.tickLevel(panel.fromLevel, panel.toLevel);
            for (let i = 0; i < LEVEL_UP_STAT_KEYS.length; i++) {
                this.after(this.rowDelay(i), () =>
                    this.blips.play(LEVEL_UP_SOUNDS.tick.key, { volume: LEVEL_UP_SOUNDS.tick.volume }),
                );
            }
        }
        const intro = reduced ? 0 : this.introMs;
        this.after(intro, () => (this.dismissible = true));
        this.after(intro + LEVEL_UP_TIMING.holdMs, () => this.dismiss());
    }

    private dismiss(): void {
        this.clearTimers();
        this.dismissible = false;
        if (this.reduced()) {
            this.next();
            return;
        }
        this.phase.set('out');
        this.after(LEVEL_UP_TIMING.outMs, () => this.next());
    }

    /** The level number counts up, a step at a time, inside `levelTickMs`. */
    private tickLevel(from: number, to: number): void {
        this.shownLevel.set(from);
        // At most eight visible steps: a big jump (a run of Joy Seeds)
        // counts in strides rather than overrunning the beat.
        const steps = Math.min(8, Math.max(1, to - from));
        const stride = Math.ceil((to - from) / steps);
        const every = Math.floor(LEVEL_UP_TIMING.levelTickMs / steps);
        // Start after the pop lands, so the first change is seen.
        this.after(160, () => {
            this.tickTimer = setInterval(() => {
                const next = Math.min(to, this.shownLevel() + stride);
                this.shownLevel.set(next);
                if (next >= to) {
                    clearInterval(this.tickTimer);
                    this.tickTimer = undefined;
                }
            }, every);
        });
    }

    private announce(panel: LevelUpSummary): void {
        const stats = LEVEL_UP_STAT_KEYS.map(key =>
            this.t('dungeon.hud.level_up.stat_gain', {
                stat: this.t(STAT_LABEL_KEYS[key]),
                amount: statDelta(panel.stats[key]),
            }),
        ).join(', ');
        this.announcer.announce(
            this.t('dungeon.hud.level_up.announce', { name: panel.name, level: panel.toLevel, stats }),
        );
    }

    private after(ms: number, fn: () => void): void {
        this.timers.push(setTimeout(fn, ms));
    }

    private clearTimers(): void {
        for (const timer of this.timers) clearTimeout(timer);
        this.timers = [];
        if (this.tickTimer !== undefined) clearInterval(this.tickTimer);
        this.tickTimer = undefined;
    }
}
