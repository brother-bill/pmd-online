import { LibGamepadButton } from '@singularity/ngx-ui';
import { enInstant } from '../../../../testing/en-pack';
import { PAD_FAMILIES } from '../../../core/services/input/pad-glyphs';
import { DUNGEON_FLOOR_PAD_BUTTONS, PAD_STICK } from '../../config/input-bindings.config';
import { BINDABLE_PAD_BUTTONS, FLOOR_USE_KEYS, GROUP_INTRO_KEYS, TOUCH_INTRO_KEYS, padButtonName, padNamesJoined } from './controls-labels';

const B = LibGamepadButton;
const t = (key: string, params?: object) => enInstant(key, params as Record<string, unknown>);

describe('padButtonName — a button aloud, in the printing of the pad in hand', () => {
    it('Xbox (and the default) keeps the names Settings > Controls always said', () => {
        expect([B.A, B.B, B.X, B.Y].map(b => padButtonName(b, t))).toEqual(['A button', 'B button', 'X button', 'Y button']);
        expect(padButtonName(B.LB, t, 'xbox')).toBe('Left bumper (LB)');
        expect(padButtonName(B.START, t, 'xbox')).toBe('Start');
    });

    it('PlayStation: Cross, Circle, Square, Triangle, L1–R2, Create and Options', () => {
        expect([B.A, B.B, B.X, B.Y].map(b => padButtonName(b, t, 'playstation'))).toEqual([
            'Cross button', 'Circle button', 'Square button', 'Triangle button',
        ]);
        expect([B.LB, B.RB, B.LT, B.RT].map(b => padButtonName(b, t, 'playstation'))).toEqual([
            'L1 button', 'R1 button', 'L2 button', 'R2 button',
        ]);
        expect(padButtonName(B.SELECT, t, 'playstation')).toBe('Create button');
        expect(padButtonName(B.START, t, 'playstation')).toBe('Options button');
        expect(padButtonName(B.L3, t, 'playstation')).toBe('Left stick press (L3)');
    });

    it('Nintendo: A and B (and X and Y) swapped by position, L/R/ZL/ZR, Minus and Plus', () => {
        expect([B.A, B.B, B.X, B.Y].map(b => padButtonName(b, t, 'nintendo'))).toEqual([
            'B button', 'A button', 'Y button', 'X button',
        ]);
        expect([B.LB, B.RB, B.LT, B.RT].map(b => padButtonName(b, t, 'nintendo'))).toEqual([
            'L button', 'R button', 'ZL button', 'ZR button',
        ]);
        expect(padButtonName(B.SELECT, t, 'nintendo')).toBe('Minus button (−)');
        expect(padButtonName(B.START, t, 'nintendo')).toBe('Plus button (+)');
    });

    it.each(PAD_FAMILIES)('%s: every bindable button and stick flick has a name in en.json', family => {
        for (const button of [...BINDABLE_PAD_BUTTONS, PAD_STICK.RIGHT_LEFT, PAD_STICK.RIGHT_RIGHT]) {
            // enInstant throws on a key with no English row.
            expect(padButtonName(button, t, family), String(button)).not.toMatch(/^story\./);
        }
        expect(padButtonName(B.DPAD_UP, t, family)).toBe('D-pad up');
        expect(padButtonName(20, t, family)).toBe('Button 21');
    });

    it.each(PAD_FAMILIES)('%s: the twelve face, shoulder and system buttons have twelve different names', family => {
        const standard = [B.A, B.B, B.X, B.Y, B.LB, B.RB, B.LT, B.RT, B.SELECT, B.START, B.L3, B.R3];
        expect(new Set(standard.map(b => padButtonName(b, t, family))).size).toBe(standard.length);
    });

    it('joins two routes into one phrase, and none into nothing', () => {
        expect(padNamesJoined([], t)).toBe('');
        expect(padNamesJoined(['L1 button'], t)).toBe('L1 button');
        expect(padNamesJoined(['L1 button', 'R1 button'], t)).toBe('L1 button or R1 button');
    });
});

describe('GROUP_INTRO_KEYS — the lines above a Controls section', () => {
    it('the dungeon says how the pointer walks and turns, and what stops a walk (#4540)', () => {
        expect(GROUP_INTRO_KEYS.dungeon?.[0]).toBe('story.controls.intro.dungeon');
        const line = t('story.controls.intro.dungeon');
        expect(line).not.toBe('story.controls.intro.dungeon');
        expect(line).toMatch(/click or tap/i);
        expect(line).toMatch(/right mouse button/i);
        expect(line).toMatch(/stops/i);
    });

    it('the dungeon says what Wait does, and the Sprint chord it ships on (owner 2026-12-02)', () => {
        expect(GROUP_INTRO_KEYS.dungeon).toContain('story.controls.intro.dungeonWait');
        const line = t('story.controls.intro.dungeonWait');
        expect(line).toMatch(/Sprint/);
        expect(line).toMatch(/Space/);
        expect(line).toMatch(/Ⓐ/);
        expect(line).toMatch(/HP is full/);
    });

    it('a touch line stands in for a line that is there, and has the same stops (player report 2026-12-27)', () => {
        const lines = Object.values(GROUP_INTRO_KEYS).flat();
        for (const [key, touchKey] of Object.entries(TOUCH_INTRO_KEYS)) {
            expect(lines).toContain(key);
            expect(t(touchKey)).not.toBe(touchKey);
        }
        const rest = (key: string) => t(key).split('The rest stops')[1];
        expect(rest('story.controls.intro.dungeonWait')).toBeTruthy();
        expect(rest('story.controls.intro.dungeonWaitTouch')).toBe(rest('story.controls.intro.dungeonWait'));
    });

    it('every intro key has an English line', () => {
        for (const keys of Object.values(GROUP_INTRO_KEYS)) {
            for (const key of keys ?? []) expect(t(key)).not.toBe(key);
        }
    });
});

describe("FLOOR_USE_KEYS — what a floor does with its own buttons (#6105)", () => {
    it('says each fixed button\'s use, naming the button', () => {
        expect(t(FLOOR_USE_KEYS.itemWheel, { button: padButtonName(B.RT, t) })).toBe(
            `${padButtonName(B.RT, t)} opens the quick-item wheel on a dungeon floor.`,
        );
        for (const { button, use } of DUNGEON_FLOOR_PAD_BUTTONS) {
            const name = padButtonName(button, t);
            const line = t(FLOOR_USE_KEYS[use], { button: name });
            expect(line, use).toContain(name);
            expect(line, use).toContain('on a dungeon floor');
        }
    });

    it('lists only bindable buttons, so the dialog could have captured each one', () => {
        for (const { button } of DUNGEON_FLOOR_PAD_BUTTONS) expect(BINDABLE_PAD_BUTTONS).toContain(button);
    });
});
