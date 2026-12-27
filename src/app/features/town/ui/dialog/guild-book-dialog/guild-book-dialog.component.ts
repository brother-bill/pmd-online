import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { GuildBookPage } from '@singularity/pmd-contracts';
import type { PmdCursorRailHost } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdPagerDirective } from '../../../../../shared/components/cursor-list/pmd-pager.directive';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { guildBookPlace, turnGuildBook, weekStartText, type GuildBookLine } from '../../../lib/guild-book/guild-book';
import { GuildBookService } from '../../../services/guild-roll/guild-book.service';
import { GuildRollService } from '../../../services/guild-roll/guild-roll.service';
import { pixelArtCanvas } from '../../guild-emblem/guild-banner';
import { guildLabel } from '../../guild-emblem/guild-emblem-text';
import { guildGround } from '../../guild-emblem/guild-ground';
import { paintGuildBook } from '../../guild-emblem/guild-book-art';
import { paintLampRow } from '../../guild-emblem/guild-lamp-art';
import { GuildBandComponent } from '../guild-roll-dialog/guild-band.component';
import { GuildFaceComponent } from '../guild-roll-dialog/guild-face.component';
import { GuildSectionComponent } from '../guild-roll-dialog/guild-section.component';

/** The numbers a sentence spells out; any larger one is in digits. */
const NUMBER_KEYS: Readonly<Record<number, string>> = {
    2: 'story.guild_book.number.2',
    3: 'story.guild_book.number.3',
    4: 'story.guild_book.number.4',
    5: 'story.guild_book.number.5',
    6: 'story.guild_book.number.6',
    7: 'story.guild_book.number.7',
    8: 'story.guild_book.number.8',
    9: 'story.guild_book.number.9',
};
/** By `GUILD_LAMPS`: a row has two lamps at least and five at most. */
const LAMPS_KEYS: Readonly<Record<number, string>> = {
    2: 'story.guild_book.lamps.2',
    3: 'story.guild_book.lamps.3',
    4: 'story.guild_book.lamps.4',
    5: 'story.guild_book.lamps.5',
};

/**
 * The Guild's book (doc 102 §4 idea 8), from the floor of the Guild's corner:
 * a page for each week since the Guild was founded, open on this week's.
 *
 * Its sentences are fixed and translated, with the portraits of the members
 * they name. A page says what was done. One with nothing on it is blank, and
 * says no more than that.
 *
 * Controls: the two arrows under the page turn it, and so do LT/RT and
 * PgUp/PgDn wherever focus is. The page stays up until the next one is here,
 * so the pressed arrow keeps its focus; the week turned to is said in a polite
 * live region.
 *
 * Screen space (a CDK pane): real px, an explicit line-height on body text.
 */
@Component({
    selector: 'app-guild-book-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[style.--guild-strip]': 'strip()' },
    imports: [
        LibGameButtonDirective, PmdDialogFrameComponent, PmdCursorRailComponent, PmdPagerDirective,
        GuildBandComponent, GuildFaceComponent, GuildSectionComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('story.guild_book.title')" [quietFooter]="!paging()">
            <h2 class="title book-title" pmdDialogHeader>
                <img class="book-art" alt="" [attr.src]="bookUrl()" />
                {{ t('story.guild_book.title') }}
            </h2>
            <!-- Focus is parked on the whole of it, so the dialog opens at its top. -->
            <div #leaf class="leaf" role="group" tabindex="-1" cdkFocusInitial data-lib-focus-target
                [attr.aria-labelledby]="ids.week" [attr.aria-busy]="reading() || null">
                @if (guild(); as mine) {
                <app-guild-band compact [emblem]="mine.emblem">
                    <p class="guild-name">{{ label(mine) }}</p>
                </app-guild-band>
                }
                <app-guild-section icon="menu_book" [heading]="week()" [headingId]="ids.week">
                    @if (lines(); as written) {
                    @if (written.length > 0) {
                    <ul class="lines">
                        @for (line of written; track $index) {
                        <li class="line">
                            @if (guild(); as mine) {
                            <span class="faces">
                                @for (player of line.players; track player.userId) {
                                <app-guild-face [player]="player" [emblem]="mine.emblem" />
                                } @empty {
                                @if (lampUrl) {
                                <img class="lamp" alt="" [src]="lampUrl" />
                                }
                                }
                            </span>
                            }
                            <p class="sentence">{{ sentence(line) }}</p>
                        </li>
                        }
                    </ul>
                    } @else {
                    <p class="sentence">{{ t('story.guild_book.blank') }}</p>
                    }
                    } @else if (reading()) {
                    <p class="sentence">{{ t('story.guild_book.reading') }}</p>
                    } @else {
                    <p class="sentence">{{ t('story.guild_book.unreadable') }}</p>
                    <button type="button" libGameBtn variant="secondary" class="small retry" (click)="retry()">{{ t('story.guild_roll.retry') }}</button>
                    }
                </app-guild-section>
            </div>
            <p class="said" role="status">{{ said() }}</p>
            <div pmdDialogFooter>
                @if (paging()) {
                <div appPmdPager (pmdPageTurn)="turnPage($event)">
                    <app-pmd-cursor-rail [list]="pager" [announce]="false" />
                </div>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 480px;
            }

            .book-title {
                display: flex;
                align-items: center;
                gap: 0.5em;
            }

            /* The book on the hall's floor, 2 px to a pixel. */
            .book-art {
                flex: none;
                width: calc(58px * var(--ui-font-scale, 1));
                height: calc(40px * var(--ui-font-scale, 1));
                margin-block: -6px;
                image-rendering: pixelated;
            }

            .book-art:not([src]) {
                display: none;
            }

            /* Padded for the ring as every focus target is: pulled back, so its panels start where the others do. */
            .leaf {
                margin: calc(-1 * var(--lib-game-ring-clearance));
                padding: var(--lib-game-ring-clearance);
                /* Taking focus or a new page scrolls to the very top, past the frame's own padding. */
                scroll-margin-top: 100px;
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            .guild-name {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1.3;
                overflow-wrap: anywhere;
            }

            .lines {
                display: flex;
                flex-direction: column;
                gap: 6px;
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .line {
                display: flex;
                align-items: center;
                gap: 10px;
                padding: 6px;
                border-radius: 6px;
                background: rgba(255, 255, 255, 0.06);
            }

            .faces {
                display: flex;
                flex: 0 1 auto;
                flex-wrap: wrap;
                gap: 4px;
                max-width: 45%;
            }

            /* Pixel art scaled nearest neighbor, never smoothed: 2 px to a pixel, in a portrait's box. */
            .lamp {
                box-sizing: border-box;
                display: block;
                width: calc(36px * var(--ui-font-scale, 1));
                height: calc(36px * var(--ui-font-scale, 1));
                padding-inline: calc(3px * var(--ui-font-scale, 1));
                image-rendering: pixelated;
            }

            .sentence {
                flex: 1 1 0;
                min-width: 0;
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.45;
                overflow-wrap: anywhere;
            }

            .said {
                position: absolute;
                width: 1px;
                height: 1px;
                margin: -1px;
                overflow: hidden;
                clip-path: inset(50%);
                white-space: nowrap;
            }

            .lib-game-btn.small {
                align-self: flex-start;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                min-height: max(28px, calc(44 * var(--ui-real-px, 1px)));
                padding: 6px 10px;
            }
        `,
    ],
})
export class GuildBookDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly book = inject(GuildBookService);
    private readonly guilds = inject(GuildRollService);
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);
    private readonly leaf = viewChild.required<ElementRef<HTMLElement>>('leaf');

    private static nextId = 0;
    protected readonly ids = { week: `pmd-guild-book-week-${GuildBookDialogComponent.nextId++}` };

    protected readonly guild = computed(() => this.guilds.mine()?.membership?.guild ?? null);
    protected readonly strip = computed(() => guildGround(this.guild()?.emblem.primary ?? 'amber').strip);
    protected readonly bookUrl = computed(() => {
        const emblem = this.guild()?.emblem;
        return emblem ? (pixelArtCanvas(paintGuildBook(emblem))?.toDataURL() ?? null) : null;
    });
    protected readonly lampUrl = pixelArtCanvas(paintLampRow(1, 1))?.toDataURL() ?? null;

    /** The last page read, whichever week's: it says where the book starts and ends. */
    private readonly newest = signal(this.book.newest());
    /** The week the book is open on; null until the first page has been read. */
    private readonly weekKey = signal(this.newest()?.weekKey ?? null);
    /** That week's page; null when it could not be read. */
    private readonly page = signal(this.newest());
    private readonly pages = new Map<string, GuildBookPage>();
    protected readonly reading = signal(false);
    /** The page turned to, for the live region; empty until one has been. */
    protected readonly said = signal('');
    private asked = 0;

    protected readonly lines = computed(() => {
        const page = this.page();
        return page && this.book.lines(page);
    });
    protected readonly week = computed(() => {
        const [weekKey, newest] = [this.weekKey(), this.newest()];
        if (!weekKey || !newest || weekKey === newest.thisWeekKey) return this.t('story.guild_book.this-week');
        return this.t('story.guild_book.week', { date: weekStartText(weekKey, newest.thisWeekKey, documentLocale(this.document)) });
    });

    private readonly place = computed(() => {
        const [weekKey, newest] = [this.weekKey(), this.newest()];
        return weekKey && newest ? guildBookPlace(newest, weekKey) : { pages: 1, index: 0 };
    });
    protected readonly paging = computed(() => this.place().pages > 1);
    /** What the shared page rail reads and turns: a page is a week. */
    protected readonly pager: PmdCursorRailHost = {
        total: computed(() => this.place().pages),
        pageIndex: computed(() => this.place().index),
        pageCount: computed(() => this.place().pages),
        atStart: computed(() => this.place().index === 0),
        atEnd: computed(() => this.place().index === this.place().pages - 1),
        describedBy: signal(''),
        pageBy: direction => this.turnPage(direction),
    };

    constructor() {
        // The corner read this week's page when the player came in: read it again, under the one that is up.
        const page = this.newest();
        if (page) this.pages.set(page.weekKey, page);
        void this.open();
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected label(guild: { name: string; tag: string }): string {
        return guildLabel(this.trans, guild);
    }

    protected sentence(line: GuildBookLine): string {
        const names = new Intl.ListFormat(documentLocale(this.document), { type: 'conjunction' }).format(line.players.map(player => player.alias));
        const several = line.players.length > 1;
        switch (line.kind) {
            case 'founded':
                return this.t('story.guild_book.founded', { names });
            case 'joined':
                return this.t(several ? 'story.guild_book.joined.many' : 'story.guild_book.joined.one', { names });
            case 'rescues':
                return line.count === 1
                    ? this.t('story.guild_book.rescues.one', { names })
                    : this.t('story.guild_book.rescues.many', { names, count: this.numberText(line.count) });
            case 'raid':
                return this.t(several ? 'story.guild_book.raid.many' : 'story.guild_book.raid.one', { names, boss: line.boss });
            case 'lamps':
                return this.t(LAMPS_KEYS[line.size] ?? 'story.guild_book.lamps.5');
        }
    }

    /** One page on or back; nothing past either end. */
    protected turnPage(direction: 1 | -1): void {
        const [weekKey, newest] = [this.weekKey(), this.newest()];
        const week = weekKey && newest && turnGuildBook(newest, weekKey, direction);
        if (week) void this.turnTo(week);
    }

    /** The page that could not be read, again. */
    protected async retry(): Promise<void> {
        const week = this.weekKey();
        await (week ? this.turnTo(week) : this.open());
        // The pressed button went with the failure: focus stays on the page.
        afterNextRender(() => {
            if (this.document.activeElement === this.document.body) this.leaf().nativeElement.focus();
        }, { injector: this.injector });
    }

    /** Read this week's page. One that is up already stays when the read fails. */
    private async open(): Promise<void> {
        const page = await this.read();
        if (page) this.show(page.weekKey, page);
    }

    private async turnTo(week: string): Promise<void> {
        const kept = this.pages.get(week);
        // A page turned back to is as it was; whatever was still being read is not wanted now.
        if (kept) this.asked++;
        const page = kept ?? (await this.read(week));
        if (page === undefined) return;
        this.reading.set(false);
        this.show(week, page);
        // A page turned to is read from its top.
        this.leaf().nativeElement.scrollIntoView?.({ block: 'start' });
        const lines = this.lines();
        const words = lines === null ? this.t('story.guild_book.unreadable') : lines.length === 0 ? this.t('story.guild_book.blank') : '';
        this.said.set([this.week(), words].filter(Boolean).join('\n'));
    }

    /** The page read, null when it could not be, or undefined when another was asked for since. */
    private async read(week?: string): Promise<GuildBookPage | null | undefined> {
        const asked = ++this.asked;
        this.reading.set(true);
        const page = await this.book.read(week);
        if (asked !== this.asked) return undefined;
        this.reading.set(false);
        return page;
    }

    private show(week: string, page: GuildBookPage | null): void {
        this.weekKey.set(week);
        this.page.set(page);
        if (!page) return;
        this.newest.set(page);
        this.pages.set(week, page);
    }

    private numberText(count: number): string {
        const key = NUMBER_KEYS[count];
        return key ? this.t(key) : new Intl.NumberFormat(documentLocale(this.document)).format(count);
    }
}
