import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Scenes } from '../enums/scenes';
import { SCENE_REGISTRY, WORLD_SCENES, sceneClaimsEnter } from './scene-registry';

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
