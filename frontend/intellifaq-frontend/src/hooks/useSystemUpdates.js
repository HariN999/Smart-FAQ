import { useCallback, useEffect, useState } from "react";
import {
  checkSystemUpdates,
  dismissSystemUpdate,
  fetchSystemUpdates,
  setUpdatePreferences,
} from "../api/adminApi";

export function useSystemUpdates(token, onAuthError) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    fetchSystemUpdates(token)
      .then((payload) => {
        if (active) {
          setData(payload);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!active || onAuthError(err)) return;
        setError("Could not load update status right now.");
        setLoading(false);
      });
    return () => { active = false; };
  }, [token, onAuthError]);

  const checkNow = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const payload = await checkSystemUpdates(token);
      setData(payload);
      if (payload.status === "offline") setFeedback("Could not reach GitHub Releases. Showing last known status.");
      else if (payload.status === "rate_limited") setFeedback("GitHub rate limit reached. Try again later.");
      else if (payload.status === "error") setFeedback(payload.last_error || "Update check failed.");
      else if (payload.status === "no_stable_release") setFeedback("No official stable release has been published yet.");
      else if (payload.update_available) setFeedback(`Update available: v${payload.available_version}.`);
      else if (payload.status === "up_to_date" && payload.latest_stable) setFeedback("IntelliFAQ is up to date.");
      else setFeedback("Latest stable release information is currently unavailable.");
    } catch (err) {
      if (!onAuthError(err)) setError("Could not check for updates right now.");
    } finally {
      setBusy(false);
    }
  }, [token, busy, onAuthError]);

  const toggleAutoCheck = useCallback(async (enabled) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const payload = await setUpdatePreferences(token, enabled);
      setData(payload);
      setFeedback(enabled ? "Automatic update checks enabled." : "Automatic update checks disabled.");
    } catch (err) {
      if (!onAuthError(err)) setError("Could not save update check preference.");
    } finally {
      setBusy(false);
    }
  }, [token, busy, onAuthError]);

  const dismiss = useCallback(async (version) => {
    if (busy || !version) return;
    setBusy(true);
    setError("");
    try {
      const payload = await dismissSystemUpdate(token, version);
      setData(payload);
    } catch (err) {
      if (!onAuthError(err)) setError("Could not dismiss this update notification.");
    } finally {
      setBusy(false);
    }
  }, [token, busy, onAuthError]);

  return { data, loading, busy, error, feedback, checkNow, toggleAutoCheck, dismiss };
}
