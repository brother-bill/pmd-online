/**
 * The shared-lib rules: `pmd/no-raw-interactive`, `pmd/no-component-
 * interaction-styles`, `pmd/focusable-has-ring`, and the counted allowlist.
 * Run: `pnpm run test:lint-rules` (part of `pnpm run lint`).
 */
import process from 'node:process';
import { URL } from 'node:url';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { RuleTester } from 'eslint';
import angular from 'angular-eslint';
import tseslint from 'typescript-eslint';
import noNativeTitle from './no-native-title.mjs';
import noRawInteractive from './no-raw-interactive.mjs';
import noHardcodedText, { firstWord } from './no-hardcoded-text.mjs';
import interactionStyles, { plainTextParser } from './no-component-interaction-styles.mjs';
import noPrivateScale from './no-private-scale.mjs';
import focusableHasRing, { INTERACTIVE_ROLES } from './focusable-has-ring.mjs';
import { LIB_ALLOWLIST } from './lib-allowlist.mjs';
import { LIB_DIRS } from './lib-scope.mjs';
import { readFileSync } from 'node:fs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const cwd = process.cwd();
const feature = `${cwd}/src/app/features/x/x.component.html`;
const lib = `${cwd}/src/app/shared/components/cursor-list/x.component.html`;
const templates = new RuleTester({ languageOptions: { parser: angular.templateParser } });

templates.run('no-native-title', noNativeTitle, {
    valid: [
        { code: '<button type="button" [libTooltip]="hint()">Go</button>', filename: feature },
        // A component's own input is no tooltip, and a frame's title is its name.
        { code: '<app-frame [title]="name()" /><app-frame title="Shop" />', filename: feature },
        { code: '<iframe title="Trailer"></iframe>', filename: feature },
    ],
    invalid: [
        { code: '<button type="button" title="Go">Go</button>', filename: feature, errors: [{ messageId: 'nativeTitle' }] },
        { code: '<li [title]="hint()">x</li>', filename: feature, errors: [{ messageId: 'nativeTitle' }] },
        { code: '<app-seal [attr.title]="hint()" />', filename: feature, errors: [{ messageId: 'nativeTitle' }] },
    ],
});

templates.run('no-raw-interactive', noRawInteractive, {
    valid: [
        { code: '<button type="button" libGameBtn variant="secondary" (click)="go()">Go</button>', filename: feature },
        { code: '<button type="button" libGameBtn variant="card" [attr.aria-pressed]="on">Red</button>', filename: feature },
        // An action bar's item is a libGameBtn already (a host directive).
        { code: '<button type="button" libGameActionBarItem label="Rotate" (click)="go()"><img src="r.png" alt=""></button>', filename: feature },
        { code: '<li [appPmdCursorRow]="slot"><button type="button">Row</button></li>', filename: feature },
        { code: '<a href="/wiki">Wiki</a><input type="range" libGameRange>', filename: feature },
        { code: '<input type="text"><input type="checkbox">', filename: feature },
        { code: '<app-thing (click)="x()"></app-thing>', filename: feature },
        // A focus parking point is not a control.
        { code: '<h2 id="t" tabindex="-1" data-lib-focus-target>Title</h2>', filename: feature },
        // Inside the lib, controls are built from raw elements.
        { code: '<button type="button" class="row" (click)="x()">x</button>', filename: lib },
        // Allowlisted at its exact count.
        {
            code: '<button type="button">a</button>',
            filename: feature,

            options: [{ allow: { 'src/app/features/x/x.component.html': 1 } }],
        },
    ],
    invalid: [
        { code: '<button type="button" class="pmd-button">Go</button>', filename: feature, errors: [{ messageId: 'rawButton' }] },
        // The local primitives are gone; their attributes no longer count.
        { code: '<button type="button" appPmdButton>Go</button>', filename: feature, errors: [{ messageId: 'rawButton' }] },
        { code: '<input type="range" min="0" max="9">', filename: feature, errors: [{ messageId: 'rawRange' }] },
        { code: '<a (click)="go()">Go</a>', filename: feature, errors: [{ messageId: 'anchorWithoutHref' }] },
        { code: '<div class="card" tabindex="0" (click)="pick()">x</div>', filename: feature, errors: [{ messageId: 'homeMadeControl' }] },
        { code: '<span role="button">x</span>', filename: feature, errors: [{ messageId: 'homeMadeControl' }] },
        // The marker excuses only a static -1: a tab stop, or a click, is still a control.
        { code: '<h2 tabindex="0" data-lib-focus-target>x</h2>', filename: feature, errors: [{ messageId: 'homeMadeControl' }] },
        { code: '<h2 tabindex="-1" data-lib-focus-target (click)="x()">x</h2>', filename: feature, errors: [{ messageId: 'homeMadeControl' }] },
        // Over its count: every violation is reported.
        {
            code: '<button type="button">a</button><button type="button">b</button>',
            filename: feature,

            options: [{ allow: { 'src/app/features/x/x.component.html': 1 } }],
            errors: [{ messageId: 'rawButton' }, { messageId: 'rawButton' }],
        },
        // Under its count: the allowlist must shrink.
        {
            code: '<button type="button" libGameBtn>a</button>',
            filename: feature,

            options: [{ allow: { 'src/app/features/x/x.component.html': 2 } }],
            errors: [{ messageId: 'staleAllowance' }],
        },
    ],
});

templates.run('focusable-has-ring', focusableHasRing, {
    valid: [
        '<div tabindex="0">a tab stop: the ring sees it</div>',
        '<li tabindex="-1" role="option">x</li>',
        '<li [attr.tabindex]="active ? 0 : -1" data-lib-cursor>x</li>',
        '<h2 tabindex="-1" data-lib-focus-target>x</h2>',
        '<canvas tabindex="0"></canvas>',
        // Its tabindex is its options' buttons', never its own.
        '<lib-button-toggle-group [tabindex]="open ? null : -1"></lib-button-toggle-group>',
    ],
    invalid: [
        { code: '<li [attr.tabindex]="active ? 0 : -1">x</li>', errors: [{ messageId: 'noRing' }] },
        { code: '<div tabindex="-1" role="dialog">x</div>', errors: [{ messageId: 'noRing' }] },
    ],
});

const scss = new RuleTester({ languageOptions: { parser: plainTextParser } });
const featureScss = `${cwd}/src/app/features/x/x.component.scss`;
const libScss = `${cwd}/src/app/shared/components/menu/x.component.scss`;

scss.run('no-component-interaction-styles (scss)', interactionStyles, {
    valid: [
        { code: '.card { padding: 8px; }', filename: featureScss },
        { code: 'h2[data-lib-focus-target] { outline: none; }', filename: featureScss },
        // The lib styles its own states; it may not re-gate or re-draw the ring.
        { code: '.row:hover { background: #333; } .row.selected { color: gold; }', filename: libScss },
        { code: 'canvas:focus { outline: 2px solid white; }', filename: libScss },
    ],
    invalid: [
        { code: '.card:focus-visible { outline: 3px solid gold; }', filename: featureScss, errors: [{ messageId: 'interactionState' }] },
        { code: '.card { &:hover { background: red; } }', filename: featureScss, errors: [{ messageId: 'interactionState' }] },
        { code: ".card[aria-pressed='true'] { border-color: gold; }", filename: featureScss, errors: [{ messageId: 'interactionState' }] },
        { code: '.row.selected { color: gold; }', filename: featureScss, errors: [{ messageId: 'interactionState' }] },
        { code: '.card { outline: none; }', filename: featureScss, errors: [{ messageId: 'outlineRemoved' }] },
        { code: '.row:focus-visible { background: #333; }', filename: libScss, errors: [{ messageId: 'focusVisible' }] },
        { code: '.row:focus { outline: 2px solid gold; }', filename: libScss, errors: [{ messageId: 'inlineRing' }] },
        { code: '.row { outline: 0 !important; }', filename: libScss, errors: [{ messageId: 'importantOutline' }] },
    ],
});

const ts = new RuleTester({ languageOptions: { parser: tseslint.parser } });
const featureTs = `${cwd}/src/app/features/x/x.component.ts`;
ts.run('no-private-scale (inline styles)', noPrivateScale, {
    valid: [
        { code: "@Component({ styles: [`.note { font-size: calc(11px * var(--ui-font-scale, 1)); min-height: var(--ui-target-min); }`] }) class A {}", filename: featureTs },
        { code: "@Component({ styles: [`.a { zoom: 1; --lib-game-btn-min-height: var(--ui-target-min); }`] }) class A {}", filename: featureTs },
        { code: 'const camera = { zoom: 3 };', filename: featureTs },
        { code: "@Component({ styles: [`:host { --ui-font-scale: 1; }`] }) class A {}", filename: featureTs, options: [{ allow: { 'src/app/features/x/x.component.ts': 1 } }] },
    ],
    invalid: [
        // The Furnished rooms dialog, as the owner could not read it on a 1440p monitor.
        { code: "@Component({ styles: [`.layout { zoom: 0.55; --ui-dialog-zoom-inv: 0.6; }`] }) class A {}", filename: featureTs, errors: [{ messageId: 'ownZoom' }, { messageId: 'ownScale' }] },
        { code: "@Component({ styles: [`@media (min-width: 1px) { .a { zoom: calc(1 / var(--ui-magnification)); } }`] }) class A {}", filename: featureTs, errors: [{ messageId: 'ownZoom' }] },
        { code: 'const none = 1;', filename: featureTs, options: [{ allow: { 'src/app/features/x/x.component.ts': 1 } }], errors: [{ messageId: 'staleAllowance' }] },
    ],
});
scss.run('no-private-scale (scss)', noPrivateScale, {
    valid: [{ code: '.a { height: calc(92dvh * var(--ui-dialog-zoom-inv, 0.3333)); }', filename: featureScss }],
    invalid: [{ code: '.a { .b { --ui-font-scale: 2; } }', filename: featureScss, errors: [{ messageId: 'ownScale' }] }],
});

ts.run('no-component-interaction-styles (inline styles)', interactionStyles, {
    valid: [{ code: '@Component({ styles: [`.a { color: red; }`] }) class A {}', filename: featureTs }],
    invalid: [
        {
            code: '@Component({ styles: [`.a { color: ${X}; }\n.a:focus-visible { outline: 1px solid; }`] }) class A {}',
            filename: featureTs,

            errors: [{ messageId: 'interactionState', line: 2 }],
        },
    ],
});

describe('lib allowlist', () => {
    it('every entry names a file that exists and gives a reason', () => {
        const appRoot = new URL('..', import.meta.url).pathname;
        for (const entries of Object.values(LIB_ALLOWLIST)) {
            for (const [path, entry] of Object.entries(entries)) {
                assert.ok(existsSync(appRoot + path), `${path} is allowlisted but does not exist`);
                assert.ok(entry.count > 0 && entry.reason.length > 20, `${path} needs a count and a reason`);
            }
        }
    });

    it("ngx-ui's game focus ring lists exactly the roles focusable-has-ring trusts", () => {
        const scss = readFileSync(
            new URL('../node_modules/@singularity/ngx-ui/src/lib/styles/components/_game-focus.scss', import.meta.url),
            'utf8',
        );
        const list = /\$-interactive-roles:\s*\(([^)]*)\)/.exec(scss)?.[1] ?? '';
        const roles = [...list.matchAll(/'([a-z]+)'/g)].map(m => m[1]).sort();
        assert.deepEqual(roles, [...INTERACTIVE_ROLES].sort());
    });

    it('styles.scss includes the game focus ring', () => {
        const css = readFileSync(new URL('../src/styles.scss', import.meta.url), 'utf8');
        assert.match(css, /^@include theme\.game-focus-ring\(/m);
    });

    it('LIB_DIRS only shrinks: a new local control dir belongs in @singularity/ngx-ui', () => {
        // Remove an entry when its wrapper moves to ngx-ui. Never add one.
        assert.deepEqual(LIB_DIRS, [
            'src/app/shared/components/cursor-list/',
            'src/app/shared/components/menu/',
            'src/app/shared/components/scrollbar/',
            'src/app/shared/components/hover-detail/',
            'src/app/shared/components/item-icon/',
            'src/app/shared/components/pokemon-icon/',
            'src/app/shared/components/rank-badge/',
            'src/app/shared/components/registered-seal/',
            'src/app/shared/components/species-art-note/',
            'src/app/shared/components/dialog/pmd-dialog-frame/',
            'src/app/shared/components/dialog/pmd-tab-strip/',
        ]);
    });
});

templates.run('no-hardcoded-text', noHardcodedText, {
    valid: [
        { code: "<p>{{ 'story.bank.hint' | translate }}</p>", filename: feature },
        { code: "<p>{{ t('story.bank.title') }} {{ money() }}</p>", filename: feature },
        // Bound attributes are translated values.
        { code: '<button type="button" libGameBtn [attr.aria-label]="label()">x</button>', filename: feature },
        // Punctuation, numbers and emoji are not words; nor a pad's printed names or a unit.
        { code: '<span>💰 × · → 12/40 (…)</span><b>START</b><i>{{ size }} cm</i>', filename: feature },
        // Only text-bearing attributes count.
        { code: '<div class="balance banked" data-pool="kangaskhan" role="status"></div>', filename: feature },
        // Allowlisted at its exact count.
        { code: '<p>Hello there</p>', filename: feature, options: [{ allow: { 'src/app/features/x/x.component.html': 1 } }] },
    ],
    invalid: [
        { code: '<h2 class="title">Persian Bank</h2>', filename: feature, errors: [{ messageId: 'text' }] },
        // The static half of an interpolation is reported.
        { code: '<p>{{ species }} wants to learn {{ move }}</p>', filename: feature, errors: [{ messageId: 'text' }] },
        // Abbreviations are translated too (Spanish writes Nv, PS and CI).
        { code: '<small>Lv {{ level }}</small>', filename: feature, errors: [{ messageId: 'text' }] },
        { code: '<app-pmd-dialog-frame label="Luminous Spring"></app-pmd-dialog-frame>', filename: feature, errors: [{ messageId: 'attribute' }] },
        { code: '<input placeholder="Search Pokémon" />', filename: feature, errors: [{ messageId: 'attribute' }] },
        { code: '<img src="a.png" alt="A map of the square" />', filename: feature, errors: [{ messageId: 'attribute' }] },
    ],
});

describe('no-hardcoded-text firstWord', () => {
    it('finds the first word a player reads, skipping kept words', () => {
        assert.equal(firstWord('START · Deposit'), 'Deposit');
        assert.equal(firstWord('12 cm'), undefined);
        assert.equal(firstWord('→ ✨ 3/4'), undefined);
    });
});
