import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { templateLinkPlan, templateLinkMessage } from '@/lib/services/task-template-link';

describe('templateLinkPlan', () => {
  const base = { previousTemplateId: null, nextTemplateId: 'tpl', completed: false, existingSteps: 0 };
  it('copies the template steps onto a task with no checklist', () => {
    assert.equal(templateLinkPlan(base), 'seed');
  });
  it('keeps an existing checklist and says so', () => {
    assert.equal(templateLinkPlan({ ...base, existingSteps: 3 }), 'keep');
  });
  it('does nothing when no template is chosen, it did not change, or the task is completed', () => {
    assert.equal(templateLinkPlan({ ...base, nextTemplateId: null }), 'none');
    assert.equal(templateLinkPlan({ ...base, nextTemplateId: undefined }), 'none');
    assert.equal(templateLinkPlan({ ...base, previousTemplateId: 'tpl' }), 'none');
    assert.equal(templateLinkPlan({ ...base, completed: true }), 'none');
  });
  it('replaces one template with another the same way', () => {
    assert.equal(templateLinkPlan({ ...base, previousTemplateId: 'old' }), 'seed');
  });
});

describe('templateLinkMessage', () => {
  it('tells the person what happened to the checklist', () => {
    assert.match(templateLinkMessage({ stepsLoaded: 12, checklistKept: false }), /12 checklist steps added/);
    assert.match(templateLinkMessage({ stepsLoaded: 1, checklistKept: false }), /1 checklist step added/);
    assert.match(templateLinkMessage({ stepsLoaded: 0, checklistKept: true }), /kept/);
    assert.match(templateLinkMessage({ stepsLoaded: 0, checklistKept: false }), /no steps/);
  });
});

describe('updateTaskAction links the template steps', () => {
  const text = readFileSync(join(process.cwd(), 'lib/actions/tasks.ts'), 'utf-8');
  const start = text.indexOf('export async function updateTaskAction');
  const body = text.slice(start, text.indexOf('\nexport ', start + 1));
  it('plans the link, seeds from the template, and does not swallow a failure', () => {
    assert.match(body, /templateLinkPlan\(/);
    assert.match(body, /seedTaskStepsFromTemplate\(/);
    assert.match(body, /could not be loaded/);
  });
  it('seeds the template after the task row is saved, not before', () => {
    assert.ok(body.indexOf('updateTaskRecord(') < body.indexOf('seedTaskStepsFromTemplate('));
  });
});
