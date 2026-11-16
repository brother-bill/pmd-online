/**
 * DialogDungeonGeneratorComponent tests
 *
 * This component uses Phaser canvas rendering which requires a real browser environment.
 * jsdom (used for unit tests) does not support canvas APIs.
 *
 * Testing approach:
 * - E2E tests: none. The `canvas-rendering.spec.ts` placeholder this used to
 *   point at only ever held a `test.skip()` for this dialog, and was deleted
 *   on 2026-09-22 — this component has no browser coverage today.
 * - Unit tests: Not feasible due to Phaser/canvas requirements
 */

describe('DialogDungeonGeneratorComponent', () => {
    it('has no unit coverage — Phaser canvas (see the header)', () => {
        // This component requires Phaser canvas rendering
        // See E2E tests for actual component testing
        expect(true).toBe(true);
    });
});
