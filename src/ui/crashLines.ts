export const RANK_UP_PREFIX = 'RANK UP: ';

export function crashLineClass(line: string): string {
  return line.startsWith(RANK_UP_PREFIX)
    ? 'shell-crash-mission-line shell-crash-rank-line'
    : 'shell-crash-mission-line';
}
