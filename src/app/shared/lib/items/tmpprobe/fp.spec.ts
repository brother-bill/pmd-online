import { fingerprintFloor } from '../../../../../testing/floor-fingerprint';
import { writeFileSync } from 'node:fs';
it('fp', () => {
  const out: Record<string, unknown> = {};
  for (const [d, f, s] of [['tiny-woods', 3, 123456789], ['surrounded-sea', 1, -42], ['sky-tower', 5, 0x5eed1234]] as const) out[d] = fingerprintFloor(d, f, s);
  writeFileSync(process.env.FP_OUT!, JSON.stringify(out, null, 1));
});
