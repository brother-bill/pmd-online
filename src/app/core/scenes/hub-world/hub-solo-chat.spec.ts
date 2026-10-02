import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Solo Team Talk in the square: what it says, and where its bubble goes.
 *
 * Two Playwright probes (`chat-widget-scale`, `chat-bubble-crispness`) used to
 * boot the square, type a line alone and read the result back. Every piece of
 * that is unit-tested where it lives — `chat.service.spec` (a solo line is a
 * log line plus a `self` bubble, nothing on the wire), `chat-widget.component
 * .spec` (the live solo field, Start Party, the composer closing on send),
 * `speech-bubble.spec` / `canvas-text.spec` (one texel per canvas pixel, whole
 * geometry), `chat-bubbles.spec` (anchors). What none of them could see is the
 * two facts in between, and those are pinned here:
 *
 * 1. **The hub's wiring.** `HubWorldScene.installChatBubbles` is the one line
 *    that hands the bubble the CAMERA's zoom (the raster rule's whole input)
 *    and hangs it over the local walker. The scene is not constructible under
 *    jsdom, so this reads the source — the same way ui-scale.config.spec reads
 *    the stylesheets.
 * 2. **The copy the widget points at.** The widget spec asserts KEYS (its
 *    translation stub echoes them); the probe asserted the English sentence
 *    says who hears you and how to be heard.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const APP_ROOT = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');

describe('the square hangs a solo line over your own Pokemon, crisply', () => {
    const scene = read('src/app/core/scenes/hub-world/hub-world.scene.ts');
    const start = scene.indexOf('private installChatBubbles(): void {');
    const body = scene.slice(start, scene.indexOf('\n    }\n', start));

    it('finds the installer', () => {
        expect(start).toBeGreaterThan(-1);
        expect(body).toContain('new ChatBubbleManager');
    });

    it('rasterises at the camera zoom, not the descriptor zoom', () => {
        // The square runs at 4 and a district at 3; the dev zoom keys move
        // the camera and not the descriptor. A bubble rastered for a zoom the
        // camera is not at is exactly the blur worldTextRaster removes.
        expect(body).toMatch(/zoom:\s*this\.cameras\.main\?\.zoom\b/);
        expect(body).toMatch(/textSizeWorldPx:\s*8,/);
    });

    it("anchors 'self' to the walker, just over its drawn head", () => {
        // The shared anchor (bubble-anchor.spec.ts owns the geometry), not a
        // fixed pixel: a fixed 26 buried a tall species' head.
        expect(body).toMatch(/key === 'self' \? this\.player\?\.sprite\b/);
        expect(body).toMatch(/return sprite\?\.visible \? chatBubbleAnchor\(sprite\) : null;/);
        expect(body).not.toMatch(/y: \w+(\.sprite)?\.y - \d+/);
    });

    it('shows a CHAT_BUBBLE and glues it to that anchor every frame', () => {
        expect(body).toMatch(/this\.onBus\(AppEvents\.CHAT_BUBBLE,/);
        expect(body).toMatch(/this\.chatBubbles\.show\(speakerId, text\)/);
        expect(body).toMatch(
            /this\.events\.on\('postupdate', \(\) => this\.chatBubbles\?\.updatePositions\(bubbleAnchor\)\)/,
        );
    });
});

describe('the solo chat copy says who hears you, and how to be heard', () => {
    const en = JSON.parse(read('public/i18n/en.json')) as {
        story: { chat: Record<string, unknown> & { teamtalk: Record<string, string> } };
    };
    const chat = en.story.chat;

    it('names the solo state on the pill, before anything is opened', () => {
        expect(chat['openNoParty']).toMatch(/talking to yourself/i);
    });

    it('describes the solo field with the flow that already ships', () => {
        const hint = chat['soloHint'] as string;
        expect(hint).toMatch(/talking to yourself/i);
        expect(hint).toMatch(/Play Together/);
        expect(hint).toMatch(/party code/i);
    });

    it('invites a line rather than reading as disabled', () => {
        expect(chat.teamtalk['placeholderSolo']).toMatch(/say something/i);
    });
});
