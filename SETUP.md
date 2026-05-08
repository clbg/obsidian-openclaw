# Server Setup Guide

This plugin connects to an OpenClaw Gateway over WebSocket. You need a running gateway before using the plugin.

## What you need

- A VPS or server (any Linux box with Node.js 18+)
- A domain name (for TLS/WSS access)

## 1. Install OpenClaw

```bash
npm install -g openclaw
openclaw onboard
```

The `onboard` command walks you through initial configuration and generates an auth token.

## 2. Configure auth token

After onboarding, note the generated auth token. You will enter this in the plugin settings.

To generate additional tokens:

```bash
openclaw token create --name "my-phone"
```

## 3. Set up external access

The plugin connects via `wss://` (secure WebSocket). You need to expose the gateway externally with TLS.

### Option A: Cloudflare Tunnel (recommended)

```bash
cloudflared tunnel --url http://localhost:3100
```

Or configure a persistent tunnel via `cloudflared` config pointing to your gateway port.

### Option B: Reverse proxy (nginx/caddy)

Point your domain to the server with a standard TLS reverse proxy forwarding WebSocket traffic to the gateway port (default: 3100).

## 4. If you get WebSocket origin errors

Some reverse proxy configurations block cross-origin WebSocket connections. Use the built-in ws-proxy:

```bash
openclaw ws-proxy --port 3100 --target 3001
```

This adds proper CORS headers for mobile/browser WebSocket clients.

## 5. Configure the plugin

In Obsidian:

1. Go to **Settings > OpenClaw**
2. Set **Gateway URL** to your WSS endpoint (e.g., `wss://claw.yourdomain.com`)
3. Set **Gateway Token** to the auth token from step 2
4. Open a chat view and send a test message

## Troubleshooting

- **Connection timeout**: Verify the gateway is running (`openclaw status`) and the URL is reachable
- **Auth failed**: Regenerate a token with `openclaw token create`
- **WebSocket closed immediately**: Check your reverse proxy supports WebSocket upgrades (look for `Upgrade: websocket` header forwarding)
