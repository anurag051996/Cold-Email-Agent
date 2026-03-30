# Cold Email Agent ✉️

A browser-based cold email agent built with React that runs inside [Claude.ai](https://claude.ai). It lets you upload your contacts spreadsheet and resume, then automatically sends personalized cold emails to hundreds of HR contacts — no coding required.

## Features

- 🔒 **No hardcoded data** — you provide your own name, email, resume, and contacts at runtime
- 📋 **Upload contacts** from `.xlsx` or `.csv` (Name, Email, Title, Company columns)
- 📎 **Auto-attaches your resume** as a PDF with every email
- ✍️ **Personalized emails** — each email uses the recipient's name and company
- 🔍 **Search & filter** contacts by name, company, title, or email
- 📦 **Batch sending** with configurable batch size and delay
- ⏹ **Stop/resume** control mid-send
- 📋 **Activity log** with real-time status for every email
- 🔌 **Gmail connection test** button before bulk sending

## How to Use

### Prerequisites
1. A [Claude.ai](https://claude.ai) account (free or paid)
2. Gmail connected via **Settings → Connectors → Gmail**

### Steps
1. Open Claude.ai and start a new conversation
2. Upload the `email_agent.jsx` file or paste its contents into a message
3. Claude will render the agent as an interactive app
4. Fill in the **Setup Screen**:
   - Your name, email, phone, LinkedIn
   - The role you're applying for
   - A 2–3 sentence introduction about yourself
   - Upload your resume (PDF)
   - Upload your contacts spreadsheet (.xlsx or .csv)
5. Click **Continue to Email Agent**
6. Click **🔌 Test Gmail Connection** to verify Gmail is connected
7. Select your contacts and hit **🚀 Send Emails**

## Contacts Spreadsheet Format

Your spreadsheet should have these columns (order doesn't matter, names are flexible):

| Name | Email | Title | Company |
|------|-------|-------|---------|
| John Smith | john@company.com | Head of HR | Acme Corp |

## Email Template

Each email is auto-personalized with:
- Recipient's first name
- Company name (in two places)
- Your introduction paragraph
- Your full contact details
- Your resume attached

## Tech Stack

- **React** (JSX, hooks)
- **Claude.ai Artifacts** — runs the UI in-browser
- **Anthropic Messages API** — sends each email via AI
- **Gmail MCP** (`https://gmail.mcp.claude.com/mcp`) — Gmail connector
- **SheetJS** — parses `.xlsx` files client-side

## Configuration

All settings are entered in the Setup Screen — nothing is hardcoded. You can adjust:
- **Batch size**: how many emails per batch (default: 10)
- **Delay**: seconds between each email (default: 3s, recommended min: 3s to avoid spam filters)

## Tips

- Start with a small test batch of 5 contacts to verify emails look correct in your Sent folder
- Use 3–5 second delays to avoid triggering Gmail's spam detection
- You can stop and resume sending at any time using the ⏹ button
- Filter by company/region before selecting if you want to target specific industries

## License

MIT — free to use and modify.
