import { spawn } from 'node:child_process';

export interface RunProcessOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  maxOutputBytes?: number;
  onStdoutLine?: (line: string) => void;
  onStderrLine?: (line: string) => void;
}

export interface RunProcessResult {
  code: number;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

export function createAbortError(message = 'Operation aborted'): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAbortError();
}

const DEFAULT_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/**
 * Runs an external binary with an explicit argument array and `shell: false`.
 * Progress/line callbacks receive complete lines from stdout/stderr; output is
 * bounded to avoid unbounded memory use from a misbehaving tool.
 */
export function runProcess(
  command: string,
  args: string[],
  options: RunProcessOptions = {},
): Promise<RunProcessResult> {
  if (options.signal?.aborted) return Promise.reject(createAbortError());

  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;

  return new Promise((resolve, reject) => {
    let settled = false;
    let stdout = '';
    let stderr = '';
    let stdoutRemainder = '';
    let stderrRemainder = '';
    let outputBytes = 0;
    let aborted = false;
    const useProcessGroup = process.platform !== 'win32';

    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: useProcessGroup,
    });

    const killProcessTree = (): void => {
      if (useProcessGroup && child.pid !== undefined) {
        try {
          process.kill(-child.pid, 'SIGKILL');
          return;
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === 'ESRCH') return;
        }
      }
      try {
        child.kill('SIGKILL');
      } catch {
        // Process already exited; nothing left to kill.
      }
    };

    const cleanup = (): void => {
      options.signal?.removeEventListener('abort', onAbort);
    };

    const settle = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };

    const onAbort = (): void => {
      aborted = true;
      killProcessTree();
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    const emitLines = (
      chunk: Buffer,
      stream: 'stdout' | 'stderr',
      onLine?: (line: string) => void,
    ): void => {
      const text = chunk.toString('utf8');
      outputBytes += chunk.length;
      if (stream === 'stdout') stdout += text;
      else stderr += text;

      if (outputBytes > maxOutputBytes) {
        killProcessTree();
        settle(() => reject(new Error(`Process output exceeded ${maxOutputBytes} bytes`)));
        return;
      }

      if (!onLine) return;
      const combined = (stream === 'stdout' ? stdoutRemainder : stderrRemainder) + text;
      const lines = combined.split('\n');
      const remainder = lines.pop() ?? '';
      if (stream === 'stdout') stdoutRemainder = remainder;
      else stderrRemainder = remainder;

      for (const rawLine of lines) {
        onLine(rawLine.replace(/\r$/, ''));
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      emitLines(chunk, 'stdout', options.onStdoutLine);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      emitLines(chunk, 'stderr', options.onStderrLine);
    });

    child.once('error', (error) => {
      settle(() =>
        reject(
          aborted
            ? createAbortError()
            : new Error(`Failed to start ${command}: ${error.message}`),
        ),
      );
    });

    child.once('close', (code, signal) => {
      if (settled) return;
      if (stdoutRemainder && options.onStdoutLine) {
        options.onStdoutLine(stdoutRemainder.replace(/\r$/, ''));
      }
      if (stderrRemainder && options.onStderrLine) {
        options.onStderrLine(stderrRemainder.replace(/\r$/, ''));
      }
      if (aborted || signal === 'SIGKILL') {
        settle(() => reject(createAbortError()));
        return;
      }
      settle(() => resolve({ code: code ?? -1, signal, stdout, stderr }));
    });
  });
}
