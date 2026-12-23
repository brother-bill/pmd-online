import { Injectable, inject } from '@angular/core';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import type { PmdProfile, PmdRosterEntry } from '../../../../core/services/database/database.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';
import { iqSkillsLearned } from '../../../dungeon/lib/gummi-feed';
import {
    BERRY_JUICE_SETTING,
    JUICE_BERRY_IDS,
    berriesLeft,
    berryCount,
    berryJuiceToday,
    formatBerryJuice,
    parseBerryJuice,
    planBerryJuice,
    takeFromMix,
    type BerryPile,
} from '../../lib/berry-juice/berry-juice';

/** Why a juice was not drunk. Nothing is spent, and nothing counted, for any of these. */
export type BerryJuiceRefusal =
    /** Fewer berries than one IQ takes. */
    | 'too-few'
    /** The Pokémon is not on the roster any more. */
    | 'no-member'
    /** Its IQ is as high as it goes. */
    | 'iq-max'
    /** More berries than the day still takes. */
    | 'day-limit'
    /** Something in the mix is not there any more, or never belonged in it. */
    | 'missing'
    /** Its IQ changed since the juice was planned. */
    | 'stale';

export type BerryJuiceOutcome =
    | {
          kind: 'drank';
          /** What the team calls it (`pokemonName`). */
          name: string;
          /** Berries spent, always a multiple of `berriesPerIq`. */
          used: number;
          gain: number;
          iq: number;
          /** IQ skills it unlocked, by name. */
          skills: string[];
      }
    | { kind: 'refused'; reason: BerryJuiceRefusal };

/**
 * Berry juice (doc 45 §21): spends the berries of a mix, counts them against
 * the game day and raises one Pokémon's IQ. The rules are `berry-juice.ts`'s.
 *
 * One `SaveService.spendItems`, whose `record` writes the day's count and then
 * the IQ before any berry leaves. A tab dying in between can cost some of the
 * day's allowance or leave the berries behind, but never gives IQ that the
 * day did not count.
 */
@Injectable({ providedIn: 'root' })
export class BerryJuiceService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly clock = inject(GAME_CLOCK);

    /**
     * Berries this save may still blend today. A stamp ahead of today is
     * brought back here, or its count would be charged again tomorrow.
     */
    async leftToday(): Promise<number> {
        const now = this.clock.now();
        const record = recordOf(await this.save.getProfile());
        if (record.day <= berryJuiceToday(record, now).day) return berriesLeft(berryJuiceToday(record, now));
        return this.save.mutateProfile(current => {
            const today = berryJuiceToday(recordOf(current), now);
            return { patch: withRecord(current, today), result: berriesLeft(today) };
        });
    }

    /**
     * Give `memberId` the juice of `mix`. It spends only whole IQ points'
     * worth: the berries over, and those past the IQ cap, stay where they are.
     */
    async drink(memberId: string, mix: readonly BerryPile[]): Promise<BerryJuiceOutcome> {
        if (!mix.every(isBlendable)) return refused('missing');
        if (berryCount(mix) < BALANCE.berryJuice.berriesPerIq) return refused('too-few');
        const member = await this.member(memberId);
        if (!member) return refused('no-member');
        const before = member.iq ?? 0;
        const { gain, used } = planBerryJuice(before, berryCount(mix));
        if (gain === 0) return refused('iq-max');

        let reason: BerryJuiceRefusal = 'missing';
        const steps = takeFromMix(mix, used).map(part => ({ itemId: part.itemId, from: part.source, qty: part.count }));
        const spent = await this.save.spendItems(steps, {
            record: async () => {
                const fresh = await this.member(member.id);
                if (!fresh || (fresh.iq ?? 0) !== before) {
                    reason = fresh ? 'stale' : 'no-member';
                    return false;
                }
                if (!(await this.countToday(used))) {
                    reason = 'day-limit';
                    return false;
                }
                await this.save.updateRosterEntry(fresh.id, { iq: before + gain });
                return true;
            },
        });
        if (!spent) return refused(reason);
        this.sync.markDirty();
        return {
            kind: 'drank',
            name: pokemonName(member),
            used,
            gain,
            iq: before + gain,
            skills: iqSkillsLearned(member, before, before + gain),
        };
    }

    /** Count `berries` against today, or false when the day has no room for them all. */
    private countToday(berries: number): Promise<boolean> {
        return this.save.mutateProfile(current => {
            const today = berryJuiceToday(recordOf(current), this.clock.now());
            if (berries > berriesLeft(today)) return { patch: {}, result: false };
            return { patch: withRecord(current, { ...today, blended: today.blended + berries }), result: true };
        });
    }

    private async member(id: string): Promise<PmdRosterEntry | undefined> {
        return (await this.save.getRoster()).find(entry => entry.id === id);
    }
}

function recordOf(profile: PmdProfile) {
    return parseBerryJuice(profile.settings?.[BERRY_JUICE_SETTING]);
}

function withRecord(profile: PmdProfile, record: Parameters<typeof formatBerryJuice>[0]): Pick<PmdProfile, 'settings'> {
    return { settings: { ...profile.settings, [BERRY_JUICE_SETTING]: formatBerryJuice(record) } };
}

function isBlendable({ itemId, source, count }: BerryPile): boolean {
    return JUICE_BERRY_IDS.includes(itemId) && (source === 'bag' || source === 'storage') && Number.isInteger(count) && count > 0;
}

function refused(reason: BerryJuiceRefusal): BerryJuiceOutcome {
    return { kind: 'refused', reason };
}
