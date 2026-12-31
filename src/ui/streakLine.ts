export function streakLine(streak: number, playedToday: boolean): string {
  if (streak <= 0) return '';
  const day = playedToday ? 'tomorrow' : 'today';
  if (streak === 1) return `Play ${day} to make it 2 days in a row`;
  return `${streak} days in a row · play ${day} to make it ${streak + 1}`;
}
