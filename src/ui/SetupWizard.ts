/**
 * First-run Setup Wizard modal.
 *
 * Guides the user through configuring the OpenClaw Gateway connection:
 *   Step 1: Gateway URL
 *   Step 2: Token (with "Test connection" button)
 *   Step 3: Done — success message + "Open Chat" button
 *
 * Opened automatically on first load when gatewayUrl or gatewayToken is empty.
 * Can also be re-run via the "OpenClaw: Run setup wizard" command.
 */

import { Modal, App } from "obsidian";
import type AgentClientPlugin from "../plugin";

export class SetupWizard extends Modal {
	private plugin: AgentClientPlugin;
	private currentStep = 1;
	private gatewayUrl: string;
	private gatewayToken: string;

	constructor(app: App, plugin: AgentClientPlugin) {
		super(app);
		this.plugin = plugin;
		this.gatewayUrl = plugin.settings.gatewayUrl || "";
		this.gatewayToken = plugin.settings.gatewayToken || "";
	}

	onOpen() {
		this.modalEl.addClass("openclaw-setup-wizard");
		this.renderStep();
	}

	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}

	private renderStep() {
		const { contentEl } = this;
		contentEl.empty();

		// Step indicator
		this.renderStepIndicator(contentEl);

		// Step content
		switch (this.currentStep) {
			case 1:
				this.renderStep1(contentEl);
				break;
			case 2:
				this.renderStep2(contentEl);
				break;
			case 3:
				this.renderStep3(contentEl);
				break;
		}
	}

	private renderStepIndicator(container: HTMLElement) {
		const indicator = container.createDiv({
			cls: "openclaw-wizard-step-indicator",
		});

		for (let i = 1; i <= 3; i++) {
			const dot = indicator.createDiv({
				cls: "openclaw-wizard-step-dot",
			});
			if (i === this.currentStep) {
				dot.addClass("openclaw-wizard-step-dot-active");
			} else if (i < this.currentStep) {
				dot.addClass("openclaw-wizard-step-dot-completed");
			}
			dot.createSpan({ text: String(i) });
		}
	}

	private renderStep1(container: HTMLElement) {
		const content = container.createDiv({
			cls: "openclaw-wizard-content",
		});

		content.createEl("h2", { text: "Gateway URL" });
		content.createEl("p", {
			text: "Enter the WebSocket URL for your OpenClaw Gateway.",
			cls: "openclaw-wizard-description",
		});

		const inputEl = content.createEl("input", {
			type: "text",
			cls: "openclaw-wizard-input",
			placeholder: "wss://your-gateway.example.com",
		});
		inputEl.value = this.gatewayUrl;
		inputEl.addEventListener("input", () => {
			this.gatewayUrl = inputEl.value;
		});

		// Focus input
		setTimeout(() => inputEl.focus(), 10);

		// Enter key to advance
		inputEl.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				this.goNext();
			}
		});

		// Buttons
		this.renderButtons(container, { showBack: false });
	}

	private renderStep2(container: HTMLElement) {
		const content = container.createDiv({
			cls: "openclaw-wizard-content",
		});

		content.createEl("h2", { text: "Authentication Token" });
		content.createEl("p", {
			text: "Enter your gateway auth token to connect.",
			cls: "openclaw-wizard-description",
		});

		const inputEl = content.createEl("input", {
			type: "password",
			cls: "openclaw-wizard-input",
			placeholder: "Your auth token",
		});
		inputEl.value = this.gatewayToken;
		inputEl.addEventListener("input", () => {
			this.gatewayToken = inputEl.value;
		});

		// Test connection button + status
		const testRow = content.createDiv({
			cls: "openclaw-wizard-test-row",
		});

		const testButton = testRow.createEl("button", {
			text: "Test connection",
			cls: "openclaw-wizard-test-button",
		});

		const statusEl = testRow.createDiv({
			cls: "openclaw-wizard-test-status",
		});

		testButton.addEventListener("click", () => {
			void this.testConnection(testButton, statusEl);
		});

		// Focus input
		setTimeout(() => inputEl.focus(), 10);

		// Buttons
		this.renderButtons(container, { showBack: true });
	}

	private renderStep3(container: HTMLElement) {
		const content = container.createDiv({
			cls: "openclaw-wizard-content",
		});

		content.createEl("h2", { text: "All set!" });
		content.createEl("p", {
			text: "Your OpenClaw Gateway is configured. You can start chatting now.",
			cls: "openclaw-wizard-description",
		});

		// Buttons
		const buttons = container.createDiv({
			cls: "openclaw-wizard-buttons",
		});

		buttons
			.createEl("button", { text: "Back" })
			.addEventListener("click", () => this.goBack());

		buttons
			.createEl("button", {
				text: "Open Chat",
				cls: "mod-cta",
			})
			.addEventListener("click", () => {
				this.close();
				// Open the chat sidebar via the existing command
				void this.plugin.activateView();
			});
	}

	private renderButtons(
		container: HTMLElement,
		opts: { showBack: boolean },
	) {
		const buttons = container.createDiv({
			cls: "openclaw-wizard-buttons",
		});

		if (opts.showBack) {
			buttons
				.createEl("button", { text: "Back" })
				.addEventListener("click", () => this.goBack());
		}

		buttons
			.createEl("button", {
				text: "Next",
				cls: "mod-cta",
			})
			.addEventListener("click", () => this.goNext());
	}

	private goNext() {
		if (this.currentStep === 1) {
			// Validate URL
			const url = this.gatewayUrl.trim();
			if (!url) return;
			this.gatewayUrl = url;
			this.currentStep = 2;
			this.renderStep();
		} else if (this.currentStep === 2) {
			// Save and go to step 3
			const token = this.gatewayToken.trim();
			if (!token) return;
			this.gatewayToken = token;
			this.saveSettings();
			this.currentStep = 3;
			this.renderStep();
		}
	}

	private goBack() {
		if (this.currentStep > 1) {
			this.currentStep--;
			this.renderStep();
		}
	}

	private saveSettings() {
		this.plugin.settings.gatewayUrl = this.gatewayUrl;
		this.plugin.settings.gatewayToken = this.gatewayToken;
		void this.plugin.saveSettings();
	}

	/**
	 * Test the WebSocket connection by performing a full handshake:
	 * 1. Connect to the gateway URL
	 * 2. Wait for connect.challenge event (with nonce)
	 * 3. Send connect request with token
	 * 4. Check for ok:true response
	 */
	private async testConnection(
		button: HTMLButtonElement,
		statusEl: HTMLElement,
	): Promise<void> {
		const url = this.gatewayUrl.trim();
		const token = this.gatewayToken.trim();

		if (!url) {
			this.showStatus(statusEl, "error", "Gateway URL is empty");
			return;
		}
		if (!token) {
			this.showStatus(statusEl, "error", "Token is empty");
			return;
		}

		button.disabled = true;
		button.textContent = "Testing...";
		this.showStatus(statusEl, "pending", "Connecting...");

		let ws: WebSocket | null = null;

		try {
			// Step 1: Connect WebSocket
			ws = await new Promise<WebSocket>((resolve, reject) => {
				const socket = new WebSocket(url);
				socket.binaryType = "arraybuffer";
				const timeout = setTimeout(() => {
					socket.close();
					reject(new Error("Connection timeout"));
				}, 10_000);
				socket.onopen = () => {
					clearTimeout(timeout);
					resolve(socket);
				};
				socket.onerror = () => {
					clearTimeout(timeout);
					reject(new Error("Failed to connect"));
				};
			});

			// Step 2: Wait for connect.challenge
			const nonce = await new Promise<string>((resolve, reject) => {
				const timeout = setTimeout(() => {
					reject(new Error("Timeout waiting for challenge"));
				}, 10_000);
				ws!.onmessage = (event) => {
					try {
						const data =
							typeof event.data === "string"
								? event.data
								: new TextDecoder().decode(
										event.data as ArrayBuffer,
									);
						const msg = JSON.parse(data);
						if (
							msg.type === "event" &&
							msg.event === "connect.challenge"
						) {
							clearTimeout(timeout);
							resolve(msg.payload?.nonce || "");
						}
					} catch {
						// Ignore parse errors
					}
				};
			});

			// Step 3: Send connect request
			const requestId = crypto.randomUUID();
			const connectMsg = JSON.stringify({
				type: "req",
				id: requestId,
				method: "connect",
				params: {
					minProtocol: 3,
					maxProtocol: 3,
					client: {
						id: "setup-wizard-test",
						version: "1.0.0",
						platform: "desktop",
						mode: "backend",
						instanceId: crypto.randomUUID(),
					},
					auth: { token },
					role: "operator",
					scopes: [
						"operator.admin",
						"operator.read",
						"operator.write",
					],
					caps: ["tool-events"],
				},
			});
			ws.send(connectMsg);

			// Step 4: Wait for response
			const result = await new Promise<boolean>((resolve, reject) => {
				const timeout = setTimeout(() => {
					reject(new Error("Timeout waiting for connect response"));
				}, 10_000);
				ws!.onmessage = (event) => {
					try {
						const data =
							typeof event.data === "string"
								? event.data
								: new TextDecoder().decode(
										event.data as ArrayBuffer,
									);
						const msg = JSON.parse(data);
						if (msg.type === "res" && msg.id === requestId) {
							clearTimeout(timeout);
							if (msg.ok) {
								resolve(true);
							} else {
								reject(
									new Error(
										msg.error?.message || "Auth failed",
									),
								);
							}
						}
					} catch {
						// Ignore parse errors
					}
				};
			});

			if (result) {
				this.showStatus(statusEl, "success", "Connected!");
			}
		} catch (err) {
			const message =
				err instanceof Error ? err.message : "Connection failed";
			this.showStatus(statusEl, "error", message);
		} finally {
			// Always close the test WebSocket
			if (ws && ws.readyState !== WebSocket.CLOSED) {
				ws.close();
			}
			button.disabled = false;
			button.textContent = "Test connection";
		}
	}

	private showStatus(
		el: HTMLElement,
		type: "success" | "error" | "pending",
		message: string,
	) {
		el.empty();
		el.className = "openclaw-wizard-test-status";
		el.addClass(`openclaw-wizard-test-status-${type}`);
		el.textContent = message;
	}
}
