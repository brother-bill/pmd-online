import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { InputDeviceService, type InputDevice } from '../../../core/services/input/input-device.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { ColosseumHudStore, type ColosseumHopPrompt, type ColosseumHudActions, type ColosseumItemPrompt, type ColosseumWatch } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * The bout's panels on a phone held upright (doc 64 polish, finding 1): the
 * result, the Kit and the Log, taking control and the items are sheets in the
 * band under the canvas, one in front at a time, and so is the playing bout's
 * scoreboard with the pause card, under the top bar's own row. The run's steps and the
 * picker are `colosseum-hud-run.component.spec.ts`'s, the placement its own
 * spec's; the sizes and the reach are `ui-scale-probe.spec.ts`'s, in a browser.
 */

const SIDE = { standing: 1, total: 1, hp: 90, maxHp: 90 };
const WATCH: ColosseumWatch = { title: 'Bout 1', turn: 1, turnLimit: 40, backed: 'red', red: SIDE, blue: SIDE, speed: 1, exhibition: false };
const FOE = { id: 'b0', species: 'Meowth', label: 'Meowth', hp: 30, maxHp: 30, reach: 'hit', distance: 1, face: 'right' } as const;
const ORDER: ColosseumHopPrompt = {
    phase: 'order',
    turn: 1,
    pilot: { id: 'r0', species: 'Machop', label: 'Machop', hp: 30, maxHp: 30 },
    moves: [{ move: 'Tackle', usable: true, pp: 1, self: false, targets: [FOE] }],
    facing: 'right',
    canSwitch: false,
};
const POUCH: ColosseumItemPrompt = { phase: 'pouch', turn: 0, stacks: [{ item: 'blast_seed', count: 1 }], used: 0, cap: 2 };

const panes = () => [...document.querySelectorAll<HTMLElement>('.pmd-band-sheet-pane')];
/** The sheets, without the top bar's row. */
const pane = () => panes().filter(p => !p.querySelector('.colosseum-bar'));
const at = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const inSheet = (id: string) => pane().some(p => p.contains(at(id)));
/** The sheets not stepped aside. */
const shown = () => pane().filter(p => p.querySelector('.colosseum-sheet:not(.away)'));

function mount(upright = true, using: InputDevice = 'touch') {
    const portrait = signal(upright);
    const cancelled: unknown[] = [];
    TestBed.configureTestingModule({
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal(using).asReadonly(), padFamily: signal('xbox').asReadonly() } },
            { provide: TouchDeviceService, useValue: { isPortraitTouch: portrait, isPhoneSideways: signal(false), isTouchDevice: signal(true) } },
            {
                provide: ColosseumRunService,
                useValue: { receipt: signal(null), money: signal(500), nextMatchup: () => null, phase: () => null, book: () => 'open', refusal: () => null },
            },
        ],
    });
    const store = TestBed.inject(ColosseumHudStore);
    store.bind({
        hopPreview: () => undefined,
        hopAimHits: () => [],
        itemPreview: () => undefined,
        itemPick: (choice: unknown) => cancelled.push(choice),
    } as Partial<ColosseumHudActions> as ColosseumHudActions);
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    const settle = async () => {
        for (let i = 0; i < 3; i++) {
            fixture.detectChanges();
            await fixture.whenStable();
        }
    };
    const watch = async () => {
        store.setStage('watching');
        store.setWatch(WATCH);
        await settle();
    };
    const win = async () => {
        store.setSettled({ bout: 0, matchupId: 'spec', winner: 'red', outcome: 'win', prize: 50 });
        store.setStage('settled');
        await settle();
    };
    return { store, settle, watch, win, portrait, cancelled, root: fixture.nativeElement as HTMLElement };
}

describe('ColosseumHudComponent: sheets on a phone held upright', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it('puts the result there, Continue focused, in the scoreboard\'s place', async () => {
        const m = mount();
        await m.watch();
        expect(shown()).toHaveLength(1);
        expect(inSheet('colosseum-scoreboard')).toBe(true);
        await m.win();
        expect(at('colosseum-scoreboard')).toBeNull();
        expect(shown()).toHaveLength(1);
        expect(inSheet('colosseum-result')).toBe(true);
        expect(document.activeElement).toBe(at('colosseum-continue'));
    });

    it('draws none anywhere else', async () => {
        const m = mount(false);
        await m.watch();
        m.store.setHop(ORDER);
        m.store.togglePanel('log');
        await m.settle();
        expect(panes()).toHaveLength(0);
        for (const id of ['colosseum-hop', 'colosseum-scoreboard', 'colosseum-topbar-strip']) expect(m.root.contains(at(id)), id).toBe(true);
        expect(at('colosseum-hop')!.closest('.hop-wrap')!.classList).not.toContain('away');
        // The prompt leaves an open Log alone where there is room for both.
        expect(m.store.panel()).toBe('log');
        expect(document.querySelectorAll('app-move-preview')).toHaveLength(1);
    });

    it('a prompt the bout waits on closes the Log over it and takes the focus', async () => {
        const m = mount();
        await m.watch();
        at('colosseum-log-toggle')!.focus();
        m.store.togglePanel('log');
        await m.settle();
        expect(inSheet('colosseum-log')).toBe(true);
        m.store.setItem(POUCH);
        await m.settle();
        expect(m.store.panel()).toBeNull();
        expect(shown()).toHaveLength(1);
        expect(document.activeElement).toBe(at('colosseum-items-stack-0'));
    });

    it('leaves nothing over the picture: the bar is a row of its own, the scoreboard a sheet with the pause card under it', async () => {
        const m = mount();
        await m.watch();
        const overPicture = () => m.root.querySelectorAll('button, .strip, .panel');
        expect(overPicture()).toHaveLength(0);
        expect(panes()[0]!.querySelector('.colosseum-bar')!.contains(at('colosseum-pause-toggle'))).toBe(true);
        m.store.setPaused(true);
        await m.settle();
        expect(overPicture()).toHaveLength(0);
        expect(document.querySelectorAll('[data-testid="colosseum-paused"]')).toHaveLength(1);
        expect(shown()[0]!.contains(at('colosseum-paused'))).toBe(true);
        expect(shown()[0]!.contains(at('colosseum-speed-3'))).toBe(true);
        expect(document.activeElement).toBe(at('colosseum-resume'));
    });

    it('the scoreboard steps aside for the Kit and for a prompt, and comes back after each', async () => {
        const m = mount();
        await m.watch();
        const board = () => at('colosseum-scoreboard')!.closest('.colosseum-sheet')!.classList.contains('away');
        expect(board()).toBe(false);
        m.store.togglePanel('kit');
        await m.settle();
        expect(board()).toBe(true);
        m.store.togglePanel(null);
        m.store.setItem(POUCH);
        await m.settle();
        expect(board()).toBe(true);
        m.store.setItem(null);
        await m.settle();
        expect(board()).toBe(false);
    });

    it.each([
        ['paused', 'colosseum-resume'],
        ['playing', 'colosseum-pause-toggle'],
    ] as const)('turning the phone with a bout %s keeps the focus on %s', async (state, id) => {
        const m = mount();
        await m.watch();
        m.store.setPaused(state === 'paused');
        await m.settle();
        for (const upright of [false, true]) {
            m.portrait.set(upright);
            await m.settle();
            expect(inSheet(id) || panes().some(p => p.contains(at(id))), `upright: ${upright}`).toBe(upright);
            expect(document.activeElement, `upright: ${upright}`).toBe(at(id));
        }
    });

    it('the Kit opened over a prompt is in front until it closes, by its own Close', async () => {
        const m = mount();
        await m.watch();
        m.store.setItem(POUCH);
        await m.settle();
        at('colosseum-kit-toggle')!.click();
        await m.settle();
        expect(shown()).toHaveLength(1);
        expect(shown()[0]!.contains(at('colosseum-kit-panel'))).toBe(true);
        expect(document.activeElement).toBe(at('colosseum-kit-close'));
        at('colosseum-kit-close')!.click();
        await m.settle();
        expect(shown()[0]!.contains(at('colosseum-items'))).toBe(true);
        at('colosseum-items-cancel')!.click();
        expect(m.cancelled).toEqual([null]);
    });

    it.each([
        ['touch', true],
        ['keyboard', false],
    ] as const)('an order opens by %s with the move card hidden: %s, since it lies over the arena there', async (using, hidden) => {
        const m = mount(true, using);
        await m.watch();
        m.store.setHop(ORDER);
        await m.settle();
        expect(document.activeElement).toBe(at('colosseum-hop-move-0'));
        expect(inSheet('move-preview')).toBe(true);
        expect(at('move-preview')!.hasAttribute('hidden')).toBe(hidden);
    });

    it.each(['result', 'kit'] as const)('turning the phone keeps the focus on the %s', async what => {
        const m = mount();
        await m.win();
        if (what === 'kit') {
            at('colosseum-kit-toggle')!.click();
            await m.settle();
        }
        const id = what === 'kit' ? 'colosseum-kit-close' : 'colosseum-continue';
        for (const upright of [false, true]) {
            m.portrait.set(upright);
            await m.settle();
            expect(inSheet(id), `upright: ${upright}`).toBe(upright);
            expect(document.activeElement, `upright: ${upright}`).toBe(at(id));
        }
    });
});
