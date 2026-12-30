import { onTestFinished } from 'vitest';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeElementsVisible } from '../../../../testing/fakes/offset-parent';
import { enTranslation } from '../../../../testing/fakes/translation';
import { HELD_CONFIRMS } from '../../../../testing/held-confirm';
import { ColosseumHudStore, type ColosseumHudActions } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { COLOSSEUM_ARMY_RUN_KEY, readArmyReceipt, writeArmyReceipt, type ArmyReceipt } from '../lib/colosseum-army-receipt';
import { purseCeiling, stallPrice } from '../lib/colosseum-army-run';
import { bankFileName } from '../lib/colosseum-bank';
import { stackPrice } from '../lib/colosseum-consumables';
import { colosseumSimVersion } from '../lib/colosseum-fingerprint';
import { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import { HANDBOOK } from '../../../core/services/handbook/handbook';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * The HUD on the v2.1 run (doc 64 v2), against the real run service over
 * the shipped bank: the start panel names the entry fee (and holds the door
 * shut on a player who cannot pay it), the army picker offers the starters
 * (1 of 3, each card's species, types, level and moves, the first opponent
 * beside them) and is walked by the arrow keys and the pad, the next bout's
 * panel scouts both sides and offers To the sand, and Cash out once the
 * purse holds something (it asks first; a no changes nothing), and after a
 * bout the army picker takes the new Pokémon (and hides the column), with no
 * skip. The Daily Card beside the normal start (§16) goes the same way, and
 * leaves the first focus where it was. The scene's part (the
 * sand, the placement) is stubbed: `toSand` only records.
 */

const EN = JSON.parse(
    readFileSync(
        ['public/i18n', 'apps/pmd-online/public/i18n'].map(base => join(process.cwd(), base, 'en.json')).find(existsSync)!,
        'utf8',
    ),
) as Record<string, unknown>;

const portraits = {
    getManifest: vi.fn(async () => null),
    preloadTraits: vi.fn(async () => undefined),
    buildImageUrl: vi.fn((id: string) => `blob:portrait-${id}`),
};

interface Mounted {
    fixture: ComponentFixture<ColosseumHudComponent>;
    /** The pad's button events, as `LibGamepadService` emits them. */
    pad: Subject<{ type: 'down' | 'up'; action: string }>;
    root: HTMLElement;
    run: ColosseumRunService;
    store: ColosseumHudStore;
    sand: number[];
    settle: () => Promise<void>;
}

let profile: PmdProfile;

const FEE = BALANCE.colosseum.entryFee;

async function mount(money = 777, keep = false, extra: unknown[] = []): Promise<Mounted> {
    const bank = readFileSync(join(process.cwd(), 'public/colosseum', bankFileName(colosseumSimVersion())), 'utf8');
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(bank, { status: 200 })));
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
        if (array instanceof Int32Array) array.fill(20261029);
        return array;
    });
    // `keep`: a reload, a new HUD and service over the same save.
    if (!keep) profile = { money, settings: {} } as unknown as PmdProfile;
    const pad = new Subject<{ type: 'down' | 'up'; action: string }>();
    TestBed.configureTestingModule({
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly() } },
            { provide: PortraitLoaderService, useValue: portraits },
            {
                provide: LibGamepadService,
                useValue: { registerAction: () => undefined, unregisterAction: () => undefined, buttonEvents: () => pad.asObservable() },
            },
            {
                provide: SaveService,
                useValue: {
                    mutateProfile: (fn: (p: PmdProfile) => { patch: Partial<PmdProfile>; result: unknown }) => {
                        const out = fn(profile);
                        profile = { ...profile, ...out.patch };
                        return Promise.resolve(out.result);
                    },
                },
            },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: ServerClock, useValue: { gameDay: () => '2026-10-29' } },
            ...(extra as never[]),
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN);
    translate.use('en');
    const run = TestBed.inject(ColosseumRunService);
    await run.enter();
    const store = TestBed.inject(ColosseumHudStore);
    const sand: number[] = [];
    store.bind({
        start: () => run.start(),
        startDaily: () => run.startDaily(),
        starter: index => run.chooseStarter(index),
        recruit: choice => run.recruit(choice),
        spoils: (pick, replace) => run.spoils(pick, replace),
        buyStall: (pick, replace) => run.buyStall(pick, replace),
        buyStallStack: (pick, replace) => run.buyStallStack(pick, replace),
        leaveStall: () => run.leaveStall(),
        toSand: async () => {
            sand.push(run.receipt()!.run.bout);
            return false;
        },
        cashOut: () => run.cashOut(),
    } as Partial<ColosseumHudActions> as ColosseumHudActions);
    store.setStage('ready');
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();
    const settle = async () => {
        for (let i = 0; i < 4; i++) {
            await fixture.whenStable();
            fixture.detectChanges();
        }
    };
    return { fixture, pad, root: fixture.nativeElement as HTMLElement, run, store, sand, settle };
}

const q = <T extends HTMLElement = HTMLElement>(root: HTMLElement, id: string) => root.querySelector<T>(`[data-testid="${id}"]`);
const panelPhase = (root: HTMLElement) => q(root, 'colosseum-panel')?.getAttribute('data-phase') ?? null;

/** Start a run from the start panel (it then waits on the starter pick). */
async function enter(m: Mounted): Promise<void> {
    // On a phone held upright it is in a sheet, outside the HUD.
    q<HTMLButtonElement>(document.body, 'colosseum-start')!.click();
    await m.settle();
}

/** Pick starter offer `index` on the picker and confirm it. */
async function pickStarter(m: Mounted, index = 0): Promise<void> {
    q<HTMLButtonElement>(m.root, `army-picker-offer-o${index}`)!.click();
    m.fixture.detectChanges();
    q<HTMLButtonElement>(m.root, 'army-picker-confirm')!.click();
    await m.settle();
}

/** Start a run and take its first starter: on to bout 1's panel. */
async function start(m: Mounted): Promise<void> {
    await enter(m);
    await pickStarter(m);
}

const active = () => document.activeElement as HTMLElement | null;
const onConfirm = () => active()?.getAttribute('data-testid') === 'army-picker-confirm';
/** Past the moment in which a fresh Confirm answers no key or button (`BALANCE.confirmGraceMs`). */
const afterGrace = () => vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000);
/** A key pressed where the browser sends it: on the focused element. */
const press = (key: string) => (active() ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

/** Walk focus with `step` until `done`, at most `max` steps; the steps it took. */
async function walkTo(m: Mounted, step: () => void, done: () => boolean, max = 40): Promise<number> {
    for (let n = 0; n < max; n++) {
        if (done()) return n;
        step();
        await m.settle();
    }
    throw new Error(`not reached in ${max} steps; focus on ${active()?.outerHTML.slice(0, 120)}`);
}

/** Play the next bout off-screen: seal and settle on the service's own replay. */
async function fightOffScreen(m: Mounted): Promise<void> {
    expect(await m.run.startBout()).toBe(true);
    expect(await m.run.settle(m.run.receipt()!.boutRecord!.seed)).toBe(true);
    await m.settle();
}

/** Win the next bout, whatever the sim says of it, and take every pick up to the next bout's panel. */
async function winBout(m: Mounted): Promise<void> {
    expect(await m.run.startBout()).toBe(true);
    const plan = m.run.openBoutPlan()!;
    const won = vi.spyOn(m.run, 'openBoutPlan').mockReturnValue({ ...plan, result: { ...plan.result, winner: 'red' } });
    expect(await m.run.settle(m.run.receipt()!.boutRecord!.seed)).toBe(true);
    won.mockRestore();
    expect(await m.run.recruit({ kind: 'offer', index: 0 })).toBe(true);
    expect(await m.run.spoils(-1)).toBe(true);
    expect(m.run.phase()).toBe('place');
    await m.settle();
}

/** The Cash out question, while it is up, and its two buttons in reading order. */
const question = () => document.querySelector<HTMLElement>('app-confirm-dialog');
const answers = () => [...question()!.querySelectorAll<HTMLButtonElement>('.actions button')];

describe('ColosseumHudComponent — the army run (doc 64 v2)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('starts for the entry fee, offers three starters with their types, level and moves, and the first opponent', async () => {
        const m = await mount();
        expect(panelPhase(m.root)).toBe('start');
        expect(q(m.root, 'colosseum-panel')!.textContent).toContain(`Entry costs ${FEE} P`);
        expect(q(m.root, 'colosseum-panel')!.textContent).toContain('Marowak offers you three Pokémon and you pick one to start');
        expect(q(m.root, 'colosseum-panel')!.textContent).toContain('you may bring one of your own Pokémon instead');
        expect(q(m.root, 'colosseum-start')!.textContent!.trim()).toBe(`Pay ${FEE} P and enter`);
        expect(q(m.root, 'colosseum-start-short')).toBeNull();
        await enter(m);
        expect(m.run.money()).toBe(777 - FEE);

        // The starter pick takes the column's place.
        const picker = q(m.root, 'colosseum-picker')!;
        expect(picker.getAttribute('data-phase')).toBe('starter');
        expect(q(m.root, 'colosseum-panel')).toBeNull();
        expect(picker.querySelector('.picker-title')!.textContent!.trim()).toBe('Pick your starter');
        expect(picker.querySelector('[data-column="army"]')!.textContent).toContain('No fighters yet.');
        const offers = m.run.starterOffer();
        expect(offers).toHaveLength(BALANCE.colosseum.starterOffers);
        const cards = [...picker.querySelectorAll<HTMLButtonElement>('[data-testid^="army-picker-offer-"]')];
        expect(cards.map(c => c.getAttribute('data-testid'))).toEqual(['army-picker-offer-o0', 'army-picker-offer-o1', 'army-picker-offer-o2']);
        offers.forEach((offer, i) => {
            const card = cards[i]!.closest('li')!;
            expect(cards[i]!.classList).toContain('lib-game-btn');
            expect(card.querySelector('.species')!.textContent).toBe(offer.species);
            expect(card.querySelector('[data-testid="army-picker-source"]')!.textContent!.trim()).toBe('Starter');
            expect(card.querySelector('[data-testid="army-picker-types"]')!.getAttribute('aria-label')).toMatch(/^Type: /);
            expect(card.querySelector('[data-testid="army-picker-level"]')!.textContent!.trim()).toBe(`Lv ${BALANCE.colosseum.armyLevel[0]}`);
            const moves = [...card.querySelectorAll('button.move')].map(b => b.getAttribute('data-move'));
            expect(moves).toEqual(m.run.armyFighter(offer.species, 0).moves);
            expect(moves.length).toBeGreaterThan(0);
        });
        // The first opponent is scouted beside the offers.
        expect(picker.querySelector('[data-column="opponent"]')).not.toBeNull();
        expect(m.run.nextOpponent()!.bout).toBe(0);
        expect(active()?.getAttribute('data-testid')).toBe('army-picker-offer-o0');

        await pickStarter(m, 1);
        expect(q(m.root, 'colosseum-picker')).toBeNull();
        expect(panelPhase(m.root)).toBe('place');
        const army = m.run.receipt()!.run.army;
        expect(army).toEqual([{ species: offers[1]!.species, from: 'starter' }]);
        expect(q(m.root, 'colosseum-scout-blue')).not.toBeNull();
        const red = q(m.root, 'colosseum-scout-red')!.textContent!;
        expect(red).toContain('Your army');
        expect(red).toContain(army[0]!.species);
        expect(q(m.root, 'colosseum-hearts')!.textContent).toContain(`Hearts ${BALANCE.colosseum.hearts} of ${BALANCE.colosseum.hearts}`);
        expect(q(m.root, 'colosseum-prize')!.textContent).toContain(`${BALANCE.colosseum.prizes[0]} P`);
        expect(document.activeElement?.getAttribute('data-testid')).toBe('colosseum-to-sand');
        q<HTMLButtonElement>(m.root, 'colosseum-to-sand')!.click();
        await m.settle();
        expect(m.sand).toEqual([0]);
    });

    it('the scouting report\'s moves show what they do: focused, pointed at or tapped', async () => {
        const m = await mount();
        await start(m);
        const red = q(m.root, 'colosseum-scout-red')!;
        // Put away until their Pokémon is pressed.
        expect(red.querySelector('button.move')).toBeNull();
        q<HTMLButtonElement>(m.root, 'colosseum-scout-red-0')!.click();
        await m.settle();
        const moves = [...red.querySelectorAll<HTMLButtonElement>('button.move')];
        expect(moves.length).toBeGreaterThan(0);
        // The one preview card, drawn over the HUD, names every move button.
        const card = m.root.querySelector<HTMLElement>('app-move-preview')!;
        const details = card.querySelector('app-move-details')!;
        expect(card.hidden).toBe(true);
        expect(moves.every(b => b.classList.contains('lib-game-btn') && b.getAttribute('aria-describedby') === details.id)).toBe(true);
        const shown = () => (card.hidden ? null : card.getAttribute('data-move'));

        const first = moves[0]!;
        const name = first.getAttribute('data-move')!;
        first.focus();
        await m.settle();
        expect(shown()).toBe(name);
        expect(details.querySelector('[data-field="name"]')!.textContent!.trim()).toBe(name);
        q<HTMLButtonElement>(m.root, 'colosseum-to-sand')!.focus();
        await m.settle();
        expect(shown()).toBeNull();

        first.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
        await m.settle();
        expect(shown()).toBe(name);
        first.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
        await m.settle();
        expect(shown()).toBeNull();

        first.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', bubbles: true }));
        await m.settle();
        expect(shown()).toBe(name);
        q(m.root, 'colosseum-prize')!.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
        await m.settle();
        expect(shown()).toBeNull();
    });

    it('the starter pick is walked by the arrow keys and by the pad (d-pad, then A), with no pointer', async () => {
        // jsdom lays nothing out, and the roving walk skips what has no offsetParent.
        onTestFinished(makeElementsVisible());
        const m = await mount();
        await enter(m);
        const offers = m.run.starterOffer();
        const isCard = (i: number) => () => active()?.getAttribute('data-testid') === `army-picker-offer-o${i}`;
        expect(isCard(0)()).toBe(true);
        // Keyboard: the arrows walk from the first card to the third (past
        // each card's moves), and nothing is picked by walking.
        expect(await walkTo(m, () => press('ArrowDown'), isCard(2))).toBeGreaterThan(1);
        expect(q(m.root, 'army-picker-offer-o2')!.getAttribute('aria-pressed')).toBe('false');
        // ...and back up to the second.
        await walkTo(m, () => press('ArrowUp'), isCard(1));
        // The pad: A picks the focused card and lands on Confirm, the d-pad
        // still walks back to the moves and on again, and A confirms.
        const a = (type: 'down' | 'up') => m.pad.next({ type, action: 'pmdDialogConfirm' });
        a('down');
        await m.settle();
        a('up');
        expect(q(m.root, 'army-picker-offer-o1')!.getAttribute('aria-pressed')).toBe('true');
        expect(m.run.phase()).toBe('starter');
        expect(onConfirm()).toBe(true);
        await walkTo(m, () => m.pad.next({ type: 'down', action: 'pmdDialogUp' }), () => !!active()?.closest('[data-card="o1"] .moves'));
        await walkTo(m, () => m.pad.next({ type: 'down', action: 'pmdDialogDown' }), onConfirm);
        afterGrace();
        a('down');
        await m.settle();
        expect(m.run.receipt()!.run.army).toEqual([{ species: offers[1]!.species, from: 'starter' }]);
        expect(q(m.root, 'colosseum-picker')).toBeNull();
        expect(panelPhase(m.root)).toBe('place');
        // Focus lands on the next step's primary control.
        expect(active()?.getAttribute('data-testid')).toBe('colosseum-to-sand');
    });

    it.each(['key', 'pad', 'pointer'] as const)('a pick by %s moves focus to Confirm, and the press that picked does not confirm', async by => {
        const m = await mount();
        await enter(m);
        const card = q<HTMLButtonElement>(m.root, 'army-picker-offer-o0')!;
        const pad = (type: 'down' | 'up') => m.pad.next({ type, action: 'pmdDialogConfirm' });
        /** Enter as the browser gives it: the focused button is clicked unless the keydown was called off. */
        const enterKey = (type: 'keydown' | 'keyup', repeat = false) => {
            const on = active()!;
            const event = new KeyboardEvent(type, { key: 'Enter', repeat, bubbles: true, cancelable: true });
            if (on.dispatchEvent(event) && type === 'keydown') on.click();
        };
        expect(active()).toBe(card);
        if (by === 'key') enterKey('keydown');
        else if (by === 'pad') pad('down');
        else card.click();
        await m.settle();
        expect(card.getAttribute('aria-pressed')).toBe('true');
        expect(onConfirm()).toBe(true);

        // Held on, long past the grace window, the key and the pad repeat; a pointer does not.
        afterGrace();
        if (by === 'key') enterKey('keydown', true);
        if (by === 'pad') pad('down');
        await m.settle();
        expect(m.run.phase()).toBe('starter');

        // Let go and pressed again, it is Confirm's.
        if (by === 'key') {
            enterKey('keyup');
            enterKey('keydown');
        } else if (by === 'pad') {
            pad('up');
            pad('down');
        } else {
            q<HTMLButtonElement>(m.root, 'army-picker-confirm')!.click();
        }
        await m.settle();
        expect(m.run.receipt()!.run.army).toHaveLength(1);
        expect(panelPhase(m.root)).toBe('place');
    });

    for (const press of HELD_CONFIRMS) {
        it(`${press.name} held on a card stops at Confirm, on the first pick and on a changed one`, async () => {
            // The real pad service: its repeat of a held button is the subject.
            const m = await mount(777, false, [
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: LibGamepadService, useFactory: () => new LibGamepadService() },
            ]);
            await enter(m);
            vi.useFakeTimers();
            try {
                for (const id of ['o0', 'o1']) {
                    const card = q<HTMLButtonElement>(m.root, `army-picker-offer-${id}`)!;
                    card.focus();
                    await press.hold();
                    expect(card.getAttribute('aria-pressed')).toBe('true');
                    expect(onConfirm()).toBe(true);
                    expect(m.run.phase()).toBe('starter');
                    await press.letGo();
                }
                await press.hold();
                expect(m.run.receipt()!.run.army).toHaveLength(1);
                await press.letGo();
            } finally {
                vi.useRealTimers();
            }
        });
    }

    it('shows the same three starters after a reload, and the pick made after it stays made', async () => {
        const m = await mount();
        await enter(m);
        const species = () => [...m.root.querySelectorAll('[data-column="offers"] .species')].map(e => e.textContent);
        const before = species();
        expect(before).toHaveLength(3);
        // A reload: a new service and HUD over the same save.
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
        const again = await mount(777, true);
        expect(again.run.phase()).toBe('starter');
        expect(again.run.money()).toBe(777 - FEE);
        Object.assign(m, again);
        expect(species()).toEqual(before);
        await pickStarter(again, 2);
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
        const third = await mount(777, true);
        expect(third.run.receipt()!.run.army).toEqual([{ species: before[2], from: 'starter' }]);
        expect(q(third.root, 'colosseum-picker')).toBeNull();
        expect(panelPhase(third.root)).toBe('place');
    });

    it('keeps the door shut, and says why, when carried Poké cannot cover the fee', async () => {
        const m = await mount(FEE - 1);
        expect(panelPhase(m.root)).toBe('start');
        expect(q(m.root, 'colosseum-start')).toBeNull();
        expect(q(m.root, 'colosseum-start-short')!.textContent).toContain(`You need ${FEE} P carried to enter.`);
        expect(m.run.receipt()).toBeNull();
        // Marowak still offers the manual to a player who cannot pay yet.
        expect(q(m.root, 'colosseum-marowak-how-to')).not.toBeNull();
    });

    it('Marowak offers How does this work? at the start, into the Colosseum manual, and focus comes back to it (doc 64 §10.6)', async () => {
        let finish = (): void => undefined;
        const openJournal = vi.fn(() => new Promise<void>(resolve => (finish = resolve)));
        const m = await mount(777, false, [{ provide: HANDBOOK, useValue: { openJournal } }]);
        expect(panelPhase(m.root)).toBe('start');
        expect(q(m.root, 'colosseum-marowak-line')!.textContent).toContain('First time in my arena?');
        const ask = q<HTMLButtonElement>(m.root, 'colosseum-marowak-how-to')!;
        expect(ask.textContent!.trim()).toBe('How does this work?');
        expect(ask.classList).toContain('lib-game-btn');
        expect(ask.getAttribute('aria-haspopup')).toBe('dialog');
        expect(ask.getAttribute('aria-expanded')).toBe('false');

        ask.focus();
        ask.click();
        m.fixture.detectChanges();
        expect(openJournal).toHaveBeenCalledWith('colosseum');
        expect(ask.getAttribute('aria-expanded')).toBe('true');
        // One manual at a time, whichever button asks.
        q<HTMLButtonElement>(m.root, 'colosseum-how-to')!.click();
        expect(openJournal).toHaveBeenCalledTimes(1);

        (document.activeElement as HTMLElement | null)?.blur();
        finish();
        await m.settle();
        expect(document.activeElement).toBe(ask);
        expect(ask.getAttribute('aria-expanded')).toBe('false');
        // Reading the manual starts nothing: the fee is still in hand.
        expect(m.run.receipt()).toBeNull();
        expect(m.run.money()).toBe(777);

        // Once the run is under way the line is gone; the top bar's How to play stays.
        await start(m);
        expect(panelPhase(m.root)).toBe('place');
        expect(q(m.root, 'colosseum-marowak-how-to')).toBeNull();
        expect(q(m.root, 'colosseum-how-to')).not.toBeNull();
    });

    it('after a bout, the picker takes one new Pokémon, with no skip', async () => {
        const m = await mount();
        await start(m);
        await fightOffScreen(m);
        const picker = q(m.root, 'colosseum-picker')!;
        expect(picker.getAttribute('data-phase')).toBe('recruit');
        expect(q(m.root, 'colosseum-panel')).toBeNull();
        expect(picker.querySelector('[data-column="opponent"]')).not.toBeNull();
        expect(q(m.root, 'colosseum-recruit-skip')).toBeNull();
        const { offers, defeated } = m.run.recruitOffer();
        expect(offers).toHaveLength(BALANCE.colosseum.recruitOffers);
        expect(picker.querySelectorAll('[data-testid^="army-picker-offer-"]')).toHaveLength(offers.length + defeated.length);
        // The first offer takes focus, so the pad and the keyboard land on the pick.
        expect(document.activeElement?.getAttribute('data-testid')).toBe('army-picker-offer-o0');
        // Nothing to confirm until a card is picked.
        q<HTMLButtonElement>(m.root, 'army-picker-confirm')!.click();
        await m.settle();
        expect(m.run.phase()).toBe('recruit');
        q<HTMLButtonElement>(m.root, 'army-picker-offer-o1')!.click();
        m.fixture.detectChanges();
        q<HTMLButtonElement>(m.root, 'army-picker-confirm')!.click();
        await m.settle();
        const army = m.run.receipt()!.run.army;
        expect(army).toHaveLength(2);
        expect(army[1]).toEqual(offers[1]);
        expect(q(m.root, 'colosseum-picker')).toBeNull();
        expect(m.run.phase()).not.toBe('recruit');
    });

    /** A run saved at Kecleon's stall before bout 3 with `purse` P in hand, opened again. */
    async function savedAtStall(purse: number): Promise<Mounted> {
        await start(await mount());
        const r = readArmyReceipt(profile.settings)!;
        const at: ArmyReceipt = { ...r, pick: 'stall', run: { ...r.run, bout: 2, purse } };
        profile = { ...profile, settings: { ...profile.settings, [COLOSSEUM_ARMY_RUN_KEY]: writeArmyReceipt(at) } };
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
        return mount(777, true);
    }

    /** Every card on the stall, with its price. */
    const stallCards = (m: Mounted) => [
        ...m.run.stallOffer().map((p, i) => ({ id: `colosseum-stall-${i}`, price: stallPrice(p.rarity)! })),
        ...m.run.stallStacks().map((s, i) => ({ id: `colosseum-stall-stack-${i}`, price: stackPrice(s.item) })),
    ];

    it('grays out what the purse cannot cover at a saved stall, and says how much is missing', async () => {
        const m = await savedAtStall(50);
        expect(panelPhase(m.root)).toBe('stall');
        const cards = stallCards(m);
        expect(cards).toHaveLength(BALANCE.colosseum.stallPieces + BALANCE.colosseum.stallTokens);
        for (const { id, price } of cards) {
            const card = q<HTMLButtonElement>(m.root, id)!;
            expect(card.getAttribute('aria-disabled'), id).toBe('true');
            expect(card.classList, id).toContain('unaffordable');
            expect(card.querySelector('[data-testid="colosseum-stall-missing"]')!.textContent, id).toBe(`You need ${price - 50} P more.`);
            // Out of reach, not out of the focus order.
            expect(card.disabled, id).toBe(false);
            card.focus();
            expect(active(), id).toBe(card);
        }
    });

    it('says why beside the bottom button, outside the scroll, when a card out of reach is pressed', async () => {
        const m = await savedAtStall(50);
        for (const { id } of stallCards(m)) {
            q<HTMLButtonElement>(m.root, id)!.click();
            await m.settle();
            const refusal = q(m.root, 'colosseum-refusal')!;
            expect(refusal.textContent, id).toBe('The purse can\'t cover that piece.');
            expect(refusal.closest('[data-testid="colosseum-panel-body"]'), id).toBeNull();
            expect(refusal.nextElementSibling, id).toBe(q(m.root, 'colosseum-stall-done'));
        }
        // ...and is spoken.
        expect([...m.root.querySelectorAll('.sr-only[aria-live]')].map(e => e.textContent)).toContain('The purse can\'t cover that piece.');
        expect(m.run.receipt()!.run.purse).toBe(50);
        q<HTMLButtonElement>(m.root, 'colosseum-stall-done')!.click();
        await m.settle();
        expect(panelPhase(m.root)).toBe('place');
        expect(q(m.root, 'colosseum-refusal')).toBeNull();
    });

    it('leaves what the purse covers as it was, and re-reads the rest after a purchase', async () => {
        const m = await savedAtStall(purseCeiling(2));
        const cards = stallCards(m);
        const missing = (id: string) => q(m.root, id)!.querySelector('[data-testid="colosseum-stall-missing"]')?.textContent ?? null;
        const expected = (price: number) => (price > m.run.receipt()!.run.purse ? `You need ${price - m.run.receipt()!.run.purse} P more.` : null);
        for (const { id, price } of cards) expect(missing(id), id).toBe(expected(price));
        const buy = cards.find(c => c.price <= purseCeiling(2))!;
        expect(q(m.root, buy.id)!.getAttribute('aria-disabled')).toBeNull();
        q<HTMLButtonElement>(m.root, buy.id)!.click();
        await m.settle();
        expect(m.run.receipt()!.run.purse).toBe(purseCeiling(2) - buy.price);
        // The bought card says Bought, never that it is out of reach.
        expect(missing(buy.id)).toBeNull();
        expect(q(m.root, buy.id)!.textContent).toContain('Bought');
        for (const { id, price } of cards.filter(c => c !== buy)) expect(missing(id), id).toBe(expected(price));
    });

    it('offers no Cash out while the purse is empty; Leave keeps the run', async () => {
        const m = await mount();
        await start(m);
        expect(panelPhase(m.root)).toBe('place');
        expect(m.run.receipt()!.run.purse).toBe(0);
        expect(q(m.root, 'colosseum-to-sand')).not.toBeNull();
        expect(q(m.root, 'colosseum-cashout')).toBeNull();
        expect(q(m.root, 'colosseum-leave')).not.toBeNull();
    });

    it('Cash out asks first, on the safe answer, and a no keeps the run with focus back on the button', async () => {
        onTestFinished(makeElementsVisible());
        // The CDK focuses only what has geometry, and jsdom gives nothing any.
        vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList);
        const m = await mount();
        await start(m);
        await winBout(m);
        const before = m.run.receipt()!;
        const purse = BALANCE.colosseum.prizes[0];
        expect(before.run.purse).toBe(purse);
        const button = q<HTMLButtonElement>(m.root, 'colosseum-cashout')!;
        expect(button.textContent!.trim()).toBe(`Cash out ${purse} P`);
        expect(button.getAttribute('aria-haspopup')).toBe('dialog');

        // A click that never focuses the button, as in Safari: focus is on To the sand.
        expect(active()?.getAttribute('data-testid')).toBe('colosseum-to-sand');
        button.click();
        await m.settle();
        const ask = question()!;
        expect(ask.querySelector('h2')!.textContent).toBe('Cash out?');
        expect(ask.querySelector('.body')!.textContent).toBe(`Take your ${purse} P and end this run. Your army, kit and pouch go with it.`);
        expect(answers().map(b => b.textContent!.trim())).toEqual(['Cash out', 'Keep fighting']);
        expect(active()).toBe(answers()[1]);
        expect(m.run.receipt()).toBe(before);

        answers()[1]!.click();
        await m.settle();
        expect(question()).toBeNull();
        expect(m.run.receipt()).toBe(before);
        expect(m.run.money()).toBe(777 - FEE);
        expect(panelPhase(m.root)).toBe('place');
        expect(active()).toBe(button);
    });

    it('Cash out ends the run only after a yes: it pays the purse and returns to the start', async () => {
        const m = await mount();
        await start(m);
        await winBout(m);
        const purse = BALANCE.colosseum.prizes[0];
        q<HTMLButtonElement>(m.root, 'colosseum-cashout')!.click();
        await m.settle();
        expect(m.run.receipt()).toMatchObject({ paid: false, run: { over: false } });
        answers()[0]!.click();
        await m.settle();
        expect(question()).toBeNull();
        expect(m.run.receipt()).toMatchObject({ paid: true, run: { endReason: 'cashOut', payout: purse } });
        expect(m.run.money()).toBe(777 - FEE + purse);
        expect(panelPhase(m.root)).toBe('start');
        expect(active()?.getAttribute('data-testid')).toBe('colosseum-start');
        expect(q(m.root, 'colosseum-last-run')!.textContent).toContain(`Cashed out: ${purse} P paid out.`);
        // A normal run spends nothing of the day's card.
        expect(q(m.root, 'colosseum-daily-start')).not.toBeNull();
    });

    it('a yes to a run that has moved on since the question ends nothing', async () => {
        const m = await mount();
        await start(m);
        await winBout(m);
        q<HTMLButtonElement>(m.root, 'colosseum-cashout')!.click();
        await m.settle();
        expect(await m.run.startBout()).toBe(true);
        const sealed = m.run.receipt();
        answers()[0]!.click();
        await m.settle();
        expect(m.run.receipt()).toBe(sealed);
        expect(m.run.refusal()).toBeNull();
    });

    it('takes the Daily Card from the start panel, names it on the top bar, and shows its result after', async () => {
        const m = await mount();
        expect(active()?.getAttribute('data-testid')).toBe('colosseum-start');
        q<HTMLButtonElement>(m.root, 'colosseum-daily-start')!.click();
        await m.settle();
        expect(m.run.receipt()!.daily).toEqual({ dayKey: '2026-10-29', outcomes: [] });
        expect(m.run.money()).toBe(777 - FEE);
        expect(q(m.root, 'colosseum-picker')!.getAttribute('data-phase')).toBe('starter');
        expect(q(m.root, 'colosseum-bout')!.textContent).toBe(`Daily Card 2026-10-29 · Bout 1 of ${BALANCE.colosseum.bouts}`);

        await pickStarter(m);
        // An empty purse has no Cash out button; the run is ended through the service.
        await m.run.cashOut();
        await m.settle();
        expect(q(m.root, 'colosseum-daily')!.getAttribute('data-state')).toBe('done');
        expect(q(m.root, 'colosseum-daily-start')).toBeNull();
        expect(q<HTMLTextAreaElement>(m.root, 'colosseum-daily-line')!.value).toMatch(
            /^Daily Card 2026-10-29 · [0-9A-F]{4} · No bouts fought · Cashed out · 0 Poké$/,
        );
        expect(q(m.root, 'colosseum-daily-outcomes')!.textContent!.trim()).toBe('No bouts fought');
        // The normal start is still open, with its place and the focus.
        expect(active()?.getAttribute('data-testid')).toBe('colosseum-start');
        await enter(m);
        expect(m.run.receipt()!.daily).toBeUndefined();
        expect(q(m.root, 'colosseum-bout')!.textContent).toBe(`Bout 1 of ${BALANCE.colosseum.bouts}`);
    });

    it.each(['arrows', 'pad'] as const)('walks the start panel by the %s: the line, Copy result, the friends ranking, Renown, the manual, Start, and back', async by => {
        onTestFinished(makeElementsVisible());
        const m = await mount();
        await m.run.startDaily();
        await m.run.cashOut();
        await m.settle();
        const id = () => active()?.getAttribute('data-testid');
        const step = async (down: boolean) => {
            if (by === 'arrows') press(down ? 'ArrowDown' : 'ArrowUp');
            else m.pad.next({ type: 'down', action: down ? 'pmdDialogDown' : 'pmdDialogUp' });
            await m.settle();
            return id();
        };
        expect(id()).toBe('colosseum-start');
        const up = ['colosseum-marowak-how-to', 'colosseum-renown-open', 'colosseum-daily-ranking', 'colosseum-daily-copy', 'colosseum-daily-line'];
        for (const stop of up) expect(await step(false)).toBe(stop);
        // The text box is not a trap: Up leaves it too.
        expect(await step(false)).not.toBe('colosseum-daily-line');
        expect(await step(true)).toBe('colosseum-daily-line');
        for (const stop of ['colosseum-daily-copy', 'colosseum-daily-ranking', 'colosseum-renown-open', 'colosseum-marowak-how-to', 'colosseum-start']) expect(await step(true)).toBe(stop);
    });

    it('the pad\'s A takes the Daily Card, up past the manual, Renown and the friends ranking', async () => {
        onTestFinished(makeElementsVisible());
        const m = await mount();
        const onDaily = () => active()?.getAttribute('data-testid') === 'colosseum-daily-start';
        expect(await walkTo(m, () => m.pad.next({ type: 'down', action: 'pmdDialogUp' }), onDaily)).toBe(4);
        m.pad.next({ type: 'down', action: 'pmdDialogConfirm' });
        await m.settle();
        expect(m.run.receipt()!.daily).toBeDefined();
    });

    describe('on a phone held upright, the steps and the picker are sheets under the canvas (doc 64 polish, finding 1)', () => {
        const portrait = signal(true);
        const phone = { provide: TouchDeviceService, useValue: { isPortraitTouch: portrait, isPhoneSideways: signal(false), isTouchDevice: signal(true) } };
        const panes = () => [...document.querySelectorAll<HTMLElement>('.pmd-band-sheet-pane')];
        /** The top bar is a row of its own over the sheet (`.colosseum-bar`). */
        const bar = () => panes().find(p => p.querySelector('.colosseum-bar'))!;
        const sheet = () => panes().find(p => !p.querySelector('.colosseum-bar')) ?? null;
        const inSheet = (id: string) => q<HTMLButtonElement>(sheet()!, id)!;
        beforeEach(() => portrait.set(true));

        it('the starter and the recruit are both picked and confirmed there, focus on the first offer', async () => {
            const m = await mount(777, false, [phone]);
            expect(panelPhase(m.root)).toBeNull();
            expect(panelPhase(sheet()!)).toBe('start');
            expect(active()).toBe(inSheet('colosseum-start'));
            await enter(m);
            expect(q(m.root, 'colosseum-army-picker')).toBeNull();
            expect(active()).toBe(inSheet('army-picker-offer-o0'));
            // One move card at a time, and it is the sheet's.
            expect(document.querySelectorAll('app-move-preview')).toHaveLength(1);
            expect(sheet()!.querySelector('app-move-preview')).not.toBeNull();
            const starter = m.run.starterOffer()[1]!.species;
            inSheet('army-picker-offer-o1').click();
            m.fixture.detectChanges();
            inSheet('army-picker-confirm').click();
            await m.settle();
            expect(q(document.body, 'colosseum-army-picker')).toBeNull();
            expect(m.run.receipt()!.run.army).toEqual([{ species: starter, from: 'starter' }]);
            expect(panelPhase(sheet()!)).toBe('place');
            expect(active()).toBe(inSheet('colosseum-to-sand'));
            // The scouted moves' card is this sheet's now.
            expect(document.querySelectorAll('app-move-preview')).toHaveLength(1);
            expect(sheet()!.querySelector('app-move-preview')).not.toBeNull();

            await fightOffScreen(m);
            expect(sheet()!.querySelector('[data-mode="recruit"]')).not.toBeNull();
            expect(active()).toBe(inSheet('army-picker-offer-o0'));
            inSheet('army-picker-offer-o0').click();
            m.fixture.detectChanges();
            inSheet('army-picker-confirm').click();
            await m.settle();
            expect(q(document.body, 'colosseum-army-picker')).toBeNull();
            expect(m.run.receipt()!.run.army).toHaveLength(2);
        });

        it.each(['arrows', 'pad'] as const)('the %s walk the sheet and the top bar over it, so Leave is reached too', async by => {
            onTestFinished(makeElementsVisible());
            const m = await mount(777, false, [phone]);
            await enter(m);
            const at = (id: string) => () => active()?.getAttribute('data-testid') === id;
            const down = () => (by === 'arrows' ? press('ArrowDown') : m.pad.next({ type: 'down', action: 'pmdDialogDown' }));
            await walkTo(m, down, at('army-picker-confirm'), 80);
            await walkTo(m, down, at('colosseum-leave'), 80);
            expect(bar().contains(active())).toBe(true);
            await walkTo(m, down, at('army-picker-offer-o0'), 80);
            expect(sheet()!.contains(active())).toBe(true);
        });

        it('steps aside for the Kit and takes the focus back when it closes', async () => {
            const m = await mount(777, false, [phone]);
            await enter(m);
            inSheet('army-picker-offer-o2').focus();
            press('k');
            await m.settle();
            expect(q(sheet()!, 'colosseum-army-picker')!.classList).toContain('away');
            press('k');
            await m.settle();
            expect(q(sheet()!, 'colosseum-army-picker')!.classList).not.toContain('away');
            expect(active()).toBe(inSheet('army-picker-offer-o2'));
        });

        it('keeps the pick, and the focus on Confirm, when the phone is turned', async () => {
            const m = await mount(777, false, [phone]);
            await enter(m);
            inSheet('army-picker-offer-o1').click();
            await m.settle();
            expect(active()).toBe(inSheet('army-picker-confirm'));
            portrait.set(false);
            await m.settle();
            expect(sheet()).toBeNull();
            expect(q(m.root, 'army-picker-offer-o1')!.getAttribute('aria-pressed')).toBe('true');
            expect(active()).toBe(q(m.root, 'army-picker-confirm'));
        });
    });
});
