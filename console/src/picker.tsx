// The worktree picker: its own small page, served by the daemon on a clone's address. It draws
// with the console's style sheet and takes nothing else from the console.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PickerPage } from './console/pages/PickerPage';
import type { PickerPorts } from './console/picker/worktrees';

const ports: PickerPorts = {
  grant: () => { try { return localStorage.getItem('agentflow.browser'); } catch { return null; } },
  fetch: (path, init) => fetch(path, init),
};

/** The theme the reader chose in the console, or the system's while they chose none. It follows a change of the system's. */
function useTheme(): 'light' | 'dark' {
  const read = (): 'light' | 'dark' => {
    let mode: string | null = null;
    try { mode = localStorage.getItem('agentflow.appearance'); } catch { /* browser storage is optional */ }
    if (mode === 'light' || mode === 'dark') return mode;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  };
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = (): void => setTheme(read());
    media.addEventListener('change', follow);
    return () => media.removeEventListener('change', follow);
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  return theme;
}

function Picker() {
  return (
    <div className="agentflow-ui af-app" data-theme={useTheme()}>
      <PickerPage ports={ports} fragment={location.hash} />
    </div>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Picker />);
