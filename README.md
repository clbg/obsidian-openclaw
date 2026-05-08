# OpenClaw — Obsidian Plugin

Chat with OpenClaw AI agent directly from your vault. Works on mobile (Android/iOS) and desktop.

## Features

- Chat sidebar with streaming markdown responses
- `@[[note]]` mentions to include vault notes as context
- Session history (resume, fork, delete)
- Floating chat window
- Chat export to Markdown
- Auto-reconnect on connection loss

## Install

Manual only (not in Community Plugins):

1. Download `main.js`, `manifest.json`, `styles.css` from Releases
2. Place in `YourVault/.obsidian/plugins/obsidian-openclaw/`
3. Enable in Settings > Community Plugins

## Setup

1. Open **Settings > OpenClaw**
2. Set **Gateway URL** 
3. Set **Auth Token**
4. Click the robot icon in the ribbon or `Cmd/Ctrl+P` > "OpenClaw: Open chat view"

## Requirements

- An [OpenClaw](https://github.com/pencheng/openclaw) Gateway running on a server you control
- The gateway must be accessible via WebSocket (e.g., through a Cloudflare Tunnel or reverse proxy)
- See [SETUP.md](./SETUP.md) for full server-side installation instructions

## Development

```bash
npm install
npm run dev
```

## Credits

Forked from [RAIT-09/obsidian-agent-client](https://github.com/RAIT-09/obsidian-agent-client) (Apache 2.0).

## License

Apache License 2.0
