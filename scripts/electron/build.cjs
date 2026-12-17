const { spawn } = require("node:child_process");
const { cp, rm } = require("node:fs/promises");
const { join, resolve } = require("node:path");
const { ensureStandaloneExternals } = require("./standalone.cjs");

async function build() {
  const root = resolve(__dirname, "../..");
  // Next can retain files from a previous standalone build.
  await rm(join(root, ".next", "standalone"), { recursive: true, force: true });
  await new Promise((resolve, reject) => {
    // SWC runs on the build host; the resulting server contains portable JS and assets.
    const child = spawn(process.execPath, ["--bun", join(root, "node_modules", "next", "dist", "bin", "next"), "build"], {
      cwd: root, stdio: "inherit", env: { ...process.env, POFIS_STANDALONE: "1", POFIS_DESKTOP_BUILD: "1" },
    });
    child.once("error", reject);
    child.once("exit", code => code === 0 ? resolve() : reject(new Error(`Next.js derlemesi başarısız (${code}).`)));
  });
  if (process.platform === "darwin") await require("./macos.cjs").buildNotificationPermission(join(root, ".next"), process.arch);
  const standalone = join(root, ".next", "standalone");
  const [, , , copied] = await Promise.all([
    require("./build-notifications.cjs").buildNotifications(standalone),
    cp(join(root, "public"), join(standalone, "public"), { recursive: true }),
    cp(join(root, ".next", "static"), join(standalone, ".next", "static"), { recursive: true }),
    ensureStandaloneExternals(root, standalone),
  ]);
  if (copied.length > 0) {
    console.log(`Standalone eksik çalışma zamanı dosyaları tamamlandı: ${copied.length}`);
  }
}

build().catch(error => { console.error(error.message); process.exitCode = 1; });
