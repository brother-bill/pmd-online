import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { enNode } from '../../../../../testing/en-pack';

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
 * 1. **The town maps' wiring.** `DistrictScene` mounts the shared
 *    `SceneChatLayer` (scene-chat-layer.ts), which hands the bubble the
 *    CAMERA's zoom (the raster rule's whole input) and hangs it over the
 *    local walker. The scene is not constructible under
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

describe('every town map hangs a line over its speaker, crisply', () => {
    const layer = read('src/app/features/multiplayer/lib/chat/scene-chat-layer.ts');
    const district = read('src/app/features/town/scenes/district/district.scene.ts');
    const hub = read('src/app/features/town/scenes/hub-world/hub-world.scene.ts');

    it('mounts ONE chat layer from the base every town map shares', () => {
        // The square, Guild Grounds, Landing, plot, home room, zones and café
        // all extend DistrictScene; until 2026-10-21 only the square had a
        // layer, so a line said anywhere else stayed in the log.
        expect(district).toMatch(/this\.chatLayer = mountSceneChat\(\{/);
        expect(district).toMatch(/listen: handler => this\.onBus\(AppEvents\.CHAT_BUBBLE, handler\)/);
        expect(hub).not.toContain('new ChatBubbleManager');
    });

    it('rasterises at the camera zoom, not the descriptor zoom', () => {
        // The square runs at 4 and a district at 3; the dev zoom keys move
        // the camera and not the descriptor. A bubble rastered for a zoom the
        // camera is not at is exactly the blur worldTextRaster removes.
        expect(layer).toMatch(/zoom:\s*scene\.cameras\?\.main\?\.zoom\b/);
        expect(district).toMatch(/textSizeWorldPx:\s*8,/);
    });

    it("anchors 'self' to the walker, just over its drawn head", () => {
        // The shared anchor (bubble-anchor.spec.ts owns the geometry), not a
        // fixed pixel: a fixed 26 buried a tall species' head.
        expect(district).toMatch(/if \(key === 'self'\) return \{ sprite: this\.player\?\.sprite\b/);
        expect(layer).toMatch(/return sprite \? chatBubbleAnchor\(sprite\) : null;/);
        expect(layer).not.toMatch(/y: \w+(\.sprite)?\.y - \d+/);
    });

    it('shows a CHAT_BUBBLE and glues it to that anchor every frame', () => {
        // A room may shorten a line's life (the café during a service), never drop it.
        expect(layer).toMatch(/this\.bubbles\.show\(speakerId, text\b/);
        expect(layer).toMatch(/scene\.events\.on\('postupdate', follow\)/);
        expect(layer).toMatch(/scene\.events\.off\('postupdate', follow\)/);
    });
});

describe('the solo chat copy says who hears you, and how to be heard', () => {
    const chat = enNode('story.chat') as Record<string, unknown> & {
        teamtalk: Record<string, string>;
    };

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
