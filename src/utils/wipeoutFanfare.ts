export type WipeoutFanfare = 'rankUp' | 'celebrate';

export function wipeoutFanfare(rankUps: number, celebrations: number): WipeoutFanfare | null {
  if (rankUps > 0) return 'rankUp';
  if (celebrations > 0) return 'celebrate';
  return null;
}
