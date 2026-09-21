import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../../../core/services/dungeon-run/dungeon-run.service';

/**
 * A party member as the store's entity snapshot carries it — enough for the
 * item-target picker to read PP, HP, level and moveset off.
 */
function member(over: Partial<Record<string, unknown>> = {}) {
    return {
        id: 'player', speciesName: 'Charmander', isPlayer: true,
        moves: ['Scratch'], moveSlots: [{ name: 'Scratch', currentPp: 5, maxPp: 35 }],
        statuses: [],
        stats: {
            hp: 20, maxHp: 40, level: 12, atk: 10, def: 10, spAtk: 10, spDef: 10,
            speed: 10, travelSpeed: 1, iq: 0,
        },
        ...over,
    } as never;
}

function render(itemKey: string, onCarpet = false, party: { leader?: unknown; allies?: unknown[] } = {}) {
    const pad = new Subject<{ type: string; action: string }>();
    const submitAction = vi.fn();
    const addMessage = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: {
                inventory: signal([{ itemKey, count: 2 }]),
                playerEntity: signal(party.leader ?? null),
                allyEntities: signal(party.allies ?? []),
                addMessage,
                isPlayerTurn: () => true, moveWheelOpen: () => false,
                setGroundMenuOpen: vi.fn(), onShopCarpet: signal(onCarpet), shopHostile: signal(false),
            } },
            { provide: DungeonActionService, useValue: { submitAction } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: LibGamepadService, useValue: {
                registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad,
            } },
        ],
    });
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    function key(key: string) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        fixture.detectChanges();
    }
    function click(label: string) {
        const buttons = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')];
        const button = buttons.find(b => b.textContent?.trim().startsWith(label));
        expect(button).toBeDefined();
        button!.click();
        fixture.detectChanges();
    }
    key('Tab');
    click('Items');
    key('Enter');
    return { fixture, key, click, pad, submitAction, addMessage,
        labels: () => [...(fixture.nativeElement as HTMLElement).querySelectorAll('.menu-item')]
            .map(b => b.textContent?.trim()),
        rows: () => [
            ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.menu-item'),
        ],
        /** The learnset read the TM picker kicks off (see `tmProbe`'s doc). */
        settle: async () => {
            await (fixture.componentInstance as unknown as { tmProbe: Promise<void> }).tmProbe;
            fixture.detectChanges();
        },
    };
}

describe('ground item actions', () => {
    for (const itemKey of ['gravelerock', 'iron_thorn', 'silver_spike']) {
        it(`${itemKey} omits Use and keyboard selection reaches Throw`, () => {
            const view = render(itemKey);
            expect(view.labels()).toEqual(['Give', 'Throw']);
            view.key('ArrowDown');
            view.key('Enter');
            expect(view.submitAction).toHaveBeenCalledWith({ type: 'throwItem', itemKey });
        });
    }

    it('gamepad wraps over the visible actions and can sell on the shop carpet', () => {
        const view = render('gravelerock', true);
        expect(view.labels()).toEqual(['Give', 'Throw', 'Sell']);
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuUp' });
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuConfirm' });
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'sellItem', itemKey: 'gravelerock' });
    });

    it('pointer activation throws the selected ammunition', () => {
        const view = render('iron_thorn');
        view.click('Throw');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'throwItem', itemKey: 'iron_thorn' });
    });

    it('edible items retain Use as the first action', () => {
        const view = render('blast_seed');
        expect(view.labels()).toEqual(['Use', 'Give', 'Throw']);
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'useItem', itemKey: 'blast_seed' });
    });
});

/**
 * "Use on…" — the party-member picker (owner, 2026-09-21).
 *
 * The keyboard path is asserted end to end here because it IS the
 * accessibility contract (WCAG 2.2 AA, doc 29 §3.2): the cursor opens on the
 * LEADER so the common case is one extra Enter, Escape/Backspace leaves
 * without spending anything, and a row the item cannot apply to is
 * `aria-disabled` — still focusable, still announced — rather than removed.
 */
describe('ground menu — Use on… (the item target picker)', () => {
    const LEADER = member();
    const ALLY = () =>
        member({
            id: 'ally-1', speciesName: 'Bulbasaur', isPlayer: false,
            moves: ['Tackle'], moveSlots: [{ name: 'Tackle', currentPp: 35, maxPp: 35 }],
        });

    /** Items with no per-Pokémon target must not grow a step. */
    it('a Blast Seed still uses in one confirm, party or not', () => {
        const view = render('blast_seed', false, { leader: LEADER, allies: [ALLY()] });
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'blast_seed',
        });
    });

    it('a solo leader skips the picker — a one-row menu is not a choice', () => {
        const view = render('elixir', false, { leader: LEADER, allies: [] });
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'useItem', itemKey: 'elixir' });
    });

    it('an Elixir with a partner asks who, opening on the leader', () => {
        const view = render('elixir', false, { leader: LEADER, allies: [ALLY()] });
        view.key('Enter');
        // Leader first, marked as you; the ally's full PP greys its row.
        expect(view.labels()).toEqual([
            'Charmander story.bag.target.youstory.bag.target.pp',
            'Bulbasaurstory.bag.target.pp-full',
        ]);
        expect(view.rows()[0].classList.contains('selected')).toBe(true);

        // …and Enter takes the row the cursor is already on: one extra confirm
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'elixir', targetId: 'player',
        });
    });

    it('arrowing to a thirsty partner uses it on THEM', () => {
        const thirsty = member({
            id: 'ally-1', speciesName: 'Bulbasaur', isPlayer: false,
            moves: ['Tackle'], moveSlots: [{ name: 'Tackle', currentPp: 1, maxPp: 35 }],
        });
        const view = render('max_elixir', false, { leader: LEADER, allies: [thirsty] });
        view.key('Enter');
        view.key('ArrowDown');
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'max_elixir', targetId: 'ally-1',
        });
    });

    it('a refused row is announced, not removed, and spends no turn', () => {
        const view = render('elixir', false, { leader: LEADER, allies: [ALLY()] });
        view.key('Enter');
        const allyRow = view.rows()[1];
        expect(allyRow.getAttribute('aria-disabled')).toBe('true');
        expect(allyRow.getAttribute('aria-label')).toBe(
            'Bulbasaur, story.bag.target.pp-full',
        );

        allyRow.click();
        view.fixture.detectChanges();
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.addMessage).toHaveBeenCalledWith({
            key: 'story.bag.target.refused',
            params: { name: 'Bulbasaur', reason: { key: 'story.bag.target.pp-full' } },
        });
    });

    it('Escape leaves the picker without using anything', () => {
        const view = render('elixir', false, { leader: LEADER, allies: [ALLY()] });
        view.key('Enter');
        expect(view.rows()).toHaveLength(2);
        view.key('Escape');
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.rows()).toHaveLength(0);
    });

    it('Backspace steps back to the item actions, cursor on Use', () => {
        const view = render('elixir', false, { leader: LEADER, allies: [ALLY()] });
        view.key('Enter');
        view.key('Backspace');
        expect(view.labels()).toEqual(['Use', 'Give', 'Throw']);
        expect(view.rows()[0].classList.contains('selected')).toBe(true);
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('a TM says who can learn it and greys who cannot', async () => {
        // Energy Ball: Bulbasaur can, Charmander cannot.
        const view = render('tm_energy_ball', false, { leader: LEADER, allies: [ALLY()] });
        view.key('Enter');
        await view.settle();

        expect(view.labels()).toEqual([
            'Charmander story.bag.target.youstory.bag.target.tm-cannot',
            'Bulbasaurstory.bag.target.tm-can',
        ]);
        expect(view.rows()[0].getAttribute('aria-disabled')).toBe('true');
        expect(view.rows()[1].getAttribute('aria-disabled')).toBeNull();

        view.key('ArrowDown');
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'tm_energy_ball', targetId: 'ally-1',
        });
    });

    it('a TM greys whoever already knows the move, before the dex answers', () => {
        const knows = member({
            id: 'ally-1', speciesName: 'Bulbasaur', isPlayer: false,
            moves: ['Energy Ball'],
            moveSlots: [{ name: 'Energy Ball', currentPp: 10, maxPp: 10 }],
        });
        const view = render('tm_energy_ball', false, { leader: LEADER, allies: [knows] });
        view.key('Enter');
        // Synchronous: knowing the move is read off the moveset, not the dex
        expect(view.labels()[1]).toBe('Bulbasaurstory.bag.target.tm-knows');
        expect(view.rows()[1].getAttribute('aria-disabled')).toBe('true');
    });

    it('the gamepad walks the picker and A confirms', () => {
        const thirsty = member({
            id: 'ally-1', speciesName: 'Bulbasaur', isPlayer: false,
            moves: ['Tackle'], moveSlots: [{ name: 'Tackle', currentPp: 1, maxPp: 35 }],
        });
        const view = render('oran_berry', false, { leader: LEADER, allies: [thirsty] });
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuConfirm' });
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuDown' });
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuConfirm' });
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'oran_berry', targetId: 'ally-1',
        });
    });
});
