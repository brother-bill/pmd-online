import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A SOURCE audit, the wiring half of `coop-allies.spec.ts` as
 * `run-entrants-wiring.spec.ts` is to its own. The two places a local ally's
 * body reaches a floor sit deep in `DungeonScene` (a floor build, a recruit
 * prompt answered mid-fight), and what has to hold is that both ask ONE
 * question, `mayFieldLocalAllies` with the run's latch (doc 51 §3 E) —
 * never the live peer list a link blip empties.
 */

// Specs are bundled for the browser but execute in Node from the app root
// (the same reach as `i18n-keys.spec.ts`).
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const APP = join(nodeProcess?.cwd() ?? '', 'src/app');
const sceneSource = readFileSync(join(APP, 'features/dungeon/scenes/dungeon.scene.ts'), 'utf8');
const sessionSource = readFileSync(join(APP, 'features/multiplayer/services/party-session.service.ts'), 'utf8');

/** The text of a brace-delimited block starting at the first `opener`. */
function blockAfter(source: string, opener: string): string {
    const start = source.indexOf(opener);
    expect(start, `${opener} not found`).toBeGreaterThanOrEqual(0);
    const open = source.indexOf('{', start + opener.length - 1);
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') depth++;
        else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error(`${opener} never closes`);
}

const spawnPartyAllies = blockAfter(sceneSource, 'private async spawnPartyAllies(');
// The recruit prompt's body: `offerWildRecruit`, from its name to the end of
// the method (its first brace is the parameter's type, so slice on the body),
// then `placeWildRecruit`, where it puts the recruit that said yes.
const onWildRecruit =
    blockAfter(
        sceneSource.slice(sceneSource.indexOf('private async offerWildRecruit(')),
        "}): Promise<'party' | 'storage' | null> {",
    ) + blockAfter(sceneSource, 'private async placeWildRecruit(');
const door = blockAfter(sceneSource, 'private mayFieldLocalAllies(): boolean');

describe('co-op floors hold no local-only ally (wiring)', () => {
    it('gates the saved party on the predicate, not on the live peer list', () => {
        expect(spawnPartyAllies).toMatch(/if \(!this\.mayFieldLocalAllies\(\)\) return;/);
        expect(spawnPartyAllies).not.toMatch(/peers\(\)\.length/);
    });

    it('keeps a co-op recruit on the roster but off the floor', () => {
        const gate = onWildRecruit.indexOf('!this.mayFieldLocalAllies()');
        const spawn = onWildRecruit.indexOf('this.spawnAllyEntity(');
        expect(gate).toBeGreaterThan(onWildRecruit.indexOf('this.saveService.addToRoster('));
        expect(gate).toBeGreaterThanOrEqual(0);
        expect(spawn).toBeGreaterThan(gate);
        // Still reported as a party join, so the log line and the column play.
        expect(onWildRecruit).toMatch(/!this\.mayFieldLocalAllies\(\)\) return 'party';/);
        expect(onWildRecruit).not.toMatch(/peers\(\)\.length/);
    });

    it('asks the pure predicate with the run latch in the door both sites use', () => {
        expect(sceneSource).toMatch(/import \{ mayFieldLocalAllies \} from '\.\/coop-allies';/);
        expect(door).toMatch(/return mayFieldLocalAllies\(\{/);
        expect(door).toMatch(/partyRun: this\.run\.partyRun\(\)/);
    });

    it('feeds the latch from the party session', () => {
        expect(sessionSource).toMatch(/\.notePartyPresence\(present\)/);
    });
});
