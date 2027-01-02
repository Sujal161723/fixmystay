export default function Loading() {
  return (
    <main className="route-loading" role="status" aria-live="polite" aria-label="Loading page">
      <div className="route-loading-card">
        <span className="route-loading-mark">F</span>
        <span className="route-loading-track"><span /></span>
        <strong>Opening FIXMYSTAY</strong>
        <small>Preparing your workspace…</small>
      </div>
    </main>
  );
}
