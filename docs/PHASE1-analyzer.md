# Phase 1: Auto Agent Analyzer

## Overview
Connect to a business's WhatsApp (via WA Web), ingest all conversations, and use AI to automatically extract:
1. **Q&A pairs** — common questions customers ask + how the business responds
2. **Business processes** — actions customers can take (book appointment, reserve table, cancel order, etc.)

The business owner then reviews, edits, and approves the generated knowledge base. This becomes the agent's foundation.

## Flow

```
Connect WhatsApp (QR scan)
        │
        ▼
  Fetch all chats & messages
        │
        ▼
  AI Analysis (LLM)
  ├── Extract Q&A pairs
  ├── Identify business processes
  ├── Detect business info (hours, location, services)
  └── Categorize by topic
        │
        ▼
  Review & Edit UI
  ├── Q&A list (edit/delete/add)
  ├── Process list (edit/delete/add)
  └── Business profile (confirm/edit)
        │
        ▼
  Save → Agent Knowledge Base
```

## Technical Approach

### WhatsApp Connection
- `whatsapp-web.js` for WA Web protocol
- QR code displayed in browser for auth
- Session persistence (reconnect without re-scan)
- Fetch last N days of messages across all chats

### AI Analysis Pipeline
- Batch messages by chat/contact
- Send to LLM with extraction prompts
- Structured JSON output (Q&A pairs, processes)
- Confidence scores for each extraction

### Data Model
- `AnalysisSession` — one per WhatsApp scan
- `ExtractedQA` — question + answer + source chat + confidence
- `ExtractedProcess` — name + description + steps + source examples
- `BusinessProfile` — auto-detected business info
