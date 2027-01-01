import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { makeElementsVisible } from '../../../../testing/fakes/offset-parent';
import { enTranslation } from '../../../../testing/fakes/translation';
import { FORME_MOVES } from '../../../../testing/forme-move-cases';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import type { ColosseumFighterSpec, ColosseumMatchup } from '../lib/colosseum-types';
import { ColosseumHudStore, type ColosseumHudActions } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * Both teams before a bout (doc 64 polish, finding 11), in the HUD that
 * mounts them, so the keys and the pad go through its own input claim. The
 * sizes are a browser's (`ui-scale-probe.spec.ts` has the phone's).
 */

const ARMY = ['Garchomp', 'Metagross', 'Gyarados', 'Snorlax', 'Tyranitar', 'Gengar'];
const FOES = ['Aerodactyl', 'Ambipom', 'Celebi', 'Magneton', 'Masquerain', 'Ursaring'];
const fighter = (species: string, over: Partial<ColosseumFighterSpec> = {}): ColosseumFighterSpec => ({
    species,
    level: 38,
    moves: ['Tackle', 'Crunch', 'Roar', 'Swift'],
    ...over,
});
const bout = (red: ColosseumFighterSpec[], blue: ColosseumFighterSpec[]): ColosseumMatchup => ({
    id: 'army:spec',
    bout: 5,
    archetype: 'spec',
    red,
    blue,
    pit: { w: 16, h: 10 },
});
const sixes = () => bout(ARMY.map(s => fighter(s)), FOES.map(s => fighter(s)));

const at = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const rows = (side: 'red' | 'blue') => [...at(`colosseum-scout-${side}`)!.querySelectorAll<HTMLButtonElement>('button.row')];
/** Whose moves show, or null. */
const open = () => document.querySelector('.moves')?.closest('[data-species]')?.getAttribute('data-species') ?? null;
const expanded = () => [...rows('red'), ...rows('blue')].filter(r => r.getAttribute('aria-expanded') === 'true');

async function mount(matchup: ColosseumMatchup, upright = false) {
    const next = signal(matchup);
    const pad = new Subject<{ type: 'down' | 'up'; action: string }>();
    const portraits = {
        getManifest: vi.fn(async () => null),
        preloadTraits: vi.fn(async () => undefined),
        buildImageUrl: vi.fn(() => ''),
    };
    TestBed.configureTestingModule({
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly(), padFamily: signal('xbox').asReadonly() } },
            { provide: TouchDeviceService, useValue: { isPortraitTouch: signal(upright), isPhoneSideways: signal(false), isTouchDevice: signal(upright) } },
            { provide: PortraitLoaderService, useValue: portraits },
            {
                provide: LibGamepadService,
                useValue: { registerAction: () => undefined, unregisterAction: () => undefined, buttonEvents: () => pad.asObservable() },
            },
            {
                provide: ColosseumRunService,
                useValue: {
                    receipt: signal(null),
                    money: signal(500),
                    pouch: signal([]),
                    nextMatchup: next,
                    nextOpponent: () => null,
                    ownSeat: () => false,
                    phase: () => 'place',
                    book: () => 'open',
                    refusal: () => null,
                },
            },
        ],
    });
    const store = TestBed.inject(ColosseumHudStore);
    store.bind({} as ColosseumHudActions);
    store.setStage('ready');
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    const settle = async () => {
        for (let i = 0; i < 3; i++) {
            fixture.detectChanges();
            await fixture.whenStable();
        }
    };
    await settle();
    return { next, pad, settle };
}

describe('ColosseumScoutComponent: both teams before a bout', () => {
    let undo: () => void;
    // jsdom lays nothing out, and the walk skips what has no offsetParent.
    beforeEach(() => (undo = makeElementsVisible()));
    afterEach(() => {
        undo();
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it.each(FORME_MOVES)('$move of a $forme is $type in the card beside its moves', async c => {
        const { settle } = await mount(bout([fighter(c.forme, { moves: [c.move] })], [fighter('Aerodactyl')]));
        rows('red')[0].click();
        await settle();
        document.querySelector<HTMLButtonElement>('button.move')!.focus();
        await settle();
        expect(document.querySelector('app-move-preview app-type-chip')!.textContent!.trim()).toBe(c.type);
    });

    it('one a side: your army first, each with its face, name, level and types, and no count', async () => {
        await mount(bout([fighter('Slakoth', { level: 9 })], [fighter('Aerodactyl', { level: 10 })]));
        const teams = [...at('colosseum-scout')!.children];
        expect(teams.map(team => team.querySelector('.team-head')!.textContent)).toEqual(['Your army1 fighter', 'Opponent1 fighter']);
        const [mine, foe] = [rows('red'), rows('blue')];
        expect([mine.length, foe.length]).toEqual([1, 1]);
        expect(foe[0]!.querySelector('.portrait')).not.toBeNull();
        expect(foe[0]!.querySelector('.species')!.textContent).toBe('Aerodactyl');
        expect(foe[0]!.querySelector('.level')!.textContent).toBe('Lv 10');
        expect(foe[0]!.querySelector('.types')!.getAttribute('aria-label')).toBe('Type: Rock / Flying');
        expect(at('colosseum-scout')!.textContent).not.toContain('×');
        expect(open()).toBeNull();
    });

    it('six a side: a row each, side by side, with every move put away', async () => {
        await mount(sixes());
        expect(rows('red').map(r => r.querySelector('.species')!.textContent)).toEqual([...ARMY].sort());
        expect(rows('blue').map(r => r.querySelector('.species')!.textContent)).toEqual(FOES);
        expect(at('colosseum-scout')!.classList).not.toContain('stacked');
        expect(at('colosseum-scout')!.textContent).not.toContain('×');
        expect(document.querySelectorAll('button.move')).toHaveLength(0);
    });

    it('says how many only from two up, and never folds a shiny into its plain double', async () => {
        await mount(
            bout(
                [fighter('Slakoth')],
                [fighter('Zubat'), fighter('Geodude', { level: 7 }), fighter('Zubat', { shiny: true }), fighter('Geodude', { level: 9, moves: ['Rollout'] })],
            ),
        );
        const text = rows('blue').map(r => r.querySelector('.who')!.textContent);
        expect(text).toEqual(['Geodude×2Lv 7–9RockGround', 'ZubatLv 38PoisonFlying', 'ZubatLv 38PoisonFlyingShiny']);
        expect(document.querySelectorAll('[data-testid="colosseum-scout-count"]')).toHaveLength(1);
        rows('blue')[0]!.click();
        TestBed.tick();
        expect([...document.querySelectorAll('button.move')].map(b => b.getAttribute('data-move'))).toEqual(['Tackle', 'Crunch', 'Roar', 'Swift', 'Rollout']);
    });

    it('a pointer opens one Pokémon\'s moves at a time, on either team, and a second press puts them away', async () => {
        const m = await mount(sixes());
        rows('blue')[2]!.click();
        await m.settle();
        expect(open()).toBe('Celebi');
        expect(expanded()).toEqual([rows('blue')[2]]);
        const list = document.getElementById(rows('blue')[2]!.getAttribute('aria-controls')!)!;
        expect(list.getAttribute('aria-label')).toBe('Moves of Celebi');
        expect(list.querySelectorAll('button.move')).toHaveLength(4);

        rows('red')[0]!.click();
        await m.settle();
        expect(open()).toBe('Garchomp');
        expect(expanded()).toHaveLength(1);
        rows('red')[0]!.click();
        await m.settle();
        expect(open()).toBeNull();
        expect(expanded()).toHaveLength(0);
    });

    it('the keyboard walks to a row, and Enter and Space open and close it', async () => {
        const m = await mount(sixes());
        const press = async (key: string) => {
            document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
            await m.settle();
        };
        // The panel opens on To the sand; the walk up meets the last opponent first.
        expect(document.activeElement).toBe(at('colosseum-to-sand'));
        for (let n = 0; n < 10 && document.activeElement !== rows('blue')[5]; n++) await press('ArrowUp');
        expect(document.activeElement).toBe(rows('blue')[5]);
        expect(open()).toBeNull();
        pressActivationKey(document.activeElement as HTMLElement, 'Enter');
        await m.settle();
        expect(open()).toBe('Ursaring');
        // Its moves are the next stops, and focus shows what one does.
        await press('ArrowDown');
        expect(document.activeElement!.getAttribute('data-move')).toBe('Tackle');
        expect(document.querySelector('app-move-preview')!.getAttribute('data-move')).toBe('Tackle');
        await press('ArrowUp');
        pressActivationKey(document.activeElement as HTMLElement, ' ');
        await m.settle();
        expect(open()).toBeNull();
        expect(document.activeElement).toBe(rows('blue')[5]);
    });

    it('the pad walks to a row and A opens it', async () => {
        const m = await mount(sixes());
        const press = async (action: string) => {
            m.pad.next({ type: 'down', action });
            m.pad.next({ type: 'up', action });
            await m.settle();
        };
        for (let n = 0; n < 10 && document.activeElement !== rows('blue')[5]; n++) await press('pmdDialogUp');
        expect(document.activeElement).toBe(rows('blue')[5]);
        await press('pmdDialogConfirm');
        expect(open()).toBe('Ursaring');
        await press('pmdDialogUp');
        await press('pmdDialogConfirm');
        expect(open()).toBe('Masquerain');
    });

    it('a move\'s card stands clear of both teams, and a new bout puts the moves away', async () => {
        const m = await mount(sixes());
        rows('red')[1]!.click();
        await m.settle();
        expect(document.querySelector('button.move')!.closest('[data-move-list]')).toBe(at('colosseum-scout'));
        m.next.set({ ...sixes(), id: 'army:next' });
        await m.settle();
        expect(open()).toBeNull();
    });

    it('stacks the teams on a phone held upright, a move\'s card beside its own list', async () => {
        const m = await mount(sixes(), true);
        expect(at('colosseum-scout')!.classList).toContain('stacked');
        rows('blue')[0]!.click();
        await m.settle();
        expect(document.querySelector('button.move')!.closest('[data-move-list]')!.id).toBe('colosseum-scout-moves');
    });
});
