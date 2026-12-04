/**
 * SDK part "gateway": how other applications reach the bus, and which events cross to them.
 *
 * Decisions (Ryan, 2026-12-03):
 * - Other apps connect through the local daemon with a token, and, when you turn it on, over the
 *   network with TLS. Network access is off by default.
 * - Small screen events (transient events published in the browser) leave the browser only when a
 *   connected client subscribes to them and the publisher marked them public.
 *
 * EIP: Messaging Gateway (one door for outside apps), Message Filter (the crossing rule),
 * Wire Tap (it watches the bus without changing it). GoF: Proxy (a client sees a filtered bus).
 * In agentflow the daemon owns this door; the browser only decides what it offers.
 */
import { command, createStore, definePart, event, matchesAny, t, type AfEvent, type PartContext } from '../core';

export type Where = 'local' | 'network';
export type Scope = 'events:read' | 'events:publish' | 'commands:run';
export const SCOPES: Array<{ id: Scope; label: string }> = [
  { id: 'events:read', label: 'Read events' },
  { id: 'events:publish', label: 'Publish its own events' },
  { id: 'commands:run', label: 'Run commands' },
];

export interface Token { id: string; name: string; where: Where; scopes: Scope[]; days: number; created: string }
export interface Client { id: string; name: string; where: Where; token: string; patterns: string[]; connected: boolean }
export interface AuditRow { time: string; text: string; who: string }
export interface Crossing { crossed: number; kept: number; to: string[]; why: string }
export interface GatewayState {
  network: { on: boolean; addr: string; tls: 'self-signed' | 'file' };
  tokens: Token[];
  clients: Client[];
  audit: AuditRow[];
  /** Per transient event type: how often it crossed to a client or stayed in the browser. */
  crossing: Record<string, Crossing>;
}

const now = () => new Date().toTimeString().slice(0, 8);
let seq = 4;
const tokenId = (where: Where) => `af_${where === 'network' ? 'net' : 'loc'}_${(++seq).toString(36).padStart(4, '0')}`;

/* events the gateway announces; all stored, so the audit can replay them */
export const networkChanged = event('gateway.network.changed', { on: t.boolean, addr: t.opt(t.string) },
  { title: 'Network access to the bus was turned on or off', example: { on: true, addr: '0.0.0.0:7421' } });
export const tokenCreated = event('gateway.token.created', { id: t.string, name: t.string, where: t.enum('local', 'network'), scopes: t.list(t.string), days: t.number },
  { title: 'A token for an outside app was created', desc: 'Carries the token id, never the secret.', example: { id: 'af_net_0005', name: 'Dashboard', where: 'network', scopes: ['events:read'], days: 30 } });
export const tokenRevoked = event('gateway.token.revoked', { id: t.string, name: t.string },
  { title: 'A token was revoked', example: { id: 'af_net_0004', name: 'Dashboard' } });
export const clientChanged = event('gateway.client.changed', { client: t.string, connected: t.boolean, where: t.enum('local', 'network'), text: t.opt(t.string) },
  { title: 'An outside app connected or disconnected', example: { client: 'VS Code', connected: true, where: 'local' } });
export const subscriptionChanged = event('gateway.subscription.changed', { client: t.string, pattern: t.string, on: t.boolean },
  { title: 'An outside app subscribed to events or stopped', example: { client: 'ci-cost (server)', pattern: 'diagram.selection.changed', on: true } });

/** Parts whose events start in the browser. The daemon's come from the server already. */
const SERVER_SIDE = new Set(['daemon', 'gateway']);

function setup(ctx: PartContext) {
  const { port, sdk } = ctx;
  const store = createStore<GatewayState>({
    network: { on: false, addr: '0.0.0.0:7421', tls: 'self-signed' },
    tokens: [
      { id: 'af_loc_0001', name: 'agentflow CLI', where: 'local', scopes: ['events:read', 'events:publish', 'commands:run'], days: 90, created: 'Nov 30' },
      { id: 'af_loc_0002', name: 'VS Code extension', where: 'local', scopes: ['events:read'], days: 30, created: 'Dec 1' },
      { id: 'af_loc_0003', name: 'ci-cost plugin (server side)', where: 'local', scopes: ['events:read', 'events:publish'], days: 30, created: 'Dec 2' },
      { id: 'af_net_0004', name: 'Team dashboard on build-01', where: 'network', scopes: ['events:read'], days: 7, created: 'Dec 3' },
    ],
    clients: [
      { id: 'cli', name: 'agentflow CLI', where: 'local', token: 'af_loc_0001', patterns: ['draft.**', 'gh.**'], connected: true },
      { id: 'vscode', name: 'VS Code extension', where: 'local', token: 'af_loc_0002', patterns: ['git.**', 'gh.pr.**'], connected: true },
      { id: 'cicost', name: 'ci-cost plugin (server side)', where: 'local', token: 'af_loc_0003', patterns: ['diagram.selection.changed'], connected: true },
      { id: 'dash', name: 'Team dashboard on build-01', where: 'network', token: 'af_net_0004', patterns: ['deploy.**', 'release.**', 'diagram.lens.changed'], connected: false },
    ],
    audit: [
      { time: '09:12:04', text: 'agentflow CLI connected on the local socket', who: 'af_loc_0001' },
      { time: '09:12:09', text: 'VS Code extension connected on the local socket', who: 'af_loc_0002' },
    ],
    crossing: {},
  });
  const s = () => store.get();
  const audit = (text: string, who: string) => store.set((x) => ({ ...x, audit: [{ time: now(), text, who }, ...x.audit].slice(0, 40) }));
  const notify = (text: string) => { if (ctx.has('ui')) port.request('ui.toast', { text }); };
  const tokenOf = (c: Client) => s().tokens.find((k) => k.id === c.token);
  const canRead = (c: Client) => c.connected && !!tokenOf(c)?.scopes.includes('events:read');

  /** The crossing rule for one event, without counting it. Used by the tap and by the page. */
  function decide(type: string): Crossing & { leaves: boolean } {
    const spec = sdk.catalog.event(type);
    const prev = s().crossing[type] || { crossed: 0, kept: 0, to: [], why: '' };
    if (!spec) return { ...prev, leaves: false, to: [], why: 'Not announced, so the bus refuses it.' };
    if (spec.delivery === 'stored') return { ...prev, leaves: true, to: [], why: 'Stored: it is kept in the message store, which is on the daemon.' };
    if (spec.visibility === 'private') return { ...prev, leaves: false, to: [], why: 'Private: only its own part may read it.' };
    const to = s().clients.filter((c) => canRead(c) && matchesAny(c.patterns, type)).map((c) => c.name);
    if (!to.length) return { ...prev, leaves: false, to, why: 'Public, but no connected app subscribes to it.' };
    return { ...prev, leaves: true, to, why: `Public, and ${to.length === 1 ? 'an app subscribes' : `${to.length} apps subscribe`}.` };
  }

  // Wire Tap: count what crosses, never change it
  const untap = sdk.bus.tap((e: AfEvent) => {
    const spec = sdk.catalog.event(e.type);
    if (!spec || spec.delivery !== 'transient' || SERVER_SIDE.has(spec.owner)) return;
    const d = decide(e.type);
    store.set((x) => ({ ...x, crossing: { ...x.crossing, [e.type]: { crossed: d.crossed + (d.leaves ? 1 : 0), kept: d.kept + (d.leaves ? 0 : 1), to: d.to, why: d.why } } }));
  });
  ctx.onStop(untap);

  const setClient = (id: string, patch: Partial<Client>) => store.set((x) => ({ ...x, clients: x.clients.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));

  const api = ctx.commands({
    network: command<{ on: boolean }, boolean>({
      title: 'Turn network access to the bus on or off', desc: 'Off by default. On, apps on other machines can connect with a network token over TLS.', write: true,
      fields: { on: t.boolean }, cli: 'agentflow bus serve --network', mcp: 'agentflow_bus_network',
      line: (i) => (i.on ? 'agentflow bus serve --network --addr 0.0.0.0:7421' : 'agentflow bus serve --local-only'),
      run({ on }) {
        if (s().network.on === on) return true;
        store.set((x) => ({ ...x, network: { ...x.network, on } }));
        port.publish(networkChanged, { on, addr: s().network.addr });
        audit(on ? `Network access turned on at ${s().network.addr}, TLS ${s().network.tls}` : 'Network access turned off', 'you');
        // network apps drop when the door closes, and come back when it opens
        for (const c of s().clients.filter((k) => k.where === 'network' && !!tokenOf(k))) {
          setClient(c.id, { connected: on });
          port.publish(clientChanged, { client: c.name, connected: on, where: 'network' });
          audit(`${c.name} ${on ? 'connected over TLS' : 'disconnected'}`, c.token);
        }
        return true;
      },
    }),
    tokenCreate: command<{ name: string; where: Where; scopes: Scope[]; days: number }, string | null>({
      title: 'Create a token for an outside app', desc: 'The secret is shown once. Events and the audit carry only its id.', write: true,
      fields: { name: t.string, where: t.enum('local', 'network'), scopes: t.list(t.string), days: t.number },
      cli: 'agentflow bus token create', mcp: 'agentflow_bus_token_create',
      line: (i) => `agentflow bus token create --name ${JSON.stringify(i.name)} --${i.where} ${i.scopes.map((x: string) => '--scope ' + x).join(' ')} --expires ${i.days}d`,
      run({ name, where, scopes, days }) {
        const nm = name.trim();
        if (!nm) { notify('Give the token a name, such as the app that uses it.'); return null; }
        if (!scopes.length) { notify('Pick at least one thing the token allows.'); return null; }
        if (where === 'network' && days > 90) { notify('Network tokens expire within 90 days.'); return null; }
        const id = tokenId(where);
        store.set((x) => ({ ...x, tokens: [...x.tokens, { id, name: nm, where, scopes, days, created: 'Today' }] }));
        port.publish(tokenCreated, { id, name: nm, where, scopes, days });
        audit(`Token ${id} created for ${nm}`, 'you');
        return id;
      },
    }),
    tokenRevoke: command<{ id: string }, boolean>({
      title: 'Revoke a token', desc: 'Apps that use it are disconnected at once.', write: true, fields: { id: t.string },
      cli: 'agentflow bus token revoke ID', mcp: 'agentflow_bus_token_revoke', line: (i) => `agentflow bus token revoke ${i.id}`,
      run({ id }) {
        const k = s().tokens.find((x) => x.id === id);
        if (!k) return false;
        for (const c of s().clients.filter((x) => x.token === id && x.connected)) {
          setClient(c.id, { connected: false });
          port.publish(clientChanged, { client: c.name, connected: false, where: c.where, text: 'token revoked' });
        }
        store.set((x) => ({ ...x, tokens: x.tokens.filter((y) => y.id !== id), clients: x.clients.map((c) => (c.token === id ? { ...c, token: '' } : c)) }));
        port.publish(tokenRevoked, { id, name: k.name });
        audit(`Token ${id} revoked; ${k.name} disconnected`, 'you');
        return true;
      },
    }),
    follow: command<{ client: string; pattern: string; on: boolean }, boolean>({
      title: 'Subscribe an outside app to events, or stop', fields: { client: t.string, pattern: t.string, on: t.boolean },
      cli: 'agentflow bus subscribe', mcp: 'agentflow_bus_subscribe',
      line: (i) => `agentflow bus ${i.on ? 'subscribe' : 'unsubscribe'} --client ${i.client} ${i.pattern}`,
      run({ client, pattern, on }) {
        const c = s().clients.find((x) => x.id === client);
        if (!c) return false;
        const has = c.patterns.includes(pattern);
        if (on === has) return true;
        setClient(c.id, { patterns: on ? [...c.patterns, pattern] : c.patterns.filter((p) => p !== pattern) });
        port.publish(subscriptionChanged, { client: c.name, pattern, on });
        audit(`${c.name} ${on ? 'subscribed to' : 'stopped'} ${pattern}`, c.token || 'you');
        return true;
      },
    }),
  });

  return { store, ...api, decide };
}

export type GatewayApi = ReturnType<typeof setup>;

export const gatewayPart = definePart<GatewayApi>({
  id: 'gateway',
  title: 'Gateway',
  version: '0.1.0',
  desc: 'How other apps reach the bus: local socket with a token, or the network over TLS. Decides which screen events leave the browser.',
  events: [networkChanged, tokenCreated, tokenRevoked, clientChanged, subscriptionChanged],
  setup,
});
