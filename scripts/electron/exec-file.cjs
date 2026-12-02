const { promisify } = require("node:util");

/**
 * @typedef {Object} ExecFileOptions
 * @property {string} [cwd]
 * @property {Record<string, string | undefined>} [env]
 * @property {number} [timeout]
 * @property {number} [maxBuffer]
 * @property {boolean} [windowsHide]
 */

/**
 * @typedef {Error & { code?: string | number | null, killed?: boolean, signal?: string | null, stdout?: string, stderr?: string }} ExecFileError
 */

/**
 * Runs a subprocess via Bun.spawn so exit notifications settle through proc.exited
 * instead of node:child_process exit listeners under macOS bun test load.
 * @param {string} file
 * @param {string[]} [args]
 * @param {ExecFileOptions} [options]
 * @returns {Promise<{ stdout: string, stderr: string }>}
 */
async function execFile(file, args = [], options = {}) {
  if (typeof Bun === "undefined") {
    return /** @type {Promise<{ stdout: string, stderr: string }>} */ (
      promisify(require("node:child_process").execFile)(file, args, { encoding: "utf8", ...options })
    );
  }

  /** @type {{ cwd?: string, env: Record<string, string | undefined>, stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: boolean }} */
  const spawnOptions = {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: options.windowsHide ?? true,
    // Bun.spawn snapshots startup env if omitted; pass runtime env explicitly.
    env: options.env ?? process.env,
  };
  if (options.cwd !== undefined) spawnOptions.cwd = options.cwd;

  const proc = Bun.spawn([file, ...args], spawnOptions);
  const stdoutTask = new Response(proc.stdout).text();
  const stderrTask = new Response(proc.stderr).text();
  stdoutTask.catch(() => {});
  stderrTask.catch(() => {});

  let timedOut = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let forceTimer;
  if (options.timeout && options.timeout > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      try { proc.kill("SIGTERM"); } catch {}
      forceTimer = setTimeout(() => {
        try { proc.kill("SIGKILL"); } catch {}
      }, 500);
      forceTimer.unref?.();
    }, options.timeout);
    timer.unref?.();
  }

  let code;
  try {
    code = await proc.exited;
  } finally {
    clearTimeout(timer);
    clearTimeout(forceTimer);
  }

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let drainTimer;
  const [stdout, stderr] = timedOut
    ? await Promise.race([
        Promise.all([stdoutTask.catch(() => ""), stderrTask.catch(() => "")]),
        new Promise(resolve => {
          drainTimer = setTimeout(() => resolve(["", ""]), 500);
          drainTimer.unref?.();
        }),
      ]).finally(() => clearTimeout(drainTimer))
    : await Promise.all([stdoutTask, stderrTask]);

  if (options.maxBuffer && options.maxBuffer > 0) {
    if (Buffer.byteLength(stdout) > options.maxBuffer || Buffer.byteLength(stderr) > options.maxBuffer) {
      const error = /** @type {ExecFileError} */ (
        new Error(`${file} çıktısı maxBuffer sınırını (${options.maxBuffer} bayt) aştı.`)
      );
      error.code = "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";
      error.stdout = stdout;
      error.stderr = stderr;
      throw error;
    }
  }

  const signal = proc.signalCode ?? null;
  if (timedOut || code !== 0 || signal !== null) {
    const detail = stderr.trim();
    const reason = timedOut
      ? `zaman aşımı (${options.timeout} ms)`
      : signal
        ? `sinyal ${signal}`
        : `kod ${code}`;
    const error = /** @type {ExecFileError} */ (
      new Error(`${file} başarısız (${reason})${detail ? `: ${detail}` : ""}`)
    );
    error.code = timedOut ? "ETIMEDOUT" : signal ? null : code;
    error.killed = timedOut || proc.killed;
    error.signal = signal;
    error.stdout = stdout;
    error.stderr = stderr;
    throw error;
  }

  return { stdout, stderr };
}

module.exports = { execFile };
