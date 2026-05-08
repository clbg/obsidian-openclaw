/**
 * VaultWriteBlock Component
 *
 * Renders a vault-write or vault-modify operation with an Apply button.
 * When applied, writes/modifies the file in the vault and shows status.
 */

import * as React from "react";
const { useState, useCallback } = React;
import type AgentClientPlugin from "../plugin";
import type { VaultOperation } from "../services/vault-writer";
import { executeVaultOperation } from "../services/vault-writer";
import { LucideIcon } from "./shared/IconButton";

interface VaultWriteBlockProps {
	operation: VaultOperation;
	plugin: AgentClientPlugin;
}

type ApplyStatus = "pending" | "applied" | "error";

export function VaultWriteBlock({ operation, plugin }: VaultWriteBlockProps) {
	const [status, setStatus] = useState<ApplyStatus>("pending");
	const [resultMessage, setResultMessage] = useState<string>("");

	const handleApply = useCallback(async () => {
		try {
			const result = await executeVaultOperation(plugin.app, operation);
			if (result.startsWith("Error:")) {
				setStatus("error");
				setResultMessage(result);
			} else {
				setStatus("applied");
				setResultMessage(result);
				// Open the file after applying
				void plugin.app.workspace.openLinkText(operation.path, "");
			}
		} catch (err: unknown) {
			setStatus("error");
			setResultMessage(
				`Error: ${err instanceof Error ? err.message : String(err)}`,
			);
		}
	}, [operation, plugin]);

	// Truncated preview of content (first 3 lines)
	const previewLines = operation.content.split("\n").slice(0, 3);
	const hasMore = operation.content.split("\n").length > 3;

	return (
		<div className="agent-client-vault-write-block">
			<div className="agent-client-vault-write-header">
				<LucideIcon
					name={operation.type === "write" ? "file-plus" : "file-pen"}
					className="agent-client-vault-write-icon"
				/>
				<span className="agent-client-vault-write-path">
					{operation.type === "write" ? "Create" : "Modify"}:{" "}
					{operation.path}
				</span>
			</div>
			<div className="agent-client-vault-write-preview">
				<code>
					{previewLines.join("\n")}
					{hasMore ? "\n..." : ""}
				</code>
			</div>
			<div className="agent-client-vault-write-actions">
				{status === "pending" && (
					<button
						className="agent-client-vault-write-apply-btn"
						onClick={() => void handleApply()}
					>
						<LucideIcon
							name="check"
							className="agent-client-vault-write-btn-icon"
						/>
						Apply
					</button>
				)}
				{status === "applied" && (
					<span className="agent-client-vault-write-status agent-client-vault-write-success">
						<LucideIcon
							name="check-circle"
							className="agent-client-vault-write-btn-icon"
						/>
						{resultMessage}
					</span>
				)}
				{status === "error" && (
					<span className="agent-client-vault-write-status agent-client-vault-write-error">
						<LucideIcon
							name="x-circle"
							className="agent-client-vault-write-btn-icon"
						/>
						{resultMessage}
					</span>
				)}
			</div>
		</div>
	);
}
