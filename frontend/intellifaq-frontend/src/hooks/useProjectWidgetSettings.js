import { useCallback, useEffect, useState } from "react";
import { useProjectEdits } from "./useProjectEdits";
import { fetchWidgetSettings, saveWidgetSettings } from "../api/adminApi";

export function toEditableSettings(settings) {
  return {
    title: settings.title,
    welcome: settings.welcome,
    accent: settings.accent,
    suggestions: settings.suggestions.join("\n"),
  };
}

export function toWidgetPayload(form) {
  return {
    ...form,
    title: form.title.trim(),
    welcome: form.welcome.trim(),
    suggestions: form.suggestions
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean),
  };
}

export function useProjectWidgetSettings(projectId, token, onAuthError) {
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(null);
  const [feedback, setFeedback] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const dirty = Boolean(form && saved && JSON.stringify(form) !== JSON.stringify(saved));
  useProjectEdits(Boolean(saving || dirty));

  useEffect(() => {
    let active = true;
    fetchWidgetSettings(projectId)
      .then((data) => {
        if (!active) return;
        const initial = toEditableSettings(data);
        setForm(initial);
        setSaved(initial);
        setLoadError(false);
      })
      .catch(() => {
        if (!active) return;
        setLoadError(true);
        setFeedback("Could not load widget settings.");
      });
    return () => {
      active = false;
    };
  }, [projectId, attempt]);

  const change = useCallback((key, value) => {
    setForm((current) => (current ? { ...current, [key]: value } : current));
    setFeedback("");
  }, []);

  const reset = useCallback(() => {
    if (!saved) return;
    setForm(saved);
    setFeedback("Restored saved settings.");
  }, [saved]);

  const retry = useCallback(() => {
    setLoadError(false);
    setFeedback("");
    setAttempt((value) => value + 1);
  }, []);

  const save = useCallback(
    async (event) => {
      event?.preventDefault();
      if (!form || saving) return;
      const values = toWidgetPayload(form);
      if (values.suggestions.length > 5 || values.suggestions.some((item) => item.length > 200)) {
        setFeedback("Use up to five questions, each 200 characters or fewer.");
        return;
      }
      setSaving(true);
      try {
        const persisted = toEditableSettings(await saveWidgetSettings(token, projectId, values));
        setSaved(persisted);
        setForm(persisted);
        setFeedback("Saved. Widgets will use these settings when reloaded.");
      } catch (error) {
        if (!onAuthError(error)) {
          setFeedback("Could not save settings. Your changes are still here.");
        }
      } finally {
        setSaving(false);
      }
    },
    [form, saving, token, projectId, onAuthError],
  );

  return { form, saved, dirty, saving, loadError, feedback, change, save, reset, retry };
}
