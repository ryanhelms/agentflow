/** Declarative plugins: no code of their own, only data plugged into the config part's seams. */
import { definePart } from '../sdk/core';
import { fieldSeam, providerSeam, recognizerSeam } from '../sdk/config';

export const linearTasks = definePart({
  id: 'plugin:linear-tasks', title: 'linear-tasks', version: '1.2.0', kind: 'plugin', source: 'plugin:linear-tasks',
  desc: 'Adds Linear as a task provider.', requires: ['config'], implements: ['config.provider'],
  setup(ctx) {
    ctx.port.contribute(providerSeam, 'linear', { role: 'task_management', id: 'linear', def: { name: 'Linear', f: [
      { p: 'team', label: 'Team', w: 'text', req: true, desc: 'Team key, such as ENG.' },
      { p: 'credential_ref', label: 'Credential', w: 'cred', def: 'LINEAR_API_KEY', sug: ['LINEAR_API_KEY'], desc: 'Name of the secret. Never the secret itself.' },
    ] } });
    return {};
  },
});

export const jiraFields = definePart({
  id: 'plugin:jira-fields', title: 'jira-fields', version: '0.9.0', kind: 'plugin', source: 'plugin:jira-fields',
  desc: 'Maps custom Jira fields into task templates.', requires: ['config'], implements: ['config.field'],
  setup(ctx) {
    ctx.port.contribute(fieldSeam, 'story_points', { role: 'task_management', provider: 'jira', field: { p: 'fields/story_points', label: 'Story points field', w: 'text', adv: true, sug: ['customfield_10016'], desc: 'Added by the jira-fields plugin.' } });
    return {};
  },
});

export const gitlabCi = definePart({
  id: 'plugin:gitlab-ci', title: 'gitlab-ci', version: '0.5.2', kind: 'plugin', source: 'plugin:gitlab-ci',
  desc: 'Two-way pipeline sync for .gitlab-ci.yml.', requires: ['config'], implements: ['config.recognizer'],
  setup(ctx) {
    ctx.port.contribute(recognizerSeam, 'gitlab-ci', { name: 'GitLab CI' });
    return {};
  },
});
