export default function UpdateBanner({ updates, onOpenSettings }) {
  const { data, busy, dismiss } = updates;
  if (!data || !data.show_banner || !data.available_version) return null;

  const { classification, latest_stable: latest, important_release: important, available_version: available, update_instructions_url: instructionsUrl } = data;
  if (!["minor", "major", "important", "security"].includes(classification)) return null;

  const isSecurity = classification === "security";
  const isImportant = classification === "important";
  const isMajor = classification === "major";

  const tone = isSecurity ? "is-security" : (isImportant || isMajor) ? "is-warning" : "is-info";
  const latestLabel = latest?.display_version || `v${available}`;
  const importantLabel = important?.display_version || latestLabel;

  let heading = `Update available: ${latestLabel}`;
  let summary = "A newer stable release of IntelliFAQ is available.";
  if (isSecurity) {
    heading = `Security update available: ${importantLabel}`;
    summary = important && important.version !== available
      ? `Includes a security fix. Latest stable release is ${latestLabel}. Updating is recommended.`
      : "This release includes a security fix. Updating is recommended.";
  } else if (isImportant) {
    heading = `Important update available: ${importantLabel}`;
    summary = important && important.version !== available
      ? `Includes an important fix. Latest stable release is ${latestLabel}. Updating is recommended.`
      : "This release includes an important update. Updating is recommended.";
  } else if (isMajor) {
    heading = `Major update available: ${latestLabel}`;
    summary = "Review compatibility and migration instructions before updating.";
  }

  const releaseUrl = (isSecurity || isImportant) ? (important?.release_url || latest?.release_url) : latest?.release_url;

  return (
    <aside className={`update-banner ${tone}`} role="status" aria-live="polite" aria-label="Software update notification">
      <div className="update-banner-copy">
        <strong>{heading}</strong>
        <span>{summary}</span>
      </div>
      <div className="update-banner-actions">
        {releaseUrl && (
          <a href={releaseUrl} target="_blank" rel="noopener noreferrer">Release notes</a>
        )}
        {instructionsUrl && (
          <a href={instructionsUrl} target="_blank" rel="noopener noreferrer">Update instructions</a>
        )}
        <button type="button" className="button faq-secondary update-banner-btn" onClick={onOpenSettings}>
          Settings
        </button>
        <button
          type="button"
          className="button faq-secondary update-banner-btn"
          disabled={busy}
          onClick={() => dismiss(available)}
        >
          Dismiss
        </button>
      </div>
    </aside>
  );
}
