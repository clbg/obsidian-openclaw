# FAQ

## General

### What is OpenClaw?

OpenClaw is an Obsidian plugin that connects to an OpenClaw Gateway via WebSocket, providing an AI chat interface inside your vault. It works on desktop and mobile.

### Does this work on mobile?

Yes. OpenClaw works on Android and iOS because it uses pure WebSocket — no local process required.

### Is my data sent externally?

Yes. Messages are sent to the OpenClaw Gateway, which forwards them to an LLM. The gateway URL is configurable.

## Note Mentions

### How do I reference notes?

Type `@` in the input field. A dropdown shows matching notes. Select one to insert `@[[Note Name]]`. The note content is included in your message.

### Can I limit how much content is sent?

Yes. Configure **Max note length** in **Settings > OpenClaw > Mentions** (default: 10,000 chars).

### What is auto-mention?

When enabled, the currently open note is automatically included as context. Enable in **Settings > OpenClaw > Mentions > Auto-mention active note**.

## Connection

### What if the connection drops?

The plugin auto-reconnects with exponential backoff (up to 10 attempts). On mobile, it also reconnects when the app returns to foreground.

### How do I change the gateway?

**Settings > OpenClaw > Gateway URL**. Enter your gateway's WSS URL (e.g., `wss://claw.yourdomain.com`).

## Sessions

### Are sessions saved automatically?

Yes. Messages are saved locally in `sessions/*.json` within the plugin data folder.

### Can I resume a previous session?

Yes. Click the clock icon in the chat header to open session history. Select Restore to continue.

## Export

### Where are exports saved?

By default in an `OpenClaw` folder in your vault. Configurable in **Settings > OpenClaw > Export**.
