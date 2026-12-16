import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    type ElementRef,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective, LibGameGlyphComponent, LibGamepadButton, LibGamepadService, type LibGamepadInput } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../../core/services/asset.service';
import { BattleSfxService } from '../../../../../core/services/battle-sfx/battle-sfx.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { loadSpriteStill, type SpriteStill } from '../../../../dungeon/lib/dungeon-player/sprite-still';
import type { SpriteVariant } from '../../../../../shared/lib/sprites/sprite-variant';
import {
    evolutionPulseSwaps,
    evolutionTimeline,
    type EvolutionPhase,
} from '../../../../dungeon/lib/progression/evolution-timeline';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { provideInputGlyphDevice } from '../../../../../core/services/input/input-glyph-device';

/** One side of the evolution: the species and the coat it is drawn in. */
export interface EvolutionSceneForm {
    species: string;
    /** `spriteVariantFor(entry)`: a shiny stays shiny on both sides. */
    variant?: SpriteVariant;
}

/**
 * What the scene shows: an evolution, or a change of form (a Lycanroc
 * taking the form of the hour at the Luminous Spring, #6651). Only the words
 * differ.
 */
export type EvolutionSceneKind = 'evolution' | 'form';

export interface EvolutionSceneData {
    from: EvolutionSceneForm;
    to: EvolutionSceneForm;
    /** Absent: an evolution. */
    kind?: EvolutionSceneKind;
}

/** How the scene ended: played to the end, or skipped partway. */
export type EvolutionSceneResult = 'watched' | 'skipped';

/**
 * Both sounds are on the CDN already (checked 2026-11-06): the PMDO dump's
 * evolution start (`sound/battle/EVT_Evolution_Start.mp3`) under the glow,
 * and Blue Rescue Team's "Jingle ~ Evolution" (3 s) on the reveal, mixed at
 * the reward jingle's level.
 */
export const EVOLUTION_SCENE_SOUNDS = {
    start: { key: 'EVT_Evolution_Start' },
    jingle: {
        key: 'fanfareEvolutionJingle',
        path: 'sound/fanfare/blue_rescue_team/2-13-jingle-evolution.mp3',
        volume: 0.55,
    },
} as const;

/** Keys that skip the scene, then close it (lower case, as the pad service reads them). */
export const EVOLUTION_SCENE_KEYS: ReadonlySet<string> = new Set(['enter', ' ', 'escape']);

/** The tallest the larger form may be drawn, in CSS px of the pane, before whole-number scaling. */
const STAGE_SPRITE_PX = 168;

/** Where the sparkles land, as offsets from the stage centre (px) and a stagger (ms). */
const SPARKLES = [
    { x: -62, y: -44, delay: 0 },
    { x: 58, y: -58, delay: 90 },
    { x: 74, y: 18, delay: 180 },
    { x: -70, y: 30, delay: 260 },
    { x: 8, y: -78, delay: 140 },
    { x: -14, y: 64, delay: 320 },
] as const;

/**
 * The evolution scene (owner 2026-11-06): about five seconds, skippable.
 * The old form stands in colour under "What? X is evolving!", glows to a
 * white silhouette, pulses between its silhouette and the new form's,
 * faster and faster, until a burst of light leaves the new silhouette,
 * whose colour comes back with sparkles and the evolution jingle. Then
 * "Congratulations! X evolved into Y!" and Continue. Opened through
 * `EvolutionSceneService.play`, wherever an evolution happens.
 *
 * ## Skipping
 *
 * Enter, Space or Escape, any pad button, or a click or tap anywhere skips
 * straight to the last line; the same inputs then close it. Presses come
 * through `LibGamepadService.interceptPresses`, so a key or A already held
 * when the scene opens (the press that chose the evolution) is not a skip,
 * the first `confirmGraceMs` after each step is ignored, and a skip held
 * down does not run on into Continue. A pointer gets the same window.
 * Everything else (Tab, the arrows) passes through untouched.
 *
 * ## Focus
 *
 * The scene's one control is a real button that takes focus as the scene
 * opens and keeps it: "Skip" while it plays, "Continue" once it is done.
 * The skip hint is that button's glyph, for the device the player last
 * used only (`InputDeviceService`): Enter's key cap, the pad's A, or on
 * touch the words "Tap to skip" and no glyph. The ring is the app's.
 *
 * ## Reduced motion
 *
 * The app's setting (which follows the system's until the player chooses):
 * the old form holds under the first line, then one cross-fade into the new
 * form. No glow, no pulse, no burst, no sparkles; the jingle still plays.
 *
 * The stage is `aria-hidden`; its line is a polite live region, so a
 * screen reader hears "is evolving", then "evolved into".
 */
@Component({
    selector: 'app-evolution-scene-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameGlyphComponent, LibGameButtonDirective, PmdDialogFrameComponent],
    // The glyph follows InputDeviceService (touch draws none), in a spec too.
    providers: [provideInputGlyphDevice()],
    host: {
        '[class.reduced]': 'reduced',
        '[attr.data-evolution-phase]': 'phase()',
        '(document:pointerdown)': 'onPointer()',
    },
    template: `
        <app-pmd-dialog-frame [label]="t('story.evolution.label')" [closable]="false" scroll="none">
            <div
                class="stage"
                aria-hidden="true"
                [class.ready]="ready()"
                [attr.data-phase]="phase()"
                [style.--sprite-scale]="spriteScale()"
                [style.--glow-ms]="timing.glowMs + 'ms'"
                [style.--burst-ms]="timing.burstMs + 'ms'"
                [style.--reveal-ms]="timing.revealMs + 'ms'"
                [style.--fade-ms]="timing.reducedFadeMs + 'ms'">
                <span class="halo"></span>
                @for (side of sides(); track side.key) {
                <span
                    class="form"
                    [class]="side.key"
                    [class.white]="side.white"
                    [class.shown]="side.shown"
                    [class.missing]="!side.still">
                    @if (side.still; as still) {
                    <span
                        class="sprite"
                        [style.width.px]="side.rect.w"
                        [style.height.px]="side.rect.h"
                        [style.background-image]="'url(' + still.url + ')'"
                        [style.background-position]="-side.rect.x + 'px ' + -side.rect.y + 'px'"></span>
                    } @else {
                    <span class="sprite orb"></span>
                    }
                </span>
                }
                @if (phase() === 'burst') {
                <span class="burst"></span>
                }
                @if (sparkling()) {
                @for (sparkle of sparkles; track $index) {
                <span
                    class="sparkle"
                    [style.--x]="sparkle.x + 'px'"
                    [style.--y]="sparkle.y + 'px'"
                    [style.animation-delay.ms]="sparkle.delay">✦</span>
                }
                }
            </div>
            <p class="line" aria-live="polite">{{ line() }}</p>
            <div class="foot" pmdDialogFooter>
                <button
                    #advanceButton
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="advance"
                    data-evolution-advance
                    aria-keyshortcuts="Enter Space Escape"
                    (click)="onPointer()">
                    <lib-game-glyph decorative [keys]="glyphKeys" [buttons]="glyphButtons" />
                    <span>{{ buttonLabel() }}</span>
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 360px;
            }

            .stage {
                position: relative;
                height: 200px;
                overflow: hidden;
                border-radius: 4px;
                background: radial-gradient(circle at 50% 55%, #1d2a4d 0%, #0b1022 70%);
                transition: background-color 200ms linear;
            }

            .halo {
                position: absolute;
                left: 50%;
                top: 50%;
                width: 180px;
                height: 180px;
                margin: -90px 0 0 -90px;
                border-radius: 50%;
                background: radial-gradient(circle, rgba(255, 255, 255, 0.55) 0%, rgba(160, 210, 255, 0.18) 45%, transparent 70%);
                opacity: 0;
                transition: opacity var(--glow-ms, 700ms) ease-in;
            }

            .stage[data-phase='glow'] .halo,
            .stage[data-phase='pulse'] .halo,
            .stage[data-phase='burst'] .halo {
                opacity: 1;
            }

            .stage[data-phase='pulse'] .halo {
                animation: evolution-throb 520ms ease-in-out infinite alternate;
            }

            .form {
                position: absolute;
                left: 50%;
                top: 50%;
                opacity: 0;
                transform: translate(-50%, -50%) scale(var(--sprite-scale, 3));
                transition: opacity 60ms linear;
            }

            .form.shown {
                opacity: 1;
            }

            /* Nothing stands on the stage while the stills load: the orb is for a miss, not a wait. */
            .stage:not(.ready) .form {
                visibility: hidden;
            }

            .sprite {
                display: block;
                background-repeat: no-repeat;
                image-rendering: pixelated;
                transition: filter var(--glow-ms, 700ms) ease-in;
            }

            .form.white .sprite {
                filter: brightness(0) invert(1) drop-shadow(0 0 2px #ffffff);
            }

            .stage[data-phase='reveal'] .sprite,
            .stage[data-phase='done'] .sprite {
                transition-duration: var(--reveal-ms, 500ms);
            }

            .orb {
                width: 24px;
                height: 24px;
                border-radius: 50%;
                background: radial-gradient(circle, #ffffff 0%, #9fc6ff 70%);
            }

            .burst {
                position: absolute;
                left: 50%;
                top: 50%;
                width: 120px;
                height: 120px;
                margin: -60px 0 0 -60px;
                border-radius: 50%;
                background: radial-gradient(circle, #ffffff 0%, rgba(255, 255, 255, 0.85) 35%, transparent 70%);
                animation: evolution-burst var(--burst-ms, 500ms) ease-out forwards;
            }

            .sparkle {
                position: absolute;
                left: 50%;
                top: 50%;
                color: var(--pmd-gold-bright, #ffe680);
                font-size: 18px;
                line-height: 1;
                opacity: 0;
                transform: translate(-50%, -50%);
                animation: evolution-sparkle 900ms ease-out forwards;
            }

            .line {
                min-height: 2.6em;
                margin: 10px 2px 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.3;
                text-align: center;
            }

            .foot {
                display: flex;
                justify-content: flex-end;
            }

            .advance {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 6px 10px;
            }

            /* Reduced motion: one cross-fade, nothing white, nothing moving. */
            :host(.reduced) .form {
                transition: opacity var(--fade-ms, 600ms) ease-in-out;
            }

            :host(.reduced) .sprite {
                transition: none;
            }

            @keyframes evolution-throb {
                from {
                    transform: scale(0.92);
                }
                to {
                    transform: scale(1.12);
                }
            }

            @keyframes evolution-burst {
                0% {
                    opacity: 1;
                    transform: scale(0.3);
                }
                100% {
                    opacity: 0;
                    transform: scale(3.2);
                }
            }

            @keyframes evolution-sparkle {
                0% {
                    opacity: 0;
                    transform: translate(-50%, -50%) scale(0.4);
                }
                35% {
                    opacity: 1;
                }
                100% {
                    opacity: 0;
                    transform: translate(calc(-50% + var(--x, 0px)), calc(-50% + var(--y, 0px))) scale(1.1);
                }
            }
        `,
    ],
})
export class EvolutionSceneDialogComponent {
    protected readonly data = inject<EvolutionSceneData>(DIALOG_DATA);
    private readonly dialogRef = inject<DialogRef<EvolutionSceneResult>>(DialogRef);
    private readonly trans = inject(TranslationService);
    private readonly assets = inject(AssetService);
    private readonly sfx = inject(BattleSfxService);
    private readonly pad = inject(LibGamepadService);
    private readonly device = inject(InputDeviceService);

    protected readonly timing = BALANCE.evolutionScene;
    /** Read once: a scene does not change its mind halfway through. */
    protected readonly reduced = inject(UiSettingsService).reduceMotion();
    protected readonly sparkles = SPARKLES;
    protected readonly glyphKeys: readonly string[] = ['Enter'];
    protected readonly glyphButtons: readonly number[] = [LibGamepadButton.A];

    private readonly advanceButton = viewChild.required<ElementRef<HTMLButtonElement>>('advanceButton');

    protected readonly phase = signal<EvolutionPhase>('intro');
    /** The stills have loaded (or the wait for them ran out) and the clock is running. */
    protected readonly ready = signal(false);
    /** During the pulse: is the new silhouette the one up? */
    private readonly pulseNew = signal(false);
    private readonly stills = signal<{ from: SpriteStill | null; to: SpriteStill | null }>({ from: null, to: null });
    private readonly frame = signal({ from: 0, to: 0 });

    private timers: ReturnType<typeof setTimeout>[] = [];
    private idleTimer?: ReturnType<typeof setTimeout>;
    /** The form whose idle loop is running, if any. */
    private idling: 'from' | 'to' | null = null;
    /** When the current step (playing, then done) began, for the pointer's grace. */
    private stepAt = Date.now();
    private releasePresses: () => void = () => undefined;
    private skipped = false;
    private jinglePlayed = false;
    private closed = false;

    protected readonly done = computed(() => this.phase() === 'done');
    protected readonly sparkling = computed(() => !this.reduced && (this.phase() === 'reveal' || this.phase() === 'done') && !this.skipped);

    protected readonly line = computed(() => {
        const form = this.data.kind === 'form';
        return this.done()
            ? this.t(form ? 'story.evolution.form-done' : 'story.evolution.done', {
                  from: this.data.from.species,
                  to: this.data.to.species,
              })
            : this.t(form ? 'story.evolution.form-start' : 'story.evolution.start', { from: this.data.from.species });
    });

    protected readonly buttonLabel = computed(() => {
        if (this.done()) return this.t('story.evolution.continue');
        return this.device.isTouch() ? this.t('story.evolution.tapToSkip') : this.t('story.evolution.skip');
    });

    /** The larger form at about `STAGE_SPRITE_PX`, in whole pixels, so both read crisp and true to size. */
    protected readonly spriteScale = computed(() => {
        const { from, to } = this.stills();
        const tallest = Math.max(from?.frames[0].h ?? 0, to?.frames[0].h ?? 0, from?.frames[0].w ?? 0, to?.frames[0].w ?? 0);
        return tallest > 0 ? Math.min(4, Math.max(1, Math.floor(STAGE_SPRITE_PX / tallest))) : 3;
    });

    protected readonly sides = computed(() => {
        const phase = this.phase();
        const stills = this.stills();
        const frame = this.frame();
        const newUp = this.newUp(phase);
        const white = !this.reduced && (phase === 'glow' || phase === 'pulse' || phase === 'burst');
        return (['from', 'to'] as const).map(key => {
            const still = stills[key];
            return {
                key,
                still,
                rect: still?.frames[frame[key] % still.frames.length] ?? { x: 0, y: 0, w: 0, h: 0 },
                shown: key === 'to' ? newUp : !newUp,
                white,
            };
        });
    });

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            this.clearTimers();
            this.stopIdle();
            this.releasePresses();
        });
        this.listen();
        void this.prepare();
        // The CDK's first-tabbable usually lands here too; this does not lean on it.
        afterNextRender(() => this.focusAdvance());
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** A click or tap: the button's own, or anywhere on the page. */
    protected onPointer(): void {
        if (Date.now() - this.stepAt < BALANCE.confirmGraceMs) return;
        this.advance();
    }

    /** Skip while it plays; close once it is done. */
    advance(): void {
        if (this.done()) this.finish();
        else this.skip();
    }

    private skip(): void {
        if (this.done()) return;
        this.skipped = true;
        this.toDone();
    }

    private finish(): void {
        if (this.closed) return;
        this.closed = true;
        this.releasePresses();
        this.dialogRef.close(this.skipped ? 'skipped' : 'watched');
    }

    /** Every fresh key or pad press goes through here while the scene is up (see the class doc). */
    private listen(): void {
        this.stepAt = Date.now();
        this.releasePresses();
        // The grace is passed, not left to the service: pmd-online configures
        // no `confirmGraceMs` for it, so its default window is none at all.
        this.releasePresses = this.pad.interceptPresses(
            input => {
                if (!this.takes(input)) return false;
                this.advance();
                return true;
            },
            { graceMs: BALANCE.confirmGraceMs },
        );
    }

    private takes(input: LibGamepadInput): boolean {
        if (input.kind === 'button') return true;
        return input.kind === 'key' && EVOLUTION_SCENE_KEYS.has(input.key.toLowerCase());
    }

    /** Load both stills (bounded), then start the clock. Skip works throughout. */
    private async prepare(): Promise<void> {
        const options = { resolveUrl: (rel: string) => this.assets.getAssetUrl(rel) };
        const load = Promise.all([
            loadSpriteStill(options, this.data.from.species, this.data.from.variant).then(decoded),
            loadSpriteStill(options, this.data.to.species, this.data.to.variant).then(decoded),
        ]).then(([from, to]) => this.stills.set({ from, to }));
        let bound: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([load, new Promise<void>(resolve => (bound = setTimeout(resolve, this.timing.spriteWaitMs)))]);
        clearTimeout(bound);
        if (this.closed || this.done()) return;
        this.start();
    }

    private start(): void {
        this.ready.set(true);
        this.idle('from');
        for (const cue of evolutionTimeline(this.reduced, this.timing)) {
            if (cue.phase === 'intro') continue;
            this.after(cue.atMs, () => this.enter(cue.phase, cue.atMs));
        }
    }

    private enter(phase: EvolutionPhase, atMs: number): void {
        if (phase === 'done') {
            this.toDone();
            return;
        }
        this.phase.set(phase);
        if (phase === 'glow') {
            this.stopIdle();
            this.frame.set({ from: 0, to: 0 });
            void this.sfx.play(EVOLUTION_SCENE_SOUNDS.start.key);
        } else if (phase === 'pulse') {
            for (const [i, swapMs] of evolutionPulseSwaps(this.timing).entries()) {
                this.after(atMs + swapMs, () => this.pulseNew.set(i % 2 === 0));
            }
        } else if (phase === 'reveal' || phase === 'fade') {
            this.jingle();
            this.idle('to');
        }
    }

    private toDone(): void {
        this.clearTimers();
        // A skip during the load still stands the new form up (or its orb, until it lands).
        this.ready.set(true);
        this.phase.set('done');
        this.jingle();
        if (this.idling !== 'to') this.idle('to');
        this.focusAdvance();
        // A fresh step: the press that skipped, still held or repeating, is not a Continue.
        this.listen();
    }

    /** Which form is up in `phase`. */
    private newUp(phase: EvolutionPhase): boolean {
        if (phase === 'pulse') return this.pulseNew();
        return phase === 'burst' || phase === 'reveal' || phase === 'fade' || phase === 'done';
    }

    /** The one control keeps focus: a click on the stage must not leave Continue unfocused. */
    private focusAdvance(): void {
        const button = this.advanceButton().nativeElement;
        if (button.ownerDocument.activeElement !== button) button.focus();
    }

    private jingle(): void {
        if (this.jinglePlayed) return;
        this.jinglePlayed = true;
        const { key, path, volume } = EVOLUTION_SCENE_SOUNDS.jingle;
        void this.sfx.playAsset(key, path, { volume });
    }

    /** Step one form's idle loop (never under reduced motion). */
    private idle(which: 'from' | 'to'): void {
        this.stopIdle();
        const still = this.stills()[which];
        if (this.reduced || !still || still.frames.length < 2) return;
        this.idling = which;
        const step = () => {
            const index = this.frame()[which] % still.frames.length;
            this.idleTimer = setTimeout(() => {
                this.frame.update(f => ({ ...f, [which]: (index + 1) % still.frames.length }));
                step();
            }, (still.durations[index] * 1000) / 60);
        };
        step();
    }

    private stopIdle(): void {
        clearTimeout(this.idleTimer);
        this.idleTimer = undefined;
        this.idling = null;
    }

    private after(ms: number, run: () => void): void {
        this.timers.push(setTimeout(run, ms));
    }

    private clearTimers(): void {
        for (const timer of this.timers) clearTimeout(timer);
        this.timers = [];
    }
}

/** Decode the atlas before the scene draws it, so no frame pops in half-drawn. */
async function decoded(still: SpriteStill | null): Promise<SpriteStill | null> {
    if (!still || typeof Image === 'undefined') return still;
    const image = new Image();
    image.src = still.url;
    try {
        if (typeof image.decode === 'function') await image.decode();
    } catch {
        return null;
    }
    return still;
}
