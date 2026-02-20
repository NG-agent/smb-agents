# SMB Agents — Business Process AI Platform

Low-code/no-code platform for SMBs to build, deploy, and manage AI agents within BPMN business process workflows.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js, React, Tailwind, React Flow (BPMN editor) |
| Backend | Next.js API routes (→ NestJS later) |
| Database | PostgreSQL + Prisma |
| Auth | SuperTokens (SaaS) / Keycloak (Enterprise) |
| Secrets | OpenBao |
| Queue | Redis Streams |
| Storage | S3/MinIO |

## Getting Started

```bash
npm install
cp .env.example .env   # configure DATABASE_URL
npx prisma migrate dev
npm run dev
```

## Project Structure

```
src/
├── app/                # Next.js App Router
│   ├── api/            # REST API
│   ├── (auth)/         # Auth pages
│   ├── (dashboard)/    # Dashboard layout
│   │   ├── processes/  # Process designer
│   │   ├── agents/     # Agent management
│   │   ├── blocks/     # Building blocks
│   │   └── analytics/  # Dashboards
│   └── chat/           # External agent chat widget
├── components/         # Shared React components
├── lib/                # Prisma, auth, utils
└── types/              # TypeScript types
prisma/
└── schema.prisma
docs/
├── PRD.md              # Product requirements (summary)
└── PRD-full.md         # Full PRD
```

## Roadmap

- **Phase 1 (MVP):** Auth, basic blocks (Email/Webhook/Slack), BPMN designer, simple agent router
- **Phase 2:** Full RBAC, extended integrations, all agent modes, HITL, analytics
- **Phase 3:** Multi-agent, external auth, MCP, process-as-tool
- **Phase 4:** SSO/SAML, self-hosted, white-labeling
