// The worktree picker: its own small page, served by the daemon on a clone's address. It draws
// with the console's style sheet and takes nothing else from the console.
import { createRoot } from 'react-dom/client';
import { PickerPage } from './console/pages/PickerPage';
import type { PickerPorts } from './console/picker/worktrees';

const ports: PickerPorts = {
  grant: () => { try { return localStorage.getItem('agentflow.browser'); } catch { return null; } },
  fetch: (path, init) => fetch(path, init),
};

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <div className="agentflow-ui af-app" data-theme={document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'}>
      <PickerPage ports={ports} fragment={location.hash} />
    </div>,
  );
}
