import { getLogger, Logger } from "../utils/logger";

/**
 * Parameters for creating a terminal process (stub interface for compatibility).
 */
interface CreateTerminalParams {
	command: string;
	args?: string[];
	cwd?: string;
	env?: Array<{ name: string; value: string }>;
	outputByteLimit?: number;
}

/**
 * Stub TerminalManager for mobile.
 *
 * Terminal execution is not supported on mobile — all operations return
 * "not supported" responses. This keeps the same interface so that any
 * code referencing TerminalManager continues to compile without changes.
 */
export class TerminalManager {
	private logger: Logger;

	constructor(_plugin: unknown) {
		this.logger = getLogger();
	}

	createTerminal(_params: CreateTerminalParams): string {
		this.logger.log(
			"[TerminalManager] Terminal not supported on mobile",
		);
		// Return a dummy ID — the output will indicate unsupported
		return "terminal-not-supported";
	}

	getOutput(_terminalId: string): {
		output: string;
		truncated: boolean;
		exitStatus: { exitCode: number | null; signal: string | null } | null;
	} | null {
		return {
			output: "[Terminal execution is not supported on mobile]",
			truncated: false,
			exitStatus: { exitCode: 1, signal: null },
		};
	}

	waitForExit(
		_terminalId: string,
	): Promise<{ exitCode: number | null; signal: string | null }> {
		return Promise.resolve({ exitCode: 1, signal: null });
	}

	killTerminal(_terminalId: string): boolean {
		return true;
	}

	releaseTerminal(_terminalId: string): boolean {
		return true;
	}

	killAllTerminals(): void {
		// No-op on mobile
	}
}
