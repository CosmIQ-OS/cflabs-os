# Marketing Module Design (`src/modules/marketing/`)

Owns Lab-scoped WhatsApp/Email **Templates**, consent-enforced **Audience** resolution, idempotent **Campaign** broadcasting, delivery/engagement tracking, and failed-recipient retry.

## Internal Decomposition
- [domain.ts](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/src/modules/marketing/domain.ts): Pure `evaluateAudienceConsent` (Consent Supremacy), `assertTemplateReadyForLaunch`, and `renderTemplate`. Zero I/O.
- [index.ts](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/src/modules/marketing/index.ts): Public module facade enforcing `marketing:*` RBAC, `withLabTransaction` RLS, pre-send preview counts, idempotent `launchCampaign`, `retryFailedCampaignRecipient`, and Brevo delivery/unsubscribe event handling.

## Hard Refusals
- Never dispatches to Contacts with `opted_out` or `unknown` consent.
- Never launches WhatsApp broadcasts using unapproved templates.
- Never duplicates a broadcast when called twice with the same `idempotencyKey`.
