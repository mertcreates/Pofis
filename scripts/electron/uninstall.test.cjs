const { test, expect } = require("bun:test");
const { execFile: execute } = require("./exec-file.cjs");
const { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink } = require("node:fs/promises");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");
const windowsTest = process.platform === "win32" ? test : test.skip;
const quote = text => "'" + text.replaceAll("'", "''") + "'";
const helper = resolve(__dirname, "../../electron/uninstall.ps1");
const powershell = join(process.env.SystemRoot || "", "System32/WindowsPowerShell/v1.0/powershell.exe");
const run = script => execute(powershell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command",
  "$ErrorActionPreference='Stop'; " + script], { timeout: 25000, windowsHide: true });
// Allow one shared PowerShell invocation plus fixture setup/cleanup on Windows runners.
const testTimeout = 40000;

windowsTest("sürüm temizliği etkin sürümü korur; junction, bilinmeyen klasör ve yabancı kısayolu reddeder", async () => {
  const temp = await mkdtemp(join(tmpdir(), "pofis-uninstall-suite-"));
  const cleanupRoot = join(temp, "cleanup-installed");
  const keep = "a".repeat(32), old = "b".repeat(32);
  const profile = join(temp, "profile.txt");
  const boundaryRoot = join(temp, "boundary-installed");
  const outside = join(temp, "outside");
  const candidate = join(boundaryRoot, "versions", "c".repeat(32));
  const unknownDir = join(boundaryRoot, "versions", "unknown");
  const uninstallRoot = join(temp, "shortcut-installed");
  const shortcut = join(temp, "Pofis.lnk");
  const version = "d".repeat(32);
  const marker = join(uninstallRoot, "versions", version, "keep.txt");
  try {
    await Promise.all([
      mkdir(join(cleanupRoot, "versions", keep), { recursive: true }),
      mkdir(join(cleanupRoot, "versions", old), { recursive: true }),
      mkdir(join(boundaryRoot, "versions"), { recursive: true }),
      mkdir(outside),
      mkdir(join(uninstallRoot, "versions", version), { recursive: true }),
    ]);
    await Promise.all([
      writeFile(join(cleanupRoot, "versions", keep, "runtime.txt"), keep),
      writeFile(join(cleanupRoot, "versions", old, "runtime.txt"), old),
      writeFile(profile, "session"),
      writeFile(join(outside, "keep.txt"), "keep"),
      symlink(outside, candidate, "junction"),
      writeFile(marker, "keep"),
      writeFile(join(uninstallRoot, "installed.json"), JSON.stringify({
        schemaVersion: 1,
        installRoot: uninstallRoot, shortcutPath: shortcut,
        registryPath: "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Pofis-" + version,
      })),
    ]);

    // Load helper AST once and run each scenario in its own child scope to share one PowerShell startup.
    const { stdout } = await run(`
$helperScript = [scriptblock]::Create([IO.File]::ReadAllText(${quote(helper)}))
function Assert([bool]$Value, [string]$Message = 'assertion failed') { if (-not $Value) { throw $Message } }
& {
  . $helperScript
  Remove-PofisVersions ${quote(cleanupRoot)} ${quote(keep)}
  Write-Output 'PASS cleanup'
}
& {
  . $helperScript
  $threw = $false
  try { Remove-PofisVersions ${quote(boundaryRoot)} '' }
  catch { Assert ($_.Exception.Message -like '*Kurulum dizini*') $_.Exception.Message; $threw = $true }
  Assert $threw 'expected junction rejection'
  [IO.Directory]::Delete(${quote(candidate)})
  [IO.Directory]::CreateDirectory(${quote(unknownDir)}) | Out-Null
  $threw = $false
  try { Remove-PofisVersions ${quote(boundaryRoot)} '' }
  catch { Assert ($_.Exception.Message -like '*beklenmeyen dosya*') $_.Exception.Message; $threw = $true }
  Assert $threw 'expected unknown dir rejection'
  Write-Output 'PASS boundaries'
}
& {
  . $helperScript
  $shell = New-Object -ComObject WScript.Shell
  $link = $shell.CreateShortcut(${quote(shortcut)})
  $link.TargetPath = $PSHOME + '\\powershell.exe'
  $link.Save()
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($shell)
  $threw = $false
  try { Uninstall-Pofis ${quote(uninstallRoot)} -Confirmed }
  catch { Assert ($_.Exception.Message -like '*bir uygulamaya ait*') $_.Exception.Message; $threw = $true }
  Assert $threw 'expected shortcut rejection'
  Write-Output 'PASS shortcut'
}
`);
    expect(stdout).toContain("PASS cleanup");
    expect(stdout).toContain("PASS boundaries");
    expect(stdout).toContain("PASS shortcut");
    expect(await readdir(join(cleanupRoot, "versions"))).toEqual([keep]);
    expect(await readFile(profile, "utf8")).toBe("session");
    expect(await readFile(join(outside, "keep.txt"), "utf8")).toBe("keep");
    expect(await readdir(join(boundaryRoot, "versions"))).toEqual(["unknown"]);
    expect(await readFile(marker, "utf8")).toBe("keep");
  } finally { await rm(temp, { recursive: true, force: true }); }
}, testTimeout);
