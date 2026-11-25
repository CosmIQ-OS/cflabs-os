# Inbox Module Design (`src/modules/inbox/`)

Owns multi-channel **Conversations**, ordered **Messages**, inbound deduplication, WhatsApp 24-hour window enforcement, and Human Takeover / Hand-Back lifecycle.

## Internal Decomposition
- [domain.ts](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/src/modules/inbox/domain.ts): Pure `ConversationPolicy` (`isWhatsappWindowOpen`, `assertCanSendFreeformReply`, `isIdleHandbackDue`). Zero I/O.
- [index.ts](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/src/modules/inbox/index.ts): Public module facade enforcing `inbox:*` RBAC, `withLabTransaction` RLS isolation, takeover/hand-back audit trails, failed-message retry, and idle auto-resume.

## Hard Refusals
- Never runs LLM inference or evaluates intake questions (owned by `enquiry`).
- Never allows free-form staff replies on expired WhatsApp 24-hour windows without an approved template.
