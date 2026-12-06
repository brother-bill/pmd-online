import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The guard against new per-move patches in the combat resolver (doc 83,
 * parent #5461). A move's mechanics belong in its category's rule file
 * (`shared/lib/pokemon-data/move-rules/`), read through `getMoveMechanics`,
 * not in one more `if (moveName === 'X')` or one more by-name table.
 *
 * This counts the by-name branches in `combat-resolver.ts`:
 *  - a move name compared to a string or a named constant
 *    (`moveName === 'Solar Beam'`, `moveName !== NAPPING_MOVE`,
 *    `charging?.moveName === BIDE_MOVE`);
 *  - a by-name table read on the move name (`MOVE_CALLERS[moveName]`,
 *    `BLOW_AWAY_MOVES.has(moveName)`).
 * Comments are left out, and `moveName === undefined` is not a branch.
 *
 * The budget may only go down. A child of doc 83 that moves a branch into
 * a rule file lowers `MOVE_BRANCH_BUDGET` to the new count in the same
 * change; this spec fails until it does, so the number never drifts up
 * again behind a removal.
 */
const MOVE_BRANCH_BUDGET = 46;

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const ROOT = nodeProcess?.cwd() ?? '';
const RESOLVER = join(ROOT, 'src/app/features/dungeon/lib/turn-system/combat-resolver.ts');

/** A move name (a variable or a property) against a string literal or a SCREAMING_CASE constant. */
const NAME_COMPARISON =
    /\bmoveName\s*[!=]==\s*(?:'[^']*'|"[^"]*"|[A-Z][A-Z0-9_]*\b)|(?:'[^']*'|"[^"]*"|\b[A-Z][A-Z0-9_]*)\s*[!=]==\s*(?:\w+(?:\?\.|\.))*moveName\b/g;

/** A SCREAMING_CASE table read with the move name. */
const TABLE_READ = /\b[A-Z][A-Z0-9_]*(?:\.has\(\s*moveName\s*\)|\.includes\(\s*moveName\s*\)|\[\s*moveName\s*\])/g;

/** The source with every comment blanked out. */
function withoutComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

/** Each by-name branch in the source, as the text that matched. */
function moveNameBranches(source: string): string[] {
    const code = withoutComments(source);
    return [...code.matchAll(NAME_COMPARISON), ...code.matchAll(TABLE_READ)].map(match => match[0]);
}

describe('move-name branches in combat-resolver.ts', () => {
    it('counts both shapes of branch and skips comments and undefined checks', () => {
        const sample = [
            "if (moveName === 'Solar Beam') {}",
            'if (moveName !== NAPPING_MOVE) {}',
            'if (target.stats.charging?.moveName === BIDE_MOVE) {}',
            'const caller = MOVE_CALLERS[moveName];',
            'if (BLOW_AWAY_MOVES.has(moveName)) {}',
            '// moveName === COMMENTED_MOVE',
            '/* MOVE_TABLE[moveName] */',
            'if (status.data?.moveName === undefined) {}',
            'if (getMoveMechanics(moveName).charge) {}',
        ].join('\n');
        expect(moveNameBranches(sample)).toHaveLength(5);
    });

    it(`holds at ${MOVE_BRANCH_BUDGET} and only ever goes down`, () => {
        const branches = moveNameBranches(readFileSync(RESOLVER, 'utf8'));
        expect(
            branches.length,
            `combat-resolver.ts has ${branches.length} move-name branches, more than its budget of ` +
                `${MOVE_BRANCH_BUDGET}. A move's mechanic goes in its rule file (move-rules/) and is read ` +
                'through getMoveMechanics, not in a new by-name branch.',
        ).toBeLessThanOrEqual(MOVE_BRANCH_BUDGET);
        expect(
            branches.length,
            `combat-resolver.ts is down to ${branches.length} move-name branches: lower MOVE_BRANCH_BUDGET ` +
                'in move-branch-budget.spec.ts to that number.',
        ).toBe(MOVE_BRANCH_BUDGET);
    });
});
