import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import { enInstant } from '../../../../../testing/en-pack';
import { esInstant } from '../../../../../testing/es-pack';
import { RELEASED_EXPEDITION_ROW, RELEASED_PIT_ROW } from '../../../../../testing/parked-rows.fixture';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { runDisplayName } from '../../../story/config/run-display-name';

/**
 * The gate's question about a saved run, on screen (owner 2026-12-27): it
 * starts on "Set out", which the player had just chosen, and the press that
 * chose it answers nothing. Over the real `DialogService` and prompt; which
 * entries ask it, alone and as host, is `saved-run-entries.spec.ts`.
 */

const CONFIRM = 'pmdDialogConfirm';
const OPENED = 50_000;
const LATER = OPENED + BALANCE.confirmGraceMs * 3;
const TARGET = 'tiny-woods';

type Instant = (key: string, params?: Record<string, unknown>) => string;

const SAVED: readonly [string, PmdRunState, string, string][] = [
    [
        'a Pit run', RELEASED_PIT_ROW,
        'You have a saved run on B1050F of {{dungeon}}, with its bag (items: 61). It will wait for you. Go back to it now?',
        'Tienes una expedición guardada en el S1050 de {{dungeon}}, con su bolsa (objetos: 61). Te estará esperando. ¿Volver a ella ahora?',
    ],
    [
        'an expedition', RELEASED_EXPEDITION_ROW,
        'Your team is still on B3F of {{dungeon}}, with the bag it carried in (items: 8). Go back to it first?',
        'Tu equipo sigue en el S3 de {{dungeon}}, con la bolsa que llevó (objetos: 8). ¿Volver allí primero?',
    ],
];

describe.each(SAVED)('the question about %s saved elsewhere', (_name, row, english, spanish) => {
    const pad = new Subject<{ action: string; type: 'down' | 'up' }>();
    const press = (type: 'down' | 'up') => pad.next({ action: CONFIRM, type });
    let now = OPENED;
    let offsetWidth: PropertyDescriptor;

    beforeEach(() => {
        now = OPENED;
        vi.spyOn(Date, 'now').mockImplementation(() => now);
        // jsdom lays nothing out, and the focus trap skips what has no width
        offsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')!;
        Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 1 });
        TestBed.configureTestingModule({
            providers: [
                { provide: LibGamepadService, useValue: { registerAction: () => undefined, unregisterAction: () => undefined, buttonEvents: () => pad.asObservable() } },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: TranslationService, useValue: { instant: enInstant } },
            ],
        });
        // The pad is followed from the start, as in the game
        TestBed.inject(DialogService);
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
        Object.defineProperty(HTMLElement.prototype, 'offsetWidth', offsetWidth);
        vi.restoreAllMocks();
    });

    async function settle(): Promise<void> {
        TestBed.tick();
        await new Promise(resolve => setTimeout(resolve, 0));
        TestBed.tick();
    }

    const nameOf = (id: string, instant: Instant) => runDisplayName(id, { boss: 'Kyogre', dexNo: 382, sourceDungeonId: 'mt-thunder' }, key => instant(key));

    async function ask(instant: Instant = enInstant) {
        const resumed = vi.fn();
        const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            db: { listRunStates: async () => [row] },
            storyState: { hasBeat: async () => false },
            storyText: instant,
            runDisplayName: (id: string) => nameOf(id, instant),
            dialogService: TestBed.inject(DialogService),
            resumeParkedRun: resumed,
        });
        const answered = vi.fn();
        void (HubWorldScene.prototype as unknown as { offerUnfinishedRunFirst: (id: string) => Promise<boolean> })
            .offerUnfinishedRunFirst.call(hub, TARGET).then(answered);
        await settle();
        const buttons = [...document.querySelectorAll<HTMLButtonElement>('cdk-dialog-container .actions button')];
        return { resumed, answered, buttons };
    }

    const key = (type: 'keydown' | 'keyup', k: string, repeat = false) => {
        const event = new KeyboardEvent(type, { key: k, repeat, bubbles: true, cancelable: true });
        document.activeElement!.dispatchEvent(event);
        return event;
    };

    it.each<[string, Instant, string]>([['English', enInstant, english], ['Spanish', esInstant, spanish]])(
        'says what waits, in %s, and starts on Set out with the buttons in their order', async (_language, instant, words) => {
            const { buttons } = await ask(instant);
            const saved = nameOf(row.dungeonId, instant);
            expect(document.querySelector('cdk-dialog-container .body')!.textContent!.trim()).toBe(words.replace('{{dungeon}}', saved));
            expect(buttons.map(button => button.textContent!.trim())).toEqual([
                instant('story.hub.parked.unfinished.resume', { dungeon: saved }),
                instant('story.hub.parked.unfinished.proceed', { target: nameOf(TARGET, instant) }),
            ]);
            expect(document.activeElement).toBe(buttons[1]);
            expect(document.querySelector('cdk-dialog-container')!.getAttribute('role')).toBe('alertdialog');
        });

    it('an A held or tapped from the dialog before answers nothing; a fresh one sets out', async () => {
        press('down');
        const { answered, resumed } = await ask();
        now = LATER;
        press('down'); // the pad's auto-repeat
        press('up');
        await settle();
        expect(answered).not.toHaveBeenCalled();
        press('down');
        await vi.waitFor(() => expect(answered).toHaveBeenCalledExactlyOnceWith(false));
        expect(resumed).not.toHaveBeenCalled();
    });

    it('a second quick A answers nothing', async () => {
        const { answered } = await ask();
        now = OPENED + BALANCE.confirmGraceMs - 1;
        press('down');
        press('up');
        await settle();
        expect(answered).not.toHaveBeenCalled();
    });

    it('nor does Enter or Space, quick or held; a fresh one is let through', async () => {
        await ask();
        now = OPENED + 10;
        expect(key('keydown', 'Enter').defaultPrevented).toBe(true);
        now = LATER;
        expect(key('keydown', 'Enter', true).defaultPrevented).toBe(true);
        expect(key('keyup', ' ').defaultPrevented).toBe(true);
        expect(key('keydown', 'Enter').defaultPrevented).toBe(false);
        expect(key('keydown', ' ').defaultPrevented).toBe(false);
        expect(key('keyup', ' ').defaultPrevented).toBe(false);
    });

    it('Resume goes back to the saved run', async () => {
        const { answered, resumed, buttons } = await ask();
        buttons[0].click();
        await vi.waitFor(() => expect(answered).toHaveBeenCalledExactlyOnceWith(true));
        expect(resumed).toHaveBeenCalledExactlyOnceWith(row);
    });
});
