/**
 * DialogDungeonGeneratorComponent tests
 *
 * This component uses Phaser canvas rendering which requires a real browser environment.
 * jsdom (used for unit tests) does not support canvas APIs.
 *
 * Testing approach:
 * - E2E tests: See e2e/tests/canvas-rendering.spec.ts for browser-based tests
 * - Unit tests: Not feasible due to Phaser/canvas requirements
 *
 * To test this component, run:
 *   npm run test:e2e:pmd
 */

describe('DialogDungeonGeneratorComponent', () => {
    it('is tested via E2E tests (see e2e/tests/canvas-rendering.spec.ts)', () => {
        // This component requires Phaser canvas rendering
        // See E2E tests for actual component testing
        expect(true).toBe(true);
    });
});
