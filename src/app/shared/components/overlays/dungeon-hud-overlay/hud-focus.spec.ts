import { afterEach, describe, expect, it } from 'vitest';
import {
    HUD_FOCUS_GROUPS,
    hudFocusTarget,
    logLineSpoken,
    nextHudFocusGroup,
    panelLevelUpIndex,
    stepInHudGroup,
} from './hud-focus';
import { entityRef, logLine } from '../../../lib/dungeon/turn-system/log-line';

/** HUD focus mode's groups and the read-aloud filter (doc 69 §6.1-6.2, H7/H8). */
describe('hud-focus (doc 69 §6.2, H7)', () => {
    afterEach(() => (document.body.innerHTML = ''));

    it('finds a roving toolbar’s current item first, then the first enabled button', () => {
        document.body.innerHTML = `
            <div data-hud-group="toolbar">
                <button id="a" tabindex="-1">a</button><button id="b" tabindex="0">b</button>
            </div>
            <div data-hud-group="items"><button id="x" disabled>x</button><button id="y">y</button></div>`;
        expect(hudFocusTarget(document, 'toolbar')?.id).toBe('b');
        expect(hudFocusTarget(document, 'items')?.id).toBe('y');
    });

    it('takes a focusable group box itself (the log), and skips hidden or folded groups', () => {
        document.body.innerHTML = `
            <div data-hud-group="log" tabindex="0" id="log"></div>
            <div data-hud-group="party" class="folded"><button>p</button></div>
            <div data-hud-group="requests" style="display:none"><button>r</button></div>
            <div data-hud-group="moves" hidden><button>m</button></div>`;
        expect(hudFocusTarget(document, 'log')?.id).toBe('log');
        expect(hudFocusTarget(document, 'party')).toBeNull();
        expect(hudFocusTarget(document, 'requests')).toBeNull();
        expect(hudFocusTarget(document, 'moves')).toBeNull();
        expect(hudFocusTarget(document, 'system')).toBeNull();
    });

    it('steps within a group in Tab order, skipping what Tab skips, and stops at either end', () => {
        document.body.innerHTML = `
            <div data-hud-group="party">
                <button id="a">a</button><button id="off" disabled>off</button>
                <button id="r" tabindex="-1">r</button><span hidden><button id="h">h</button></span>
                <button id="b">b</button>
            </div>
            <div data-hud-group="requests"><button id="c">c</button></div>`;
        const el = (id: string) => document.getElementById(id)!;
        expect(stepInHudGroup(el('a'), 1)?.id).toBe('b');
        expect(stepInHudGroup(el('b'), -1)?.id).toBe('a');
        expect(stepInHudGroup(el('b'), 1)).toBeNull();
        expect(stepInHudGroup(el('a'), -1)).toBeNull();
        // Never into the next group, and nothing from outside one
        expect(stepInHudGroup(el('c'), -1)).toBeNull();
        document.body.insertAdjacentHTML('beforeend', '<button id="loose">x</button>');
        expect(stepInHudGroup(el('loose'), 1)).toBeNull();
    });

    it('walks the groups in F6 order, skipping empty ones, and runs out after the last', () => {
        const can = new Set(['toolbar', 'items', 'log']);
        const has = (g: string) => can.has(g);
        expect(nextHudFocusGroup(null, has)).toBe('toolbar');
        expect(nextHudFocusGroup('toolbar', has)).toBe('items');
        expect(nextHudFocusGroup('items', has)).toBe('log');
        expect(nextHudFocusGroup('log', has)).toBeNull();
        expect(HUD_FOCUS_GROUPS[0]).toBe('toolbar');
        expect(HUD_FOCUS_GROUPS.at(-1)).toBe('log');
    });

    it('reads aloud by setting: Important is danger, rewards, level-ups and your own hurt', () => {
        const mine = logLine('dungeon.log.combat.took-damage', { name: entityRef('self', 'Pikachu'), damage: 3 });
        const ally = logLine('dungeon.log.combat.took-damage', { name: entityRef('ally', 'Bulbasaur'), damage: 3 });
        const any = logLine('dungeon.log.combat.used-move', { name: 'Rattata' });
        expect(logLineSpoken(mine, 'hurt', 'off')).toBe(false);
        expect(logLineSpoken(any, 'info', 'everything')).toBe(true);
        expect(logLineSpoken(mine, 'hurt', 'important')).toBe(true);
        expect(logLineSpoken(ally, 'hurt', 'important')).toBe(false);
        expect(logLineSpoken(any, 'danger', 'important')).toBe(true);
        expect(logLineSpoken(any, 'levelUp', 'important')).toBe(true);
        expect(logLineSpoken(any, 'reward', 'important')).toBe(true);
        expect(logLineSpoken(any, 'hit', 'important')).toBe(false);
    });

    it('leaves a level-up line to the panel only when the panel announced it', () => {
        const line = logLine('dungeon.log.exp.level-up', { name: entityRef('self', 'Bulbasaur'), level: 6, hp: 3 });
        expect(panelLevelUpIndex(line, [])).toBe(-1);
        expect(panelLevelUpIndex(line, [{ name: 'Charmander', level: 6 }])).toBe(-1);
        expect(panelLevelUpIndex(line, [{ name: 'Bulbasaur', level: 5 }, { name: 'Bulbasaur', level: 6 }])).toBe(1);
        const other = logLine('dungeon.log.combat.took-damage', { name: entityRef('self', 'Bulbasaur'), level: 6 });
        expect(panelLevelUpIndex(other, [{ name: 'Bulbasaur', level: 6 }])).toBe(-1);
    });
});
