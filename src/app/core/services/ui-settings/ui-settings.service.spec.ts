import { TestBed } from '@angular/core/testing';
import {
    UI_SCALE_PREF_DEFAULT,
    UI_SCALE_PREF_MAX,
    UI_SCALE_PREF_MIN,
    UI_SCALE_PREF_STEPS,
} from '../../../shared/config/ui-scale.config';
import { MOTION_OVERRIDE_ATTRIBUTE, prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import {
    touchDeckShown,
    UiSettingsService,
    type OnScreenControls,
    type TouchFaceLayout,
    type TouchButtonSize,
    type TouchPad,
} from './ui-settings.service';

const STORAGE_KEY = 'pmd:ui-settings';

/**
 * The persistence half of the UI-size setting (WCAG 2.2 SC 1.4.4).
 *
 * "Survives a reload" is the acceptance criterion, and the only honest way
 * to test it without a browser is to build a SECOND service off the storage
 * the first one wrote — a fresh injector reads localStorage in its
 * constructor exactly as a page load does.
 */
function freshService(): UiSettingsService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    return TestBed.inject(UiSettingsService);
}

describe('UiSettingsService', () => {
    beforeEach(() => localStorage.removeItem(STORAGE_KEY));
    afterEach(() => localStorage.removeItem(STORAGE_KEY));

    it('starts at the default with nothing stored', () => {
        expect(freshService().scale()).toBe(UI_SCALE_PREF_DEFAULT);
    });

    it('survives a reload', () => {
        freshService().setScale(1.5);
        // A new injector = a new page load: the value comes back from storage,
        // not from the signal the first instance happened to be holding.
        expect(freshService().scale()).toBe(1.5);
    });

    it('persists every step of the range', () => {
        for (const step of UI_SCALE_PREF_STEPS) {
            freshService().setScale(step);
            expect(freshService().scale(), `${step}x`).toBe(step);
        }
    });

    it('writes a versioned blob, like the audio settings beside it', () => {
        freshService().setScale(1.25);
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<
            string,
            unknown
        >;
        expect(stored['scale']).toBe(1.25);
        expect(stored['v']).toBe(1);
    });

    it('clamps what it stores, so an out-of-range write cannot round-trip', () => {
        const service = freshService();
        service.setScale(99);
        expect(service.scale()).toBe(UI_SCALE_PREF_MAX);
        service.setScale(0);
        expect(service.scale()).toBe(UI_SCALE_PREF_MIN);
        expect(freshService().scale()).toBe(UI_SCALE_PREF_MIN);
    });

    it('clamps what it reads, so a hand-edited blob cannot either', () => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 12 }));
        expect(freshService().scale()).toBe(UI_SCALE_PREF_MAX);
        // ...and an off-grid value lands on a real step rather than between two
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1.31 }));
        expect(UI_SCALE_PREF_STEPS).toContain(freshService().scale());
    });

    it('keeps the default when storage is corrupt', () => {
        localStorage.setItem(STORAGE_KEY, 'not json {');
        expect(freshService().scale()).toBe(UI_SCALE_PREF_DEFAULT);
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 'large' }));
        expect(freshService().scale()).toBe(UI_SCALE_PREF_DEFAULT);
    });

    it('resets to the marked default and persists that too', () => {
        freshService().setScale(UI_SCALE_PREF_MAX);
        const service = freshService();
        expect(service.scale()).toBe(UI_SCALE_PREF_MAX);
        service.resetScale();
        expect(service.scale()).toBe(UI_SCALE_PREF_DEFAULT);
        expect(freshService().scale()).toBe(UI_SCALE_PREF_DEFAULT);
    });

    it('does not share a key with the audio settings', () => {
        // Same mechanism, separate blobs: changing UI size must not be able
        // to reset someone's volumes (or vice versa).
        freshService().setScale(1.75);
        expect(localStorage.getItem('pmd:audio-settings')).toBeNull();
    });
});

describe('Always daytime persistence', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('defaults off for absent, old and malformed blobs or non-boolean values', () => {
        expect(freshService().alwaysDaytime()).toBe(false);
        for (const raw of ['{"v":1,"scale":1.5}', 'null', 'broken json', ...[
            null, 'true', 'false', 1, 0, [], {},
        ].map(alwaysDaytime => JSON.stringify({ v: 1, scale: 1.5, alwaysDaytime }))]) {
            localStorage.setItem(STORAGE_KEY, raw);
            expect(freshService().alwaysDaytime(), raw).toBe(false);
        }
    });

    it('reloads either choice and preserves scale and an explicit motion choice', () => {
        const service = freshService();
        service.setScale(1.5);
        service.setReduceMotion(true);
        service.setAlwaysDaytime(true);
        const reloaded = freshService();
        expect(reloaded.alwaysDaytime()).toBe(true);
        expect(reloaded.scale()).toBe(1.5);
        expect(reloaded.reduceMotion()).toBe(true);
        reloaded.setScale(1.25);
        reloaded.setReduceMotion(false);
        expect(freshService().alwaysDaytime()).toBe(true);
        reloaded.setAlwaysDaytime(false);
        const off = freshService();
        expect(off.alwaysDaytime()).toBe(false);
        expect(off.scale()).toBe(1.25);
        expect(off.reduceMotion()).toBe(false);
    });

    // The stylesheet keys --ui-motion-shift on this attribute, so the toggle,
    // and a reload carrying the choice, must write it; an untouched install
    // leaves it off and the OS media query decides.
    it('puts the Reduce motion choice on <html> for the CSS, live and after a reload', () => {
        const html = document.documentElement;
        const service = freshService();
        expect(html.hasAttribute(MOTION_OVERRIDE_ATTRIBUTE)).toBe(false);
        service.setReduceMotion(true);
        expect(html.getAttribute(MOTION_OVERRIDE_ATTRIBUTE)).toBe('reduced');
        service.setReduceMotion(false);
        expect(html.getAttribute(MOTION_OVERRIDE_ATTRIBUTE)).toBe('full');
        html.removeAttribute(MOTION_OVERRIDE_ATTRIBUTE);
        freshService();
        expect(html.getAttribute(MOTION_OVERRIDE_ATTRIBUTE)).toBe('full');
    });

    it('does not freeze the OS motion preference when only daytime is chosen', () => {
        vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
        const service = freshService();
        expect(service.reduceMotion()).toBe(true);
        service.setAlwaysDaytime(true);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('reduceMotion');
        vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
        expect(freshService().reduceMotion()).toBe(false);
        expect(freshService().alwaysDaytime()).toBe(true);
    });

    it('keeps a usable session preference when storage reads and writes throw', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        const service = freshService();
        expect(service.alwaysDaytime()).toBe(false);
        service.setAlwaysDaytime(true);
        service.setScale(1.5);
        service.setReduceMotion(true);
        expect(service.alwaysDaytime()).toBe(true);
        expect(service.scale()).toBe(1.5);
        expect(service.reduceMotion()).toBe(true);
        service.setAlwaysDaytime(false);
        expect(service.alwaysDaytime()).toBe(false);
    });
});

describe('Shared reduced-motion preference', () => {
    afterEach(() => vi.unstubAllGlobals());

    it.each([false, true])('overrides OS=%s in both directions and reloads the choice', os => {
        vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: os })));
        const service = freshService();
        expect(prefersReducedMotion()).toBe(os);
        service.setReduceMotion(!os);
        expect(service.reduceMotion()).toBe(!os);
        expect(prefersReducedMotion()).toBe(!os);
        expect(freshService().reduceMotion()).toBe(!os);
        expect(prefersReducedMotion()).toBe(!os);
        service.setReduceMotion(os);
        expect(prefersReducedMotion()).toBe(os);
    });

    it('keeps following the OS when only scale is saved', () => {
        let os = false;
        vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: os })));
        freshService().setScale(1.5);
        os = true;
        expect(prefersReducedMotion()).toBe(true);
        expect(freshService().reduceMotion()).toBe(true);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('reduceMotion');
    });

    it('clears a previous session choice when a fresh service finds invalid motion storage', () => {
        vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
        for (const raw of ['null', 'broken json', '{"reduceMotion":"true"}', '{}']) {
            freshService().setReduceMotion(true);
            localStorage.setItem(STORAGE_KEY, raw);
            expect(freshService().reduceMotion()).toBe(false);
            expect(prefersReducedMotion()).toBe(false);
        }
    });

    it('honours the session choice even when storage cannot persist it', () => {
        vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        freshService().setReduceMotion(true);
        expect(prefersReducedMotion()).toBe(true);
    });
});

describe('On-screen controls persistence', () => {
    afterEach(() => vi.restoreAllMocks());

    it('is Auto until the player picks Always, and writes nothing while it is Auto', () => {
        expect(freshService().onScreenControls()).toBe('auto');
        freshService().setScale(1.25);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('onScreenControls');
    });

    it('survives a reload on Always and back on Auto, beside the other settings', () => {
        const service = freshService();
        service.setScale(1.5);
        service.setOnScreenControls('always');
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ scale: 1.5, onScreenControls: 'always' });
        expect(freshService().onScreenControls()).toBe('always');
        expect(freshService().scale()).toBe(1.5);
        freshService().setOnScreenControls('auto');
        expect(freshService().onScreenControls()).toBe('auto');
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('onScreenControls');
    });

    it('reads only a known choice, so a hand-edited blob keeps Auto', () => {
        for (const onScreenControls of [false, true, 'off', 0, null, [], {}]) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, onScreenControls }));
            expect(freshService().onScreenControls(), JSON.stringify(onScreenControls)).toBe('auto');
        }
    });

    it('ignores an unknown value passed to the setter', () => {
        const service = freshService();
        service.setOnScreenControls('always');
        service.setOnScreenControls('never' as OnScreenControls);
        expect(service.onScreenControls()).toBe('always');
    });

    it('keeps the session choice when storage cannot persist it', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        const service = freshService();
        service.setOnScreenControls('always');
        expect(service.onScreenControls()).toBe('always');
    });
});

describe('Touch buttons hidden by their shortcut (owner 2026-12-23)', () => {
    it('is off until the shortcut is pressed, and writes nothing while it is', () => {
        expect(freshService().touchButtonsHidden()).toBe(false);
        freshService().setScale(1.25);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('touchButtonsHidden');
    });

    it('survives a reload beside the choice it overrides, and showing them again removes the field', () => {
        const service = freshService();
        service.setOnScreenControls('always');
        service.setTouchButtonsHidden(true);
        const reloaded = freshService();
        expect(reloaded.touchButtonsHidden()).toBe(true);
        expect(reloaded.onScreenControls()).toBe('always');
        reloaded.setTouchButtonsHidden(false);
        expect(freshService().touchButtonsHidden()).toBe(false);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('touchButtonsHidden');
    });

    it('ends when the player picks Auto or Always, the one already in the setting included', () => {
        const service = freshService();
        for (const choice of ['auto', 'auto', 'always'] as const) {
            service.setTouchButtonsHidden(true);
            service.setOnScreenControls(choice);
            expect(service.touchButtonsHidden(), choice).toBe(false);
        }
    });

    it('reads only a real true', () => {
        for (const touchButtonsHidden of ['true', 1, null, [], {}]) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, touchButtonsHidden }));
            expect(freshService().touchButtonsHidden(), JSON.stringify(touchButtonsHidden)).toBe(false);
        }
    });
});

describe('Touch face-button layout persistence', () => {
    afterEach(() => vi.restoreAllMocks());

    it('is Nintendo until the player picks Xbox, and writes nothing while it is Nintendo', () => {
        expect(freshService().touchFaceLayout()).toBe('nintendo');
        freshService().setScale(1.25);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('touchFaceLayout');
    });

    it('survives a reload on Xbox, beside the other settings', () => {
        const service = freshService();
        service.setScale(1.5);
        service.setTouchFaceLayout('xbox');
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ scale: 1.5, touchFaceLayout: 'xbox' });
        const reloaded = freshService();
        expect(reloaded.touchFaceLayout()).toBe('xbox');
        expect(reloaded.scale()).toBe(1.5);
    });

    it('removes the field when the player goes back to Nintendo', () => {
        freshService().setTouchFaceLayout('xbox');
        freshService().setTouchFaceLayout('nintendo');
        expect(freshService().touchFaceLayout()).toBe('nintendo');
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('touchFaceLayout');
    });

    it('reads only a known choice, so a hand-edited blob keeps Nintendo', () => {
        for (const touchFaceLayout of ['XBOX', 'playstation', true, 1, null, [], {}]) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, touchFaceLayout }));
            expect(freshService().touchFaceLayout(), JSON.stringify(touchFaceLayout)).toBe('nintendo');
        }
    });

    it('ignores an unknown value passed to the setter', () => {
        const service = freshService();
        service.setTouchFaceLayout('xbox');
        service.setTouchFaceLayout('sega' as TouchFaceLayout);
        expect(service.touchFaceLayout()).toBe('xbox');
    });

    it('keeps the session choice when storage cannot persist it', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        const service = freshService();
        service.setTouchFaceLayout('xbox');
        expect(service.touchFaceLayout()).toBe('xbox');
    });
});

describe('Touch controls (stick or D-pad) persistence', () => {
    afterEach(() => vi.restoreAllMocks());

    it('is the stick until the player picks the D-pad, and writes nothing while it is the stick', () => {
        expect(freshService().touchPad()).toBe('stick');
        freshService().setScale(1.25);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('touchPad');
    });

    it('survives a reload on the D-pad, beside the other settings, and goes when the stick is back', () => {
        const service = freshService();
        service.setTouchFaceLayout('xbox');
        service.setTouchPad('dpad');
        const reloaded = freshService();
        expect(reloaded.touchPad()).toBe('dpad');
        expect(reloaded.touchFaceLayout()).toBe('xbox');
        reloaded.setTouchPad('stick');
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('touchPad');
    });

    it('takes only a known choice, from storage and from the setter', () => {
        for (const touchPad of ['DPAD', 'wheel', true, 1, null, [], {}]) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, touchPad }));
            expect(freshService().touchPad(), JSON.stringify(touchPad)).toBe('stick');
        }
        const service = freshService();
        service.setTouchPad('dpad');
        service.setTouchPad('wheel' as TouchPad);
        expect(service.touchPad()).toBe('dpad');
    });
});

describe('Touch button size and sides persistence', () => {
    const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!);

    it('is 100 with the stick on the left until the player picks, and writes neither while it is', () => {
        const service = freshService();
        expect([service.touchButtonSize(), service.touchSidesSwapped()]).toEqual([100, false]);
        service.setScale(1.25);
        expect(stored()).not.toHaveProperty('touchButtonSize');
        expect(stored()).not.toHaveProperty('touchSidesSwapped');
    });

    it('survives a reload, each beside the other, and goes when the usual one is back', () => {
        const service = freshService();
        service.setTouchButtonSize(130);
        service.setTouchSidesSwapped(true);
        const reloaded = freshService();
        expect([reloaded.touchButtonSize(), reloaded.touchSidesSwapped()]).toEqual([130, true]);
        reloaded.setTouchButtonSize(100);
        expect(stored()).toMatchObject({ touchSidesSwapped: true });
        reloaded.setTouchSidesSwapped(false);
        expect(stored()).not.toHaveProperty('touchButtonSize');
        expect(stored()).not.toHaveProperty('touchSidesSwapped');
    });

    it('takes only one of the four sizes and a real true, from storage and from the setter', () => {
        for (const bad of ['130', 0, 1.3, 90, 1000, true, null, [], {}]) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, touchButtonSize: bad, touchSidesSwapped: bad === true ? 'true' : bad }));
            const service = freshService();
            expect([service.touchButtonSize(), service.touchSidesSwapped()], JSON.stringify(bad)).toEqual([100, false]);
        }
        const service = freshService();
        service.setTouchButtonSize(85);
        service.setTouchButtonSize(200 as TouchButtonSize);
        expect(service.touchButtonSize()).toBe(85);
    });
});

describe('Quick slots use instantly persistence', () => {
    afterEach(() => vi.restoreAllMocks());

    it('is off until the player turns it on, and writes nothing while off', () => {
        expect(freshService().quickSlotsInstant()).toBe(false);
        freshService().setScale(1.25);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('quickSlotsInstant');
    });

    it('survives a reload on, beside the other input setting, and back off', () => {
        const service = freshService();
        service.setOnScreenControls('always');
        service.setQuickSlotsInstant(true);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({
            onScreenControls: 'always',
            quickSlotsInstant: true,
        });
        expect(freshService().quickSlotsInstant()).toBe(true);
        freshService().setQuickSlotsInstant(false);
        expect(freshService().quickSlotsInstant()).toBe(false);
        expect(freshService().onScreenControls()).toBe('always');
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('quickSlotsInstant');
    });

    it('reads only a real true, so a hand-edited blob stays off', () => {
        for (const quickSlotsInstant of ['true', 1, 'on', null, [], {}]) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, quickSlotsInstant }));
            expect(freshService().quickSlotsInstant(), JSON.stringify(quickSlotsInstant)).toBe(false);
        }
    });

    it('keeps the session choice when storage cannot persist it', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        const service = freshService();
        service.setQuickSlotsInstant(true);
        expect(service.quickSlotsInstant()).toBe(true);
    });
});

describe('Warn before moves that hit my team persistence', () => {
    afterEach(() => vi.restoreAllMocks());

    it('is on until the player turns it off, and writes nothing while on', () => {
        expect(freshService().warnFriendlyFire()).toBe(true);
        freshService().setScale(1.25);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('warnFriendlyFire');
    });

    it('survives a reload off, and back on', () => {
        freshService().setWarnFriendlyFire(false);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ warnFriendlyFire: false });
        expect(freshService().warnFriendlyFire()).toBe(false);
        freshService().setWarnFriendlyFire(true);
        expect(freshService().warnFriendlyFire()).toBe(true);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('warnFriendlyFire');
    });

    it('reads only a real false, so a hand-edited blob keeps warning', () => {
        for (const warnFriendlyFire of ['false', 0, 'off', null, [], {}]) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, warnFriendlyFire }));
            expect(freshService().warnFriendlyFire(), JSON.stringify(warnFriendlyFire)).toBe(true);
        }
    });
});

describe('New recruits persistence (owner 2026-12-30)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('is on until the player turns it off, and writes nothing while on', () => {
        expect(freshService().wildRecruits()).toBe(true);
        freshService().setScale(1.25);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('wildRecruits');
    });

    it('survives a reload off, and back on', () => {
        freshService().setWildRecruits(false);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ wildRecruits: false });
        expect(freshService().wildRecruits()).toBe(false);
        freshService().setWildRecruits(true);
        expect(freshService().wildRecruits()).toBe(true);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('wildRecruits');
    });
});

describe('Chat Show / Hide persistence', () => {
    afterEach(() => vi.restoreAllMocks());

    it('shows chat until the player hides it, and writes nothing on Show', () => {
        expect(freshService().chatUi()).toBe('show');
        freshService().setScale(1.25);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('chatUi');
    });

    it('survives a reload on Hide, and back to Show', () => {
        freshService().setChatUi('hide');
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ chatUi: 'hide' });
        expect(freshService().chatUi()).toBe('hide');
        freshService().setChatUi('show');
        expect(freshService().chatUi()).toBe('show');
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('chatUi');
    });

    it('reads only a known choice, so a hand-edited blob keeps chat shown', () => {
        for (const chatUi of ['hidden', true, 1, null, [], {}]) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, chatUi }));
            expect(freshService().chatUi(), JSON.stringify(chatUi)).toBe('show');
        }
    });

    it('ignores a value that is not a choice', () => {
        const service = freshService();
        service.setChatUi('hide');
        service.setChatUi('gone' as never);
        expect(service.chatUi()).toBe('hide');
    });

    it('keeps the session choice when storage cannot persist it', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        const service = freshService();
        service.setChatUi('hide');
        expect(service.chatUi()).toBe('hide');
    });
});

describe('UiSettingsService — what the floor\'s log shows', () => {
    beforeEach(() => localStorage.clear());

    it('is everything until the player picks, remembers the pick, and writes nothing on All', () => {
        expect(freshService().chatLogFilter()).toBe('all');
        for (const shown of ['chat', 'dungeon'] as const) {
            freshService().setChatLogFilter(shown);
            expect(freshService().chatLogFilter()).toBe(shown);
        }
        freshService().setChatLogFilter('all');
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('chatLogFilter');
    });

    it('reads and takes only a known choice', () => {
        for (const chatLogFilter of ['combat', true, 1, null, {}]) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, chatLogFilter }));
            expect(freshService().chatLogFilter(), JSON.stringify(chatLogFilter)).toBe('all');
        }
        const service = freshService();
        service.setChatLogFilter('combat' as never);
        expect(service.chatLogFilter()).toBe('all');
    });
});

describe('touchDeckShown', () => {
    it('shows the deck on Auto only while touch was the last input', () => {
        expect(touchDeckShown('auto', true, false)).toBe(true);
        expect(touchDeckShown('auto', false, false)).toBe(false);
    });

    it('always shows it on Always', () => {
        expect(touchDeckShown('always', true, false)).toBe(true);
        expect(touchDeckShown('always', false, false)).toBe(true);
    });

    it('never shows it while the player has hidden it, whatever was touched', () => {
        for (const mode of ['auto', 'always'] as const) {
            expect(touchDeckShown(mode, true, true), mode).toBe(false);
            expect(touchDeckShown(mode, false, true), mode).toBe(false);
        }
    });
});

describe('Language persistence', () => {
    afterEach(() => vi.restoreAllMocks());

    it('holds no choice until the player makes one, so a boot follows the browser', () => {
        expect(freshService().language()).toBeUndefined();
        freshService().setScale(1.5);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('language');
        expect(freshService().language()).toBeUndefined();
    });

    it('survives a reload beside the other settings, in the same blob and version', () => {
        const service = freshService();
        service.setScale(1.25);
        service.setAlwaysDaytime(true);
        service.setLanguage('ja');
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ v: 1, language: 'ja' });
        const reloaded = freshService();
        expect(reloaded.language()).toBe('ja');
        expect(reloaded.scale()).toBe(1.25);
        expect(reloaded.alwaysDaytime()).toBe(true);
        reloaded.setScale(1.5);
        expect(freshService().language()).toBe('ja');
        freshService().setLanguage('es');
        expect(freshService().language()).toBe('es');
    });

    it('ignores a stored value that is not a pack the game ships', () => {
        for (const language of ['fr', 'EN', '', 1, null, ['ja'], { code: 'ja' }]) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, language }));
            expect(freshService().language(), JSON.stringify(language)).toBeUndefined();
        }
    });

    it('refuses an unknown code at runtime rather than persisting it', () => {
        const service = freshService();
        service.setLanguage('es');
        service.setLanguage('fr' as never);
        expect(service.language()).toBe('es');
        expect(freshService().language()).toBe('es');
    });

    it('keeps the session choice when storage cannot persist it', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        const service = freshService();
        service.setLanguage('ja');
        expect(service.language()).toBe('ja');
    });
});

describe('Walk by clicking the ground persistence', () => {
    afterEach(() => vi.restoreAllMocks());

    it('is on until the player turns it off, and writes nothing while on', () => {
        expect(freshService().mouseWalk()).toBe(true);
        freshService().setScale(1.25);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('mouseWalk');
    });

    it('survives a reload off, and back on', () => {
        freshService().setMouseWalk(false);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ mouseWalk: false });
        expect(freshService().mouseWalk()).toBe(false);
        freshService().setMouseWalk(true);
        expect(freshService().mouseWalk()).toBe(true);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('mouseWalk');
    });

    it('reads only a real false, so a hand-edited blob keeps walking', () => {
        for (const mouseWalk of ['false', 0, 'off', null, [], {}]) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, mouseWalk }));
            expect(freshService().mouseWalk(), JSON.stringify(mouseWalk)).toBe(true);
        }
    });
});

describe('Hold right click to aim, left click to attack: persistence (owner 2026-12-30)', () => {
    it('is on until turned off, survives a reload off, and reads only a real false', () => {
        expect(freshService().mouseAttack()).toBe(true);
        freshService().setMouseAttack(false);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ mouseAttack: false });
        expect(freshService().mouseAttack()).toBe(false);
        freshService().setMouseAttack(true);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('mouseAttack');
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, mouseAttack: 'false' }));
        expect(freshService().mouseAttack()).toBe(true);
    });
});
