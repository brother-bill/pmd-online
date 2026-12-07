import { ITEM_REGISTRY, floorLootEntries } from '../../../config/item-registry';
import { BALANCE } from '../../../config/balance.config';
import { TREASURE_RATES, floorItemTileOdds, floorBoxPrizeOdds, chamberPrizeOdds, greenCounterOdds } from '../treasure-rates';
import { depositBoxPrizes, depositBoxPrizesFor } from '../deposit-box';
it('probe', () => {
  const total = Object.values(ITEM_REGISTRY).filter(i => i.floorLoot).reduce((s, i) => s + floorLootEntries(i), 0);
  const out: Record<string, unknown> = { total, tier1: depositBoxPrizes(1), tier2: depositBoxPrizesFor('box_pretty') };
  for (const id of ['golden_seed', 'protein', 'water_stone', 'sealed_key', 'box_nifty', 'reviver_seed']) {
    out[id] = { tile: floorItemTileOdds(id), viaBox: floorBoxPrizeOdds(id), chamberShallow: chamberPrizeOdds(id, 10), chamberDeep: chamberPrizeOdds(id, 80), counter: greenCounterOdds(id, [0, 3]) };
  }
  out.rates = TREASURE_RATES.floorLoot;
  out.chamber = TREASURE_RATES.chamberBox.byTier;
  out.itemDensity = (BALANCE as any).itemDensity;
  console.log(JSON.stringify(out, null, 1));
});
