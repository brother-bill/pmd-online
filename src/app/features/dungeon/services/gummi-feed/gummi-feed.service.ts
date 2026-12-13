import { Injectable, inject } from '@angular/core';
import { SaveService, type ItemSpendStep } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { getItemDef } from '../../../../shared/config/item-registry';
import { MAX_IQ } from '../../../../shared/lib/pokemon-data';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';
import { iqSkillsLearned, planGummiFeed } from '../../lib/gummi-feed';

/** Where the Gummis come from: the bag's loose copies, storage, or its locked bin. */
export type GummiSource = ItemSpendStep['from'];

/** Why a feed did nothing. Nothing is spent for any of these. */
export type GummiFeedRefusal =
    /** Not a Gummi, or one that gives this Pokémon nothing. */
    | 'unusable'
    /** The Pokémon is not on the roster any more. */
    | 'no-member'
    /** Fewer copies left where they were taken from than the feed needs. */
    | 'missing';

export type GummiFeedOutcome =
    | {
          kind: 'fed';
          /** What the team calls it (`pokemonName`). */
          name: string;
          /** Gummis eaten: `asked`, or fewer when the IQ cap came first. */
          eaten: number;
          asked: number;
          /** IQ actually gained, after the cap. */
          gain: number;
          iq: number;
          /** The feed ended on the IQ cap. */
          atCap: boolean;
          /** IQ skills the feed unlocked, by name. */
          skills: string[];
      }
    | { kind: 'refused'; reason: GummiFeedRefusal };

/**
 * Feeds one Pokémon any number of one Gummi in one go, from the bag or
 * storage: the town's item use (`TownItemUseService`) and Spinda's Café
 * juice bar (which took over Chansey's Feed, owner 2026-12-12) both come
 * here, so the two counters cannot disagree about the rule or the summary
 * (`gummi-feed.ts`).
 *
 * One `SaveService.spendItems` for the whole feed, with the roster write
 * as its `record`, as a single Gummi was: the copies are checked against a
 * fresh read, then the IQ is written, then the copies leave. A tab dying
 * between the two errs toward the player (IQ raised, Gummis kept).
 */
@Injectable({ providedIn: 'root' })
export class GummiFeedService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);

    /** The IQ one of this Gummi gives this member: the dungeon's own math. */
    gainFor(member: PmdRosterEntry, itemId: string): number {
        return this.save.gummiGainFor(member, itemId);
    }

    /**
     * Feed up to `asked` of `itemId` from `source` to `memberId`. The feed
     * stops early at the IQ cap (`gummisWorthEating`), spending only what
     * it ate; the outcome says how many that was.
     */
    async feed(memberId: string, itemId: string, source: GummiSource, asked: number): Promise<GummiFeedOutcome> {
        if (getItemDef(itemId)?.effect.kind !== 'iq-gain') return refused('unusable');
        const member = await this.member(memberId);
        if (!member) return refused('no-member');
        const gainEach = this.gainFor(member, itemId);
        const plan = planGummiFeed(member.iq ?? 0, gainEach, asked);
        if (plan.eaten < 1) return refused('unusable');

        let reason: GummiFeedRefusal = 'missing';
        let before = plan.iqBefore;
        let after = plan.iqAfter;
        const spent = await this.save.spendItems([{ itemId, from: source, qty: plan.eaten }], {
            record: async () => {
                const fresh = await this.member(member.id);
                if (!fresh) {
                    reason = 'no-member';
                    return false;
                }
                // Planned on the IQ read above; written on the one read now.
                before = fresh.iq ?? 0;
                after = planGummiFeed(before, gainEach, plan.eaten).iqAfter;
                await this.save.updateRosterEntry(fresh.id, { iq: after });
                return true;
            },
        });
        if (!spent) return refused(reason);
        this.sync.markDirty();
        return {
            kind: 'fed',
            name: pokemonName(member),
            eaten: plan.eaten,
            asked: Math.max(1, Math.floor(asked)),
            gain: after - before,
            iq: after,
            atCap: after >= MAX_IQ,
            skills: iqSkillsLearned(member, before, after),
        };
    }

    private async member(id: string): Promise<PmdRosterEntry | undefined> {
        return (await this.save.getRoster()).find(entry => entry.id === id);
    }
}

function refused(reason: GummiFeedRefusal): GummiFeedOutcome {
    return { kind: 'refused', reason };
}

const REFUSAL_KEYS: Readonly<Record<GummiFeedRefusal, string>> = {
    unusable: 'story.gummi_feed.refused.unusable',
    'no-member': 'story.gummi_feed.refused.no-member',
    missing: 'story.gummi_feed.refused.missing',
};

/**
 * A feed's one line (owner, 2026-12-06: one summary at the end, never a
 * line per Gummi): what was eaten and the IQ it came to, then any IQ skill
 * learned, then why it stopped short or that the cap is reached.
 */
export function describeGummiFeed(
    outcome: GummiFeedOutcome,
    item: string,
    t: (key: string, params?: Record<string, string | number>) => string,
): string {
    if (outcome.kind === 'refused') return t(REFUSAL_KEYS[outcome.reason], { item });
    const { name, eaten, gain, iq, skills } = outcome;
    const lines = [
        eaten === 1
            ? t('story.gummi_feed.done_one', { name, item, gain, iq })
            : t('story.gummi_feed.done_many', { name, item, count: eaten, gain, iq }),
    ];
    if (skills.length > 0) {
        lines.push(
            t(skills.length === 1 ? 'story.gummi_feed.skill_one' : 'story.gummi_feed.skill_many', {
                skills: skills.join(', '),
            }),
        );
    }
    if (eaten < outcome.asked) lines.push(t('story.gummi_feed.stopped', { count: eaten }));
    else if (outcome.atCap) lines.push(t('story.gummi_feed.at_cap'));
    return lines.join(' ');
}
