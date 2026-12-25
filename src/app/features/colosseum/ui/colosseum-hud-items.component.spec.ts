import { signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import {
    ColosseumHudStore,
    type ColosseumHudActions,
    type ColosseumWatch,
    type ItemPouchChoice,
    type ItemTargetChoice,
} from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * Seeds and orbs from the HUD (doc 64 §4.3 S5): the top bar's Items button
 * names the key AND the pad button, the item key (U) asks for the panel at
 * the next turn boundary, and the panel the bout pauses on offers the pouch,
 * then the targets, every choice a lib button. Escape backs out a step at a
 * time. The scene is the actions' far end; here it records what was asked.
 */

const SIDE = { standing: 3, total: 3, hp: 90, maxHp: 90 };
const WATCH: ColosseumWatch = { title: 'Bout 1', turn: 4, turnLimit: 40, backed: 'red', red: SIDE, blue: SIDE, speed: 1, exhibition: false };

interface Asked {
    toggles: number;
    picks: ItemPouchChoice[];
    targets: ItemTargetChoice[];
}

function mount(): { fixture: ComponentFixture<ColosseumHudComponent>; store: ColosseumHudStore; asked: Asked; root: HTMLElement } {
    TestBed.configureTestingModule({
        // ngx-translate for the move preview card the HUD always mounts.
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly(), padFamily: signal('xbox').asReadonly() } },
            {
                provide: ColosseumRunService,
                useValue: {
                    receipt: signal(null), money: signal(500), nextMatchup: () => null, phase: () => null, book: () => 'open', refusal: () => null,
                    gateOpen: () => true, dailyStatus: () => 'open', dailyToday: () => null, dailyLatest: () => null, dailyBest: () => null,
                },
            },
        ],
    });
    const store = TestBed.inject(ColosseumHudStore);
    const asked: Asked = { toggles: 0, picks: [], targets: [] };
    store.bind({
        itemToggle: () => asked.toggles++,
        itemPick: (choice: ItemPouchChoice) => asked.picks.push(choice),
        itemTarget: (choice: ItemTargetChoice) => asked.targets.push(choice),
        itemPreview: () => undefined,
    } as Partial<ColosseumHudActions> as ColosseumHudActions);
    store.setStage('watching');
    store.setWatch(WATCH);
    store.setItems({ available: true, pending: false, used: 0, cap: 2 });
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();
    return { fixture, store, asked, root: fixture.nativeElement as HTMLElement };
}

const button = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-testid=colosseum-items-toggle]');

function key(k: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    return event;
}

describe('ColosseumHudComponent — seeds and orbs', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it('the Items button names the key and the pad button, and the click and U both ask for the panel', () => {
        const { fixture, store, asked, root } = mount();
        expect(button(root)?.textContent?.trim()).toBe('Items (U / Left bumper (LB))');
        expect(button(root)?.classList).toContain('lib-game-btn');
        expect(root.querySelector('[data-testid=colosseum-items-status]')?.textContent).toContain('2 item uses left this bout');
        button(root)!.click();
        key('u');
        expect(asked.toggles).toBe(2);
        // The scene says it is pending: the button reads pressed.
        store.setItems({ available: true, pending: true, used: 0, cap: 2 });
        fixture.detectChanges();
        expect(button(root)?.getAttribute('aria-pressed')).toBe('true');
        expect(root.querySelector('[data-testid=colosseum-items-status]')?.textContent).toContain('Item next turn');
    });

    it('says so when the cap is reached, or the pouch is empty', () => {
        const { fixture, store, root } = mount();
        store.setItems({ available: false, pending: false, used: 2, cap: 2 });
        fixture.detectChanges();
        expect(root.querySelector('[data-testid=colosseum-items-status]')?.textContent).toContain('No more items this bout');
        expect(button(root)?.getAttribute('aria-disabled')).toBe('true');
        store.setItems({ available: false, pending: false, used: 0, cap: 2 });
        fixture.detectChanges();
        expect(root.querySelector('[data-testid=colosseum-items-status]')?.textContent).toContain('Pouch empty');
    });

    it('the paused panel offers the pouch, then the targets; Escape backs out a step at a time', async () => {
        const { fixture, store, asked, root } = mount();
        store.setItem({ phase: 'pouch', turn: 0, stacks: [{ item: 'blast_seed', count: 2 }, { item: 'slumber_orb', count: 1 }], used: 0, cap: 2 });
        fixture.detectChanges();
        await fixture.whenStable();
        const panel = root.querySelector<HTMLElement>('[data-testid=colosseum-items]')!;
        expect(panel.textContent).toContain('Use an item');
        expect(panel.textContent).toContain('At the bell');
        const first = root.querySelector<HTMLButtonElement>('[data-testid=colosseum-items-stack-0]')!;
        expect(first.textContent).toContain('Blast Seed');
        expect(first.textContent).toContain('×2');
        expect(first.classList).toContain('lib-game-btn');
        // The keys line names the real keys, the item key among them.
        expect(root.querySelector('[data-testid=colosseum-items-keys]')?.textContent).toContain('U asks again next turn');
        // While the panel is up the Items button stands down.
        expect(button(root)?.disabled).toBe(true);
        first.click();
        expect(asked.picks).toEqual(['blast_seed']);
        expect(key('Escape').defaultPrevented).toBe(true);
        expect(asked.picks).toEqual(['blast_seed', null]);

        store.setItem({
            phase: 'target',
            turn: 3,
            item: 'slumber_orb',
            targets: [{ id: 'b0', n: 1, species: 'Rattata', label: 'Rattata', hp: 20, maxHp: 30, reach: 3 }],
        });
        fixture.detectChanges();
        const target = root.querySelector<HTMLButtonElement>('[data-testid=colosseum-items-target-0]')!;
        expect(target.textContent).toContain('Rattata');
        expect(target.textContent).toContain('reaches 3');
        target.click();
        expect(asked.targets).toEqual(['b0']);
        key('Escape');
        expect(asked.targets).toEqual(['b0', 'back']);
        root.querySelector<HTMLButtonElement>('[data-testid=colosseum-items-cancel]')!.click();
        expect(asked.targets).toEqual(['b0', 'back', null]);
    });
});
