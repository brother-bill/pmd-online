import { it } from 'vitest';
import { SQUARE_CASES, squareGrid } from './square-stage-cases';
import { onGround } from './stage-walk-audit';
import { DEFAULT_BODY } from './station-reach';
import { stageGround } from '../app/shared/lib/cutscene-stage/stage-ground';
it('probe', () => {
  console.log('BODY', JSON.stringify(DEFAULT_BODY));
  for (const sq of SQUARE_CASES) {
    const grid = squareGrid(sq);
    const rows: string[] = [];
    for (let y = 320; y <= 390; y += 4) {
      let row = String(y).padStart(4) + ' ';
      for (let x = 480; x <= 580; x += 4) row += onGround(grid, { x, y }) ? '.' : '#';
      rows.push(row);
    }
    console.log(sq.name + '\n     x480 step4\n' + rows.join('\n'));
    const g = stageGround({ width: sq.width, height: sq.height, colliders: sq.colliders, home: sq.layout.descriptor.spawnDefault });
    for (const p of [{x:517,y:362},{x:520,y:356},{x:537,y:362},{x:557,y:362},{x:547,y:340}]) console.log(JSON.stringify(p), '->', JSON.stringify(g.nearest(p)), onGround(grid,p));
  }
});
