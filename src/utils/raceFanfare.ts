export type RaceFanfare = 'win' | 'lose' | 'draw';

/** A finish at the line earns a cue. A disconnect win stays silent. */
export function raceFanfare(result: RaceFanfare | null, disconnected: boolean): RaceFanfare | null {
  return disconnected ? null : result;
}
