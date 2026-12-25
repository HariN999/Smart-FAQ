import { useProjectWidgetSettings } from "../hooks/useProjectWidgetSettings";
import { useSystemUpdates } from "../hooks/useSystemUpdates";
import IntegrationExperience from "./IntegrationExperience";
import InboxItem from "./InboxItem";
import ProjectFaqs from "./ProjectFaqs";
import ProjectSwitcher from "./ProjectSwitcher";
import SoftwareUpdatesSection from "./SoftwareUpdatesSection";
import TestFaqSearch from "./TestFaqSearch";
import UpdateBanner from "./UpdateBanner";
import DeleteProjectSection from "./DeleteProjectSection";
import { useReviewOperation, useReviewFocus } from "../hooks/useReviewControls";
import { useCallback, useEffect, useRef, useState } from "react";
import { AdminAuthError, fetchUnansweredQuestions, fetchProjects, createProject, fetchFaqs } from "../api/adminApi";
import { PROJECT_NAME_MAX, lengthError } from "../api/inputLimits";

import { ProjectEditsContext, useProjectEdits } from "../hooks/useProjectEdits";

import { serviceUrl } from "../api/serviceUrl.js";

const sections = ["Overview", "FAQs", "Test Your FAQs", "Unanswered questions", "Integration", "Settings"];

function NavIcon({ name }) {
  if (name === "Overview") {
    return <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>;
  }
  if (name === "FAQs") {
    return <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></svg>;
  }
  if (name === "Test Your FAQs") {
    return <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><line x1="20" y1="20" x2="16.2" y2="16.2" /></svg>;
  }
  if (name === "Unanswered questions") {
    return <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /></svg>;
  }
  if (name === "Integration") {
    return <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></svg>;
  }
  return <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>;
}

function LogoutIcon() {
  return <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></svg>;
}

function MenuIcon() {
  return <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>;
}

function useCompactViewport() {
  const [compact, setCompact] = useState(() => {
    try {
      return Boolean(window.matchMedia("(max-width: 980px)").matches);
    } catch {
      return false;
    }
  });
  useEffect(() => {
    let media;
    try {
      media = window.matchMedia("(max-width: 980px)");
    } catch {
      return undefined;
    }
    const update = (event) => setCompact(event.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return compact;
}

export default function AdminPanel({ brand, themeControl, token, onLogout, sessionWarning = "" }) {
  const [section, setSection] = useState("Overview");
  const [listAttempt, setListAttempt] = useState(0);
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState("");
  const [name, setName] = useState("");
  const [listStatus, setListStatus] = useState("loading");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCreator, setShowCreator] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const projectHeading = useRef(null);
  const creatorButton = useRef(null);
  const creatorInput = useRef(null);
  const focusProject = useRef(false);
  const unsaved = useRef(new Set());
  const registerEdit = useCallback(id => {
    unsaved.current.add(id);
    const entries = unsaved.current;
    return () => entries.delete(id);
  }, []);

  function confirmLeaveProject(signingOut = false) {
    return (unsaved.current.size === 0 && (!signingOut || !name.trim())) || window.confirm(
      "You have unfinished edits. Leaving this project or signing out can discard unsaved changes. Requests already sent may still complete. Continue?"
    );
  }

  useEffect(() => {
    if (showCreator) creatorInput.current?.focus();
  }, [showCreator]);

  useEffect(() => {
    if (focusProject.current) {
      focusProject.current = false;
      projectHeading.current?.focus();
    }
  }, [projectId]);

  const handleAuthError = useCallback((err) => {
    if (err instanceof AdminAuthError) {
      onLogout(err.message);
      return true;
    }
    return false;
  }, [onLogout]);

  const systemUpdates = useSystemUpdates(token, handleAuthError);

  useEffect(() => {
    let active = true;
    fetchProjects(token).then((items) => {
      if (!active) return;
      setProjects(items);
      setListStatus("ready");
      setProjectId((items.find((p) => p._id === "default") ?? items[0])?._id ?? "");
    }).catch((err) => {
      if (!active || handleAuthError(err)) return;
      setListStatus("error");
    });
    return () => { active = false; };
  }, [token, handleAuthError, listAttempt]);

  async function handleCreate(event) {
    event.preventDefault();
    if (listStatus !== "ready" || creating || !name.trim() || projectNameError || !confirmLeaveProject()) return;
    setCreating(true);
    setError("");
    try {
      const project = await createProject(token, name.trim());
      setProjects((items) => [...items, project]);
      focusProject.current = true;
      setProjectId(project._id);
      setSection("Overview");
      setShowCreator(false);
      setDrawerOpen(false);
      setName("");
      setNotice("");
    } catch (err) {
      if (handleAuthError(err)) return;
      setError("Could not create the project. Please try again.");
    } finally {
      setCreating(false);
    }
  }

  function handleProjectDeleted(deleted) {
    setProjects((items) => {
      const remaining = items.filter((item) => item._id !== deleted._id);
      const next = (remaining.find((item) => item._id === "default") ?? remaining[0])?._id ?? "";
      setProjectId(next);
      return remaining;
    });
    setSection("Overview");
    setDrawerOpen(false);
    setNotice(`Deleted project “${deleted.name}” and its associated FAQs, embeddings, and unanswered questions.`);
  }

  const project = projects.find(item => item._id === projectId);
  const firstProject = listStatus === "ready" && !projects.length;
  const projectNameError = name.trim() ? lengthError(name, PROJECT_NAME_MAX, "Project name") : "";
  const createForm = (
    <form className="project-create-form" id="project-create-form" onSubmit={handleCreate}>
      <label>New project name
        <input ref={creatorInput} className="input" value={name} required readOnly={creating}
          aria-invalid={projectNameError ? "true" : undefined}
          aria-describedby={projectNameError ? "project-name-limit-error" : undefined}
          onChange={(event) => setName(event.target.value)} />
      </label>
      {projectNameError && <p id="project-name-limit-error" role="alert">{projectNameError}</p>}
      <div className="project-create-actions">
        <button className="button" type="submit" disabled={creating || !name.trim() || Boolean(projectNameError)}>
          {creating ? "Creating…" : "Create project"}
        </button>
        {!firstProject && <button type="button" className="button faq-secondary" disabled={creating}
          onClick={() => {
            setShowCreator(false);
            setName("");
            setError("");
            creatorButton.current?.focus();
          }}>Cancel</button>}
      </div>
      {creating && <p role="status">Creating project…</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  );

  const logoutButton = (
    <button type="button" className="button faq-secondary logout-btn" onClick={() => {
      if (confirmLeaveProject(true)) onLogout();
    }}>
      <LogoutIcon />
      <span>Logout</span>
    </button>
  );

  if (!project) {
    return (
      <div className="adm-auth-shell">
        <header className="adm-auth-topbar">
          {brand}
          <div className="dashboard-topbar-actions">
            {themeControl}
            {logoutButton}
          </div>
        </header>
        <main className="adm-auth-main adm-onboarding-main">
          {sessionWarning && (
            <p className="session-warning" role="status">{sessionWarning}</p>
          )}
          {notice && (
            <p className="project-notice" role="status">{notice}</p>
          )}
          {listStatus !== "ready" && (
            <section className="card workspace-state" aria-label="Website projects">
              <h2>Website projects</h2>
              {listStatus === "loading" ? <p role="status">Loading projects…</p> : <>
                <p role="alert">Could not load projects. Retry before creating or managing a website project.</p>
                <button className="button faq-secondary" type="button" onClick={() => {
                  setListStatus("loading");
                  setListAttempt(value => value + 1);
                }}>Retry loading projects</button>
              </>}
            </section>
          )}
          {firstProject && (
            <section className="card first-project" aria-labelledby="first-project-heading">
              <div className="onboarding-form-col">
                <p className="onboarding-eyebrow">Welcome</p>
                <h2 id="first-project-heading">Create your first website project</h2>
                <p>Keep each website’s FAQs, unanswered questions, and widget settings isolated in its own project.</p>
                {createForm}
              </div>
              <div className="onboarding-guide">
                <h3>From project to published answers</h3>
                <ol>
                  <li><strong>Create a project.</strong> Give your website a recognizable name.</li>
                  <li><strong>Write a draft FAQ.</strong> Add a question and its answer.</li>
                  <li><strong>Publish the answer.</strong> Only published FAQs are available to visitors.</li>
                  <li><strong>Integrate the widget.</strong> Copy the code to your website.</li>
                </ol>
              </div>
            </section>
          )}
        </main>
      </div>
    );
  }

  return (
    <ProjectEditsContext.Provider value={registerEdit}>
      <ProjectWorkspace
        key={projectId}
        brand={brand}
        themeControl={themeControl}
        logoutButton={logoutButton}
        sessionWarning={sessionWarning}
        projects={projects}
        project={project}
        projectId={projectId}
        projectHeading={projectHeading}
        creatorButton={creatorButton}
        showCreator={showCreator}
        setShowCreator={setShowCreator}
        drawerOpen={drawerOpen}
        setDrawerOpen={setDrawerOpen}
        creating={creating}
        createForm={createForm}
        onSelectProject={(next) => {
          if (next !== projectId && confirmLeaveProject()) setProjectId(next);
        }}
        section={section}
        setSection={setSection}
        notice={notice}
        onDismissNotice={() => setNotice("")}
        onProjectDeleted={handleProjectDeleted}
        token={token}
        onAuthError={handleAuthError}
        systemUpdates={systemUpdates}
      />
    </ProjectEditsContext.Provider>
  );
}

function useProjectList(fetchItems, token, projectId, onAuthError) {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("loading");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    fetchItems(token, projectId).then(rows => {
      if (active) {
        setItems(rows);
        setStatus("ready");
      }
    }).catch(error => {
      if (active && !onAuthError(error)) setStatus("error");
    });
    return () => { active = false; };
  }, [fetchItems, token, projectId, onAuthError, revision]);

  function reload() {
    setStatus("loading");
    setRevision(value => value + 1);
  }
  return { items, setItems, status, reload };
}

function OverviewCounts({ faqs, inbox, openSection, openFloatingScript }) {
  const failed = faqs.status === "error" || inbox.status === "error";
  const loading = faqs.status === "loading" || inbox.status === "loading";
  const total = faqs.items.length;
  const published = faqs.items.filter(faq => faq.published !== false).length;
  const unresolved = inbox.items.length;
  const primary = !published ? "faqs" : unresolved ? "inbox" : "integration";
  const title = !total ? "Write your first FAQ" : !published ? "Publish an answer" :
    unresolved ? "Review unanswered questions" : "Integrate your FAQ";
  const guidance = !total ? "Open Manage FAQs to write your first question and answer. It will be saved as a draft." :
    !published ? "Your drafts are saved. Open Manage FAQs to review an answer and publish it for visitors." :
    unresolved ? "Published answers are available to visitors. Review unanswered questions to identify gaps in this project's FAQs." :
    published === 1 ? "Your widget can answer a published FAQ. Get the integration code to add it to your website." :
    "Published answers are available to visitors. Get the integration code to add the widget to your website.";
  const actions = [
    { key: "faqs", label: "Manage FAQs", run: () => openSection("FAQs") },
    { key: "inbox", label: "Review unanswered questions", run: () => openSection("Unanswered questions") },
    { key: "integration", label: "Get integration code", run: openFloatingScript },
  ];
  const orderedActions = [actions.find(action => action.key === primary), ...actions.filter(action => action.key !== primary)];

  return <>
    {failed ? <div className="counts-feedback" role="alert">
      <p>Could not load project counts. Retry to see the current project’s totals.</p>
      <button type="button" className="button faq-secondary" onClick={() => {
        if (faqs.status === "error") faqs.reload();
        if (inbox.status === "error") inbox.reload();
      }}>Retry counts</button>
    </div> : loading ? <p className="counts-feedback" role="status">Loading project counts…</p> : <>
      <dl className="overview-counts">
        <div><dt>Total FAQs</dt><dd>{total}</dd></div>
        <div className="metric-published"><dt>Published FAQs</dt><dd>{published}</dd></div>
        <div><dt>Draft FAQs</dt><dd>{total - published}</dd></div>
        <div><dt>Unresolved question groups</dt><dd>{unresolved}</dd></div>
      </dl>
      <div className="overview-next">
        <h3>{title}</h3>
        <p>{guidance}</p>
        <div className="overview-actions" aria-label="Project shortcuts">
          {orderedActions.map(action => <button key={action.key}
            className={`button${primary === action.key ? "" : " faq-secondary"}`}
            onClick={action.run}>{action.label}</button>)}
        </div>
      </div>
    </>}
  </>;
}

function ProjectWorkspace({
  brand,
  themeControl,
  logoutButton,
  sessionWarning,
  projects,
  project,
  projectId,
  projectHeading,
  creatorButton,
  showCreator,
  setShowCreator,
  drawerOpen,
  setDrawerOpen,
  creating,
  createForm,
  onSelectProject,
  section,
  setSection,
  notice,
  onDismissNotice,
  onProjectDeleted,
  token,
  onAuthError,
  systemUpdates,
}) {
  const [embedMode, setEmbedMode] = useState("floating");
  const compact = useCompactViewport();
  const activeDrawer = compact && drawerOpen;
  const heading = useRef(null);
  const menuButton = useRef(null);
  const closeButton = useRef(null);
  const focusNext = useRef(false);
  const returnFocusToMenu = useRef(false);

  useEffect(() => {
    if (activeDrawer) {
      closeButton.current?.focus();
      const onKeyDown = (event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          returnFocusToMenu.current = true;
          setDrawerOpen(false);
        }
      };
      document.addEventListener("keydown", onKeyDown);
      return () => document.removeEventListener("keydown", onKeyDown);
    }
    if (returnFocusToMenu.current) {
      returnFocusToMenu.current = false;
      menuButton.current?.focus();
    }
    return undefined;
  }, [activeDrawer, setDrawerOpen]);

  function closeDrawer() {
    returnFocusToMenu.current = true;
    setDrawerOpen(false);
  }

  function openSection(next) {
    if (compact) setDrawerOpen(false);
    if (next === section) heading.current?.focus();
    else {
      focusNext.current = true;
      setSection(next);
    }
  }
  useEffect(() => {
    if (focusNext.current) {
      focusNext.current = false;
      heading.current?.focus();
    }
  }, [section]);
  function openFloatingScript() {
    setEmbedMode("floating");
    openSection("Integration");
  }
  const faqs = useProjectList(fetchFaqs, token, projectId, onAuthError);
  const inbox = useProjectList(fetchUnansweredQuestions, token, projectId, onAuthError);
  const widgetSettings = useProjectWidgetSettings(projectId, token, onAuthError);
  const operation = useReviewOperation();
  useProjectEdits(operation.current !== null);
  const inboxCount = inbox.status === "ready" ? inbox.items.length : 0;
  const hideDrawer = compact && !activeDrawer;

  return (
    <div className="adm-shell">
      {activeDrawer && (
        <div className="drawer-backdrop" aria-hidden="true" onClick={closeDrawer} />
      )}
      <aside
        id="admin-sidebar-drawer"
        className={`adm-sidebar${activeDrawer ? " is-open" : ""}`}
        aria-label={compact ? "Navigation drawer" : "Workspace navigation"}
        aria-hidden={hideDrawer || undefined}
        inert={hideDrawer || undefined}
      >
        <div className="adm-sidebar-brand">
          {brand}
          {compact && (
            <button ref={closeButton} type="button" className="button faq-secondary drawer-close-btn"
              aria-label="Close navigation menu" onClick={closeDrawer}>Close</button>
          )}
        </div>

        <section className="project-context" aria-label="Current project">
          <h2 className="sr-only" ref={projectHeading} tabIndex={-1}>{project.name}</h2>
          <ProjectSwitcher
            projects={projects}
            project={project}
            disabled={creating}
            onSelect={(next) => {
              if (compact) setDrawerOpen(false);
              onSelectProject(next);
            }}
          />
          <button ref={creatorButton} type="button" className="button faq-secondary project-new-btn"
            aria-expanded={showCreator} aria-controls="project-create-form" disabled={creating}
            onClick={() => setShowCreator(value => !value)}>New project</button>
          <div className="project-create-panel" hidden={!showCreator}>{createForm}</div>
        </section>

        <nav className="section-nav" aria-label="Project sections" inert={creating || undefined}>
          {sections.map(item => (
            <button key={item} type="button" aria-current={section === item ? "page" : undefined}
              aria-controls="project-section-content" onClick={() => openSection(item)}>
              <NavIcon name={item} />
              <span className="section-nav-label">{item}</span>
              {item === "Unanswered questions" && inboxCount > 0 && (
                <span className="nav-count" aria-hidden="true">{inboxCount}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="adm-sidebar-foot">
          {systemUpdates.data?.installed?.display_version && (
            <p
              className="adm-version"
              title={
                systemUpdates.data.installed.is_prerelease
                  ? "Prerelease / release candidate"
                  : systemUpdates.data.installed.is_development
                    ? "Development build"
                    : "Official release"
              }
            >
              {systemUpdates.data.installed.display_version}
              {systemUpdates.data.installed.is_prerelease
                ? " · pre"
                : systemUpdates.data.installed.is_development
                  ? " · dev"
                  : ""}
            </p>
          )}
          {logoutButton}
        </div>
      </aside>

      <div className="adm-main" inert={creating || activeDrawer || undefined}>
        <header className="adm-topbar">
          <div className="adm-topbar-left">
            <button
              ref={menuButton}
              type="button"
              className="button faq-secondary drawer-btn"
              aria-label="Open navigation menu"
              aria-controls="admin-sidebar-drawer"
              aria-expanded={activeDrawer}
              onClick={() => setDrawerOpen(true)}
            >
              <MenuIcon />
              <span>Menu</span>
            </button>
            <div className="adm-topbar-title">
              <span className="adm-topbar-project" aria-hidden="true">{project.name}</span>
              <span className="adm-topbar-sep" aria-hidden="true">/</span>
              <h2 className="section-heading" id="section-heading" tabIndex={-1} ref={heading}>{section}</h2>
            </div>
          </div>
          <div className="dashboard-topbar-actions">
            {themeControl}
          </div>
        </header>

        <main className="adm-stage" id="project-section-content" aria-labelledby="section-heading">
          {sessionWarning && (
            <p className="session-warning" role="status">{sessionWarning}</p>
          )}
          <UpdateBanner updates={systemUpdates} onOpenSettings={() => openSection("Settings")} />
          {notice && (
            <div className="project-notice" role="status">
              <span>{notice}</span>
              <button type="button" className="button faq-secondary project-notice-dismiss" onClick={onDismissNotice}>Dismiss</button>
            </div>
          )}
          {section === "Overview" && <section aria-label="Project overview">
            <OverviewCounts faqs={faqs} inbox={inbox} openSection={openSection} openFloatingScript={openFloatingScript} />
          </section>}
          <div hidden={section !== "FAQs"}>
            <ProjectFaqs openFloatingScript={openFloatingScript} operation={operation} list={faqs} token={token} projectId={projectId} onAuthError={onAuthError} />
          </div>
          {section === "Test Your FAQs" && (
            <TestFaqSearch
              token={token}
              projectId={projectId}
              project={project}
              projects={projects}
              onSelectProject={onSelectProject}
              disabled={creating}
              onAuthError={onAuthError}
            />
          )}
          <div hidden={section !== "Unanswered questions"}>
            <QuestionInbox compact={compact} operation={operation} list={inbox} onDraftCreated={faqs.reload} token={token} projectId={projectId} onAuthError={onAuthError} />
          </div>
          {section === "Integration" && (
            <IntegrationExperience
              project={project}
              projectId={projectId}
              publicOrigin={project.public_widget_origin || serviceUrl}
              mode={embedMode}
              setMode={setEmbedMode}
              widgetSettings={widgetSettings}
            />
          )}
          {section === "Settings" && (
            <div className="settings-page">
              <section className="settings-identity" aria-label="Project details">
                <h3>Project identity</h3>
                <dl className="settings-meta">
                  <div><dt>Project name</dt><dd>{project.name}</dd></div>
                  <div><dt>Stable project ID</dt><dd><code>{projectId}</code></dd></div>
                </dl>
              </section>
              <section className="settings-integration-link" aria-label="Widget appearance and embedding">
                <div>
                  <h3>Widget appearance &amp; embed code</h3>
                  <p>Customize this project’s title, accent color, welcome message, and suggested questions, preview both modes, and copy embed snippets in Integration.</p>
                </div>
                <button type="button" className="button faq-secondary" onClick={() => openSection("Integration")}>
                  Open Integration
                </button>
              </section>
              <SoftwareUpdatesSection updates={systemUpdates} />
              <DeleteProjectSection
                key={project._id}
                project={project}
                token={token}
                onAuthError={onAuthError}
                onDeleted={onProjectDeleted}
                disabled={creating}
              />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function QuestionInbox({ compact, token, projectId, onAuthError, onDraftCreated, list, operation }) {
  const { items: questions, setItems: setQuestions, status, reload: refresh } = list;
  const [feedback, setFeedback] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [mobileDetail, setMobileDetail] = useState(false);
  const dirty = useRef(new Set());
  const { scope, move } = useReviewFocus();
  const registerDirty = useCallback((id, value) => {
    if (value) dirty.current.add(id);
    else dirty.current.delete(id);
  }, []);

  const selected = questions.find((item) => item.id === selectedId) ?? questions[0] ?? null;
  const activeId = selected?.id ?? null;

  function selectQuestion(nextId) {
    if (nextId === activeId && (!compact || mobileDetail)) return;
    if (operation.current !== null) return;
    if (dirty.current.size && !window.confirm("Switch question groups and discard unfinished review inputs? Pending drafts saved by the service can be resumed.")) return;
    setSelectedId(nextId);
    setMobileDetail(true);
    setFeedback("");
  }

  function handleMasterKeyDown(event, index) {
    if (event.key === "ArrowDown" && index < questions.length - 1) {
      event.preventDefault();
      selectQuestion(questions[index + 1].id);
    } else if (event.key === "ArrowUp" && index > 0) {
      event.preventDefault();
      selectQuestion(questions[index - 1].id);
    }
  }

  return (
    <section ref={scope} className="review-workspace" aria-label="Unanswered questions">
      <div className="review-list-header">
        <div>
          <h3 tabIndex={-1} data-inbox-heading>Question groups</h3>
          <p>Review questions that did not match a published FAQ. Create a draft, link an existing FAQ, or dismiss the group.</p>
        </div>
        <button className="button faq-secondary" disabled={status === "loading" || operation.current !== null} onClick={event => {
          if (dirty.current.size && !window.confirm("Refresh the inbox and discard unfinished review inputs? Pending drafts saved by the service can be resumed.")) return;
          move("[data-inbox-heading]", event.currentTarget);
          setFeedback("");
          setMobileDetail(false);
          refresh();
        }}>Refresh</button>
      </div>
      <p className="review-feedback" role="status">{feedback}</p>
      {status === "loading" && <p role="status">Loading questions…</p>}
      {status === "error" && <p role="alert">Could not load unanswered questions. Try Refresh.</p>}
      {status === "ready" && (questions.length ? (
        <div className={`inbox-split${compact && mobileDetail ? " is-detail-open" : ""}`}>
          <div className="inbox-master" role="region" aria-label="Question group list">
            <ul className="inbox-master-list">
              {questions.map((item, index) => {
                const isSelected = item.id === activeId;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="inbox-master-row"
                      aria-current={isSelected ? "true" : undefined}
                      data-inbox-select={item.id}
                      onClick={() => selectQuestion(item.id)}
                      onKeyDown={(event) => handleMasterKeyDown(event, index)}
                    >
                      <span className="inbox-master-q">{item.question}</span>
                      <span className="inbox-master-meta">
                        <span>{item.count}× asked</span>
                        {item.pending_draft && <span className="inbox-master-pending">Pending draft</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="inbox-detail" role="region" aria-label="Selected question group">
            {compact && (
              <button
                type="button"
                className="button faq-secondary inbox-back-btn"
                disabled={operation.current !== null}
                onClick={() => {
                  if (dirty.current.size && !window.confirm("Return to the list and discard unfinished review inputs? Pending drafts saved by the service can be resumed.")) return;
                  setMobileDetail(false);
                }}
              >← Back to question groups</button>
            )}
            {selected && (
              <ul className="inbox-detail-list">
                <InboxItem
                  key={selected.id}
                  item={selected}
                  token={token}
                  projectId={projectId}
                  operation={operation}
                  registerDirty={registerDirty}
                  onAuthError={onAuthError}
                  onReviewed={(action, origin) => {
                    move("[data-inbox-heading]", origin);
                    setQuestions((items) => {
                      const remaining = items.filter((row) => row.id !== selected.id);
                      setSelectedId(remaining[0]?.id ?? null);
                      return remaining;
                    });
                    setMobileDetail(false);
                    setFeedback({ draft: "Draft saved. Publish it in FAQs when ready.", link: "Question group linked to the FAQ.", dismiss: "Question group dismissed." }[action]);
                    if (action === "draft") onDraftCreated();
                  }}
                />
              </ul>
            )}
          </div>
        </div>
      ) : <div className="empty-state review-empty">
        <h3>No unanswered questions</h3>
        <p>No unanswered questions for this project yet. New unmatched visitor questions will appear here.</p>
      </div>)}
    </section>
  );
}
