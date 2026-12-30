import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import type { PlayerNotice } from '@singularity/pmd-contracts';
import { EN_PACK } from '../../../../../../testing/en-pack';
import { PlayerNoticeDialogComponent, type PlayerNoticeDialogData } from './player-notice-dialog.component';

/**
 * One notice from an admin: the player reads what was said, what changed in
 * their save, how long a ban lasts and where to appeal; a notice that must
 * be acknowledged is left only by acknowledging (or, after a failed try,
 * put off).
 */

function playerNotice(over: Partial<PlayerNotice> = {}): PlayerNotice {
    return {
        id: '11111111-1111-4111-8111-111111111111',
        level: 'warning',
        createdAt: '2026-12-10T10:00:00.000Z',
        summary: 'Your gold was far above what play can earn.',
        changes: [{ label: 'Gold', before: '9,999,999', after: '12,400' }],
        mustAcknowledge: true,
        acknowledgedAt: null,
        ...over,
    };
}

function data(over: Partial<PlayerNoticeDialogData> = {}): PlayerNoticeDialogData {
    return { notice: playerNotice(), ban: null, restricted: false, appealUrl: 'https://discord.gg/example', acknowledge: null, ...over };
}

async function render(dialogData: PlayerNoticeDialogData) {
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [PlayerNoticeDialogComponent, TranslateModule.forRoot()],
        providers: [
            { provide: DialogRef, useValue: { close, config: { disableClose: dialogData.acknowledge !== null } } },
            { provide: DIALOG_DATA, useValue: dialogData },
        ],
    }).compileComponents();
    // The real English pack: the dialog's words are the ones that ship.
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN_PACK as Record<string, string>);
    translate.use('en');
    document.documentElement.lang = 'en';
    const fixture = TestBed.createComponent(PlayerNoticeDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = (testId: string) => el.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
    return { el, fixture, close, button };
}

describe('PlayerNoticeDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('shows the summary as written and each change before and after', async () => {
        const { el } = await render(data());
        expect(el.querySelector('h2')?.textContent).toContain('A warning from the Guild');
        expect(el.querySelector('[data-testid="player-notice-summary"]')?.textContent).toBe(
            'Your gold was far above what play can earn.',
        );
        const table = el.querySelector('[data-testid="player-notice-changes"]');
        expect(table?.querySelector('caption')?.textContent).toContain('What changed in your save');
        expect([...(table?.querySelectorAll('thead th') ?? [])].map(th => th.textContent?.trim())).toEqual(['What', 'Before', 'After']);
        const row = table?.querySelector('tbody tr');
        expect(row?.querySelector('th[scope="row"]')?.textContent).toBe('Gold');
        expect([...(row?.querySelectorAll('td') ?? [])].map(td => td.textContent)).toEqual(['9,999,999', '12,400']);
    });

    it('shows no change table when nothing was changed', async () => {
        const { el } = await render(data({ notice: playerNotice({ level: 'note', changes: [], mustAcknowledge: false }) }));
        expect(el.querySelector('[data-testid="player-notice-changes"]')).toBeNull();
        expect(el.querySelector('h2')?.textContent).toContain('A note from the Guild');
    });

    it('links the appeal, in a new tab said out loud', async () => {
        const { el } = await render(data());
        const link = el.querySelector<HTMLAnchorElement>('[data-testid="player-notice-appeal"]');
        expect(link?.getAttribute('href')).toBe('https://discord.gg/example');
        expect(link?.target).toBe('_blank');
        expect(link?.rel).toContain('noopener');
        expect(link?.textContent).toContain('Appeal on Discord');
        expect(link?.textContent).toContain('(opens in a new tab)');
    });

    it('has no appeal link where the deployment has none', async () => {
        const { el } = await render(data({ appealUrl: null }));
        expect(el.querySelector('[data-testid="player-notice-appeal"]')).toBeNull();
    });

    it('a ban shows its end date', async () => {
        const { el } = await render(
            data({
                notice: playerNotice({ level: 'ban' }),
                ban: { since: '2026-12-10T10:00:00.000Z', until: '2027-01-10T10:00:00.000Z' },
            }),
        );
        expect(el.querySelector('h2')?.textContent).toContain('Online play suspended');
        const line = el.querySelector('[data-testid="player-notice-ban"]')?.textContent ?? '';
        expect(line).toContain('You cannot play online until');
        expect(line).toContain('2027');
    });

    it('a ban with no end says it is permanent', async () => {
        const { el } = await render(
            data({ notice: playerNotice({ level: 'ban' }), ban: { since: '2026-12-10T10:00:00.000Z', until: null } }),
        );
        expect(el.querySelector('[data-testid="player-notice-ban"]')?.textContent).toContain('This ban is permanent.');
    });

    it('a ban notice whose ban is over says so', async () => {
        const { el } = await render(data({ notice: playerNotice({ level: 'ban' }), ban: null }));
        expect(el.querySelector('[data-testid="player-notice-ban"]')?.textContent).toContain('This ban has ended');
    });

    it('explains a ban with no notice at all', async () => {
        const { el } = await render(data({ notice: null, ban: { since: '2026-12-10T10:00:00.000Z', until: null } }));
        expect(el.querySelector('h2')?.textContent).toContain('Online play suspended');
        expect(el.querySelector('[data-testid="player-notice-ban"]')).not.toBeNull();
    });

    it('a dismissible notice closes with OK', async () => {
        const { button, close } = await render(data({ notice: playerNotice({ level: 'note', mustAcknowledge: false }) }));
        expect(button('player-notice-acknowledge')).toBeNull();
        button('player-notice-close')?.click();
        expect(close).toHaveBeenCalledWith('closed');
    });

    it('a must-acknowledge notice offers only the acknowledgment, and closes once it is recorded', async () => {
        const acknowledge = vi.fn(async () => true);
        const { button, close, fixture } = await render(data({ acknowledge }));
        expect(button('player-notice-close')).toBeNull();
        expect(button('player-notice-later')).toBeNull();
        expect(button('player-notice-acknowledge')?.textContent).toContain('I understand');

        button('player-notice-acknowledge')?.click();
        await fixture.whenStable();
        expect(acknowledge).toHaveBeenCalledTimes(1);
        expect(close).toHaveBeenCalledWith('acknowledged');
    });

    it('a failed acknowledgment says so, offers Try again, and only then Close for now', async () => {
        const acknowledge = vi.fn(async () => false);
        const { el, button, close, fixture } = await render(data({ acknowledge }));

        button('player-notice-acknowledge')?.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(close).not.toHaveBeenCalled();
        expect(el.querySelector('[role="status"]')?.textContent).toContain('could not be recorded');
        expect(button('player-notice-acknowledge')?.textContent).toContain('Try again');

        button('player-notice-later')?.click();
        expect(close).toHaveBeenCalledWith('later');
    });

    it('treats an acknowledgment that throws as a failed one', async () => {
        const acknowledge = vi.fn(async () => {
            throw new Error('offline');
        });
        const { button, close, fixture } = await render(data({ acknowledge }));
        button('player-notice-acknowledge')?.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(close).not.toHaveBeenCalled();
        expect(button('player-notice-later')).not.toBeNull();
    });

    describe('a restriction', () => {
        const restricted = (over: Partial<PlayerNoticeDialogData> = {}) =>
            data({ restricted: true, notice: playerNotice({ summary: 'A value the game cannot give.', changes: [] }), ...over });

        it('says the reason, what is closed, what stays open and where to write, with the appeal link', async () => {
            const { el } = await render(restricted());
            expect(el.querySelector('h2')?.textContent).toContain('Your account is restricted');
            expect(el.querySelector('[data-testid="player-notice-summary"]')?.textContent).toBe('A value the game cannot give.');
            const closed = el.querySelector('[data-testid="player-notice-closed"]');
            expect([...(closed?.querySelectorAll('p') ?? [])].map(p => p.textContent)).toEqual([
                'Until you accept a correction, these are closed to you: rankings, Spar, the market, prizes, guild changes, and gifts, sends and trades to others.',
                'You can still play, save, chat, rescue and join friends. Nothing was deleted.',
                'To accept a correction, or to appeal, write to us on Discord.',
            ]);
            const link = el.querySelector('[data-testid="player-notice-appeal"]');
            expect(el.querySelector(`#${link?.getAttribute('aria-describedby')}`)?.textContent).toContain('write to us on Discord');
            expect(el.querySelector('.appeal-hint')).toBeNull();
        });

        it('reads the reason and what is closed out with the button focus lands on', async () => {
            const { el, button } = await render(restricted({ acknowledge: async () => true }));
            const ids = button('player-notice-acknowledge')?.getAttribute('aria-describedby')?.split(' ') ?? [];
            expect(ids.map(id => el.querySelector(`#${id}`)?.getAttribute('data-testid')))
                .toEqual(['player-notice-summary', 'player-notice-closed']);
        });

        it('set without a notice, still says what is closed', async () => {
            const { el, button } = await render(restricted({ notice: null }));
            expect(el.querySelector('h2')?.textContent).toContain('Your account is restricted');
            expect(button('player-notice-close')?.getAttribute('aria-describedby')).toBe('player-notice-closed');
        });
    });
});
