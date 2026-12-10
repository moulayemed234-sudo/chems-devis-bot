# Chems Elwatan devis bot (WhatsApp)

The manager sends the devis details on WhatsApp; the bot answers with the devis PDF on the company template.

- `api/webhook.js` – WhatsApp Cloud API webhook (GET verify, POST messages)
- `lib/parse.js` – Claude API turns the message into devis data
- `lib/devis.js` – draws the PDF on `assets/template.pdf` (pdf-lib)
- `lib/store.js` – last devis per sender, numbering, dedupe (Vercel Blob)

Environment variables: WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, VERIFY_TOKEN, APP_SECRET, ANTHROPIC_API_KEY,
ALLOWED_NUMBERS (comma separated, with country code), START_NUMBER, BLOB_READ_WRITE_TOKEN (added by the Blob store),
optional CLAUDE_MODEL, GRAPH_VERSION.
