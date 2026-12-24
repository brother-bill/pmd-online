import { onTestFinished } from 'vitest';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGamepadService } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeElementsVisible } from '../../../../testing/fakes/offset-parent';
import { enTranslation } from '../../../../testing/fakes/translation';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import type { PmdProfile, PmdRosterEntry } from '../../../core/services/database/database.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import { bankFileName } from '../lib/colosseum-bank';
import { colosseumSimVersion } from '../lib/colosseum-fingerprint';
import { ColosseumHudStore, type ColosseumHudActions } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * Bring your own on the HUD (doc 64 §15.4), against the real run service
 * over the shipped bank and the real dialog: the button is there only while
 * the pick has a seat for one, the roster opens over the picker and takes
 * its input, the one chosen joins the offers already picked, and nothing is
 * spent before Confirm. The same on the starter and on a recruit, by
 * keyboard, by pad, and on a phone held upright. The switch ships off, so
 * each run here opens it with the service's test override.
 */

const EN = JSON.parse(
    readFileSync(
        ['public/i18n', 'apps/pmd-online/public/i18n'].map(base => join(process.cwd(), base, 'en.json')).find(existsSync)!,
        'utf8',
    ),
) as Record<string, unknown>;

const entry = (id: string, species: string, patch: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id,
    species,
    dexNo: 1,
    level: 50,
    xp: 0,
    moves: ['Tackle', 'Tail Whip'],
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-10-29',
    ...patch,
});

/** In the picker's order: Garchomp (too big at the start), Fidough, Truffle, Mewtwo (never). */
const ROSTER = [
    entry('a', 'Garchomp', { partySlot: 0 }),
    entry('d', 'Fidough'),
    entry('b', 'Lechonk', { nickname: 'Truffle', shiny: true, moves: ['Body Slam', 'Yawn'] }),
    entry('c', 'Mewtwo'),
];

const portraits = {
    getManifest: vi.fn(async () => null),
    preloadTraits: vi.fn(async () => undefined),
    buildImageUrl: vi.fn((id: string) => `blob:portrait-${id}`),
};

const q = <T extends HTMLElement = HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`);
const focused = () => document.activeElement as HTMLElement | null;
const at = (id: string) => focused()?.getAttribute('data-testid') === id;
const offers = () => [...document.querySelectorAll('[data-testid^="army-picker-offer-"]')].map(c => c.getAttribute('data-testid')!.slice('army-picker-offer-'.length));
const picked = () => [...document.querySelectorAll('[data-testid^="army-picker-offer-"][aria-pressed="true"]')].map(c => c.getAttribute('data-testid')!.slice('army-picker-offer-'.length));
const rows = () => [...document.querySelectorAll<HTMLButtonElement>('app-own-pokemon-dialog .lib-game-menu-item')];
const row = (name: string) => rows().find(r => r.querySelector('.name')!.textContent === name)!;
/** A key pressed where the browser sends it: on the focused element. */
const press = (key: string, keyCode = 0) =>
    (focused() ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true }));

interface Mounted {
    fixture: ComponentFixture<ColosseumHudComponent>;
    pad: (action: string) => Promise<void>;
    run: ColosseumRunService;
    dialogs: DialogService;
    settle: () => Promise<void>;
    click: (id: string) => Promise<void>;
    /** The saved roster, and how often it was read. */
    save: { roster: PmdRosterEntry[]; reads: number; broken: boolean };
}

async function mount(opts: { open?: boolean; daily?: boolean; extra?: unknown[] } = {}): Promise<Mounted> {
    const bank = readFileSync(join(process.cwd(), 'public/colosseum', bankFileName(colosseumSimVersion())), 'utf8');
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(bank, { status: 200 })));
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
        if (array instanceof Int32Array) array.fill(20261029);
        return array;
    });
    let profile = { money: 777, settings: {} } as unknown as PmdProfile;
    const save = { roster: structuredClone(ROSTER), reads: 0, broken: false };
    const buttons = new Subject<{ type: 'down' | 'up'; action: string }>();
    TestBed.configureTestingModule({
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly() } },
            { provide: PortraitLoaderService, useValue: portraits },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: () => undefined,
                    unregisterAction: () => undefined,
                    armConfirmGrace: () => undefined,
                    buttonEvents: () => buttons.asObservable(),
                },
            },
            {
                provide: SaveService,
                useValue: {
                    mutateProfile: (fn: (p: PmdProfile) => { patch: Partial<PmdProfile>; result: unknown }) => {
                        const out = fn(profile);
                        profile = { ...profile, ...out.patch };
                        return Promise.resolve(out.result);
                    },
                    getRoster: () => {
                        save.reads++;
                        return save.broken ? Promise.reject(new Error('closed')) : Promise.resolve(structuredClone(save.roster));
                    },
                },
            },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: ServerClock, useValue: { gameDay: () => '2026-10-29' } },
            ...((opts.extra ?? []) as never[]),
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN);
    translate.use('en');
    const run = TestBed.inject(ColosseumRunService);
    if (opts.open !== false) run.useTestOwn(true);
    await run.enter();
    expect(await (opts.daily ? run.startDaily() : run.start())).toBe(true);
    const store = TestBed.inject(ColosseumHudStore);
    store.bind({
        starter: index => run.chooseStarter(index),
        recruit: choice => run.recruit(choice),
        own: rosterId => run.chooseOwn(rosterId),
    } as Partial<ColosseumHudActions> as ColosseumHudActions);
    store.setStage('ready');
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();
    const settle = async () => {
        for (let i = 0; i < 5; i++) {
            await fixture.whenStable();
            fixture.detectChanges();
            TestBed.tick();
        }
    };
    await settle();
    const click = async (id: string) => {
        const el = q(id)!;
        el.focus();
        el.click();
        await settle();
    };
    const pad = async (action: string) => {
        buttons.next({ type: 'down', action });
        await settle();
        buttons.next({ type: 'up', action });
    };
    return { fixture, pad, run, dialogs: TestBed.inject(DialogService), settle, click, save };
}

/** Take the first starter and play bout 1 off-screen: on to the recruit pick. */
async function toRecruit(m: Mounted): Promise<void> {
    expect(await m.run.chooseStarter(0)).toBe(true);
    await fight(m);
}

async function fight(m: Mounted): Promise<void> {
    expect(await m.run.startBout()).toBe(true);
    expect(await m.run.settle(m.run.receipt()!.boutRecord!.seed)).toBe(true);
    await m.settle();
    expect(m.run.phase()).toBe('recruit');
}

/** Step until focus is there, at most `max` steps. */
async function walkTo(m: Mounted, step: () => unknown, done: () => boolean, max = 60): Promise<void> {
    for (let n = 0; n < max; n++) {
        if (done()) return;
        await step();
        await m.settle();
    }
    throw new Error(`not reached in ${max} steps; focus on ${focused()?.outerHTML.slice(0, 160)}`);
}

describe('ColosseumHudComponent: Bring your own (doc 64 §15.4)', () => {
    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('is not there with the switch off, and the roster is never read', async () => {
        const m = await mount({ open: false });
        expect(BALANCE.colosseum.ownPokemonOpen).toBe(false);
        expect(offers()).toEqual(['o0', 'o1', 'o2']);
        expect(q('army-picker-own')).toBeNull();
        await toRecruit(m);
        expect(q('colosseum-army-picker')).not.toBeNull();
        expect(q('army-picker-own')).toBeNull();
        expect(m.save.reads).toBe(0);
    });

    it('is not there on a Daily Card, which has no seat for one', async () => {
        await mount({ daily: true });
        expect(offers()).toHaveLength(3);
        expect(q('army-picker-own')).toBeNull();
    });

    it('stands under the offers, a lib button that says how many can come, and leaves the first focus alone', async () => {
        await mount();
        const button = q('army-picker-own')!;
        expect(button.classList).toContain('lib-game-btn');
        expect(button.getAttribute('aria-haspopup')).toBe('dialog');
        expect(button.closest('[data-column]')!.getAttribute('data-column')).toBe('offers');
        expect(button.textContent).toContain('Bring your own');
        expect(q('army-picker-own-count')!.textContent).toBe('2 can come now');
        expect(offers()).toEqual(['o0', 'o1', 'o2']);
        expect(at('army-picker-offer-o0')).toBe(true);
    });

    it('the one chosen is a fourth card, picked and focused, with its own face, moves and fighting level; Confirm spends the pick', async () => {
        const m = await mount();
        await m.click('army-picker-own');
        expect(m.dialogs.hasOpenDialogs()).toBe(true);
        expect(rows().map(r => r.querySelector('.name')!.textContent)).toEqual(['Garchomp', 'Fidough', 'Truffle', 'Mewtwo']);
        portraits.getManifest.mockClear();
        row('Truffle').click();
        await m.settle();

        expect(m.dialogs.hasOpenDialogs()).toBe(false);
        expect(offers()).toEqual(['o0', 'o1', 'o2', 'own:b']);
        expect(picked()).toEqual(['own:b']);
        expect(at('army-picker-offer-own:b')).toBe(true);
        const card = q('army-picker-offer-own:b')!.closest('li')!;
        expect(card.querySelector('.species')!.textContent).toBe('Truffle');
        expect(card.querySelector('.tags')!.textContent).toMatch(/Lechonk.*Yours.*Shiny/s);
        // Its own level is 50; it fights at the army's.
        expect(card.querySelector('[data-testid="army-picker-level"]')!.textContent!.trim()).toBe(`Lv ${BALANCE.colosseum.armyLevel[0]}`);
        const moves = [...card.querySelectorAll<HTMLButtonElement>('button.move')];
        expect(moves.map(b => b.getAttribute('data-move'))).toEqual(['Body Slam', 'Yawn']);
        const preview = document.querySelector<HTMLElement>('app-move-preview')!;
        moves[0]!.focus();
        await m.settle();
        expect(preview.getAttribute('data-move')).toBe('Body Slam');
        // Lechonk is 0915.
        expect(portraits.getManifest).toHaveBeenCalledWith('0915');
        // Nothing is spent yet.
        expect(m.run.phase()).toBe('starter');
        expect(m.run.receipt()!.run.army).toEqual([]);

        await m.click('army-picker-confirm');
        expect(m.run.phase()).toBe('place');
        expect(m.run.receipt()!.run.army).toEqual([
            { species: 'Lechonk', from: 'own', shiny: true, own: { id: 'b', moves: ['Body Slam', 'Yawn'], nickname: 'Truffle' } },
        ]);

        // The seat is spent, so the next pick has no button; the army column shows its own moves.
        const reads = m.save.reads;
        await fight(m);
        expect(q('army-picker-own')).toBeNull();
        expect(m.save.reads).toBe(reads);
        const member = document.querySelector('[data-column="army"] li.card')!;
        expect(member.querySelector('.species')!.textContent).toBe('Truffle');
        expect([...member.querySelectorAll('button.move')].map(b => b.getAttribute('data-move'))).toEqual(['Body Slam', 'Yawn']);
    });

    it('changing your mind costs nothing: another of yours takes the fourth card, and an offer can still be confirmed', async () => {
        const m = await mount();
        const starter = m.run.starterOffer()[1]!.species;
        await m.click('army-picker-own');
        row('Truffle').click();
        await m.settle();
        await m.click('army-picker-own');
        row('Fidough').click();
        await m.settle();
        expect(offers()).toEqual(['o0', 'o1', 'o2', 'own:d']);
        expect(picked()).toEqual(['own:d']);
        // An offer picked, then the same one of yours asked for again: it is picked again.
        await m.click('army-picker-offer-o1');
        expect(picked()).toEqual(['o1']);
        await m.click('army-picker-own');
        row('Fidough').click();
        await m.settle();
        expect(picked()).toEqual(['own:d']);
        await m.click('army-picker-offer-o1');
        // Leaving the roster with nothing keeps the pick, and hands the focus back to the button.
        await m.click('army-picker-own');
        press('Escape', 27);
        await m.settle();
        expect(m.dialogs.hasOpenDialogs()).toBe(false);
        expect(at('army-picker-own')).toBe(true);
        expect(picked()).toEqual(['o1']);
        await m.click('army-picker-confirm');
        expect(m.run.receipt()!.run.army).toEqual([{ species: starter, from: 'starter' }]);
    });

    it('goes the same way on a recruit pick, and nothing brought to the last pick follows it there', async () => {
        const m = await mount();
        await m.click('army-picker-own');
        row('Truffle').click();
        await m.settle();
        await m.click('army-picker-offer-o0');
        await m.click('army-picker-confirm');
        await fight(m);
        expect(q('colosseum-picker')!.getAttribute('data-phase')).toBe('recruit');
        const before = offers();
        expect(before.some(id => id.startsWith('own:'))).toBe(false);
        expect(at('army-picker-offer-o0')).toBe(true);
        expect(q('army-picker-own-count')!.textContent).toBe('2 can come now');
        await m.click('army-picker-own');
        expect(row('Garchomp').querySelector('.reason')!.textContent).toContain('Too big for this pick');
        expect(row('Mewtwo').querySelector('.reason')!.textContent).toBe("Legendary and Mythical Pokémon can't come");
        row('Fidough').click();
        await m.settle();
        expect(offers()).toEqual([...before, 'own:d']);
        expect(picked()).toEqual(['own:d']);
        await m.click('army-picker-confirm');
        const army = m.run.receipt()!.run.army;
        expect(army.map(a => a.from)).toEqual(['starter', 'own']);
        expect(army[1]!.species).toBe('Fidough');
        expect(m.run.phase()).not.toBe('recruit');
    });

    it.each(['keyboard', 'pad'] as const)('is walked by the %s alone: the offers, the button, the roster, Confirm', async by => {
        // jsdom lays nothing out, and the roving walk skips what has no offsetParent.
        onTestFinished(makeElementsVisible());
        const m = await mount();
        const down = () => (by === 'keyboard' ? press('ArrowDown') : m.pad('pmdDialogDown'));
        // jsdom does not turn an Enter into the button's click, so the click is what Enter does.
        const go = async () => {
            if (by === 'pad') await m.pad('pmdDialogConfirm');
            else focused()!.click();
            await m.settle();
        };
        await walkTo(m, down, () => at('army-picker-own'));
        await go();
        expect(m.dialogs.hasOpenDialogs()).toBe(true);
        // It opens on the first that can come; one press is one row.
        expect(focused()).toBe(row('Fidough'));
        await down();
        await m.settle();
        expect(focused()).toBe(row('Truffle'));
        // The cursor reaches one that cannot come, so its reason is read out; a press on it does nothing.
        await down();
        await m.settle();
        expect(focused()).toBe(row('Mewtwo'));
        await go();
        expect(m.dialogs.hasOpenDialogs()).toBe(true);
        const up = () => (by === 'keyboard' ? press('ArrowUp') : m.pad('pmdDialogUp'));
        await walkTo(m, up, () => focused() === row('Truffle'), 4);
        await go();
        expect(m.dialogs.hasOpenDialogs()).toBe(false);
        expect(at('army-picker-offer-own:b')).toBe(true);
        await walkTo(m, down, () => at('army-picker-confirm'));
        // Past the moment in which a Confirm just made ready answers no press.
        const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000);
        onTestFinished(() => now.mockRestore());
        await go();
        expect(m.run.receipt()!.run.army.map(a => a.own?.id)).toEqual(['b']);
    });

    it('the pad\'s B leaves the roster with nothing and the focus back on the button', async () => {
        onTestFinished(makeElementsVisible());
        const m = await mount();
        await m.click('army-picker-own');
        await m.pad('pmdDialogCancel');
        expect(m.dialogs.hasOpenDialogs()).toBe(false);
        expect(at('army-picker-own')).toBe(true);
        expect(offers()).toHaveLength(3);
        expect(m.run.phase()).toBe('starter');
    });

    it('one that can no longer come at Confirm is refused aloud, and its card goes', async () => {
        const m = await mount();
        await m.click('army-picker-own');
        row('Truffle').click();
        await m.settle();
        m.save.roster = m.save.roster.filter(e => e.id !== 'b');
        await m.click('army-picker-confirm');
        await m.settle();
        expect(m.run.phase()).toBe('starter');
        expect(q('colosseum-refusal')!.textContent).toBe("That pick isn't on offer.");
        expect(offers()).toEqual(['o0', 'o1', 'o2']);
        expect(picked()).toEqual([]);
        expect(q('army-picker-own-count')!.textContent).toBe('1 can come now');
    });

    it('a roster that cannot be read leaves the count off, and the dialog says so', async () => {
        const m = await mount();
        m.save.broken = true;
        await toRecruit(m);
        expect(q('army-picker-own')).not.toBeNull();
        expect(q('army-picker-own-count')).toBeNull();
        await m.click('army-picker-own');
        expect(q('own-pokemon-notice')!.textContent).toBe("Your Pokémon couldn't be read. Close this and try again.");
    });

    it('works in the sheet on a phone held upright, and the card outlives the phone being turned', async () => {
        const portrait = signal(true);
        const m = await mount({
            extra: [{ provide: TouchDeviceService, useValue: { isPortraitTouch: portrait, isPhoneSideways: signal(false), isTouchDevice: signal(true) } }],
        });
        // Not the top bar's pane, a row of its own over the sheet.
        const sheet = () => [...document.querySelectorAll('.pmd-band-sheet-pane')].find(p => !p.querySelector('.colosseum-bar')) ?? null;
        expect(sheet()!.contains(q('army-picker-own'))).toBe(true);
        await m.click('army-picker-own');
        row('Truffle').click();
        await m.settle();
        expect(sheet()!.contains(q('army-picker-offer-own:b'))).toBe(true);
        expect(at('army-picker-offer-own:b')).toBe(true);
        portrait.set(false);
        await m.settle();
        expect(sheet()).toBeNull();
        expect(picked()).toEqual(['own:b']);
        // Turned with the pick made, the focus is on Confirm, as for any other pick.
        expect(at('army-picker-confirm')).toBe(true);
    });
});
