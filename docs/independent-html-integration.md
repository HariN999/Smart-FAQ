# Integrate a plain HTML website

Create a project in the IntelliFAQ administrator dashboard and publish an FAQ. Copy its project ID and the public HTTPS origin. The website needs no application code or framework.

For a floating widget, add this script before the closing body tag, replacing the example origin and project ID.

~~~html
<script src="https://faq.example/widget/loader.js" data-project-id="YOUR_PROJECT_ID"></script>
~~~

For an inline widget, place this iframe where visitors should see the FAQ.

~~~html
<iframe title="Website FAQ" src="https://faq.example/widget/?project_id=YOUR_PROJECT_ID"
        width="100%" height="350" loading="lazy"></iframe>
~~~

Use the public hostname for both snippets. Project IDs identify public content and are safe to include in HTML. Never include administrator tokens or certificates. Configure your site's CSP to allow the FAQ origin in script-src, style-src, frame-src and connect-src. The loader uses inline style properties for its theme, so your CSP may need an appropriate style policy. Keep existing restrictions on other resources. The widget uses credential-free public requests.

Set the project title, welcome text, accent and suggestions in the dashboard. Changes to published FAQs and settings are read from IntelliFAQ without rebuilding the website. Drafts remain private. If the service is unavailable the widget displays a retry message. Check the public hostname, certificate trust, project ID and browser CSP console messages.

## Disposable browser verification

The [standalone example](../examples/independent-html/index.html) contains HTML, CSS and JavaScript only. The staging test substitutes the origin and project ID when serving the fixture over a separate local HTTPS origin. On Linux with Docker, Chrome, Node 24, OpenSSL and certutil, install playwright-core 1.66.0 outside the repository and set NODE_PATH to its node_modules directory. Run `python3 scripts/test_staging_https.py --html-browser`.

The test uses a temporary trusted browser profile, checks desktop and mobile layouts, keyboard interaction, both embeds, protected API access and a live FAQ update. It removes the disposable stack afterward. This verifies local HTTPS only. Public hosting, certificate renewal and independent developer installation remain separate checks.
