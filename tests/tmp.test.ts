import { it } from 'vitest';
import { botChoose, botInput } from '../src/sim/bot';
import { Sim } from '../src/sim/sim';

function run(seed: number, power: boolean) {
  const sim = new Sim(seed, { emit: false });
  if (power) for (const [id, lv] of [['twin', 2], ['orbit', 3], ['nova', 2], ['arc', 2], ['pierce', 2], ['rapid', 2]] as const) sim.debugGrant(id, lv);
  while (sim.state !== 'dead' && sim.tick < 60 * 900) {
    if (sim.state === 'choose') { sim.choose(botChoose(sim)); continue; }
    sim.step(botInput(sim));
  }
  return Math.round(sim.time);
}
it('cmp', () => {
  const a: number[] = [], b: number[] = [];
  for (let s = 1; s <= 10; s++) { a.push(run(s * 31, false)); b.push(run(s * 31, true)); }
  process.stderr.write(`\nnormal ${a.join(',')}\npower  ${b.join(',')}\n`);
});
