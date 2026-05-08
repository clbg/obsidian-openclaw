# Note Mentions

Reference your Obsidian notes directly in conversations.

## Manual Mentions

Type `@` followed by a note name to get suggestions:

```
@[[My Note]]
```

When you send the message, the plugin reads the note content and includes it as context for the AI.

## Auto-Mention Active Note

When enabled, the plugin automatically includes the currently active note in your message. Enable in **Settings > OpenClaw > Mentions > Auto-mention active note**.

Auto-mention passes the note's file path. A badge appears above the input field showing the current note.

- Click **x** on the badge to skip auto-mention for one message
- Select text in your note to include only that selection as context

## Length Limits

| Setting | Default | Description |
|---------|---------|-------------|
| **Max note length** | 10,000 chars | Maximum per mentioned note |
| **Max selection length** | 10,000 chars | Maximum for text selection |

Content exceeding the limit is truncated.
