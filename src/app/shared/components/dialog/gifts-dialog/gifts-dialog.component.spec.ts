import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { signal } from '@angular/core';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { PlayerGift } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { GiftService } from '../../../../core/services/grant/gift.service';
import type { GiftAcceptOutcome, GiftDeclineOutcome, MailboxState } from '../../../../core/services/grant/gift.service';
import { StoryStateService } from '../../../../core/services/story/story-state.service';
import { GiftsDialogComponent, type GiftsDialogData } from './gifts-dialog.component';

/**
 * The gifts dialog (#2662): each gift as a card — who, what it knows, the
 * admin's note — with Accept (final) and Decline (pending only), the outcome
 * said under the card it answers, and first focus on Close so an unread
 * press takes no final action. What accept and decline DO is
 * `gift.service.spec.ts`.
 */

const gift = (overrides: Partial<PlayerGift> = {}): PlayerGift => ({
    id: '2b0f3c1e-8d4a-4f6b-9c2d-1e3f5a7b9c0d',
    status: 'pending',
    pokemon: { species: 'Eevee', dexNo: 133, shiny: true, gender: 'F', level: 12, moves: ['Quick Attack', 'Bite'] },
    message: 'For helping out at the café.',
    createdAt: '2026-10-17T09:00:00.000Z',
    declinedAt: null,
    ...overrides,
});

function settle(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, 0));
}

async function setup(data: GiftsDialogData, mailbox: { state?: MailboxState; gifts?: PlayerGift[] } = {}) {
    const close = vi.fn();
    const gifts = signal<readonly PlayerGift[]>(mailbox.gifts ?? []);
    const service = {
        gifts,
        refresh: vi.fn(async () => mailbox.state ?? 'ready'),
        recoverAccepts: vi.fn(async () => []),
        accept: vi.fn<(id: string) => Promise<GiftAcceptOutcome>>(),
        decline: vi.fn<(id: string) => Promise<GiftDeclineOutcome>>(),
    };
    await TestBed.configureTestingModule({
        imports: [GiftsDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close } },
            { provide: GiftService, useValue: service },
            { provide: StoryStateService, useValue: { speciesName: (species: string) => species } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        params ? `${key} ${JSON.stringify(params)}` : key,
                },
            },
            { provide: DialogService, useValue: { walkFocus: vi.fn(), drivesInput: () => false } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject() },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(GiftsDialogComponent);
    fixture.detectChanges();
    // The mailbox's read is the component's own promise, which a zoneless
    // fixture does not wait for.
    await settle();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector);
    return { fixture, root, close, service, button };
}

describe('GiftsDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('shows an arrival as a card: name, coat, level, moves and the note', async () => {
        const { root, button } = await setup({ mode: 'arrival', gifts: [gift()] });
        expect(root.querySelector('h2')?.textContent).toContain('story.gift.title.arrival');
        const name = root.querySelector('.name')!;
        expect(name.textContent).toContain('Eevee');
        expect(name.textContent).toContain('★');
        expect(name.textContent).toContain('♀');
        expect(name.getAttribute('aria-label')).toBe(
            'Eevee, story.gift.shinyAria, story.gift.femaleAria, story.gift.level {"level":12}',
        );
        expect(root.textContent).toContain('story.gift.moves {"moves":"Quick Attack, Bite"}');
        expect(root.textContent).toContain('story.gift.note {"message":"For helping out at the café."}');
        expect(root.textContent).toContain('story.gift.finalNote');
        expect(button('button.accept')).not.toBeNull();
        expect(button('button.decline')).not.toBeNull();
    });

    it('starts focus on Close, never on a final action', async () => {
        const { button, close } = await setup({ mode: 'arrival', gifts: [gift()] });
        expect(button('button.close')!.hasAttribute('cdkFocusInitial')).toBe(true);
        expect(button('button.accept')!.hasAttribute('cdkFocusInitial')).toBe(false);
        button('button.close')!.click();
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('says the arrival under its card once accepted, and offers nothing more', async () => {
        const { fixture, root, service, button } = await setup({ mode: 'arrival', gifts: [gift()] });
        service.accept.mockResolvedValue({ ok: true, entry: {} as never, gift: gift({ status: 'accepted' }) });
        button('button.accept')!.click();
        await settle();
        fixture.detectChanges();

        expect(service.accept).toHaveBeenCalledWith(gift().id);
        expect(root.querySelector('.result')?.textContent).toContain('story.gift.accepted {"name":"Eevee"}');
        expect(button('button.accept')).toBeNull();
    });

    it('keeps the buttons when a refusal leaves the gift in the mailbox', async () => {
        const { fixture, root, service, button } = await setup({ mode: 'arrival', gifts: [gift()] });
        service.accept.mockResolvedValue({ ok: false, reason: 'roster-full' });
        button('button.accept')!.click();
        await settle();
        fixture.detectChanges();

        expect(root.querySelector('.result')?.textContent).toContain('story.gift.refusal.rosterFull');
        expect(button('button.accept')).not.toBeNull();
    });

    it('turns a declined card into one that can still be accepted', async () => {
        const { fixture, root, service, button } = await setup({ mode: 'arrival', gifts: [gift()] });
        service.decline.mockResolvedValue({ ok: true, gift: gift({ status: 'declined', declinedAt: '2026-10-17T12:00:00.000Z' }) });
        button('button.decline')!.click();
        await settle();
        fixture.detectChanges();

        expect(root.querySelector('.result')?.textContent).toContain('story.gift.declined');
        expect(button('button.accept')).not.toBeNull();
        expect(button('button.decline')).toBeNull();
    });

    it('reads the mailbox as it opens: declined gifts carry a chip and only Accept', async () => {
        const declined = gift({ status: 'declined', declinedAt: '2026-10-17T12:00:00.000Z' });
        const { root, service, button } = await setup({ mode: 'mailbox' }, { gifts: [declined] });
        expect(service.recoverAccepts).toHaveBeenCalled();
        expect(service.refresh).toHaveBeenCalled();
        expect(root.querySelector('h2')?.textContent).toContain('story.gift.title.mailbox');
        expect(root.querySelector('.chip')?.textContent).toContain('story.gift.declinedChip');
        expect(button('button.accept')).not.toBeNull();
        expect(button('button.decline')).toBeNull();
    });

    it('says an empty mailbox, and an unreachable one with a retry', async () => {
        const empty = await setup({ mode: 'mailbox' });
        expect(empty.root.textContent).toContain('story.gift.empty');
        TestBed.resetTestingModule();

        const down = await setup({ mode: 'mailbox' }, { state: 'offline' });
        expect(down.root.textContent).toContain('story.gift.offline');
        expect(down.button('button.retry')).not.toBeNull();
    });
});
