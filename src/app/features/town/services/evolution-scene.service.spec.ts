import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../testing/en-pack';
import { BALANCE } from '../../../shared/config/balance.config';
import { fakeSpriteResponse } from '../../dungeon/lib/dungeon-player/sprite-still.testing';
import { BattleSfxService } from '../../../core/services/battle-sfx/battle-sfx.service';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { EvolutionSceneService } from './evolution-scene.service';

const charmander: PmdRosterEntry = {
    id: 'c',
    species: 'Charmander',
    dexNo: 4,
    level: 16,
    xp: 0,
    moves: [],
    partySlot: 0,
    isBossRecruit: false,
    recruitedAt: '2026-09-01T00:00:00.000Z',
    shiny: true,
};

/**
 * The scene as a player meets it: a real CDK dialog through the real
 * `DialogService`. Keyboard walk-through: focus lands on the one control as
 * it opens, Escape does not close it out from under the player (it skips),
 * and the pad's B is a skip, not the dialog's Back.
 */
describe('EvolutionSceneService', () => {
    function tick(): void {
        TestBed.inject(ApplicationRef).tick();
    }
    function advance(): HTMLButtonElement {
        return document.querySelector<HTMLButtonElement>('[data-evolution-advance]')!;
    }
    function key(name: string): void {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
        document.activeElement!.dispatchEvent(new KeyboardEvent('keyup', { key: name, bubbles: true }));
    }
    async function wait(ms: number): Promise<void> {
        await vi.advanceTimersByTimeAsync(ms);
        tick();
    }

    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubGlobal('fetch', vi.fn(fakeSpriteResponse));
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: BattleSfxService, useValue: { play: vi.fn(async () => undefined), playAsset: vi.fn(async () => undefined) } },
            ],
        });
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('opens on the Skip button, skips on Escape, and closes on Enter with "skipped"', async () => {
        const done = TestBed.inject(EvolutionSceneService).playRoster(charmander, { ...charmander, species: 'Charmeleon', dexNo: 5 });
        tick();
        await wait(0);
        await wait(0);

        const button = advance();
        expect(button).not.toBeNull();
        expect(document.activeElement).toBe(button);
        expect(button.textContent).toContain('Skip');
        // The pane's only control (the frame's X is off: the scene answers Escape itself).
        // Counted by kind, not tabindex: jsdom has no layout, so the CDK's
        // focus call parks a tabindex="-1" on the button that a browser never needs.
        const pane = document.querySelector('cdk-dialog-container')!;
        expect(pane.querySelectorAll('button')).toHaveLength(1);
        expect(pane.querySelectorAll('a[href], input, select, textarea, [tabindex="0"]')).toHaveLength(0);

        await wait(BALANCE.confirmGraceMs);
        key('Escape');
        tick();
        expect(document.querySelector('cdk-dialog-container')).not.toBeNull();
        expect(advance().textContent).toContain('Continue');
        expect(document.activeElement).toBe(advance());

        await wait(BALANCE.confirmGraceMs);
        key('Enter');
        await expect(done).resolves.toBe('skipped');
        tick();
        expect(document.querySelector('[data-evolution-advance]')).toBeNull();
    });

    it("words a roster member's change of form as one (#6651), and an evolution by default", async () => {
        const lycanroc: PmdRosterEntry = { ...charmander, species: 'Lycanroc', dexNo: 745 };
        const scene = TestBed.inject(EvolutionSceneService);
        const line = () => document.querySelector('cdk-dialog-container .line')?.textContent?.trim();

        const changed = scene.playRoster(lycanroc, { ...lycanroc, species: 'Lycanroc-Dusk' }, 'form');
        tick();
        await wait(0);
        await wait(0);
        expect(line()).toBe('Lycanroc is changing form!');
        TestBed.inject(DialogService).closeAll();
        await changed;
        tick();

        const evolved = scene.playRoster(charmander, { ...charmander, species: 'Charmeleon', dexNo: 5 });
        tick();
        await wait(0);
        await wait(0);
        expect(line()).toBe('What? Charmander is evolving!');
        TestBed.inject(DialogService).closeAll();
        await evolved;
    });

    it("is driven to the end by the pad alone: B skips, A continues", async () => {
        const done = TestBed.inject(EvolutionSceneService).play({ from: { species: 'Bulbasaur' }, to: { species: 'Ivysaur' } });
        tick();
        await wait(0);
        await wait(0);
        const pad = TestBed.inject(LibGamepadService);
        const press = (button: number) => {
            pad.setVirtualButton(button, true);
            pad.setVirtualButton(button, false);
        };

        await wait(BALANCE.confirmGraceMs);
        press(LibGamepadButton.B);
        tick();
        expect(document.querySelector('cdk-dialog-container')).not.toBeNull();
        expect(advance().textContent).toContain('Continue');

        await wait(BALANCE.confirmGraceMs);
        press(LibGamepadButton.A);
        await expect(done).resolves.toBe('skipped');
    });
});
