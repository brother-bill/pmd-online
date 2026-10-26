import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Scenes } from '../enums/scenes';
import {
    SCENE_REGISTRY,
    WORLD_SCENES,
    sceneClaimsEnter,
    sceneEscOpensMenu,
    sceneHasHubMenu,
} from './scene-registry';

/**
 * The registry is the one table two unrelated subsystems read, so the thing
 * worth testing about it is DRIFT — a scene that grows a behaviour and
 * forgets to say so here.
 *
 * `claimsEnter` is the newest of those, and it is the one with a keyboard
 * collision behind it. Owner, 2026-09-21: Enter with no menu open opens the
 * chat composer. The hub has bound Enter to the dungeon gate since it
 * shipped and the club to "use what is in front of you"; the chat widget
 * skips the key on any scene that says `claimsEnter`, so a scene that binds
 * `keydown-ENTER` without saying so gets BOTH — the gate and the composer,
 * off one press — and a scene that says so without binding it loses Enter
 * for nothing.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach `process` via globalThis — a bare one fails the bundle step (the
// same note ui-scale.config.spec.ts and the chat widget's spec carry).
const appRoot = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';

/**
 * Every scene source file that binds ENTER, and the scene it is.
 *
 * Hand-written on purpose: the scenes do not declare their own key
 * uniformly (the hub takes a `DistrictDescriptor`, the club a bare
 * `Scenes.Club`), so a scan cannot resolve file → key on its own. The test
 * below asserts this table is EXHAUSTIVE in both directions, which is the
 * part a scan can do and a human cannot be trusted to.
 */
const ENTER_BINDINGS: readonly { file: string; scene: Scenes }[] = [
    { file: 'core/scenes/hub-world/hub-world.scene.ts', scene: Scenes.HubWorld },
    { file: 'core/scenes/club/club.scene.ts', scene: Scenes.Club },
];

/** Every .ts file under src/app, so a new scene cannot hide from the scan. */
function sourceFiles(dir: string, found: string[] = []): string[] {
    for (const entry of readdirSync(join(appRoot, 'src/app', dir), { withFileTypes: true })) {
        const path = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.isDirectory()) sourceFiles(path, found);
        else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) found.push(path);
    }
    return found;
}

describe('scene registry — ENTER ownership is declared once', () => {
    it('lists every source file that binds keydown-ENTER', () => {
        // The CALL, not the phrase: this file and the widget both name the
        // event in prose, and a comment is not a binding.
        const bound = /\.on\(\s*['"]keydown-ENTER['"]/;
        const binding = sourceFiles('').filter(file =>
            bound.test(readFileSync(join(appRoot, 'src/app', file), 'utf8')),
        );
        // Both directions: a new binder must be added here (and to the
        // registry), and a removed binding must not leave a stale claim.
        expect(binding.sort()).toEqual(ENTER_BINDINGS.map(e => e.file).sort());
    });

    it('marks exactly those scenes as claiming Enter', () => {
        for (const { file, scene } of ENTER_BINDINGS) {
            expect(sceneClaimsEnter(scene), `${file} binds Enter`).toBe(true);
        }
        const claimed = SCENE_REGISTRY.filter(entry => entry.claimsEnter).map(e => e.key);
        expect(claimed.sort()).toEqual(ENTER_BINDINGS.map(e => e.scene).sort());
    });

    it('leaves Enter to chat everywhere a player can talk from, bar the two', () => {
        // The dungeon is the surface the owner's 2026-09-21 report is about,
        // and the districts are the ones a new map lands on — none of them
        // may quietly claim the key.
        //
        // The exceptions are named, not derived from the registry (that would
        // assert the table against itself): the hub's gate, and the Stadium,
        // which became a world scene the same day it joined the party's
        // presence room and kept the "use what is in front of you" binding it
        // has always had.
        const claimants: readonly Scenes[] = [Scenes.HubWorld, Scenes.Club];
        for (const key of WORLD_SCENES) {
            if (claimants.includes(key as Scenes)) continue;
            expect(sceneClaimsEnter(key), key).toBe(false);
        }
        for (const key of claimants) expect(sceneClaimsEnter(key), key).toBe(true);
    });

    it('treats an unregistered scene key as not claiming Enter', () => {
        // The safe default: chat opening is recoverable (Escape), a
        // swallowed keystroke on an unknown scene is not.
        expect(sceneClaimsEnter('SomeSceneThatDoesNotExist')).toBe(false);
        expect(sceneClaimsEnter('')).toBe(false);
    });
});

/**
 * The Tab / START menu's mount list, the `claimsEnter` column's sibling and
 * the same kind of table: one place that says where a key does something, so
 * two components cannot each believe they own it.
 *
 * `HubMenuComponent` is mounted ONCE for the whole game now. Before that it
 * was mounted under the overlay's `HubWorldScene` case, which is why Tab
 * opened nothing in the districts, the Stadium, the plot or the house.
 */
describe('scene registry — where the Tab menu lives', () => {
    it('names every town-side scene', () => {
        const townSide: readonly Scenes[] = [
            Scenes.HubWorld,
            Scenes.DistrictNorth,
            Scenes.DistrictSouth,
            Scenes.Club,
            Scenes.Restaurant,
            Scenes.Plot,
            Scenes.HomeRoom,
            Scenes.Zone,
        ];
        for (const key of townSide) expect(sceneHasHubMenu(key), key).toBe(true);
        const declared = SCENE_REGISTRY.filter(entry => entry.hubMenu).map(e => e.key);
        expect(declared.sort()).toEqual([...townSide].sort());
    });

    it('leaves the dungeon floor to its own ground menu', () => {
        // Both bind Tab. `dungeon-ground-menu.component.ts` is the floor's,
        // and two menus off one press is the collision this column prevents.
        expect(sceneHasHubMenu(Scenes.Dungeon)).toBe(false);
    });

    it('is a world scene wherever it appears', () => {
        // Not the same set (the dungeon is a world scene without a hub menu),
        // but nothing outside it: a pre-game scene has no bag, no team and no
        // leader to open a menu onto.
        for (const entry of SCENE_REGISTRY) {
            if (entry.hubMenu) expect(entry.world, entry.key).toBe(true);
        }
    });

    it('treats an unregistered scene key as having no menu', () => {
        // The opposite default to `sceneClaimsEnter`, and deliberately: this
        // one decides whether Tab is SWALLOWED, and a swallowed Tab on a
        // scene nobody declared is a keyboard trap (WCAG 2.1.2).
        expect(sceneHasHubMenu('SomeSceneThatDoesNotExist')).toBe(false);
        expect(sceneHasHubMenu(undefined)).toBe(false);
        expect(sceneHasHubMenu('')).toBe(false);
    });
});


/**
 * Escape opens the Tab menu on a town map (the square's Escape → audio
 * settings handler is gone; Settings is a row of the menu). Not everywhere
 * the menu lives: two town rooms already answer Escape themselves, and one
 * press must never both leave the Stadium (or pause the café) and open the
 * menu over whatever comes next.
 */
describe('scene registry — where Escape opens the Tab menu', () => {
    /**
     * Every scene source that binds Escape, and the scene it is — the
     * `ENTER_BINDINGS` table's twin, and exhaustive in both directions the
     * same way. The café polls a key object rather than listening for the
     * event, so the scan matches both spellings.
     */
    const ESC_BINDINGS: readonly { file: string; scene: Scenes }[] = [
        { file: 'core/scenes/club/club.scene.ts', scene: Scenes.Club },
        { file: 'core/scenes/restaurant/restaurant.scene.ts', scene: Scenes.Restaurant },
        { file: 'core/scenes/dungeon/dungeon.scene.ts', scene: Scenes.Dungeon },
        { file: 'core/scenes/colosseum/colosseum.scene.ts', scene: Scenes.Colosseum },
    ];

    it('opens it on the square, both districts, the plot and the house', () => {
        const opens: readonly Scenes[] = [
            Scenes.HubWorld,
            Scenes.HomeRoom,
            Scenes.Zone,
            Scenes.Plot,
            Scenes.DistrictNorth,
            Scenes.DistrictSouth,
        ];
        for (const key of opens) expect(sceneEscOpensMenu(key), key).toBe(true);
        const declared = SCENE_REGISTRY.filter(entry => entry.escOpensMenu).map(e => e.key);
        expect(declared.sort()).toEqual([...opens].sort());
    });

    it('leaves Escape to the Stadium (leave) and the café (pause)', () => {
        expect(sceneEscOpensMenu(Scenes.Club)).toBe(false);
        expect(sceneEscOpensMenu(Scenes.Restaurant)).toBe(false);
        // Still menu scenes: Tab and START open it there as before.
        expect(sceneHasHubMenu(Scenes.Club)).toBe(true);
        expect(sceneHasHubMenu(Scenes.Restaurant)).toBe(true);
    });

    it('is only declared on a scene that has the menu at all', () => {
        for (const entry of SCENE_REGISTRY) {
            if (entry.escOpensMenu) expect(entry.hubMenu, entry.key).toBe(true);
        }
        for (const key of [Scenes.Dungeon, Scenes.MainMenu, Scenes.Title, 'SomeSceneThatDoesNotExist', '', undefined]) {
            expect(sceneEscOpensMenu(key), String(key)).toBe(false);
        }
    });

    it('lists every scene source that binds Escape, and none of them opens the menu on it', () => {
        const bound = /\.on\(\s*['"]keydown-ESC['"]|KeyCodes\.ESC\b/;
        const binding = sourceFiles('').filter(file =>
            bound.test(readFileSync(join(appRoot, 'src/app', file), 'utf8')),
        );
        expect(binding.sort()).toEqual(ESC_BINDINGS.map(e => e.file).sort());
        for (const { file, scene } of ESC_BINDINGS) {
            expect(sceneEscOpensMenu(scene), `${file} binds Escape`).toBe(false);
        }
    });
});
