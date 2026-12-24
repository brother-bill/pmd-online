import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    linkedSignal,
    signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { GAME_CLOCK } from '../../../../../core/services/clock/game-clock';
import { aprilFoolsTranslate } from '../../../../../shared/lib/april-fools/april-fools';
import { translateLine } from '../../../../../shared/lib/log-line/log-line';
import { timesSuffix } from '../../../../../shared/lib/log-line/fold-ticks';
import type { TurnMessage } from '../../../../../shared/types/turn-message';
import type { PmdCursorRailHost } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdPagerDirective } from '../../../../../shared/components/cursor-list/pmd-pager.directive';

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
 * Paging rather than scrolling: an ordered list of a handful of lines over the
 * shared page rail, whose arrows (named Older and Newer) the dialog's roving
 * walk reaches by keyboard, d-pad and touch. The page counter is a status line
 * so a screen reader hears where it landed. It opens on the NEWEST page, because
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
    imports: [PmdCursorRailComponent, PmdPagerDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <ol class="log-lines" [attr.aria-label]="label()"
            [attr.start]="page() * pageSize() + 1" [attr.aria-describedby]="pager.describedBy() || null" aria-live="polite">
            @for (line of pageLines(); track $index) {
                <li>{{ line.turn }} {{ line.text }}</li>
            }
        </ol>
        <!-- appPmdPager: LT/RT and PgUp/PgDn turn the log from anywhere in
             its dialog; older is "previous", as the arrows are called. -->
        <div appPmdPager (pmdPageTurn)="changePage($event)">
            <app-pmd-cursor-rail [list]="pager" [hideSingle]="true" [announce]="false"
                [prevLabel]="labels().older" [nextLabel]="labels().newer">
                <span class="page" role="status">{{ labels().page }}</span>
            </app-pmd-cursor-rail>
        </div>
    `,
    styles: [`
        :host { display: block; }
        .log-lines, .page { font-size: calc(13px * var(--ui-font-scale, 1)); line-height: 1.3; }
        .log-lines { padding-left: 24px; overflow-wrap: anywhere; }
        .log-lines li { margin-bottom: 8px; }
        .page { padding-inline: 1em; }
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
                text: translateLine(line, translate) + timesSuffix(line.times),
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

    /** What the shared page rail reads and turns. */
    protected readonly pager: PmdCursorRailHost = {
        total: computed(() => this.lines().length),
        pageIndex: this.page,
        pageCount: this.pageCount,
        atStart: computed(() => this.page() === 0),
        atEnd: computed(() => this.page() >= this.pageCount() - 1),
        describedBy: signal(''),
        pageBy: direction => this.changePage(direction),
    };

    protected changePage(delta: number): void {
        this.page.update(page => Math.max(0, Math.min(this.pageCount() - 1, page + delta)));
    }

    private t(key: string, params?: Record<string, unknown>): string {
        return String(this.trans.instant(key, params));
    }
}
