import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { vi } from 'vitest';

import { MoveRelearnerDialogComponent } from './move-relearner-dialog.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { linkBoxRequiredAt } from '../../../../dungeon/lib/progression';
import { EN_PACK, enText } from '../../../../../../testing/en-pack';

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

function makeSave(opts: { money?: number; rankPoints?: number; roster?: PmdRosterEntry[] } = {}) {
    const state = {
        money: opts.money ?? 10_000,
        rankPoints: opts.rankPoints ?? 0,
        roster: opts.roster ?? [member()],
    };
    return {
        state,
        patches: [] as { id: string; patch: Partial<PmdRosterEntry> }[],
        getProfile: () => Promise.resolve({ money: state.money, rankPoints: state.rankPoints }),
        getRoster: () => Promise.resolve(state.roster.map(entry => ({ ...entry }))),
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
    notice(): string;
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

async function open(save: ReturnType<typeof makeSave>) {
    TestBed.configureTestingModule({
        // The details panel (`app-move-details`) reads its words through the
        // translate pipe, so the real pack goes there too.
        imports: [TranslateModule.forRoot()],
        providers: [
            { provide: SaveService, useValue: save },
            { provide: TranslationService, useValue: transStub },
            { provide: DialogRef, useValue: { close: vi.fn() } },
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

describe('the relearn page', () => {
    it('offers a move the Pokémon has already reached the level for', async () => {
        const ui = await open(makeSave());
        await ui.pick('roster-1');
        await ui.pick('relearn');

        // Charmander's level-7 move in the EoS table.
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
        const save = makeSave({ rankPoints: 300, money: 10_000 });
        const ui = await open(save);
        await ui.pick('roster-1');

        const egg = ui.component.options().find(option => option.value === 'egg')!;
        expect(egg.disabled).toBeFalsy();
        expect(egg.label).toContain(String(BALANCE.eggMoveCost));

        await ui.pick('egg');
        const stock = ui.component.options().map(option => option.value);
        expect(stock.length).toBeGreaterThan(0);
        await ui.buy(stock[0]!);

        expect(save.state.money).toBe(10_000 - BALANCE.eggMoveCost);
        expect(save.patches[0].patch.moves).toContain(stock[0]);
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

describe('the list owns the arrows', () => {
    it('is the dialog\'s arrow owner, with the menu\'s own pad actions off (one press, one move)', async () => {
        const ui = await open(makeSave());
        const root = ui.fixture.nativeElement as HTMLElement;
        const owner = root.querySelector('[data-pmd-arrow-owner]');
        expect(owner).not.toBeNull();
        expect(owner!.querySelector('lib-game-menu')).not.toBeNull();
    });
});
