import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { onReducedMotionChange, prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { loadSpeciesPortraitUrl, portraitSubjectKey } from '../../../../shared/lib/portraits/species-portrait';
import { STASH_LABELS_TITLE_KEY, type StashLabelsView } from '../../lib/stash-labels/stash-labels';
import { StashLabelsService } from '../../services/stash-labels.service';

/** The fade the panel leaves on (ms); reduced motion leaves at once. */
const LEAVE_MS = 260;

let headingIds = 0;

/**
 * Nib's stash labels on screen (doc 70 §14 item 7, `stash-labels.ts`): a
 * paper panel of labeled keepsakes, each a face and the label in Nib's
 * words, over the hideout painting, the one being read singled out. The
 * story box stays on top and still reads each label as a narrator line;
 * the panel takes no focus and no input (the box is what Enter, Space, the
 * pad's A and a tap advance), and skipping the scene takes it with it.
 *
 * Design space (inside `.overlay-wrapper`): authored on the 1920x1080 stage,
 * in the top right where the gang, looking up at the shelves on the left,
 * leaves room; text is a design-space size times `--ui-font-scale`.
 *
 * For a screen reader it is a list under its heading, each item's text the
 * label itself (the faces are decoration: the label already names whose it
 * is), the row being read marked `aria-current`. It is not announced: the
 * story box says the same words as they come up.
 *
 * Motion: it slides down as it comes up and fades as it goes; the row being
 * read lifts. Under reduced motion it comes and goes at once and nothing
 * moves.
 */
@Component({
    selector: 'app-stash-labels-overlay',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.still]': 'still()',
    },
    template: `
        @if (shown(); as view) {
        <section class="panel" [class.leaving]="leaving()" [attr.aria-labelledby]="headingId" data-stash-labels>
            <p class="title" [id]="headingId">{{ t(titleKey) }}</p>
            <ul class="rows" role="list">
                @for (row of rows(); track row.key; let i = $index) {
                <li
                    class="row"
                    role="listitem"
                    [class.reading]="view.highlight === i"
                    [attr.aria-current]="view.highlight === i ? 'true' : null"
                    [attr.data-stash-label]="row.key">
                    <span class="face" aria-hidden="true">
                        @if (row.portraitKey && urls()[row.portraitKey]; as url) {
                        <img [src]="url" alt="" />
                        }
                    </span>
                    <span class="label">{{ row.text }}</span>
                </li>
                }
            </ul>
        </section>
        }
    `,
    styles: [
        `
            :host {
                position: absolute;
                inset: 0;
                pointer-events: none;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                --tag-paper: #eadcb6;
                --tag-paper-lit: #fbf1d4;
                --tag-edge: #a57c49;
                --tag-ink: #4a2f16;
                --shelf: #3b2614;
            }

            .panel {
                position: absolute;
                top: 4%;
                right: 3%;
                box-sizing: border-box;
                width: 720px;
                padding: 18px 22px 22px;
                background: var(--shelf);
                border: 6px solid var(--tag-edge);
                border-radius: 10px;
                box-shadow:
                    0 0 0 4px var(--tag-ink),
                    0 18px 40px rgba(0, 0, 0, 0.55);
                animation: stash-labels-in 420ms ease-out both;
            }

            .panel.leaving {
                animation: stash-labels-leave ${LEAVE_MS}ms ease-in both;
            }

            @keyframes stash-labels-in {
                from {
                    opacity: 0;
                    transform: translateY(-32px);
                }
                to {
                    opacity: 1;
                    transform: none;
                }
            }

            @keyframes stash-labels-leave {
                from {
                    opacity: 1;
                }
                to {
                    opacity: 0;
                }
            }

            .title {
                margin: 0 0 14px;
                color: var(--tag-paper);
                font-size: calc(12px * var(--ui-font-scale, 3));
                line-height: 1.1;
                text-align: center;
                letter-spacing: 0.04em;
            }

            .rows {
                margin: 0;
                padding: 0;
                list-style: none;
                display: flex;
                flex-direction: column;
                gap: 12px;
            }

            /* A paper tag on the shelf: the face, then Nib's words. */
            .row {
                display: flex;
                align-items: center;
                gap: 16px;
                min-height: 104px;
                padding: 8px 14px 8px 8px;
                background: var(--tag-paper);
                border: 3px solid var(--tag-edge);
                border-radius: 6px;
                color: var(--tag-ink);
                transition:
                    transform 200ms ease-out,
                    background-color 200ms ease-out;
            }

            /* The label being read: lit paper, a thicker ink edge and a lift (not color alone). */
            .row.reading {
                background: var(--tag-paper-lit);
                border-color: var(--tag-ink);
                box-shadow:
                    0 0 0 3px var(--tag-ink),
                    0 8px 16px rgba(0, 0, 0, 0.45);
                transform: translateX(-18px);
            }

            .face {
                flex: none;
                width: 96px;
                height: 96px;
                border-radius: 4px;
                background: rgba(74, 47, 22, 0.18);
                overflow: hidden;
            }

            .face img {
                display: block;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
            }

            .label {
                flex: 1;
                font-size: calc(10px * var(--ui-font-scale, 3));
                line-height: 1.15;
                overflow-wrap: anywhere;
            }

            /* Reduced motion: in and out at once, and the row being read does not move. */
            :host(.still) .panel,
            :host(.still) .panel.leaving {
                animation: none;
            }

            :host(.still) .row {
                transition: none;
            }

            :host(.still) .row.reading {
                transform: none;
            }
        `,
    ],
})
export class StashLabelsOverlayComponent {
    private readonly stash = inject(StashLabelsService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly trans = inject(TranslationService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly titleKey = STASH_LABELS_TITLE_KEY;
    protected readonly headingId = `stash-labels-title-${++headingIds}`;

    /** What is drawn: the service's view, held on through the fade it leaves on. */
    protected readonly shown = signal<StashLabelsView | null>(null);
    protected readonly leaving = signal(false);
    protected readonly still = signal(prefersReducedMotion());
    /** Portrait URLs by `portraitSubjectKey`, filled as they load. */
    protected readonly urls = signal<Readonly<Record<string, string>>>({});
    private readonly asked = new Set<string>();

    protected readonly rows = computed(() =>
        (this.shown()?.rows ?? []).map(row => ({
            key: row.key,
            text: this.t(row.key, row.params),
            portraitKey: row.portrait ? portraitSubjectKey(row.portrait) : null,
        })),
    );

    constructor() {
        let leaveTimer: ReturnType<typeof setTimeout> | null = null;
        const clearLeave = () => {
            if (leaveTimer !== null) clearTimeout(leaveTimer);
            leaveTimer = null;
        };
        effect(() => {
            const next = this.stash.view();
            untracked(() => {
                if (next) {
                    clearLeave();
                    this.still.set(prefersReducedMotion());
                    this.leaving.set(false);
                    this.shown.set(next);
                    this.loadPortraits(next);
                    return;
                }
                if (!this.shown() || leaveTimer !== null) return;
                if (prefersReducedMotion()) {
                    this.shown.set(null);
                    return;
                }
                this.leaving.set(true);
                leaveTimer = setTimeout(() => {
                    leaveTimer = null;
                    this.leaving.set(false);
                    this.shown.set(null);
                }, LEAVE_MS);
            });
        });
        const stopMotion = onReducedMotionChange(() => this.still.set(prefersReducedMotion()));
        this.destroyRef.onDestroy(() => {
            clearLeave();
            stopMotion();
        });
    }

    protected t(key: string, params?: Readonly<Record<string, string>>): string {
        return String(this.trans.instant(key, params));
    }

    /** Best-effort: a face that will not load leaves its row's frame empty; the label is the row either way. */
    private loadPortraits(view: StashLabelsView): void {
        for (const row of view.rows) {
            if (!row.portrait) continue;
            const key = portraitSubjectKey(row.portrait);
            if (this.asked.has(key)) continue;
            this.asked.add(key);
            void loadSpeciesPortraitUrl(this.portraits, row.portrait)
                .then(url => {
                    if (url && !this.destroyRef.destroyed) this.urls.update(urls => ({ ...urls, [key]: url }));
                })
                .catch(() => this.asked.delete(key));
        }
    }
}
