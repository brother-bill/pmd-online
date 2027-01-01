import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { onTestFinished, vi } from 'vitest';

import { MoveRelearnerDialogComponent } from './move-relearner-dialog.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { ItemSpendStep } from '../../../../../core/services/save/save.service';
import { HANDBOOK } from '../../../../../core/services/handbook/handbook';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { linkBoxRequiredAt } from '../../../../dungeon/lib/progression';
import { getPMDMove } from '../../../../../shared/lib/pokemon-data';
import { moveRowAriaLabel, moveRowFacts } from '../../../../../shared/components/move-row/move-row-label';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { holdKey, holdPad, pressEscape, rendered } from '../../../../../../testing/hold-confirm';
import { EN_PACK, enInstant, enText } from '../../../../../../testing/en-pack';
import { FORME_MOVES } from '../../../../../../testing/forme-move-cases';
import { switchablePack } from '../../../../../../testing/switchable-pack';

/**
 * Electivire's counter (doc 30 §1.5), end to end at the component level:
 * pick a member, pick a page, pay, and see the roster written.
 *
 * Rendered against the REAL en.json, the same call `pond-dialog.component
 * .spec.ts` makes — a spec with a stub dictionary would pass with the copy
 * deleted, and the copy is what tells a player why a row is greyed.
 *
 * The SaveService is a fake with a real purse: `spendMoney` actually
 * debits and actually refuses, because the money rule ("checked and debited
 * in one mutation, so two fast confirms cannot both go through") is the one
 * thing here that a player can lose real progress to.
 */

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) => {
        let value: string;
        try {
            value = enText(key);
        } catch {
            return key;
        }
        return value.replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        );
    },
};

function member(patch: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'roster-1',
        species: 'Charmander',
        dexNo: 4,
        level: 20,
        xp: 0,
        moves: ['Scratch'],
        partySlot: 0,
        isBossRecruit: false,
        recruitedAt: '2026-09-21T00:00:00.000Z',
        ...patch,
    };
}

function makeSave(
    opts: {
        money?: number;
        rankPoints?: number;
        roster?: PmdRosterEntry[];
        bag?: { itemId: string; qty: number; stickyQty?: number }[];
        storage?: { itemId: string; qty: number; lockedQty?: number }[];
        eggs?: unknown;
    } = {},
) {
    const state = {
        money: opts.money ?? 10_000,
        rankPoints: opts.rankPoints ?? 0,
        roster: opts.roster ?? [member()],
        bag: (opts.bag ?? []).map(row => ({ stickyQty: 0, ...row })),
        storage: (opts.storage ?? []).map(row => ({ lockedQty: 0, ...row })),
    };
    return {
        state,
        patches: [] as { id: string; patch: Partial<PmdRosterEntry> }[],
        getProfile: () => Promise.resolve({ money: state.money, rankPoints: state.rankPoints }),
        getRoster: () => Promise.resolve(state.roster.map(entry => ({ ...entry }))),
        getBag: () => Promise.resolve(state.bag.map(row => ({ ...row }))),
        getStorage: () => Promise.resolve(state.storage.map(row => ({ ...row }))),
        getTownRecords: () => Promise.resolve({ eggs: opts.eggs }),
        /**
         * The real rule in miniature: every step must fit, then the record
         * runs, and only a true from it takes the copies.
         */
        async spendItems(steps: readonly ItemSpendStep[], spendOpts: { record?: () => Promise<boolean> } = {}) {
            const fits = steps.every(step => {
                if (step.from === 'bag') {
                    const row = state.bag.find(r => r.itemId === step.itemId);
                    return !!row && row.qty - row.stickyQty >= step.qty;
                }
                const row = state.storage.find(r => r.itemId === step.itemId);
                return !!row && (step.from === 'storage' ? row.qty : row.lockedQty) >= step.qty;
            });
            if (!fits) return false;
            if (spendOpts.record && !(await spendOpts.record())) return false;
            for (const step of steps) {
                if (step.from === 'bag') state.bag.find(r => r.itemId === step.itemId)!.qty -= step.qty;
                else if (step.from === 'storage') state.storage.find(r => r.itemId === step.itemId)!.qty -= step.qty;
                else state.storage.find(r => r.itemId === step.itemId)!.lockedQty -= step.qty;
            }
            return true;
        },
        spendMoney(amount: number) {
            if (state.money < amount) return Promise.resolve(false);
            state.money -= amount;
            return Promise.resolve(true);
        },
        earnMoney(amount: number) {
            state.money += amount;
            return Promise.resolve(state.money);
        },
        updateRosterEntry(id: string, patch: Partial<PmdRosterEntry>) {
            this.patches.push({ id, patch });
            const entry = state.roster.find(row => row.id === id);
            if (entry) Object.assign(entry, patch);
            return Promise.resolve();
        },
    };
}

/** The protected surface this spec drives, named rather than cast per call. */
interface Internals {
    step(): string;
    stockLoad: Promise<void>;
    purchase: Promise<void>;
    notice(): string;
    hint(): string;
    money(): number;
    options(): { label: string; value?: string; disabled?: boolean }[];
    onSelected(event: {
        index: number;
        option: { label: string; value?: string; disabled?: boolean };
    }): void;
    goBack(): void;
    activeIndex: { set(index: number): void };
}

/** Let every already-queued promise continuation run before asserting. */
function flushMicrotasks(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, 0));
}

async function open(save: ReturnType<typeof makeSave>, pack?: ReturnType<typeof switchablePack>) {
    TestBed.configureTestingModule({
        // The details panel (`app-move-details`) reads its words through the
        // translate pipe, so the real pack goes there too.
        imports: [TranslateModule.forRoot()],
        providers: [
            { provide: SaveService, useValue: save },
            { provide: TranslationService, useValue: transStub },
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            ...(pack?.providers ?? []),
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN_PACK as Record<string, string>);
    translate.use('en');
    const fixture = TestBed.createComponent(MoveRelearnerDialogComponent);
    fixture.detectChanges();
    // The constructor's profile/roster read is a microtask.
    await fixture.whenStable();
    fixture.detectChanges();
    const component = fixture.componentInstance as unknown as Internals;
    return {
        fixture,
        component,
        /** Confirm the row carrying `value`, the way the menu's output does. */
        /** Pick a move off the stock and pay on the confirm page. */
        async buy(move: string) {
            await this.pick(move);
            await this.pick('teach');
        },
        /** The move the details panel is showing, or null with no panel. */
        shownMove(): string | null {
            fixture.detectChanges();
            const root = fixture.nativeElement as HTMLElement;
            return root.querySelector('.details app-move-details')?.getAttribute('data-move') ?? null;
        },
        async pick(value: string) {
            const option = component.options().find(row => row.value === value);
            if (!option) throw new Error(`no option '${value}' on step ${component.step()}`);
            component.onSelected({ index: 0, option });
            // A purchase is a chain of awaits (spend → write → re-read the
            // purse → say so), and the app is zoneless: `whenStable` settles
            // change detection, not somebody else's promise chain. Drain the
            // microtask queue first, then render what it left behind.
            await flushMicrotasks();
            // A page pick starts a stock read that can be real I/O on a cold
            // dex (the first learnset load in the process); wait for it
            // rather than for a timer.
            await component.stockLoad;
            await component.purchase;
            await fixture.whenStable();
            fixture.detectChanges();
        },
    };
}

afterEach(() => TestBed.resetTestingModule());

describe('the counter opens on the team', () => {
    it('lists the active party, leader first, and nobody in storage', async () => {
        const save = makeSave({
            roster: [
                member({ id: 'stored', species: 'Bidoof', partySlot: -1 }),
                member({ id: 'partner', species: 'Piplup', partySlot: 1 }),
                member({ id: 'leader', species: 'Charmander', partySlot: 0 }),
            ],
        });
        const ui = await open(save);

        expect(ui.component.options().map(option => option.value)).toEqual([
            'leader',
            'partner',
        ]);
    });

    it('leaves by the frame\'s X: Back only on a deeper page, the purse on every page', async () => {
        const ui = await open(makeSave());
        const root = ui.fixture.nativeElement as HTMLElement;
        const footButtons = () =>
            [...root.querySelectorAll<HTMLButtonElement>('.foot button')].map(b => b.textContent?.trim());
        expect(footButtons()).toEqual([]);
        expect(root.querySelector('.foot .purse')).not.toBeNull();

        await ui.pick('roster-1');
        expect(footButtons()).toEqual([enText('story.relearner.back')]);
        expect(root.querySelector('.foot .purse')).not.toBeNull();
    });
});

describe('back, under the real dialog layer', () => {
    for (const [name, back] of [
        ['B', () => holdPad(LibGamepadButton.B)],
        ['Escape', pressEscape],
    ] as const) {
        it(`one ${name} is one page, and the first page's closes the counter`, async () => {
            TestBed.configureTestingModule({
                imports: [TranslateModule.forRoot()],
                providers: [
                    { provide: SaveService, useValue: makeSave() },
                    { provide: TranslationService, useValue: transStub },
                    { provide: SyncService, useValue: { markDirty: vi.fn() } },
                ],
            });
            vi.useFakeTimers();
            onTestFinished(() => void vi.useRealTimers());
            const closed = vi.fn();
            const ref = TestBed.inject(DialogService).open(MoveRelearnerDialogComponent);
            ref.closed.subscribe(closed);
            await rendered();
            const counter = ref.componentInstance as unknown as Internals;
            for (const value of ['roster-1', 'relearn']) {
                const option = counter.options().find(row => row.value === value)!;
                counter.onSelected({ index: 0, option });
                await rendered();
            }
            expect(counter.step()).toBe('move');
            await back();
            expect(counter.step()).toBe('page');
            await back();
            expect(counter.step()).toBe('member');
            expect(closed).not.toHaveBeenCalled();
            await back();
            expect(closed).toHaveBeenCalledOnce();
        });
    }
});

describe('the relearn page', () => {
    it('offers a move the Pokémon has already reached the level for', async () => {
        const ui = await open(makeSave());
        await ui.pick('roster-1');
        await ui.pick('relearn');

        // Charmander's level-4 move on its modern list (#6785).
        expect(ui.component.options().map(option => option.value)).toContain('Ember');
    });

    it('takes the money and writes the move onto the roster', async () => {
        const save = makeSave({ money: 10_000 });
        const ui = await open(save);
        await ui.pick('roster-1');
        await ui.pick('relearn');
        await ui.buy('Ember');

        expect(save.state.money).toBe(10_000 - BALANCE.relearnCost);
        expect(save.patches).toHaveLength(1);
        expect(save.patches[0].patch.moves).toEqual(['Scratch', 'Ember']);
        // A move that APPENDED lands unlinked (doc 30 §1.6): one gap now
        // exists where there were none, and it is open.
        expect(save.patches[0].patch.moveLinks).toEqual([false]);
        expect(ui.component.notice()).toContain('Ember');
    });

    it('greys a move it already knows instead of hiding it', async () => {
        const ui = await open(makeSave({ roster: [member({ moves: ['Scratch', 'Ember'] })] }));
        await ui.pick('roster-1');
        await ui.pick('relearn');

        const ember = ui.component.options().find(option => option.value === 'Ember')!;
        expect(ember.disabled).toBe(true);
        expect(ember.label).toContain('already knows it');
    });

    it('greys every move when the purse is short, and charges nothing', async () => {
        const save = makeSave({ money: BALANCE.relearnCost - 1 });
        const ui = await open(save);
        await ui.pick('roster-1');
        await ui.pick('relearn');

        expect(ui.component.options().every(option => option.disabled)).toBe(true);
        expect(save.state.money).toBe(BALANCE.relearnCost - 1);
        expect(save.patches).toHaveLength(0);
    });

    it('asks what to forget when all four slots are full', async () => {
        const save = makeSave({
            roster: [member({ moves: ['Scratch', 'Growl', 'Smokescreen', 'Dragon Rage'] })],
        });
        const ui = await open(save);
        await ui.pick('roster-1');
        await ui.pick('relearn');
        await ui.buy('Ember');

        expect(ui.component.step()).toBe('forget');
        // Nothing is charged until the swap is answered.
        expect(save.state.money).toBe(10_000);
        expect(save.patches).toHaveLength(0);
    });

    it('backing out of the keep-4 page costs nothing', async () => {
        const save = makeSave({
            roster: [member({ moves: ['Scratch', 'Growl', 'Smokescreen', 'Dragon Rage'] })],
        });
        const ui = await open(save);
        await ui.pick('roster-1');
        await ui.pick('relearn');
        await ui.buy('Ember');
        ui.component.goBack();
        expect(ui.component.step()).toBe('confirm');
        ui.component.goBack();

        expect(ui.component.step()).toBe('move');
        expect(save.state.money).toBe(10_000);
        expect(save.patches).toHaveLength(0);
    });

    it('swaps IN PLACE, so the slot keeps the links around it', async () => {
        const save = makeSave({
            roster: [
                member({
                    moves: ['Scratch', 'Growl', 'Smokescreen', 'Dragon Rage'],
                    moveLinks: [true, false, false],
                }),
            ],
        });
        const ui = await open(save);
        await ui.pick('roster-1');
        await ui.pick('relearn');
        await ui.buy('Ember');
        await ui.pick('Smokescreen');

        expect(save.patches[0].patch.moves).toEqual([
            'Scratch',
            'Growl',
            'Ember',
            'Dragon Rage',
        ]);
        expect(save.patches[0].patch.moveLinks).toEqual([true, false, false]);
        expect(save.state.money).toBe(10_000 - BALANCE.relearnCost);
    });

    /**
     * The Link Box (owner, 2026-09-22) is the DUNGEON's price for arranging a
     * chain. This counter is untouched by it — Sky parity: the fee here is
     * money, and keeping the links around a swapped slot is not a link
     * operation, so an empty bag changes nothing about what this page does.
     */
    it('pays in money, never in Link Boxes — the counter keeps Sky parity', async () => {
        expect(linkBoxRequiredAt('counter')).toBe(false);
        const save = makeSave({
            roster: [
                member({
                    moves: ['Scratch', 'Growl', 'Smokescreen', 'Dragon Rage'],
                    moveLinks: [true, true, false],
                }),
            ],
        });
        const ui = await open(save);
        await ui.pick('roster-1');
        await ui.pick('relearn');
        await ui.buy('Ember');
        await ui.pick('Dragon Rage');

        // The three-move chain over slots 0–2 survives the swap in slot 3,
        // and the only thing debited is the relearn fee.
        expect(save.patches[0].patch.moveLinks).toEqual([true, true, false]);
        expect(save.state.money).toBe(10_000 - BALANCE.relearnCost);
    });
});

describe('the egg page', () => {
    it('is shown and disabled below the rank, with the rank in the label', async () => {
        const ui = await open(makeSave({ rankPoints: 0 }));
        await ui.pick('roster-1');

        const egg = ui.component.options().find(option => option.value === 'egg')!;
        expect(egg.disabled).toBe(true);
        expect(egg.label).toContain('Silver');
    });

    it('opens at the gated rank and charges the higher price', async () => {
        // 300 RP is Silver (rank.config), which is `eggMoveRankTier` 3.
        const save = makeSave({ rankPoints: 300, money: 20_000 });
        const ui = await open(save);
        await ui.pick('roster-1');

        const egg = ui.component.options().find(option => option.value === 'egg')!;
        expect(egg.disabled).toBeFalsy();
        expect(egg.label).toContain(String(BALANCE.eggMoveCost));

        await ui.pick('egg');
        const stock = ui.component.options().map(option => option.value);
        expect(stock.length).toBeGreaterThan(0);
        await ui.buy(stock[0]!);

        expect(save.state.money).toBe(20_000 - BALANCE.eggMoveCost);
        expect(save.patches[0].patch.moves).toContain(stock[0]);
    });

    it('teaches Eevee Double Kick for the full price, with no word of a discount', async () => {
        const save = makeSave({ rankPoints: 300, money: 20_000, roster: [member({ species: 'Eevee', moves: ['Tackle'], origin: 'wild' })] });
        const ui = await open(save);
        await ui.pick('roster-1');
        expect(ui.component.options().find(option => option.value === 'egg')!.label)
            .toBe(enInstant('story.relearner.page.egg-row', { cost: BALANCE.eggMoveCost }));
        await ui.pick('egg');
        expect(ui.component.hint()).not.toContain('hatched');
        await ui.buy('Double Kick');
        expect(save.state.money).toBe(20_000 - BALANCE.eggMoveCost);
        expect(save.state.roster[0].moves).toEqual(['Tackle', 'Double Kick']);
    });

    it('charges a hatched Pokémon less, and says so before anything is bought', async () => {
        expect(BALANCE.eggMoveHatchedCost).toBeLessThan(BALANCE.eggMoveCost);
        const prices = { cost: BALANCE.eggMoveHatchedCost, full: BALANCE.eggMoveCost };
        // Enough for the hatched price, not for the full one.
        const save = makeSave({
            rankPoints: 300,
            money: BALANCE.eggMoveHatchedCost,
            roster: [member({ species: 'Eevee', moves: ['Tackle'], origin: 'egg' })],
        });
        const ui = await open(save);
        await ui.pick('roster-1');
        expect(ui.component.options().find(option => option.value === 'egg')!.label)
            .toBe(enInstant('story.relearner.page.egg-row-hatched', prices));
        await ui.pick('egg');
        expect(ui.component.hint()).toContain(enInstant('story.relearner.hint.egg-hatched', { name: 'Eevee', ...prices }));
        const row = ui.component.options().find(option => option.value === 'Double Kick')!;
        expect(row.disabled).toBe(false);
        expect(row.label).toContain(String(BALANCE.eggMoveHatchedCost));
        await ui.buy('Double Kick');
        expect(save.state.money).toBe(0);
        expect(save.state.roster[0].moves).toContain('Double Kick');
    });

    it('charges a hatched Pokémon the ordinary price to relearn', async () => {
        const save = makeSave({ rankPoints: 300, roster: [member({ origin: 'egg' })] });
        const ui = await open(save);
        await ui.pick('roster-1');
        await ui.pick('relearn');
        await ui.buy('Ember');
        expect(save.state.money).toBe(10_000 - BALANCE.relearnCost);
    });

    it('teaches an evolved Pokémon its base form’s egg moves', async () => {
        const save = makeSave({
            rankPoints: 300,
            roster: [member({ species: 'Charizard', level: 40, moves: ['Scratch'] })],
        });
        const charmander = makeSave({ rankPoints: 300 });
        const evolved = await open(save);
        await evolved.pick('roster-1');
        await evolved.pick('egg');
        const evolvedStock = evolved.component.options().map(option => option.value);
        TestBed.resetTestingModule();

        const base = await open(charmander);
        await base.pick('roster-1');
        await base.pick('egg');

        expect(evolvedStock).toEqual(base.component.options().map(option => option.value));
        expect(evolvedStock.length).toBeGreaterThan(0);
    });
});

describe('what a move does, before it is paid for (Discord pass dec7)', () => {
    it('shows the details of the move under the cursor on the stock', async () => {
        const ui = await open(makeSave());
        expect(ui.shownMove()).toBeNull();
        await ui.pick('roster-1');
        await ui.pick('relearn');

        const stock = ui.component.options().map(option => option.value!);
        expect(ui.shownMove()).toBe(stock[0]);
        const ember = stock.indexOf('Ember');
        ui.component.activeIndex.set(ember);
        expect(ui.shownMove()).toBe('Ember');

        const root = ui.fixture.nativeElement as HTMLElement;
        const panel = root.querySelector<HTMLElement>('.details')!;
        expect(panel.getAttribute('aria-live')).toBe('polite');
        // Type, power, PP, range and the effect, in the player's words.
        const field = (name: string) => panel.querySelector(`[data-field="${name}"]`)?.textContent ?? '';
        expect(field('type')).toContain('Fire');
        expect(field('power')).toMatch(/\d/);
        expect(field('pp')).toMatch(/\d/);
        expect(field('range')).toContain(enText('story.moveDetails.label.range'));
        expect(field('description').length).toBeGreaterThan(0);
    });

    // Doc 101 §8, ticket 13.
    it('opens the wiki on the move being read, on the stock, the confirm and the keep-4 page, and stays put', async () => {
        const ui = await open(makeSave({ money: 10_000, roster: [member({ moves: ['Scratch', 'Growl', 'Tackle', 'Leer'] })] }));
        const openMove = vi.spyOn(TestBed.inject(HANDBOOK), 'openMove');
        const button = () => {
            ui.fixture.detectChanges();
            return (ui.fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('app-wiki-move-button button');
        };
        expect(button()).toBeNull();
        await ui.pick('roster-1');
        await ui.pick('relearn');
        ui.component.activeIndex.set(ui.component.options().findIndex(option => option.value === 'Ember'));
        expect(button()!.textContent!.trim()).toBe('Read more in the Wiki');
        // Not in the live region, which reads the details as the cursor moves.
        expect(button()!.closest('[aria-live]')).toBeNull();
        button()!.click();
        expect(openMove).toHaveBeenLastCalledWith('Ember');
        expect(ui.component.step()).toBe('move');
        expect(ui.shownMove()).toBe('Ember');

        await ui.pick('Ember');
        button()!.click();
        expect(openMove).toHaveBeenLastCalledWith('Ember');
        expect(ui.component.step()).toBe('confirm');

        await ui.pick('teach');
        ui.component.activeIndex.set(1);
        button()!.click();
        expect(openMove).toHaveBeenLastCalledWith('Growl');
        expect(ui.component.step()).toBe('forget');
    });

    it('a known move can still be read', async () => {
        const ui = await open(makeSave({ roster: [member({ moves: ['Scratch', 'Ember'] })] }));
        await ui.pick('roster-1');
        await ui.pick('relearn');
        const index = ui.component.options().findIndex(option => option.value === 'Ember');
        ui.component.activeIndex.set(index);

        expect(ui.shownMove()).toBe('Ember');
    });

    it('picking a move charges nothing: it asks, under that move\'s details', async () => {
        const save = makeSave({ money: 10_000 });
        const ui = await open(save);
        await ui.pick('roster-1');
        await ui.pick('relearn');
        await ui.pick('Ember');

        expect(ui.component.step()).toBe('confirm');
        expect(ui.shownMove()).toBe('Ember');
        expect(save.state.money).toBe(10_000);
        expect(save.patches).toHaveLength(0);
        expect(ui.component.options().map(option => option.label)).toEqual([
            enText('story.relearner.confirm.teach').replace('{{cost}}', String(BALANCE.relearnCost)),
            enText('story.relearner.confirm.other'),
        ]);
    });

    it('Choose another goes back to the stock, on the move it was reading, for free', async () => {
        const save = makeSave();
        const ui = await open(save);
        await ui.pick('roster-1');
        await ui.pick('relearn');
        await ui.pick('Ember');
        await ui.pick('other');

        expect(ui.component.step()).toBe('move');
        expect(ui.shownMove()).toBe('Ember');
        expect(save.state.money).toBe(10_000);
        expect(save.patches).toHaveLength(0);
    });

    it('the keep-4 page shows the details of the move it would forget', async () => {
        const ui = await open(
            makeSave({ roster: [member({ moves: ['Scratch', 'Growl', 'Smokescreen', 'Dragon Rage'] })] }),
        );
        await ui.pick('roster-1');
        await ui.pick('relearn');
        await ui.buy('Ember');

        expect(ui.component.step()).toBe('forget');
        expect(ui.shownMove()).toBe('Scratch');
        ui.component.activeIndex.set(1);
        expect(ui.shownMove()).toBe('Growl');
    });
});

describe('each move is its row (doc 85 §3, §10)', () => {
    /** The menu's rows as a player and a screen reader meet them. */
    function rows(ui: Awaited<ReturnType<typeof open>>) {
        ui.fixture.detectChanges();
        const root = ui.fixture.nativeElement as HTMLElement;
        return [...root.querySelectorAll<HTMLButtonElement>('lib-game-menu .lib-game-menu-item')].map(item => ({
            item,
            row: item.querySelector('app-move-row'),
            text: item.textContent!.replace(/\s+/g, ' ').trim(),
            aria: item.getAttribute('aria-label'),
        }));
    }

    const icons = (within: Element) => within.querySelectorAll('app-item-icon').length;
    const fullPp = (move: string) => ({ now: getPMDMove(move).pp, max: getPMDMove(move).pp });

    it('keeps the member and page lists as plain labels', async () => {
        const ui = await open(makeSave());
        expect(rows(ui).every(row => row.row === null)).toBe(true);
        expect(rows(ui)[0].text).toContain('Charmander');
        await ui.pick('roster-1');
        expect(rows(ui).every(row => row.row === null)).toBe(true);
        expect(rows(ui)[0].text).toBe(enInstant('story.relearner.page.relearn-row', { cost: BALANCE.relearnCost }));
    });

    it('draws a stock move as its row, its price after the name, and says all of it in words', async () => {
        const ui = await open(makeSave());
        await ui.pick('roster-1');
        await ui.pick('relearn');

        const ember = rows(ui).find(row => row.row?.getAttribute('data-move') === 'Ember')!;
        const price = enInstant('common_units.poke', { amount: BALANCE.relearnCost });
        expect(ember.row!.getAttribute('data-type')).toBe('Fire');
        expect(ember.row!.querySelector('.state')!.textContent!.trim()).toBe(price);
        expect(ember.row!.querySelector('.pp')!.textContent!.trim()).toBe(`${fullPp('Ember').now}/${fullPp('Ember').max}`);
        expect(ember.aria).toBe(
            moveRowAriaLabel({ name: 'Ember', ...moveRowFacts('Ember'), pp: fullPp('Ember'), states: [price] }, enInstant),
        );
        // The option's label is still typeahead's words.
        const option = ui.component.options().find(row => row.value === 'Ember')!;
        expect(option.label).toBe(enInstant('story.relearner.move.row', { move: 'Ember', cost: BALANCE.relearnCost }));
    });

    it('says "already knows it" on a known move\'s row, and no price', async () => {
        const ui = await open(makeSave({ roster: [member({ moves: ['Scratch', 'Ember'] })] }));
        await ui.pick('roster-1');
        await ui.pick('relearn');

        const ember = rows(ui).find(row => row.row?.getAttribute('data-move') === 'Ember')!;
        expect(ember.row!.querySelector('.state')!.textContent!.trim()).toBe('already knows it');
        expect(ember.row!.querySelector('.price')).toBeNull();
        expect(ember.aria).toContain('already knows it');
        expect(ember.item.getAttribute('aria-disabled')).toBe('true');
    });

    it('prices a TM row in its materials', async () => {
        const ui = await open(makeSave({ bag: [{ itemId: 'plank', qty: 7 }] }));
        await ui.pick('roster-1');
        await ui.pick('tm');

        const rest = rows(ui).find(row => row.row?.getAttribute('data-move') === 'Rest')!;
        // On its own line, so the move's name keeps the row.
        expect(rest.row!.querySelector('.price')).toBeNull();
        expect(rest.item.querySelector('.price')!.textContent!.trim()).toBe('5 × Plank, 5 × Nails');
        expect(rest.row!.querySelector('app-move-category-icon')!.getAttribute('data-category')).toBe('Status');
        expect(rest.aria).toContain('5 × Plank, 5 × Nails');
        // One decorative picture a material, on the price and on Teach it.
        expect(icons(rest.item.querySelector('.price')!)).toBe(2);
    });

    it('keeps the price line, empty, on a TM row it already knows, so rows stay one height', async () => {
        const ui = await open(makeSave({ roster: [member({ moves: ['Rest'] })] }));
        await ui.pick('roster-1');
        await ui.pick('tm');
        const all = rows(ui);
        expect(all.every(row => row.item.querySelectorAll('.price.materials').length === 1)).toBe(true);
        const rest = all.find(row => row.row?.getAttribute('data-move') === 'Rest')!;
        expect(rest.item.querySelector('.price')!.textContent!.trim()).toBe('');
        expect(rest.row!.querySelector('.state')!.textContent!.trim()).toBe('already knows it');
    });

    it('draws no picture beside a Poké price', async () => {
        const ui = await open(makeSave());
        await ui.pick('roster-1');
        await ui.pick('relearn');
        expect(icons(ui.fixture.nativeElement as HTMLElement)).toBe(0);
        await ui.pick('Ember');
        expect(icons(ui.fixture.nativeElement as HTMLElement)).toBe(0);
    });

    it("names the materials in the player's language, through a switch, with their pictures on Teach it", async () => {
        const pack = switchablePack('es');
        const ui = await open(makeSave({ bag: [{ itemId: 'plank', qty: 5 }, { itemId: 'nails', qty: 5 }] }), pack);
        await ui.pick('roster-1');
        await ui.pick('tm');
        const price = () => rows(ui).find(row => row.row?.getAttribute('data-move') === 'Rest')!.item.querySelector('.price')!;
        expect(price().textContent!.trim()).toBe('5 × Tablón, 5 × Clavos');
        expect(ui.component.hint()).toContain('Lingote de Hierro');
        expect(ui.component.hint()).not.toContain('Iron Ingot');
        pack.language.set('en');
        expect(rows(ui).length).toBeGreaterThan(0);
        expect(price().textContent!.trim()).toBe('5 × Plank, 5 × Nails');
        pack.language.set('es');

        await ui.pick('Rest');
        const [teach, other] = rows(ui);
        expect(teach.text).toBe('Enseñarlo: 5 × Tablón, 5 × Clavos');
        expect(icons(teach.item)).toBe(2);
        expect(icons(other.item)).toBe(0);
    });

    it('keeps the confirm page plain, and draws the keep-4 page\'s moves as rows with no price', async () => {
        const moves = ['Scratch', 'Growl', 'Smokescreen', 'Dragon Rage'];
        const ui = await open(makeSave({ roster: [member({ moves })] }));
        await ui.pick('roster-1');
        await ui.pick('relearn');
        await ui.pick('Ember');
        expect(rows(ui).every(row => row.row === null)).toBe(true);

        await ui.pick('teach');
        expect(ui.component.step()).toBe('forget');
        const forget = rows(ui);
        expect(forget.map(row => row.row?.getAttribute('data-move'))).toEqual(moves);
        expect(forget.every(row => row.row!.querySelector('.price') === null)).toBe(true);
        expect(forget[0].aria).toBe(
            moveRowAriaLabel({ name: 'Scratch', ...moveRowFacts('Scratch'), pp: fullPp('Scratch') }, enInstant),
        );
    });
});

describe('the list owns the arrows', () => {
    it('is the dialog\'s arrow owner, with the menu\'s own pad actions off (one press, one move)', async () => {
        const ui = await open(makeSave());
        const root = ui.fixture.nativeElement as HTMLElement;
        const owner = root.querySelector('[data-pmd-arrow-owner]');
        expect(owner).not.toBeNull();
        expect(owner!.querySelector('lib-game-menu')).not.toBeNull();
    });
});

describe('the TM page (crafted materials, 2026-12-10)', () => {
    /** Enough of every tutor material for any one move, in the bag. */
    const rich = () => [
        { itemId: 'plank', qty: 10 },
        { itemId: 'nails', qty: 10 },
        { itemId: 'iron_ingot', qty: 10 },
        { itemId: 'cloth', qty: 10 },
        { itemId: 'glass', qty: 10 },
    ];

    it('is a third page, and lists only TM moves the species can learn', async () => {
        const ui = await open(makeSave({ bag: rich() }));
        await ui.pick('roster-1');
        expect(ui.component.options().map(option => option.value)).toContain('tm');
        await ui.pick('tm');

        const moves = ui.component.options().map(option => option.value);
        // Charmander: Flame Charge, Heat Wave and Rest are TMs it learns
        // (Heat Wave's is a Scarlet and Violet disc since 2026-12-12); Surf
        // is not.
        expect(moves).toContain('Flame Charge');
        expect(moves).toContain('Heat Wave');
        expect(moves).toContain('Rest');
        expect(moves).not.toContain('Surf');
    });

    it('prices a move in its tier\'s materials and says what the player holds', async () => {
        const ui = await open(makeSave({ bag: [{ itemId: 'plank', qty: 7 }] }));
        await ui.pick('roster-1');
        await ui.pick('tm');

        // Rest is a 1,200 Poké status disc: tier 1.
        const rest = ui.component.options().find(option => option.value === 'Rest')!;
        expect(rest.label).toBe('Rest: 5 × Plank, 5 × Nails');
        // Seven planks and no nails cannot pay.
        expect(rest.disabled).toBe(true);
        const purse = (ui.fixture.nativeElement as HTMLElement).querySelector('.foot .purse')!.textContent!;
        expect(purse).toContain('7 × Plank');
        expect(purse).toContain('0 × Nails');
    });

    it('spends the materials, never Poké, and writes the move with its PP', async () => {
        const save = makeSave({
            money: 123,
            roster: [member({ moves: ['Scratch'], pp: [35] })],
            bag: [{ itemId: 'iron_ingot', qty: 2 }],
            storage: [{ itemId: 'iron_ingot', qty: 1 }, { itemId: 'cloth', qty: 2 }],
        });
        const ui = await open(save);
        await ui.pick('roster-1');
        await ui.pick('tm');
        // Flame Charge is a 1,500 Poké attack: tier 2, three ingots and two cloth.
        await ui.buy('Flame Charge');

        expect(save.state.money).toBe(123);
        expect(save.state.bag.find(row => row.itemId === 'iron_ingot')!.qty).toBe(0);
        expect(save.state.storage.find(row => row.itemId === 'iron_ingot')!.qty).toBe(0);
        expect(save.state.storage.find(row => row.itemId === 'cloth')!.qty).toBe(0);
        expect(save.patches).toHaveLength(1);
        expect(save.patches[0].patch.moves).toEqual(['Scratch', 'Flame Charge']);
        expect(ui.component.notice()).toBe('Charmander learned Flame Charge!');
    });

    it('a full moveset forgets in place and gives the new move full PP; backing out is free', async () => {
        const save = makeSave({
            roster: [member({ moves: ['Scratch', 'Growl', 'Smokescreen', 'Ember'], pp: [1, 2, 3, 4] })],
            bag: rich(),
        });
        const ui = await open(save);
        await ui.pick('roster-1');
        await ui.pick('tm');
        await ui.buy('Rest');
        expect(ui.component.step()).toBe('forget');
        expect(save.state.bag.find(row => row.itemId === 'plank')!.qty).toBe(10);

        await ui.pick('Growl');
        expect(save.patches[0].patch.moves).toEqual(['Scratch', 'Rest', 'Smokescreen', 'Ember']);
        expect(save.patches[0].patch.pp).toEqual([1, getPMDMove('Rest').pp, 3, 4]);
        expect(save.state.bag.find(row => row.itemId === 'plank')!.qty).toBe(5);
        expect(save.state.bag.find(row => row.itemId === 'nails')!.qty).toBe(5);
    });

    it('a stuck bag copy is no payment, and a refusal takes nothing', async () => {
        const save = makeSave({
            bag: [
                { itemId: 'plank', qty: 5, stickyQty: 1 },
                { itemId: 'nails', qty: 5 },
            ],
        });
        const ui = await open(save);
        await ui.pick('roster-1');
        await ui.pick('tm');
        expect(ui.component.options().find(option => option.value === 'Rest')!.disabled).toBe(true);
        expect(save.patches).toHaveLength(0);
    });

    it('with nothing to pay in, says what is missing and where each piece is made (2026-12-19)', async () => {
        const ui = await open(makeSave());
        await ui.pick('roster-1');
        await ui.pick('tm');

        // Read off CRAFT_RECIPES (`tmShortfall`): Nails lead to the Iron
        // Ingot they are made from, known from the start like the rest.
        const expected =
            `${enText('story.relearner.hint.tm')} You still need: ` +
            'Plank (Woodwork with Saw, from 2 × Wood), ' +
            'Nails (Woodwork with Hammer, from 1 × Iron Ingot), ' +
            'Iron Ingot (Metal with Tongs, from 3 × Iron Ore), ' +
            'Cloth (Weaving, from 4 × Plant Fiber), ' +
            "Glass (Clay and glass, from 3 × Sand). " +
            'The Crafting Table and tools are on the Workshop shelf at Sudowoodo Wares.';
        expect(ui.component.hint()).toBe(expected);
        expect((ui.fixture.nativeElement as HTMLElement).querySelector('.hint')!.textContent!.trim()).toBe(expected);
    });

    it('names only what is short, and nothing once every move can be paid', async () => {
        const tier1 = await open(
            makeSave({
                bag: [
                    { itemId: 'plank', qty: 5 },
                    { itemId: 'nails', qty: 5 },
                    { itemId: 'iron_ingot', qty: 5 },
                    { itemId: 'cloth', qty: 3 },
                ],
            }),
        );
        await tier1.pick('roster-1');
        await tier1.pick('tm');
        // Charmander's stock reaches tier 3, which wants Glass too.
        expect(tier1.component.hint()).toBe(
            `${enText('story.relearner.hint.tm')} You still need: ` +
                "Glass (Clay and glass, from 3 × Sand). " +
                'The Crafting Table and tools are on the Workshop shelf at Sudowoodo Wares.',
        );
        TestBed.resetTestingModule();

        const ui = await open(makeSave({ bag: rich() }));
        await ui.pick('roster-1');
        await ui.pick('tm');
        expect(ui.component.hint()).toBe(enText('story.relearner.hint.tm'));
    });
});

describe("the TM page names who else could learn the move (Discord 12-11, 2026-12-19)", () => {
    /** The line under the move's details, once the learnsets have answered. */
    async function othersLine(ui: Awaited<ReturnType<typeof open>>): Promise<string | null> {
        for (let i = 0; i < 40; i++) {
            ui.fixture.detectChanges();
            const text = (ui.fixture.nativeElement as HTMLElement).querySelector('.details .others')?.textContent?.trim();
            if (text === undefined) return null;
            if (text !== enText('story.shop.tm-learners.checking')) return text;
            await flushMicrotasks();
        }
        throw new Error('the learnsets never answered');
    }

    function onMove(ui: Awaited<ReturnType<typeof open>>, move: string): void {
        const index = ui.component.options().findIndex(option => option.value === move);
        expect(index).toBeGreaterThanOrEqual(0);
        ui.component.activeIndex.set(index);
    }

    it('lists the rest of the roster, Friend Areas included, and leaves the member out', async () => {
        const ui = await open(
            makeSave({
                roster: [
                    member(),
                    member({ id: 'roster-2', species: 'Vulpix', dexNo: 37, partySlot: -1 }),
                    member({ id: 'roster-3', species: 'Magikarp', dexNo: 129, partySlot: -1 }),
                    member({ id: 'roster-4', species: 'Growlithe', dexNo: 58, partySlot: -1, moves: ['Flame Charge'] }),
                ],
            }),
        );
        await ui.pick('roster-1');
        await ui.pick('tm');
        onMove(ui, 'Flame Charge');
        const line = await othersLine(ui);
        expect(line).toBe(
            `${enText('story.relearner.tm-others').replace('{{names}}', 'Vulpix')} ${enText('story.shop.tm-learners.knows').replace('{{names}}', 'Growlithe')}`,
        );
        // Stays on the confirm page, under the move being bought.
        await ui.pick('Flame Charge');
        expect(await othersLine(ui)).toContain('Vulpix');
    });

    it('says nobody else can when nobody else can, and is absent from the other pages', async () => {
        const ui = await open(
            makeSave({ roster: [member(), member({ id: 'roster-3', species: 'Magikarp', dexNo: 129, partySlot: -1 })] }),
        );
        await ui.pick('roster-1');
        await ui.pick('tm');
        onMove(ui, 'Flame Charge');
        expect(await othersLine(ui)).toBe(enText('story.shop.tm-learners.none-other'));

        ui.component.goBack();
        await ui.pick('relearn');
        expect(await othersLine(ui)).toBeNull();
    });
});

describe('a held Enter', () => {
    it('turns one page: the menu draws every page on the same rows, and the last of them pays', async () => {
        const save = makeSave();
        await open(save);
        vi.useFakeTimers();
        vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body);
        const dialogs = TestBed.inject(DialogService);
        onTestFinished(() => {
            dialogs.closeAll();
            vi.restoreAllMocks();
            vi.useRealTimers();
        });
        const ref = dialogs.open(MoveRelearnerDialogComponent);
        await rendered();
        await rendered();
        const ui = ref.componentInstance as unknown as Internals;
        document.querySelector<HTMLElement>('cdk-dialog-container lib-game-menu button')!.focus();

        await holdKey('Enter');
        expect(ui.step()).toBe('page');
        await holdKey('Enter');
        await ui.stockLoad;
        await rendered();
        expect(ui.step()).toBe('move');
        expect(save.state.money).toBe(10_000);
        expect(save.patches).toEqual([]);
    });
});

describe.each(FORME_MOVES)('$move at the counter for $forme (doc 109 §11)', ({ species, itemId, move, type, plain }) => {
    async function forgetPage(heldItem: string | null) {
        const ui = await open(makeSave({ roster: [member({ species, heldItem, level: 1, moves: [move, 'Growl', 'Ember', 'Tackle'] })] }));
        const root = ui.fixture.nativeElement as HTMLElement;
        const shown = () => [
            root.querySelector(`app-move-row[data-move="${move}"] app-type-icon`)!.getAttribute('data-type'),
            [...root.querySelectorAll('[aria-label]')].map(el => el.getAttribute('aria-label')!).find(label => label.startsWith(`${move}, `))!.split(', ')[1],
            root.querySelector('.details app-move-details app-type-chip')!.textContent!.trim(),
        ];
        await ui.pick('roster-1');
        await ui.pick('relearn');
        const offered = ui.component.options().find(option => !option.disabled)!.value!;
        await ui.buy(offered);
        expect(ui.component.step()).toBe('forget');
        return shown();
    }

    it('is $type in the row, its name and the details, and $plain with empty hands', async () => {
        expect(await forgetPage(itemId)).toEqual([type, type, type]);
        TestBed.resetTestingModule();
        expect(await forgetPage(null)).toEqual([plain, plain, plain]);
    });
});
