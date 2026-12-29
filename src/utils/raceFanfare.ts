export type RaceFanfare = 'win' | 'lose' | 'draw';

export function raceFanfare(result: RaceFanfare | null, disconnected: boolean): RaceFanfare | null {
  return disconnected ? null : result;
}
