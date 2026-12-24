import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { signal } from '@angular/core';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { esInstant } from '../../../../../../testing/es-pack';
import { GIFT_LIMITS, PLAYER_REPORT_REASONS, type PlayerGift, type PlayerReportReason } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { GiftService } from '../../../../../core/services/grant/gift.service';
import type {
    GiftAcceptOutcome,
    GiftDeclineOutcome,
    GiftReplyOutcome,
    MailboxState,
} from '../../../../../core/services/grant/gift.service';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { GiftsDialogComponent, openGiftsDialog, type GiftsDialogData } from './gifts-dialog.component';

/**
 * The gifts dialog (#2662): each gift as a card — who, what it knows, the
 * admin's note — with Accept (final) and Decline (pending only), the outcome
 * said under the card it answers, and first focus on the title so an unread
 * press takes no final action. A message-only gift (#3380) is a card from
 * the developer with "Got it", and one that asked for a reply grows a
 * labelled reply box once accepted. An item gift (doc 81 §5) lists its rows
 * and says where each went. A reply to a report (#7515) says which report it
 * answers. What accept, decline and reply DO is
 * `gift.service.spec.ts`.
 */

const OTHER_ID = '7c9e1a3b-5d2f-4e6a-8b0c-2d4f6a8b0c1e';

const gift = (overrides: Partial<PlayerGift> = {}): PlayerGift => ({
    id: '2b0f3c1e-8d4a-4f6b-9c2d-1e3f5a7b9c0d',
    status: 'pending',
    pokemon: { species: 'Eevee', dexNo: 133, shiny: true, gender: 'F', level: 12, moves: ['Quick Attack', 'Bite'] },
    message: 'For helping out at the café.',
    replyMode: 'none',
    reply: null,
    createdAt: '2026-10-17T09:00:00.000Z',
    declinedAt: null,
    money: null,
    items: null,
    ...overrides,
});

/** A money gift (doc 81 §8). */
const poke = (overrides: Partial<PlayerGift> = {}): PlayerGift =>
    gift({ pokemon: null, money: 5000, message: 'For the café opening.', ...overrides });

/** An item gift (doc 81 §5): two rows and a note. */
const parcel = (overrides: Partial<PlayerGift> = {}): PlayerGift =>
    gift({
        pokemon: null,
        items: [
            { itemId: 'oran_berry', qty: 3 },
            { itemId: 'reviver_seed', qty: 1 },
        ],
        message: 'Snacks for the road.',
        ...overrides,
    });

const note = (overrides: Partial<PlayerGift> = {}): PlayerGift =>
    gift({ pokemon: null, message: 'Thanks for playtesting!\nWhat should we build next?', replyMode: 'freeText', ...overrides });

function settle(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, 0));
}

async function setup(data: GiftsDialogData, mailbox: { state?: MailboxState; gifts?: PlayerGift[]; instant?: typeof esInstant } = {}) {
    const close = vi.fn();
    const gifts = signal<readonly PlayerGift[]>(mailbox.gifts ?? []);
    const service = {
        gifts,
        refresh: vi.fn(async () => mailbox.state ?? 'ready'),
        recoverAccepts: vi.fn(async () => []),
        accept: vi.fn<(id: string) => Promise<GiftAcceptOutcome>>(),
        decline: vi.fn<(id: string) => Promise<GiftDeclineOutcome>>(),
        reply: vi.fn<(id: string, text: string) => Promise<GiftReplyOutcome>>(),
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
                    instant: mailbox.instant ?? ((key: string, params?: Record<string, unknown>) =>
                        params ? `${key} ${JSON.stringify(params)}` : key),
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
    const press = async (selector: string) => {
        button(selector)!.click();
        await settle();
        fixture.detectChanges();
    };
    return { fixture, root, close, service, button, press };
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

    it.each([
        ['one message', [note()], 'story.gift.title.message', false],
        ['two messages', [note(), note({ id: OTHER_ID })], 'story.gift.title.messageMany', false],
        ['one gift', [gift()], 'story.gift.title.arrival', true],
        ['two gifts', [gift(), poke({ id: OTHER_ID })], 'story.gift.title.arrivalMany', true],
        ['a gift and a message', [gift(), note({ id: OTHER_ID })], 'story.gift.title.arrivalMany', true],
    ])('%s: the title, and the Guild line under it only when there is a gift', async (_, gifts, title, intro) => {
        const { root } = await setup({ mode: 'arrival', gifts });
        expect(root.querySelector('h2')!.textContent!.trim()).toBe(title);
        expect(root.querySelectorAll('.note')).toHaveLength(intro ? 1 : 0);
        expect(root.textContent!.includes('story.gift.intro')).toBe(intro);
    });

    it('keeps the message title once the message is read', async () => {
        const { root, service, press } = await setup({ mode: 'arrival', gifts: [note()] });
        service.accept.mockResolvedValue({ ok: true, entry: null, money: null, gift: note({ status: 'accepted' }) });
        await press('button.accept');
        expect(root.querySelector('.result')?.textContent).toContain('story.gift.letter.read');
        expect(root.querySelector('h2')!.textContent!.trim()).toBe('story.gift.title.message');
    });

    it('has no Close of its own (that is the frame X) and nothing claims first focus', async () => {
        const { root } = await setup({ mode: 'arrival', gifts: [gift()] });
        expect(root.querySelector('.frame-foot button')).toBeNull();
        expect(root.querySelector('[cdkFocusInitial]')).toBeNull();
    });

    it('opens on its title, never on a final action, and an unread press takes nothing', async () => {
        const accept = vi.fn<(id: string) => Promise<GiftAcceptOutcome>>();
        TestBed.configureTestingModule({
            providers: [
                { provide: GiftService, useValue: { gifts: signal([]), refresh: vi.fn(), recoverAccepts: vi.fn(async () => []), accept } },
                { provide: StoryStateService, useValue: { speciesName: (species: string) => species } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: LibSoundFxService, useValue: { play: vi.fn() } },
                {
                    provide: LibGamepadService,
                    useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject() },
                },
            ],
        });
        const dialogs = TestBed.inject(DialogService);
        openGiftsDialog(dialogs, { mode: 'arrival', gifts: [gift()] });
        try {
            await TestBed.inject(ApplicationRef).whenStable();
            const focused = document.activeElement as HTMLElement;
            expect(focused.matches('app-gifts-dialog h2.title')).toBe(true);
            focused.click();
            focused.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            await settle();
            expect(accept).not.toHaveBeenCalled();
            expect(document.querySelector('app-gifts-dialog button.accept')).not.toBeNull();
        } finally {
            dialogs.closeAll();
        }
    });

    it('says the arrival under its card once accepted, and offers nothing more', async () => {
        const { fixture, root, service, button } = await setup({ mode: 'arrival', gifts: [gift()] });
        service.accept.mockResolvedValue({ ok: true, entry: {} as never, money: null, gift: gift({ status: 'accepted' }) });
        button('button.accept')!.click();
        await settle();
        fixture.detectChanges();

        expect(service.accept).toHaveBeenCalledWith(gift().id);
        expect(root.querySelector('.result')?.textContent).toContain('story.gift.accepted {"name":"Eevee"}');
        expect(button('button.accept')).toBeNull();
        // It never asked for a reply.
        expect(root.querySelector('textarea')).toBeNull();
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

    describe('a message of 1,000 characters', () => {
        const LONG = `${'Sorry about the lost save. '.repeat(36)}\n\nThe developer`.padEnd(1000, '!');

        /** jsdom has no layout: state the text's box, then let the directive read it. */
        function overflow(fixture: Awaited<ReturnType<typeof setup>>['fixture'], text: HTMLElement): void {
            Object.defineProperty(text, 'scrollHeight', { configurable: true, value: 600 });
            Object.defineProperty(text, 'clientHeight', { configurable: true, value: 200 });
            fixture.debugElement
                .query(node => node.nativeElement === text)
                .injector.get(PmdDialogScrollDirective)
                .remeasure();
            fixture.detectChanges();
        }

        for (const [kind, build, selector] of [
            ['a letter', note, '.letter-body'],
            ['a Pokémon gift', gift, '.message'],
            ['a money gift', poke, '.message'],
            ['an item gift', parcel, '.message'],
        ] as const) {
            it(`${kind}: shown whole, scrolling inside the card, with the buttons after it and outside it`, async () => {
                const { fixture, root, button } = await setup({ mode: 'arrival', gifts: [build({ message: LONG })] });
                const text = root.querySelector<HTMLElement>(selector)!;
                expect(text.textContent).toContain(selector === '.message' ? JSON.stringify(LONG) : LONG);
                const style = getComputedStyle(text);
                expect(style.whiteSpace).toBe('pre-line');
                expect(style.overflowY).toBe('auto');
                // It fits: no bar, no extra stop.
                expect(root.querySelector('.gift [role="scrollbar"]')).toBeNull();

                overflow(fixture, text);
                const bar = root.querySelector<HTMLElement>('.gift [role="scrollbar"]')!;
                expect(bar.tabIndex).toBe(0);
                expect(bar.getAttribute('aria-controls')).toBe(text.id);
                // Both are named by the card, not by the dialog: a mailbox has several.
                expect(text.getAttribute('role')).toBe('group');
                const name = root.querySelector('.name')!;
                expect(text.getAttribute('aria-labelledby')).toBe(name.id);
                expect(bar.getAttribute('aria-label')).toBe(name.textContent!.trim());

                const accept = button('button.accept')!;
                expect(text.contains(accept)).toBe(false);
                expect(bar.compareDocumentPosition(accept) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            });
        }
    });

    it('names the items in Spanish, each beside its own picture, the held one too', async () => {
        const { root, button } = await setup(
            { mode: 'arrival', gifts: [parcel(), gift({ id: 'mon', pokemon: { ...gift().pokemon!, heldItem: 'oran_berry' } })] },
            { instant: esInstant },
        );
        const rows = [...root.querySelectorAll('.item-rows li')];
        expect(rows.map(row => row.textContent!.trim())).toEqual([
            'Baya Aranja ×3',
            `${esInstant('item_names.id.reviver_seed')} ×1`,
        ]);
        expect(rows.map(row => row.querySelector('app-item-icon img')!.getAttribute('alt'))).toEqual(['', '']);
        expect(button('button.accept')!.getAttribute('aria-label')).toContain('Baya Aranja ×3');
        const held = [...root.querySelectorAll('p.detail')].find(line => line.textContent!.includes('Baya Aranja'))!;
        expect(held.querySelector('app-item-icon')).not.toBeNull();
    });

    describe('an item gift (doc 81 §5)', () => {
        const ROWS = 'story.gift.items.row {"item":"Oran Berry","qty":3} and story.gift.items.row {"item":"Reviver Seed","qty":1}';

        it('is a card listing its rows, with the note, Accept and Decline, and the final note', async () => {
            const { root, button } = await setup({ mode: 'arrival', gifts: [parcel()] });
            const card = root.querySelector('.gift')!;
            expect(card.classList).toContain('items');
            expect(card.classList).not.toContain('letter');
            expect(root.querySelector('.name')?.textContent).toContain('story.gift.items.name');
            const rows = [...root.querySelectorAll('.item-rows li')].map(row => row.textContent!.trim());
            expect(rows).toEqual([
                'story.gift.items.row {"item":"Oran Berry","qty":3}',
                'story.gift.items.row {"item":"Reviver Seed","qty":1}',
            ]);
            expect(root.textContent).toContain('story.gift.note {"message":"Snacks for the road."}');
            expect(root.textContent).toContain('story.gift.finalNote');
            expect(button('button.accept')!.getAttribute('aria-label')).toBe(
                `story.gift.items.acceptAria ${JSON.stringify({ items: ROWS })}`,
            );
            expect(button('button.decline')!.getAttribute('aria-label')).toBe(
                `story.gift.items.declineAria ${JSON.stringify({ items: ROWS })}`,
            );
        });

        it('says where each row went once accepted, and offers nothing more', async () => {
            const { root, service, button, press } = await setup({ mode: 'arrival', gifts: [parcel()] });
            service.accept.mockResolvedValue({
                ok: true,
                entry: null,
                money: null,
                items: [
                    { itemId: 'oran_berry', qty: 3, outcome: 'bag' },
                    { itemId: 'reviver_seed', qty: 1, outcome: 'pending' },
                ],
                gift: parcel({ status: 'accepted' }),
            });
            await press('button.accept');
            const result = root.querySelector('.result')!.textContent!;
            expect(result).toContain(
                `story.gift.items.toBag ${JSON.stringify({ items: 'story.gift.items.row {"item":"Oran Berry","qty":3}' })}`,
            );
            expect(result).toContain(
                `story.gift.items.owed ${JSON.stringify({ items: 'story.gift.items.row {"item":"Reviver Seed","qty":1}' })}`,
            );
            expect(result).not.toContain('story.gift.items.toStorage');
            expect(button('button.accept')).toBeNull();
        });

        it('says rows left behind and rows sent to storage', async () => {
            const { root, service, press } = await setup({ mode: 'arrival', gifts: [parcel()] });
            service.accept.mockResolvedValue({
                ok: true,
                entry: null,
                money: null,
                items: [
                    { itemId: 'oran_berry', qty: 3, outcome: 'storage' },
                    { itemId: 'reviver_seed', qty: 1, outcome: 'declined' },
                ],
                gift: parcel({ status: 'accepted' }),
            });
            await press('button.accept');
            const result = root.querySelector('.result')!.textContent!;
            expect(result).toContain('story.gift.items.toStorage');
            expect(result).toContain('story.gift.items.leftBehind');
        });

        it('says its items, not Poké, went to the other save or device', async () => {
            const { root, service, button, press } = await setup({ mode: 'arrival', gifts: [parcel()] });
            service.accept.mockResolvedValue({ ok: false, reason: 'accepted-elsewhere' });
            await press('button.accept');
            expect(root.querySelector('.result')?.textContent).toContain('story.gift.refusal.acceptedElsewhereItems');
            expect(button('button.accept')).toBeNull();
        });

        it('keeps the card when this build is too old for one of its items', async () => {
            const { root, service, button, press } = await setup({ mode: 'arrival', gifts: [parcel()] });
            service.accept.mockResolvedValue({ ok: false, reason: 'update-required' });
            await press('button.accept');
            expect(root.querySelector('.result')?.textContent).toContain('story.gift.refusal.updateRequired');
            expect(button('button.accept')).not.toBeNull();
        });
    });

    describe('a money gift (doc 81 §8)', () => {
        it('is a card with the amount and the note, Accept and Decline, and the final note', async () => {
            const { root, button } = await setup({ mode: 'arrival', gifts: [poke()] });
            const card = root.querySelector('.gift')!;
            expect(card.classList).toContain('money');
            expect(card.classList).not.toContain('letter');
            expect(root.querySelector('.name')?.textContent).toContain('story.gift.money.amount {"amount":"5,000"}');
            expect(root.textContent).toContain('story.gift.note {"message":"For the café opening."}');
            expect(root.querySelector('.level')).toBeNull();
            expect(root.textContent).toContain('story.gift.finalNote');
            expect(button('button.accept')!.textContent!.trim()).toBe('story.gift.accept');
            expect(button('button.accept')!.getAttribute('aria-label')).toBe(
                'story.gift.acceptAria {"name":"story.gift.money.amount {\\"amount\\":\\"5,000\\"}"}',
            );
            expect(button('button.decline')).not.toBeNull();
        });

        it('says the Poké was added once accepted, and offers nothing more', async () => {
            const { root, service, button, press } = await setup({ mode: 'arrival', gifts: [poke()] });
            service.accept.mockResolvedValue({ ok: true, entry: null, money: 5000, gift: poke({ status: 'accepted' }) });
            await press('button.accept');
            expect(root.querySelector('.result')?.textContent).toContain('story.gift.money.added {"amount":"5,000"}');
            expect(button('button.accept')).toBeNull();
        });

        it('says an accept made on another save or device, and settles the card', async () => {
            const { root, service, button, press } = await setup({ mode: 'arrival', gifts: [poke()] });
            service.accept.mockResolvedValue({ ok: false, reason: 'accepted-elsewhere' });
            await press('button.accept');
            expect(root.querySelector('.result')?.textContent).toContain('story.gift.refusal.acceptedElsewhere');
            expect(button('button.accept')).toBeNull();
        });

        it('says to update the game, and keeps the buttons', async () => {
            const { root, service, button, press } = await setup({ mode: 'arrival', gifts: [poke()] });
            service.accept.mockResolvedValue({ ok: false, reason: 'update-required' });
            await press('button.accept');
            expect(root.querySelector('.result')?.textContent).toContain('story.gift.refusal.updateRequired');
            expect(button('button.accept')).not.toBeNull();
        });
    });

    describe('a message-only gift (#3380)', () => {
        const typeReply = (root: HTMLElement, text: string) => {
            const box = root.querySelector('textarea')!;
            box.value = text;
            box.dispatchEvent(new Event('input'));
        };

        it('is a message card from the developer: no Pokémon, no roster note, and Got it', async () => {
            const { root, button } = await setup({ mode: 'arrival', gifts: [note()] });
            expect(root.querySelector('.gift')!.classList).toContain('letter');
            expect(root.querySelector('.name')?.textContent).toContain('story.gift.letter.from');
            expect(root.querySelector('.letter-body')?.textContent).toBe('Thanks for playtesting!\nWhat should we build next?');
            expect(root.querySelector('.level')).toBeNull();
            expect(root.querySelector('.shiny')).toBeNull();
            expect(root.textContent).not.toContain('story.gift.moves');
            expect(root.textContent).not.toContain('story.gift.finalNote');
            expect(button('button.accept')!.textContent!.trim()).toBe('story.gift.letter.gotIt');
            expect(button('button.accept')!.getAttribute('aria-label')).toBe('story.gift.letter.gotItAria');
            expect(button('button.decline')).toBeNull();
            // Unanswered, the reply box waits for the accept.
            expect(root.querySelector('textarea')).toBeNull();
        });

        it('says thanks once accepted, then offers a labelled reply box', async () => {
            const { fixture, root, service, press } = await setup({ mode: 'arrival', gifts: [note()] });
            service.accept.mockResolvedValue({ ok: true, entry: null, money: null, gift: note({ status: 'accepted' }) });
            await press('button.accept');

            expect(root.querySelector('.result')?.textContent).toContain('story.gift.letter.read');
            const box = root.querySelector('textarea')!;
            const label = root.querySelector<HTMLLabelElement>('label.reply-label')!;
            expect(label.textContent).toContain('story.gift.reply.label');
            expect(label.htmlFor).toBe(box.id);
            expect(box.getAttribute('maxlength')).toBe(String(GIFT_LIMITS.replyMax));
            const described = box.getAttribute('aria-describedby')!.split(' ');
            expect(described.map(id => root.querySelector(`[id="${id}"]`))).not.toContain(null);
            expect(root.querySelector(`[id="${described[0]}"]`)!.textContent).toContain(`story.gift.reply.description {"max":${GIFT_LIMITS.replyMax}}`);

            typeReply(root, 'More dungeons!');
            fixture.detectChanges();
            expect(root.querySelector('.reply-count')?.textContent).toContain(
                `story.gift.reply.remaining {"count":${GIFT_LIMITS.replyMax - 'More dungeons!'.length}}`,
            );
        });

        it('sends the reply, disabled while it goes, then reads it back with focus on the confirmation', async () => {
            const accepted = note({ status: 'accepted' });
            const { fixture, root, service, button, press } = await setup({ mode: 'arrival', gifts: [note()] });
            service.accept.mockResolvedValue({ ok: true, entry: null, money: null, gift: accepted });
            await press('button.accept');

            let answer!: (outcome: GiftReplyOutcome) => void;
            service.reply.mockReturnValue(new Promise(resolve => (answer = resolve)));
            typeReply(root, 'More dungeons!');
            button('button.submit-reply')!.click();
            fixture.detectChanges();
            expect(service.reply).toHaveBeenCalledWith(gift().id, 'More dungeons!');
            expect(button('button.submit-reply')!.disabled).toBe(true);
            expect(root.textContent).toContain('story.gift.reply.sending');

            answer({ ok: true, gift: note({ status: 'accepted', reply: { text: 'More dungeons!', submittedAt: '2026-10-17T13:00:00.000Z' } }) });
            await settle();
            fixture.detectChanges();
            await fixture.whenStable();

            expect(root.querySelector('textarea')).toBeNull();
            expect(button('button.submit-reply')).toBeNull();
            const sent = root.querySelector<HTMLElement>('.reply-sent')!;
            expect(sent.textContent).toContain('story.gift.reply.sent');
            expect(document.activeElement).toBe(sent);
            expect(root.querySelector('.reply-read .reply-text')?.textContent).toBe('More dungeons!');
        });

        it('announces a refusal in a live region and keeps the box', async () => {
            const { fixture, root, service, button, press } = await setup({ mode: 'arrival', gifts: [note()] });
            service.accept.mockResolvedValue({ ok: true, entry: null, money: null, gift: note({ status: 'accepted' }) });
            await press('button.accept');
            service.reply.mockResolvedValue({ ok: false, reason: 'reply-rate-limited' });
            typeReply(root, 'Hi!');
            await press('button.submit-reply');
            await fixture.whenStable();

            const error = root.querySelector('.reply-error')!;
            expect(error.getAttribute('role')).toBe('alert');
            expect(error.textContent).toContain('story.gift.refusal.replyRateLimited');
            const box = root.querySelector('textarea')!;
            expect(box.getAttribute('aria-invalid')).toBe('true');
            expect(box.getAttribute('aria-describedby')).toContain(error.id);
            expect(box.value).toBe('Hi!');
            expect(button('button.submit-reply')!.disabled).toBe(false);
            expect(document.activeElement).toBe(box);
        });

        it('reads back a reply written before, with no box', async () => {
            const replied = note({ reply: { text: 'Loved the café!', submittedAt: '2026-10-17T13:00:00.000Z' } });
            const { fixture, root, service, press } = await setup({ mode: 'arrival', gifts: [replied] });
            expect(root.querySelector('.reply-read .reply-text')?.textContent).toBe('Loved the café!');
            service.accept.mockResolvedValue({ ok: true, entry: null, money: null, gift: { ...replied, status: 'accepted' } });
            await press('button.accept');
            fixture.detectChanges();
            expect(root.querySelector('textarea')).toBeNull();
            expect(root.querySelector('.reply-sent')).toBeNull();
            expect(root.querySelector('.reply-read .reply-text')?.textContent).toBe('Loved the café!');
        });

        it('opens the reply box under an accepted Pokémon gift that asked for one', async () => {
            const asks = gift({ replyMode: 'freeText' });
            const { root, service, press } = await setup({ mode: 'arrival', gifts: [asks] });
            expect(root.textContent).toContain('story.gift.finalNote');
            service.accept.mockResolvedValue({ ok: true, entry: {} as never, money: null, gift: { ...asks, status: 'accepted' } });
            await press('button.accept');
            expect(root.querySelector('.result')?.textContent).toContain('story.gift.accepted {"name":"Eevee"}');
            expect(root.querySelector('textarea')).not.toBeNull();
        });
    });

    describe('a reply to a report (`answers`, #7515)', () => {
        const REPORTED_AT = '2026-12-20T12:00:00.000Z';
        const ticket = (quote: string | null, overrides: Partial<PlayerGift> = {}): PlayerGift =>
            note({
                message: 'Fixed in the next build.',
                replyMode: 'none',
                answers: { type: 'ticket', ticketId: 7515, kind: 'bug', quote, reportedAt: REPORTED_AT },
                ...overrides,
            });
        const playerReport = (reason: PlayerReportReason, overrides: Partial<PlayerGift> = {}): PlayerGift =>
            note({
                message: 'Thank you. We looked into it.',
                replyMode: 'none',
                answers: { type: 'player-report', reason, reportedAt: REPORTED_AT },
                ...overrides,
            });
        const text = (root: HTMLElement, selector: string) => root.querySelector(selector)?.textContent?.trim();

        it('a bug report: its number, the words the player wrote as a quotation, then the message', async () => {
            const { root } = await setup({ mode: 'arrival', gifts: [ticket('The café door is stuck.')] });
            const about = root.querySelector('h3.about')!;
            expect(about.textContent!.trim()).toBe('story.gift.answers.ticket {"number":7515}');
            expect(text(root, '.quote-label')).toBe('story.gift.answers.youWrote');
            const quote = root.querySelector('blockquote')!;
            expect(quote.textContent).toBe('The café door is stuck.');
            const message = root.querySelector('.letter-body')!;
            expect(message.textContent).toBe('Fixed in the next build.');
            expect(about.compareDocumentPosition(quote) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            expect(quote.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        });

        it('names the quote, the message and Got it by the report, so two replies read apart', async () => {
            const { root, button } = await setup({ mode: 'arrival', gifts: [ticket('Stuck.')] });
            const names = (element: Element, attribute: string) =>
                element.getAttribute(attribute)!.split(' ').map(id => text(root, `[id="${id}"]`));
            const about = 'story.gift.answers.ticket {"number":7515}';
            expect(names(root.querySelector('.quote')!, 'aria-labelledby')).toEqual([about, 'story.gift.answers.youWrote']);
            expect(names(root.querySelector('.letter-body')!, 'aria-labelledby')).toEqual(['story.gift.letter.from', about]);
            expect(names(button('button.accept')!, 'aria-describedby')).toEqual([about]);
        });

        it.each([['null', null], ['empty', '']])('a bug report with a quote that is %s: the number and the message, no quotation', async (_, quote) => {
            const { root } = await setup({ mode: 'arrival', gifts: [ticket(quote)] });
            expect(text(root, 'h3.about')).toBe('story.gift.answers.ticket {"number":7515}');
            expect(root.querySelector('blockquote')).toBeNull();
            expect(root.textContent).not.toContain('story.gift.answers.youWrote');
            expect(text(root, '.letter-body')).toBe('Fixed in the next build.');
        });

        it('a long quote is shown whole and wraps, scrolling in its own box with the buttons outside it', async () => {
            const long = 'W'.repeat(GIFT_LIMITS.answerQuoteMax);
            const { root, button } = await setup({ mode: 'arrival', gifts: [ticket(long)] });
            const quote = root.querySelector<HTMLElement>('blockquote')!;
            expect(quote.textContent).toBe(long);
            expect(getComputedStyle(quote).overflowWrap).toBe('anywhere');
            expect(getComputedStyle(quote).whiteSpace).toBe('pre-line');
            const box = root.querySelector<HTMLElement>('.quote')!;
            expect(getComputedStyle(box).overflowY).toBe('auto');
            expect(box.contains(root.querySelector('.letter-body'))).toBe(false);
            expect(box.contains(button('button.accept'))).toBe(false);
        });

        it('shows markup in the quote and the message as the text it is', async () => {
            const markup = '<img src=x onerror="alert(1)"><b>bold</b>';
            const { root } = await setup({ mode: 'arrival', gifts: [ticket(markup, { message: markup })] });
            expect(text(root, 'blockquote')).toBe(markup);
            expect(text(root, '.letter-body')).toBe(markup);
            expect(root.querySelector('.gift img, .gift b')).toBeNull();
        });

        it('a player report: the day it was sent and its reason, with no quotation', async () => {
            const { root } = await setup({ mode: 'arrival', gifts: [playerReport('chat')] });
            const date = new Intl.DateTimeFormat(documentLocale(), { dateStyle: 'long' }).format(new Date(REPORTED_AT));
            expect(date).toContain('2026');
            expect(text(root, 'h3.about')).toBe(`story.gift.answers.playerReport ${JSON.stringify({ date })}`);
            expect(text(root, '.about-reason')).toBe('story.player-card.report.reason.chat');
            expect(root.querySelector('blockquote')).toBeNull();
            expect(text(root, '.letter-body')).toBe('Thank you. We looked into it.');
        });

        it('says a player report in Spanish with the report form\'s own word', async () => {
            const { root } = await setup({ mode: 'arrival', gifts: [playerReport('chat')] }, { instant: esInstant });
            expect(text(root, 'h3.about')).toMatch(/^Sobre la denuncia que enviaste el .*2026/);
        });

        it('every reason a player report can carry has words in the pack', async () => {
            for (const reason of PLAYER_REPORT_REASONS) {
                const { root } = await setup({ mode: 'arrival', gifts: [playerReport(reason)] }, { instant: esInstant });
                const shown = text(root, '.about-reason')!;
                expect(shown, reason).not.toBe('');
                expect(shown, reason).not.toContain('story.');
                TestBed.resetTestingModule();
            }
        });

        it.each([
            ['a bug report', () => ticket('Stuck.')],
            ['a player report', () => playerReport('name')],
        ])('%s: never says a gift or a note came with it, or that accepting is final', async (_, build) => {
            const { root, button } = await setup({ mode: 'arrival', gifts: [build()] });
            expect(text(root, 'h2')).toBe('story.gift.title.message');
            for (const key of ['story.gift.note', 'story.gift.finalNote', 'story.gift.intro']) expect(root.textContent).not.toContain(key);
            // Accept is the letter's Got it, and there is no Decline, as for any message.
            expect(button('button.accept')!.textContent!.trim()).toBe('story.gift.letter.gotIt');
            expect(button('button.decline')).toBeNull();
        });

        it('can be answered: Got it opens the reply box, and the report stays above it', async () => {
            const asks = ticket('Stuck.', { replyMode: 'freeText' });
            const { fixture, root, service, button, press } = await setup({ mode: 'arrival', gifts: [asks] });
            service.accept.mockResolvedValue({ ok: true, entry: null, money: null, gift: { ...asks, status: 'accepted' } });
            await press('button.accept');
            expect(text(root, 'h3.about')).toBe('story.gift.answers.ticket {"number":7515}');
            expect(text(root, 'blockquote')).toBe('Stuck.');

            const replied: PlayerGift = { ...asks, status: 'accepted', reply: { text: 'It works now!', submittedAt: REPORTED_AT } };
            service.reply.mockResolvedValue({ ok: true, gift: replied });
            const box = root.querySelector('textarea')!;
            box.value = 'It works now!';
            box.dispatchEvent(new Event('input'));
            button('button.submit-reply')!.click();
            await settle();
            fixture.detectChanges();
            expect(service.reply).toHaveBeenCalledWith(asks.id, 'It works now!');
            expect(text(root, '.reply-read .reply-text')).toBe('It works now!');
        });

        it.each([['absent', undefined], ['null', null]])('a message whose `answers` is %s is the card it always was', async (_, answers) => {
            const { root, button } = await setup({ mode: 'arrival', gifts: [note({ answers })] });
            expect(root.querySelector('.about, .about-reason, .quote-label, blockquote')).toBeNull();
            expect(root.textContent).not.toContain('story.gift.answers');
            expect(root.querySelector('.letter-body')!.getAttribute('aria-labelledby')).toBe(root.querySelector('.name')!.id);
            expect(button('button.accept')!.hasAttribute('aria-describedby')).toBe(false);
        });
    });
});
