import { OBJECTIVES } from './constants';

export function objectiveDoneText(key: string): string {
  return OBJECTIVES.find((goal) => goal.id === key || goal.label === key)?.doneLabel ?? 'GOAL MET!';
}
