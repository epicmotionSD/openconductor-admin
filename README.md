# OpenConductor Admin

🏰 **The Admin Panel for Your Agent Business**

A comprehensive MCP server that unifies management of multi-project development workflows. Integrates with Stripe, Supabase, Vercel, GitHub, and Sentry out of the box.

> Built with OpenConductor - proving the "Bloomberg Terminal for AI Agents" concept.

## Why This Exists

Managing multiple projects, services, and integrations is painful. This MCP server gives you a single conversational interface to:

- **Track Features** - Roadmap, priorities, changelog
- **Monitor Billing** - Stripe MRR, subscriptions, customers
- **Deploy Code** - Vercel deployments with one command
- **Manage Issues** - GitHub issues and PRs across repos
- **Watch Errors** - Sentry error monitoring and resolution

## Quick Start

```bash
# Clone
git clone https://github.com/openconductor/admin.git
cd admin

# Install
npm install

# Configure
cp .env.example .env
# Edit .env with your API keys

# Build
npm run build
```

### Add to Claude Desktop

```json
{
  "mcpServers": {
    "admin": {
      "command": "node",
      "args": ["/path/to/admin/dist/index.js"],
      "env": {
        "STRIPE_SECRET_KEY": "sk_xxx",
        "SUPABASE_URL": "https://xxx.supabase.co",
        "SUPABASE_SERVICE_KEY": "eyJxxx",
        "VERCEL_TOKEN": "xxx",
        "GITHUB_TOKEN": "ghp_xxx",
        "GITHUB_OWNER": "your-username",
        "SENTRY_AUTH_TOKEN": "sntrys_xxx",
        "SENTRY_ORG": "your-org"
      }
    }
  }
}
```

## 30+ Tools Available

| Category | Tools | Integration |
|----------|-------|-------------|
| **Docs** | read, search, list, update | Local filesystem |
| **Features** | add, update, list, get, roadmap, changelog | Local JSON |
| **Status** | empire status, project status, git status | Local + Git |
| **Billing** | MRR, subscriptions, customers, events | Stripe |
| **Backend** | query, stats, functions, invoke | Supabase |
| **DevOps** | deployments, deploy, domains, env | Vercel |
| **Code** | issues, create issue, PRs, commits, stats | GitHub |
| **Safety** | issues, error details, overview, resolve | Sentry |

## Usage Examples

```
"Show me the empire status"
"What's our MRR this month?"
"Deploy the frontend to production"
"List open issues across all repos"
"Add feature: implement webhooks - high priority"
"What errors happened in the SDK today?"
```

## Customization

### Project Paths

Edit `src/constants.ts` or set environment variables:

```bash
PROJECT_CLI_PATH=/path/to/your/cli
PROJECT_CLI_NAME=My CLI
PROJECT_BACKEND_PATH=/path/to/your/backend
PROJECT_SDK_PATH=/path/to/your/sdk
```

### Adding Projects

The server manages 3 projects by default (cli, backend, sdk). Modify `src/constants.ts` to add more.

## Architecture

```
admin/
├── src/
│   ├── index.ts        # MCP server entry
│   ├── config.ts       # Service API configs
│   ├── constants.ts    # Project paths
│   └── tools/
│       ├── docs.ts     # Documentation
│       ├── features.ts # Feature tracking
│       ├── status.ts   # Project status
│       ├── billing.ts  # Stripe
│       ├── backend.ts  # Supabase
│       ├── devops.ts   # Vercel
│       ├── code.ts     # GitHub
│       └── safety.ts   # Sentry
├── data/               # Local JSON storage
└── .env.example        # Environment template
```

## License

MIT

## Credits

Part of the [OpenConductor](https://openconductor.ai) ecosystem.
