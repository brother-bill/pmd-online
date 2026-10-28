import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The connection notices sit over the game, and none of them may take a click
 * meant for it (2026-10-28: a loading curtain that swallowed pointer events
 * failed 47 e2e tests and was reverted, #1174). Each one's box lets clicks
 * through; only its own buttons and links take them. The banner itself is
 * ngx-ui's (`connection-health.service.spec.ts` holds it the same way).
 *
 * A source check, because jsdom does no hit-testing: the rule is in the
 * stylesheet or it is nowhere.
 */
const cwd = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
const read = (path: string) => readFileSync(join(cwd, path), 'utf8');

/** The declarations of the first rule whose selector list matches `selector`. */
function rule(css: string, selector: RegExp): string {
    const match = new RegExp(`(?:^|[}\\s])${selector.source}\\s*\\{([^}]*)\\}`, 'm').exec(css);
    return match?.[1] ?? '';
}

const SURFACES = [
    {
        name: 'the boot notice',
        css: read('src/app/shared/components/overlays/boot-notice/boot-notice.component.ts'),
        box: /\.notice/,
        controls: /\.action,\s*\.status/,
    },
    {
        name: 'the update prompt',
        css: read('src/app/shared/components/overlays/app-update/app-update-prompt.component.ts'),
        box: /\.toast/,
        controls: /\.action/,
    },
    {
        name: "index.html's inline boot notice",
        css: read('src/index.html'),
        box: /#pmd-boot-notice/,
        controls: /#pmd-boot-notice \.lib-game-btn,\s*#pmd-boot-notice a/,
    },
];

describe('connection notices let clicks through', () => {
    for (const surface of SURFACES) {
        it(`${surface.name}: the box passes clicks on, its controls take them`, () => {
            expect(rule(surface.css, surface.box)).toMatch(/pointer-events:\s*none/);
            expect(rule(surface.css, surface.controls)).toMatch(/pointer-events:\s*auto/);
        });
    }
});
