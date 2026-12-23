import { useEffect, useId, useRef, useState } from "react";

function ChevronsIcon() {
  return (
    <svg className="nav-ic switcher-chev" viewBox="0 0 24 24" aria-hidden="true">
      <path d="m7 15 5 5 5-5" />
      <path d="m7 9 5-5 5 5" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg className="nav-ic switcher-check" viewBox="0 0 24 24" aria-hidden="true">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

export default function ProjectSwitcher({ projects, project, disabled, onSelect }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const optionRefs = useRef([]);
  const listboxId = useId();
  const labelId = useId();
  const selectedIndex = Math.max(0, projects.findIndex((item) => item._id === project._id));

  useEffect(() => {
    if (!open) return;
    optionRefs.current[selectedIndex]?.focus();
    const handleOutside = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    return () => document.removeEventListener("pointerdown", handleOutside);
  }, [open, selectedIndex]);

  function closeAndFocus() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function choose(id) {
    setOpen(false);
    triggerRef.current?.focus();
    onSelect(id);
  }

  function handleTriggerKeyDown(event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  }

  function handleOptionKeyDown(event, index) {
    const count = projects.length;
    if (event.key === "Escape") {
      event.preventDefault();
      closeAndFocus();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      optionRefs.current[(index + 1) % count]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      optionRefs.current[(index - 1 + count) % count]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      optionRefs.current[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      optionRefs.current[count - 1]?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div className="proj-switcher" ref={rootRef}>
      <span className="sr-only" id={labelId}>Website project</span>
      <button
        ref={triggerRef}
        type="button"
        className="proj-switcher-btn"
        aria-labelledby={labelId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        data-project-id={project._id}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="proj-switcher-copy">
          <span className="proj-switcher-name">{project.name}</span>
          <code className="proj-switcher-id">{project._id}</code>
        </span>
        <ChevronsIcon />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          className="proj-switcher-menu"
          aria-labelledby={labelId}
        >
          {projects.map((item, index) => {
            const active = item._id === project._id;
            return (
              <button
                key={item._id}
                ref={(el) => { optionRefs.current[index] = el; }}
                type="button"
                role="option"
                aria-selected={active}
                data-value={item._id}
                className="proj-switcher-opt"
                onClick={() => choose(item._id)}
                onKeyDown={(event) => handleOptionKeyDown(event, index)}
              >
                <span className="proj-switcher-copy">
                  <span className="proj-switcher-name">{item.name}</span>
                  <code className="proj-switcher-id">{item._id}</code>
                </span>
                {active && <CheckIcon />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
