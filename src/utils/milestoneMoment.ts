import { MILESTONE_FX, MILESTONES } from './constants';

export function isBigMilestone(label: string | null | undefined): boolean {
  const milestone = MILESTONES.find((entry) => entry.label === label);
  return milestone !== undefined && milestone.distance >= MILESTONE_FX.bigFromDistance;
}
