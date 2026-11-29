import { it } from 'vitest';
import { enNode } from '../../../../testing/en-pack';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { keeperSceneBeats, isKeeperDirection } from './keeper-scene';
import { keeperAddressees } from './keeper-scene-presence';
import * as a1 from './keeper-scenes.act1'; import * as a2 from './keeper-scenes.act2'; import * as a3 from './keeper-scenes.act3'; import * as a4 from './keeper-scenes.act4';
it('audit', () => {
  const all = { ...a1.ACT1_KEEPER_SCENES, ...a2.ACT2_KEEPER_SCENES, ...a3.ACT3_KEEPER_SCENES, ...a4.ACT4_KEEPER_SCENES };
  const out: string[] = [];
  for (const [name, spec] of Object.entries(all)) {
    const names = (spec.cast ?? []).map(m => m.name ?? m.species);
    for (const b of keeperSceneBeats(spec)) {
      if (isKeeperDirection(b)) continue;
      const t = enNode(b.key); if (typeof t !== 'string') continue;
      const to = keeperAddressees({ name, spec, keeper: { species: 'X' }, english: k => { const n = enNode(k); return typeof n === 'string' ? n : undefined; }, isSpecies: w => getPMDSpecies(w) !== null }, b);
      const mentions = names.filter(n => t.includes(n));
      if (to.length || /\(to /i.test(t) || (mentions.length && b.who !== 'narrator')) out.push(`${name} ${b.who} [${to.join(',')}] {${mentions.join(',')}} ${t.slice(0, 110)}`);
    }
  }
  console.log(out.join('\n'));
});
