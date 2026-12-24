# Staging hosting options

No infrastructure has been purchased or provisioned. Estimates are for a small controlled staging installation, not a production capacity commitment.

| Option | Estimated monthly base | Tradeoff |
| --- | --- | --- |
| Existing Linux AMD64 machine | No additional hosting fee | Electricity and network costs vary. Keep access private. Local testing cannot validate public DNS or certificate renewal. |
| DigitalOcean Basic | $24 for 2 shared vCPU, 4 GiB RAM, 80 GiB SSD | Simple VM. $48 for 4 vCPU, 8 GiB, 160 GiB SSD gives more headroom. |
| Amazon Lightsail Linux with public IPv4 | $24 for 2 vCPU, 4 GB RAM, 80 GB SSD | $44 for 2 vCPU, 8 GB, 160 GB SSD. Check regional availability and transfer limits. |

Prices are published base USD rates checked December 18, 2026. Taxes, domain registration, backups, excess transfer and other services can add cost. Verify current regional pricing before approval. Sources are [DigitalOcean pricing](https://www.digitalocean.com/pricing/droplets) and [Lightsail bundles](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-bundles.html).

## Proposed architecture

Use one Linux AMD64 VM with at least 2 vCPU, 4 GiB RAM and 40 GiB SSD for a small staging trial. Prefer 8 GiB for additional model, database and operating system headroom. These are initial estimates. The [measured benchmark](retrieval-performance.md) and [Phase 7 closeout](history/phase-7-closeout.md) do not establish sustained capacity. Shared CPU contention and concurrent model inference can affect latency. Validate memory and load on the target host.

For an approved external environment, configure a real domain with DNS pointing to the proxy and obtain publicly trusted TLS certificates. Restrict inbound access at the firewall. Expose only the HTTPS proxy to intended clients and HTTP only if needed for certificate validation or redirects. Protect the administrator hostname with mTLS or a private VPN and retain JWT login. Keep MongoDB and application ports private. Use separate staging credentials, encrypted backups, restricted SSH access and current host patches. The local Caddy configuration uses internal certificates and loopback bindings and is not a public deployment configuration.

Allow independent website origins to load public widgets over HTTPS. Keep administrator CORS restricted to explicitly trusted origins when needed. Process-local request limits are not shared across replicas. Do not scale workers or expose a service publicly without evaluating aggregate limits and abuse controls.

Approval is required for the provider, budget and billing owner, region, domain and DNS changes, public exposure and access policy, backup location and retention, credential ownership, and target load testing. No hosted database or additional service is required for the initial trial.
