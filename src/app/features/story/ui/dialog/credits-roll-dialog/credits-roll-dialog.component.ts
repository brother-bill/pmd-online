import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import type { Provider } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { CREDITS_ROLL_DIALOG } from '../../../../../core/dialogs/credits-roll.dialog';
import { injectDialogData, injectDialogRef, provideDialog } from '../../../../../core/services/dialog/dialog-key';
import { AssetService } from '../../../../../core/services/asset.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { GAME_AUTHOR } from '../../../../../shared/config/credits.config';
import { CREDITS_DATA } from '../../../../../shared/components/dialog/credits-dialog/credits-dialog.component';
import type { PmdCursorRailHost } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdPagerDirective } from '../../../../../shared/components/cursor-list/pmd-pager.directive';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { creditsRollPanels, type CreditsRollPanel } from './credits-roll-panels';

/** Each vow's label, by its ordinal (1, 2, 3). */
export const CREDITS_ROLL_VOW_LABEL_KEYS: Readonly<Record<number, string>> = {
    1: 'story.creditsRoll.vow.1',
    2: 'story.creditsRoll.vow.2',
    3: 'story.creditsRoll.vow.3',
};

/** How the roll moves: it scrolls, or (Reduce motion) it pages. */
export type CreditsRollMode = 'scroll' | 'page';

/** The longest frame the scroll counts, so a tab put away does not jump the roll on its return. */
const MAX_FRAME_MS = 100;

/**
 * The credits roll (doc 71 A4-6a, §15 item 11), opened by Pecharunt's scene
 * (`{ credits }`, `CREDITS_ROLL_DIALOG`) over the guild hall painting, and
 * closed back into it.
 *
 * What it rolls, in order (`creditsRollPanels`): the game and its author;
 * the Partner's first line; each finished act card's three moments, each a
 * still on its scene's story painting with the moment as its caption; the
 * second line; the vows in the player's own answers; the third line; the
 * name list (the generated `CREDITS`, the same data Settings → Credits
 * shows); and a pointer to Settings for every license and source. The
 * scene resolves the story text off this client's own save and hands it in
 * (`CreditsRollData`); the dialog's own words are keyed.
 *
 * ## Moving, and stopping (WCAG 2.2.2)
 *
 * It scrolls by itself at `BALANCE.creditsRoll.scrollPxPerSec` after a hold
 * on the title. Under Reduce motion (the in-game setting, which follows the
 * OS by default) nothing slides: it pages, one block a page, each held
 * `pageHoldMs`, with the shared page rail (its arrows named Previous and
 * Next). Either way Pause stops it and
 * Resume takes it on from where it is; the roll is a real scroll region, so
 * a paused roll can be scrolled by hand (wheel, touch, its scrollbar, the
 * d-pad on the bar) and resumes from wherever it was left. Pause is a
 * plain `libGameBtn`, focused on open: Enter or Space, the pad's A, a tap.
 *
 * At the end it stops, Pause goes, and Continue takes focus. Continue, the
 * X, B and Escape all close it, at any point, back into the scene.
 */
@Component({
    selector: 'app-credits-roll-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, PmdScrollShellComponent, PmdDialogScrollDirective, PmdCursorRailComponent, PmdPagerDirective, LibGameButtonDirective],
    host: { '[attr.data-mode]': 'mode()' },
    template: `
        <app-pmd-dialog-frame [title]="t('story.settings.credits.title')" scroll="child" size="full">
            <app-pmd-scroll-shell fill>
                <div #roll class="roll" appPmdDialogScroll [class.paged]="mode() === 'page'" (scroll)="onScroll()">
                    @for (panel of shown(); track $index) {
                        @switch (panel.kind) {
                            @case ('title') {
                                <section class="panel title-card">
                                    <h3 class="game-name">{{ t('title.game') }}</h3>
                                    <p class="made-by">{{ madeBy() }}</p>
                                </section>
                            }
                            @case ('told') {
                                <figure class="panel told">
                                    <blockquote>
                                        <p>{{ panel.line.text }}</p>
                                    </blockquote>
                                    <figcaption>{{ panel.line.speaker }}</figcaption>
                                </figure>
                            }
                            @case ('act') {
                                <section class="panel act">
                                    <h3 class="heading">{{ panel.act.title }}</h3>
                                    <ul class="stills">
                                        @for (still of panel.act.stills; track $index) {
                                            <li>
                                                <figure class="still">
                                                    @if (still.image) {
                                                        <img class="painting" [src]="imageUrl(still.image)" alt="" />
                                                    } @else {
                                                        <div class="painting blank"></div>
                                                    }
                                                    <figcaption>{{ still.caption }}</figcaption>
                                                </figure>
                                            </li>
                                        }
                                    </ul>
                                </section>
                            }
                            @case ('vows') {
                                <section class="panel vows">
                                    <h3 class="heading">{{ t('story.creditsRoll.vows') }}</h3>
                                    <ul class="vow-list">
                                        @for (vow of panel.vows; track vow.ordinal) {
                                            <li class="vow">
                                                <p class="vow-label">{{ vowLabel(vow.ordinal) }}</p>
                                                @if (vow.question) {
                                                    <p class="vow-question">{{ vow.question }}</p>
                                                }
                                                <p class="vow-answer">{{ vow.answer }}</p>
                                            </li>
                                        }
                                    </ul>
                                </section>
                            }
                            @case ('names') {
                                <section class="panel names">
                                    @if (!panel.list.continued) {
                                        @if (panel.list.headingKey) {
                                            <h3 class="heading">{{ t(panel.list.headingKey) }}</h3>
                                        } @else {
                                            <h3 class="heading" lang="en">{{ panel.list.heading }}</h3>
                                        }
                                    }
                                    <ul class="name-list" lang="en">
                                        @for (name of panel.list.names; track $index) {
                                            <li>{{ name }}</li>
                                        }
                                    </ul>
                                    @if (panel.list.unnamed) {
                                        <p class="note">{{ unnamedArtists(panel.list.unnamed) }}</p>
                                    }
                                </section>
                            }
                            @case ('end') {
                                <section class="panel end">
                                    <p class="more">{{ t('story.creditsRoll.more') }}</p>
                                </section>
                            }
                        }
                    }
                </div>
            </app-pmd-scroll-shell>

            <div pmdDialogFooter class="controls">
                @if (mode() === 'page') {
                    <app-pmd-cursor-rail [list]="pager" [announce]="false" appPmdPager (pmdPageTurn)="pager.pageBy($event)"
                        [prevLabel]="t('story.creditsRoll.previous')" [nextLabel]="t('story.creditsRoll.next')">
                        <span class="page-of">{{ pageOf() }}</span>
                    </app-pmd-cursor-rail>
                }
                @if (!ended()) {
                    <button type="button" libGameBtn variant="secondary" class="pause" cdkFocusInitial (click)="togglePause()">
                        {{ paused() ? t('story.creditsRoll.resume') : t('story.creditsRoll.pause') }}
                    </button>
                }
                @if (ended()) {
                    <button type="button" libGameBtn class="continue" (click)="close()">{{ t('story.creditsRoll.continue') }}</button>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host {
                display: block;
                width: min(720px, calc(var(--pmd-dialog-room-w, 94vw) * var(--ui-dialog-zoom-inv, 0.3333)));
            }

            app-pmd-dialog-frame.size-full {
                width: 100%;
                height: calc(var(--pmd-dialog-room-h, 92dvh) * var(--ui-dialog-zoom-inv, 0.3333));
                max-height: calc(var(--pmd-dialog-room-h, 92dvh) * var(--ui-dialog-zoom-inv, 0.3333));
            }

            /* A phone's screen: the frame is the whole safe area (as the handbook's). */
            :host:has(> app-pmd-dialog-frame.pmd-frame-fill) {
                width: auto;
            }

            /* The one scroller (scroll="child"): the roll moves it, and so may the player. */
            .roll {
                min-height: 0;
                min-width: 0;
                overflow: auto;
                text-align: center;
            }

            /* A page sits in the middle of the box, and one taller than the
               box starts at its top: auto margins, never justify-content:
               center, which pushes an overflowing page's top out of reach. */
            .roll.paged {
                display: flex;
                flex-direction: column;
            }

            .panel {
                margin: 0 auto;
                padding: 24px 8px;
                max-width: 560px;
            }

            .roll.paged .panel {
                box-sizing: border-box;
                width: 100%;
                margin: auto;
                padding: 8px;
            }

            .game-name {
                margin: 0 0 8px;
                color: var(--pmd-gold-bright);
                font-size: calc(26px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .made-by,
            .more,
            .vow-answer {
                margin: 0;
                font-size: calc(15px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }

            .heading {
                margin: 0 0 12px;
                color: var(--pmd-gold-bright);
                font-size: calc(17px * var(--ui-font-scale, 1));
                line-height: 1.25;
            }

            .told {
                padding-top: 36px;
                padding-bottom: 36px;
            }

            .told blockquote {
                margin: 0 0 6px;
            }

            .told p {
                margin: 0;
                font-size: calc(17px * var(--ui-font-scale, 1));
                font-style: italic;
                line-height: 1.35;
            }

            .told figcaption,
            .vow-label,
            .note {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                opacity: 0.85;
            }

            .stills,
            .vow-list,
            .name-list {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .stills {
                display: grid;
                gap: 16px;
            }

            /* Scrolling, the stills come one under another, each smaller than the box. */
            .roll:not(.paged) .stills {
                max-width: 420px;
                margin: 0 auto;
            }

            .roll.paged .stills {
                grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
                gap: 8px;
            }

            .still {
                margin: 0;
            }

            /* The paintings are 320x180 pixel art: whole pixels, never smoothed. */
            .painting {
                display: block;
                width: 100%;
                aspect-ratio: 16 / 9;
                margin: 0 auto 6px;
                border: var(--hud-panel-border);
                border-radius: 4px;
                image-rendering: pixelated;
                object-fit: cover;
            }

            .painting.blank {
                background: #000;
            }

            .still figcaption {
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }

            .vow {
                margin-bottom: 14px;
            }

            .vow-question {
                margin: 2px 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.35;
                opacity: 0.9;
            }

            .vow-answer {
                color: var(--pmd-gold-bright);
            }

            .name-list {
                display: flex;
                flex-wrap: wrap;
                justify-content: center;
                gap: 2px 14px;
                margin-bottom: 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.4;
            }

            .names {
                padding-top: 12px;
                padding-bottom: 12px;
            }

            .end {
                padding-bottom: 48px;
            }

            .controls {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: center;
                gap: var(--ui-space-3, 8px);
            }

            .page-of {
                padding-inline: 1em;
                white-space: nowrap;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }
        `,
    ],
})
export class CreditsRollDialogComponent {
    static readonly dialogKey = CREDITS_ROLL_DIALOG;

    private readonly data = injectDialogData(CREDITS_ROLL_DIALOG);
    private readonly ref = injectDialogRef(CREDITS_ROLL_DIALOG);
    private readonly trans = inject(TranslationService);
    private readonly assets = inject(AssetService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly roll = viewChild<ElementRef<HTMLElement>>('roll');

    private readonly tuning = BALANCE.creditsRoll;
    protected readonly panels: readonly CreditsRollPanel[] = creditsRollPanels(
        this.data,
        inject(CREDITS_DATA),
        this.tuning.namesPerPanel,
    );

    /** Reduce motion pages the roll instead of scrolling it, live. */
    readonly mode = computed<CreditsRollMode>(() => (this.uiSettings.reduceMotion() ? 'page' : 'scroll'));
    readonly paused = signal(false);
    /** The page shown, when the roll pages. */
    readonly page = signal(0);
    private readonly scrolledToEnd = signal(false);
    /** The roll has reached its end: it scrolled to the bottom, or shows its last page. */
    readonly ended = computed(() => (this.mode() === 'page' ? this.atLastPage() : this.scrolledToEnd()));

    protected readonly shown = computed(() => (this.mode() === 'page' ? [this.panels[this.page()]] : this.panels));
    protected readonly atLastPage = computed(() => this.page() >= this.panels.length - 1);

    /** Where the roll's scroll is, in fractional px (the element keeps whole ones). */
    private position = 0;
    /** Time the scroll has run unpaused, for the hold on the title. */
    private runMs = 0;
    private lastFrame = 0;
    /** Cancels the frame the scroll waits on; null when none is asked for. */
    private cancelFrame: (() => void) | null = null;

    constructor() {
        const destroyRef = inject(DestroyRef);
        destroyRef.onDestroy(() => this.stopFrames());
        afterNextRender(() => this.startFrames());

        // A page holds, then turns, while not paused and not at the end.
        effect(onCleanup => {
            if (this.mode() !== 'page' || this.paused() || this.atLastPage()) return;
            this.page();
            const timer = setTimeout(() => this.page.update(page => Math.min(page + 1, this.panels.length - 1)), this.tuning.pageHoldMs);
            onCleanup(() => clearTimeout(timer));
        });

        // The roll's end: Pause goes, and Continue takes focus.
        effect(() => {
            if (!this.ended()) return;
            untracked(() => afterNextRender(() => this.focus('.continue'), { injector: this.injector }));
        });
    }

    protected t(key: string): string {
        return String(this.trans.instant(key));
    }

    protected madeBy(): string {
        return String(this.trans.instant('story.settings.credits.madeBy', { author: GAME_AUTHOR }));
    }

    protected unnamedArtists(count: number): string {
        return String(this.trans.instant('story.settings.credits.spriteArtistsUnnamed', { count }));
    }

    protected vowLabel(ordinal: number): string {
        const key = CREDITS_ROLL_VOW_LABEL_KEYS[ordinal];
        return key ? this.t(key) : '';
    }

    protected pageOf(): string {
        return String(this.trans.instant('story.creditsRoll.pageOf', { page: this.page() + 1, count: this.panels.length }));
    }

    /** What the shared page rail reads and turns. */
    protected readonly pager: PmdCursorRailHost = {
        total: computed(() => this.panels.length),
        pageIndex: this.page,
        pageCount: computed(() => this.panels.length),
        atStart: computed(() => this.page() === 0),
        atEnd: this.atLastPage,
        describedBy: signal(''),
        pageBy: direction => (direction === 1 ? this.next() : this.previous()),
    };

    protected imageUrl(path: string): string {
        return this.assets.getAssetUrl(path);
    }

    togglePause(): void {
        this.paused.update(paused => !paused);
        // Take the roll on from wherever the player left it.
        const el = this.roll()?.nativeElement;
        if (el) this.position = el.scrollTop;
    }

    previous(): void {
        this.page.update(page => Math.max(0, page - 1));
        // Previous is disabled on the first page: hand its focus to Pause.
        if (this.page() === 0) afterNextRender(() => this.focus('.pause'), { injector: this.injector });
    }

    next(): void {
        this.page.update(page => Math.min(page + 1, this.panels.length - 1));
    }

    close(): void {
        this.ref.close();
    }

    /** A scroll the roll did not make is the player's: the roll takes it on from there. */
    protected onScroll(): void {
        const el = this.roll()?.nativeElement;
        if (!el || Math.abs(el.scrollTop - this.position) <= 2) return;
        this.position = el.scrollTop;
        if (this.mode() === 'scroll' && !this.atScrollEnd(el)) this.scrolledToEnd.set(false);
    }

    /**
     * One frame of the scroll: `ms` of unpaused time. Holds on the title for
     * `startHoldMs`, then moves the roll, and ends it at the bottom.
     */
    advance(ms: number): void {
        if (this.mode() !== 'scroll' || this.paused() || this.scrolledToEnd()) return;
        const el = this.roll()?.nativeElement;
        if (!el) return;
        const before = this.runMs;
        this.runMs += ms;
        const moving = Math.max(0, this.runMs - Math.max(before, this.tuning.startHoldMs));
        if (moving <= 0) return;
        const max = Math.max(0, el.scrollHeight - el.clientHeight);
        this.position = Math.min(max, this.position + (this.tuning.scrollPxPerSec * moving) / 1000);
        el.scrollTop = this.position;
        if (this.atScrollEnd(el)) this.scrolledToEnd.set(true);
    }

    private atScrollEnd(el: HTMLElement): boolean {
        return this.position >= el.scrollHeight - el.clientHeight - 0.5;
    }

    private focus(selector: string): void {
        this.host.querySelector<HTMLElement>(selector)?.focus();
    }

    private startFrames(): void {
        const tick = (now: number) => {
            const last = this.lastFrame;
            this.lastFrame = now;
            if (last) this.advance(Math.min(MAX_FRAME_MS, Math.max(0, now - last)));
            this.cancelFrame = requestFrame(tick);
        };
        this.cancelFrame = requestFrame(tick);
    }

    private stopFrames(): void {
        this.cancelFrame?.();
        this.cancelFrame = null;
    }
}

/** Ask the browser's frame clock for the next frame, or a timer where there is none (a spec's DOM); returns its cancel. */
function requestFrame(callback: (now: number) => void): () => void {
    if (typeof requestAnimationFrame === 'function') {
        const id = requestAnimationFrame(callback);
        return () => cancelAnimationFrame(id);
    }
    const timer = setTimeout(() => callback(performance.now()), 16);
    return () => clearTimeout(timer);
}

/** `CREDITS_ROLL_DIALOG` is this component (Pecharunt's scene opens it by key). Provided once, in `app.config.ts`. */
export function provideCreditsRollDialog(): Provider {
    return provideDialog(CreditsRollDialogComponent);
}
