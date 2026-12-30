import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import type { DungeonEntitySnapshot } from '../../lib/turn-system/entity-types';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { NATURAL_REGEN } from '../../lib/turn-system/natural-regen';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { StatusPanelDialogComponent } from '../dialog/status-panel-dialog/status-panel-dialog.component';
import { PartyStatusDialogComponent } from '../../../multiplayer/ui/dialog/party-status-dialog/party-status-dialog.component';
import { enNode } from '../../../../../testing/en-pack';
import { AppEvents, EventBus } from '../../../../shared/events';
import type { ConfirmData } from '../../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * The ground menu's Team page, as far as the order goes (doc 30 §1.5):
 * Team → member → Tactics is a real single-select listbox, and choosing a
 * row WRITES THE STORE — the store the engine hands the ally AI
 * (`ally-tactics.spec.ts` pins that read and the walk that follows).
 *
 * This was the menu half of `e2e/tests/ally-tactics.spec.ts`. It runs over
 * the REAL `DungeonTurnStore` rather than a stand-in, because the round trip
 * is the thing: the row the listbox marks selected is read back out of the
 * same store the click wrote. Names come from the real en pack, so the
 * queries are the accessible names a player's screen reader hears.
 */

const translations = {
    instant(key: string, params?: Record<string, unknown>) {
        const value = enNode(key);
        if (typeof value !== 'string') return key;
        return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
    },
};

function snapshot(
    id: string,
    species: string,
    pos: { x: number; y: number },
    flags: { isPlayer?: boolean; isAlly?: boolean; moves?: string[]; pp?: [number, number][] } = {},
): DungeonEntitySnapshot {
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: pos,
        direction: 'down',
        stats: createEntityStats(species, 5),
        moves: flags.moves ?? ['Tackle'],
        ...(flags.pp
            ? {
                  moveSlots: (flags.moves ?? ['Tackle']).map((name, i) => ({
                      name,
                      currentPp: flags.pp![i][0],
                      maxPp: flags.pp![i][1],
                  })),
              }
            : {}),
        isPlayer: flags.isPlayer ?? false,
        isAlly: flags.isAlly ?? false,
    };
}

const PARTNER = 'roster-partner';

function render(
    opts: {
        peers?: { peerId: string; name: string; species: string }[];
        allyMoves?: string[];
        /** [current, max] per ally move; left out, the ally sends no move slots. */
        allyPp?: [number, number][];
        allyId?: string;
        /** The ally is the player's own, off the roster (`EnemyEntity.isRosterMember`). */
        own?: boolean;
        /** What the ally holds. */
        holds?: string;
        /** What `canSendHome` asks of the run. */
        run?: Partial<Record<'isPit' | 'isSeeded' | 'isDojo' | 'isTutorial', () => boolean>>;
        /** What the player answers a yes/no question. */
        answer?: boolean;
    } = {},
) {
    const pad = new Subject<{ type: string; action: string }>();
    const dialogs = { hasOpenDialogs: () => false, handledPadPress: () => false, open: vi.fn(), confirm: vi.fn(async (_data: ConfirmData) => opts.answer === true) };
    const session = {
        isActive: signal((opts.peers?.length ?? 0) > 0),
        peers: signal(opts.peers ?? []),
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction: vi.fn(), cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: dialogs },
            { provide: PARTY_ROSTER, useValue: session },
            { provide: DungeonRunService, useValue: { isActive: () => false, naturalRegenRule: () => NATURAL_REGEN, isPit: () => false, isDojo: () => false, floorBoosts: () => ({}), ...opts.run } },
            { provide: TranslationService, useValue: translations },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.syncEntities([
        snapshot('player', 'Squirtle', { x: 5, y: 5 }, { isPlayer: true }),
        {
            ...snapshot(opts.allyId ?? PARTNER, 'Charmander', { x: 6, y: 5 }, {
                isAlly: true,
                moves: opts.allyMoves,
                pp: opts.allyPp,
            }),
            ...(opts.own ? { isRosterMember: true } : {}),
            ...(opts.holds ? { heldItem: opts.holds } : {}),
        },
    ]);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = () => fixture.nativeElement as HTMLElement;
    const key = (k: string) => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
        fixture.detectChanges();
    };
    const press = (action: string) => {
        pad.next({ type: 'down', action });
        fixture.detectChanges();
    };
    const click = (label: string) => {
        const button = [...host().querySelectorAll('button')].find(b =>
            b.textContent?.trim().startsWith(label),
        );
        expect(button, label).toBeDefined();
        button!.click();
        fixture.detectChanges();
    };
    /** The Tactics page's listbox (every list page is one; this is named for the ally). */
    const listbox = () => host().querySelector<HTMLElement>('[role="listbox"][aria-label^="Tactics"]');
    const option = (name: RegExp) =>
        [...host().querySelectorAll<HTMLElement>('[role="option"]')].find(o =>
            name.test(o.textContent ?? ''),
        );
    const rowLabels = () =>
        [...host().querySelectorAll<HTMLElement>('.menu-item, .lib-game-menu-item')].map(b =>
            (b.querySelector('app-move-row .name') ?? b.querySelector('.item-name') ?? b).textContent?.trim(),
        );
    return { store, fixture, host, key, press, click, listbox, option, rowLabels, dialogs };
}

describe('ground menu — Team rows after the leader joined the list (#3111)', () => {
    it('lists the leader first, then the ally', () => {
        const view = render();
        view.key('Escape');
        view.click('Team');
        expect(view.rowLabels()).toEqual(['Squirtle (you)', 'Charmander', 'New recruits']);
    });

    it('an ally has Status, Tactics, Moves and Switch (then Take); the leader Status and Take', () => {
        const view = render();
        view.key('Escape');
        view.click('Team');
        view.click('Charmander');
        expect(view.rowLabels()).toEqual(['Status', 'Tactics', 'Moves', 'Switch to Charmander', 'Take a held item']);

        view.key('Backspace');
        view.click('Squirtle (you)');
        expect(view.rowLabels()).toEqual(['Status', 'Take a held item']);
    });

    it('Enter on the fourth row is still Switch for an ally', () => {
        const view = render();
        const emit = vi.spyOn(EventBus, 'emit');
        view.key('Escape');
        view.click('Team');
        view.click('Charmander');
        view.key('ArrowDown');
        view.key('ArrowDown');
        view.key('ArrowDown');
        view.key('Enter');
        // Either the swap was asked for, or refused with its reason logged:
        // both prove row 3 is Switch, never Take.
        const asked = emit.mock.calls.some(([event]) => event === AppEvents.SWITCH_DUNGEON_LEADER);
        const refused = view.store
            .messages()
            .some(m => m.key.startsWith('story.party.switch.refuse.'));
        expect(asked || refused).toBe(true);
        expect(view.store.messages().some(m => m.key.startsWith('dungeon.log.item.take'))).toBe(
            false,
        );
        emit.mockRestore();
    });
});

describe('ground menu — Team → Send home (owner, 2026-12-29)', () => {
    const toMember = (opts: Parameters<typeof render>[0]) => {
        const view = render({ own: true, ...opts });
        view.store.setPhase('player');
        view.fixture.detectChanges();
        view.key('Escape');
        view.click('Team');
        view.click('Charmander');
        return view;
    };
    const sent = (emit: { mock: { calls: unknown[][] } }) => emit.mock.calls.filter(([event]) => event === AppEvents.SEND_MEMBER_HOME);
    afterEach(() => vi.restoreAllMocks());

    it('is the last row of a member of your own, and not a row of the leader', () => {
        const view = toMember({});
        expect(view.rowLabels().at(-1)).toBe('Send home');
        view.key('Backspace');
        view.click('Squirtle (you)');
        expect(view.rowLabels()).not.toContain('Send home');
    });

    it.each([
        ['a story guest or a client', { own: false }],
        ['the Pit', { run: { isPit: () => true } }],
        ['the Daily and the Weekly', { run: { isSeeded: () => true } }],
        ['a dojo bout', { run: { isDojo: () => true } }],
        ['the tutorial', { run: { isTutorial: () => true } }],
    ])('is not offered for %s', (_where, opts) => {
        expect(toMember(opts).rowLabels()).not.toContain('Send home');
    });

    it('asks once, opened on the answer that keeps it, and names what it takes along', async () => {
        const emit = vi.spyOn(EventBus, 'emit');
        const view = toMember({ holds: 'zinc_band', answer: true });
        // By keyboard: the last row, chosen with Enter
        for (let i = 0; i < 5; i++) view.key('ArrowDown');
        view.key('Enter');
        await view.fixture.whenStable();
        expect(view.dialogs.confirm).toHaveBeenCalledOnce();
        expect(view.dialogs.confirm.mock.calls[0][0]).toMatchObject({
            title: 'Send Charmander home?', confirmLabel: 'Send home', cancelLabel: 'Keep on the team', defaultTo: 'cancel',
            note: expect.stringContaining('Zinc Band'),
        });
        expect(sent(emit)).toEqual([[AppEvents.SEND_MEMBER_HOME, { allyId: PARTNER }]]);
    });

    it('a no sends nobody', async () => {
        const emit = vi.spyOn(EventBus, 'emit');
        const view = toMember({ answer: false });
        view.click('Send home');
        await view.fixture.whenStable();
        expect(view.dialogs.confirm).toHaveBeenCalledOnce();
        expect(sent(emit)).toEqual([]);
    });

    it('off your turn the row says so, in words, and asks nothing', () => {
        const view = toMember({});
        view.store.setPhase('enemy');
        view.fixture.detectChanges();
        const row = view.option(/Send home/)!;
        expect(row.getAttribute('aria-disabled')).toBe('true');
        row.click();
        expect(view.dialogs.confirm).not.toHaveBeenCalled();
        expect(view.store.messages().at(-1)?.key).toBe('story.party.switch.refuse.not-your-turn');
    });
});

describe('ground menu — Team → New recruits (owner, 2026-12-30)', () => {
    const toTeam = (opts: Parameters<typeof render>[0] = {}) => {
        const view = render(opts);
        view.key('Escape');
        view.click('Team');
        return { ...view, row: () => view.option(/^\s*New recruits/), settings: TestBed.inject(UiSettingsService) };
    };

    it('stands after the members, On at first, and says so in its name', () => {
        const view = toTeam();
        expect(view.rowLabels()).toEqual(['Squirtle (you)', 'Charmander', 'New recruits']);
        expect(view.row()!.getAttribute('aria-label')).toBe('New recruits, On');
    });

    it('a click turns it off and stays on the page, which says who still asks', () => {
        const view = toTeam();
        view.click('New recruits');
        expect(view.settings.wildRecruits()).toBe(false);
        expect(view.row()!.getAttribute('aria-label')).toBe('New recruits, Off');
        view.key('ArrowDown');
        view.key('ArrowDown');
        expect(view.host().querySelector('.menu-info')!.textContent).toContain('Shiny Pokémon and bosses still do');
    });

    it.each(['Enter', ' '])('the keyboard flips it (%j)', key => {
        const view = toTeam();
        view.key('ArrowDown');
        view.key('ArrowDown');
        pressActivationKey(view.row()!, key as 'Enter' | ' ');
        view.fixture.detectChanges();
        expect(view.settings.wildRecruits()).toBe(false);
    });

    it('the pad flips it', () => {
        const view = toTeam();
        view.press('dungeonGroundMenuDown');
        view.press('dungeonGroundMenuDown');
        view.press('dungeonGroundMenuConfirm');
        expect(view.settings.wildRecruits()).toBe(false);
    });

    it('in a party Connection still follows it, with its own hint', () => {
        const view = toTeam({ peers: [{ peerId: 'p1', name: 'Friend', species: 'Eevee' }] });
        expect(view.rowLabels().slice(-2)).toEqual(['New recruits', 'Connection']);
        for (let i = 1; i < view.rowLabels().length; i++) view.key('ArrowDown');
        expect(view.host().querySelector('.menu-info')!.textContent).toContain(enNode('dungeon.hud.party.connection_hint'));
    });

    it.each([
        ['the Pit', { isPit: () => true }],
        ['the Daily and the Weekly', { isSeeded: () => true }],
        ['a dojo bout', { isDojo: () => true }],
        ['the tutorial', { isTutorial: () => true }],
    ])('is not shown in %s, where no plain wild joins', (_where, run) => {
        expect(toTeam({ run }).row()).toBeUndefined();
    });
});

describe('ground menu — Team → Tactics writes the order the AI reads', () => {
    it('"Wait there!" chosen in the listbox is the order the store now holds', async () => {
        const view = render();
        // Nothing ordered yet: the default is what the store hands the AI.
        expect(view.store.allyTacticFor(PARTNER)).toBe('together');

        view.key('Escape');
        view.click('Team');
        view.click('Charmander');
        view.click('Tactics');
        await view.fixture.whenStable();

        // A real single-select listbox, named for the ally it orders.
        const list = view.listbox();
        expect(list).not.toBeNull();
        expect(list!.getAttribute('aria-label')).toBe('Tactics for Charmander');
        // The cursor opens on the order the ally is already under.
        expect(view.option(/let's go together/i)!.getAttribute('aria-selected')).toBe('true');

        // What a pointer click delivers: the ngListbox pattern moves its
        // cursor on `pointerdown` (jsdom has no PointerEvent, and the pattern
        // only reads `button` and the modifiers), then the click chooses.
        const waitThere = view.option(/wait there/i)!;
        waitThere.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        waitThere.click();
        view.fixture.detectChanges();
        await view.fixture.whenStable();

        expect(waitThere.getAttribute('aria-selected')).toBe('true');
        expect(view.option(/let's go together/i)!.getAttribute('aria-selected')).toBe('false');
        expect(view.store.allyTacticFor(PARTNER)).toBe('wait-there');

        // Escape leaves the page with the order standing.
        view.key('Escape');
        expect(view.listbox()).toBeNull();
        expect(view.rowLabels()).toEqual(['Status', 'Tactics', 'Moves', 'Switch to Charmander', 'Take a held item']);
        expect(view.store.allyTacticFor(PARTNER)).toBe('wait-there');
    });
});

describe('ground menu — Status lives in Team, for every member (owner 2026-11-03)', () => {
    it('Status on an ally opens the Status panel on THAT ally', () => {
        const view = render();
        view.store.setExclusiveTeam({
            set: [{ item: 'fiery_heart' }],
            members: [{ id: PARTNER, species: 'Charmander', rosterId: null }],
        });
        view.key('Escape');
        view.click('Team');
        view.click('Charmander');
        view.click('Status');
        expect(view.dialogs.open).toHaveBeenCalledOnce();
        const [component, config] = view.dialogs.open.mock.calls[0];
        expect(component).toBe(StatusPanelDialogComponent);
        expect((config as { data: { subject: { id: string } } }).data.subject.id).toBe(PARTNER);
        // With the bag's items that help it, and not somebody else.
        expect((config as { data: { bagItems: unknown } }).data.bagItems).toEqual([{ itemId: 'fiery_heart' }]);
    });

    it('Status on the leader opens the panel on the leader', () => {
        const view = render();
        view.key('Escape');
        view.click('Team');
        view.click('Squirtle (you)');
        view.click('Status');
        const [, config] = view.dialogs.open.mock.calls[0];
        expect((config as { data: { subject: { id: string } } }).data.subject.id).toBe('player');
        // What a storm does to healing is the run's to say (the Pit's differs)
        expect((config as { data: { regen: unknown } }).data.regen).toBe(NATURAL_REGEN);
    });

    it('lists online teammates after the team; their one row is Status, the co-op screen', () => {
        const view = render({ peers: [{ peerId: 'p1', name: 'Mira', species: 'Eevee' }] });
        view.key('Escape');
        view.click('Team');
        expect(view.rowLabels()).toEqual(['Squirtle (you)', 'Charmander', 'Mira (Eevee)', 'New recruits', 'Connection']);
        view.click('Mira (Eevee)');
        expect(view.rowLabels()).toEqual(['Status']);
        view.click('Status');
        expect(view.dialogs.open).toHaveBeenCalledOnce();
        expect(view.dialogs.open.mock.calls[0][0]).toBe(PartyStatusDialogComponent);
    });
});

/**
 * Co-op folded into Team (owner 2026-12-17, #6942): the top page has no
 * Co-op row, and the Team page ends on Connection, the party status screen,
 * only while a co-op party is up. The pad and keyboard halves are in
 * `dungeon-ground-menu-focus.spec.ts`.
 */
describe('ground menu — Team ends on Connection in a co-op party', () => {
    const MIRA = { peerId: 'p1', name: 'Mira', species: 'Eevee' };

    it('the top page lists no Co-op row, in a party or not', () => {
        for (const peers of [[], [MIRA]]) {
            const view = render({ peers });
            view.key('Escape');
            expect(view.rowLabels()).not.toContain('Co-op');
            expect(view.rowLabels()).not.toContain('Connection');
            expect(view.rowLabels()).toContain('Team');
        }
    });

    it('solo, the Team page has no Connection row', () => {
        const view = render();
        view.key('Escape');
        view.click('Team');
        expect(view.host().querySelector('[role="listbox"]')?.getAttribute('aria-label')).toBe('Team');
        expect(view.rowLabels()).toEqual(['Squirtle (you)', 'Charmander', 'New recruits']);
    });

    it('a click on Connection closes the menu and opens the party status screen', () => {
        const view = render({ peers: [MIRA] });
        view.key('Escape');
        view.click('Team');
        expect(view.rowLabels().at(-1)).toBe('Connection');
        view.click('Connection');
        expect(view.dialogs.open).toHaveBeenCalledOnce();
        expect(view.dialogs.open.mock.calls[0][0]).toBe(PartyStatusDialogComponent);
        expect(view.store.groundMenuOpen()).toBe(false);
    });
});

/**
 * Team → partner → Moves (owner 2026-12-03): each move the partner knows is
 * a row with On / Off, and choosing one WRITES THE STORE the engine's move
 * gate reads (`ally-move-switch.spec.ts` pins the AI half). Pressed with
 * Enter, clicked, and with the pad's A through the same row action.
 */
describe('ground menu — Team → Moves switches a partner move off and on', () => {
    const MOVES = ['Ember', 'Scratch', 'Growl'];
    const PP: [number, number][] = [
        [22, 25],
        [35, 35],
        [40, 40],
    ];
    const openMoves = (view: ReturnType<typeof render>) => {
        view.key('Escape');
        view.click('Team');
        view.click('Charmander');
        view.click('Moves');
    };
    const movesList = (view: ReturnType<typeof render>) =>
        view.host().querySelector<HTMLElement>('[role="listbox"][aria-label^="Moves"]');

    it('lists every move, all On, in a listbox named for the partner, with the hint', async () => {
        const view = render({ allyMoves: MOVES, allyPp: PP });
        openMoves(view);
        await view.fixture.whenStable();

        expect(movesList(view)!.getAttribute('aria-label')).toBe('Moves Charmander may use');
        // The Link / Reorder rows under them are dungeon-ground-menu-partner-links.spec's.
        expect(view.rowLabels().slice(0, MOVES.length)).toEqual(MOVES);
        // The state is in WORDS, in the row's accessible name too.
        expect(view.option(/Ember/)!.getAttribute('aria-label')).toBe('Ember, Fire, Special, power 40, 22 of 25 PP, On');
        expect(view.host().querySelector('.menu-info')!.textContent).toContain(
            'Charmander never uses a move you switch off',
        );
    });

    it('Enter flips the cursor row Off, a click flips it back On, and the log says so', async () => {
        const view = render({ allyMoves: MOVES, allyPp: PP });
        openMoves(view);
        await view.fixture.whenStable();

        view.key('Enter');
        expect(view.store.isAllyMoveOff(PARTNER, 'Ember')).toBe(true);
        expect(view.store.allyMovesOffFor(PARTNER)).toEqual(['Ember']);
        expect(view.option(/Ember/)!.getAttribute('aria-label')).toBe('Ember, Fire, Special, power 40, 22 of 25 PP, Off');
        // Off in words, in the alert color as the second signal.
        expect(view.option(/Ember/)!.querySelector('.move-row .state.alert')!.textContent!.trim()).toBe('Off');
        expect(view.store.messages().at(-1)?.key).toBe('story.party.moves.set_off');

        // The page stays open, so several can be switched in one visit.
        view.key('ArrowDown');
        view.key('Enter');
        expect(view.store.allyMovesOffFor(PARTNER)).toEqual(['Ember', 'Scratch']);

        const ember = view.option(/Ember/)!;
        ember.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        ember.click();
        view.fixture.detectChanges();
        expect(view.store.isAllyMoveOff(PARTNER, 'Ember')).toBe(false);
        expect(view.store.allyMovesOffFor(PARTNER)).toEqual(['Scratch']);
        expect(view.store.messages().at(-1)?.key).toBe('story.party.moves.set_on');

        // Back leaves with the switches standing.
        view.key('Escape');
        expect(movesList(view)).toBeNull();
        expect(view.store.allyMovesOffFor(PARTNER)).toEqual(['Scratch']);
    });

    it('shows each move PP before its state, as on the Reorder page (#6037)', async () => {
        const view = render({ allyMoves: MOVES, allyPp: PP });
        openMoves(view);
        await view.fixture.whenStable();

        const pp = MOVES.map(m => view.option(new RegExp(m))!.querySelector('.move-row .pp')!.textContent!.trim());
        expect(pp).toEqual(['22/25', '35/35', '40/40']);
        const states = MOVES.map(m => view.option(new RegExp(m))!.querySelector('.move-row .state')!.textContent!.trim());
        expect(states).toEqual(['On', 'On', 'On']);
        expect(view.option(/Scratch/)!.getAttribute('aria-label')).toBe('Scratch, Normal, Physical, power 40, 35 of 35 PP, On');
        expect(view.option(/Ember/)!.querySelector('.move-row .pp.empty')).toBeNull();
        expect(view.option(/Ember/)!.querySelector('.move-row .state.alert')).toBeNull();
    });

    it('marks a dry move empty while it is still On, and still lets it be switched', async () => {
        const view = render({
            allyMoves: MOVES,
            allyPp: [
                [0, 25],
                [35, 35],
                [40, 40],
            ],
        });
        openMoves(view);
        await view.fixture.whenStable();

        const ember = view.option(/Ember/)!;
        expect(ember.querySelector('.move-row .pp.empty')!.textContent!.trim()).toBe('0/25');
        expect(ember.querySelector('.move-row .state')!.textContent!.trim()).toBe('On');
        expect(ember.getAttribute('aria-label')).toBe('Ember, Fire, Special, power 40, 0 of 25 PP, On');
        expect(view.option(/Scratch/)!.querySelector('.move-row .pp.empty')).toBeNull();

        // Never refused: Enter switches the dry move Off.
        view.key('Enter');
        expect(view.store.isAllyMoveOff(PARTNER, 'Ember')).toBe(true);
        expect(view.option(/Ember/)!.querySelector('.move-row .pp.empty')!.textContent!.trim()).toBe('0/25');
        expect(view.option(/Ember/)!.querySelector('.move-row .state.alert')!.textContent!.trim()).toBe('Off');
    });

    it('shows the word alone when the partner sends no PP for its moves', async () => {
        const view = render({ allyMoves: MOVES });
        openMoves(view);
        await view.fixture.whenStable();

        expect(view.option(/Ember/)!.querySelector('.move-row .pp')!.textContent!.trim()).toBe('');
        expect(view.option(/Ember/)!.querySelector('.move-row .state')!.textContent!.trim()).toBe('On');
        expect(view.option(/Ember/)!.getAttribute('aria-label')).toBe('Ember, Fire, Special, power 40, On');
    });

    it('an escort takes no switches: no Moves row', () => {
        const view = render({ allyMoves: MOVES, allyId: 'escort-1' });
        view.key('Escape');
        view.click('Team');
        view.click('Charmander');
        expect(view.rowLabels()).not.toContain('Moves');
    });
});

/**
 * A row of the party panel (owner 2026-12-06): the overlay hands its id to
 * `openMemberFromHud`, which opens THAT member's page of Team, the same
 * rows Menu → Team → member shows. Back closes to the floor, as a quick
 * slot's list does, and hands focus back to the row it came from.
 */
describe('ground menu — a party-panel row opens its member’s page', () => {
    const open = (view: ReturnType<typeof render>, id: string, returnFocus?: () => void) => {
        view.fixture.componentInstance.openMemberFromHud(id, { returnFocus });
        view.fixture.detectChanges();
    };

    it('an ally’s row opens straight on their page; Back closes the menu and returns focus', () => {
        const view = render();
        const returnFocus = vi.fn();
        open(view, PARTNER, returnFocus);
        expect(view.rowLabels()).toEqual(['Status', 'Tactics', 'Moves', 'Switch to Charmander', 'Take a held item']);
        expect(view.store.groundMenuOpen()).toBe(true);

        view.key('Backspace');
        expect(view.store.groundMenuOpen()).toBe(false);
        expect(view.rowLabels()).toEqual([]);
        expect(returnFocus).toHaveBeenCalledOnce();
    });

    it('Tactics from there backs out to the member’s page, not to the floor', async () => {
        const view = render();
        open(view, PARTNER);
        view.click('Tactics');
        await view.fixture.whenStable();
        expect(view.listbox()).not.toBeNull();
        view.key('Escape');
        expect(view.rowLabels()).toEqual(['Status', 'Tactics', 'Moves', 'Switch to Charmander', 'Take a held item']);
    });

    it('the leader’s row opens Status and Take; Status opens the panel on the leader', () => {
        const view = render();
        open(view, 'player');
        expect(view.rowLabels()).toEqual(['Status', 'Take a held item']);
        view.click('Status');
        const [component, config] = view.dialogs.open.mock.calls[0];
        expect(component).toBe(StatusPanelDialogComponent);
        expect((config as { data: { subject: { id: string } } }).data.subject.id).toBe('player');
    });

    it('an online teammate’s row opens their Status page', () => {
        const view = render({ peers: [{ peerId: 'p1', name: 'Mira', species: 'Eevee' }] });
        open(view, 'peer:p1');
        expect(view.rowLabels()).toEqual(['Status']);
        view.click('Status');
        expect(view.dialogs.open.mock.calls[0][0]).toBe(PartyStatusDialogComponent);
    });

    it('a member the menu does not list opens nothing', () => {
        const view = render();
        open(view, 'gone');
        expect(view.store.groundMenuOpen()).toBe(false);
        open(view, 'peer:nobody');
        expect(view.store.groundMenuOpen()).toBe(false);
    });

    it('with the menu already open on another page, the row replaces it, and Back still closes', () => {
        const view = render();
        view.key('Escape');
        view.click('Team');
        open(view, PARTNER);
        expect(view.rowLabels()).toEqual(['Status', 'Tactics', 'Moves', 'Switch to Charmander', 'Take a held item']);
        view.key('Backspace');
        expect(view.store.groundMenuOpen()).toBe(false);
    });
});
