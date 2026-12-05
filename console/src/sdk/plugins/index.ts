/** @agentflow/sdk-plugins: install and run plugins, each one an SDK part held to its announced contract. */
export { makePluginsPart, partId, pluginDisabled, pluginEnabled, pluginInstalled, pluginRemoved, safeModeChanged } from './part';
export type { Installed, Manifest, PluginKind, PluginsApi, PluginsState } from './part';
