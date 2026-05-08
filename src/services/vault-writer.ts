/**
 * Vault Writer Service
 *
 * Parses :::vault-write and :::vault-modify blocks from agent responses
 * and executes file operations using Obsidian's Vault API.
 */

import type { App } from "obsidian";
import { TFile } from "obsidian";

export interface VaultOperation {
	type: "write" | "modify";
	path: string;
	content: string;
}

/**
 * Parse vault-write/vault-modify blocks from markdown text.
 *
 * Format:
 *   :::vault-write path="relative/path.md"
 *   file content
 *   :::
 */
export function parseVaultOperations(text: string): VaultOperation[] {
	const ops: VaultOperation[] = [];
	const regex =
		/:::(vault-write|vault-modify)\s+path="([^"]+)"\n([\s\S]*?):::/g;
	let match;
	while ((match = regex.exec(text)) !== null) {
		ops.push({
			type: match[1] === "vault-write" ? "write" : "modify",
			path: match[2],
			content: match[3].trimEnd(),
		});
	}
	return ops;
}

/**
 * Execute a single vault operation using Obsidian's Vault API.
 * Mobile-compatible (uses vault.create/modify, not adapter).
 */
export async function executeVaultOperation(
	app: App,
	op: VaultOperation,
): Promise<string> {
	const { vault } = app;

	if (op.type === "write") {
		const existing = vault.getAbstractFileByPath(op.path);
		if (existing && existing instanceof TFile) {
			// File exists — overwrite
			await vault.modify(existing, op.content);
			return `Modified: ${op.path}`;
		}
		// Ensure parent folder exists
		const parts = op.path.split("/");
		if (parts.length > 1) {
			const folder = parts.slice(0, -1).join("/");
			if (!vault.getAbstractFileByPath(folder)) {
				await vault.createFolder(folder);
			}
		}
		await vault.create(op.path, op.content);
		return `Created: ${op.path}`;
	} else {
		// vault-modify: file must exist
		const file = vault.getAbstractFileByPath(op.path);
		if (!file || !(file instanceof TFile)) {
			return `Error: File not found: ${op.path}`;
		}
		await vault.modify(file, op.content);
		return `Modified: ${op.path}`;
	}
}
