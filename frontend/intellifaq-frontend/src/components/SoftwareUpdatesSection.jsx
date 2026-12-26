function formatTimestamp(iso) {
  if (!iso) return "Never";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Unknown";
  return parsed.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function describeStatus(data, loading, busy) {
  if (loading) return { label: "Loading", tone: "is-neutral", detail: "Loading update status…" };
  if (busy) return { label: "Checking…", tone: "is-neutral", detail: "Contacting GitHub Releases…" };
  if (!data) return { label: "Unavailable", tone: "is-neutral", detail: "Update status could not be loaded." };

  if (data.update_available && data.latest_stable) {
    const ver = data.latest_stable.display_version;
    if (data.classification === "security") {
      const secVer = data.important_release?.display_version || ver;
      return {
        label: "Security update",
        tone: "is-security",
        detail: secVer !== ver
          ? `Security release ${secVer} is included in newer releases up to ${ver}. Updating is recommended.`
          : `Security release ${secVer} is available. Updating is recommended.`,
      };
    }
    if (data.classification === "important") {
      const impVer = data.important_release?.display_version || ver;
      return {
        label: "Important update",
        tone: "is-warning",
        detail: impVer !== ver
          ? `Important release ${impVer} is included in newer releases up to ${ver}. Updating is recommended.`
          : `Important release ${impVer} is available. Updating is recommended.`,
      };
    }
    if (data.classification === "major") {
      return {
        label: "Major update",
        tone: "is-warning",
        detail: `${ver} is available. Review compatibility and migration instructions before updating.`,
      };
    }
    if (data.classification === "minor") {
      return {
        label: "Update available",
        tone: "is-info",
        detail: `${ver} is available. Updating is optional.`,
      };
    }
    return {
      label: "Patch available",
      tone: "is-neutral",
      detail: `Routine patch ${ver} is available. Updating is optional.`,
    };
  }

  if (data.status === "no_stable_release") {
    return {
      label: "No stable release",
      tone: "is-neutral",
      detail: data.installed?.is_prerelease
        ? "No official stable release has been published yet. You are running a release candidate."
        : "No official stable release has been published yet.",
    };
  }
  if (data.status === "up_to_date") {
    if (!data.latest_stable) {
      return {
        label: "Status unknown",
        tone: "is-neutral",
        detail: "Latest stable release information is unavailable. Try checking for updates later.",
      };
    }
    return {
      label: "Up to date",
      tone: "is-published",
      detail: data.installed?.is_prerelease
        ? "You are running a release candidate. No newer stable release was found."
        : data.installed?.is_development
          ? "No newer stable release was found."
          : "You are running the latest stable release.",
    };
  }
  if (data.status === "offline") {
    return {
      label: "Offline",
      tone: "is-warning",
      detail: data.last_error || "Could not reach GitHub Releases. IntelliFAQ continues working offline.",
    };
  }
  if (data.status === "rate_limited") {
    return {
      label: "Rate limited",
      tone: "is-warning",
      detail: data.last_error || "GitHub rate limit reached. Try checking again later.",
    };
  }
  if (data.status === "error") {
    return {
      label: "Check failed",
      tone: "is-warning",
      detail: data.last_error || "Could not verify the latest release right now.",
    };
  }
  if (!data.auto_check_enabled || data.status === "disabled") {
    return {
      label: "Checks disabled",
      tone: "is-neutral",
      detail: "Automatic update checks are off. Use Check for updates anytime to check manually.",
    };
  }
  return {
    label: "Not checked",
    tone: "is-neutral",
    detail: "No successful release check has completed yet.",
  };
}

export default function SoftwareUpdatesSection({ updates }) {
  const { data, loading, busy, error, feedback, checkNow, toggleAutoCheck } = updates;
  const statusInfo = describeStatus(data, loading, busy);
  const installed = data?.installed;
  const latest = data?.latest_stable;
  const releaseUrl = data?.important_release?.release_url || latest?.release_url;
  const instructionsUrl = data?.update_instructions_url;
  const lastSuccessText = data?.last_success_at
    ? `${formatTimestamp(data.last_success_at)}${data.stale ? " (cached — last refresh failed)" : data.from_cache ? " (cached)" : ""}`
    : "Never";

  return (
    <section className="settings-identity settings-updates" aria-label="Software updates">
      <div className="settings-updates-head">
        <h3>Software updates</h3>
        <span className={`publication-badge ${statusInfo.tone}`}>{statusInfo.label}</span>
      </div>

      <p className="settings-updates-detail">{statusInfo.detail}</p>

      <dl className="settings-meta">
        <div>
          <dt>Installed version</dt>
          <dd className="settings-version-cell">
            <code>{installed?.display_version || "Unknown"}</code>
            {installed?.is_prerelease ? (
              <span className="publication-badge is-warning">Release candidate</span>
            ) : installed?.is_development && (
              <span className="publication-badge is-draft">Development build</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Latest stable release</dt>
          <dd>
            {latest
              ? <code>{latest.display_version}</code>
              : data?.status === "no_stable_release"
                ? "None published"
                : "Unknown"}
          </dd>
        </div>
        <div>
          <dt>Last successful check</dt>
          <dd>{lastSuccessText}</dd>
        </div>
      </dl>

      <label className="settings-check-toggle">
        <input
          type="checkbox"
          checked={data ? Boolean(data.auto_check_enabled) : true}
          disabled={loading || busy || !data}
          onChange={(event) => toggleAutoCheck(event.target.checked)}
        />
        <span>Automatically check for stable releases every {data?.check_interval_hours || 24} hours</span>
      </label>

      <p className="settings-privacy-note">
        Update checks query public GitHub Releases only. No FAQ content, credentials, project IDs, installation IDs, or usage metrics are sent. GitHub receives ordinary network metadata (such as your server’s IP address) when a check runs. All updates remain manual.
      </p>

      <div className="settings-updates-actions">
        <button
          type="button"
          className="button faq-secondary"
          disabled={loading || busy}
          onClick={checkNow}
        >
          {busy ? "Checking…" : "Check for updates"}
        </button>
        {releaseUrl && (
          <a className="settings-update-link" href={releaseUrl} target="_blank" rel="noopener noreferrer">
            Release notes
          </a>
        )}
        {instructionsUrl && (
          <a className="settings-update-link" href={instructionsUrl} target="_blank" rel="noopener noreferrer">
            Update instructions
          </a>
        )}
      </div>

      {feedback && <p className="settings-updates-feedback" role="status">{feedback}</p>}
      {error && <p className="settings-updates-error" role="alert">{error}</p>}
    </section>
  );
}
