import { Injectable, inject } from '@angular/core';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DatabaseService, type PmdRosterEntry } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { injectText } from '../../../../core/services/i18n/inject-text';
import { RegistryService } from '../../../../core/services/registry/registry.service';
import { SaveService, type ItemSpendStep } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import { fusionBetween } from '../../../../shared/lib/pokemon-data/fusions';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { FUSION_CHANGED, baseRefusal, fusionPartners, fusionTeam, partnerRefusal, separateRefusal, type FusionTeam } from './fusion-use';

export type FusionOutcome =
    | { kind: 'fused'; name: string; partner: string; form: string }
    | { kind: 'separated'; name: string; partner: string }
    | { kind: 'fusion-refused'; name: string; why: LogLine }
    /** The player said no. */
    | { kind: 'declined' }
    | { kind: 'refused'; reason: 'no-member' | 'missing' };

/** Asks the player the one yes/no question. */
export type AskFusion = (name: string, partner: string, form: string) => Promise<boolean>;

/**
 * Fusing two Pokémon in town and separating them (doc 113 §3): the three
 * items from the bag and from storage, and Separate at the team desk.
 *
 * - **Nothing moves.** Each is one write to one entry, the base Pokémon's
 *   (`SaveService.setFusedWith`). The partner's is never written, so what it
 *   was is what the player gets back, and a page that closes at any moment
 *   leaves two complete Pokémon.
 * - **Asked first, looked at twice.** The question can stand for minutes, so
 *   everything is read and checked again after the yes.
 * - **Separate needs nothing**: no item, no switch (`BALANCE.fusions`), no
 *   connection. Only a fused Pokémon that is out on a saved run has to come
 *   back first.
 */
@Injectable({ providedIn: 'root' })
export class FusionService {
    private readonly auth = inject(PmdAuthService);
    private readonly db = inject(DatabaseService);
    private readonly dialogs = inject(DialogService);
    private readonly registry = inject(RegistryService);
    private readonly save = inject(SaveService);
    private readonly session = inject(PartySessionService);
    private readonly sync = inject(SyncService);
    private readonly t = injectText();

    /** What the rules are asked of, for a roster just read (the picker's) or read here. */
    async team(roster?: readonly PmdRosterEntry[]): Promise<FusionTeam> {
        const [members, runs, waiting] = await Promise.all([
            roster ?? this.save.getRoster(),
            this.db.listRunStates(),
            this.registry.waitingToRegister(),
        ]);
        return fusionTeam(members, runs, waiting);
    }

    /** Fuse `baseId` with `partnerId` by the `itemId` in `from`, which stays where it is. */
    async fuse(
        itemId: string,
        from: ItemSpendStep['from'],
        baseId: string,
        partnerId: string,
        ask: AskFusion = (name, partner, form) => this.askFuse(name, partner, form),
    ): Promise<FusionOutcome> {
        const sameSave = this.saveWatch();
        const before = await this.pairToFuse(itemId, from, baseId, partnerId);
        if ('kind' in before) return before;
        const name = pokemonName(before.base);
        const partner = pokemonName(before.partner);
        if (!(await ask(name, partner, before.form))) return { kind: 'declined' };

        const now = await this.pairToFuse(itemId, from, baseId, partnerId);
        if ('kind' in now) return now;
        const held = sameSave() && now.form === before.form
            && (await this.save.setFusedWith(baseId, { id: partnerId, species: now.partner.species }));
        if (!held) return { kind: 'fusion-refused', name, why: FUSION_CHANGED };
        await this.afterChange();
        return { kind: 'fused', name, partner, form: before.form };
    }

    /**
     * Separate the pair `id` is in, whichever of the two it is. `leaving`: the
     * player wanted one of them to leave the team, and the question says why
     * this comes first.
     */
    async separate(id: string, { leaving = false, ask }: { leaving?: boolean; ask?: AskFusion } = {}): Promise<FusionOutcome> {
        const sameSave = this.saveWatch();
        const pair = async () => {
            const team = await this.team();
            const base = team.links.insideOf.get(id) ?? team.roster.find(entry => entry.id === id && entry.fusedWith);
            return base?.fusedWith ? { team, base, note: base.fusedWith } : null;
        };
        const before = await pair();
        if (!before) return { kind: 'refused', reason: 'no-member' };
        const name = pokemonName(before.base);
        const inside = before.team.links.partnerOf.get(before.base.id);
        const partner = inside ? pokemonName(inside) : before.note.species;
        const refused = (why: LogLine): FusionOutcome => ({ kind: 'fusion-refused', name, why });
        const why = separateRefusal(before.base, before.team);
        if (why) return refused(why);
        const question = ask ?? ((base, other) => this.askSeparate(base, other, leaving));
        if (!(await question(name, partner, ''))) return { kind: 'declined' };

        const now = await pair();
        if (!sameSave() || now?.base.id !== before.base.id) return refused(FUSION_CHANGED);
        const late = separateRefusal(now.base, now.team);
        if (late) return refused(late);
        if (!(await this.save.setFusedWith(now.base.id, null))) return refused(FUSION_CHANGED);
        await this.afterChange();
        return { kind: 'separated', name, partner };
    }

    /** The two, when they may fuse now, or what the player is told instead. */
    private async pairToFuse(itemId: string, from: ItemSpendStep['from'], baseId: string, partnerId: string): Promise<
        { base: PmdRosterEntry; partner: PmdRosterEntry; form: string } | Extract<FusionOutcome, { kind: 'fusion-refused' | 'refused' }>
    > {
        const team = await this.team();
        const base = team.roster.find(entry => entry.id === baseId);
        const partner = base && fusionPartners(itemId, base, team.roster).find(entry => entry.id === partnerId);
        if (!base || !partner) return { kind: 'refused', reason: 'no-member' };
        if (!(await this.hasCopy(itemId, from))) return { kind: 'refused', reason: 'missing' };
        // Fused already, and this would fuse it again: the two of it are separated first.
        const why = baseRefusal(itemId, base, team) ?? (team.links.partnerOf.has(baseId) ? FUSION_CHANGED : null);
        if (why) return { kind: 'fusion-refused', name: pokemonName(base), why };
        const not = partnerRefusal(partner, team);
        if (not) return { kind: 'fusion-refused', name: pokemonName(partner), why: not };
        return { base, partner, form: fusionBetween(base.species, partner.species)?.displayName ?? '' };
    }

    /** True for as long as the save and the account are the ones it was made under. */
    private saveWatch(): () => boolean {
        const account = this.auth.accountVersion;
        const generation = this.db.saveGeneration;
        return () => this.auth.accountVersion === account && this.db.saveGeneration === generation;
    }

    /** A checkpoint, and the form teammates see: the fused one may lead or be the Town look. */
    private async afterChange(): Promise<void> {
        this.sync.markDirty();
        await this.session.reannounceIdentity();
    }

    private askFuse(name: string, partner: string, form: string): Promise<boolean> {
        return this.dialogs.confirm({
            title: this.t('story.fusion.ask.title', { name, partner }),
            body: this.t('story.fusion.ask.body', { partner, form }),
            confirmLabel: this.t('story.fusion.ask.yes'),
            cancelLabel: this.t('story.fusion.ask.no'),
            defaultTo: 'cancel',
        });
    }

    private askSeparate(name: string, partner: string, leaving: boolean): Promise<boolean> {
        const body = this.t('story.fusion.separate.body');
        return this.dialogs.confirm({
            title: this.t('story.fusion.separate.title', { name, partner }),
            body: leaving ? `${this.t('story.fusion.separate.leaving')} ${body}` : body,
            confirmLabel: this.t('story.fusion.separate.yes'),
            cancelLabel: this.t('story.fusion.ask.no'),
            defaultTo: 'cancel',
        });
    }

    private async hasCopy(itemId: string, from: ItemSpendStep['from']): Promise<boolean> {
        if (from === 'bag') {
            const row = (await this.save.getBag()).find(entry => entry.itemId === itemId);
            return !!row && row.qty > row.stickyQty;
        }
        const row = (await this.save.getStorage()).find(entry => entry.itemId === itemId);
        return ((from === 'storage' ? row?.qty : row?.lockedQty) ?? 0) > 0;
    }
}
