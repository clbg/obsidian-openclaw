# Architecture

## Data Flow

```
User input
  → sendPrompt()
    → WebSocket `chat.send`
      → Cloudflare Tunnel
        → ws-proxy (origin strip + auth inject)
          → OpenClaw Gateway
            → LLM

Gateway response:
  ← `agent` events (streaming assistant text, tool calls)
  ← `chat` events (lifecycle: final, error)
    → SessionUpdate listeners
      → React hooks (useAgent)
        → UI render
```

## Connection

Plugin connects directly via WebSocket to `wss://your-gateway.example.com` (configurable). No child process spawn, no ACP protocol, no local CLI. Works on mobile because it's pure WebSocket.

Auth token is sent in the WebSocket handshake. Auto-reconnect with exponential backoff on connection loss. Visibility change handler re-checks connection when app returns from background (mobile).

## Directory Structure

```
src/
├── acp/                        # WebSocket client layer (name kept from fork)
│   ├── acp-client.ts           # WebSocket lifecycle, request/response, reconnect
│   ├── permission-handler.ts   # Permission queue (auto-approve on mobile)
│   └── ...
│
├── services/                   # Business logic (non-React)
│   ├── vault-service.ts        # Vault access, fuzzy search, selection tracking
│   ├── settings-service.ts     # Reactive settings store
│   ├── session-storage.ts      # Session metadata + message file I/O
│   ├── message-state.ts        # Message array transforms (streaming)
│   ├── message-sender.ts       # Prompt preparation + sending
│   ├── chat-exporter.ts        # Markdown export
│   └── view-registry.ts        # Multi-view management
│
├── hooks/                      # React state management
│   ├── useAgent.ts             # Facade: session + messages
│   ├── useAgentSession.ts      # Session lifecycle
│   ├── useAgentMessages.ts     # Message state, RAF-batched streaming
│   ├── useSuggestions.ts       # @mention + command suggestions
│   ├── useSessionHistory.ts    # Session list/load/resume/fork
│   ├── useChatActions.ts       # Business callbacks (send, export, etc.)
│   └── useSettings.ts          # Settings subscription
│
├── ui/                         # React components
│   ├── ChatView.tsx            # Sidebar view
│   ├── FloatingChatView.tsx    # Floating window
│   ├── ChatPanel.tsx           # Orchestrator
│   ├── MessageList.tsx         # Virtualized list
│   ├── MessageBubble.tsx       # Single message render
│   ├── InputArea.tsx           # Input with mentions
│   ├── SettingsTab.ts          # Plugin settings UI
│   └── ...
│
├── types/                      # Type definitions
├── utils/                      # Pure utilities
├── plugin.ts                   # Obsidian plugin lifecycle
└── main.ts                     # Entry point
```

## Key Design Decisions

1. **WebSocket-only**: No process spawn, no Node.js requirement. Enables mobile support.
2. **Single event channel**: All gateway events (messages, errors, lifecycle) flow through `onSessionUpdate` listeners. No special callback paths.
3. **RAF batching**: Streaming token updates are batched per animation frame to avoid excessive re-renders.
4. **Kept hook/service structure from fork**: UI and state management layers are largely intact, only the transport layer (`acp/`) was replaced.

## Delta Handling

The gateway streams `agent` events with `assistant` role containing incremental text. The client accumulates these into the current message via `message-state.ts` transforms. `chat` events are used only for lifecycle signals (session complete, error).
