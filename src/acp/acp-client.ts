import type {
	InitializeResult,
	SessionConfigOption,
	SessionUpdate,
	ListSessionsResult,
	SessionResult,
} from "../types/session";
import type { PromptContent } from "../types/chat";
import { PermissionManager } from "./permission-handler";
import { getLogger, Logger } from "../utils/logger";
import type AgentClientPlugin from "../plugin";

/**
 * Runtime configuration for connecting to OpenClaw Gateway.
 * Converted from BaseAgentSettings by toAgentConfig() in settings-service.
 */
export interface AgentConfig {
	id: string;
	displayName: string;
	command: string;
	args: string[];
	env?: Record<string, string>;
	workingDirectory: string;
}

/**
 * Result of polling terminal output.
 */
export interface TerminalOutputResult {
	output: string;
	truncated: boolean;
	exitStatus: {
		exitCode: number | null;
		signal: string | null;
	} | null;
}

// ============================================================================
// Internal types for OpenClaw Gateway protocol
// ============================================================================

interface GatewayMessage {
	type: "req" | "res" | "event";
	id?: string;
	method?: string;
	event?: string;
	params?: Record<string, unknown>;
	ok?: boolean;
	payload?: Record<string, unknown>;
	error?: { code: number; message: string };
}

type PendingRequest = {
	resolve: (payload: Record<string, unknown>) => void;
	reject: (error: Error) => void;
	timer: ReturnType<typeof setTimeout>;
};

// ============================================================================
// UUID helper
// ============================================================================

function generateUUID(): string {
	if (typeof crypto !== "undefined" && crypto.randomUUID) {
		return crypto.randomUUID();
	}
	// Fallback for older Android WebViews
	return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
		/[xy]/g,
		(c) => {
			const r = (Math.random() * 16) | 0;
			const v = c === "x" ? r : (r & 0x3) | 0x8;
			return v.toString(16);
		},
	);
}

// ============================================================================
// Constants
// ============================================================================

const DEFAULT_GATEWAY_URL = "";
const REQUEST_TIMEOUT_MS = 60_000;
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30_000;
const RECONNECT_MAX_ATTEMPTS = 10;

/**
 * ACP client for agent communication over WebSocket to OpenClaw Gateway.
 *
 * Maintains the same public interface as the original child_process-based
 * implementation, so hooks/UI layers remain unchanged.
 */
export class AcpClient {
	// Connection state
	private ws: WebSocket | null = null;
	private isInitializedFlag = false;
	private currentAgentId: string | null = null;
	private currentSessionId: string | null = null;
	private currentConfig: AgentConfig | null = null;
	private instanceId: string = generateUUID();

	// Pending request/response tracking
	private pendingRequests = new Map<string, PendingRequest>();

	// Reconnection state
	private reconnectAttempts = 0;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private intentionalClose = false;

	// Current run tracking (for abort)
	private currentRunId: string | null = null;

	// Session update listeners
	private sessionUpdateListeners = new Set<
		(update: SessionUpdate) => void
	>();

	// Prompt completion tracking
	private promptResolve: (() => void) | null = null;
	private promptReject: ((err: Error) => void) | null = null;
	private promptSessionUpdateCount = 0;

	// Permission manager
	private permissionManager: PermissionManager;

	// Visibility handling
	private visibilityHandler: (() => void) | null = null;

	private logger: Logger;

	constructor(private plugin: AgentClientPlugin) {
		this.logger = getLogger();

		this.permissionManager = new PermissionManager(
			{
				onSessionUpdate: (update) => this.emitSessionUpdate(update),
			},
			false,
		);

		// Set up visibility change handler for mobile background/foreground
		this.visibilityHandler = () => {
			if (document.visibilityState === "visible" && this.isInitializedFlag) {
				// Coming back to foreground — check if WS is still alive
				if (
					!this.ws ||
					this.ws.readyState === WebSocket.CLOSED ||
					this.ws.readyState === WebSocket.CLOSING
				) {
					this.logger.log(
						"[AcpClient] App foregrounded, WebSocket dead — reconnecting",
					);
					this.attemptReconnect();
				}
			}
		};
		document.addEventListener("visibilitychange", this.visibilityHandler);
	}

	// ========================================================================
	// Public Interface (same as original)
	// ========================================================================

	/**
	 * Initialize connection to OpenClaw Gateway via WebSocket.
	 */
	async initialize(config: AgentConfig): Promise<InitializeResult> {
		this.logger.log(
			"[AcpClient] Starting initialization with config:",
			config,
		);

		// Clean up existing connection
		if (this.ws) {
			this.intentionalClose = true;
			this.ws.close();
			this.ws = null;
		}

		this.currentConfig = config;
		this.instanceId = generateUUID();

		// Update auto-allow permissions from plugin settings
		this.permissionManager.setAutoAllow(
			this.plugin.settings.autoAllowPermissions,
		);

		// Get gateway URL and token from agent env config
		const gatewayUrl =
			config.env?.["OPENCLAW_GATEWAY_URL"] || DEFAULT_GATEWAY_URL;
		const authToken = config.env?.["OPENCLAW_AUTH_TOKEN"] || "";

		if (!gatewayUrl) {
			throw new Error(
				"Gateway URL not configured. Set it in Settings > OpenClaw > Gateway URL.",
			);
		}

		if (!authToken) {
			throw new Error(
				"Gateway token not configured. Set it in Settings > OpenClaw > Gateway Token.",
			);
		}

		this.logger.log(`[AcpClient] Connecting to gateway: ${gatewayUrl}`);

		// Establish WebSocket connection
		await this.connectWebSocket(gatewayUrl);

		// Wait for connect.challenge event, then send connect request
		const connectPayload = await this.performHandshake(authToken);

		this.logger.log("[AcpClient] Handshake complete:", connectPayload);

		this.isInitializedFlag = true;
		this.currentAgentId = config.id;
		this.reconnectAttempts = 0;

		// Fetch slash commands from gateway and emit to UI
		this.fetchAndEmitCommands();

		// Return a synthetic InitializeResult matching the interface
		return {
			protocolVersion: 3,
			authMethods: [],
			promptCapabilities: {
				image: true,
				audio: false,
				embeddedContext: true,
			},
			agentCapabilities: {
				loadSession: true,
				sessionCapabilities: {
					resume: {},
					list: {},
				},
				promptCapabilities: {
					image: true,
					audio: false,
					embeddedContext: true,
				},
			},
			agentInfo: {
				name: "openclaw-gateway",
				title: "OpenClaw Gateway",
				version: "1.0.0",
			},
		};
	}

	/**
	 * Create a new chat session.
	 */
	async newSession(_workingDirectory: string): Promise<SessionResult> {
		this.requireConnection();

		const sessionKey = `session-${generateUUID()}`;

		this.logger.log(`[AcpClient] Creating new session: ${sessionKey}`);

		await this.sendRequest("sessions.create", {
			key: sessionKey,
			agentId: "main",
		});

		this.currentSessionId = sessionKey;

		return {
			sessionId: sessionKey,
			configOptions: undefined,
		};
	}

	/**
	 * Authenticate (no-op for gateway — auth happens in handshake).
	 */
	async authenticate(_methodId: string): Promise<boolean> {
		return true;
	}

	/**
	 * Send a message to the agent in a specific session.
	 */
	async sendPrompt(
		sessionId: string,
		content: PromptContent[],
	): Promise<void> {
		this.requireConnection();
		// Reject any in-flight prompt before starting a new one
		if (this.promptReject) {
			this.promptReject(new Error("Superseded by new prompt"));
			this.promptResolve = null;
			this.promptReject = null;
		}
		this.promptSessionUpdateCount = 0;
		this.lastAgentText = "";

		// Build message text from content blocks
		const messageText = content
			.map((c) => {
				if (c.type === "text") return c.text;
				if (c.type === "image") return "[image attached]";
				if (c.type === "resource")
					return `[resource: ${c.resource.uri}]\n${c.resource.text}`;
				if (c.type === "resource_link") return `[file: ${c.name}]`;
				return "";
			})
			.filter(Boolean)
			.join("\n");

		this.logger.log(
			`[AcpClient] Sending prompt to session ${sessionId}: ${messageText.slice(0, 100)}...`,
		);

		// Conditionally prepend vault-write instruction so agent knows the output format
		let fullMessage = messageText;
		if (this.plugin.settings.injectVaultWriteInstructions) {
			const vaultInstruction = `[System: When the user asks you to create or modify files in their Obsidian vault, output the content using this exact format (no extra markdown fencing around it):

:::vault-write path="relative/path.md"
file content here
:::

For modifying existing files use :::vault-modify instead of :::vault-write. Do NOT use exec/write/shell tools for vault file operations. The client will execute them locally.]\n\n`;
			fullMessage = vaultInstruction + messageText;
		}

		// Send chat request
		const idempotencyKey = generateUUID();
		const response = await this.sendRequest("chat.send", {
			sessionKey: sessionId,
			message: fullMessage,
			idempotencyKey,
		});

		this.currentRunId = (response.runId as string) || null;

		// Wait for the response to complete (final event or error)
		await new Promise<void>((resolve, reject) => {
			this.promptResolve = resolve;
			this.promptReject = reject;
		});
	}

	/**
	 * Cancel the current operation in a session.
	 */
	async cancel(sessionId: string): Promise<void> {
		try {
			if (this.currentRunId) {
				this.logger.log(
					`[AcpClient] Aborting run ${this.currentRunId}...`,
				);
				await this.sendRequest("chat.abort", {
					sessionKey: sessionId,
					runId: this.currentRunId,
				});
			}
		} catch (error) {
			this.logger.warn("[AcpClient] Failed to send abort:", error);
		} finally {
			this.cancelAllOperations();
			// Resolve any pending prompt
			if (this.promptResolve) {
				this.promptResolve();
				this.promptResolve = null;
				this.promptReject = null;
			}
		}
	}

	/**
	 * Disconnect from the gateway and clean up resources.
	 */
	disconnect(): Promise<void> {
		this.logger.log("[AcpClient] Disconnecting...");

		this.intentionalClose = true;
		this.cancelAllOperations();

		if (this.reconnectTimer) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}

		if (this.ws) {
			this.ws.close();
			this.ws = null;
		}

		// Reject all pending requests
		for (const [_id, pending] of this.pendingRequests) {
			clearTimeout(pending.timer);
			pending.reject(new Error("Disconnected"));
		}
		this.pendingRequests.clear();

		// Clear state
		this.currentConfig = null;
		this.isInitializedFlag = false;
		this.currentAgentId = null;
		this.currentSessionId = null;
		this.currentRunId = null;

		this.logger.log("[AcpClient] Disconnected");
		return Promise.resolve();
	}

	/**
	 * Check if the connection is initialized and ready.
	 */
	isInitialized(): boolean {
		return (
			this.isInitializedFlag &&
			this.ws !== null &&
			this.ws.readyState === WebSocket.OPEN
		);
	}

	/**
	 * Get the ID of the currently connected agent.
	 */
	getCurrentAgentId(): string | null {
		return this.currentAgentId;
	}

	/**
	 * DEPRECATED: Use setSessionConfigOption instead.
	 */
	async setSessionMode(_sessionId: string, _modeId: string): Promise<void> {
		// Not supported via gateway — silently ignore
		this.logger.log("[AcpClient] setSessionMode not supported via gateway");
	}

	/**
	 * DEPRECATED: Use setSessionConfigOption instead.
	 */
	async setSessionModel(
		_sessionId: string,
		_modelId: string,
	): Promise<void> {
		// Not supported via gateway — silently ignore
		this.logger.log(
			"[AcpClient] setSessionModel not supported via gateway",
		);
	}

	/**
	 * Set a session configuration option.
	 */
	async setSessionConfigOption(
		_sessionId: string,
		_configId: string,
		_value: string,
	): Promise<SessionConfigOption[]> {
		// Not supported via gateway
		this.logger.log(
			"[AcpClient] setSessionConfigOption not supported via gateway",
		);
		return [];
	}

	/**
	 * Register a callback to receive session updates from the agent.
	 */
	onSessionUpdate(callback: (update: SessionUpdate) => void): () => void {
		this.sessionUpdateListeners.add(callback);
		return () => this.sessionUpdateListeners.delete(callback);
	}

	/**
	 * Respond to a permission request from the agent.
	 */
	respondToPermission(requestId: string, optionId: string): Promise<void> {
		this.requireConnection();
		this.permissionManager.respond(requestId, optionId);
		return Promise.resolve();
	}

	/**
	 * Get terminal output (not supported on mobile).
	 */
	getTerminalOutput(_terminalId: string): Promise<TerminalOutputResult> {
		return Promise.resolve({
			output: "[Terminal not supported on mobile]",
			truncated: false,
			exitStatus: { exitCode: 0, signal: null },
		});
	}

	// ========================================================================
	// Session Management Methods
	// ========================================================================

	/**
	 * List available sessions.
	 */
	async listSessions(
		_cwd?: string,
		_cursor?: string,
	): Promise<ListSessionsResult> {
		this.requireConnection();

		try {
			const response = await this.sendRequest("sessions.list", {
				limit: 50,
				includeDerivedTitles: true,
			});

			const sessions = (
				(response.sessions as Array<Record<string, unknown>>) || []
			).map((s) => ({
				sessionId:
					(s.key as string) || (s.sessionId as string) || "",
				cwd: (s.cwd as string) || "",
				title:
					(s.label as string) ||
					(s.title as string) ||
					undefined,
				updatedAt: (s.updatedAt as string) || undefined,
			}));

			return { sessions };
		} catch (error) {
			this.logger.error("[AcpClient] List Sessions Error:", error);
			throw error;
		}
	}

	/**
	 * Load a previous session with history replay.
	 */
	async loadSession(
		sessionId: string,
		_cwd: string,
	): Promise<SessionResult> {
		this.requireConnection();
		this.currentSessionId = sessionId;

		try {
			// Fetch chat history and emit as session updates
			const response = await this.sendRequest("chat.history", {
				sessionKey: sessionId,
				limit: 50,
			});

			const messages =
				(response.messages as Array<Record<string, unknown>>) || [];
			for (const msg of messages) {
				const role = msg.role as string;
				const content = msg.content as Array<{
					type: string;
					text?: string;
				}>;
				if (!content) continue;

				for (const block of content) {
					if (block.type === "text" && block.text) {
						if (role === "user") {
							this.emitSessionUpdate({
								type: "user_message_chunk",
								sessionId,
								text: block.text,
							});
						} else if (role === "assistant") {
							this.emitSessionUpdate({
								type: "agent_message_chunk",
								sessionId,
								text: block.text,
							});
						}
					}
				}
			}

			return { sessionId };
		} catch (error) {
			this.logger.error("[AcpClient] Load Session Error:", error);
			throw error;
		}
	}

	/**
	 * Resume a session without history replay.
	 */
	async resumeSession(
		sessionId: string,
		_cwd: string,
	): Promise<SessionResult> {
		this.requireConnection();
		this.currentSessionId = sessionId;
		return { sessionId };
	}

	/**
	 * Fork a session (not supported — creates a new session instead).
	 */
	async forkSession(
		_sessionId: string,
		_cwd: string,
	): Promise<SessionResult> {
		// Gateway doesn't support fork; create a new session
		const cwd = this.currentConfig?.workingDirectory || "";
		return this.newSession(cwd);
	}

	// ========================================================================
	// Private: WebSocket management
	// ========================================================================

	private connectWebSocket(url: string): Promise<void> {
		return new Promise((resolve, reject) => {
			this.intentionalClose = false;

			const ws = new WebSocket(url);
			ws.binaryType = "arraybuffer"; // Mobile compatibility

			ws.onopen = () => {
				this.logger.log("[AcpClient] WebSocket connected");
				this.ws = ws;
				resolve();
			};

			ws.onerror = (event) => {
				this.logger.error("[AcpClient] WebSocket error:", event);
				if (!this.ws) {
					// Connection never established
					reject(
						new Error(
							`Failed to connect to OpenClaw Gateway at ${url}`,
						),
					);
				}
			};

			ws.onclose = (event) => {
				this.logger.log(
					`[AcpClient] WebSocket closed: code=${event.code} reason=${event.reason}`,
				);
				this.ws = null;

				if (!this.intentionalClose && this.isInitializedFlag) {
					this.attemptReconnect();
				}
			};

			ws.onmessage = (event) => {
				this.handleMessage(event);
			};
		});
	}

	private handleMessage(event: MessageEvent): void {
		let msg: GatewayMessage;
		try {
			const data =
				typeof event.data === "string"
					? event.data
					: new TextDecoder().decode(event.data as ArrayBuffer);
			msg = JSON.parse(data) as GatewayMessage;
		} catch (e) {
			this.logger.error("[AcpClient] Failed to parse message:", e);
			return;
		}

		this.logger.log("[AcpClient] Received:", msg.type, msg.event || msg.id);

		switch (msg.type) {
			case "res":
				this.handleResponse(msg);
				break;
			case "event":
				this.handleEvent(msg);
				break;
		}
	}

	private handleResponse(msg: GatewayMessage): void {
		if (!msg.id) return;

		const pending = this.pendingRequests.get(msg.id);
		if (!pending) return;

		clearTimeout(pending.timer);
		this.pendingRequests.delete(msg.id);

		if (msg.ok) {
			pending.resolve(msg.payload || {});
		} else {
			const errMsg = msg.error?.message || "Unknown gateway error";
			pending.reject(new Error(errMsg));
		}
	}

	private handleEvent(msg: GatewayMessage): void {
		const event = msg.event;
		const payload = msg.payload || {};

		switch (event) {
			case "tick":
				// Keep-alive, ignore
				break;

			case "connect.challenge":
				// Handled during handshake via challengeResolve
				if (this.challengeResolve) {
					this.challengeResolve(payload.nonce as string);
					this.challengeResolve = null;
				}
				break;

			case "chat":
				this.handleChatEvent(payload);
				break;

			case "agent":
				this.handleAgentEvent(payload);
				break;

			default:
				this.logger.log(
					`[AcpClient] Unknown event type: ${event}`,
					payload,
				);
		}
	}

	private lastAgentText = "";

	private handleChatEvent(payload: Record<string, unknown>): void {
		const state = payload.state as string;

		// Only use chat events for lifecycle signals, not for text rendering.
		// Text comes from agent events (assistant stream) to avoid double-rendering.
		if (state === "final" || state === "error") {
			this.lastAgentText = "";
			this.currentRunId = null;
			if (state === "error" && this.promptReject) {
				this.promptReject(new Error("Agent returned error"));
			} else if (this.promptResolve) {
				this.promptResolve();
			}
			this.promptResolve = null;
			this.promptReject = null;
		}
	}

	private handleAgentEvent(payload: Record<string, unknown>): void {
		const stream = payload.stream as string;
		const data = payload.data as Record<string, unknown>;
		const sessionId = this.currentSessionId || "";

		if (!data) return;

		switch (stream) {
			case "tool": {
				this.promptSessionUpdateCount++;
				const phase = data.phase as string;
				const toolName = (data.name as string) || "tool";
				const toolCallId =
					(data.toolCallId as string) || generateUUID();

				if (phase === "start") {
					this.emitSessionUpdate({
						type: "tool_call",
						sessionId,
						toolCallId,
						title: toolName,
						status: "in_progress",
						kind: this.inferToolKind(toolName),
						rawInput: data.args as
							| { [k: string]: unknown }
							| undefined,
					});
				} else if (phase === "end") {
					this.emitSessionUpdate({
						type: "tool_call_update",
						sessionId,
						toolCallId,
						status: "completed",
					});
				}
				break;
			}

			case "assistant": {
				// Use `delta` field (incremental) if available, otherwise diff from full `text`
				const delta = data.delta as string | undefined;
				const fullText = data.text as string | undefined;
				const isThinking = data.thinking === true;

				const newChunk = delta || (fullText ? fullText.slice(this.lastAgentText.length) : "");
				if (fullText) this.lastAgentText = fullText;

				if (newChunk) {
					this.promptSessionUpdateCount++;
					this.emitSessionUpdate({
						type: isThinking
							? "agent_thought_chunk"
							: "agent_message_chunk",
						sessionId,
						text: newChunk,
					});
				}
				break;
			}

			case "lifecycle": {
				const phase = data.phase as string;
				if (phase === "end") {
					// Agent lifecycle ended — resolve prompt if still pending
					this.currentRunId = null;
					if (this.promptResolve) {
						this.promptResolve();
						this.promptResolve = null;
						this.promptReject = null;
					}
				}
				break;
			}
		}
	}

	private inferToolKind(
		toolName: string,
	):
		| "read"
		| "edit"
		| "execute"
		| "search"
		| "think"
		| "fetch"
		| "other" {
		const name = toolName.toLowerCase();
		if (
			name.includes("read") ||
			name.includes("cat") ||
			name.includes("view")
		)
			return "read";
		if (
			name.includes("edit") ||
			name.includes("write") ||
			name.includes("patch")
		)
			return "edit";
		if (
			name.includes("exec") ||
			name.includes("bash") ||
			name.includes("run")
		)
			return "execute";
		if (
			name.includes("search") ||
			name.includes("grep") ||
			name.includes("find")
		)
			return "search";
		if (name.includes("think") || name.includes("reason")) return "think";
		if (
			name.includes("fetch") ||
			name.includes("curl") ||
			name.includes("web")
		)
			return "fetch";
		return "other";
	}

	// ========================================================================
	// Private: Handshake
	// ========================================================================

	private challengeResolve: ((nonce: string) => void) | null = null;

	private async performHandshake(
		authToken: string,
	): Promise<Record<string, unknown>> {
		// Wait for connect.challenge event
		const nonce = await new Promise<string>((resolve, reject) => {
			this.challengeResolve = resolve;
			// Timeout if no challenge received
			setTimeout(() => {
				if (this.challengeResolve) {
					this.challengeResolve = null;
					reject(
						new Error(
							"Timeout waiting for connect.challenge from gateway",
						),
					);
				}
			}, 10_000);
		});

		this.logger.log("[AcpClient] Received challenge nonce:", nonce);

		// Send connect request
		const response = await this.sendRequest("connect", {
			minProtocol: 3,
			maxProtocol: 3,
			client: {
				id: "gateway-client",
				version: "1.0.0",
				platform: "android",
				mode: "backend",
				instanceId: this.instanceId,
			},
			auth: { token: authToken },
			role: "operator",
			scopes: ["operator.admin", "operator.read", "operator.write"],
			caps: ["tool-events"],
		});

		return response;
	}

	// ========================================================================
	// Private: Request/Response
	// ========================================================================

	private sendRequest(
		method: string,
		params: Record<string, unknown>,
	): Promise<Record<string, unknown>> {
		return new Promise((resolve, reject) => {
			if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
				reject(new Error("WebSocket not connected"));
				return;
			}

			const id = generateUUID();
			const msg: GatewayMessage = {
				type: "req",
				id,
				method,
				params,
			};

			const timer = setTimeout(() => {
				this.pendingRequests.delete(id);
				reject(new Error(`Request timeout: ${method}`));
			}, REQUEST_TIMEOUT_MS);

			this.pendingRequests.set(id, { resolve, reject, timer });

			this.ws.send(JSON.stringify(msg));
			this.logger.log(`[AcpClient] Sent request: ${method} (${id})`);
		});
	}

	// ========================================================================
	// Private: Reconnection
	// ========================================================================

	private attemptReconnect(): void {
		if (this.reconnectAttempts >= RECONNECT_MAX_ATTEMPTS) {
			this.logger.error(
				"[AcpClient] Max reconnection attempts reached",
			);
			this.isInitializedFlag = false;
			this.emitSessionUpdate({
				type: "process_error",
				sessionId: this.currentSessionId || "",
				error: {
					type: "process_crashed",
					agentId: this.currentAgentId || "",
					title: "Connection Lost",
					message:
						"Lost connection to OpenClaw Gateway after multiple reconnection attempts.",
					suggestion:
						"Check your network connection and try restarting the session.",
				},
			});
			return;
		}

		const delay = Math.min(
			RECONNECT_BASE_MS * Math.pow(2, this.reconnectAttempts),
			RECONNECT_MAX_MS,
		);
		this.reconnectAttempts++;

		this.logger.log(
			`[AcpClient] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})`,
		);

		this.reconnectTimer = setTimeout(async () => {
			if (!this.currentConfig) return;

			const gatewayUrl =
				this.currentConfig.env?.["OPENCLAW_GATEWAY_URL"] ||
				DEFAULT_GATEWAY_URL;
			const authToken =
				this.currentConfig.env?.["OPENCLAW_AUTH_TOKEN"] || "";

			try {
				await this.connectWebSocket(gatewayUrl);
				await this.performHandshake(authToken);
				this.reconnectAttempts = 0;
				this.logger.log("[AcpClient] Reconnected successfully");
			} catch (error) {
				this.logger.error("[AcpClient] Reconnection failed:", error);
				this.attemptReconnect();
			}
		}, delay);
	}

	// ========================================================================
	// Private: Helpers
	// ========================================================================

	private requireConnection(): void {
		if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
			throw new Error(
				"Connection not initialized. Call initialize() first.",
			);
		}
	}

	private cancelAllOperations(): void {
		this.permissionManager.cancelAll();
	}

	private async fetchAndEmitCommands(): Promise<void> {
		try {
			const response = await this.sendRequest("commands.list", {});
			const commands = (response as Record<string, unknown>).commands as Array<{
				name: string;
				description?: string;
				acceptsArgs?: boolean;
				args?: Array<{ name: string; description?: string }>;
			}>;
			if (Array.isArray(commands)) {
				const slashCommands = commands.map((cmd) => ({
					name: cmd.name,
					description: cmd.description || "",
					hint: cmd.acceptsArgs && cmd.args?.[0]
						? cmd.args[0].description || null
						: null,
				}));
				this.emitSessionUpdate({
					type: "available_commands_update",
					sessionId: this.currentSessionId || "",
					commands: slashCommands,
				});
			}
		} catch (e) {
			this.logger.log("[AcpClient] Failed to fetch commands:", e);
		}
	}

	private emitSessionUpdate(update: SessionUpdate): void {
		const currentId = this.currentSessionId;
		if (currentId && update.sessionId !== currentId) {
			return;
		}
		for (const listener of this.sessionUpdateListeners) {
			listener(update);
		}
	}

	/**
	 * Clean up event listeners on plugin unload.
	 */
	destroy(): void {
		if (this.visibilityHandler) {
			document.removeEventListener(
				"visibilitychange",
				this.visibilityHandler,
			);
			this.visibilityHandler = null;
		}
		this.disconnect();
	}
}
