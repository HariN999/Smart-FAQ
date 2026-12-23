# React integration

Create a project and publish an FAQ in IntelliFAQ. Use the public HTTPS origin and project ID in your React site. No administrator credentials belong in the browser.

~~~jsx
import { useEffect } from "react";

function FloatingFAQ({ origin, project }) {
  useEffect(() => {
    const script = document.createElement("script");
    script.src = origin + "/widget/loader.js";
    script.dataset.projectId = project;
    document.body.append(script);
    return () => { script.intellifaqUnmount?.(); script.remove(); };
  }, [origin, project]);
  return null;
}

function InlineFAQ({ origin, project }) {
  return <iframe title="Website FAQ" width="100%" height="350"
    src={origin + "/widget/?project_id=" + encodeURIComponent(project)} />;
}
~~~

Mount one floating component per page. Cleanup removes its launcher, iframe and message listener. The loader ignores a script removed before it executes. Use a stable project ID when navigating. Inline iframes work independently.

Allow the public FAQ origin in the site's script-src, style-src, frame-src and connect-src CSP directives. The loader uses inline style properties for theming, which may require an appropriate style policy. Keep administrator APIs private. Public project IDs route requests and are not credentials.

The [independent React fixture](../examples/react-site/index.html) uses React and Vite only. The disposable HTTPS browser workflow builds it using the existing frontend's pinned toolchain, serves it on a separate origin and checks both sites, navigation, remounting, project settings, unpublished answers and inbox isolation. See [HTML integration](independent-html-integration.md) for local certificate and test prerequisites. Run the workflow with the React fixture build directory set in REACT_FIXTURE_DIR. External deployment remains unverified.
