import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { getItemDef } from '../../../../../shared/config/item-registry';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { prefersReducedMotion } from '../../../../../shared/lib/motion/reduced-motion';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { loadSpeciesPortraitUrl, portraitOf } from '../../../../../shared/lib/portraits/species-portrait';
import { eggItemRow } from '../../../lib/eggs/egg-hatch';
import { EggHatchService, type EggHatchOutcome } from '../../../services/egg-hatch.service';

/** How long the Egg wobbles and cracks before the hatchling shows; none under reduced motion. */
const CRACK_MS = 1600;

/**
 * The hatch (doc 91 §4): the Egg wobbles and cracks, then the Pokémon that
 * came out, its name, its gender in words, its level, each egg move it
 * knows and the egg item it brought. Under reduced motion the Egg is a
 * still frame and the words come at once.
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
                @if (phase() === 'cracking') {
                <span class="egg" [class.still]="still"><span class="crack"></span></span>
                } @else if (hatched()) {
                @if (portrait(); as src) {
                <img class="face" alt="" [src]="src" />
                } @else {
                <span class="face placeholder">?</span>
                }
                } @else {
                <span class="egg still"></span>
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
                    [attr.aria-disabled]="phase() === 'cracking'"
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
                height: 112px;
                margin: 4px 0 8px;
            }

            /* The Egg, drawn: an oval shell with two spots, until EG-8's art. */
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
                .egg {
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

    /** The Egg cracking while the hatch is written, then what came of it. */
    protected readonly phase = signal<'cracking' | 'done'>('cracking');
    protected readonly outcome = signal<EggHatchOutcome | null>(null);
    protected readonly portrait = signal<string | null>(null);
    protected readonly hatched = computed(() => {
        const outcome = this.outcome();
        return outcome?.kind === 'hatched' ? outcome : null;
    });

    /** Every state in words (doc 91 §4, §9), never the picture alone. */
    protected readonly lines = computed<string[]>(() => {
        const outcome = this.outcome();
        if (this.phase() === 'cracking' || !outcome) return [this.t('story.eggs.hatch.cracking')];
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
        const wait = this.still ? Promise.resolve() : new Promise<void>(resolve => setTimeout(resolve, CRACK_MS));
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
            const item = getItemDef(outcome.itemId)?.name ?? eggItemRow(species)?.name ?? outcome.itemId;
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
        if (this.phase() === 'cracking') return;
        this.dialogRef.close(this.outcome() ?? undefined);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
