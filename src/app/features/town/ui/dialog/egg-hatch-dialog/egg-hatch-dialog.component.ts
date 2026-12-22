import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { AssetService } from '../../../../../core/services/asset.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { EGG_ART, EGG_HATCH_FRAMES } from '../../../../../shared/config/egg-art.config';
import { getItemDef } from '../../../../../shared/config/item-registry';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { prefersReducedMotion } from '../../../../../shared/lib/motion/reduced-motion';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { loadSpeciesPortraitUrl, portraitOf } from '../../../../../shared/lib/portraits/species-portrait';
import { eggItemRow } from '../../../lib/eggs/egg-hatch';
import { EggHatchService, type EggHatchOutcome } from '../../../services/egg-hatch.service';

/** How long the Egg wobbles at least, while the hatch is written; none under reduced motion. */
const WOBBLE_MS = 1000;
/** How long the crack takes to open, once the Egg has hatched; none under reduced motion. */
const OPEN_MS = 600;
/** A strip frame's width in CSS px (`EGG_ART.hatch`, drawn at `scale`); the styles below carry the same numbers. */
const FRAME_W = EGG_ART.hatch.frameWidth * EGG_ART.hatch.scale;

/**
 * The hatch (doc 91 §4): the Egg wobbles while the hatch is written, and
 * only an Egg that did hatch cracks open; then the Pokémon that came out,
 * its name, its gender in words, its level, each egg move it knows and the
 * egg item it brought. Under reduced motion the Egg is a still frame (EG-8's
 * cracked Egg) and the words come at once. A refusal shows the Egg whole.
 *
 * The frames are EG-8's strip (`EGG_ART.hatch`, `EGG_HATCH_FRAMES`), stepped
 * by CSS. Until the CDN carries it, or if it fails, the drawn Egg below
 * stands in, wobbling the same way.
 *
 * It hatches on open (`EggHatchService.hatch`), so it is opened only from
 * the Egg's Hatch button. Every outcome is a sentence, the refusals too (a
 * full roster, the register not answering), and the Egg is never lost to
 * one. One button closes it; Enter, Space, the pad's A and a tap all press
 * it, and the frame's X and B close it as any dialog.
 */
@Component({
    selector: 'app-egg-hatch-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, LibGameButtonDirective],
    template: `
        <app-pmd-dialog-frame [label]="t('story.eggs.hatch.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.eggs.hatch.title') }}</h2>
            <div class="stage" aria-hidden="true">
                @if (hatched() && phase() === 'done') {
                @if (portrait(); as src) {
                <img class="face" alt="" [src]="src" />
                } @else {
                <span class="face placeholder">?</span>
                }
                } @else if (!stripFailed()) {
                <span class="frames">
                    <img
                        class="strip"
                        alt=""
                        [src]="strip"
                        [class.wobble]="motion() === 'wobble'"
                        [class.open]="motion() === 'open'"
                        [style.transform]="restingFrame()"
                        (error)="stripFailed.set(true)" />
                </span>
                } @else {
                <span class="egg" [class.still]="motion() !== 'wobble'">
                    @if (phase() !== 'done') {
                    <span class="crack"></span>
                    }
                </span>
                }
            </div>
            <div class="words" role="status">
                @for (line of lines(); track $index) {
                <p class="line">{{ line }}</p>
                }
            </div>
            <div class="footer" pmdDialogFooter>
                <button
                    type="button"
                    libGameBtn
                    class="ok"
                    [attr.aria-disabled]="phase() !== 'done'"
                    (click)="close()">
                    {{ t('story.eggs.hatch.ok') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 400px;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .stage {
                display: flex;
                align-items: center;
                justify-content: center;
                height: 128px;
                margin: 4px 0 8px;
            }

            /* EG-8's strip: a window one frame wide, the strip slid behind it
               a whole frame at a time (96 by 120 px: 32 by 40 at 3x). */
            .frames {
                display: block;
                width: 96px;
                height: 120px;
                overflow: hidden;
            }

            .strip {
                display: block;
                width: 768px;
                max-width: none;
                height: 120px;
                image-rendering: pixelated;
            }

            /* Rest, lean left, rest, lean right, round and round. */
            .strip.wobble {
                animation: egg-strip-wobble 0.8s steps(4) infinite;
            }

            /* The short crack, all the way round, the top lifted: held there. */
            .strip.open {
                animation: egg-strip-open 0.6s steps(3, jump-none) forwards;
            }

            @keyframes egg-strip-wobble {
                from {
                    transform: translateX(0);
                }
                to {
                    transform: translateX(-384px);
                }
            }

            @keyframes egg-strip-open {
                from {
                    transform: translateX(-384px);
                }
                to {
                    transform: translateX(-576px);
                }
            }

            /* The stand-in while the strip is not on the CDN: an oval shell
               with two spots, drawn. */
            .egg {
                position: relative;
                display: block;
                width: 64px;
                height: 80px;
                border-radius: 50% 50% 46% 46% / 58% 58% 42% 42%;
                background:
                    radial-gradient(circle at 34% 40%, var(--pmd-ok) 0 7px, transparent 8px),
                    radial-gradient(circle at 66% 66%, var(--pmd-ok) 0 9px, transparent 10px),
                    var(--pmd-egg-shell, #f3ead2);
                border: 2px solid var(--pmd-gold);
                transform-origin: 50% 90%;
                animation: egg-wobble 0.4s ease-in-out infinite alternate;
            }

            .crack {
                position: absolute;
                left: 8px;
                right: 8px;
                top: 42%;
                height: 10px;
                background: var(--pmd-gold);
                clip-path: polygon(0 50%, 14% 0, 28% 100%, 42% 0, 56% 100%, 70% 0, 84% 100%, 100% 50%, 100% 70%, 84% 100%, 70% 20%, 56% 100%, 42% 20%, 28% 100%, 14% 20%, 0 70%);
            }

            .egg.still {
                animation: none;
            }

            @keyframes egg-wobble {
                from {
                    transform: rotate(-9deg);
                }
                to {
                    transform: rotate(9deg);
                }
            }

            @media (prefers-reduced-motion: reduce) {
                .egg,
                .strip {
                    animation: none;
                }
            }

            .face {
                width: 96px;
                height: 96px;
                image-rendering: pixelated;
                border: 2px solid var(--pmd-gold);
            }

            .placeholder {
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: calc(28px * var(--ui-font-scale, 1));
            }

            .words {
                min-height: 3em;
            }

            .line {
                margin: 0 0 6px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .footer {
                display: flex;
                justify-content: flex-end;
                margin-top: 8px;
            }
        `,
    ],
})
export class EggHatchDialogComponent {
    protected readonly dialogRef = inject<DialogRef<EggHatchOutcome | undefined>>(DialogRef);
    private readonly hatching = inject(EggHatchService);
    private readonly trans = inject(TranslationService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly crashReports = inject(CrashReportService);
    private readonly destroyRef = inject(DestroyRef);

    /** A still frame, never a wobble (the in-game setting, or the OS's). */
    protected readonly still = prefersReducedMotion();

    /** EG-8's hatch strip, and whether it failed to load (the drawn Egg stands in). */
    protected readonly strip = inject(AssetService).getAssetUrl(EGG_ART.hatch.path);
    protected readonly stripFailed = signal(false);

    /**
     * The Egg wobbling while the hatch is written (`cracking`), cracking
     * open once it has hatched (`opening`), then what came of it.
     */
    protected readonly phase = signal<'cracking' | 'opening' | 'done'>('cracking');
    protected readonly outcome = signal<EggHatchOutcome | null>(null);
    protected readonly portrait = signal<string | null>(null);
    protected readonly hatched = computed(() => {
        const outcome = this.outcome();
        return outcome?.kind === 'hatched' ? outcome : null;
    });

    /** Which run of frames plays, or none (a still frame, `restingFrame`). */
    protected readonly motion = computed<'wobble' | 'open' | null>(() => {
        if (this.still) return null;
        const phase = this.phase();
        return phase === 'cracking' ? 'wobble' : phase === 'opening' ? 'open' : null;
    });

    /**
     * The frame shown when none plays: under reduced motion the cracked
     * still while the hatch is written, and the whole Egg after a refusal.
     */
    protected readonly restingFrame = computed(() => {
        const frame = this.phase() === 'done' ? EGG_HATCH_FRAMES.wobble[0] : EGG_HATCH_FRAMES.still;
        return `translateX(${-frame * FRAME_W}px)`;
    });

    /** Every state in words (doc 91 §4, §9), never the picture alone. */
    protected readonly lines = computed<string[]>(() => {
        const outcome = this.outcome();
        if (this.phase() !== 'done' || !outcome) return [this.t('story.eggs.hatch.cracking')];
        switch (outcome.kind) {
            case 'hatched':
                return this.hatchedLines(outcome);
            case 'roster-full':
                return [this.t('story.eggs.hatch.roster-full', { cap: BALANCE.rosterCap.toLocaleString() })];
            case 'register-not-yet':
                return [this.t('story.eggs.hatch.register-not-yet')];
            case 'register-unreachable':
                return [this.t('story.eggs.hatch.register-unreachable')];
            case 'not-ready':
                return [this.t('story.eggs.hatch.not-ready')];
            case 'none':
                return [this.t('story.eggs.hatch.none')];
        }
    });

    constructor() {
        void this.start();
    }

    private async start(): Promise<void> {
        const wait = this.still ? Promise.resolve() : delay(WOBBLE_MS);
        let outcome: EggHatchOutcome;
        try {
            outcome = await this.hatching.hatch();
        } catch (error) {
            this.crashReports.reportRejection('eggs/hatch')(error);
            outcome = { kind: 'register-unreachable' };
        }
        if (outcome.kind === 'hatched') await this.loadPortrait(outcome);
        await wait;
        if (this.destroyRef.destroyed) return;
        if (outcome.kind === 'hatched' && !this.still) {
            this.phase.set('opening');
            await delay(OPEN_MS);
            if (this.destroyRef.destroyed) return;
        }
        this.outcome.set(outcome);
        this.phase.set('done');
    }

    private async loadPortrait(outcome: Extract<EggHatchOutcome, { kind: 'hatched' }>): Promise<void> {
        try {
            this.portrait.set(await loadSpeciesPortraitUrl(this.portraits, portraitOf(outcome.pokemon)));
        } catch {
            /* the "?" stays: a portrait is best-effort */
        }
    }

    private hatchedLines(outcome: Extract<EggHatchOutcome, { kind: 'hatched' }>): string[] {
        const species = outcome.pokemon.species;
        const lines = [
            this.t(outcome.pokemon.shiny ? 'story.eggs.hatch.hatched-shiny' : 'story.eggs.hatch.hatched', { species }),
            this.t(
                outcome.pokemon.gender === 'M'
                    ? 'story.eggs.hatch.gender-male'
                    : outcome.pokemon.gender === 'F'
                      ? 'story.eggs.hatch.gender-female'
                      : 'story.eggs.hatch.gender-none',
                { species, level: outcome.pokemon.level },
            ),
        ];
        for (const move of outcome.eggMoves) lines.push(this.t('story.eggs.hatch.egg-move', { species, move }));
        if (outcome.itemId) {
            const item = getItemDef(outcome.itemId)
                ? itemNameText(outcome.itemId, (key, params) => this.t(key, params))
                : (eggItemRow(species)?.name ?? outcome.itemId);
            lines.push(this.t('story.eggs.hatch.item', { item, species }));
            if (!outcome.itemGiven) lines.push(this.t('story.eggs.hatch.item-later', { item }));
        }
        lines.push(this.t('story.eggs.hatch.storage', { species }));
        return lines;
    }

    /**
     * Close, once the hatch is told. Until then the button says it is not
     * ready (aria-disabled, so it keeps the focus it holds) and does nothing.
     */
    protected close(): void {
        if (this.phase() !== 'done') return;
        this.dialogRef.close(this.outcome() ?? undefined);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}

function delay(ms: number): Promise<void> {
    return new Promise<void>(resolve => setTimeout(resolve, ms));
}
