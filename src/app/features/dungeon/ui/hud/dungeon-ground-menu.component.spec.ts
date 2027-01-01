import { TutorialSkipState } from '../../../story/services/tutorial-skip-controls.service';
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
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { InventoryItem } from '../../lib/turn-system';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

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

/** A teammate the host has down on this floor — the store's `DownedTeammate`. */
interface Body {
    peerId: string;
    name: string;
    x: number;
    y: number;
}

function render(
    itemKey: string,
    onCarpet = false,
    party: { leader?: unknown; allies?: unknown[]; downed?: Body[] } = {},
    inventory: InventoryItem[] = [{ itemKey, count: 2 }],
    tutorialSkip = { eligible: () => false, busy: () => false, visible: () => false, request: vi.fn(async () => undefined) },
) {
    const pad = new Subject<{ type: string; action: string }>();
    const submitAction = vi.fn();
    const addMessage = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: TutorialSkipState, useValue: tutorialSkip },
            { provide: DungeonTurnStore, useValue: {
                // The main page's purse: Poké picked up on this run
                runMoney: () => 0,
                inventory: signal(inventory),
                // The Items/Throw titles' counter; its live wiring is the bag spec's
                inventorySlots: () => inventory.length,
                bagCap: () => 16,
                strikeFloor: signal({ weather: null, conditions: [] }),
                playerEntity: signal(party.leader ?? null),
                allyEntities: signal(party.allies ?? []),
                downedTeammates: signal(party.downed ?? []),
                floorNumber: signal(3),
                addMessage,
                isPlayerTurn: () => true, moveWheelOpen: () => false, hudFocusActive: () => false,
                setGroundMenuOpen: vi.fn(), onShopCarpet: signal(onCarpet), shopHostile: signal(false),
            } },
            { provide: DungeonActionService, useValue: { submitAction, cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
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
    key('Escape');
    click('dungeon.hud.menu.items');
    key('Enter');
    return { fixture, key, click, pad, submitAction, addMessage,
        labels: () => [...(fixture.nativeElement as HTMLElement).querySelectorAll('.menu-item, .lib-game-menu-item')]
            .map(b => b.textContent?.trim()),
        rows: () => [
            ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.menu-item, .lib-game-menu-item'),
        ],
        /** The learnset read the TM picker kicks off (see `tmProbe`'s doc). */
        settle: async () => {
            await (fixture.componentInstance as unknown as { tmProbe: Promise<void> }).tmProbe;
            fixture.detectChanges();
        },
    };
}

describe('ground item actions', () => {
    it('windows a long bag, reaches the last row on a controller, and keeps Berry use reachable', () => {
        const inventory = [
            'apple', 'blast_seed', 'elixir', 'iron_thorn', 'oran_berry', 'pecha_berry',
            'reviver_seed', 'oran_berry',
        ].map(itemKey => ({ itemKey, count: 1 }));
        const view = render('apple', false, {}, inventory);

        // render() confirms the first row so the existing action tests can
        // start at Use/Give/Throw. Back returns to the same bag cursor.
        view.key('Backspace');
        expect(view.rows()).toHaveLength(6);
        expect(view.rows().some(row => row.getAttribute('aria-label')?.startsWith('Oran Berry'))).toBe(true);

        // The second Oran Berry is below the first visible window. D-pad
        // movement clamps and turns the page instead of wrapping.
        for (let i = 0; i < 7; i++) {
            view.pad.next({ type: 'down', action: 'dungeonGroundMenuDown' });
        }
        view.fixture.detectChanges();
        // Page 2 is items 7–8 and nothing from page 1, padded to page 1's
        // height (owner, 2026-09-29: no back-fill).
        expect(view.rows()).toHaveLength(2);
        const list = view.rows()[0].closest('[role="list"]')!;
        expect(list.querySelectorAll('.pmd-cursor-placeholder')).toHaveLength(4);
        const last = view.rows().find(row => row.matches('.selected, .active'));
        expect(last?.getAttribute('aria-label')).toBe('Oran Berry, 1, story.bag.limit.stack');
        expect(last?.parentElement?.getAttribute('aria-posinset')).toBe('8');

        // Confirming the lower-list entry still opens the ordinary action
        // submenu, and Use submits that exact row's item key AND stack: the
        // bag holds two Oran Berry stacks, and the one picked pays (player
        // report 2026-12-17).
        view.key('Enter');
        expect(view.labels()).toEqual(['dungeon.hud.menu.use', 'dungeon.hud.menu.give', 'dungeon.hud.menu.throw', 'dungeon.hud.menu.place', 'dungeon.hud.menu.quick']);
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'useItem', itemKey: 'oran_berry', bagIndex: 7 });
    });

    for (const itemKey of ['gravelerock', 'iron_thorn', 'silver_spike']) {
        it(`${itemKey} omits Use and keyboard selection reaches Throw`, () => {
            const view = render(itemKey);
            expect(view.labels()).toEqual(['dungeon.hud.menu.give', 'dungeon.hud.menu.throw', 'dungeon.hud.menu.place', 'dungeon.hud.menu.quick']);
            view.key('ArrowDown');
            view.key('Enter');
            expect(view.submitAction).toHaveBeenCalledWith({ type: 'throwItem', itemKey });
        });
    }

    it('gamepad wraps over the visible actions and can sell on the shop carpet', () => {
        const view = render('gravelerock', true);
        expect(view.labels()).toEqual(['dungeon.hud.menu.give', 'dungeon.hud.menu.throw', 'dungeon.hud.menu.place', 'dungeon.hud.menu.sell', 'dungeon.hud.menu.quick']);
        // Up from the first row wraps to the last (Quick slot…), and on to Sell
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuUp' });
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuUp' });
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuConfirm' });
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'sellItem', itemKey: 'gravelerock' });
    });

    it('pointer activation throws the selected ammunition', () => {
        const view = render('iron_thorn');
        view.click('dungeon.hud.menu.throw');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'throwItem', itemKey: 'iron_thorn' });
    });

    it('edible items retain Use as the first action', () => {
        const view = render('blast_seed');
        expect(view.labels()).toEqual(['dungeon.hud.menu.use', 'dungeon.hud.menu.give', 'dungeon.hud.menu.throw', 'dungeon.hud.menu.place', 'dungeon.hud.menu.quick']);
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

    it('a solo leader skips the WHO picker — a one-row menu is not a choice', () => {
        // A Max Elixir reaches every slot, so there is no second question
        // either: solo, it is still one confirm end to end.
        const view = render('max_elixir', false, { leader: LEADER, allies: [] });
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'useItem', itemKey: 'max_elixir' });
    });

    it('an Elixir with a partner asks who, opening on the leader', () => {
        const view = render('elixir', false, { leader: LEADER, allies: [ALLY()] });
        view.key('Enter');
        // Leader first, marked as you; the ally's full PP greys its row.
        expect(view.labels()).toEqual([
            'Charmander story.bag.target.youstory.bag.target.pp',
            'Bulbasaurstory.bag.target.pp-full',
        ]);
        expect(view.rows()[0].matches('.selected, .active')).toBe(true);

        // …and Enter takes the row the cursor is already on, which for a
        // single-move PP item is the WHO half — "which move?" follows.
        view.key('Enter');
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'elixir', targetId: 'player', targetMove: 'Scratch',
        });
    });

    // #6373 option B: a PP item opens on the member whose emptiest move is
    // the emptiest, so the thirsty partner is one confirm away.
    it('a PP item opens on the thirstiest member, and Enter uses it on THEM', () => {
        const thirsty = member({
            id: 'ally-1', speciesName: 'Bulbasaur', isPlayer: false,
            moves: ['Tackle'], moveSlots: [{ name: 'Tackle', currentPp: 1, maxPp: 35 }],
        });
        const view = render('max_elixir', false, { leader: LEADER, allies: [thirsty] });
        view.key('Enter');
        expect(view.rows()[1].matches('.selected, .active')).toBe(true);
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

    // Escape is Back (owner playtest 2026-10-07): one level, like B.
    it('Escape steps back out of the picker without using anything', () => {
        const view = render('elixir', false, { leader: LEADER, allies: [ALLY()] });
        view.key('Enter');
        expect(view.rows()).toHaveLength(2);
        view.key('Escape');
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.labels()).toEqual(['dungeon.hud.menu.use', 'dungeon.hud.menu.give', 'dungeon.hud.menu.throw', 'dungeon.hud.menu.place', 'dungeon.hud.menu.quick']);
    });

    it('Backspace steps back to the item actions, cursor on Use', () => {
        const view = render('elixir', false, { leader: LEADER, allies: [ALLY()] });
        view.key('Enter');
        view.key('Backspace');
        expect(view.labels()).toEqual(['dungeon.hud.menu.use', 'dungeon.hud.menu.give', 'dungeon.hud.menu.throw', 'dungeon.hud.menu.place', 'dungeon.hud.menu.quick']);
        expect(view.rows()[0].matches('.selected, .active')).toBe(true);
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
        expect(view.rows()[1].getAttribute('aria-disabled')).not.toBe('true');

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

/**
 * "Restore which move?" — the Elixir's move picker (owner, 2026-09-22).
 *
 * An Elixir restores 10 PP to ONE move and used to choose that move itself:
 * `slots.find(s => s.currentPp < s.maxPp)`, the first depleted slot, whatever
 * the player was actually saving it for. The pick is the player's now, and it
 * happens in the MENU — before the action is submitted — so an item use stays
 * one committed action for turn order.
 *
 * What these lock, beyond "the picker opens": the chosen move rides the
 * action (`targetMove`), cancelling spends nothing, a full slot is announced
 * rather than removed, and a Max Elixir never grows the step because it has
 * nothing to choose.
 */
describe('ground menu — Restore which move? (single-move PP items)', () => {
    /** Two slots, one thirsty and one full: the smallest real choice. */
    const LEADER = () =>
        member({
            moves: ['Scratch', 'Ember'],
            moveSlots: [
                { name: 'Scratch', currentPp: 5, maxPp: 35 },
                { name: 'Ember', currentPp: 25, maxPp: 25 },
            ],
        });

    it('a solo leader is asked which move, and the pick rides the action', () => {
        const view = render('elixir', false, { leader: LEADER(), allies: [] });
        view.key('Enter');
        // Each slot as its move row (doc 85 §3): PP now/max, and a full
        // slot says so as its state word.
        expect(view.labels()).toEqual([
            'Scratch405/35',
            'Emberstory.bag.target.pp-full4025/25',
        ]);
        expect(view.rows()[0].matches('.selected, .active')).toBe(true);
        expect(view.submitAction).not.toHaveBeenCalled();

        view.key('Enter');
        // No targetId: nobody was picked, so this is still "the user eats it".
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'elixir', targetMove: 'Scratch',
        });
    });

    it('a Leppa Berry asks too — the question belongs to the EFFECT, not two ids', () => {
        const view = render('leppa_berry', false, { leader: LEADER(), allies: [] });
        view.key('Enter');
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'leppa_berry', targetMove: 'Scratch',
        });
    });

    // #6373 option B: the picker opens on the emptiest move (2/25 is a
    // smaller share than 5/35), not on row 0.
    it('opens on the emptiest move, so Enter tops up THAT one', () => {
        const view = render('elixir', false, {
            leader: member({
                moves: ['Scratch', 'Ember'],
                moveSlots: [
                    { name: 'Scratch', currentPp: 5, maxPp: 35 },
                    { name: 'Ember', currentPp: 2, maxPp: 25 },
                ],
            }),
        });
        view.key('Enter');
        expect(view.rows()[1].matches('.selected, .active')).toBe(true);
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'elixir', targetMove: 'Ember',
        });
    });

    it('arrowing picks the second move', () => {
        const view = render('elixir', false, {
            leader: member({
                moves: ['Scratch', 'Ember'],
                moveSlots: [
                    { name: 'Scratch', currentPp: 2, maxPp: 35 },
                    { name: 'Ember', currentPp: 5, maxPp: 25 },
                ],
            }),
        });
        view.key('Enter');
        expect(view.rows()[0].matches('.selected, .active')).toBe(true);
        view.key('ArrowDown');
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'elixir', targetMove: 'Ember',
        });
    });

    it('a full move is announced, not removed, and spends no turn', () => {
        const view = render('elixir', false, { leader: LEADER() });
        view.key('Enter');
        const full = view.rows()[1];
        expect(full.getAttribute('aria-disabled')).toBe('true');
        expect(full.getAttribute('aria-label')).toBe(
            'Ember, Fire, story.moveDetails.category.Special, dungeon.hud.moves.row.power_aria, ' +
                'dungeon.hud.move.pp_aria, story.bag.target.pp-full',
        );

        full.click();
        view.fixture.detectChanges();
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.addMessage).toHaveBeenCalledWith({
            key: 'story.bag.target.refused',
            params: { name: 'Ember', reason: { key: 'story.bag.target.pp-full' } },
        });
    });

    it('Escape steps back out of the picker without spending the Elixir', () => {
        const view = render('elixir', false, { leader: LEADER() });
        view.key('Enter');
        expect(view.rows()).toHaveLength(2);
        view.key('Escape');
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.labels()).toEqual(['dungeon.hud.menu.use', 'dungeon.hud.menu.give', 'dungeon.hud.menu.throw', 'dungeon.hud.menu.place', 'dungeon.hud.menu.quick']);
    });

    it('Backspace steps back to the item actions, cursor on Use', () => {
        const view = render('elixir', false, { leader: LEADER() });
        view.key('Enter');
        view.key('Backspace');
        expect(view.labels()).toEqual(['dungeon.hud.menu.use', 'dungeon.hud.menu.give', 'dungeon.hud.menu.throw', 'dungeon.hud.menu.place', 'dungeon.hud.menu.quick']);
        expect(view.rows()[0].matches('.selected, .active')).toBe(true);
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('a Max Elixir never asks — it reaches every slot', () => {
        const view = render('max_elixir', false, { leader: LEADER() });
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'max_elixir',
        });
    });

    it('picking the partner first asks about the PARTNER’s moves', () => {
        const thirsty = member({
            id: 'ally-1', speciesName: 'Bulbasaur', isPlayer: false,
            moves: ['Tackle', 'Vine Whip'],
            moveSlots: [
                { name: 'Tackle', currentPp: 35, maxPp: 35 },
                { name: 'Vine Whip', currentPp: 1, maxPp: 25 },
            ],
        });
        const view = render('elixir', false, { leader: LEADER(), allies: [thirsty] });
        view.key('Enter');
        // The partner's 1/25 is the emptiest move in the party: its row
        // has the cursor, and its picker opens on Vine Whip (option B).
        expect(view.rows()[1].matches('.selected, .active')).toBe(true);
        view.key('Enter');
        expect(view.labels()).toEqual([
            'Tacklestory.bag.target.pp-full4035/35',
            'Vine Whip451/25',
        ]);
        expect(view.rows()[1].matches('.selected, .active')).toBe(true);

        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'elixir', targetId: 'ally-1', targetMove: 'Vine Whip',
        });
    });

    it('a Pokémon with no move slots uses it as it always did', () => {
        const view = render('elixir', false, {
            leader: member({ moves: [], moveSlots: [] }),
        });
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'useItem', itemKey: 'elixir' });
    });

    it('the gamepad walks the move picker and A confirms', () => {
        const view = render('elixir', false, {
            leader: member({
                moves: ['Scratch', 'Ember'],
                moveSlots: [
                    { name: 'Scratch', currentPp: 2, maxPp: 35 },
                    { name: 'Ember', currentPp: 5, maxPp: 25 },
                ],
            }),
        });
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuConfirm' });
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuDown' });
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuConfirm' });
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'elixir', targetMove: 'Ember',
        });
    });
});

/**
 * The SAME picker, other list: a reviving item aimed at a fallen teammate
 * (doc 10 §5, merged into the target picker 2026-09-22).
 *
 * #245 shipped this as its own `revive-target` menu state; it is one
 * `use-target` now, so what these assert is that folding cost the revive
 * flow nothing — the rows, the `targetPeerId` action, the no-range hint and
 * the "nobody is down" passthrough all still behave — and that the one thing
 * that genuinely differs between the two lists (which field the action
 * carries) still differs.
 */
describe('ground menu — Use on… (a fallen teammate)', () => {
    const LEADER = member();
    const BODY: Body = { peerId: 'peer-7', name: 'Totodile', x: 4, y: 9 };

    it('a Reviver Seed with nobody down uses as it always did', () => {
        const view = render('reviver_seed', false, { leader: LEADER, downed: [] });
        view.key('Enter');
        // No picker, no targetId: the engine prints the passive-seed line.
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'reviver_seed',
        });
    });

    it('lists the bodies the host has down, with where they fell', () => {
        const view = render('reviver_seed', false, { leader: LEADER, downed: [BODY] });
        view.key('Enter');
        expect(view.labels()).toEqual(['💀 Totodilestory.party.revive.where']);
        expect(view.rows()[0].matches('.selected, .active')).toBe(true);
        // The revive list keeps its info line, so there is no item box to point at
        expect(view.rows()[0].hasAttribute('aria-describedby')).toBe(false);
    });

    it('asks even with one body — spending it on somebody else is a choice', () => {
        // The party-member list skips a one-row picker; this one must not,
        // because the seed's default meaning is "keep it for my own KO".
        const view = render('max_reviver_seed', false, { leader: LEADER, downed: [BODY] });
        view.key('Enter');
        expect(view.rows()).toHaveLength(1);
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('confirming a body rides targetPeerId, never targetId', () => {
        const view = render('reviver_seed', false, { leader: LEADER, downed: [BODY] });
        view.key('Enter');
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'reviver_seed', targetPeerId: 'peer-7',
        });
        expect(view.submitAction.mock.calls[0][0]).not.toHaveProperty('targetId');
    });

    it('a body row is never greyed out — distance informs, it does not gate', () => {
        const far: Body = { peerId: 'peer-8', name: 'Chikorita', x: 40, y: 40 };
        const view = render('reviver_seed', false, { leader: LEADER, downed: [BODY, far] });
        view.key('Enter');
        for (const row of view.rows()) {
            expect(row.getAttribute('aria-disabled')).not.toBe('true');
        }
        // …and the skull stays out of what a reader hears; the fact says it.
        expect(view.rows()[0].getAttribute('aria-label')).toBe(
            'Totodile, story.party.revive.where',
        );
    });

    it('arrowing picks the second body', () => {
        const other: Body = { peerId: 'peer-8', name: 'Chikorita', x: 6, y: 1 };
        const view = render('reviver_seed', false, { leader: LEADER, downed: [BODY, other] });
        view.key('Enter');
        view.key('ArrowDown');
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'reviver_seed', targetPeerId: 'peer-8',
        });
    });

    it('Escape steps back out of the body list without spending the seed', () => {
        const view = render('reviver_seed', false, { leader: LEADER, downed: [BODY] });
        view.key('Enter');
        view.key('Escape');
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.labels()).toEqual(['dungeon.hud.menu.use', 'dungeon.hud.menu.give', 'dungeon.hud.menu.throw', 'dungeon.hud.menu.place', 'dungeon.hud.menu.quick']);
    });

    it('the gamepad walks the body list and A confirms', () => {
        const view = render('reviver_seed', false, { leader: LEADER, downed: [BODY] });
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuConfirm' });
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuConfirm' });
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'reviver_seed', targetPeerId: 'peer-7',
        });
    });
});


describe('tutorial-only ground menu skip', () => {
    it('adds one terminal row only while eligible and requests through the shared owner', () => {
        const eligible = signal(true), request = vi.fn(async () => undefined);
        const view = render('oran-berry', false, {}, undefined, { eligible, busy: () => false, visible: eligible, request });
        view.key('Escape'); view.key('Escape');
        view.click('story.tutorial.skip.label');
        expect(request).toHaveBeenCalledOnce();
    });
});
