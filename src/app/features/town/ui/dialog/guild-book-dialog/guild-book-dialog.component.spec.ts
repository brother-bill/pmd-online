import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { GuildBookPage, GuildMember, MyGuildResponse } from '@singularity/pmd-contracts';
import { enInstant } from '../../../../../../testing/en-pack';
import { PageOwnerService } from '../../../../../core/services/input/page-owner.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { guildBookLines } from '../../../lib/guild-book/guild-book';
import { GuildBookService } from '../../../services/guild-roll/guild-book.service';
import { GuildRollService } from '../../../services/guild-roll/guild-roll.service';
import { GuildBookDialogComponent } from './guild-book-dialog.component';

/** The Guild's book, read in the real English (doc 102 §4 idea 8). */

const FOUNDED = '2026-12-01T18:00:00.000Z';
const member = (userId: number, alias: string, joinedAt = '2026-12-10T00:00:00.000Z'): GuildMember => ({
    player: { userId, alias, teamName: '', aliasAvatar: 'Eevee', leaderSpecies: 'Pikachu', rankTier: 1 }, role: 'member', joinedAt,
});
const GUILD = {
    id: 7, name: 'Lamp Bearers', tag: 'LAMP', emblem: { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' },
    foundedAt: FOUNDED, members: [member(1, 'Ren', FOUNDED), member(2, 'Ana'), member(3, 'Bo'), member(4, 'Noor')],
};
const page = (weekKey: string, over: Partial<GuildBookPage> = {}): GuildBookPage =>
    ({ weekKey, firstWeekKey: '2026-W50', thisWeekKey: '2026-W52', joined: [], rescues: [], raid: null, lamps: null, ...over });
const deed = (userId: number, day = '2026-12-22') => ({ userId, day });
const BUSY = page('2026-W52', {
    joined: [deed(2)],
    rescues: [{ ...deed(4), count: 1 }, { ...deed(3), count: 1 }, { ...deed(4, '2026-12-23'), count: 1 }, { ...deed(2), count: 12 }],
    raid: { boss: 'Rayquaza', dexNo: 384, cleared: [deed(2), deed(3)] },
    lamps: { boss: 'Rayquaza', dexNo: 384, day: '2026-12-24', size: 5 },
});
const FIRST = page('2026-W50', { joined: [deed(1, '2026-12-07')] });
const flat = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();

async function setup(newest: GuildBookPage | null = BUSY, answers: Record<string, GuildBookPage | null> = { '2026-W51': page('2026-W51'), '2026-W50': FIRST }) {
    const read = vi.fn(async (week?: string): Promise<GuildBookPage | null> => answers[week ?? 'now'] ?? (week === undefined && !('now' in answers) ? newest : null));
    const mine = signal({ membership: { guild: GUILD } } as unknown as MyGuildResponse);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [GuildBookDialogComponent],
        providers: [
            { provide: GuildBookService, useValue: {
                newest: signal(newest), read,
                lines: (of: GuildBookPage) => guildBookLines({ page: of, guild: GUILD, hidden: () => false }),
            } },
            { provide: GuildRollService, useValue: { mine } },
            { provide: PortraitLoaderService, useValue: { getManifest: async () => null } },
            { provide: TranslationService, useValue: { instant: enInstant } },
        ],
    });
    const fixture = TestBed.createComponent(GuildBookDialogComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
        for (let i = 0; i < 4; i++) {
            fixture.detectChanges();
            await fixture.whenStable();
        }
    };
    await settle();
    const arrow = (key: 'prev_page' | 'next_page') => el.querySelector<HTMLButtonElement>(`button[aria-label="${enInstant(`list_nav.${key}`)}"]`);
    return {
        el, read, settle, answers, arrow,
        week: () => flat(el.querySelector('.sub-title')!.textContent),
        lines: () => [...el.querySelectorAll('.line')].map(line => flat(line.textContent)),
        words: () => flat(el.querySelector('.leaf')!.textContent),
        said: () => flat(el.querySelector('[role=status]')!.textContent),
        turn: async (key: 'prev_page' | 'next_page') => {
            arrow(key)!.focus();
            arrow(key)!.click();
            await settle();
        },
    };
}

afterEach(() => document.body.replaceChildren());

describe('GuildBookDialogComponent', () => {
    it('opens on this week and writes each deed as a sentence, the members\' faces beside it', async () => {
        const h = await setup();
        expect(h.week()).toBe('This week');
        expect(h.lines()).toEqual([
            'Ana joined.',
            'Noor answered two calls for help.',
            'Bo answered a call for help.',
            'Ana answered 12 calls for help.',
            'Ana and Bo cleared the raid: Rayquaza.',
            'All five lamps were lit.',
        ]);
        expect([...h.el.querySelectorAll('.line')].map(line => line.querySelectorAll('app-guild-face').length)).toEqual([1, 1, 1, 1, 2, 0]);
        // Nothing is announced before the player turns a page: opening the dialog reads it.
        expect(h.said()).toBe('');
        expect(h.el.querySelector('.leaf')!.getAttribute('aria-labelledby')).toBe(h.el.querySelector('.sub-title')!.id);
    });

    it('turns back to the founding and no further, says each week, and keeps focus on the arrows', async () => {
        const h = await setup();
        expect(h.arrow('next_page')!.disabled).toBe(true);
        await h.turn('prev_page');
        expect(h.week()).toBe('Week of December 14');
        expect(h.words()).toContain('This page is blank.');
        expect(h.said()).toBe('Week of December 14 This page is blank.');
        expect(document.activeElement).toBe(h.arrow('prev_page'));
        await h.turn('prev_page');
        expect(h.lines()).toEqual(['Ren founded the Guild.']);
        expect(h.said()).toBe('Week of December 7');
        expect(h.arrow('prev_page')!.disabled).toBe(true);
        // The arrow ran out of pages: its neighbor has the focus, not the page.
        expect(document.activeElement).toBe(h.arrow('next_page'));
        const asked = h.read.mock.calls.length;
        await h.turn('next_page');
        await h.turn('next_page');
        expect(h.week()).toBe('This week');
        expect(h.read.mock.calls.length).toBe(asked);
    });

    it('turns by the page keys from anywhere in the dialog, and past neither end', async () => {
        const h = await setup();
        const pager = h.el.querySelector<HTMLElement>('[data-pmd-page-owner]')!;
        expect(pager).not.toBeNull();
        const owner = TestBed.inject(PageOwnerService) as unknown as { owners: { element: HTMLElement; pageBy(direction: 1 | -1): void }[] | Set<{ element: HTMLElement; pageBy(direction: 1 | -1): void }> };
        const page = [...owner.owners].find(candidate => candidate.element === pager)!;
        page.pageBy(1);
        await h.settle();
        expect(h.week()).toBe('This week');
        page.pageBy(-1);
        await h.settle();
        expect(h.week()).toBe('Week of December 14');
    });

    it('has no arrows in the week the Guild was founded', async () => {
        const h = await setup(page('2026-W52', { firstWeekKey: '2026-W52', joined: [deed(1)] }), {});
        expect(h.lines()).toEqual(['Ren founded the Guild.']);
        expect(h.arrow('prev_page')).toBeNull();
    });

    it('says a page cannot be read, and reads it on Try again with focus back on the page', async () => {
        const h = await setup(BUSY, { '2026-W51': null });
        await h.turn('prev_page');
        expect(h.words()).toContain('This page can\'t be read right now.');
        expect(h.said()).toBe('Week of December 14 This page can\'t be read right now.');
        h.answers['2026-W51'] = page('2026-W51', { lamps: { boss: 'Mewtwo', dexNo: 150, day: '2026-12-18', size: 2 } });
        const retry = h.el.querySelector<HTMLButtonElement>('.retry')!;
        retry.focus();
        retry.click();
        await h.settle();
        expect(h.lines()).toEqual(['Both lamps were lit.']);
        expect(document.activeElement).toBe(h.el.querySelector('.leaf'));
    });

    it('keeps the page the corner read when it cannot be read again', async () => {
        const h = await setup(BUSY, { now: null });
        expect(h.read).toHaveBeenCalledOnce();
        expect(h.lines()).toHaveLength(6);
    });

    it('shows what has been written since the corner read it', async () => {
        const h = await setup(page('2026-W52'), { now: BUSY });
        expect(h.lines()).toHaveLength(6);
        expect(h.said()).toBe('');
    });

    it('gives a page turned to twice the last week asked for', async () => {
        const h = await setup();
        let late: (page: GuildBookPage) => void = () => undefined;
        h.read.mockImplementationOnce(() => new Promise(resolve => (late = resolve)));
        await h.turn('prev_page');
        expect(h.week()).toBe('This week');
        expect(h.el.querySelector('.leaf')!.getAttribute('aria-busy')).toBe('true');
        await h.turn('prev_page');
        late(page('2026-W51', { joined: [deed(4)] }));
        await h.settle();
        expect(h.week()).toBe('Week of December 14');
        expect(h.lines()).toEqual([]);
        expect(h.el.querySelector('.leaf')!.hasAttribute('aria-busy')).toBe(false);
    });
});
