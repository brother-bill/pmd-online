import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { resultImpactDelayMs, type CombatResult } from './combat-resolver';
import { AppEvents, EventBus } from '../../../../shared/events';
import { logLine } from '../../../../shared/lib/log-line/log-line';

function present(results: CombatResult[]): void {
    const engine = new TurnEngine(
        { inventory: () => [] } as never,
        new EntityGrid(),
        { getTileAt: () => null } as never,
        { stats: createEntityStats('Pikachu', 10) } as never,
        {} as never,
    );
    (engine as unknown as {
        emitParticleForCombat(results: CombatResult[]): void;
    }).emitParticleForCombat(results);
}

function hit(overrides: Partial<CombatResult> = {}): CombatResult {
    return {
        hit: true, damage: 10, messages: [], targetDefeated: false,
        targetPosition: { x: 2, y: 1 }, ...overrides,
    };
}

describe('battle feedback', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('plays both cues for a super-effective critical at projectile impact', () => {
        const emit = vi.spyOn(EventBus, 'emit');
        const result = hit({
            isCritical: true,
            messages: [logLine('dungeon.log.combat.super-effective')],
            animationType: 'projectile',
            attackerPosition: { x: 1, y: 1 },
        });
        present([result]);
        expect(emit).not.toHaveBeenCalledWith(AppEvents.PLAY_BATTLE_SFX, expect.anything());

        vi.advanceTimersByTime(resultImpactDelayMs(result));
        expect(emit).toHaveBeenCalledWith(AppEvents.PLAY_BATTLE_SFX, { kind: 'hit', effectiveness: 1.4 });
        expect(emit).toHaveBeenCalledWith(AppEvents.PLAY_BATTLE_SFX, { kind: 'critical' });
        expect(emit.mock.calls.map(([event]) => event)).not.toContain('screen-shake');
    });

    it('accents a critical on a later target only once for the whole action', () => {
        const emit = vi.spyOn(EventBus, 'emit');
        present([hit(), hit({ isCritical: true }), hit({ isCritical: true })]);
        const criticals = emit.mock.calls.filter(([event, data]) =>
            event === AppEvents.PLAY_BATTLE_SFX && 'kind' in data && data.kind === 'critical',
        );
        expect(criticals).toHaveLength(1);
    });

    it('does not accent ordinary hits, misses or zero damage', () => {
        const emit = vi.spyOn(EventBus, 'emit');
        present([hit()]);
        present([hit({ isCritical: true, hit: false, damage: 0 })]);
        present([hit({ isCritical: true, damage: 0 })]);
        expect(emit).not.toHaveBeenCalledWith(AppEvents.PLAY_BATTLE_SFX, { kind: 'critical' });
        expect(emit).toHaveBeenCalledWith(AppEvents.PLAY_BATTLE_SFX, { kind: 'miss' });
    });
});
