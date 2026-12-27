import { readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../testing/app-sources';
import { describe, expect, it } from 'vitest';
import { GUILD_EMBLEM_COLORS } from '@singularity/pmd-contracts';
import { GUILD_EMBLEM_COLOR_FILLS } from '../../features/town/config/guild-emblem-art';
import { DHUD_LOG_DANGER, DHUD_LOG_FOE, DHUD_PANEL_BG, PMD_GOLD, PMD_INFO } from './ui-colours.config';

/**
 * The guard for the UI-audit colour sweep (records/audit/2026-09-11-ui-chrome.md
 * #6 and #9). Two rules, each of which drifted back after being fixed once:
 *
 * - The status accents have ONE spelling each: `--pmd-info` / `--pmd-ok` /
 *   `--pmd-warn` in `styles.scss`, and `PMD_INFO` for canvas text. The hex a
 *   token names appears nowhere else in the app, comments included.
 * - `--pmd-menu-border` is a border-IMAGE value (`url(...) 8`). Substituted
 *   into a `border` shorthand or `border-color` the declaration is invalid at
 *   computed-value time and the edge is not drawn — only once the CDN asset
 *   has loaded, so it fails on the happy path alone. Likewise
 *   `--hud-panel-border` is a whole shorthand and must BE the value, never
 *   one word of it.
 */
const SRC = join(import.meta.dirname, '../../..');
const STYLES = readFileSync(join(SRC, 'styles.scss'), 'utf8');
const MIRROR = join(import.meta.dirname, 'ui-colours.config.ts');

function sources(dir: string): string[] {
    return appSourceFiles(dir, { extensions: ['.ts', '.scss', '.css', '.html'] }).filter(file => {
        // Generated from brand.config.json by ngx-ui's (contrast-gated) theme
        // generator: its M3 palette can coincide with a --pmd-* literal, and
        // it is never hand-edited, so it is not a place a colour gets re-spelled.
        return basename(file) !== 'generated-colors.scss';
    });
}

const FILES = sources(SRC).map(file => ({
    path: relative(SRC, file),
    full: file,
    text: appSourceText(file),
}));

function withoutComments(text: string): string {
    return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** A hex token, through any `var(--other)` it is spelled as (--dhud-panel-bg is --pmd-panel-bg). */
function token(name: string): string {
    const alias = new RegExp(`^\\s*--${name}:\\s*var\\(--([a-z0-9-]+)\\);`, 'im').exec(STYLES)?.[1];
    if (alias) return token(alias);
    const value = new RegExp(`^\\s*--${name}:\\s*([^;]+);`, 'm').exec(STYLES)?.[1];
    expect(value, `styles.scss declares --${name}`).toBeDefined();
    return value!.toLowerCase();
}

describe('semantic colour tokens (UI audit #9)', () => {
    it('mirrors --pmd-info for canvas text at the same value', () => {
        expect(PMD_INFO).toBe(token('pmd-info'));
    });

    it('mirrors --pmd-gold for the loading screen at the same value', () => {
        expect(PMD_GOLD).toBe(token('pmd-gold'));
    });

    it('mirrors the coloured log tokens at the same value (doc 69 §5.2)', () => {
        expect(DHUD_LOG_FOE).toBe(token('dhud-log-foe'));
        expect(DHUD_LOG_DANGER).toBe(token('dhud-log-danger'));
    });

    it('mirrors the HUD panel blue the move cards mix their tint into', () => {
        expect(DHUD_PANEL_BG).toBe(token('dhud-panel-bg'));
    });

    it.each([...GUILD_EMBLEM_COLORS])('mirrors the guild emblem swatch --pmd-emblem-%s for the canvas at the same value', id => {
        expect(GUILD_EMBLEM_COLOR_FILLS[id]).toBe(token(`pmd-emblem-${id}`));
    });

    it('draws the emblem gold as --pmd-gold itself', () => {
        expect(STYLES).toMatch(/^\s*--pmd-emblem-gold:\s*var\(--pmd-gold\);/m);
    });

    it.each(['pmd-info', 'pmd-ok', 'pmd-warn'])('spells --%s only in its definition', name => {
        const hex = token(name);
        const offenders = FILES.filter(
            file =>
                file.path !== 'styles.scss' &&
                file.full !== MIRROR &&
                file.text.toLowerCase().includes(hex),
        ).map(file => file.path);
        expect(offenders).toEqual([]);
        // …and styles.scss itself says it once.
        expect(STYLES.toLowerCase().split(hex)).toHaveLength(2);
    });
});

describe('border tokens used as what they are (UI audit #6)', () => {
    it('uses --pmd-menu-border only as a border-image', () => {
        const offenders = FILES.flatMap(file =>
            [...withoutComments(file.text).matchAll(/([a-z-]+)\s*:[^;{}]*var\(--pmd-menu-border/g)]
                .filter(match => match[1] !== 'border-image')
                .map(match => `${file.path}: ${match[1]}`),
        );
        expect(offenders).toEqual([]);
    });

    it('uses --hud-panel-border as a whole border value, never inside one', () => {
        const offenders = FILES.flatMap(file =>
            // Something before the var() in the same value is the bug.
            [
                ...withoutComments(file.text).matchAll(
                    /([a-z-]+)\s*:\s*[^;{}\s][^;{}]*var\(--hud-panel-border/g,
                ),
            ].map(match => `${file.path}: ${match[1]}`),
        );
        expect(offenders).toEqual([]);
    });
});

// ─── Contrast arithmetic (WCAG 2.x relative luminance) ───

type Rgb = [number, number, number];

function rgb(value: string): Rgb {
    const digits = value.trim().replace('#', '');
    const full = digits.length === 3 ? [...digits].map(d => d + d).join('') : digits;
    expect(full, `${value} is a hex colour`).toMatch(/^[0-9a-f]{6}$/i);
    return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)) as Rgb;
}

function luminance([r, g, b]: Rgb): number {
    const linear = (channel: number) => {
        const c = channel / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: Rgb, b: Rgb): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

/**
 * Game-button (`libGameBtn`) text on every fill PMD themes it with (WCAG
 * 1.4.3, 4.5:1). The fills and the text are `--lib-game-btn-*` tokens in
 * styles.scss. The button used to say `color: inherit`, and this page sets no
 * root text colour (ngx-ui's `look-retro` class never reaches it), so a
 * button with no coloured ancestor — the 3D home's walk mode, mounted
 * straight in #game-container — drew the browser's black on a #0a0c14 stage.
 */
describe('game button text contrast', () => {
    /** `rgba(r, g, b, a)` composited over an opaque `under`, per channel. */
    function over(fill: string, under: Rgb): Rgb {
        const parts = /rgba\(([^)]+)\)/.exec(fill)?.[1].split(',').map(Number);
        expect(parts, `${fill} is an rgba() fill`).toHaveLength(4);
        const [r, g, b, a] = parts!;
        return [r, g, b].map((channel, i) => channel * a + under[i] * (1 - a)) as Rgb;
    }

    /**
     * The value PMD gives a `--lib-game-*` token. They are generated from
     * src/brand.config.json into src/generated-colors.scss (ngx-ui's
     * generator gates them too; this holds PMD's own colour rules to them).
     */
    const GENERATED = readFileSync(join(SRC, 'generated-colors.scss'), 'utf8');
    function gameToken(name: string): string {
        const escaped = name.replace(/[-]/g, '\\-');
        const m = new RegExp(`'--lib-game-${escaped}': (?:#\\{"([^"]+)"\\}|([^,\\n]+)),`).exec(GENERATED);
        expect(m, `generated-colors.scss sets --lib-game-${name}`).not.toBeNull();
        return (m![1] ?? m![2]).trim();
    }
    const btnToken = (name: string) => gameToken(`btn-${name}`);
    const GOLD = /^\s*--pmd-gold:\s*(#[0-9a-f]{6});/im.exec(STYLES)?.[1];

    const source = (path: string) => readFileSync(join(SRC, path), 'utf8');
    const TEXT = rgb(/^\s*--pmd-button-text:\s*([^;]+);/m.exec(STYLES)?.[1] ?? '');
    const fullViewBg = /--full-view-bg,\s*(#[0-9a-f]{6})/i.exec(
        source('app/shared/components/overlays/full-view/full-view.component.ts'),
    )?.[1];
    const VIEW = source('app/features/home/view-3d/home/home-3d-view.component.ts');
    const CAMP_VIEW = source('app/features/home/view-3d/camp/camp-3d-view.component.ts');
    const WALK_HOST = source('app/features/home/ui/home-3d/home-3d-walk-host.component.ts');
    const CAMP_HOST = source('app/features/home/ui/camp-3d/camp-3d-walk-host.component.ts');
    // The camera strip and the dock's 2D/3D switch, one of each for the camp
    // and the house (owner 2026-11-04).
    const TOOLS = source('app/features/home/ui/view-3d-hint/view-3d-camera-tools.component.ts');
    const TOGGLE = source('app/features/home/ui/view-3d-hint/view-3d-toggle.component.ts');
    const POND = source('app/features/fishing/ui/pond/pond-overlay.component.ts');
    const PIER_LIST = source('app/features/fishing/ui/pond/pier-list.component.ts');
    /** A solid `--lib-game-btn-<name>` a component sets on its buttons. */
    const fillOf = (file: string, name: string) => new RegExp(`--lib-game-btn-${name}:\\s*(#[0-9a-f]{6})\\s*;`, 'i').exec(file)?.[1];
    /** The body of a top-level rule in styles.scss. */
    const globalRule = (selector: string) =>
        new RegExp(`^\\${selector} \\{([^}]*)\\}`, 'm').exec(withoutComments(STYLES))?.[1] ?? '';
    /**
     * The HUD panel's buttons' resting fills, one copy for the camera strip
     * and the pond (owner 2026-11-20), and for every button in the HUD dock
     * (owner 2026-12-06: the Friends button had lost its contrast).
     */
    const HUD_BTN = /^\.pmd-hud-btn,[^{]*\bapp-hud-dock\b[^{]*\{([^}]*)\}/m.exec(withoutComments(STYLES))?.[1] ?? '';
    const stageFill = fillOf(HUD_BTN, 'bg');

    it('gives every fill a text colour, never inherit, and it is --pmd-button-text', () => {
        for (const name of ['color', 'color-primary', 'color-selected']) {
            expect(rgb(btnToken(name))).toEqual(TEXT);
        }
    });

    it('draws the cursor and the selected stripe in --pmd-gold', () => {
        expect(GOLD, 'styles.scss declares --pmd-gold').toBeDefined();
        for (const name of ['btn-focus-ring', 'ring-color', 'btn-selected-stripe-color', 'btn-border-color-selected', 'range-accent']) {
            expect(gameToken(name).toLowerCase(), name).toBe(GOLD!.toLowerCase());
        }
    });

    const BACKDROPS: [string, string | undefined][] = [
        ['#000', '#000000'],
        ['--full-view-bg', fullViewBg],
    ];

    it.each(BACKDROPS)('holds 4.5:1 on the default, hover and selected fills over %s', (_name, backdrop) => {
        expect(backdrop, 'the backdrop is still declared where it was read').toBeDefined();
        for (const fill of [btnToken('bg'), btnToken('bg-hover'), btnToken('bg-selected'), btnToken('bg-selected-hover')]) {
            expect(contrast(TEXT, over(fill, rgb(backdrop!))), fill).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('holds 4.5:1 on primary and its hover', () => {
        for (const fill of [btnToken('bg-primary'), btnToken('bg-primary-hover')]) {
            expect(contrast(TEXT, rgb(fill)), fill).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('holds 4.5:1 on the 3D camera strip and the dock\'s 2D/3D switch, solid at rest, hovered and pressed', () => {
        // Both sit over the 3D view itself (grass, wallpaper): solid fills,
        // never the translucent wash, so the words hold whatever is under them.
        for (const [file, label] of [[HUD_BTN, 'camera strip and pond (.pmd-hud-btn)'], [TOGGLE, '2D/3D switch']] as const) {
            for (const name of ['bg', 'bg-hover', 'bg-active']) {
                const fill = fillOf(file, name);
                expect(fill, `the ${label} sets a solid --lib-game-btn-${name}`).toBeDefined();
                expect(contrast(TEXT, rgb(fill!)), `${label} ${name}`).toBeGreaterThanOrEqual(4.5);
            }
        }
        // The gold icons on the strip's fills: 3:1 for a graphic (1.4.11).
        for (const name of ['bg', 'bg-hover', 'bg-active']) {
            expect(contrast(rgb(GOLD!), rgb(fillOf(HUD_BTN, name)!)), `gold on ${name}`).toBeGreaterThanOrEqual(3);
        }
        // The strip wears the shared panel and buttons rather than a copy of them.
        expect(TOOLS).toMatch(/host: \{\s*class: 'pmd-hud-panel'/);
        expect(TOOLS).toMatch(/class="tool[^"]*\bpmd-hud-btn\b/);
        expect(TOOLS).not.toMatch(/--lib-game-btn-bg:/);
        // One copy each: the views and hosts draw the shared components, never their own.
        for (const file of [VIEW, CAMP_VIEW]) {
            expect(file).toContain('<app-view-3d-camera-tools');
            expect(file).not.toMatch(/walk-toggle|class="camera-button"/);
        }
        for (const file of [WALK_HOST, CAMP_HOST]) {
            expect(file).toContain('<app-view-3d-toggle');
            // The "Press J … to return to 2D" hint is gone (owner 2026-11-23).
            expect(file).not.toContain('<app-view-3d-hint');
            expect(file).not.toMatch(/class="walk-toggle"/);
        }
    });

    it('gives the camp the near-black of the home and the shop, one copy, only while the camp is up (owner 2026-12-26)', () => {
        const css = withoutComments(STYLES);
        const panel = /--pmd-place-panel: rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\);/.exec(css)!.slice(1).map(Number);
        for (const scene of [0, 255]) {
            const fill = panel.slice(0, 3).map(channel => channel * panel[3] + scene * (1 - panel[3])) as Rgb;
            for (const ink of [TEXT, rgb(GOLD!), rgb(token('pmd-warn'))]) expect(contrast(ink, fill), `over ${scene}`).toBeGreaterThanOrEqual(4.5);
        }
        const rules = [...css.matchAll(/^(\[data-pmd-place\][^{]*)\{([^}]*)\}/gm)];
        expect(rules).toHaveLength(3);
        // The chat keeps the color it has everywhere else (owner 2026-12-26), docked or on its own.
        for (const [, selector] of rules) {
            expect(selector).not.toContain('app-chat-widget');
            const docks = [...selector.matchAll(/app-hud-dock(?!\))[^,]*?\.hud-dock-item(:not\(:has\([^)]*\)\))?/g)].map(([, except]) => except);
            for (const except of docks) expect(except).toBe(':not(:has(.chat-panel, .chat-icon, .log-rest))');
            expect(selector).not.toMatch(/#game-container(?! > :not\(app-hud-dock\))/);
        }
        const buttons = rules.find(([, selector]) => selector.includes('.pmd-hud-btn'))![2];
        for (const name of ['bg', 'bg-hover', 'bg-active', 'bg-selected', 'bg-selected-hover']) {
            expect(contrast(TEXT, rgb(fillOf(buttons, name)!)), name).toBeGreaterThanOrEqual(4.5);
            expect(contrast(rgb(GOLD!), rgb(fillOf(buttons, name)!)), `the ring on ${name}`).toBeGreaterThanOrEqual(3);
        }
        expect(CAMP_HOST).toContain("setAttribute('data-pmd-place'");
        expect(CAMP_HOST).toContain("removeAttribute('data-pmd-place')");
        for (const file of ['ui/rooms/room-view/room-view', 'ui/rooms/room-switcher/room-switcher', 'ui/dialog/pack-room-dialog/pack-room-dialog', 'ui/dialog/pack-visit-dialog/pack-visit-dialog']) {
            expect(source(`app/features/home/${file}.component.ts`), file).not.toMatch(/rgb\(8 14 34/);
        }
    });

    it('holds the party tab and Face at 3:1 for the icon and 4.5:1 for words in every state, over any floor (owner 2026-12-26)', () => {
        // Both stand on the floor itself. On the lib's see-through hover and
        // pressed fills the tab's gold arrow measured 1.0:1 over snow.
        const HUD = source('app/features/dungeon/ui/hud/dungeon-hud-overlay.component.ts');
        const TOOLBAR = source('app/features/dungeon/ui/hud/dungeon-hud-toolbar.component.ts');
        expect(HUD).toMatch(/class="pmd-hud-btn side-collapse"/);
        expect(TOOLBAR.match(/class="pmd-hud-btn tool"/g)).toHaveLength(2);
        const token = (name: string) => new RegExp(`^\\s*--${name}:\\s*([^;]+);`, 'm').exec(STYLES)?.[1];
        // At rest: the panel's gradient, both ends of it.
        const rest = ['dhud-panel-top', 'dhud-panel-bg'].map(name => {
            const alias = /^var\(--([\w-]+)\)$/.exec(token(name) ?? '')?.[1];
            return token(alias ?? name)!;
        });
        for (const [file, label] of [[HUD, 'the tab'], [TOOLBAR, 'Face']] as const) {
            expect(file, label).toMatch(/--lib-game-btn-bg: linear-gradient\(175deg, var\(--dhud-panel-top\) 0%, var\(--dhud-panel-bg\) 70%\)/);
        }
        for (const fill of [...rest, fillOf(HUD_BTN, 'bg-hover')!, fillOf(HUD_BTN, 'bg-active')!]) {
            expect(contrast(rgb(GOLD!), rgb(fill)), `the arrow on ${fill}`).toBeGreaterThanOrEqual(3);
            expect(contrast(TEXT, rgb(fill)), `words on ${fill}`).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('leaves no hover look behind a finger: where nothing hovers, hovered is drawn as at rest', () => {
        const touch = /@media \(hover: none\) \{\s*\.lib-game-btn \{([^}]*)\}/.exec(withoutComments(STYLES))?.[1] ?? '';
        for (const [hover, rest] of [['bg-hover', 'bg'], ['bg-primary-hover', 'bg-primary'], ['bg-selected-hover', 'bg-selected']]) {
            expect(touch, hover).toContain(`--lib-game-btn-${hover}: var(--lib-game-btn-${rest});`);
        }
        expect(touch).not.toContain('bg-active');
    });

    it('backs the chat / dungeon log head controls with the solid HUD fills wherever the panel renders (owner 2026-12-10)', () => {
        // Move, the fold arrow, Resize and Team/Town ride the panel's top
        // edge, half over the game. On the lib's 10% wash their white icons
        // measured 1.00:1 over a white floor once the panel left the dock.
        const CHAT = source('app/features/multiplayer/ui/chat/chat-widget.component.ts');
        // The shared rule reaches the panel docked (app-hud-dock), floating
        // or composing on touch (its own host), and every panel's drag
        // handle, so the next draggable panel inherits it with no class.
        const selectors = /^(\.pmd-hud-btn,[^{]*)\{/m.exec(withoutComments(STYLES))?.[1].split(',').map(s => s.trim());
        expect(selectors).toEqual(['.pmd-hud-btn', '.lib-game-drag-handle', 'app-hud-dock', 'app-hud-dock-lane', 'app-chat-widget']);

        // The head's controls: ngx-ui's buttons (two of them its drag handle),
        // no fill of the widget's own, so the shared one is what is drawn.
        const head = /<div class="log-head">([\s\S]*?)\n {12}<\/div>/.exec(CHAT)?.[1] ?? '';
        const buttons = [...head.matchAll(/<button\b[^>]*>/g)].map(([tag]) => tag);
        // The channel, Move, the fold arrow, Resize, and a sideways phone's way into chat.
        expect(buttons).toHaveLength(5);
        for (const tag of buttons) expect(tag).toMatch(/\blibGameBtn variant="secondary"/);
        expect(buttons.filter(tag => /\blibGameDragHandle\b/.test(tag))).toHaveLength(2);
        const css = withoutComments(/styles: \[([\s\S]*?)\n {4}\],/.exec(CHAT)?.[1] ?? '');
        expect(css).not.toMatch(/--lib-game-btn-bg/);
        const headRules = [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].filter(([, selector]) =>
            /\.(log-fold|log-handle|chat-move|chat-resize|channel-btn)\b/.test(selector),
        );
        expect(headRules.length).toBeGreaterThan(0);
        for (const [, selector, body] of headRules) expect(body, selector.trim()).not.toMatch(/\bbackground\b/);

        // Solid in every state: the white icon (and the channel button's words) 4.5:1,
        // the gold ring 3:1 (1.4.11), whatever the floor under it.
        for (const name of ['bg', 'bg-hover', 'bg-active', 'bg-selected', 'bg-selected-hover']) {
            const fill = fillOf(HUD_BTN, name);
            expect(fill, `the shared rule sets a solid --lib-game-btn-${name}`).toBeDefined();
            expect(contrast(TEXT, rgb(fill!)), `white on ${name}`).toBeGreaterThanOrEqual(4.5);
            expect(contrast(rgb(GOLD!), rgb(fill!)), `gold on ${name}`).toBeGreaterThanOrEqual(3);
        }
        // Selected is the brand's gold wash over the resting fill, not a new colour.
        for (const name of ['bg-selected', 'bg-selected-hover']) {
            const composited = over(btnToken(name), rgb(stageFill!));
            rgb(fillOf(HUD_BTN, name)!).forEach((channel, i) => expect(Math.abs(channel - composited[i]), name).toBeLessThanOrEqual(1));
        }
    });

    it('draws the count badge legibly, and apart from the buttons it sits on (owner 2026-12-10)', () => {
        // ngx-ui's lib-game-count reads its own tokens; styles.scss spells
        // them as the --pmd-alert* family, and the text floor as the HUD's.
        const fill = rgb(token('lib-game-count-bg'));
        const numerals = rgb(token('lib-game-count-color'));
        const frame = rgb(token('lib-game-count-border-color'));
        expect(fill).toEqual(rgb(token('pmd-alert')));
        expect(numerals).toEqual(rgb(token('pmd-alert-text')));
        expect(frame).toEqual(rgb(token('pmd-alert-frame')));
        expect(STYLES).toMatch(/^\s*--lib-game-count-text-floor: var\(--pmd-hud-text-floor\);/m);
        // The numerals are text: 4.5:1 on the fill (1.4.3).
        expect(contrast(numerals, fill)).toBeGreaterThanOrEqual(4.5);
        // The pill is a graphic: 3:1 against the docked button's fills, at
        // rest, hovered and pressed (1.4.11), and its frame against the fill.
        for (const name of ['bg', 'bg-hover', 'bg-active']) {
            expect(contrast(fill, rgb(fillOf(HUD_BTN, name)!)), `badge on the dock's ${name}`).toBeGreaterThanOrEqual(3);
        }
        expect(contrast(frame, fill)).toBeGreaterThanOrEqual(3);
        // One color for every count: the badge reads the tokens, and no
        // count anywhere else spells its own fill (the chat's unread was gold
        // by hand, the friends count red, until 2026-12-10).
        const chat = source('app/features/multiplayer/ui/chat/chat-widget.component.ts');
        expect(chat).not.toMatch(/<span class="unread"/);
        // The chat's icon, the footer, and the floor log's icon on a phone on its side.
        expect([...chat.matchAll(/<lib-game-count class="unread"/g)]).toHaveLength(3);
    });

    it('gives Whiscash Pond the 3D HUD panel and its buttons, states left to ngx-ui (owner 2026-11-20)', () => {
        // The panel, the buttons' resting tokens and the font are styles.scss's.
        const panel = globalRule('.pmd-hud-panel');
        expect(panel).toMatch(/linear-gradient\(175deg, var\(--dhud-panel-top/);
        expect(panel).toMatch(/border: 1px solid var\(--dhud-frame-soft/);
        expect(panel).toMatch(/font-family: var\(--font-family-base/);
        expect(POND).toContain('<div class="bar pmd-hud-panel" data-screen-notice-avoid>');
        // Every pond button: the bar's four, the three panels' Close, each
        // prize, and the two on a Fishing now row.
        const buttons = [POND, PIER_LIST].flatMap(file => [...file.matchAll(/<button\b[^>]*>/g)].map(([tag]) => tag));
        expect(buttons).toHaveLength(10);
        for (const tag of buttons) {
            expect(tag).toMatch(/\blibGameBtn\b/);
            expect(tag).toMatch(/class="[^"]*\bpmd-hud-btn\b/);
        }
        // The open panel's button is ngx-ui's selected state, not an outline of ours.
        expect(POND).toMatch(/\[attr\.aria-pressed\]="panel\(\) === 'log'"/);
        expect(withoutComments(POND)).not.toMatch(/aria-expanded|outline:/);
        // White text and the gold tickets line on the panel's light end.
        const top = rgb(token('dhud-panel-top'));
        expect(contrast(TEXT, top)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(rgb(token('pmd-gold-bright')), top)).toBeGreaterThanOrEqual(4.5);
        // Selected: the brand's wash over the panel, under white text.
        for (const fill of [btnToken('bg-selected'), btnToken('bg-selected-hover')]) {
            expect(contrast(TEXT, over(fill, top)), fill).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('gives the lake\'s chrome the same panel and buttons, the reel\'s held look left to ngx-ui (owner 2026-11-20)', () => {
        const LAKE = source('app/features/fishing/view-3d/lakeside-view.component.ts');
        // Every card over the lake is the HUD panel: the log lines, the reel,
        // the result and the interrupted card (the step-down line is the
        // shell's screen notice, the same panel, since 2026-11-30).
        for (const card of ['log-line', 'reel', 'result', 'interrupted-card']) {
            expect(LAKE, card).toMatch(new RegExp(`class="${card} pmd-hud-panel"`));
        }
        // Every button: the result card's hide (owner 2026-12-19), Keep and
        // Let it go (#2520), Cast / Catch it! / Hold to reel, the interrupted
        // Leave and Cheer (doc 108 §4). Secondary, so .pmd-hud-btn's resting fill is the
        // one drawn (primary reads --lib-game-btn-bg-primary).
        const buttons = [...LAKE.matchAll(/<button\b[^>]*>/g)].map(([tag]) => tag);
        expect(buttons).toHaveLength(6);
        for (const tag of buttons) {
            expect(tag).toMatch(/\blibGameBtn variant="secondary"/);
            expect(tag).toMatch(/class="[^"]*\bpmd-hud-btn\b/);
        }
        // No fill, frame, outline or filter of its own: the one outline is
        // the focusable canvas's, which the global ring never draws on.
        const css = withoutComments(/styles: \[([\s\S]*?)\n {4}\],/.exec(LAKE)?.[1] ?? '');
        expect(css).not.toMatch(/aria-pressed|aria-disabled|filter:|rgba\(8, 14, 28/);
        expect([...css.matchAll(/^\s*([^{}\n]+)\{[^}]*\boutline:/gm)].map(m => m[1].trim())).toEqual(['canvas.lake-canvas:focus']);
        expect(LAKE).toMatch(/<canvas[^>]*tabindex="0"/);
        // The reel's state line: the HUD's caution and clear-to-go, each
        // 4.5:1 on the panel's light end, and never colour alone (its glyph).
        expect(css).toMatch(/\.reel-state \{\s*color: var\(--pmd-warn\);/);
        expect(css).toMatch(/\.reel-state--on \{\s*color: var\(--pmd-ok\);/);
        const top = rgb(token('dhud-panel-top'));
        for (const name of ['pmd-warn', 'pmd-ok', 'pmd-gold']) {
            expect(contrast(rgb(token(name)), top), name).toBeGreaterThanOrEqual(4.5);
        }
        expect(LAKE).toContain(`{{ reel.inZone ? '●' : '○' }}`);
    });

    it('draws a full view in the game font, the home 3D view and the pond alike', () => {
        const css = withoutComments(source('app/shared/components/overlays/full-view/full-view.component.ts'));
        expect(/\.full-view \{([^}]*)\}/.exec(css)?.[1]).toMatch(/font-family: var\(--font-family-base\);/);
    });

    it('gives the walk host a text colour of its own', () => {
        const host = /:host \{([^}]*)\}/.exec(WALK_HOST)?.[1];
        const colour = /(?:^|[;\s])color:\s*(#[0-9a-f]{3,6})\s*;/i.exec(host ?? '')?.[1];
        expect(colour, 'the walk host :host declares color').toBeDefined();
        expect(contrast(rgb(colour!), rgb(stageFill!))).toBeGreaterThanOrEqual(4.5);
    });

    /**
     * The notice and info card (owner R71, 2026-11-28): the Trade Post's
     * "How the Post works" popover named no surface, so ngx-ui fell back to
     * the system Canvas, white, and its secondary "Got it" (white on a white
     * wash) could not be seen at all. One declaration in styles.scss names
     * every popover's surface, and the board's pinned notes wear the same.
     */
    describe('the notice and info card surface (R71)', () => {
        const PLAIN = withoutComments(STYLES);
        const rule = (selector: string) => {
            const body = new RegExp(`^${selector.replace(/[.-]/g, m => `\\${m}`)} \\{([^}]*)\\}`, 'm').exec(PLAIN)?.[1];
            expect(body, `styles.scss declares ${selector}`).toBeDefined();
            return body!;
        };
        const SURFACES = [rgb(token('pmd-panel-bg')), rgb(token('pmd-panel-top'))];
        const PANEL_TEXT = rgb(token('pmd-panel-text'));

        it('names every popover\'s fill, text and frame from the shared panel tokens', () => {
            const popover = rule('lib-game-popover');
            expect(popover).toMatch(/--lib-game-popover-bg: var\(--pmd-panel-surface\);/);
            expect(popover).toMatch(/--lib-game-popover-color: var\(--pmd-panel-text\);/);
            expect(popover).toMatch(/--lib-game-popover-border-color: var\(--pmd-panel-frame\);/);
            const card = rule('.pmd-notice-card');
            expect(card).toMatch(/background: var\(--pmd-panel-surface\);/);
            expect(card).toMatch(/color: var\(--pmd-panel-text\);/);
            expect(card).toMatch(/border: 1px solid var\(--pmd-panel-frame\);/);
        });

        it('leaves no component a copy of the popover surface', () => {
            const copies = FILES.filter(
                file => file.path !== 'styles.scss' && /--lib-game-popover-(?:bg|color|border-color)\s*:/.test(withoutComments(file.text)),
            ).map(file => file.path);
            expect(copies).toEqual([]);
        });

        it('holds the card\'s text to 4.5:1 on both gradient ends', () => {
            for (const surface of SURFACES) {
                expect(contrast(PANEL_TEXT, surface)).toBeGreaterThanOrEqual(4.5);
                expect(contrast(rgb(GOLD!), surface), 'a gold title').toBeGreaterThanOrEqual(4.5);
            }
        });

        it('holds a secondary button (the How card\'s "Got it") to 4.5:1 at rest and hovered, its ring to 3:1', () => {
            for (const surface of SURFACES) {
                for (const fill of [btnToken('bg'), btnToken('bg-hover'), btnToken('bg-active')]) {
                    expect(contrast(rgb(btnToken('color')), over(fill, surface)), fill).toBeGreaterThanOrEqual(4.5);
                }
                expect(contrast(rgb(GOLD!), over(btnToken('bg'), surface)), 'the focus ring').toBeGreaterThanOrEqual(3);
            }
        });

        it('puts the board\'s notes on the card, the paper an accent and never a fill', () => {
            const BOARD = source('app/features/town/ui/dialog/bulletin-board-dialog/bulletin-board-dialog.component.ts');
            const notes = [...BOARD.matchAll(/<div class="((?:post-notice|wrongness-note)[^"]*)"/g)].map(m => m[1]);
            expect(notes).toEqual([
                'post-notice pmd-notice-card',
                'wrongness-note pmd-notice-card',
                // The Daily Descent's notice (doc 87 §4.4), on the same card.
                'wrongness-note seeded-note pmd-notice-card',
                'wrongness-note pmd-notice-card',
            ]);
            const css = withoutComments(/styles: \[([\s\S]*?)\n {4}\],/.exec(BOARD)?.[1] ?? '');
            for (const selector of ['.post-notice', '.wrongness-note', '.wrongness-note .wrongness-talk']) {
                const body = new RegExp(`\\n\\s*${selector.replace(/[.-]/g, m => `\\${m}`)} \\{([^}]*)\\}`).exec(css)?.[1];
                expect(body, selector).toBeDefined();
                expect(body, selector).not.toMatch(/(?:^|[;\s])(?:background|color|border)(?:-color)?\s*:/);
            }
            expect(css.toLowerCase()).not.toMatch(/#f3e7c8|#ead9b3/);
        });
    });
});

/**
 * Native select popups (owner, 2026-10-21: Kangaskhan's "Show" filter opened
 * white text on a white list in dark mode). Every select in the game sets
 * `color: inherit` — white — over a dark panel, and the browser draws the
 * OPEN list itself, outside the page, in whatever scheme it is told. So the
 * global stylesheet tells it: the control is dark, and each option carries
 * an opaque background and a foreground from tokens. Held here because the
 * popup is the one surface no screenshot of the page can show.
 */
describe('native select popups', () => {
    const plain = withoutComments(STYLES);

    function ruleBody(selector: string): string {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
        const body = new RegExp(`^${escaped} \\{([^}]*)\\}`, 'm').exec(plain)?.[1];
        expect(body, `styles.scss declares ${selector}`).toBeDefined();
        return body!;
    }

    it('declares the whole page dark on its root', () => {
        expect(
            ruleBody('html,\nbody'),
            '#7000: styles.scss declares color-scheme: dark on the root, or Chromium/Opera force dark recolors the page',
        ).toMatch(/color-scheme:\s*dark;/);
    });

    it('tells the browser every select is a dark control', () => {
        expect(ruleBody('select')).toMatch(/color-scheme:\s*dark;/);
    });

    it('gives every option an opaque background and a foreground from the tokens', () => {
        const option = ruleBody('select option,\nselect optgroup');
        expect(option).toMatch(/background-color:\s*var\(--pmd-option-bg\);/);
        expect(option).toMatch(/(?:^|\s)color:\s*var\(--pmd-option-fg\);/);
        expect(ruleBody('select option:checked')).toMatch(/background-color:\s*var\(--pmd-option-checked-bg\);/);
        expect(ruleBody('select option:disabled')).toMatch(/color:\s*var\(--pmd-option-disabled-fg\);/);
    });

    it('holds 4.5:1 for an option, the chosen one and a disabled one', () => {
        const fg = rgb(token('pmd-option-fg'));
        expect(contrast(fg, rgb(token('pmd-option-bg')))).toBeGreaterThanOrEqual(4.5);
        expect(contrast(fg, rgb(token('pmd-option-checked-bg')))).toBeGreaterThanOrEqual(4.5);
        expect(contrast(rgb(token('pmd-option-disabled-fg')), rgb(token('pmd-option-bg')))).toBeGreaterThanOrEqual(4.5);
    });

    it('lets no component put a control back in the light scheme', () => {
        const offenders = FILES.filter(
            file => file.path !== 'styles.scss' && /color-scheme:\s*(?:light|normal)/.test(withoutComments(file.text)),
        ).map(file => file.path);
        expect(offenders).toEqual([]);
    });
});

/**
 * A disabled or refused lib-game-menu row (owner, 2026-12-10: "disabled
 * options turn black and fail contrast on the dark blue"). ngx-ui declares
 * --lib-game-menu-item-disabled-color only under a look class this page
 * never gets, and its fallback is black at 38%. styles.scss declares it once,
 * for every menu, as the native options' disabled grey: dimmed, still read.
 */
describe('disabled menu rows', () => {
    const BRAND = JSON.parse(readFileSync(join(SRC, 'brand.config.json'), 'utf8')) as {
        game: { backdrops: string[] };
    };

    it('declares the row colour once, at the root, from the disabled-option token', () => {
        expect(withoutComments(STYLES)).toMatch(
            /^\s*--lib-game-menu-item-disabled-color:\s*var\(--pmd-option-disabled-fg\);/m,
        );
    });

    it('holds 4.5:1 on every game backdrop and the panel fill', () => {
        const fg = rgb(token('pmd-option-disabled-fg'));
        const fills = [...BRAND.game.backdrops, token('pmd-panel-bg'), token('pmd-option-bg')];
        for (const fill of fills) {
            expect(contrast(fg, rgb(fill)), `disabled row on ${fill}`).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('lets no component set it back to a dark colour', () => {
        const offenders = FILES.filter(file => file.path !== 'styles.scss').flatMap(file =>
            [...withoutComments(file.text).matchAll(/--lib-game-menu-item-disabled-color:\s*([^;]+);/g)]
                .filter(match => /rgba?\(\s*0\s*,?\s*0\s*,?\s*0\b|#000\b|#000000\b|black/i.test(match[1]))
                .map(match => `${file.path}: ${match[1]}`),
        );
        expect(offenders).toEqual([]);
    });
});

/**
 * The dungeon HUD's panel family (layout B of #3114): the --dhud-* tokens in
 * styles.scss, drawn by dungeon-hud-overlay/_dungeon-hud-chrome.scss. The
 * floor under the HUD can be anything, and for light text on a dark
 * translucent panel the worst one is PURE WHITE (a snow floor), where the
 * panel composites to #262b41. So every text pair the family draws is held
 * to AA there (1.4.3, 4.5:1), and every meter fill to 3:1 against its track
 * (1.4.11), the way menu-panel.layout.spec holds the Tab menus' panel.
 */
describe('dungeon HUD panel family over a pure white floor', () => {
    const WHITE: Rgb = [255, 255, 255];

    function raw(name: string): string {
        const value = new RegExp(`^\\s*--${name}:\\s*([^;]+);`, 'm').exec(STYLES)?.[1];
        expect(value, `styles.scss declares --${name}`).toBeDefined();
        return value!.trim();
    }

    /** An opaque token, through any `var(--other)` it is spelled as. */
    function solid(name: string): Rgb {
        const value = raw(name);
        const alias = /^var\(--([a-z0-9-]+)\)$/.exec(value);
        return alias ? solid(alias[1]) : rgb(value);
    }

    /** A fill token laid over an opaque `under`: an `rgba()`, or an opaque hex (alpha 1), through any alias. */
    function over(name: string, under: Rgb): Rgb {
        const value = raw(name);
        const alias = /^var\(--([a-z0-9-]+)\)$/.exec(value);
        if (alias) return over(alias[1], under);
        if (/^#[0-9a-f]{6}$/i.test(value)) return rgb(value);
        const parts = /^rgba\(([^)]+)\)$/.exec(value)?.[1].split(',').map(Number);
        expect(parts, `--${name} is an rgba() or hex fill`).toHaveLength(4);
        const [r, g, b, a] = parts!;
        return [r, g, b].map((channel, i) => channel * a + under[i] * (1 - a)) as Rgb;
    }

    const PANEL = over('dhud-panel-bg', WHITE);
    // The panel gradient's LIGHT end (panel-frame, 2026-11-03): the worst
    // case for light text anywhere on a panel, the floor's log included.
    const PANEL_TOP = over('dhud-panel-top', WHITE);
    const HEADER = over('dhud-header-bg', PANEL);
    const CHIP = over('dhud-chip-bg', PANEL);
    const TRACK = over('dhud-track', PANEL);
    // The message log's per-line scrim (chat-widget.component.ts, resting
    // in a dungeon): straight over the floor, with no panel under it.
    const LOG = over('dhud-log-bg', WHITE);
    // A muted chat line's text is white at this opacity over its row
    // (chat-widget's .line.muted .text), so its colour is the blend.
    const MUTED_TEXT_OPACITY = 0.62;

    // Opaque since 2026-11-04 (owner: no transparency, a richer dark blue):
    // the floor no longer reaches the text at all.
    // The HUD's panel is the shared panel surface (2026-11-23): the same two
    // opaque colours every menu and notice paints.
    it('paints the panel opaque, whatever the floor', () => {
        expect(raw('dhud-panel-bg')).toBe('var(--pmd-panel-bg)');
        expect(raw('dhud-panel-top')).toBe('var(--pmd-panel-top)');
        expect(raw('pmd-panel-bg')).toMatch(/^#[0-9a-f]{6}$/i);
        expect(raw('pmd-panel-top')).toMatch(/^#[0-9a-f]{6}$/i);
        expect(over('dhud-panel-bg', [0, 0, 0])).toEqual(PANEL);
    });

    it('composites the log scrim to the colour the chat widget names', () => {
        expect(LOG.map(Math.round)).toEqual([62, 67, 86]);
    });

    it.each<[string, () => Rgb]>([
        ['--dhud-text', () => solid('dhud-text')],
        ['--pmd-info (a peer name)', () => solid('pmd-info')],
        [
            'a muted line',
            () => solid('dhud-text').map(
                (channel, i) => channel * MUTED_TEXT_OPACITY + LOG[i] * (1 - MUTED_TEXT_OPACITY),
            ) as Rgb,
        ],
    ])('%s holds 4.5:1 on the log scrim', (_name, text) => {
        expect(contrast(text(), LOG)).toBeGreaterThanOrEqual(4.5);
    });

    // The coloured log (doc 69 §5.2, ticket F6). Every colour a line or a
    // bold name can take, on the log scrim and on the panel, both over a
    // white floor. Bold names are below the 18.66px-bold large-text size, so
    // 4.5:1, not 3:1.
    const LOG_COLOURS: [string, string][] = [
        ['your leader (--pmd-gold)', 'pmd-gold'],
        ['an ally (--pmd-ok)', 'pmd-ok'],
        ['a peer (--pmd-info)', 'pmd-info'],
        ['a foe (--dhud-log-foe)', 'dhud-log-foe'],
        ['a hurt or danger line (--dhud-log-danger)', 'dhud-log-danger'],
        ['a status line (--pmd-warn)', 'pmd-warn'],
        ['the Guild channel (--pmd-guild)', 'pmd-guild'],
    ];
    it.each(LOG_COLOURS)('%s holds 4.5:1 on the log scrim and the panel, both ends', (_name, token) => {
        expect(contrast(solid(token), LOG)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(solid(token), PANEL)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(solid(token), PANEL_TOP)).toBeGreaterThanOrEqual(4.5);
    });

    it.each(['dhud-text', 'dhud-text-dim', 'dhud-header-text', 'pmd-gold-bright'])(
        '--%s holds 4.5:1 on the gradient’s light end',
        token => {
            expect(contrast(solid(token), PANEL_TOP)).toBeGreaterThanOrEqual(4.5);
        },
    );

    // A spent move and the armed "hits allies" warning (owner 2026-11-23:
    // the Action menu and the move wheel moved onto this panel). Both are
    // read on a menu's cursor row too, the 0.15 white wash, lightest at the
    // gradient's top end.
    it.each(['dhud-pp-out', 'dhud-ally-armed'])(
        '--%s holds 4.5:1 on both gradient ends and on the cursor row’s wash',
        token => {
            const WASH: Rgb = PANEL_TOP.map(channel => 255 * 0.15 + channel * 0.85) as Rgb;
            for (const surface of [PANEL, PANEL_TOP, WASH]) {
                expect(contrast(solid(token), surface)).toBeGreaterThanOrEqual(4.5);
            }
        },
    );

    it('draws the quick wheels’ spokes as panels of the family (owner 2026-11-23)', () => {
        // Both wheels' spokes (#6105): the move wheel and the item wheel share quick-wheel.scss.
        const layout = FILES.find(file => file.path.endsWith('hud/quick-wheel.scss'))!.text;
        const wheel = FILES.find(file => file.path.endsWith('dungeon-move-wheel.component.ts'))!.text;
        const spoke = /\n\s*\.spoke\s*\{([^}]*)\}/.exec(layout)?.[1] ?? '';
        expect(spoke).toContain('@include chrome.panel-frame;');
        // The black panel fill and the info-blue frame it drew before. A
        // custom property (the button's state tokens) is not a declaration.
        expect(spoke).not.toMatch(/(?<![-\w])(?:background|border|color):/);
        expect(wheel).toMatch(/\.move\.no-pp\s*\{[^}]*color:\s*var\(--dhud-pp-out\)/);
        expect(wheel).toMatch(/\.ally-warn\.armed\s*\{[^}]*color:\s*var\(--dhud-ally-armed\)/);
    });

    // The gem divider and the gold level (2026-11-04): the level is text,
    // the gem's body a UI part (1.4.11), each on both ends of the gradient.
    it('holds the level gold to 4.5:1 and the gem to 3:1 on both gradient ends', () => {
        for (const surface of [PANEL, PANEL_TOP]) {
            expect(contrast(solid('dhud-level-text'), surface)).toBeGreaterThanOrEqual(4.5);
            expect(contrast(solid('dhud-gem'), surface)).toBeGreaterThanOrEqual(3);
        }
    });

    it('keeps the foe and danger colours apart from each other and from the hp red', () => {
        expect(raw('dhud-log-foe')).not.toBe(raw('dhud-log-danger'));
        // Not --dhud-hp-low: that red is 3.2:1 on the log scrim, a meter
        // colour, never text there.
        expect(raw('dhud-log-foe')).not.toBe(raw('dhud-hp-low'));
        expect(raw('dhud-log-danger')).not.toBe(raw('dhud-hp-low'));
    });

    const TEXT: [string, string, Rgb][] = [
        ['--dhud-text on the panel', 'dhud-text', PANEL],
        ['--dhud-text-dim on the panel', 'dhud-text-dim', PANEL],
        ['--dhud-text on a header strip', 'dhud-text', HEADER],
        ['--dhud-text-dim on a header strip', 'dhud-text-dim', HEADER],
        ['--dhud-header-text on a header strip', 'dhud-header-text', HEADER],
        ['--dhud-chip-text on a chip', 'dhud-chip-text', CHIP],
        ['--dhud-text-dim on a chip (the weather chip)', 'dhud-text-dim', CHIP],
        ['--dhud-text on the MEGA tag', 'dhud-text', solid('dhud-mega-bg')],
        // The status accents the rail's banner, the wait line and the job
        // tracker already speak in, now on this panel instead of black.
        ['--pmd-gold-bright on the panel', 'pmd-gold-bright', PANEL],
        ['--pmd-info on the panel', 'pmd-info', PANEL],
        ['--pmd-ok on the panel', 'pmd-ok', PANEL],
        ['--pmd-warn on the panel', 'pmd-warn', PANEL],
        // The rail's "down" chip on a teammate's card, in the low-HP red.
        ['--dhud-hp-low on the panel', 'dhud-hp-low', PANEL],
        // The leader's EXP to the next level, in the ring's color.
        ['--dhud-exp on the panel', 'dhud-exp', PANEL],
        // The minimap's X-Ray Specs and Blinder notice, on its own panel.
        ['--pmd-gold on the panel', 'pmd-gold', PANEL],
    ];

    it.each(TEXT)('%s holds 4.5:1', (_name, token, surface) => {
        expect(contrast(solid(token), surface)).toBeGreaterThanOrEqual(4.5);
    });

    it.each(['dhud-hp-ok', 'dhud-hp-warn', 'dhud-hp-low', 'dhud-belly', 'dhud-exp'])(
        '--%s holds 3:1 against its track',
        token => {
            expect(contrast(solid(token), TRACK)).toBeGreaterThanOrEqual(3);
        },
    );

    // The ~40 menus, notices and overlays that drew the retired black panel
    // paint the flat --pmd-panel-bg now (owner 2026-11-23), and the main
    // menu and the row menu the gradient from --pmd-panel-top down to it.
    // What they draw on it: white text, the status accents, the 0.5 white
    // edge of a notice and the emote wheel's info-blue edge (1.4.11).
    it.each<[string, (surface: Rgb) => Rgb, number]>([
        ['white text', () => WHITE, 4.5],
        ['--pmd-info', () => solid('pmd-info'), 4.5],
        ['--pmd-ok', () => solid('pmd-ok'), 4.5],
        ['--pmd-warn', () => solid('pmd-warn'), 4.5],
        ['--pmd-gold-bright', () => solid('pmd-gold-bright'), 4.5],
        // A blend over the surface it sits on.
        ['a notice’s white edge at 0.5', surface => surface.map(c => 255 * 0.5 + c * 0.5) as Rgb, 3],
    ])('%s holds on the flat panel and on the gradient’s light end', (_name, ink, ratio) => {
        for (const surface of [PANEL, PANEL_TOP]) {
            expect(contrast(ink(surface), surface)).toBeGreaterThanOrEqual(ratio);
        }
    });

    it('keeps the 2px frame and the text shadow the menus and notices wear', () => {
        expect(raw('hud-panel-border')).toBe('2px solid var(--pmd-panel-frame)');
        expect(raw('hud-text-shadow')).toBe('1px 1px 0 rgba(0, 0, 0, 0.85)');
    });
});

/**
 * The story box's key-term mark (#5072 R32, story-markup.ts's `[key]` tag):
 * a token of its own, AA on the box's own panel whatever the scene behind
 * that 0.95 fill is, and an underline as well, so the mark is never color
 * alone (1.4.1). The typed line and its sizer both keep a newline
 * (`white-space: pre-line`), which is what lets the slot reserve a haiku's
 * three lines.
 */
describe('story box key terms (#5072 R32)', () => {
    const BOX = readFileSync(join(SRC, 'app/features/story/ui/dialog/story-text-dialog/story-text-dialog.component.ts'), 'utf8');
    const css = withoutComments(BOX);
    const rule = (selector: string) => new RegExp(`\\n\\s*${selector.replace(/[.>]/g, m => `\\${m}`)} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';

    it('draws a key term in --pmd-key-term and underlined', () => {
        const keyTerm = rule('.key-term');
        expect(keyTerm).toMatch(/color: var\(--pmd-key-term\);/);
        expect(keyTerm).toMatch(/text-decoration: underline;/);
        expect(keyTerm).not.toMatch(/font-weight/);
        expect(BOX).toContain('<mark class="key-term">{{ part.text }}</mark>');
    });

    it('holds --pmd-key-term to 4.5:1 on the box panel over a white and a black scene', () => {
        const fill = /--pmd-dialog-frame-bg: rgba\(([^)]+)\);/.exec(rule('.story-box'))?.[1].split(',').map(Number);
        expect(fill, 'the story box names its panel fill').toHaveLength(4);
        const [r, g, b, a] = fill!;
        for (const scene of [0, 255]) {
            const panel = [r, g, b].map(channel => channel * a + scene * (1 - a)) as Rgb;
            expect(contrast(rgb(token('pmd-key-term')), panel), `over a scene of ${scene}`).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('draws the buyer in --pmd-buyer, double underlined: apart from a key term without color too (owner 2026-11-29)', () => {
        const buyer = rule('.buyer-term');
        expect(buyer).toMatch(/color: var\(--pmd-buyer\);/);
        expect(buyer).toMatch(/text-decoration: underline double;/);
        expect(buyer).not.toMatch(/font-weight/);
        expect(rule('.key-term')).not.toMatch(/double/);
        expect(BOX).toContain('<mark class="buyer-term">{{ part.text }}</mark>');
        expect(token('pmd-buyer').toLowerCase()).not.toBe(token('pmd-key-term').toLowerCase());
    });

    it('holds --pmd-buyer to 4.5:1 on the box panel over a white and a black scene', () => {
        const fill = /--pmd-dialog-frame-bg: rgba\(([^)]+)\);/.exec(rule('.story-box'))?.[1].split(',').map(Number);
        expect(fill, 'the story box names its panel fill').toHaveLength(4);
        const [r, g, b, a] = fill!;
        for (const scene of [0, 255]) {
            const panel = [r, g, b].map(channel => channel * a + scene * (1 - a)) as Rgb;
            expect(contrast(rgb(token('pmd-buyer')), panel), `over a scene of ${scene}`).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('keeps a newline on the typed line and its sizer', () => {
        expect(rule('.story-line')).toMatch(/white-space: pre-line;/);
        expect(BOX).toMatch(/<p class="story-line">/);
        expect(BOX).toMatch(/<p class="story-line story-line-sizer"/);
    });
});
