import { LibGamepadButton } from '@singularity/ngx-ui';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { MakeRoomDialogComponent, type MakeRoomData } from './make-room-dialog.component';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { FAVORITE_ITEMS_SETTING } from '../../../../core/services/save/favorite-items';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { rankForRp } from '../../../../features/dungeon/lib/progression';
import { BALANCE } from '../../../config/balance.config';
import { ITEM_REGISTRY, describeItem, isEggItem, tmItemId } from '../../../config/item-registry';
import { storagePoolFor } from '../../../lib/items/storage-pools';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { holdKey, holdPad, rendered } from '../../../../../testing/hold-confirm';
import { enText } from '../../../../../testing/en-pack';
import { switchablePack } from '../../../../../testing/switchable-pack';

/**
 * The make-room panel, rendered against the REAL en.json — so a dropped
 * `story.grant.*` key fails here as well as in validate:story-keys.
 *
 * What it is guarding is the owner's requirement verbatim (2026-09-12):
 * "the player must get an option to discard or manage items before
 * proceeding to accept the reward if they want to take it." Which means two
 * exits have to exist at all times, and one of them must not depend on
 * space that cannot be made — otherwise an unskippable cutscene sits on a
 * panel with nothing pressable.
 */

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        ),
};

/** Rank 1: its bag and its storage, both filled to the brim below. */
const TIER1 = rankForRp(0);

const ONE: MakeRoomData = {
    incoming: [{ key: 'g1', itemId: 'reviver_seed', qty: 1, source: 'mission' }],
};

function render(
    data: MakeRoomData = ONE,
    opts: { favorites?: string; freeBagSlots?: number; storage?: { itemId: string; qty: number }[]; pack?: ReturnType<typeof switchablePack> } = {},
) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '', ...(opts.favorites ? { settings: { [FAVORITE_ITEMS_SETTING]: opts.favorites } } : {}) }],
        // Every stack slot taken by default, and the first stack four deep so
        // the whole-stack discard has something to be tested against. That
        // stack is a STACKABLE item: four of an unknown filler would be four
        // slots (item-stacking.ts), which the planner — counting rows back
        // then — did not notice.
        bag: Array.from({ length: TIER1.bagSlots - (opts.freeBagSlots ?? 0) }, (_, i) => ({
            itemId: i === 0 ? 'oran_berry' : `filler_${i}`,
            qty: i === 0 ? 4 : 1,
        })),
        storage: opts.storage ?? [{ itemId: 'rubble', qty: TIER1.storageCap }],
    });
    const closed: unknown[] = [];

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [MakeRoomDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close: (v: unknown) => closed.push(v) } },
            { provide: DatabaseService, useValue: fake.service },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: TranslationService, useValue: transStub },
            ...(opts.pack?.providers ?? []),
        ],
    });
    const fixture = TestBed.createComponent(MakeRoomDialogComponent);
    fixture.detectChanges();
    return { fixture, closed, save: TestBed.inject(SaveService), collections: fake.collections };
}

async function flush(fixture: { detectChanges(): void }): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
    }
}

function buttons(fixture: { nativeElement: HTMLElement }): HTMLButtonElement[] {
    return [...fixture.nativeElement.querySelectorAll<HTMLButtonElement>('button')];
}

function byText(fixture: { nativeElement: HTMLElement }, label: string): HTMLButtonElement | null {
    return buttons(fixture).find(b => b.textContent?.trim() === label) ?? null;
}

describe('MakeRoomDialogComponent (owner playtest 2026-09-12)', () => {
    it('says what has nowhere to go, and Continue is never disabled', async () => {
        const { fixture } = render();
        await flush(fixture);

        expect(fixture.nativeElement.querySelector('.state')!.textContent).toContain(
            transStub.instant('story.grant.noRoom', { n: 1 }),
        );
        expect(fixture.nativeElement.querySelector('.fitness')!.textContent!.trim()).toBe(
            enText('story.grant.rowHomeless'),
        );
        // The anti-soft-lock guarantee: this exit never depends on space.
        const cont = byText(fixture, transStub.instant('story.grant.continueSome', { n: 1 }));
        expect(cont, 'Continue is present').not.toBeNull();
        expect(cont!.disabled).toBe(false);
    });

    it('says what a TM’s move does under its description, and keeps that room while one is listed (owner 2026-12-29)', async () => {
        const { fixture } = render({ incoming: [{ key: 'g1', itemId: tmItemId('Flamethrower'), qty: 1, source: 'mission' }] });
        await flush(fixture);
        const info = (fixture.nativeElement as HTMLElement).querySelector('.info')!;
        expect(info.classList.contains('moves')).toBe(true);
        expect(info.querySelector('app-move-box')).toBeNull();
        fixture.nativeElement.querySelector('.row .name').dispatchEvent(new Event('mouseenter'));
        fixture.detectChanges();
        expect(info.textContent).toContain(describeItem(tmItemId('Flamethrower')));
        expect(info.querySelector('app-move-box')!.getAttribute('data-move')).toBe('Flamethrower');
    });

    it("names every row in the player's language, through a switch, and says a description is English", async () => {
        const pack = switchablePack('es');
        const { fixture } = render(ONE, { storage: [{ itemId: 'wood', qty: 3 }, { itemId: 'power_band', qty: 1 }], pack });
        await flush(fixture);
        const el = fixture.nativeElement as HTMLElement;
        const names = () => [...el.querySelectorAll('.row .name')].map(node => node.textContent!.trim());
        // The arrival, the bag's first pile, then Kangaskhan's (the shelf has its own limit).
        expect(names()[0]).toBe('Semilla Revivir');
        expect(names()[1]).toBe('Baya Aranja');
        expect(names().at(-1)).toBe('Lazo Energía');
        expect(el.querySelector('.body')!.textContent).toContain('Semilla Revivir');
        const info = el.querySelector('.info')!;
        const lang = () => info.querySelector('span')!.getAttribute('lang');
        expect(lang()).toBeNull();
        el.querySelectorAll('.row .name')[1].dispatchEvent(new Event('mouseenter'));
        fixture.detectChanges();
        expect(info.textContent).toBe(describeItem('oran_berry'));
        expect(lang()).toBe('en');
        // Nothing here is a TM: no move, and no room kept for one.
        expect(info.querySelector('app-move-box')).toBeNull();
        expect(info.classList.contains('moves')).toBe(false);

        pack.language.set('en');
        fixture.detectChanges();
        expect(names()[0]).toBe('Reviver Seed');
        expect(names()[1]).toBe('Oran Berry');
        expect(names().at(-1)).toBe('Power Band');
    });

    it('lists a starred item without Throw away, in the bag and in storage, and Continue still works', async () => {
        const { fixture, closed } = render(ONE, {
            favorites: 'oran_berry,power_band',
            storage: [{ itemId: 'power_band', qty: 1 }, { itemId: 'joy_ribbon', qty: TIER1.storageCap }],
        });
        await flush(fixture);
        const row = (name: string) =>
            [...(fixture.nativeElement as HTMLElement).querySelectorAll('.row.inline')].find(
                el => el.querySelector('.name')!.textContent!.trim() === name,
            )!;
        for (const name of ['Oran Berry', 'Power Band']) {
            expect(row(name).querySelector('button')).toBeNull();
            expect(row(name).querySelector('.kept')!.textContent).toContain('★ Favorite');
        }
        expect(row('Joy Ribbon').querySelector('button')).not.toBeNull();
        byText(fixture, transStub.instant('story.grant.continueSome', { n: 1 }))!.click();
        expect(closed).toEqual([{ declined: [] }]);
    });

    it('draws one picture box a row, decorative, empty for an item with no art', async () => {
        const { fixture } = render(ONE, { storage: [{ itemId: 'power_band', qty: 1 }] });
        await flush(fixture);
        const rows = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.row.inline')];
        expect(rows).toHaveLength(1 + TIER1.bagSlots + 1);
        for (const row of rows) {
            expect(row.querySelectorAll('.item-art')).toHaveLength(1);
            expect(row.querySelector('.item-art')!.getAttribute('aria-hidden')).toBe('true');
        }
        // The arrival, the Oran Berry and the band have art; the bag's filler ids are no items.
        expect(rows.filter(row => row.querySelector('app-item-icon img'))).toHaveLength(3);
    });

    it('plans a whole haul cumulatively, not one item at a time', async () => {
        // Two free slots, three homeless items: the panel must say ONE is
        // still stuck, not three and not none. Planning each item against
        // the ORIGINAL space would claim all three fit.
        const { fixture } = render({
            incoming: [
                { key: 'a', itemId: 'reviver_seed', qty: 1, source: 'loot' },
                { key: 'b', itemId: 'joy_ribbon', qty: 1, source: 'loot' },
                { key: 'c', itemId: 'power_band', qty: 1, source: 'loot' },
            ],
        }, { freeBagSlots: 2 });
        await flush(fixture);

        const marks = [...fixture.nativeElement.querySelectorAll('.fitness')].map(
            (el: Element) => el.textContent!.trim(),
        );
        expect(marks).toEqual([
            enText('story.grant.rowFits'),
            enText('story.grant.rowFits'),
            enText('story.grant.rowHomeless'),
        ]);
    });

    it('a bag discard is two-press, and frees the slot the whole stack occupied', async () => {
        const { fixture, collections } = render();
        await flush(fixture);

        // The bag cap counts STACKS, so the button throws the whole stack —
        // dropping one of four would free nothing and read as a bug.
        const throwAway = byText(fixture, transStub.instant('story.grant.throwAway', { n: 4 }));
        expect(throwAway, 'the four-deep stack offers to go in one press').not.toBeNull();
        throwAway!.click();
        await flush(fixture);

        // Still there — the first press only asks.
        expect(collections.pmdBag.rows).toHaveLength(TIER1.bagSlots);
        byText(fixture, enText('story.grant.confirmYes'))!.click();
        await flush(fixture);

        expect(collections.pmdBag.rows).toHaveLength(TIER1.bagSlots - 1);
        expect(
            fixture.nativeElement.querySelector('.state')!.textContent,
            'and now the reward fits',
        ).toContain(enText('story.grant.roomForAll'));
    });

    it('"Keep it" backs out of a discard without destroying anything', async () => {
        const { fixture, collections } = render();
        await flush(fixture);

        byText(fixture, transStub.instant('story.grant.throwAway', { n: 4 }))!.click();
        await flush(fixture);
        byText(fixture, enText('story.grant.confirmNo'))!.click();
        await flush(fixture);

        expect(collections.pmdBag.rows).toHaveLength(TIER1.bagSlots);
    });

    it('leaving an item behind names it, and reports it back to the caller', async () => {
        const { fixture, closed } = render();
        await flush(fixture);

        byText(fixture, enText('story.grant.leaveRow'))!.click();
        await flush(fixture);
        expect(fixture.nativeElement.querySelector('.notice')!.textContent).toContain(
            'Reviver Seed',
        );

        byText(fixture, enText('story.grant.continueAll'))!.click();
        expect(closed).toEqual([{ declined: ['g1'] }]);
    });

    it('Continue does NOT decline what still does not fit — walking away is free', async () => {
        const { fixture, closed } = render();
        await flush(fixture);

        byText(fixture, transStub.instant('story.grant.continueSome', { n: 1 }))!.click();
        expect(closed).toEqual([{ declined: [] }]);
    });

    it('names who is handing the item over', async () => {
        const { fixture } = render({
            incoming: [{ key: 'g1', itemId: 'reviver_seed', qty: 2, source: 'dig' }],
        });
        await flush(fixture);

        expect(fixture.nativeElement.querySelector('.body')!.textContent).toContain(
            enText('story.grant.from.dig'),
        );
    });

    it('identifies a harvested Reviver Seed with the translated harvest source', async () => {
        const { fixture } = render({
            incoming: [{ key: 'harvest:bed:2026-10-07', itemId: 'reviver_seed', qty: 1, source: 'harvest' }],
        });
        await flush(fixture);

        const body = fixture.nativeElement.querySelector('.body')!.textContent;
        expect(body).toContain(enText('story.grant.from.harvest'));
        expect(body).toContain('Reviver Seed');
        expect(body).not.toContain(enText('story.grant.from.generic'));
    });

    it('says a camp pickup was picked up, not handed over', async () => {
        const { fixture } = render({
            incoming: [{ key: 'pickup:forest:twig-pile:2026-11-02', itemId: 'twigs', qty: 2, source: 'pickup' }],
        });
        await flush(fixture);

        const body = fixture.nativeElement.querySelector('.body')!.textContent;
        expect(body).toContain(enText('story.grant.from.pickup'));
        expect(body).not.toContain(enText('story.grant.from.generic'));
    });

    describe('a storage of hundreds of kinds (doc 57 §2)', () => {
        const KINDS = Object.values(ITEM_REGISTRY)
            .filter(def => !def.stackable && storagePoolFor(def.id) === 'kangaskhan' && !isEggItem(def.id))
            .map(def => ({ itemId: def.id, qty: 1 }));
        const list = (fixture: { nativeElement: HTMLElement }) => {
            const lists = fixture.nativeElement.querySelectorAll<HTMLElement>('ul.rows');
            return lists[lists.length - 1];
        };
        const rows = (fixture: { nativeElement: HTMLElement }) => [...list(fixture).querySelectorAll<HTMLElement>('.row.inline')];
        const names = (fixture: { nativeElement: HTMLElement }) => rows(fixture).map(row => row.querySelector('.name')!.textContent!.trim());
        const nameOf = (index: number) => ITEM_REGISTRY[KINDS[index].itemId].name;
        const nextPage = async (fixture: { nativeElement: HTMLElement; detectChanges(): void }) => {
            fixture.nativeElement.querySelector<HTMLButtonElement>(`[aria-label="${enText('list_nav.next_page')}"]`)!.click();
            await flush(fixture);
        };

        it('draws one page of it, and the pager reaches the rest', async () => {
            const { fixture } = render(ONE, { storage: KINDS });
            await flush(fixture);
            expect(KINDS.length).toBeGreaterThan(300);
            expect(rows(fixture)).toHaveLength(BALANCE.makeRoomStorageRows);
            expect(names(fixture)[0]).toBe(nameOf(0));
            expect(rows(fixture)[0].getAttribute('aria-setsize')).toBe(String(KINDS.length));
            await nextPage(fixture);
            expect(names(fixture)[0]).toBe(nameOf(BALANCE.makeRoomStorageRows));
            expect(rows(fixture)[0].getAttribute('aria-posinset')).toBe(String(BALANCE.makeRoomStorageRows + 1));
        });

        it('throws away a row of a later page, that one and no other', async () => {
            const { fixture, collections } = render(ONE, { storage: KINDS });
            await flush(fixture);
            await nextPage(fixture);
            const at = BALANCE.makeRoomStorageRows + 2;
            rows(fixture)[2].querySelector('button')!.click();
            await flush(fixture);
            byText(fixture, enText('story.grant.confirmYes'))!.click();
            await flush(fixture);
            const left = new Set(collections.pmdStorage.rows.filter(row => Number(row['qty']) > 0).map(row => row['itemId']));
            expect(left.size).toBe(KINDS.length - 1);
            expect(left.has(KINDS[at].itemId)).toBe(false);
            // Still on that page
            expect(names(fixture)[0]).toBe(nameOf(BALANCE.makeRoomStorageRows));
        });

        it('has one tab stop, and the cursor stops on a starred row too, which says its name', async () => {
            const { fixture } = render(ONE, { storage: KINDS, favorites: KINDS[0].itemId });
            await flush(fixture);
            const stops = [...list(fixture).querySelectorAll<HTMLElement>('[tabindex="0"]')];
            expect(stops).toHaveLength(1);
            expect(stops[0].textContent).toContain(nameOf(0));
            stops[0].focus();
            stops[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
            await flush(fixture);
            expect(document.activeElement).toBe(rows(fixture)[1].querySelector('button'));
        });
    });

    describe('the storage limits (doc 57)', () => {
        /** A piece of furniture: home storage's, one stack a piece. */
        const CHAIR = Object.values(ITEM_REGISTRY).find(d => d.category === 'furniture' && !d.stackable)!;
        const HOME = BALANCE.homeStorageStacksByTier[0];

        function counters(fixture: { nativeElement: HTMLElement }): string[] {
            return [...fixture.nativeElement.querySelectorAll('.storage-counters [aria-hidden="true"]')].map(
                (el: Element) => el.textContent!.trim(),
            );
        }

        function storageNames(fixture: { nativeElement: HTMLElement }): string[] {
            const lists = fixture.nativeElement.querySelectorAll('ul.rows');
            return [...lists[lists.length - 1].querySelectorAll('.name')].map((el: Element) => el.textContent!.trim());
        }

        it("shows only Kangaskhan's counter and rows for a berry with nowhere to go", async () => {
            const { fixture } = render(ONE, {
                storage: [
                    { itemId: 'rubble', qty: TIER1.storageCap },
                    { itemId: CHAIR.id, qty: 3 },
                ],
            });
            await flush(fixture);

            expect(counters(fixture)).toEqual([
                transStub.instant('capacity.kangaskhan', { used: TIER1.storageCap, max: TIER1.storageCap }),
            ]);
            expect(fixture.nativeElement.querySelector('.storage-counters .sr-only')!.textContent).toBe(
                transStub.instant('capacity.aria.kangaskhan', { used: TIER1.storageCap, max: TIER1.storageCap }),
            );
            // Throwing a chair away would free no room for a berry.
            expect(storageNames(fixture)).toEqual(['rubble']);
        });

        it("lands a chair in home storage while Kangaskhan's limit is full", async () => {
            const { fixture } = render({
                incoming: [{ key: 'c', itemId: CHAIR.id, qty: 1, source: 'fishing' }],
            });
            await flush(fixture);

            expect(fixture.nativeElement.querySelector('.fitness')!.textContent!.trim()).toBe(
                enText('story.grant.rowFits'),
            );
            expect(counters(fixture)).toEqual([transStub.instant('capacity.home', { used: 0, max: HOME })]);
        });

        it('shows both counters when the arrival needs both limits', async () => {
            const { fixture } = render({
                incoming: [
                    { key: 'a', itemId: 'reviver_seed', qty: 1, source: 'loot' },
                    { key: 'c', itemId: CHAIR.id, qty: 1, source: 'loot' },
                ],
            });
            await flush(fixture);

            expect(counters(fixture)).toEqual([
                transStub.instant('capacity.kangaskhan', { used: TIER1.storageCap, max: TIER1.storageCap }),
                transStub.instant('capacity.home', { used: 0, max: HOME }),
            ]);
        });

        it('counts a pile of vitamins as one space, and throwing it away frees that one', async () => {
            const { fixture } = render(ONE, {
                storage: [
                    { itemId: 'iron', qty: 20 },
                    { itemId: 'rubble', qty: TIER1.storageCap - 1 },
                ],
            });
            await flush(fixture);
            expect(counters(fixture)).toEqual([
                transStub.instant('capacity.kangaskhan', { used: TIER1.storageCap, max: TIER1.storageCap }),
            ]);
            byText(fixture, transStub.instant('story.grant.throwAway', { n: 20 }))!.click();
            await flush(fixture);
            byText(fixture, enText('story.grant.confirmYes'))!.click();
            await flush(fixture);
            expect(counters(fixture)).toEqual([
                transStub.instant('capacity.kangaskhan', { used: TIER1.storageCap - 1, max: TIER1.storageCap }),
            ]);
            expect(fixture.nativeElement.querySelector('.state')!.textContent).toContain(enText('story.grant.roomForAll'));
        });

        it('throws away a whole stack from a pile counted by stack — what frees the room', async () => {
            // 150 Wood (two stacks) and the rest in full stacks of Stone
            // fill the materials shelf (doc 57 §7); one more Stone needs a stack.
            const { fixture, collections } = render(
                { incoming: [{ key: 's', itemId: 'stone', qty: 1, source: 'loot' }] },
                {
                    storage: [
                        { itemId: 'wood', qty: BALANCE.itemStackCap + 51 },
                        { itemId: 'stone', qty: (BALANCE.materialShelfStacks - 2) * BALANCE.itemStackCap },
                    ],
                },
            );
            await flush(fixture);
            expect(fixture.nativeElement.querySelector('.fitness')!.textContent!.trim()).toBe(
                enText('story.grant.rowHomeless'),
            );

            // One stack short: 51 Wood frees it, one Wood would free nothing.
            byText(fixture, transStub.instant('story.grant.throwAway', { n: 51 }))!.click();
            await flush(fixture);
            byText(fixture, enText('story.grant.confirmYes'))!.click();
            await flush(fixture);

            expect(collections.pmdStorage.rows).toContainEqual(
                expect.objectContaining({ itemId: 'wood', qty: BALANCE.itemStackCap }),
            );
            expect(fixture.nativeElement.querySelector('.state')!.textContent).toContain(
                enText('story.grant.roomForAll'),
            );
        });
    });
});

describe('MakeRoomDialogComponent: a held confirm', () => {
    // The button pressed goes with each step (Throw away, then Yes, then the
    // row), so focus is on nothing, and a held A used to walk to the first
    // control of the panel and press that: leaving the arrival behind.
    for (const [name, hold] of [
        ['Enter', () => holdKey('Enter')],
        ['the pad’s A', () => holdPad(LibGamepadButton.A)],
    ] as const) {
        it(`${name}: asks once, throws one stack away, and touches nothing else`, async () => {
            vi.useFakeTimers();
            vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body);
            onTestFinished(() => {
                vi.restoreAllMocks();
                vi.useRealTimers();
            });
            const { save } = render();
            const dialogs = TestBed.inject(DialogService);
            onTestFinished(() => dialogs.closeAll());
            dialogs.open(MakeRoomDialogComponent, { data: ONE as never });
            await rendered();
            await rendered();
            const pane = document.querySelector<HTMLElement>('cdk-dialog-container')!;
            const before = await save.getBag();
            const buttonSaying = (words: string) => buttons({ nativeElement: pane }).find(b => b.textContent!.trim() === words)!;

            buttonSaying(enText('story.grant.throwAway').replace('{{n}}', '4')).focus();
            await hold();
            expect(await save.getBag()).toEqual(before);
            expect(pane.querySelector('.fitness')).not.toBeNull();

            buttonSaying(enText('story.grant.confirmYes')).focus();
            await hold();
            expect((await save.getBag()).map(row => row.itemId)).toEqual(before.map(row => row.itemId).filter(id => id !== 'oran_berry'));
            expect(pane.querySelector('.fitness')).not.toBeNull();
        });
    }
});
