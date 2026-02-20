# SMB Agents

AI agent management platform for small & medium businesses. Create, configure, and deploy AI agents with plug-and-play skills like customer service, restaurant table booking, haircut appointments, and more.

## Tech Stack

- **Next.js 16** (App Router)
- **TypeScript**
- **PostgreSQL** + Prisma ORM
- **Tailwind CSS**

## Getting Started

```bash
# Install dependencies
npm install

# Set up your database URL in .env
# DATABASE_URL="postgresql://user:pass@localhost:5432/smb_agents"

# Run migrations
npx prisma migrate dev

# Start dev server
npm run dev
```

## Project Structure

```
src/
├── app/           # Next.js App Router pages & API routes
│   ├── api/       # REST API endpoints
│   ├── dashboard/ # Business dashboard
│   └── agents/    # Agent management UI
├── components/    # Reusable React components
├── lib/           # Utilities (Prisma client, helpers)
└── types/         # TypeScript types
prisma/
└── schema.prisma  # Database schema
```

## Data Model

- **Business** → SMB customer account
- **User** → Team members within a business
- **Agent** → AI agent instance
- **SkillTemplate** → Reusable skill blueprints (customer service, bookings, etc.)
- **AgentSkill** → Skill assigned to an agent with custom config
- **Channel** → Communication channel (WhatsApp, webchat, Telegram)
- **Conversation / Message** → Chat history & logs
