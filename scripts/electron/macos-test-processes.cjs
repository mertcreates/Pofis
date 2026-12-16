const { posix } = require("node:path");
const { until } = require("./acceptance-wait.cjs");

// LaunchServices children escape the CI process group. Own them by the exact
// executable paths inside this disposable bundle, never by a global app name.
function fixtureProcesses({ appPath, execute, kill = process.kill, timeoutMs = 15000, retryMs = 2500 }) {
  const main = `${appPath}/Contents/MacOS/Pofis`;
  const frameworks = `${appPath}/Contents/Frameworks/`;
  const quitScript = "on run argv\nwith timeout of 5 seconds\ntell application (item 1 of argv) to quit\nend timeout\nend run";
  const list = async () => {
    const { stdout } = await execute("/bin/ps", ["-ww", "-axo", "pid=,stat=,comm="], { timeout: timeoutMs });
    return stdout.split("\n").map(line => line.trim().match(/^(\d+)\s+(\S+)\s+(.*)$/)).filter(Boolean)
      .filter(([, , state, path]) => {
        if (state.startsWith("Z")) return false;
        if (path === main) return true;
        if (!path.startsWith(frameworks)) return false;
        const name = posix.basename(path);
        return /^Pofis Helper(?: \([A-Za-z]+\))?$/.test(name) &&
          path === `${frameworks}${name}.app/Contents/MacOS/${name}`;
      }).map(([, pid, , path]) => ({ pid: Number(pid), main: path === main }));
  };
  const requestQuit = remainingMs =>
    execute("/usr/bin/osascript", ["-e", quitScript, appPath], { timeout: Math.min(timeoutMs, Math.max(100, remainingMs)) });
  const wait = async ({ retryQuit = false, initialError = null } = {}) => {
    const message = "Test paketinin süreçleri kapanmadı.";
    const deadline = Date.now() + timeoutMs;
    let lastQuitAt = Date.now();
    let lastQuitError = initialError;
    let remaining = [];
    try {
      await until(async () => {
        remaining = await list();
        if (remaining.length === 0) return true;
        if (retryQuit && remaining.some(process => process.main) && Date.now() - lastQuitAt >= retryMs) {
          lastQuitAt = Date.now();
          const budget = deadline - lastQuitAt;
          if (budget > 100) {
            try {
              await requestQuit(budget);
              lastQuitError = null;
            } catch (error) {
              lastQuitError = error;
            }
          }
        }
        return false;
      }, timeoutMs, message);
    } catch (error) {
      if (error.message !== message) throw error;
      if (remaining.length === 0) throw lastQuitError || error;
      const pids = remaining.map(({ pid, main }) => `${pid} (${main ? "ana" : "yardımcı"})`).join(", ");
      throw new Error(`${message} Son gözlenen PID’ler: ${pids}`, { cause: lastQuitError || error });
    }
  };
  const close = async ({ force = false } = {}) => {
    try {
      const current = await list();
      if (current.length === 0) return;
      let initialError = null;
      if (current.some(process => process.main)) {
        // Use the installer's native quit request for this exact bundle; retry if LaunchServices drops it under load.
        try { await requestQuit(timeoutMs); }
        catch (error) { initialError = error; }
      }
      await wait({ retryQuit: true, initialError });
    } catch (error) {
      if (!force) throw error;
      // Rescan immediately before signalling: only fixture-owned live paths qualify.
      for (const { pid } of await list()) {
        if (!(await list()).some(process => process.pid === pid)) continue;
        try { kill(pid, "SIGKILL"); }
        catch (error) { if (error.code !== "ESRCH") throw error; }
      }
      await wait();
    }
  };
  return { list, close };
}

module.exports = { fixtureProcesses };
