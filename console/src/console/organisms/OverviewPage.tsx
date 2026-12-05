/** The repository overview: the checkout, what needs attention, approvals, activity, the timeline and provider roles. */
export function OverviewPage() {
  return (
    <div className="pg">
      <div className="ph"><h1 id="overview-title" tabIndex={-1}>Overview</h1></div>
      <div className="pb ov" id="page-overview" />
    </div>
  );
}
