import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getMoveMechanics, moveDetails, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { MOVE_HEALS, NAPPING_MOVE } from './move-support';

/**
 * Every heal says the share it heals (owner 2026-12-19: "Match mainline
 * descriptions. Check other abilities do as they described", after Heal
 * Pulse healed 25% under a line that said 50%). A heal's line is what the
 * move panel shows (`moveDetails`: this game's line, else the mainline
 * shortDesc), and the share it states, read after its first heal verb, is
 * the share combat pays:
 *  - a MOVE_HEALS row's fraction (and Shore Up's sandstorm share after it),
 *    or the weather row's clear, sunny and other shares in that order;
 *  - the dex `heal` the status branch pays (Recover, Milk Drink);
 *  - the drain the strike pays (`getMoveMechanics(...).drain`, EoS's half).
 * A line that names no share ("by part of the damage dealt", Swallow's
 * stocks) promises none and passes; one that names a wrong share fails.
 */

const SHARE = /three quarters|two thirds|a quarter|a third|\bhalf\b|(\d+)%|(\d+)\/(\d+)/g;
const WORD_SHARES: Record<string, number> = {
    'three quarters': 3 / 4,
    'two thirds': 2 / 3,
    'a quarter': 1 / 4,
    'a third': 1 / 3,
    half: 1 / 2,
};

/** The shares a line states after its first heal verb, in order. */
function sharesSaid(text: string): number[] {
    const at = text.search(/\b(heal|recover|restor)/i);
    if (at < 0) return [];
    return [...text.slice(at).matchAll(SHARE)].map(([word, pct, num, den]) =>
        pct !== undefined ? Number(pct) / 100 : num !== undefined ? Number(num) / Number(den) : WORD_SHARES[word],
    );
}

/** The shares combat pays, in the order a line states them, or null for none it can name. */
function sharesPaid(name: string): number[] | null {
    const row = MOVE_HEALS[name];
    if (row?.kind === 'fraction') {
        return [row.num / row.den, ...(row.sandstorm ? [row.sandstorm[0] / row.sandstorm[1]] : [])];
    }
    if (row?.kind === 'weather') {
        const { clear, sunny, other } = BALANCE.weatherHealShare;
        return [clear, sunny, other];
    }
    if (row) return null; // Swallow: by its stocks
    const heal = pmdGenerations.get(9).moves.get(name)?.heal;
    if (heal && name !== NAPPING_MOVE) return [heal[0] / heal[1]];
    const drain = getMoveMechanics(name).drain;
    return drain ? [drain[0] / drain[1]] : null;
}

const HEALS = [...pmdGenerations.get(9).moves]
    .map(move => move.name)
    .filter(name => sharesPaid(name) !== null);

describe('heal lines: the share a heal states is the share it heals', () => {
    it('finds the heals (the tables, the dex heals and the drains)', () => {
        for (const name of ['Heal Pulse', 'Morning Sun', 'Shore Up', 'Recover', 'Milk Drink', 'Soft-Boiled', 'Giga Drain', 'Draining Kiss']) {
            expect(HEALS, name).toContain(name);
        }
    });

    it.each(HEALS)('%s', name => {
        const said = sharesSaid(moveDetails(name).description ?? '');
        if (said.length === 0) return;
        expect(said.map(share => share.toFixed(3))).toEqual(sharesPaid(name)!.map(share => share.toFixed(3)));
    });

    it('Heal Pulse heals the half its line promises (owner 2026-12-19)', () => {
        expect(sharesPaid('Heal Pulse')).toEqual([0.5]);
        expect(sharesSaid(moveDetails('Heal Pulse').description ?? '')).toEqual([0.5]);
    });
});
