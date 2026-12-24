import { spawn } from "child_process";
import { existsSync } from "fs";

/** True when CUPS_SERVER points at a unix socket path that does not exist (CUPS not running or not mounted). */
export function cupsSocketMissing(): boolean {
  const sock = process.env.CUPS_SERVER?.trim() ?? "";
  return sock.startsWith("/") && !existsSync(/*turbopackIgnore: true*/ sock);
}

/*
 * Runs the CUPS `lp` command with the given arguments, feeding `input` on stdin.
 * Kept in its own ASCII-only file on purpose: Turbopack analyzes child_process calls and,
 * when it prints a code frame around them, Next 16.3 panics on multi-byte (Arabic) text
 * in the surrounding lines ("end byte index is not a char boundary"). Do not add Arabic here.
 */
export type LpResult = { code: number | null; out: string; err: string; spawnError?: NodeJS.ErrnoException; timedOut?: boolean };

export function runLp(args: string[], input: Buffer, timeoutMs = 30_000): Promise<LpResult> {
  return new Promise((resolve) => {
    let out = "", err = "", done = false;
    const finish = (r: LpResult) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const p = spawn("lp", args, { stdio: ["pipe", "pipe", "pipe"] });
    const timer = setTimeout(() => { p.kill("SIGKILL"); finish({ code: null, out, err, timedOut: true }); }, timeoutMs);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e: NodeJS.ErrnoException) => finish({ code: null, out, err, spawnError: e }));
    p.on("close", (code) => finish({ code, out, err }));
    p.stdin.on("error", () => { /* reported through close/error */ });
    p.stdin.end(input);
  });
}
