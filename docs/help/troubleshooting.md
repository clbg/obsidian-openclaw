# Troubleshooting

## Connection Issues

### "Connecting..." doesn't complete

The plugin cannot reach the gateway.

**Check:**
1. Gateway URL is correct in **Settings > OpenClaw**
2. Auth token is set
3. Gateway is running and accessible (try opening the URL in a browser — you should get a WebSocket upgrade error, not a timeout)
4. If behind Cloudflare Tunnel, check the tunnel is active

### Connection drops frequently

**Possible causes:**
- Unstable network (especially on mobile)
- Gateway or ws-proxy restarting
- Cloudflare Tunnel timeout

The plugin auto-reconnects up to 10 times with exponential backoff.

## Authentication

### "Authentication failed"

Your auth token is invalid or expired.

**Solution:** Update the token in **Settings > OpenClaw > Auth Token**.

## Message Issues

### "Cannot Send Message"

No active session. Wait for connection to complete or click **New Chat**.

### Response seems stuck

Click the **Stop** button, then try sending again. If the issue persists, click **New Chat** to start a fresh session.

## Debug Mode

For detailed logs:

1. **Settings > OpenClaw > Developer > Debug mode** — enable
2. Open DevTools: `Cmd+Option+I` (macOS) or `Ctrl+Shift+I` (Windows/Linux)
3. Console tab, filter by:
   - `[AcpClient]` — WebSocket connection
   - `[useAgentSession]` — session lifecycle
