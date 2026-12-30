import { MILESTONE_FX, MILESTONES, type Milestone } from './constants';

export function milestoneText(milestone: Milestone, pointsCount: boolean): string {
  return pointsCount ? milestone.label : milestone.label.replace(/ — \+[\d,]+!$/, '!');
}

export function isBigMilestone(label: string | null | undefined): boolean {
  return MILESTONES.some((milestone) =>
    milestone.distance >= MILESTONE_FX.bigFromDistance &&
    (milestone.label === label || milestoneText(milestone, false) === label),
  );
}
