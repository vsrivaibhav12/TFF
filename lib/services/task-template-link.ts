// What happens to a task's checklist when a template is linked to it by editing. Pure.

export type TemplateLinkPlan = 'none' | 'seed' | 'keep';

/**
 * Linking a template copies its steps onto the task, as creating a task with a template does.
 * - nothing happens when no template is chosen, the template did not change, or the task is completed
 * - a task that already has a checklist keeps it (steps may be started or done), and the person is told
 */
export function templateLinkPlan(input: {
  previousTemplateId: string | null | undefined;
  nextTemplateId: string | null | undefined;
  completed: boolean;
  existingSteps: number;
}): TemplateLinkPlan {
  if (!input.nextTemplateId || input.nextTemplateId === input.previousTemplateId || input.completed) return 'none';
  return input.existingSteps > 0 ? 'keep' : 'seed';
}

export function templateLinkMessage(result: { stepsLoaded: number; checklistKept: boolean }): string {
  if (result.stepsLoaded > 0) return `Template linked, ${result.stepsLoaded} checklist step${result.stepsLoaded === 1 ? '' : 's'} added`;
  if (result.checklistKept) return 'Template linked. The task already has a checklist, so it was kept';
  return 'Template linked. The template has no steps to add';
}
