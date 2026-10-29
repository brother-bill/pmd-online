import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { enTranslation } from '../../../../../testing/fakes/translation';
import { ColosseumHudStore, type ColosseumHudActions } from '../../../../core/services/colosseum/colosseum-hud.store';
import { ColosseumRunService } from '../../../../core/services/colosseum/colosseum-run.service';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import type { PmdProfile } from '../../../../core/services/database/database.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { BALANCE } from '../../../config/balance.config';
import { copiesCap } from '../../../lib/colosseum/colosseum-army';
import { bankFileName } from '../../../lib/colosseum/colosseum-bank';
import { colosseumSimVersion } from '../../../lib/colosseum/colosseum-fingerprint';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * The HUD on the v2 run (doc 64 v2), against the real run service over the
 * shipped bank: the start panel says the run is free, the army picker takes
 * the draft (and hides the column), the next bout's panel scouts both sides
 * and offers To the sand or Cash out, a recruit can be skipped, and the
 * muster's − and + hold every reinforcement to a squad with room. The
 * scene's part (the sand, the placement) is stubbed: `toSand` only records.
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
    root: HTMLElement;
    run: ColosseumRunService;
    store: ColosseumHudStore;
    sand: number[];
    settle: () => Promise<void>;
}

let profile: PmdProfile;

async function mount(): Promise<Mounted> {
    const bank = readFileSync(join(process.cwd(), 'public/colosseum', bankFileName(colosseumSimVersion())), 'utf8');
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(bank, { status: 200 })));
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
        if (array instanceof Int32Array) array.fill(20261029);
        return array;
    });
    profile = { money: 777, settings: {} } as unknown as PmdProfile;
    TestBed.configureTestingModule({
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly() } },
            { provide: PortraitLoaderService, useValue: portraits },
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
        draft: picks => run.draft(picks),
        recruit: choice => run.recruit(choice),
        muster: adds => run.muster(adds),
        spoils: (pick, replace) => run.spoils(pick, replace),
        buyStall: (pick, replace) => run.buyStall(pick, replace),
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
    return { fixture, root: fixture.nativeElement as HTMLElement, run, store, sand, settle };
}

const q = <T extends HTMLElement = HTMLElement>(root: HTMLElement, id: string) => root.querySelector<T>(`[data-testid="${id}"]`);
const panelPhase = (root: HTMLElement) => q(root, 'colosseum-panel')?.getAttribute('data-phase') ?? null;

/** Pick the draft's first three offers in the picker and confirm. */
async function draft(m: Mounted): Promise<void> {
    for (const i of [0, 1, 2]) q<HTMLButtonElement>(m.root, `army-picker-offer-d${i}`)!.click();
    m.fixture.detectChanges();
    q<HTMLButtonElement>(m.root, 'army-picker-confirm')!.click();
    await m.settle();
}

describe('ColosseumHudComponent — the army run (doc 64 v2)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('starts free, drafts in the picker with bout 1 beside it, then scouts the bout', async () => {
        const m = await mount();
        expect(panelPhase(m.root)).toBe('start');
        expect(q(m.root, 'colosseum-panel')!.textContent).toContain('Entry is free');
        q<HTMLButtonElement>(m.root, 'colosseum-start')!.click();
        await m.settle();
        expect(m.run.money()).toBe(777);

        // The picker takes the column's place for the draft.
        expect(q(m.root, 'colosseum-panel')).toBeNull();
        const picker = q(m.root, 'colosseum-picker')!;
        expect(picker.getAttribute('data-phase')).toBe('draft');
        expect(picker.querySelectorAll('[data-testid^="army-picker-offer-"]')).toHaveLength(BALANCE.colosseum.draftOffers);
        expect(picker.querySelector('[data-column="opponent"]')).not.toBeNull();
        expect(q(m.root, 'colosseum-recruit-skip')).toBeNull();
        // The first offer takes focus, so the pad and the keyboard land on the pick.
        expect(document.activeElement?.getAttribute('data-testid')).toBe('army-picker-offer-d0');
        expect(q(m.root, 'colosseum-hearts')!.textContent).toContain(`Hearts ${BALANCE.colosseum.hearts} of ${BALANCE.colosseum.hearts}`);

        await draft(m);
        expect(m.run.receipt()!.run.army).toHaveLength(BALANCE.colosseum.draftPicks);
        expect(q(m.root, 'colosseum-picker')).toBeNull();
        expect(panelPhase(m.root)).toBe('place');
        expect(q(m.root, 'colosseum-scout-blue')).not.toBeNull();
        expect(q(m.root, 'colosseum-scout-red')!.textContent).toContain('Your army');
        expect(q(m.root, 'colosseum-prize')!.textContent).toContain(`${BALANCE.colosseum.prizes[0]} P`);
        expect(document.activeElement?.getAttribute('data-testid')).toBe('colosseum-to-sand');
        q<HTMLButtonElement>(m.root, 'colosseum-to-sand')!.click();
        await m.settle();
        expect(m.sand).toEqual([0]);
    });

    it('a recruit can be skipped, and the muster holds every reinforcement to a squad with room', async () => {
        const m = await mount();
        q<HTMLButtonElement>(m.root, 'colosseum-start')!.click();
        await m.settle();
        await draft(m);
        // Play bout 1 off-screen: seal and settle on the service's own replay.
        expect(await m.run.startBout()).toBe(true);
        expect(await m.run.settle(m.run.receipt()!.boutRecord!.seed)).toBe(true);
        await m.settle();
        const picker = q(m.root, 'colosseum-picker')!;
        expect(picker.getAttribute('data-phase')).toBe('recruit');
        q<HTMLButtonElement>(m.root, 'colosseum-recruit-skip')!.click();
        await m.settle();

        // Skipped: every free slot goes to reinforcements (bout 2's cap is 6, three drafted).
        expect(panelPhase(m.root)).toBe('muster');
        const left = () => q(m.root, 'colosseum-muster-left')!.textContent!.trim();
        expect(left()).toBe('Every reinforcement has a squad.');
        q<HTMLButtonElement>(m.root, 'colosseum-muster-less-0')!.click();
        m.fixture.detectChanges();
        expect(left()).toBe('1 still to place.');
        // Continue waits for every reinforcement to have a squad.
        q<HTMLButtonElement>(m.root, 'colosseum-muster-done')!.click();
        await m.settle();
        expect(m.run.phase()).toBe('muster');
        // A squad already at the copies cap for this bout cannot take it.
        expect(copiesCap(BALANCE.colosseum.armyCap[1]!)).toBe(2);
        const more1 = q<HTMLButtonElement>(m.root, 'colosseum-muster-more-1')!;
        expect(more1.getAttribute('aria-disabled')).toBe('true');
        more1.click();
        m.fixture.detectChanges();
        expect(left()).toBe('1 still to place.');
        q<HTMLButtonElement>(m.root, 'colosseum-muster-more-0')!.click();
        m.fixture.detectChanges();
        expect(left()).toBe('Every reinforcement has a squad.');
        q<HTMLButtonElement>(m.root, 'colosseum-muster-done')!.click();
        await m.settle();
        expect(m.run.receipt()!.run.army.map(s => s.count)).toEqual([2, 2, 2]);
        expect(m.run.phase()).not.toBe('muster');
    });

    it('Cash out on the next bout\'s panel pays the purse and returns to the start', async () => {
        const m = await mount();
        q<HTMLButtonElement>(m.root, 'colosseum-start')!.click();
        await m.settle();
        await draft(m);
        q<HTMLButtonElement>(m.root, 'colosseum-cashout')!.click();
        await m.settle();
        expect(m.run.receipt()).toMatchObject({ paid: true, run: { endReason: 'cashOut', payout: 0 } });
        expect(panelPhase(m.root)).toBe('start');
        expect(q(m.root, 'colosseum-last-run')!.textContent).toContain('Cashed out: 0 P paid out.');
    });
});
