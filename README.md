# IntelliFAQ

**Intelligent FAQs. Your answers. Your data.**

IntelliFAQ is a free, open-source, self-hosted FAQ platform that helps websites answer visitor questions using semantic search and administrator-approved answers.

Install once, connect multiple websites, and manage your FAQs from a single dashboard.

No subscriptions. No mandatory cloud services. No paid AI APIs.

## Features

- **Semantic search** — Understand questions by meaning, not just keywords.
- **Trusted answers** — Return published FAQ answers instead of generating new ones.
- **Multiple projects** — Manage FAQs for multiple websites from one installation.
- **Embeddable widgets** — Add floating or inline FAQ widgets to any website.
- **Unanswered questions** — Discover missing information and improve your knowledge base.
- **Customizable appearance** — Match widgets to your website's branding.
- **Local AI** — Run semantic search locally without external AI services.
- **Self-hosted** — Keep your infrastructure, knowledge, and data under your control.

## How It Works

1. Install IntelliFAQ on your server.
2. Create a project and publish your FAQs.
3. Embed the widget into your website.
4. Visitors ask questions in natural language.
5. IntelliFAQ finds and returns the most relevant approved answer.

Unanswered questions are collected for administrator review, helping you improve your FAQs over time.

## Getting Started

IntelliFAQ is distributed using Docker.

To install and configure your own instance, follow the [installation guide](docs/operations.md).

After installation, open the administrator dashboard, create your first project, and publish your FAQs.

## Integration

IntelliFAQ works with existing websites and applications, including plain HTML, React, and Next.js.

### Floating widget

Add a floating FAQ button to your website:

```html
<script
  async
  src="https://faq.example.org/widget/loader.js?v=2"
  data-project-id="YOUR_PROJECT_ID">
</script>
```

### Inline widget

Embed FAQ search directly into a page:

```html
<iframe
  src="https://faq.example.org/widget/?project_id=YOUR_PROJECT_ID"
  title="Website FAQ"
  width="100%"
  height="340"
  loading="lazy"
  style="border: 0;">
</iframe>
```

Replace the example domain and project ID with your own installation details.

Manage FAQ content and widget appearance from the dashboard without changing your integration code.

## Documentation

- [Installation and operations](docs/operations.md)
- [Developer documentation](website/docs/index.html)
- [Administrator recovery](docs/admin-recovery.md)
- [Backend development](backend/README.md)
- [Frontend development](frontend/intellifaq-frontend/README.md)

Interactive API documentation is available at `/docs` on every running instance.

## Built With

- [FastAPI](https://fastapi.tiangolo.com/) — Backend and REST API
- [React](https://react.dev/) — Administrator dashboard
- [MongoDB](https://www.mongodb.com/) — Data storage
- [Sentence Transformers](https://sbert.net/) — Local semantic search
- [Docker](https://www.docker.com/) — Deployment and distribution

## Contributing

Contributions, bug reports, and suggestions are welcome.

If you encounter an issue or have an idea for improving IntelliFAQ, please [open an issue](https://github.com/HariN999/IntelliFAQ/issues).

## Project Philosophy

IntelliFAQ exists to make intelligent FAQ functionality freely accessible to everyone.

It will always remain free, open-source, and self-hosted. No paid tiers, premium features, or vendor lock-in.

## License

IntelliFAQ is licensed under the [MIT License](LICENSE).
