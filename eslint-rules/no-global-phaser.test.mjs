/**
 * `pmd/no-global-phaser` against the shapes doc 47 §2.7 counted — every kind
 * of the 36 runtime sites is an `invalid` case below, and every kind of the
 * ~70 type-only files is a `valid` one. Run: `pnpm run test:lint-rules`.
 */
import { describe, it } from 'node:test';
import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import rule from './no-global-phaser.mjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({
    languageOptions: { parser: tseslint.parser, ecmaVersion: 'latest', sourceType: 'module' },
});

const bare = { messageId: 'bareGlobal' };

tester.run('no-global-phaser', rule, {
    valid: [
        // The fix: a value import.
        `import Phaser from 'phaser';
         this.events.on(Phaser.Scenes.Events.SHUTDOWN, () => {});`,
        `import Phaser, { Scene } from 'phaser';
         const k = Phaser.Input.Keyboard.KeyCodes.SHIFT;`,
        // Type positions through the d.ts global namespace — erased, harmless.
        `let scene: Phaser.Scene;
         function f(s: Phaser.GameObjects.Sprite): Phaser.Math.Vector2 { return s as never; }`,
        `interface Held { key?: Phaser.Input.Keyboard.Key; cam: Phaser.Cameras.Scene2D.Camera }`,
        `type Ev = typeof Phaser.Scenes.Events;`,
        `const x = {} as Phaser.Types.Core.GameConfig;`,
        // …and through a type-only import (tsc owns value uses there: TS1361).
        `import type Phaser from 'phaser';
         let body: Phaser.Physics.Arcade.Body;`,
        // A local binding named Phaser is not the global.
        `function f(Phaser: { Math: { Clamp(n: number): number } }) { return Phaser.Math.Clamp(1); }`,
        // Unrelated globals and stubs.
        `const w = window.innerWidth; vi.stubGlobal('fetch', () => {});`,
    ],
    invalid: [
        // base.scene.ts — the one that took down every scene in init.
        { code: `this.events.on(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);`, errors: [bare] },
        { code: `scene.events.once(Phaser.Scenes.Events.CREATE, () => {});`, errors: [bare] },
        // district.scene.ts — at module load.
        {
            code: `const CAMERA_FADE_EVENTS = {
                outComplete: Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE,
                inStart: Phaser.Cameras.Scene2D.Events.FADE_IN_START,
            };`,
            errors: [bare, bare],
        },
        { code: `this.load.once(Phaser.Loader.Events.COMPLETE, done);`, errors: [bare] },
        { code: `if (Phaser.Input.Keyboard.JustDown(key)) go();`, errors: [bare] },
        { code: `kb.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);`, errors: [bare] },
        { code: `const z = Phaser.Math.Clamp(v, 0, 1);`, errors: [bare] },
        { code: `const d = Phaser.Math.Distance.Between(0, 0, 1, 1);`, errors: [bare] },
        { code: `const r = new Phaser.Math.RandomDataGenerator(['1']);`, errors: [bare] },
        { code: `tex.setFilter(Phaser.Textures.FilterMode.NEAREST);`, errors: [bare] },
        { code: `img.setBlendMode(Phaser.BlendModes.ADD);`, errors: [bare] },
        // A value use still counts in a file that also names Phaser as a type.
        {
            code: `import type { Scene } from 'phaser';
                   function f(s: Scene, k: Phaser.Input.Keyboard.Key) { return Phaser.Input.Keyboard.JustDown(k); }`,
            errors: [bare],
        },
        // The global object, however it is reached.
        { code: `const P = window.Phaser;`, errors: [{ messageId: 'globalProperty' }] },
        { code: `globalThis['Phaser'] = {};`, errors: [{ messageId: 'globalProperty' }] },
        {
            code: `(globalThis as { Phaser?: unknown }).Phaser = { Scenes: {} };`,
            errors: [{ messageId: 'globalProperty' }],
        },
        // The spec-side crutch that kept the global alive in unit tests.
        { code: `vi.stubGlobal('Phaser', {});`, errors: [{ messageId: 'stubGlobal' }] },
    ],
});
