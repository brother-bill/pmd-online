/**
 * `pmd/no-raw-frame-listener` against the shapes audit PMD-03 found in
 * `core/scenes/**`: every raw frame listener a scene made in `onCreate` is
 * an `invalid` case, and the helper layers that own their emitter (and the
 * scene's other events) are `valid` ones. Run: `pnpm run test:lint-rules`.
 */
import { describe, it } from 'node:test';
import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import rule from './no-raw-frame-listener.mjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({
    languageOptions: { parser: tseslint.parser, ecmaVersion: 'latest', sourceType: 'module' },
});

const raw = { messageId: 'rawFrameListener' };

tester.run('no-raw-frame-listener', rule, {
    valid: [
        // The fix: the helper, and its early-off handle.
        `this.onFrame('update', () => this.syncPartyPresence());`,
        `const stop = this.onFrame('postupdate', follow); stop();`,
        // BaseScene.onFrame's own call: the event is a variable.
        `this.events.on(event, fn);`,
        // The scene's other events are not per-frame.
        `this.events.on(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);`,
        `this.events.once('shutdown', () => openings.destroy());`,
        `this.events.once(Phaser.Scenes.Events.CREATE, () => resolve());`,
        // Taking one off is never the leak.
        `this.events.off('update', tick);`,
        // A layer handed the scene owns its emitter and unhooks in destroy().
        `scene.events.on('update', this.tick);`,
        `this.scene.events.on(Phaser.Scenes.Events.UPDATE, this.tick);`,
        `this.host.stage.events.on('update', step);`,
        // Not an emitter named events on this.
        `this.input.on('pointerdown', down); this.load.on('update', x);`,
    ],
    invalid: [
        // dungeon.scene.ts — the eight that stacked per visit.
        { code: `this.events.on('update', () => this.syncDarknessLayer());`, errors: [raw] },
        { code: `this.events.on('postupdate', () => this.chatBubbles?.updatePositions(anchor));`, errors: [raw] },
        { code: `this.events.on('update', (_time: number, delta: number) => overlay.update(delta));`, errors: [raw] },
        // …and the hand-unhooked kind, which was right only until somebody forgot.
        {
            code: `this.events.on('update', tick);
                   this.events.once('shutdown', () => this.events.off('update', tick));`,
            errors: [raw],
        },
        { code: `this.events.addListener('update', tick);`, errors: [raw] },
        { code: `this.events.once('update', () => go());`, errors: [raw] },
        { code: `this.events.on('preupdate', tick);`, errors: [raw] },
        { code: 'this.events.on(`update`, tick);', errors: [raw] },
        { code: `this.sys.events.on('update', tick);`, errors: [raw] },
        { code: `this.events.on(Phaser.Scenes.Events.UPDATE, tick);`, errors: [raw] },
        { code: `this.events.on(Phaser.Scenes.Events.POST_UPDATE, tick);`, errors: [raw] },
        { code: `this.events.on(Scenes.Events.PRE_UPDATE, tick);`, errors: [raw] },
    ],
});
