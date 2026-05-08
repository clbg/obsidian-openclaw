import type { PermissionOption } from "../types/chat";
import type { SessionUpdate } from "../types/session";
import { getLogger, Logger } from "../utils/logger";

/**
 * Callbacks that PermissionManager uses to communicate with the outside world.
 */
interface PermissionManagerCallbacks {
	/** Emit a session update event (used for all permission UI notifications) */
	onSessionUpdate: (update: SessionUpdate) => void;
}

/**
 * Permission request parameters (protocol-independent).
 */
export interface PermissionRequestParams {
	sessionId: string;
	options: Array<{
		optionId: string;
		name: string;
		kind?: string;
	}>;
	toolCall?: {
		toolCallId?: string;
		title?: string;
		status?: string;
		kind?: string;
		content?: unknown[];
		rawInput?: Record<string, unknown>;
	};
}

/**
 * Permission response (protocol-independent).
 */
export interface PermissionResponse {
	outcome: {
		outcome: "selected" | "cancelled";
		optionId?: string;
	};
}

/**
 * Manages permission request lifecycle.
 *
 * Handles:
 * - Receiving permission requests from the agent
 * - Auto-approval based on user settings
 * - Queuing requests (only one active at a time in UI)
 * - Resolving/cancelling pending permission Promises
 * - Notifying UI of permission state changes
 */
export class PermissionManager {
	private logger: Logger;
	private callbacks: PermissionManagerCallbacks;
	private autoAllow: boolean;

	/** Map of pending permission requests awaiting user response */
	private pendingRequests = new Map<
		string,
		{
			resolve: (response: PermissionResponse) => void;
			toolCallId: string;
			options: PermissionOption[];
			sessionId: string;
		}
	>();

	/** Queue of permission requests (first entry is the active one in UI) */
	private requestQueue: Array<{
		requestId: string;
		toolCallId: string;
		options: PermissionOption[];
		sessionId: string;
	}> = [];

	constructor(callbacks: PermissionManagerCallbacks, autoAllow: boolean) {
		this.logger = getLogger();
		this.callbacks = callbacks;
		this.autoAllow = autoAllow;
	}

	/**
	 * Update the auto-allow setting.
	 */
	setAutoAllow(autoAllow: boolean): void {
		this.autoAllow = autoAllow;
	}

	/**
	 * Handle a permission request from the agent.
	 */
	async request(
		params: PermissionRequestParams,
	): Promise<PermissionResponse> {
		this.logger.log(
			"[PermissionManager] Permission request received:",
			params,
		);

		// If auto-allow is enabled, automatically approve the first allow option
		if (this.autoAllow) {
			const allowOption =
				params.options.find(
					(option) =>
						option.kind === "allow_once" ||
						option.kind === "allow_always" ||
						(!option.kind &&
							option.name.toLowerCase().includes("allow")),
				) || params.options[0]; // fallback to first option

			this.logger.log(
				"[PermissionManager] Auto-allowing permission request:",
				allowOption,
			);

			return Promise.resolve({
				outcome: {
					outcome: "selected",
					optionId: allowOption.optionId,
				},
			});
		}

		// Generate unique ID for this permission request
		const requestId = this.generateId();
		const toolCallId =
			params.toolCall?.toolCallId || this.generateId();
		const sessionId = params.sessionId;

		const normalizedOptions: PermissionOption[] = params.options.map(
			(option) => {
				const normalizedKind =
					option.kind === "reject_always"
						? "reject_once"
						: option.kind;
				const kind: PermissionOption["kind"] = normalizedKind
					? (normalizedKind as PermissionOption["kind"])
					: option.name.toLowerCase().includes("allow")
						? "allow_once"
						: "reject_once";

				return {
					optionId: option.optionId,
					name: option.name,
					kind,
				};
			},
		);

		const isFirstRequest = this.requestQueue.length === 0;

		// Prepare permission request data
		const permissionRequestData = {
			requestId: requestId,
			options: normalizedOptions,
			isActive: isFirstRequest,
		};

		this.requestQueue.push({
			requestId,
			toolCallId,
			options: normalizedOptions,
			sessionId,
		});

		// Emit tool_call with permission request via session update callback
		const toolCallInfo = params.toolCall;
		this.callbacks.onSessionUpdate({
			type: "tool_call",
			sessionId,
			toolCallId: toolCallId,
			title: toolCallInfo?.title ?? undefined,
			status: (toolCallInfo?.status as "pending") || "pending",
			kind: (toolCallInfo?.kind as
				| "read"
				| "edit"
				| "execute"
				| undefined) ?? undefined,
			rawInput: toolCallInfo?.rawInput as
				| { [k: string]: unknown }
				| undefined,
			permissionRequest: permissionRequestData,
		});

		// Return a Promise that will be resolved when user clicks a button
		return new Promise((resolve) => {
			this.pendingRequests.set(requestId, {
				resolve,
				toolCallId,
				options: normalizedOptions,
				sessionId,
			});
		});
	}

	/**
	 * Handle user's response to a permission request.
	 */
	respond(requestId: string, optionId: string): void {
		const request = this.pendingRequests.get(requestId);
		if (!request) {
			return;
		}

		const { resolve, toolCallId, options, sessionId } = request;

		// Reflect the selection in the UI via session update
		this.callbacks.onSessionUpdate({
			type: "tool_call_update",
			sessionId,
			toolCallId,
			permissionRequest: {
				requestId,
				options,
				selectedOptionId: optionId,
				isActive: false,
			},
		});

		resolve({
			outcome: {
				outcome: "selected",
				optionId,
			},
		});
		this.pendingRequests.delete(requestId);
		this.requestQueue = this.requestQueue.filter(
			(entry) => entry.requestId !== requestId,
		);
		this.activateNext();
	}

	/**
	 * Cancel all pending permission requests.
	 */
	cancelAll(): void {
		this.logger.log(
			`[PermissionManager] Cancelling ${this.pendingRequests.size} pending permission requests`,
		);
		this.pendingRequests.forEach(
			({ resolve, toolCallId, options, sessionId }, requestId) => {
				// Update UI to show cancelled state via session update
				this.callbacks.onSessionUpdate({
					type: "tool_call_update",
					sessionId,
					toolCallId,
					status: "completed",
					permissionRequest: {
						requestId,
						options,
						isCancelled: true,
						isActive: false,
					},
				});

				// Resolve the promise with cancelled outcome
				resolve({
					outcome: {
						outcome: "cancelled",
					},
				});
			},
		);
		this.pendingRequests.clear();
		this.requestQueue = [];
	}

	/**
	 * Activate the next queued permission request in UI.
	 */
	private activateNext(): void {
		if (this.requestQueue.length === 0) {
			return;
		}

		const next = this.requestQueue[0];
		const pending = this.pendingRequests.get(next.requestId);
		if (!pending) {
			return;
		}

		this.callbacks.onSessionUpdate({
			type: "tool_call_update",
			sessionId: next.sessionId,
			toolCallId: next.toolCallId,
			permissionRequest: {
				requestId: next.requestId,
				options: pending.options,
				isActive: true,
			},
		});
	}

	private generateId(): string {
		if (typeof crypto !== "undefined" && crypto.randomUUID) {
			return crypto.randomUUID();
		}
		return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
			/[xy]/g,
			(c) => {
				const r = (Math.random() * 16) | 0;
				const v = c === "x" ? r : (r & 0x3) | 0x8;
				return v.toString(16);
			},
		);
	}
}
