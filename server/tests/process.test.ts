import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runProcess } from '../src/services/media/process.js';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForFile(filePath: string, timeoutMs = 3000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      return await fs.readFile(filePath, 'utf8');
    } catch {
      await delay(20);
    }
  }
  throw new Error(`Timed out waiting for ${filePath}`);
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

describe('runProcess lifecycle', () => {
  it('captures output and exit code for a normal process', async () => {
    const result = await runProcess(process.execPath, [
      '-e',
      'process.stdout.write("ok\\n"); process.stderr.write("warn\\n");',
    ]);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('ok\n');
    expect(result.stderr).toBe('warn\n');
  });

  it('kills descendant processes in the process group on abort', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ugaaswave-process-'));
    const pidFile = path.join(dir, 'grandchild.pid');
    const script = `
      const { spawn } = require('node:child_process');
      const fs = require('node:fs');
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
        stdio: 'ignore',
      });
      fs.writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));
      setInterval(() => {}, 1000);
    `;
    const controller = new AbortController();
    const running = runProcess(process.execPath, ['-e', script], {
      signal: controller.signal,
    });
    let grandchildPid = 0;
    try {
      const raw = await waitForFile(pidFile);
      grandchildPid = Number(raw);
      expect(Number.isInteger(grandchildPid) && grandchildPid > 0).toBe(true);
      expect(isAlive(grandchildPid)).toBe(true);

      controller.abort();
      await expect(running).rejects.toMatchObject({ name: 'AbortError' });

      const deadline = Date.now() + 3000;
      while (Date.now() < deadline && isAlive(grandchildPid)) {
        await delay(25);
      }
      expect(isAlive(grandchildPid)).toBe(false);
    } finally {
      if (grandchildPid > 0 && isAlive(grandchildPid)) {
        try {
          process.kill(grandchildPid, 'SIGKILL');
        } catch {
          // Already gone.
        }
      }
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
