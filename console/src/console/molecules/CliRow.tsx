import { IconButton } from '../../sdk/ui/atoms';

/** One command the console ran, as you would type it, with the MCP tool that does the same. */
export function CliRow({ cmd, mcp, by, onCopy }: { cmd: string; mcp?: string; by?: string; onCopy: () => void }) {
  return (
    <div className="cli">
      <span className="pr">$</span>
      <code>{cmd}</code>
      {by && by !== 'console' ? <span className="by">{by}</span> : null}
      {mcp ? <span className="mcp">{mcp}</span> : null}
      <IconButton small icon="copy" label="Copy command" onClick={onCopy} />
    </div>
  );
}
