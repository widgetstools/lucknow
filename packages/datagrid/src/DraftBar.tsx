import type { LiveDraft } from './bridge';
import { Icons } from './icons';

const SHOWN = 2;

/** Changes Copilot or Claude Code sent to this grid: what they are, with Apply and Reject. */
export function DraftBar({ draft }: { draft: LiveDraft }) {
  const more = draft.changes.length - SHOWN;
  return (
    <div className="wt-dg-draft" role="region" aria-label={`Changes from ${draft.from}`}>
      <Icons.wand />
      <p className="wt-dg-draft-text" title={draft.changes.join('\n')}>
        <b>{draft.from}</b> changed this layout: {draft.changes.slice(0, SHOWN).join('; ')}
        {more > 0 && ` and ${more} more`}
      </p>
      <button type="button" className="wt-dg-button" onClick={draft.reject}>
        Reject
      </button>
      <button type="button" className="wt-dg-button is-primary" onClick={draft.apply}>
        Apply
      </button>
    </div>
  );
}
