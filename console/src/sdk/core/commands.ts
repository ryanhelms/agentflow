/**
 * Command tables. A part writes each of its commands once, and gets from that one definition:
 * the handler on the bus, the catalog entry, the CLI and MCP names that do the same thing (parity),
 * and a typed function to call it with (GoF: Command; EIP: Command Message).
 */
import type { CommandCall, Port } from './bus';
import type { CommandSpec, FieldSpec } from './catalog';

export interface CommandDef<I = any, O = any> {
  /** Catalog name after the part's prefix. Default: the key in the table. */
  name?: string;
  title: string;
  desc?: string;
  write?: boolean;
  cli?: string;
  mcp?: string;
  fields?: Record<string, FieldSpec>;
  line?: (input: I) => string | null | undefined;
  run(input: I, call: CommandCall): O;
}

export type CommandTable = Record<string, CommandDef>;

/** Keeps one command's input and output types together: `command<{ name: string }, Outcome>({ … })`. */
export const command = <I = void, O = void>(def: CommandDef<I, O>): CommandDef<I, O> => def;

export type ApiOf<T extends CommandTable> = {
  [K in keyof T]: T[K] extends CommandDef<infer I, infer O> ? (undefined extends I ? (input?: I) => O : (input: I) => O) : never;
};

export function commandName(prefix: string, key: string, def: CommandDef): string {
  return `${prefix}.${def.name || key}`;
}

export function commandSpecs(prefix: string, table: CommandTable): CommandSpec[] {
  return Object.entries(table).map(([key, d]) => ({
    name: commandName(prefix, key, d), title: d.title, desc: d.desc, write: d.write, cli: d.cli, mcp: d.mcp, fields: d.fields, line: d.line,
  }));
}

/** Register every handler and return callers that go through the bus, so taps and policy see each call. */
export function bindCommands<T extends CommandTable>(port: Port, prefix: string, table: T): ApiOf<T> {
  const api: Record<string, unknown> = {};
  for (const key of Object.keys(table)) {
    const name = commandName(prefix, key, table[key]);
    port.handle(name, table[key].run);
    api[key] = (input: unknown) => port.request(name, input);
  }
  return api as ApiOf<T>;
}
