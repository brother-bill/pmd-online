import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HUD_OBSTACLE_ATTR, WHEEL_AVOID_ATTR } from './hud-obstacle';

/**
 * Every HUD piece a floating panel must never cover wears `HUD_OBSTACLE_ATTR`
 * on the element whose box is the visible piece (#6128). A source check, since
 * the point is that the marker is in the template at all: each row names the
 * component and the opening tag that must carry it.
 */
const APP = join(import.meta.dirname, '../../..');
const read = (path: string) => readFileSync(join(APP, path), 'utf8');

/** The opening tags in a source whose text matches `tag`, attributes and all. */
function openingTags(source: string, tag: RegExp): string[] {
    return [...source.matchAll(/<[a-z][\w-]*\b[^>]*>/g)].map(([text]) => text).filter(text => tag.test(text));
}

const MARKED: readonly { piece: string; file: string; tag: RegExp }[] = [
    { piece: 'the minimap', file: 'features/dungeon/ui/hud/dungeon-minimap.component.ts', tag: /class="minimap-plate"/ },
    { piece: 'the quick items', file: 'features/dungeon/ui/hud/dungeon-quick-items.component.ts', tag: /class="strip"/ },
    { piece: 'the move cards', file: 'features/dungeon/ui/hud/dungeon-move-cards.component.ts', tag: /class="cards"/ },
    { piece: 'the toolbar', file: 'features/dungeon/ui/hud/dungeon-hud-toolbar.component.ts', tag: /class="toolbar"/ },
    { piece: 'the vitals', file: 'features/dungeon/ui/hud/dungeon-vitals.component.ts', tag: /class="vitals"/ },
    { piece: 'the floor pill', file: 'features/dungeon/ui/hud/dungeon-floor-pill.component.ts', tag: /class="pill"/ },
    { piece: 'the leader panel and party column', file: 'features/dungeon/ui/hud/dungeon-hud-overlay.component.ts', tag: /class="side-wrap"/ },
    { piece: 'the requests card', file: 'features/dungeon/ui/hud/dungeon-mission-tracker.component.ts', tag: /class="tracker"/ },
    { piece: 'the ground menu', file: 'features/dungeon/ui/hud/dungeon-ground-menu.component.ts', tag: /class="ground-menu[\s"]/ },
    { piece: 'a move wheel card', file: 'features/dungeon/ui/hud/dungeon-move-wheel.component.ts', tag: /class="spoke / },
    { piece: 'a quick item wheel card', file: 'features/dungeon/ui/hud/dungeon-item-wheel.component.ts', tag: /class="spoke / },
    { piece: 'the touch deck in portrait', file: 'features/dungeon/ui/touch-controls/touch-controls.component.ts', tag: /class="deck"/ },
    { piece: 'the touch deck\'s shoulders, ! and START', file: 'features/dungeon/ui/touch-controls/touch-controls.component.ts', tag: /class="pill / },
    { piece: 'the touch deck\'s stick', file: 'features/dungeon/ui/touch-controls/touch-controls.component.ts', tag: /class="stick-base"/ },
    { piece: 'the touch deck\'s face buttons', file: 'features/dungeon/ui/touch-controls/touch-controls.component.ts', tag: /class="diamond"/ },
    { piece: 'the hub menu', file: 'features/town/ui/hub-menu/hub-menu.component.ts', tag: /class="ground-menu[\s"]/ },
    { piece: 'the Colosseum picker in the band sheet', file: 'features/colosseum/ui/army-picker/colosseum-army-picker.component.ts', tag: /class="picker / },
    { piece: 'the Colosseum steps, result, Kit and Log in the band sheet', file: 'features/colosseum/ui/colosseum-hud.component.ts', tag: /class="column / },
    { piece: 'the Colosseum top bar under the canvas', file: 'features/colosseum/ui/colosseum-hud.component.ts', tag: /class="topbar / },
    { piece: 'the Colosseum scoreboard in the band sheet', file: 'features/colosseum/ui/colosseum-hud.component.ts', tag: /class="bout"/ },
    { piece: 'the Colosseum control and item panels in the band sheet', file: 'features/colosseum/ui/colosseum-hud.component.ts', tag: /class="hop-wrap / },
    { piece: 'the Colosseum placement in the band sheet', file: 'features/colosseum/ui/placement/colosseum-placement.component.ts', tag: /class="placement / },
    { piece: 'the café\'s top bar on a computer', file: 'features/restaurant/ui/hud/restaurant-hud.component.ts', tag: /class="top-bar"/ },
    { piece: 'the café\'s notices on a computer', file: 'features/restaurant/ui/hud/restaurant-hud.component.ts', tag: /class="notices"/ },
    { piece: 'the café\'s notices on a phone', file: 'features/restaurant/ui/hud/restaurant-compact-hud.component.ts', tag: /class="notices"/ },
    { piece: 'the hub clock', file: 'features/town/ui/hub-clock/hub-clock.component.ts', tag: /class="hub-clock"/ },
];

describe('HUD obstacle markers', () => {
    for (const { piece, file, tag } of MARKED) {
        it(`${piece} wears ${HUD_OBSTACLE_ATTR}`, () => {
            const tags = openingTags(read(file), tag);
            expect(tags.length, `${file}: no tag matching ${tag}`).toBeGreaterThan(0);
            for (const text of tags) expect(text, file).toMatch(/(?:\s|\[attr\.)data-hud-obstacle\b/);
        });
    }

    it('the HUD dock marks its end row, never its start lane (the chat\'s corner)', () => {
        const dock = read('shared/components/overlays/hud-dock/hud-dock.component.ts');
        const start = dock.indexOf('class="hud-dock-start"');
        expect(start).toBeGreaterThan(0);
        const [endItem, startItem] = openingTags(dock, /class="hud-dock-item"/);
        expect(dock.indexOf(endItem)).toBeLessThan(start);
        expect(endItem).toContain(HUD_OBSTACLE_ATTR);
        expect(startItem).not.toContain(HUD_OBSTACLE_ATTR);
    });

    it('the chat widget never wears it: it is the panel being placed', () => {
        expect(read('features/multiplayer/ui/chat/chat-widget.component.ts')).not.toContain(HUD_OBSTACLE_ATTR);
    });

    /** What an open quick wheel is told of beside them (quick-wheel-fit.ts, owner 2026-12-24). */
    const WHEEL_ONLY: readonly { piece: string; file: string; tag: RegExp }[] = [
        { piece: 'the bottom bar', file: 'features/dungeon/ui/hud/dungeon-hud-overlay.component.ts', tag: /class="bottom-bar"/ },
        { piece: 'the floor banner', file: 'features/dungeon/ui/hud/dungeon-floor-banner.component.ts', tag: /class="floor-banner"/ },
        { piece: 'the log\'s name tab', file: 'features/multiplayer/ui/chat/chat-widget.component.ts', tag: /class="log-title"/ },
        { piece: 'the log\'s channel switch', file: 'features/multiplayer/ui/chat/chat-widget.component.ts', tag: /class="channel-group"/ },
        { piece: 'the log\'s handles', file: 'features/multiplayer/ui/chat/chat-widget.component.ts', tag: /class="log-handle / },
        { piece: 'the log\'s fold arrow', file: 'features/multiplayer/ui/chat/chat-widget.component.ts', tag: /class="log-fold"/ },
    ];
    for (const { piece, file, tag } of WHEEL_ONLY) {
        it(`${piece} wears ${WHEEL_AVOID_ATTR}`, () => {
            const tags = openingTags(read(file), tag);
            expect(tags.length, `${file}: no tag matching ${tag}`).toBeGreaterThan(0);
            for (const text of tags) expect(text, file).toMatch(/\sdata-wheel-avoid\b/);
        });
    }

    it('no wheel wears it round its cards: that box is the whole screen', () => {
        for (const file of ['features/dungeon/ui/hud/dungeon-move-wheel.component.ts', 'features/dungeon/ui/hud/dungeon-item-wheel.component.ts']) {
            for (const text of openingTags(read(file), /class="wheel"/)) expect(text, file).not.toContain(HUD_OBSTACLE_ATTR);
        }
    });

    it('no backdrop wears it: a full-screen layer would leave no spot clear', () => {
        for (const file of ['features/dungeon/ui/hud/dungeon-move-wheel.component.ts', 'features/dungeon/ui/hud/dungeon-item-wheel.component.ts', 'features/dungeon/ui/hud/dungeon-ground-menu.component.ts', 'features/town/ui/hub-menu/hub-menu.component.ts']) {
            for (const text of openingTags(read(file), /backdrop/)) expect(text, file).not.toContain(HUD_OBSTACLE_ATTR);
        }
    });
});
