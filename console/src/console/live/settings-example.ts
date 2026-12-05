// Demo-only subset of the settings catalog.
export const SETTINGS_CATALOG = {
  "catalog_revision": "sha256:fixture-1",
  "fields": [
    {
      "id": "repo:task_management.provider",
      "layer": "repo",
      "path": "task_management.provider",
      "schema": {
        "type": "string",
        "enum": [
          "asana",
          "filesystem",
          "github-issues",
          "jira",
          "repository",
          "none"
        ],
        "default": "none"
      },
      "meta": {
        "label": "Task provider",
        "description": "Where tasks live: Jira, GitHub Issues, Asana, or files. None turns task actions off. A running AI session keeps its old provider until it restarts.",
        "group": "providers",
        "order": 20,
        "widget": "provider-picker",
        "applies": "restart",
        "picker": {
          "role": "task_management"
        }
      }
    },
    {
      "id": "personal:approval_window",
      "layer": "personal",
      "path": "approval_window",
      "schema": {
        "type": "string",
        "nullable": true
      },
      "meta": {
        "label": "Approval window",
        "description": "How long a confirmation stays valid after agentflow shows its summary. A repository maximum can shorten it.",
        "group": "autonomy",
        "order": 40,
        "widget": "duration",
        "applies": "live",
        "loosens": "longer",
        "min_duration": "1m0s",
        "max_duration": "1h0m0s",
        "placeholder": "5m"
      }
    },
    {
      "id": "repo:policy.protected_branches",
      "layer": "repo",
      "path": "policy.protected_branches",
      "schema": {
        "type": "array",
        "nullable": true,
        "items": {
          "type": "string"
        }
      },
      "meta": {
        "label": "Protected branches",
        "description": "Branches that changes reach only through a pull request. A pattern with * matches several branches.",
        "group": "policy",
        "order": 70,
        "widget": "branch-picker",
        "applies": "live",
        "loosens": "shrink",
        "picker": {
          "multiple": true
        }
      }
    },
    {
      "id": "repo:commit.subject_max",
      "layer": "repo",
      "path": "commit.subject_max",
      "schema": {
        "type": "integer"
      },
      "meta": {
        "label": "Subject length",
        "description": "Longest commit subject, in characters. Pull request titles stay a little shorter so the squash commit fits.",
        "group": "commit",
        "order": 20,
        "widget": "stepper",
        "applies": "live",
        "min": 13,
        "step": 1
      }
    },
    {
      "id": "repo:commit.require_key",
      "layer": "repo",
      "path": "commit.require_key",
      "schema": {
        "type": "boolean",
        "nullable": true
      },
      "meta": {
        "label": "Require a task key",
        "description": "Commit subjects must carry a task key, such as a Jira key, that links the commit to its task.",
        "group": "commit",
        "order": 30,
        "widget": "toggle",
        "applies": "live"
      }
    }
  ],
  "groups": [
    {
      "id": "providers",
      "label": "Providers",
      "order": 100
    },
    {
      "id": "providers.code_hosting",
      "label": "Code hosting",
      "order": 110
    },
    {
      "id": "providers.task_management",
      "label": "Task management",
      "order": 120
    },
    {
      "id": "providers.knowledge_base",
      "label": "Knowledge base",
      "order": 130
    },
    {
      "id": "providers.devops.checks",
      "label": "DevOps checks",
      "order": 140
    },
    {
      "id": "providers.devops.deployments",
      "label": "DevOps deployments",
      "order": 150
    },
    {
      "id": "providers.devops.releases",
      "label": "DevOps releases",
      "order": 160
    },
    {
      "id": "providers.secops",
      "label": "SecOps",
      "order": 170
    },
    {
      "id": "providers.notifications",
      "label": "Notifications",
      "order": 180
    },
    {
      "id": "autonomy",
      "label": "Autonomy",
      "order": 200
    },
    {
      "id": "policy",
      "label": "Repository policy",
      "order": 300
    },
    {
      "id": "commit",
      "label": "Commits",
      "order": 400
    },
    {
      "id": "worktrees",
      "label": "Worktrees",
      "order": 500
    },
    {
      "id": "integrations",
      "label": "Integrations",
      "order": 600
    },
    {
      "id": "updates",
      "label": "Updates",
      "order": 700
    },
    {
      "id": "init",
      "label": "Automatic setup",
      "order": 800
    }
  ]
};
