import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    linkedSignal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { GAME_CLOCK } from '../../../../../core/services/clock/game-clock';
import { aprilFoolsTranslate } from '../../../../../shared/lib/april-fools/april-fools';
import { translateLine } from '../../../../../shared/lib/log-line/log-line';
import type { TurnMessage } from '../../../../../shared/types/turn-message';
import { PmdPageCueComponent, injectPageCue } from '../../../../../shared/components/cursor-list/pmd-page-cue.component';
import { PmdPagerDirective } from '../../../../../shared/components/cursor-list/pmd-pager.directive';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/** Unique ids for the page-key hint each log's buttons point at. */
let logPagesSeq = 0;

/**
 * A signal that changes on every ngx-translate language switch — read it in
 * a `computed` that translates, and that computed follows the switch.
 *
 * `TranslationService.instant` is a plain call, so a template that only
 * calls it repaints on a language switch only if something else happens to
 * mark it dirty — under OnPush and zoneless, nothing does. A spec that fakes
 * `TranslationService` provides `TranslateService` as `{ onLangChange }`.
 * Call in an injection context.
 */
export function injectLanguageChanges() {
    return toSignal(inject(TranslateService).onLangChange, { initialValue: null });
}

/**
 * A frozen dungeon log, read a page at a time — the defeat dialog's "Recent
 * turns" and the hub's "Last Expedition" page are both this.
 *
 * Paging rather than scrolling: an ordered list of a handful of lines with
 * two plain buttons is what the dialog roving walk already reaches by
 * keyboard, d-pad and touch, and the page counter is a status line so a
 * screen reader hears where it landed. It opens on the NEWEST page, because
 * the end of a run is what somebody comes here to read.
 *
 * Lines are `{ key, params }` (doc 30 §1.7) and are translated HERE, at
 * render. The rendered page is a computed over ngx-translate's language
 * stream, so switching language while the page is open re-translates it in
 * place rather than waiting for something else to repaint.
 */
@Component({
    selector: 'app-dungeon-log-pages',
    standalone: true,
    imports: [LibGameButtonDirective, PmdPageCueComponent, PmdPagerDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <ol class="log-lines" [attr.aria-label]="label()"
            [attr.start]="page() * pageSize() + 1" aria-live="polite">
            @for (line of pageLines(); track $index) {
                <li>{{ line.turn }} {{ line.text }}</li>
            }
        </ol>
        <!-- appPmdPager: LT/RT and PgUp/PgDn turn the log from anywhere in
             its dialog; older is "previous", as the buttons read. -->
        <div class="pages" appPmdPager (pmdPageTurn)="changePage($event)">
            @if (pageCount() > 1) {
            <app-pmd-page-cue side="prev" />
            }
            <button type="button" libGameBtn variant="secondary" [disabled]="page() === 0"
                [attr.aria-describedby]="hintId()"
                (click)="changePage(-1)">{{ labels().older }}</button>
            <span role="status">{{ labels().page }}</span>
            <button type="button" libGameBtn variant="secondary" [disabled]="page() === pageCount() - 1"
                [attr.aria-describedby]="hintId()"
                (click)="changePage(1)">{{ labels().newer }}</button>
            @if (pageCount() > 1) {
            <app-pmd-page-cue side="next" />
            }
            @if (hintId(); as id) {
            <span class="sr-only" [id]="id">{{ cue()!.hint }}</span>
            }
        </div>
    `,
    styles: [`
        :host { display: block; }
        .log-lines, .pages { font-size: calc(13px * var(--ui-font-scale, 1)); line-height: 1.3; }
        .log-lines { padding-left: 24px; overflow-wrap: anywhere; }
        .log-lines li { margin-bottom: 8px; }
        .pages { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
        .sr-only {
            position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
            overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
        }
    `],
})
export class DungeonLogPagesComponent {
    private readonly trans = inject(TranslationService);
    private readonly clock = inject(GAME_CLOCK);

    /** Oldest first, as the store keeps them. */
    readonly lines = input.required<readonly TurnMessage[]>();
    /** The list's accessible name. */
    readonly label = input.required<string>();
    readonly pageSize = input.required<number>();

    /** Bumps on every language switch. */
    private readonly lang = injectLanguageChanges();

    /** LT/RT or PgUp/PgDn beside Older/Newer; null on touch. */
    protected readonly cue = injectPageCue();
    private readonly hintSeq = ++logPagesSeq;
    /** The hint's id while there is a hint and a second page to turn to. */
    protected readonly hintId = computed(() =>
        this.cue() && this.pageCount() > 1 ? `pmd-log-pages-${this.hintSeq}-hint` : null,
    );

    protected readonly pageCount = computed(() =>
        Math.max(1, Math.ceil(this.lines().length / this.pageSize())),
    );
    /** Newest page first; a new set of lines starts back there. */
    protected readonly page = linkedSignal(() => this.pageCount() - 1);

    protected readonly pageLines = computed(() => {
        this.lang();
        const size = this.pageSize();
        const translate = aprilFoolsTranslate((key, params) => this.t(key, params), this.clock.gameDay());
        return this.lines()
            .slice(this.page() * size, (this.page() + 1) * size)
            .map(line => ({
                turn: this.t('story.dungeon.logPages.turn', { turn: line.turn }),
                text: translateLine(line, translate),
            }));
    });

    protected readonly labels = computed(() => {
        this.lang();
        return {
            older: this.t('story.dungeon.logPages.older'),
            newer: this.t('story.dungeon.logPages.newer'),
            page: this.t('story.dungeon.logPages.page', {
                page: this.page() + 1,
                total: this.pageCount(),
            }),
        };
    });

    protected changePage(delta: number): void {
        this.page.update(page => Math.max(0, Math.min(this.pageCount() - 1, page + delta)));
    }

    private t(key: string, params?: Record<string, unknown>): string {
        return String(this.trans.instant(key, params));
    }
}
