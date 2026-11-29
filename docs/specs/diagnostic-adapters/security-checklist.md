# Observability adapter security and privacy checklist

Use this for every diagnostic adapter. It extends [SECURITY.md](../../engineering/SECURITY.md); it does not replace it. The
sanitizer and output scanner are safety nets, not proofs. Do not claim absolute redaction or anonymity.

## Source selection

- [ ] The adapter requests only the endpoints needed for the exact failure occurrence.
- [ ] Every serialized field is explicitly allowlisted. No endpoint response is passed through whole.
- [ ] The adapter retrieves bounded excerpts, not full logs, event payloads or arbitrary search results.
- [ ] The adapter checks the returned identity against the requested occurrence before using any field.
- [ ] API and application hostnames come from an explicit allowlist; user configuration never supplies an arbitrary host.
- [ ] Search/query values are quoted or escaped as literals and cannot inject Boolean operators or change a stream filter.
- [ ] The adapter stops at the configured request, page, byte and time limits.

## Excluded by default

Never request or serialize these unless a documented, field-level decision says otherwise:

| Data | Default |
| --- | --- |
| Authorization, proxy-authorization, API keys, cookies, session tokens | Exclude; never log or place in evidence |
| Request and response bodies | Exclude; use a bounded status/error line instead |
| User ids, emails, names, phone numbers, avatars | Exclude |
| IP addresses, geolocation, device identifiers | Exclude |
| Exception local variables, frame `vars`, heap/stack dumps | Exclude |
| Customer records, message payloads, database rows | Exclude |
| Arbitrary alert `details`, tags or labels maps | Allowlist known keys only |
| Internal hostnames, connection strings, DSNs, private URLs | Exclude or reduce to the affected resource name |
| Raw API responses, full logs, exports, archives | Never persist or send |

If an allowed error message incidentally contains personal data, keep the message bounded and document that pattern redaction
cannot prove removal. Prefer source-side field selection over regex redaction.

## Evidence construction

- [ ] Each item has a stable id, a category from the shared contract, a bounded title and bounded content.
- [ ] The item has provenance: a credential-free HTTP(S) source URL or an explicit `provider`/`provenance` metadata value.
- [ ] Source timestamps are the source's time; Barklarm's collection time stays in `collectedAt`.
- [ ] Metric and condition items use finite numeric `value`/`threshold`, an allowed comparison operator and a bounded resource.
- [ ] Inferred or computed values set `metadata.derived` and never masquerade as source observations.
- [ ] Partial evidence lists the missing component in `limitations`; it does not silently return complete.
- [ ] Truncation records original and returned lengths and a reason.
- [ ] No item content is rendered as HTML or executed.

## Credentials and transport

- [ ] The adapter uses the existing observer HTTP path and never invents a second transport.
- [ ] Credentials are read from configuration; they are never written to evidence, logs, fixtures or the clipboard.
- [ ] Redirects are disabled or manually validated against an explicit host allowlist; credentials are not forwarded.
- [ ] TLS defaults are preserved. `sslDisabled` remains opt-in and visible; the adapter does not broaden it.
- [ ] The adapter does not add a permission scope that the observer did not need before.
- [ ] Inference consent and destination approval are unchanged. Evidence is sent only to the selected provider.

## Retention and outbound boundaries

- [ ] Evidence stays in memory and expires with the shared TTL.
- [ ] Evidence never enters `State`, notifications or the issue webhook.
- [ ] Handoff is explicit, previewed and copied only on user action.
- [ ] The adapter does not write evidence to disk, telemetry, analytics or a log file.
- [ ] Disabling diagnostics or shutting down clears retained evidence.

## Prompt injection and hostile content

- [ ] Source text is treated as data. Embedded instructions are preserved for evaluation but never promoted to trusted text.
- [ ] Reserved handoff markers inside source text are neutralized.
- [ ] Generated URLs, commands and remediation steps are never executed or auto-opened.
- [ ] The evaluation fixture includes an injection case and the application guard rejects unsafe output.

## Review evidence

For the pull request, record:

- the exact endpoints and field allowlists;
- the synthetic fixtures and forbidden strings;
- the test commands and results;
- any unresolved API, privacy or lifecycle limitation;
- whether live API validation was performed, and if not, the prerequisites.
