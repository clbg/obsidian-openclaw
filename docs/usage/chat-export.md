# Chat Export

Save conversations as Markdown notes in your vault.

## Export

Click the **export button** in the chat header.

## Settings

Configure in **Settings > OpenClaw > Export**:

| Setting | Description |
|---------|-------------|
| **Export folder** | Where to save (default: `OpenClaw`) |
| **Filename** | Template with `{date}` and `{time}` placeholders |
| **Frontmatter tag** | Tag added to exported notes |
| **Auto-export on new chat** | Export when starting a new chat |
| **Auto-export on close** | Export when closing the view |
| **Open note after export** | Open the exported note automatically |
| **Include images** | Save attached images |

## What Gets Exported

- Full conversation with timestamps
- Attached images
- Tool calls (name, status)
- Agent thinking (as callouts)
- Note mentions in `@[[note]]` format
