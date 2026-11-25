# Enquiry Module Design (`src/modules/enquiry/`)

Orchestrates grounded 24/7 customer enquiry handling, deterministic Pricing Firewall refusal, ungrounded escalation, and progressive Lead capture.

## Internal Decomposition
- [domain.ts](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/src/modules/enquiry/domain.ts): Pure policies (`detectPriceIntent`, `containsPricingLeak`, `detectHumanRequest`, `evaluateIntakeProgress`). Zero DB/network/LLM imports.
- [llm-client.ts](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/src/modules/enquiry/llm-client.ts): Narrow `LlmClient` port with `@ai-sdk/google` Gemini adapter (`GEMINI_API_KEY`) and deterministic fallback client for tests/offline demos.
- [index.ts](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/src/modules/enquiry/index.ts): `handleInboundEnquiry()` orchestrator composing `crm`, `inbox`, `catalog`, `leads`, and `LlmClient`.

## Hard Refusals
- Never calls the LLM when `Conversation.owner !== 'ai'`.
- Never reads pricing/margin tables or sends currency/discount figures to Contacts.
