import { entityRef } from '../../../shared/lib/log-line/log-line';
import { shinyRosterId, type ShinyMet } from '../../../shared/lib/boss-taken/boss-taken';
import type { PmdRecruitAsk } from '../../../shared/lib/recruit-ask/recruit-ask';
import type { ReceiptAsk, RecruitJoin } from '../../../shared/lib/registry/waiting-receipts';
import { bossOfferOpen } from '../lib/progression';
import { pitMiniBossShiny } from '../lib/pit-mini-boss';
import { offerBossRecruit, type BossOfferHost } from './boss-recruit-offer';

/** What the question borrows from `DungeonScene`, beside what any boss's offer does. */
export interface PitMiniBossAskHost extends BossOfferHost {
    inParty(): boolean;
    /** Is this still the visit the question was put on? One the end of the visit closed is no answer. */
    sameVisit(): boolean;
    /** Answered: off the run, and off the row a reload resumes from. */
    close(): void;
    /** What the Guild Register would be asked for it (`pitMiniReceiptAsk`), or undefined where it files none. */
    receipt(boss: Pick<RecruitJoin, 'species' | 'shiny'>): ReceiptAsk | undefined;
    /**
     * With receipts on: the yes kept whole, its mark beside it, then written
     * under `id`, and its receipt asked for. False where the switch is off.
     */
    joinOnce(id: string, recruit: RecruitJoin): Promise<boolean>;
    /** With no account, what that means for a Pokémon that joined, once per save (`RegisterListService.sayNoAccount`). */
    sayNoAccount(): Promise<void>;
    /** Said of a shiny one that joined: that it can't be registered, where `receipt` says it can't. */
    sayShinyStays(receipt: ReceiptAsk | undefined): void;
    /** It joined: on the save, then the question closed (`settleJoinedShiny`). */
    settle(): Promise<void>;
    /** Its nickname, asked once it is settled (`recruit-nickname-ask.ts`). */
    name(id: string): Promise<void>;
}

/**
 * A beaten mini boss of the Pit asks to join (doc 103 §2.3), once its fall
 * opened the question (`PitMiniBoss`) or a resume found it still open: an
 * ordinary boss's offer, for storage, at the level it fought at. In a party
 * each player answers for themselves, and one who already has such a boss is
 * not asked (`bossOfferOpen`).
 *
 * The question stays open while the roster has no room, so the next resume of
 * the run asks again. It joins under the id its question names
 * (`shinyRosterId`), so a page that closes half way never brings a second.
 */
export async function askPitMiniBoss(host: PitMiniBossAskHost, met: ShinyMet, { species, level }: PmdRecruitAsk): Promise<void> {
    const owned = await host.saveService.hasBossRecruit(species);
    if (!bossOfferOpen({ owned, inParty: host.inParty() })) {
        host.dungeonTurnStore.addMessage('dungeon.log.recruit.boss-owned-party', { name: species });
        host.close();
        return;
    }
    const id = shinyRosterId(met, species);
    const shiny = pitMiniBossShiny(met, met.floor);
    const receipt = host.receipt({ species, shiny });
    const answer = await offerBossRecruit(host, {
        species,
        level,
        shiny,
        receipt,
        joinsAs: { id, toStorage: true },
        once: async (handOver, recruit) => {
            if (!(await host.joinOnce(id, recruit))) await handOver();
        },
    });
    if (answer === 'declined' && host.sameVisit()) host.close();
    if (answer !== 'joined') return;
    await host.settle();
    host.dungeonTurnStore.addMessage('dungeon.log.recruit.stored', { name: entityRef('neutral', species) });
    await host.name(id);
    await host.sayNoAccount();
    if (shiny) host.sayShinyStays(receipt);
}
