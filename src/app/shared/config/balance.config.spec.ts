import {
    BALANCE,
    applyEnemyDamageTuning,
    enemyDamageScalarFor,
    getEnemyBpCap,
    isMeleeRange,
    isMoveBpAllowedForEnemy,
} from './balance.config';
import { HOME_TIER_COUNT } from './home.config';
import { WORLD_TICK_MS } from '@singularity/pmd-contracts';

describe('balance.config', () => {
    it('bounds the Sentry Duty purse by what a day of the Play Yard pays', () => {
        const bands = BALANCE.sentryDutyRewards;
        const yardWinsPerDay = BALANCE.yardTicketCapPerDay / BALANCE.yardTicketsPerWin;
        const maxScore = BALANCE.sentryDutyVisitors * BALANCE.sentryDutyPointsByClue[0];
        expect(bands[0].minScore).toBe(0);
        for (const [index, band] of bands.entries()) {
            expect(band.poke).toBeLessThanOrEqual(BALANCE.yardTicketCapPerDay * BALANCE.sentryDutyPokePerYardTicket);
            expect(band.rankPoints).toBeLessThanOrEqual(yardWinsPerDay);
            expect(band.minScore).toBeLessThanOrEqual(maxScore);
            if (index === 0) continue;
            const below = bands[index - 1];
            expect(band.minScore).toBeGreaterThan(below.minScore);
            expect(band.poke).toBeGreaterThan(below.poke);
            expect(band.rankPoints).toBeGreaterThanOrEqual(below.rankPoints);
        }
        expect(BALANCE.sentryDutyWeightBandsKg).toHaveLength(4);
        expect([...BALANCE.sentryDutyPointsByClue]).toEqual([3, 2, 1]);
    });

    it('paces world presence at the relay tick, and draws a ghost at least two reports behind', () => {
        expect(BALANCE.worldPresenceMinGapMs).toBe(WORLD_TICK_MS);
        // The party link keeps #2159's wider gap; the world never paces slower than it.
        expect(BALANCE.worldPresenceMinGapMs).toBeLessThanOrEqual(BALANCE.partyPresenceMinGapMs);
        const interp = BALANCE.ghostInterp;
        expect(interp.multiple).toBeGreaterThanOrEqual(2);
        expect(interp.floorMs).toBeLessThanOrEqual(interp.initialMs);
        expect(interp.initialMs).toBeLessThanOrEqual(interp.ceilMs);
        // Room for two P2P reports, the slower of the two links.
        expect(interp.ceilMs).toBeGreaterThanOrEqual(interp.multiple * BALANCE.partyPresenceMinGapMs);
        expect(interp.window).toBeGreaterThanOrEqual(interp.minSamples);
    });

    it('bounds zone ambience resources and supplies shared water and biome defaults', () => {
        const { limits, water, biome, maxDeltaMs } = BALANCE.zoneAmbience;
        expect(limits.maxTotalVertices).toBeGreaterThanOrEqual(limits.maxVerticesPerPolygon);
        expect(limits.maxPaintingPixels * limits.retainedBytesPerPixel).toBeLessThanOrEqual(limits.resourceBudgetBytes);
        expect(limits.maxAtlasPixels).toBeLessThanOrEqual(limits.maxAtlasDimension ** 2);
        expect(water.spray.count + biome.particleCount).toBeLessThanOrEqual(limits.maxParticles);
        expect(water.frameCount).toBeGreaterThan(1);
        expect(biome.frameCount).toBeGreaterThan(1);
        expect(maxDeltaMs).toBeGreaterThan(0);
        for (const opacity of [water.opacity, water.falling.opacity, water.shoreline.opacity, water.spray.opacity, biome.opacity]) {
            expect(opacity).toBeGreaterThan(0);
            expect(opacity).toBeLessThanOrEqual(1);
        }
        for (const value of [water.fps, biome.fps, water.still.phaseRateHz, water.flowing.phaseRateHz,
            water.still.wavelengthPx, water.flowing.wavelengthPx, water.falling.wavelengthPx,
            water.falling.speedPxPerSecond, water.shoreline.widthPx, water.shoreline.phaseRateHz,
            water.shoreline.wavelengthPx, water.spray.lifetimeMs, biome.lifetimeMs,
            water.spray.ratePerSecond, biome.ratePerSecond, biome.wavelengthPx, biome.phaseRateHz]) {
            expect(Number.isFinite(value)).toBe(true);
            expect(value).toBeGreaterThan(0);
        }
        expect(biome.forest.effect).toBe('leaves');
        expect(biome.ice.effect).toBe('snow');
        expect(biome.desert.effect).toBe('dust');
        expect(biome.swamp.effect).toBe('fireflies');
        expect(biome.volcano.effect).toBe('embers');
        expect([biome.cave.effect, biome.plains.effect]).toEqual(['none', 'none']);
        expect([biome.beach.effect, biome.badlands.effect, biome.mountain.effect, biome.isle.effect]).toEqual(['sand', 'grit', 'clouds', 'petals']);
        expect(biome.lightMoteStride).toBe(2);
    });
    it('bounds outdoor derived resources and keeps the civil keyframes ordered', () => {
        const lighting = BALANCE.lighting;
        expect(lighting.derivedBudgetBytes).toBe(32 * 1024 * 1024);
        expect(lighting.retainedBytesPerPixel).toBe(8);
        expect(lighting.keyframes.map(frame => frame.minute)).toEqual([300, 420, 600, 960, 1140, 1260]);
        expect(lighting.emissionThreshold).toBe(0.35);
        expect(lighting.windows.maxFillPixels).toBeLessThanOrEqual(lighting.windows.maxRegionPixels);
        expect(lighting.windows.rimPixels).toBeGreaterThanOrEqual(1);
        expect(lighting.windows.rimPixels).toBeLessThanOrEqual(2);
    });

    it('sizes every home *ByTier table to the tiers HOME_TIERS defines', () => {
        const byTier = Object.keys(BALANCE).filter(key => key.endsWith('ByTier'));
        // A new *ByTier table is a home-tier table until someone says
        // otherwise here — found by name, so it cannot be left out.
        expect(byTier.sort()).toEqual(
            [
                'homeExteriorSlotsByTier',
                'homeResidentsByTier',
                'homeRoomsByTier',
                'homeSlotsByTier',
                'homeStorageStacksByTier',
                'packHomeRoomsByTier',
                'yardRadiusByTier',
            ].sort(),
        );
        for (const key of byTier) {
            const table = BALANCE[key as keyof typeof BALANCE] as readonly unknown[];
            expect(table.length, key).toBe(HOME_TIER_COUNT);
        }
    });

    it('bounds the previous expedition log kept on this device', () => {
        expect(BALANCE.lastRunLogLines).toBe(120);
        expect(BALANCE.lastRunLogMaxChars).toBe(48_000);
        expect(BALANCE.lastRunLogPageSize).toBe(10);
    });

    it('carries every number active play time needs (#5150)', () => {
        expect(BALANCE.playtime).toEqual({
            idleMs: 120_000,
            flushIntervalMs: 60_000,
            publishIntervalMs: 1_000,
            maxDevices: 32,
        });
        // The live readout updates more often than the save is written, and
        // the save more often than the idle cutoff would stop the clock.
        expect(BALANCE.playtime.publishIntervalMs).toBeLessThan(BALANCE.playtime.flushIntervalMs);
        expect(BALANCE.playtime.flushIntervalMs).toBeLessThan(BALANCE.playtime.idleMs);
    });

    describe('applyEnemyDamageTuning', () => {
        it('scales melee enemy damage by the enemy scalar only', () => {
            expect(applyEnemyDamageTuning(100, { range: 'front-1' })).toBe(
                Math.floor(100 * enemyDamageScalarFor(1)),
            );
        });

        it('compounds the ranged penalty for non-melee ranges', () => {
            expect(applyEnemyDamageTuning(100, { range: 'front-10' })).toBe(
                Math.round(100 * enemyDamageScalarFor(1) * BALANCE.enemyRangedPenalty),
            );
            expect(applyEnemyDamageTuning(100, { range: 'front-10-piercing' })).toBe(
                Math.round(100 * enemyDamageScalarFor(1) * BALANCE.enemyRangedPenalty),
            );
            expect(applyEnemyDamageTuning(100, { range: 'room' })).toBe(
                Math.round(100 * enemyDamageScalarFor(1) * BALANCE.enemyRangedPenalty),
            );
        });

        it('treats around-1 and self as melee (no ranged penalty)', () => {
            expect(applyEnemyDamageTuning(100, { range: 'around-1' })).toBe(
                Math.floor(100 * enemyDamageScalarFor(1)),
            );
            expect(isMeleeRange('self')).toBe(true);
            expect(isMeleeRange('front-2')).toBe(false);
        });

        it('never reduces a real hit below enemyMinDamage (over-leveled chip)', () => {
            expect(applyEnemyDamageTuning(1, { range: 'front-10' })).toBe(BALANCE.enemyMinDamage);
            expect(applyEnemyDamageTuning(2, { range: 'room' })).toBe(
                Math.round(2 * enemyDamageScalarFor(1) * BALANCE.enemyRangedPenalty),
            );
        });

        it('puts a boss body\'s own factor on the boss scalar, and on no other', () => {
            expect(applyEnemyDamageTuning(100, { range: 'front-1', isBoss: true, bossDamageScale: 0.5 })).toBe(Math.round(100 * BALANCE.bossDamageScalar * 0.5));
            expect(applyEnemyDamageTuning(100, { range: 'front-1', isBoss: true })).toBe(Math.round(100 * BALANCE.bossDamageScalar));
            expect(applyEnemyDamageTuning(100, { range: 'front-1', bossDamageScale: 0.5 })).toBe(Math.round(100 * enemyDamageScalarFor(1)));
        });

        it('reads the regular enemy scalar off the attacker level (enemyDamageScalarByLevel)', () => {
            const rows = BALANCE.enemyDamageScalarByLevel;
            // Absent level reads as the first row, the opening dungeons' one.
            expect(applyEnemyDamageTuning(100, { range: 'front-1' })).toBe(Math.round(100 * rows[0]!.scalar));
            for (const row of rows.filter(r => Number.isFinite(r.maxLevel))) {
                expect(enemyDamageScalarFor(row.maxLevel)).toBe(row.scalar);
                expect(applyEnemyDamageTuning(100, { range: 'front-1', attackerLevel: row.maxLevel })).toBe(
                    Math.round(100 * row.scalar),
                );
            }
            // Past the last finite row, the last row; the rows are in level order.
            expect(enemyDamageScalarFor(100)).toBe(rows[rows.length - 1]!.scalar);
            for (let i = 1; i < rows.length; i++) {
                expect(rows[i]!.maxLevel).toBeGreaterThan(rows[i - 1]!.maxLevel);
            }
        });

        it('leaves boss and raid scalars off the level rows', () => {
            expect(applyEnemyDamageTuning(100, { range: 'front-1', isBoss: true, attackerLevel: 100 })).toBe(
                Math.round(100 * BALANCE.bossDamageScalar),
            );
            expect(applyEnemyDamageTuning(100, { range: 'front-1', isRaidBoss: true, attackerLevel: 100 })).toBe(
                Math.round(100 * BALANCE.raidBossDamageScalar),
            );
        });

        it('passes zero/negative damage through untouched', () => {
            expect(applyEnemyDamageTuning(0, { range: 'front-1' })).toBe(0);
        });

        it('uses the boss scalar for boss attackers', () => {
            expect(applyEnemyDamageTuning(100, { range: 'front-1', isBoss: true })).toBe(
                Math.floor(100 * BALANCE.bossDamageScalar),
            );
        });

        it('exempts bosses from the ranged penalty', () => {
            expect(applyEnemyDamageTuning(100, { range: 'front-10', isBoss: true })).toBe(
                Math.floor(100 * BALANCE.bossDamageScalar),
            );
        });

        describe('weekly raid bosses', () => {
            it('hit harder than a story boss and skip the ranged penalty', () => {
                const raid = applyEnemyDamageTuning(100, {
                    range: 'front-1',
                    isRaidBoss: true,
                });
                expect(raid).toBe(Math.round(100 * BALANCE.raidBossDamageScalar));
                expect(raid).toBeGreaterThan(
                    applyEnemyDamageTuning(100, { range: 'front-1', isBoss: true }),
                );
                // Ranged raid attacks are not shaved either.
                expect(
                    applyEnemyDamageTuning(100, { range: 'room', isRaidBoss: true }),
                ).toBe(raid);
            });

            it('enrages below the HP threshold, and only then', () => {
                const healthy = applyEnemyDamageTuning(100, {
                    range: 'front-1',
                    isRaidBoss: true,
                    attackerHpFraction: 1,
                });
                const atThreshold = applyEnemyDamageTuning(100, {
                    range: 'front-1',
                    isRaidBoss: true,
                    attackerHpFraction: BALANCE.raidBossEnrageAtHpFraction,
                });
                const wounded = applyEnemyDamageTuning(100, {
                    range: 'front-1',
                    isRaidBoss: true,
                    attackerHpFraction: BALANCE.raidBossEnrageAtHpFraction - 0.01,
                });
                expect(atThreshold).toBe(healthy); // strictly below, not at
                expect(wounded).toBe(
                    Math.round(
                        100 * BALANCE.raidBossDamageScalar * BALANCE.raidBossEnrageDamage,
                    ),
                );
            });

            it('never enrages a normal boss or a mob', () => {
                const ctx = { range: 'front-1' as const, attackerHpFraction: 0.05 };
                expect(applyEnemyDamageTuning(100, { ...ctx, isBoss: true })).toBe(
                    Math.floor(100 * BALANCE.bossDamageScalar),
                );
                expect(applyEnemyDamageTuning(100, ctx)).toBe(
                    Math.round(100 * enemyDamageScalarFor(1)),
                );
            });
        });
    });

    describe('getEnemyBpCap', () => {
        it('pins the cap table from the design doc', () => {
            expect(getEnemyBpCap(1)).toBe(40);
            expect(getEnemyBpCap(10)).toBe(40);
            expect(getEnemyBpCap(11)).toBe(60);
            expect(getEnemyBpCap(25)).toBe(60);
            expect(getEnemyBpCap(26)).toBe(80);
            expect(getEnemyBpCap(50)).toBe(80);
            expect(getEnemyBpCap(51)).toBe(Infinity);
            expect(getEnemyBpCap(100)).toBe(Infinity);
        });

        it('falls back to no cap above the table', () => {
            expect(getEnemyBpCap(101)).toBe(Infinity);
        });
    });

    describe('isMoveBpAllowedForEnemy', () => {
        it('blocks nukes at low dungeon levels', () => {
            expect(isMoveBpAllowedForEnemy(90, 5)).toBe(false); // Sludge Bomb at DL5
            expect(isMoveBpAllowedForEnemy(40, 5)).toBe(true); // Tackle at DL5
        });

        it('allows anything at endgame dungeon levels', () => {
            expect(isMoveBpAllowedForEnemy(250, 100)).toBe(true);
        });

        it('gives bosses their own cap, never below the mob tier', () => {
            expect(isMoveBpAllowedForEnemy(60, 5, true)).toBe(true); // mob cap 40
            expect(isMoveBpAllowedForEnemy(70, 5, true)).toBe(false); // above boss cap
            expect(isMoveBpAllowedForEnemy(80, 30, true)).toBe(true); // mob tier 80 wins
            expect(isMoveBpAllowedForEnemy(250, 100, true)).toBe(true); // tier Infinity wins
        });
    });
});
