import { it } from 'vitest';
import * as D from '../../app/shared/lib/pokemon-data';
import { isMoveImplemented } from '../../app/features/dungeon/lib/turn-system/move-support';
it('x', () => {
  const rows:any[]=[];
  for (const m of D.pmdGenerations.get(9).moves as any) {
    let p; try { p = D.getPMDMove(m.name);} catch { continue; }
    if (p.category==='Status'||!(p.basePower>0)||!isMoveImplemented(m.name)) continue;
    rows.push([m.name,p.type,p.category,p.basePower,p.accuracy,p.pp,p.range,p.target,p.cutsCorners?'c':'']);
  }
  const t:any={}; for (const r of rows){ const k=r[2]+' '+r[6]; t[k]=(t[k]??0)+1;} console.log(rows.length, JSON.stringify(t,null,1));
  const seen=rows.filter(r=>['front-1','front-10','front-2'].includes(r[6]) && r[7]==='enemy');
  const out:string[]=[];
  for (const a of seen.filter(r=>r[2]==='Physical'&&r[6]==='front-1')) for (const b of seen.filter(r=>r[2]==='Special')) if (a[1]===b[1]&&Math.abs(a[3]-b[3])<=1&&a[4]===b[4]) out.push(a.join(',')+'  |  '+b.join(','));
  console.log(out.join('\n'));
});
