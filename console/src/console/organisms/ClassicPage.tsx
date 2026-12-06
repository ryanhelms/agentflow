import { Glyph } from '../../sdk/ui';
import type { ViewItem } from '../part';

/**
 * A screen that has not moved here yet. Nothing is lost meanwhile: the page says so and links to
 * the same screen of the classic console.
 */
export function ClassicPage({ view }: { view: ViewItem }) {
  return (
    <div className="pg">
      <div className="ph"><h1 tabIndex={-1}>{view.name}</h1></div>
      <div className="pb classic-empty" tabIndex={-1}>
        <h2>{view.name} is still in the classic console</h2>
        <p>This screen has not moved to the new console yet. It works as before in the classic console, on the same session.</p>
        <a className="btn btn-primary" data-classic={view.classic} href={'../#' + view.classic}><Glyph name="ext" size={13} />Open {view.name} in the classic console</a>
      </div>
    </div>
  );
}
