// Generated from the Go projection states by internal/webui/console_contracts_test.go.
// Do not edit: run
//   AGENTFLOW_UPDATE_CONTRACTS=1 go test ./internal/webui/ -run TestConsoleContractsAreCurrent
//
// One interface and one decoder per Go struct. A decoder takes whatever the
// stream sent and returns the typed state: unknown fields are ignored, a
// missing or wrongly typed field becomes its empty value, and a field that Go
// may leave out (a pointer or free-form JSON) stays undefined. A list of
// objects drops what is not an object, and an optional object that is not an
// object is read as absent.

type Decoder<T> = (raw: unknown) => T;

const isObject = (raw: unknown): boolean => typeof raw === 'object' && raw !== null && !Array.isArray(raw);
const fields = (raw: unknown): Readonly<Record<string, unknown>> => (isObject(raw) ? (raw as Readonly<Record<string, unknown>>) : {});
const text: Decoder<string> = (raw) => (typeof raw === 'string' ? raw : '');
const flag: Decoder<boolean> = (raw) => raw === true;
const count: Decoder<number> = (raw) => (typeof raw === 'number' && Number.isFinite(raw) ? raw : 0);
const anything: Decoder<unknown> = (raw) => raw;
const list = <T>(item: Decoder<T>): Decoder<readonly T[]> => (raw) => (Array.isArray(raw) ? raw.map(item) : []);
const table = <T>(item: Decoder<T>): Decoder<Readonly<Record<string, T>>> => (raw) =>
  Object.fromEntries(Object.entries(fields(raw)).map(([key, value]) => [key, item(value)]));
const rows = <T>(item: Decoder<T>): Decoder<readonly T[]> => (raw) => (Array.isArray(raw) ? raw.filter(isObject).map(item) : []);
const maybe = <T>(item: Decoder<T>): Decoder<T | undefined> => (raw) => (raw === undefined || raw === null ? undefined : item(raw));
const part = <T>(item: Decoder<T>): Decoder<T | undefined> => (raw) => (isObject(raw) ? item(raw) : undefined);

/** webui.OverviewState */
export interface OverviewState {
  readonly branch: string;
  readonly head: string;
  readonly oid: string;
  readonly detached: boolean;
  readonly upstream?: OverviewUpstream;
  readonly changed: number;
  readonly staged: number;
  readonly unstaged: number;
  readonly untracked: number;
  readonly operation: string;
  readonly task: string;
  readonly config: OverviewConfig;
}

export function decodeOverviewState(raw: unknown): OverviewState {
  const o = fields(raw);
  return {
    branch: text(o["branch"]),
    head: text(o["head"]),
    oid: text(o["oid"]),
    detached: flag(o["detached"]),
    upstream: part(decodeOverviewUpstream)(o["upstream"]),
    changed: count(o["changed"]),
    staged: count(o["staged"]),
    unstaged: count(o["unstaged"]),
    untracked: count(o["untracked"]),
    operation: text(o["operation"]),
    task: text(o["task"]),
    config: decodeOverviewConfig(o["config"]),
  };
}

/** webui.OverviewUpstream */
export interface OverviewUpstream {
  readonly name: string;
  readonly ahead: number;
  readonly behind: number;
}

export function decodeOverviewUpstream(raw: unknown): OverviewUpstream {
  const o = fields(raw);
  return {
    name: text(o["name"]),
    ahead: count(o["ahead"]),
    behind: count(o["behind"]),
  };
}

/** webui.OverviewConfig */
export interface OverviewConfig {
  readonly valid: boolean;
  readonly problems: readonly string[];
}

export function decodeOverviewConfig(raw: unknown): OverviewConfig {
  const o = fields(raw);
  return {
    valid: flag(o["valid"]),
    problems: list(text)(o["problems"]),
  };
}

/** webui.ActivityState */
export interface ActivityState {
  readonly pulls: readonly ActivityPull[];
  readonly issues: readonly ActivityIssue[];
  readonly recent: readonly ActivityEntry[];
  readonly github: ActivityGitHub;
  readonly handoff: string;
}

export function decodeActivityState(raw: unknown): ActivityState {
  const o = fields(raw);
  return {
    pulls: rows(decodeActivityPull)(o["pulls"]),
    issues: rows(decodeActivityIssue)(o["issues"]),
    recent: rows(decodeActivityEntry)(o["recent"]),
    github: decodeActivityGitHub(o["github"]),
    handoff: text(o["handoff"]),
  };
}

/** webui.ActivityPull */
export interface ActivityPull {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly state: string;
  readonly draft: boolean;
  readonly head_ref: string;
  readonly head_sha: string;
  readonly base_ref: string;
  readonly author: string;
  readonly review_decision: string;
  readonly merge_state: string;
  readonly updated_at: string;
  readonly previous: string;
  readonly worktree: string;
  readonly ci: string;
  readonly failed: readonly string[];
  readonly depends_on: number;
}

export function decodeActivityPull(raw: unknown): ActivityPull {
  const o = fields(raw);
  return {
    number: count(o["number"]),
    title: text(o["title"]),
    url: text(o["url"]),
    state: text(o["state"]),
    draft: flag(o["draft"]),
    head_ref: text(o["head_ref"]),
    head_sha: text(o["head_sha"]),
    base_ref: text(o["base_ref"]),
    author: text(o["author"]),
    review_decision: text(o["review_decision"]),
    merge_state: text(o["merge_state"]),
    updated_at: text(o["updated_at"]),
    previous: text(o["previous"]),
    worktree: text(o["worktree"]),
    ci: text(o["ci"]),
    failed: list(text)(o["failed"]),
    depends_on: count(o["depends_on"]),
  };
}

/** webui.ActivityIssue */
export interface ActivityIssue {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly state: string;
  readonly state_reason: string;
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
  readonly updated_at: string;
  readonly previous: string;
  readonly worktree: string;
}

export function decodeActivityIssue(raw: unknown): ActivityIssue {
  const o = fields(raw);
  return {
    number: count(o["number"]),
    title: text(o["title"]),
    url: text(o["url"]),
    state: text(o["state"]),
    state_reason: text(o["state_reason"]),
    labels: list(text)(o["labels"]),
    assignees: list(text)(o["assignees"]),
    updated_at: text(o["updated_at"]),
    previous: text(o["previous"]),
    worktree: text(o["worktree"]),
  };
}

/** webui.ActivityEntry */
export interface ActivityEntry {
  readonly event_id: string;
  readonly type: string;
  readonly time: string;
  readonly worktree: string;
  readonly commit?: CommitCreated;
  readonly hook?: HookRan;
}

export function decodeActivityEntry(raw: unknown): ActivityEntry {
  const o = fields(raw);
  return {
    event_id: text(o["event_id"]),
    type: text(o["type"]),
    time: text(o["time"]),
    worktree: text(o["worktree"]),
    commit: part(decodeCommitCreated)(o["commit"]),
    hook: part(decodeHookRan)(o["hook"]),
  };
}

/** bus.CommitCreated */
export interface CommitCreated {
  readonly oid: string;
  readonly branch: string;
  readonly subject: string;
  readonly type: string;
  readonly scope: string;
  readonly breaking: boolean;
  readonly keys: readonly string[];
}

export function decodeCommitCreated(raw: unknown): CommitCreated {
  const o = fields(raw);
  return {
    oid: text(o["oid"]),
    branch: text(o["branch"]),
    subject: text(o["subject"]),
    type: text(o["type"]),
    scope: text(o["scope"]),
    breaking: flag(o["breaking"]),
    keys: list(text)(o["keys"]),
  };
}

/** bus.HookRan */
export interface HookRan {
  readonly hook: string;
  readonly client: string;
  readonly outcome: string;
  readonly reason: string;
  readonly duration_ms: number;
}

export function decodeHookRan(raw: unknown): HookRan {
  const o = fields(raw);
  return {
    hook: text(o["hook"]),
    client: text(o["client"]),
    outcome: text(o["outcome"]),
    reason: text(o["reason"]),
    duration_ms: count(o["duration_ms"]),
  };
}

/** webui.ActivityGitHub */
export interface ActivityGitHub {
  readonly state: string;
  readonly retry_at?: string;
}

export function decodeActivityGitHub(raw: unknown): ActivityGitHub {
  const o = fields(raw);
  return {
    state: text(o["state"]),
    retry_at: maybe(text)(o["retry_at"]),
  };
}

/** webui.ApprovalsState */
export interface ApprovalsState {
  readonly open: readonly ApprovalItem[];
  readonly recent: readonly ApprovalItem[];
}

export function decodeApprovalsState(raw: unknown): ApprovalsState {
  const o = fields(raw);
  return {
    open: rows(decodeApprovalItem)(o["open"]),
    recent: rows(decodeApprovalItem)(o["recent"]),
  };
}

/** webui.ApprovalItem */
export interface ApprovalItem {
  readonly operation_id: string;
  readonly action: string;
  readonly class: string;
  readonly client: string;
  readonly policy_source: string;
  readonly issued_at: string;
  readonly expires_at: string;
  readonly state: string;
  readonly requested_by: string;
  readonly expired: boolean;
  readonly daemon_restarted: boolean;
}

export function decodeApprovalItem(raw: unknown): ApprovalItem {
  const o = fields(raw);
  return {
    operation_id: text(o["operation_id"]),
    action: text(o["action"]),
    class: text(o["class"]),
    client: text(o["client"]),
    policy_source: text(o["policy_source"]),
    issued_at: text(o["issued_at"]),
    expires_at: text(o["expires_at"]),
    state: text(o["state"]),
    requested_by: text(o["requested_by"]),
    expired: flag(o["expired"]),
    daemon_restarted: flag(o["daemon_restarted"]),
  };
}

/** webui.TimelineState */
export interface TimelineState {
  readonly operations: readonly TimelineOperation[];
  readonly truncated: boolean;
}

export function decodeTimelineState(raw: unknown): TimelineState {
  const o = fields(raw);
  return {
    operations: rows(decodeTimelineOperation)(o["operations"]),
    truncated: flag(o["truncated"]),
  };
}

/** webui.TimelineOperation */
export interface TimelineOperation {
  readonly id: string;
  readonly operation: string;
  readonly action: string;
  readonly class: string;
  readonly client: string;
  readonly worktree: string;
  readonly subject: string;
  readonly task: string;
  readonly branch: string;
  readonly state: string;
  readonly code: string;
  readonly approval?: TimelineApproval;
  readonly links: readonly OpLink[];
  readonly started: string;
  readonly updated: string;
  readonly steps: readonly TimelineStep[];
  readonly truncated: boolean;
  readonly annotations: readonly TimelineAnnotation[];
  readonly usage?: TimelineUsage;
}

export function decodeTimelineOperation(raw: unknown): TimelineOperation {
  const o = fields(raw);
  return {
    id: text(o["id"]),
    operation: text(o["operation"]),
    action: text(o["action"]),
    class: text(o["class"]),
    client: text(o["client"]),
    worktree: text(o["worktree"]),
    subject: text(o["subject"]),
    task: text(o["task"]),
    branch: text(o["branch"]),
    state: text(o["state"]),
    code: text(o["code"]),
    approval: part(decodeTimelineApproval)(o["approval"]),
    links: rows(decodeOpLink)(o["links"]),
    started: text(o["started"]),
    updated: text(o["updated"]),
    steps: rows(decodeTimelineStep)(o["steps"]),
    truncated: flag(o["truncated"]),
    annotations: rows(decodeTimelineAnnotation)(o["annotations"]),
    usage: part(decodeTimelineUsage)(o["usage"]),
  };
}

/** webui.TimelineApproval */
export interface TimelineApproval {
  readonly state: string;
  readonly expires_at?: string;
}

export function decodeTimelineApproval(raw: unknown): TimelineApproval {
  const o = fields(raw);
  return {
    state: text(o["state"]),
    expires_at: maybe(text)(o["expires_at"]),
  };
}

/** bus.OpLink */
export interface OpLink {
  readonly kind: string;
  readonly id: string;
  readonly url: string;
}

export function decodeOpLink(raw: unknown): OpLink {
  const o = fields(raw);
  return {
    kind: text(o["kind"]),
    id: text(o["id"]),
    url: text(o["url"]),
  };
}

/** webui.TimelineStep */
export interface TimelineStep {
  readonly event_id: string;
  readonly seq: number;
  readonly type: string;
  readonly time: string;
  readonly state: string;
  readonly code: string;
}

export function decodeTimelineStep(raw: unknown): TimelineStep {
  const o = fields(raw);
  return {
    event_id: text(o["event_id"]),
    seq: count(o["seq"]),
    type: text(o["type"]),
    time: text(o["time"]),
    state: text(o["state"]),
    code: text(o["code"]),
  };
}

/** webui.TimelineAnnotation */
export interface TimelineAnnotation {
  readonly event_id: string;
  readonly plugin: string;
  readonly text: string;
  readonly url: string;
  readonly level: string;
  readonly time: string;
}

export function decodeTimelineAnnotation(raw: unknown): TimelineAnnotation {
  const o = fields(raw);
  return {
    event_id: text(o["event_id"]),
    plugin: text(o["plugin"]),
    text: text(o["text"]),
    url: text(o["url"]),
    level: text(o["level"]),
    time: text(o["time"]),
  };
}

/** webui.TimelineUsage */
export interface TimelineUsage {
  readonly session: string;
  readonly harness: string;
  readonly code: string;
  readonly duration_ms: number;
  readonly context_used: number;
  readonly context_size: number;
  readonly cost_reported: boolean;
  readonly cost_amount: number;
  readonly cost_currency: string;
}

export function decodeTimelineUsage(raw: unknown): TimelineUsage {
  const o = fields(raw);
  return {
    session: text(o["session"]),
    harness: text(o["harness"]),
    code: text(o["code"]),
    duration_ms: count(o["duration_ms"]),
    context_used: count(o["context_used"]),
    context_size: count(o["context_size"]),
    cost_reported: flag(o["cost_reported"]),
    cost_amount: count(o["cost_amount"]),
    cost_currency: text(o["cost_currency"]),
  };
}

/** webui.TabsState */
export interface TabsState {
  readonly tabs: readonly TabView[];
  readonly navigation?: TabNavigation;
}

export function decodeTabsState(raw: unknown): TabsState {
  const o = fields(raw);
  return {
    tabs: rows(decodeTabView)(o["tabs"]),
    navigation: part(decodeTabNavigation)(o["navigation"]),
  };
}

/** webui.TabView */
export interface TabView {
  readonly tab: string;
  readonly attached: string;
}

export function decodeTabView(raw: unknown): TabView {
  const o = fields(raw);
  return {
    tab: text(o["tab"]),
    attached: text(o["attached"]),
  };
}

/** webui.TabNavigation */
export interface TabNavigation {
  readonly id: string;
  readonly tab: string;
  readonly screen: string;
  readonly role: string;
  readonly target: string;
}

export function decodeTabNavigation(raw: unknown): TabNavigation {
  const o = fields(raw);
  return {
    id: text(o["id"]),
    tab: text(o["tab"]),
    screen: text(o["screen"]),
    role: text(o["role"]),
    target: text(o["target"]),
  };
}

/** webui.SettingsState */
export interface SettingsState {
  readonly revisions: Revisions;
  readonly catalog_revision: string;
  readonly values: readonly FieldValue[];
  readonly problems: readonly Diagnostic[];
  readonly last_save?: SaveSummary;
  readonly branch: string;
  readonly protected: boolean;
}

export function decodeSettingsState(raw: unknown): SettingsState {
  const o = fields(raw);
  return {
    revisions: decodeRevisions(o["revisions"]),
    catalog_revision: text(o["catalog_revision"]),
    values: rows(decodeFieldValue)(o["values"]),
    problems: rows(decodeDiagnostic)(o["problems"]),
    last_save: part(decodeSaveSummary)(o["last_save"]),
    branch: text(o["branch"]),
    protected: flag(o["protected"]),
  };
}

/** settings.Revisions */
export interface Revisions {
  readonly personal: string;
  readonly repo: string;
}

export function decodeRevisions(raw: unknown): Revisions {
  const o = fields(raw);
  return {
    personal: text(o["personal"]),
    repo: text(o["repo"]),
  };
}

/** settings.FieldValue */
export interface FieldValue {
  readonly id: string;
  readonly provider: string;
  readonly layer: Value;
  readonly effective: Value;
  readonly source: string;
  readonly active: boolean;
  readonly capped_by: string;
  readonly too_large: boolean;
}

export function decodeFieldValue(raw: unknown): FieldValue {
  const o = fields(raw);
  return {
    id: text(o["id"]),
    provider: text(o["provider"]),
    layer: decodeValue(o["layer"]),
    effective: decodeValue(o["effective"]),
    source: text(o["source"]),
    active: flag(o["active"]),
    capped_by: text(o["capped_by"]),
    too_large: flag(o["too_large"]),
  };
}

/** settings.Value */
export interface Value {
  readonly json?: unknown;
  readonly set: boolean;
  readonly redacted: boolean;
  readonly digest: string;
}

export function decodeValue(raw: unknown): Value {
  const o = fields(raw);
  return {
    json: maybe(anything)(o["json"]),
    set: flag(o["set"]),
    redacted: flag(o["redacted"]),
    digest: text(o["digest"]),
  };
}

/** settings.Diagnostic */
export interface Diagnostic {
  readonly severity: string;
  readonly id: string;
  readonly edit: number;
  readonly code: string;
  readonly message: string;
}

export function decodeDiagnostic(raw: unknown): Diagnostic {
  const o = fields(raw);
  return {
    severity: text(o["severity"]),
    id: text(o["id"]),
    edit: count(o["edit"]),
    code: text(o["code"]),
    message: text(o["message"]),
  };
}

/** settings.SaveSummary */
export interface SaveSummary {
  readonly operation_id: string;
  readonly time: string;
  readonly client: string;
  readonly ids: readonly string[];
  readonly publication?: Publication;
  readonly undo_of: string;
  readonly undoable: boolean;
  readonly removed: number;
}

export function decodeSaveSummary(raw: unknown): SaveSummary {
  const o = fields(raw);
  return {
    operation_id: text(o["operation_id"]),
    time: text(o["time"]),
    client: text(o["client"]),
    ids: list(text)(o["ids"]),
    publication: part(decodePublication)(o["publication"]),
    undo_of: text(o["undo_of"]),
    undoable: flag(o["undoable"]),
    removed: count(o["removed"]),
  };
}

/** settings.Publication */
export interface Publication {
  readonly mode: string;
  readonly url: string;
  readonly number: number;
  readonly branch: string;
  readonly state: string;
}

export function decodePublication(raw: unknown): Publication {
  const o = fields(raw);
  return {
    mode: text(o["mode"]),
    url: text(o["url"]),
    number: count(o["number"]),
    branch: text(o["branch"]),
    state: text(o["state"]),
  };
}

/** webui.PluginsState */
export interface PluginsState {
  readonly host: boolean;
  readonly held: string;
  readonly plugins: readonly PluginItem[];
  readonly dead_letters: readonly PluginLetter[];
}

export function decodePluginsState(raw: unknown): PluginsState {
  const o = fields(raw);
  return {
    host: flag(o["host"]),
    held: text(o["held"]),
    plugins: rows(decodePluginItem)(o["plugins"]),
    dead_letters: rows(decodePluginLetter)(o["dead_letters"]),
  };
}

/** webui.PluginItem */
export interface PluginItem {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly tier: string;
  readonly hash: string;
  readonly installed_at: string;
  readonly enabled: boolean;
  readonly disabled_here: boolean;
  readonly state: string;
  readonly code: string;
  readonly since?: string;
  readonly restarts: number;
  readonly retry_at?: string;
  readonly delivered: number;
  readonly dead_letters: number;
  readonly dropped: number;
  readonly invocations: number;
  readonly published: number;
  readonly extensions: readonly PluginExtension[];
  readonly permissions: PluginPermissions;
  readonly settings_group: string;
}

export function decodePluginItem(raw: unknown): PluginItem {
  const o = fields(raw);
  return {
    id: text(o["id"]),
    name: text(o["name"]),
    description: text(o["description"]),
    version: text(o["version"]),
    tier: text(o["tier"]),
    hash: text(o["hash"]),
    installed_at: text(o["installed_at"]),
    enabled: flag(o["enabled"]),
    disabled_here: flag(o["disabled_here"]),
    state: text(o["state"]),
    code: text(o["code"]),
    since: maybe(text)(o["since"]),
    restarts: count(o["restarts"]),
    retry_at: maybe(text)(o["retry_at"]),
    delivered: count(o["delivered"]),
    dead_letters: count(o["dead_letters"]),
    dropped: count(o["dropped"]),
    invocations: count(o["invocations"]),
    published: count(o["published"]),
    extensions: rows(decodePluginExtension)(o["extensions"]),
    permissions: decodePluginPermissions(o["permissions"]),
    settings_group: text(o["settings_group"]),
  };
}

/** webui.PluginExtension */
export interface PluginExtension {
  readonly point: string;
  readonly name: string;
  readonly on: readonly string[];
  readonly invokes: readonly string[];
  readonly annotates: boolean;
  readonly deny: string;
}

export function decodePluginExtension(raw: unknown): PluginExtension {
  const o = fields(raw);
  return {
    point: text(o["point"]),
    name: text(o["name"]),
    on: list(text)(o["on"]),
    invokes: list(text)(o["invokes"]),
    annotates: flag(o["annotates"]),
    deny: text(o["deny"]),
  };
}

/** webui.PluginPermissions */
export interface PluginPermissions {
  readonly subscribe: readonly string[];
  readonly publish: readonly string[];
  readonly invoke: readonly string[];
}

export function decodePluginPermissions(raw: unknown): PluginPermissions {
  const o = fields(raw);
  return {
    subscribe: list(text)(o["subscribe"]),
    publish: list(text)(o["publish"]),
    invoke: list(text)(o["invoke"]),
  };
}

/** webui.PluginLetter */
export interface PluginLetter {
  readonly plugin: string;
  readonly event_id: string;
  readonly event_type: string;
  readonly event_repo: string;
  readonly code: string;
  readonly time: string;
}

export function decodePluginLetter(raw: unknown): PluginLetter {
  const o = fields(raw);
  return {
    plugin: text(o["plugin"]),
    event_id: text(o["event_id"]),
    event_type: text(o["event_type"]),
    event_repo: text(o["event_repo"]),
    code: text(o["code"]),
    time: text(o["time"]),
  };
}

/** webui.HarnessesState */
export interface HarnessesState {
  readonly detector: boolean;
  readonly registry: RegistryInfo;
  readonly auto_probe: boolean;
  readonly harnesses: readonly Harness[];
  readonly skipped_path: readonly SkippedDir[];
  readonly problems: readonly Problem[];
  readonly checked_at: string;
  readonly probing: readonly string[];
  readonly icons: readonly string[];
  readonly fix?: HarnessFixState;
}

export function decodeHarnessesState(raw: unknown): HarnessesState {
  const o = fields(raw);
  return {
    detector: flag(o["detector"]),
    registry: decodeRegistryInfo(o["registry"]),
    auto_probe: flag(o["auto_probe"]),
    harnesses: rows(decodeHarness)(o["harnesses"]),
    skipped_path: rows(decodeSkippedDir)(o["skipped_path"]),
    problems: rows(decodeProblem)(o["problems"]),
    checked_at: text(o["checked_at"]),
    probing: list(text)(o["probing"]),
    icons: list(text)(o["icons"]),
    fix: part(decodeHarnessFixState)(o["fix"]),
  };
}

/** harness.RegistryInfo */
export interface RegistryInfo {
  readonly commit: string;
  readonly committed_at: string;
  readonly agents: number;
}

export function decodeRegistryInfo(raw: unknown): RegistryInfo {
  const o = fields(raw);
  return {
    commit: text(o["commit"]),
    committed_at: text(o["committed_at"]),
    agents: count(o["agents"]),
  };
}

/** harness.Harness */
export interface Harness {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly kind: string;
  readonly state: string;
  readonly code: string;
  readonly sources: readonly string[];
  readonly quarantined: boolean;
  readonly quarantine_reason: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly version_args: readonly string[];
  readonly no_version: boolean;
  readonly path: string;
  readonly base?: Base;
  readonly version: string;
  readonly version_code: string;
  readonly registry_version: string;
  readonly probe: Probe;
  readonly acp?: ACPInfo;
  readonly sign_in: readonly SignIn[];
  readonly auth: SignInStatus;
  readonly fix?: Fix;
  readonly notes: readonly string[];
}

export function decodeHarness(raw: unknown): Harness {
  const o = fields(raw);
  return {
    id: text(o["id"]),
    name: text(o["name"]),
    description: text(o["description"]),
    kind: text(o["kind"]),
    state: text(o["state"]),
    code: text(o["code"]),
    sources: list(text)(o["sources"]),
    quarantined: flag(o["quarantined"]),
    quarantine_reason: text(o["quarantine_reason"]),
    command: text(o["command"]),
    args: list(text)(o["args"]),
    version_args: list(text)(o["version_args"]),
    no_version: flag(o["no_version"]),
    path: text(o["path"]),
    base: part(decodeBase)(o["base"]),
    version: text(o["version"]),
    version_code: text(o["version_code"]),
    registry_version: text(o["registry_version"]),
    probe: decodeProbe(o["probe"]),
    acp: part(decodeACPInfo)(o["acp"]),
    sign_in: rows(decodeSignIn)(o["sign_in"]),
    auth: decodeSignInStatus(o["auth"]),
    fix: part(decodeFix)(o["fix"]),
    notes: list(text)(o["notes"]),
  };
}

/** harness.Base */
export interface Base {
  readonly name: string;
  readonly command: string;
  readonly path: string;
}

export function decodeBase(raw: unknown): Base {
  const o = fields(raw);
  return {
    name: text(o["name"]),
    command: text(o["command"]),
    path: text(o["path"]),
  };
}

/** harness.Probe */
export interface Probe {
  readonly status: string;
  readonly code: string;
  readonly probed_at?: string;
  readonly duration_ms: number;
}

export function decodeProbe(raw: unknown): Probe {
  const o = fields(raw);
  return {
    status: text(o["status"]),
    code: text(o["code"]),
    probed_at: maybe(text)(o["probed_at"]),
    duration_ms: count(o["duration_ms"]),
  };
}

/** harness.ACPInfo */
export interface ACPInfo {
  readonly protocol_version: number;
  readonly agent_name: string;
  readonly agent_title: string;
  readonly agent_version: string;
  readonly load_session: boolean;
  readonly image: boolean;
  readonly audio: boolean;
  readonly embedded_context: boolean;
  readonly mcp_http: boolean;
  readonly mcp_sse: boolean;
  readonly logout: boolean;
}

export function decodeACPInfo(raw: unknown): ACPInfo {
  const o = fields(raw);
  return {
    protocol_version: count(o["protocol_version"]),
    agent_name: text(o["agent_name"]),
    agent_title: text(o["agent_title"]),
    agent_version: text(o["agent_version"]),
    load_session: flag(o["load_session"]),
    image: flag(o["image"]),
    audio: flag(o["audio"]),
    embedded_context: flag(o["embedded_context"]),
    mcp_http: flag(o["mcp_http"]),
    mcp_sse: flag(o["mcp_sse"]),
    logout: flag(o["logout"]),
  };
}

/** harness.SignIn */
export interface SignIn {
  readonly method: string;
  readonly type: string;
  readonly name: string;
  readonly description: string;
  readonly command: string;
  readonly powershell: string;
  readonly unsafe: boolean;
  readonly runs: string;
}

export function decodeSignIn(raw: unknown): SignIn {
  const o = fields(raw);
  return {
    method: text(o["method"]),
    type: text(o["type"]),
    name: text(o["name"]),
    description: text(o["description"]),
    command: text(o["command"]),
    powershell: text(o["powershell"]),
    unsafe: flag(o["unsafe"]),
    runs: text(o["runs"]),
  };
}

/** harness.SignInStatus */
export interface SignInStatus {
  readonly status: string;
  readonly code: string;
  readonly checked_at?: string;
}

export function decodeSignInStatus(raw: unknown): SignInStatus {
  const o = fields(raw);
  return {
    status: text(o["status"]),
    code: text(o["code"]),
    checked_at: maybe(text)(o["checked_at"]),
  };
}

/** harness.Fix */
export interface Fix {
  readonly text: string;
  readonly command: string;
  readonly url: string;
  readonly runs: string;
  readonly kind: string;
}

export function decodeFix(raw: unknown): Fix {
  const o = fields(raw);
  return {
    text: text(o["text"]),
    command: text(o["command"]),
    url: text(o["url"]),
    runs: text(o["runs"]),
    kind: text(o["kind"]),
  };
}

/** harness.SkippedDir */
export interface SkippedDir {
  readonly dir: string;
  readonly reason: string;
}

export function decodeSkippedDir(raw: unknown): SkippedDir {
  const o = fields(raw);
  return {
    dir: text(o["dir"]),
    reason: text(o["reason"]),
  };
}

/** harness.Problem */
export interface Problem {
  readonly layer: string;
  readonly id: string;
  readonly code: string;
  readonly message: string;
}

export function decodeProblem(raw: unknown): Problem {
  const o = fields(raw);
  return {
    layer: text(o["layer"]),
    id: text(o["id"]),
    code: text(o["code"]),
    message: text(o["message"]),
  };
}

/** webui.HarnessFixState */
export interface HarnessFixState {
  readonly harness: string;
  readonly kind: string;
  readonly command: string;
  readonly status: string;
  readonly code: string;
  readonly exit_code: number;
  readonly message: string;
  readonly lines: readonly string[];
  readonly lines_total: number;
  readonly started_at: string;
  readonly ended_at?: string;
}

export function decodeHarnessFixState(raw: unknown): HarnessFixState {
  const o = fields(raw);
  return {
    harness: text(o["harness"]),
    kind: text(o["kind"]),
    command: text(o["command"]),
    status: text(o["status"]),
    code: text(o["code"]),
    exit_code: count(o["exit_code"]),
    message: text(o["message"]),
    lines: list(text)(o["lines"]),
    lines_total: count(o["lines_total"]),
    started_at: text(o["started_at"]),
    ended_at: maybe(text)(o["ended_at"]),
  };
}

/** webui.AIState */
export interface AIState {
  readonly sessions: readonly AISession[];
  readonly running: number;
  readonly max_running: number;
  readonly drafts: readonly AIDraft[];
  readonly features: readonly AIFeature[];
  readonly delegations: readonly AIDelegation[];
  readonly compares: readonly AICompare[];
  readonly history: readonly AIHistoryEntry[];
  readonly usage: AIUsageSummary;
}

export function decodeAIState(raw: unknown): AIState {
  const o = fields(raw);
  return {
    sessions: rows(decodeAISession)(o["sessions"]),
    running: count(o["running"]),
    max_running: count(o["max_running"]),
    drafts: rows(decodeAIDraft)(o["drafts"]),
    features: rows(decodeAIFeature)(o["features"]),
    delegations: rows(decodeAIDelegation)(o["delegations"]),
    compares: rows(decodeAICompare)(o["compares"]),
    history: rows(decodeAIHistoryEntry)(o["history"]),
    usage: decodeAIUsageSummary(o["usage"]),
  };
}

/** webui.AISession */
export interface AISession {
  readonly id: string;
  readonly harness: string;
  readonly harness_name: string;
  readonly worktree: string;
  readonly worktree_id: string;
  readonly branch: string;
  readonly state: string;
  readonly code: string;
  readonly started_by: string;
  readonly client: string;
  readonly ceiling: string;
  readonly home: string;
  readonly created_at: string;
  readonly ended_at?: string;
  readonly prompt: string;
  readonly usage?: AIUsage;
  readonly plan: readonly AIPlanEntry[];
  readonly items: readonly AIItem[];
  readonly truncated: boolean;
  readonly tool_calls: readonly AIToolCall[];
  readonly terminals: readonly AITerminal[];
  readonly asks: readonly AIAsk[];
  readonly changed_files: readonly string[];
  readonly counters: Counters;
  readonly turns: number;
  readonly queued: number;
  readonly feature: string;
}

export function decodeAISession(raw: unknown): AISession {
  const o = fields(raw);
  return {
    id: text(o["id"]),
    harness: text(o["harness"]),
    harness_name: text(o["harness_name"]),
    worktree: text(o["worktree"]),
    worktree_id: text(o["worktree_id"]),
    branch: text(o["branch"]),
    state: text(o["state"]),
    code: text(o["code"]),
    started_by: text(o["started_by"]),
    client: text(o["client"]),
    ceiling: text(o["ceiling"]),
    home: text(o["home"]),
    created_at: text(o["created_at"]),
    ended_at: maybe(text)(o["ended_at"]),
    prompt: text(o["prompt"]),
    usage: part(decodeAIUsage)(o["usage"]),
    plan: rows(decodeAIPlanEntry)(o["plan"]),
    items: rows(decodeAIItem)(o["items"]),
    truncated: flag(o["truncated"]),
    tool_calls: rows(decodeAIToolCall)(o["tool_calls"]),
    terminals: rows(decodeAITerminal)(o["terminals"]),
    asks: rows(decodeAIAsk)(o["asks"]),
    changed_files: list(text)(o["changed_files"]),
    counters: decodeCounters(o["counters"]),
    turns: count(o["turns"]),
    queued: count(o["queued"]),
    feature: text(o["feature"]),
  };
}

/** webui.AIUsage */
export interface AIUsage {
  readonly used: number;
  readonly size: number;
  readonly cost_amount: number;
  readonly cost_currency: string;
  readonly cost_reported: boolean;
}

export function decodeAIUsage(raw: unknown): AIUsage {
  const o = fields(raw);
  return {
    used: count(o["used"]),
    size: count(o["size"]),
    cost_amount: count(o["cost_amount"]),
    cost_currency: text(o["cost_currency"]),
    cost_reported: flag(o["cost_reported"]),
  };
}

/** webui.AIPlanEntry */
export interface AIPlanEntry {
  readonly content: string;
  readonly priority: string;
  readonly status: string;
}

export function decodeAIPlanEntry(raw: unknown): AIPlanEntry {
  const o = fields(raw);
  return {
    content: text(o["content"]),
    priority: text(o["priority"]),
    status: text(o["status"]),
  };
}

/** webui.AIItem */
export interface AIItem {
  readonly seq: number;
  readonly time: string;
  readonly kind: string;
  readonly text: string;
  readonly tool_call: string;
  readonly turn: number;
  readonly requester: string;
  readonly dropped?: AIDroppedTurn;
}

export function decodeAIItem(raw: unknown): AIItem {
  const o = fields(raw);
  return {
    seq: count(o["seq"]),
    time: text(o["time"]),
    kind: text(o["kind"]),
    text: text(o["text"]),
    tool_call: text(o["tool_call"]),
    turn: count(o["turn"]),
    requester: text(o["requester"]),
    dropped: part(decodeAIDroppedTurn)(o["dropped"]),
  };
}

/** webui.AIDroppedTurn */
export interface AIDroppedTurn {
  readonly turn: number;
  readonly code: string;
}

export function decodeAIDroppedTurn(raw: unknown): AIDroppedTurn {
  const o = fields(raw);
  return {
    turn: count(o["turn"]),
    code: text(o["code"]),
  };
}

/** webui.AIToolCall */
export interface AIToolCall {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
  readonly status: string;
  readonly locations: readonly string[];
  readonly diffs: readonly AIDiff[];
  readonly terminal: string;
  readonly asked: boolean;
  readonly unasked: boolean;
}

export function decodeAIToolCall(raw: unknown): AIToolCall {
  const o = fields(raw);
  return {
    id: text(o["id"]),
    title: text(o["title"]),
    kind: text(o["kind"]),
    status: text(o["status"]),
    locations: list(text)(o["locations"]),
    diffs: rows(decodeAIDiff)(o["diffs"]),
    terminal: text(o["terminal"]),
    asked: flag(o["asked"]),
    unasked: flag(o["unasked"]),
  };
}

/** webui.AIDiff */
export interface AIDiff {
  readonly path: string;
  readonly old_text: string;
  readonly new_text: string;
  readonly cut: boolean;
}

export function decodeAIDiff(raw: unknown): AIDiff {
  const o = fields(raw);
  return {
    path: text(o["path"]),
    old_text: text(o["old_text"]),
    new_text: text(o["new_text"]),
    cut: flag(o["cut"]),
  };
}

/** webui.AITerminal */
export interface AITerminal {
  readonly id: string;
  readonly line: string;
  readonly cwd: string;
  readonly output: string;
  readonly exit?: number;
  readonly signal: string;
}

export function decodeAITerminal(raw: unknown): AITerminal {
  const o = fields(raw);
  return {
    id: text(o["id"]),
    line: text(o["line"]),
    cwd: text(o["cwd"]),
    output: text(o["output"]),
    exit: maybe(count)(o["exit"]),
    signal: text(o["signal"]),
  };
}

/** webui.AIAsk */
export interface AIAsk {
  readonly id: string;
  readonly kind: string;
  readonly tool_kind: string;
  readonly title: string;
  readonly paths: readonly string[];
  readonly line: string;
  readonly cwd: string;
  readonly env_names: readonly string[];
  readonly env: readonly AIEnv[];
  readonly program: string;
  readonly resolved_paths: readonly string[];
  readonly options: readonly AIOption[];
  readonly diff?: AIDiff;
  readonly reason: string;
  readonly can_allow: boolean;
  readonly expires_at: string;
  readonly fingerprint: string;
}

export function decodeAIAsk(raw: unknown): AIAsk {
  const o = fields(raw);
  return {
    id: text(o["id"]),
    kind: text(o["kind"]),
    tool_kind: text(o["tool_kind"]),
    title: text(o["title"]),
    paths: list(text)(o["paths"]),
    line: text(o["line"]),
    cwd: text(o["cwd"]),
    env_names: list(text)(o["env_names"]),
    env: rows(decodeAIEnv)(o["env"]),
    program: text(o["program"]),
    resolved_paths: list(text)(o["resolved_paths"]),
    options: rows(decodeAIOption)(o["options"]),
    diff: part(decodeAIDiff)(o["diff"]),
    reason: text(o["reason"]),
    can_allow: flag(o["can_allow"]),
    expires_at: text(o["expires_at"]),
    fingerprint: text(o["fingerprint"]),
  };
}

/** webui.AIEnv */
export interface AIEnv {
  readonly name: string;
  readonly value: string;
}

export function decodeAIEnv(raw: unknown): AIEnv {
  const o = fields(raw);
  return {
    name: text(o["name"]),
    value: text(o["value"]),
  };
}

/** webui.AIOption */
export interface AIOption {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
}

export function decodeAIOption(raw: unknown): AIOption {
  const o = fields(raw);
  return {
    id: text(o["id"]),
    name: text(o["name"]),
    kind: text(o["kind"]),
  };
}

/** aisession.Counters */
export interface Counters {
  readonly updates: number;
  readonly tool_calls: number;
  readonly asks: number;
  readonly allowed: number;
  readonly denied: number;
  readonly unasked: number;
  readonly terminals: number;
  readonly bytes_read: number;
  readonly bytes_written: number;
  readonly transcript_bytes: number;
}

export function decodeCounters(raw: unknown): Counters {
  const o = fields(raw);
  return {
    updates: count(o["updates"]),
    tool_calls: count(o["tool_calls"]),
    asks: count(o["asks"]),
    allowed: count(o["allowed"]),
    denied: count(o["denied"]),
    unasked: count(o["unasked"]),
    terminals: count(o["terminals"]),
    bytes_read: count(o["bytes_read"]),
    bytes_written: count(o["bytes_written"]),
    transcript_bytes: count(o["transcript_bytes"]),
  };
}

/** webui.AIDraft */
export interface AIDraft {
  readonly session: string;
  readonly feature: string;
  readonly harness: string;
  readonly harness_name: string;
  readonly worktree: string;
  readonly worktree_id: string;
  readonly branch: string;
  readonly state: string;
  readonly code: string;
  readonly started_by: string;
  readonly created_at: string;
  readonly ended_at?: string;
  readonly manifest?: Manifest;
  readonly draft?: Draft;
  readonly denied: number;
  readonly warnings: readonly Issue[];
  readonly turn: number;
  readonly route: Route;
}

export function decodeAIDraft(raw: unknown): AIDraft {
  const o = fields(raw);
  return {
    session: text(o["session"]),
    feature: text(o["feature"]),
    harness: text(o["harness"]),
    harness_name: text(o["harness_name"]),
    worktree: text(o["worktree"]),
    worktree_id: text(o["worktree_id"]),
    branch: text(o["branch"]),
    state: text(o["state"]),
    code: text(o["code"]),
    started_by: text(o["started_by"]),
    created_at: text(o["created_at"]),
    ended_at: maybe(text)(o["ended_at"]),
    manifest: part(decodeManifest)(o["manifest"]),
    draft: part(decodeDraft)(o["draft"]),
    denied: count(o["denied"]),
    warnings: rows(decodeIssue)(o["warnings"]),
    turn: count(o["turn"]),
    route: decodeRoute(o["route"]),
  };
}

/** ai.Manifest */
export interface Manifest {
  readonly feature: string;
  readonly harness: string;
  readonly harness_name: string;
  readonly version: string;
  readonly path: string;
  readonly worktree: string;
  readonly branch: string;
  readonly started_by: Requester;
  readonly parts: readonly Part[];
  readonly targets: readonly Target[];
  readonly hint: string;
  readonly text: string;
  readonly bytes: number;
  readonly prompt_sha256: string;
  readonly max_duration: number;
  readonly never_sent: readonly string[];
  readonly would_refuse?: Refusal;
}

export function decodeManifest(raw: unknown): Manifest {
  const o = fields(raw);
  return {
    feature: text(o["feature"]),
    harness: text(o["harness"]),
    harness_name: text(o["harness_name"]),
    version: text(o["version"]),
    path: text(o["path"]),
    worktree: text(o["worktree"]),
    branch: text(o["branch"]),
    started_by: decodeRequester(o["started_by"]),
    parts: rows(decodePart)(o["parts"]),
    targets: rows(decodeTarget)(o["targets"]),
    hint: text(o["hint"]),
    text: text(o["text"]),
    bytes: count(o["bytes"]),
    prompt_sha256: text(o["prompt_sha256"]),
    max_duration: count(o["max_duration"]),
    never_sent: list(text)(o["never_sent"]),
    would_refuse: part(decodeRefusal)(o["would_refuse"]),
  };
}

/** aisession.Requester */
export interface Requester {
  readonly kind: string;
  readonly surface: string;
  readonly client: string;
  readonly session: string;
}

export function decodeRequester(raw: unknown): Requester {
  const o = fields(raw);
  return {
    kind: text(o["kind"]),
    surface: text(o["surface"]),
    client: text(o["client"]),
    session: text(o["session"]),
  };
}

/** ai.Part */
export interface Part {
  readonly kind: string;
  readonly label: string;
  readonly source: string;
  readonly bytes: number;
  readonly original_bytes: number;
  readonly cut: boolean;
  readonly redacted: number;
  readonly excluded: readonly Exclusion[];
}

export function decodePart(raw: unknown): Part {
  const o = fields(raw);
  return {
    kind: text(o["kind"]),
    label: text(o["label"]),
    source: text(o["source"]),
    bytes: count(o["bytes"]),
    original_bytes: count(o["original_bytes"]),
    cut: flag(o["cut"]),
    redacted: count(o["redacted"]),
    excluded: rows(decodeExclusion)(o["excluded"]),
  };
}

/** ai.Exclusion */
export interface Exclusion {
  readonly path: string;
  readonly reason: string;
}

export function decodeExclusion(raw: unknown): Exclusion {
  const o = fields(raw);
  return {
    path: text(o["path"]),
    reason: text(o["reason"]),
  };
}

/** ai.Target */
export interface Target {
  readonly index: number;
  readonly kind: string;
  readonly id: string;
  readonly label: string;
  readonly done: boolean;
}

export function decodeTarget(raw: unknown): Target {
  const o = fields(raw);
  return {
    index: count(o["index"]),
    kind: text(o["kind"]),
    id: text(o["id"]),
    label: text(o["label"]),
    done: flag(o["done"]),
  };
}

/** aisession.Refusal */
export interface Refusal {
  readonly code: string;
  readonly message: string;
  readonly fix: string;
}

export function decodeRefusal(raw: unknown): Refusal {
  const o = fields(raw);
  return {
    code: text(o["code"]),
    message: text(o["message"]),
    fix: text(o["fix"]),
  };
}

/** ai.Draft */
export interface Draft {
  readonly session: string;
  readonly feature: string;
  readonly state: string;
  readonly code: string;
  readonly candidates: readonly Candidate[];
  readonly issues: readonly Issue[];
  readonly warnings: readonly Issue[];
  readonly answer: string;
  readonly finished: string;
  readonly findings: readonly Finding[];
  readonly summary: string;
  readonly report: string;
  readonly note: string;
}

export function decodeDraft(raw: unknown): Draft {
  const o = fields(raw);
  return {
    session: text(o["session"]),
    feature: text(o["feature"]),
    state: text(o["state"]),
    code: text(o["code"]),
    candidates: rows(decodeCandidate)(o["candidates"]),
    issues: rows(decodeIssue)(o["issues"]),
    warnings: rows(decodeIssue)(o["warnings"]),
    answer: text(o["answer"]),
    finished: text(o["finished"]),
    findings: rows(decodeFinding)(o["findings"]),
    summary: text(o["summary"]),
    report: text(o["report"]),
    note: text(o["note"]),
  };
}

/** ai.Candidate */
export interface Candidate {
  readonly operation: string;
  readonly tool: string;
  readonly input?: unknown;
  readonly cli: readonly string[];
  readonly target?: Target;
  readonly fields: readonly Field[];
  readonly issues: readonly Issue[];
  readonly warnings: readonly Issue[];
}

export function decodeCandidate(raw: unknown): Candidate {
  const o = fields(raw);
  return {
    operation: text(o["operation"]),
    tool: text(o["tool"]),
    input: maybe(anything)(o["input"]),
    cli: list(text)(o["cli"]),
    target: part(decodeTarget)(o["target"]),
    fields: rows(decodeField)(o["fields"]),
    issues: rows(decodeIssue)(o["issues"]),
    warnings: rows(decodeIssue)(o["warnings"]),
  };
}

/** ai.Field */
export interface Field {
  readonly name: string;
  readonly label: string;
  readonly value: string;
}

export function decodeField(raw: unknown): Field {
  const o = fields(raw);
  return {
    name: text(o["name"]),
    label: text(o["label"]),
    value: text(o["value"]),
  };
}

/** ai.Issue */
export interface Issue {
  readonly code: string;
  readonly field: string;
  readonly message: string;
}

export function decodeIssue(raw: unknown): Issue {
  const o = fields(raw);
  return {
    code: text(o["code"]),
    field: text(o["field"]),
    message: text(o["message"]),
  };
}

/** ai.Finding */
export interface Finding {
  readonly target?: Target;
  readonly line: number;
  readonly severity: string;
  readonly title: string;
  readonly detail: string;
}

export function decodeFinding(raw: unknown): Finding {
  const o = fields(raw);
  return {
    target: part(decodeTarget)(o["target"]),
    line: count(o["line"]),
    severity: text(o["severity"]),
    title: text(o["title"]),
    detail: text(o["detail"]),
  };
}

/** aiwork.Route */
export interface Route {
  readonly target: string;
  readonly session: string;
  readonly harness: string;
  readonly ceiling: string;
  readonly reason: string;
}

export function decodeRoute(raw: unknown): Route {
  const o = fields(raw);
  return {
    target: text(o["target"]),
    session: text(o["session"]),
    harness: text(o["harness"]),
    ceiling: text(o["ceiling"]),
    reason: text(o["reason"]),
  };
}

/** webui.AIFeature */
export interface AIFeature {
  readonly id: string;
  readonly label: string;
  readonly harness: string;
  readonly harness_name: string;
  readonly available: boolean;
  readonly code: string;
  readonly fix: string;
}

export function decodeAIFeature(raw: unknown): AIFeature {
  const o = fields(raw);
  return {
    id: text(o["id"]),
    label: text(o["label"]),
    harness: text(o["harness"]),
    harness_name: text(o["harness_name"]),
    available: flag(o["available"]),
    code: text(o["code"]),
    fix: text(o["fix"]),
  };
}

/** webui.AIDelegation */
export interface AIDelegation {
  readonly id: string;
  readonly target: string;
  readonly worktree: string;
  readonly branch: string;
  readonly start: string;
  readonly harness: string;
  readonly harness_name: string;
  readonly state: string;
  readonly code: string;
  readonly started_by: string;
  readonly created_at: string;
  readonly session?: AISession;
  readonly asks: number;
}

export function decodeAIDelegation(raw: unknown): AIDelegation {
  const o = fields(raw);
  return {
    id: text(o["id"]),
    target: text(o["target"]),
    worktree: text(o["worktree"]),
    branch: text(o["branch"]),
    start: text(o["start"]),
    harness: text(o["harness"]),
    harness_name: text(o["harness_name"]),
    state: text(o["state"]),
    code: text(o["code"]),
    started_by: text(o["started_by"]),
    created_at: text(o["created_at"]),
    session: part(decodeAISession)(o["session"]),
    asks: count(o["asks"]),
  };
}

/** webui.AICompare */
export interface AICompare {
  readonly id: string;
  readonly base: string;
  readonly branch: string;
  readonly state: string;
  readonly code: string;
  readonly started_by: string;
  readonly created_at: string;
  readonly ended_at?: string;
  readonly tests: string;
  readonly runs: readonly AICompareRun[];
}

export function decodeAICompare(raw: unknown): AICompare {
  const o = fields(raw);
  return {
    id: text(o["id"]),
    base: text(o["base"]),
    branch: text(o["branch"]),
    state: text(o["state"]),
    code: text(o["code"]),
    started_by: text(o["started_by"]),
    created_at: text(o["created_at"]),
    ended_at: maybe(text)(o["ended_at"]),
    tests: text(o["tests"]),
    runs: rows(decodeAICompareRun)(o["runs"]),
  };
}

/** webui.AICompareRun */
export interface AICompareRun {
  readonly harness: string;
  readonly harness_name: string;
  readonly session: string;
  readonly worktree: string;
  readonly branch: string;
  readonly state: string;
  readonly code: string;
  readonly diff_code: string;
  readonly asks: number;
  readonly unasked: number;
  readonly files: readonly string[];
  readonly files_listed: boolean;
  readonly diffstat: string;
  readonly diff: string;
  readonly cut: boolean;
  readonly test_code: string;
  readonly test_output: string;
}

export function decodeAICompareRun(raw: unknown): AICompareRun {
  const o = fields(raw);
  return {
    harness: text(o["harness"]),
    harness_name: text(o["harness_name"]),
    session: text(o["session"]),
    worktree: text(o["worktree"]),
    branch: text(o["branch"]),
    state: text(o["state"]),
    code: text(o["code"]),
    diff_code: text(o["diff_code"]),
    asks: count(o["asks"]),
    unasked: count(o["unasked"]),
    files: list(text)(o["files"]),
    files_listed: flag(o["files_listed"]),
    diffstat: text(o["diffstat"]),
    diff: text(o["diff"]),
    cut: flag(o["cut"]),
    test_code: text(o["test_code"]),
    test_output: text(o["test_output"]),
  };
}

/** webui.AIHistoryEntry */
export interface AIHistoryEntry {
  readonly session: string;
  readonly kind: string;
  readonly feature: string;
  readonly harness: string;
  readonly harness_name: string;
  readonly branch: string;
  readonly code: string;
  readonly started_by: string;
  readonly created_at: string;
  readonly ended_at?: string;
  readonly prompt: string;
  readonly changed_files: number;
  readonly resumes: string;
  readonly resumed_by: string;
  readonly transcript: boolean;
  readonly resumable: boolean;
}

export function decodeAIHistoryEntry(raw: unknown): AIHistoryEntry {
  const o = fields(raw);
  return {
    session: text(o["session"]),
    kind: text(o["kind"]),
    feature: text(o["feature"]),
    harness: text(o["harness"]),
    harness_name: text(o["harness_name"]),
    branch: text(o["branch"]),
    code: text(o["code"]),
    started_by: text(o["started_by"]),
    created_at: text(o["created_at"]),
    ended_at: maybe(text)(o["ended_at"]),
    prompt: text(o["prompt"]),
    changed_files: count(o["changed_files"]),
    resumes: text(o["resumes"]),
    resumed_by: text(o["resumed_by"]),
    transcript: flag(o["transcript"]),
    resumable: flag(o["resumable"]),
  };
}

/** webui.AIUsageSummary */
export interface AIUsageSummary {
  readonly since: string;
  readonly sessions: number;
  readonly rows: readonly AIUsageRow[];
}

export function decodeAIUsageSummary(raw: unknown): AIUsageSummary {
  const o = fields(raw);
  return {
    since: text(o["since"]),
    sessions: count(o["sessions"]),
    rows: rows(decodeAIUsageRow)(o["rows"]),
  };
}

/** webui.AIUsageRow */
export interface AIUsageRow {
  readonly feature: string;
  readonly harness: string;
  readonly harness_name: string;
  readonly sessions: number;
  readonly failed: number;
  readonly duration_ms: number;
  readonly cost: readonly AICost[];
}

export function decodeAIUsageRow(raw: unknown): AIUsageRow {
  const o = fields(raw);
  return {
    feature: text(o["feature"]),
    harness: text(o["harness"]),
    harness_name: text(o["harness_name"]),
    sessions: count(o["sessions"]),
    failed: count(o["failed"]),
    duration_ms: count(o["duration_ms"]),
    cost: rows(decodeAICost)(o["cost"]),
  };
}

/** webui.AICost */
export interface AICost {
  readonly currency: string;
  readonly amount: number;
  readonly sessions: number;
}

export function decodeAICost(raw: unknown): AICost {
  const o = fields(raw);
  return {
    currency: text(o["currency"]),
    amount: count(o["amount"]),
    sessions: count(o["sessions"]),
  };
}

/** The state type of each projection, by its name on the stream. */
export interface WireStates {
  readonly overview: OverviewState;
  readonly activity: ActivityState;
  readonly approvals: ApprovalsState;
  readonly timeline: TimelineState;
  readonly tabs: TabsState;
  readonly settings: SettingsState;
  readonly plugins: PluginsState;
  readonly harnesses: HarnessesState;
  readonly ai: AIState;
}

/** The decoder of each projection's state. */
export const WIRE_DECODERS: { readonly [K in keyof WireStates]: Decoder<WireStates[K]> } = {
  overview: decodeOverviewState,
  activity: decodeActivityState,
  approvals: decodeApprovalsState,
  timeline: decodeTimelineState,
  tabs: decodeTabsState,
  settings: decodeSettingsState,
  plugins: decodePluginsState,
  harnesses: decodeHarnessesState,
  ai: decodeAIState,
};
