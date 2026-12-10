const { test, expect } = require("bun:test");
const http = require("node:http");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { mkdtemp, readFile, rm, access } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

function loadInstallerScript(quote) {
  return `
    $ErrorActionPreference='Stop'; $tokens=$null; $errors=$null;
    $ast=[Management.Automation.Language.Parser]::ParseFile(${quote(join(__dirname, "install.ps1"))}, [ref]$tokens, [ref]$errors);
    if ($errors.Count) { throw ($errors | Out-String) }
    foreach ($statement in $ast.EndBlock.Statements) {
      if ($statement -is [Management.Automation.Language.FunctionDefinitionAst]) { . ([scriptblock]::Create($statement.Extent.Text)) }
    }
  `;
}

(process.platform === "win32" ? test : test.skip)("Windows indirmesi yönlendirmeyi izleyip baytları korur; HTTP hatası ve mevcut dosya reddedilir", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pofis-download-"));
  const bytes = Buffer.alloc(1024 * 1024, 0x91);
  const host = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/redirect") return new Response(null, { status: 302, headers: { Location: "/package.zip" } });
    return path === "/package.zip" ? new Response(bytes) : new Response("missing", { status: 404 });
  } });
  const quote = text => "'" + text.replaceAll("'", "''") + "'";
  const base = `http://127.0.0.1:${host.port}`;
  const target = join(directory, "download.zip");
  try {
    await promisify(execFile)(join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"), ["-NoProfile", "-Command", `
      ${loadInstallerScript(quote)}
      Save-Download ([Uri]${quote(base + "/redirect")}) ${quote(target)};
      try { Save-Download ([Uri]${quote(base + "/package.zip")}) ${quote(target)}; throw 'existing file overwritten' }
      catch { if ($_.Exception.Message -notlike 'İndirme tamamlanamadı:*') { throw } }
      try { Save-Download ([Uri]${quote(base + "/missing")}) ${quote(join(directory, "missing.zip"))}; throw 'HTTP error accepted' }
      catch { if ($_.Exception.Message -notlike 'İndirme tamamlanamadı:*') { throw } }
      if (Test-Path -LiteralPath ${quote(join(directory, "missing.zip"))}) { throw 'HTTP error created a file' }
    `], { windowsHide: true, timeout: 15000 });
    expect(await readFile(target)).toEqual(bytes);
  } finally { host.stop(true); await rm(directory, { recursive: true, force: true }); }
}, 20000);

(process.platform === "win32" ? test : test.skip)("Windows indirmesi yarım kalan akışı sürdürür, geçici hataları yineler ve zaman aşımını bildirir", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pofis-download-resilience-"));
  const full = Buffer.alloc(512 * 1024);
  for (let i = 0; i < full.length; i++) full[i] = (i * 31 + 7) & 0xff;
  const counts = new Map();
  const hit = key => {
    const next = (counts.get(key) || 0) + 1;
    counts.set(key, next);
    return next;
  };
  const timers = new Set();
  const server = http.createServer((req, res) => {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    const count = hit(path);
    const range = req.headers.range;
    if (path === "/truncated.zip") {
      if (count === 1) {
        res.writeHead(200, { "Content-Length": String(full.length) });
        res.write(full.subarray(0, 200000), () => req.socket.destroy());
        return;
      }
      expect(range).toBe("bytes=200000-");
      const rest = full.subarray(200000);
      res.writeHead(206, { "Content-Length": String(rest.length), "Content-Range": `bytes 200000-${full.length - 1}/${full.length}` });
      res.end(rest);
      return;
    }
    if (path === "/ignore-range.zip") {
      if (count === 1) {
        res.writeHead(200, { "Content-Length": String(full.length) });
        res.write(full.subarray(0, 128000), () => req.socket.destroy());
        return;
      }
      expect(range).toBe("bytes=128000-");
      res.writeHead(200, { "Content-Length": String(full.length) });
      res.end(full);
      return;
    }
    if (path === "/range-416.zip") {
      if (count === 1) {
        res.writeHead(200, { "Content-Length": String(full.length) });
        res.write(full.subarray(0, 64000), () => req.socket.destroy());
        return;
      }
      if (count === 2) {
        expect(range).toBe("bytes=64000-");
        res.writeHead(416);
        res.end();
        return;
      }
      expect(range).toBeUndefined();
      res.writeHead(200, { "Content-Length": String(full.length) });
      res.end(full);
      return;
    }
    if (path === "/flaky-503.zip") {
      if (count === 1) {
        res.writeHead(503);
        res.end("busy");
        return;
      }
      res.writeHead(200, { "Content-Length": String(full.length) });
      res.end(full);
      return;
    }
    if (path === "/missing-404") {
      res.writeHead(404);
      res.end("missing");
      return;
    }
    if (path === "/stall-once.zip") {
      if (count === 1) {
        res.writeHead(200, { "Content-Length": String(full.length) });
        res.write(full.subarray(0, 4096));
        const timer = setTimeout(() => { timers.delete(timer); res.destroy(); }, 1500);
        timers.add(timer);
        return;
      }
      expect(range).toBe("bytes=4096-");
      const rest = full.subarray(4096);
      res.writeHead(206, { "Content-Length": String(rest.length), "Content-Range": `bytes 4096-${full.length - 1}/${full.length}` });
      res.end(rest);
      return;
    }
    if (path === "/stall-always") {
      res.writeHead(200, { "Content-Length": String(full.length) });
      res.write(full.subarray(0, 1024));
      const timer = setTimeout(() => { timers.delete(timer); res.destroy(); }, 1500);
      timers.add(timer);
      return;
    }
    if (path === "/oversize.zip") {
      res.writeHead(200, { "Content-Length": String(full.length + 16) });
      res.end(Buffer.concat([full, Buffer.alloc(16, 0xaa)]));
      return;
    }
    if (path === "/bad-redirect") {
      res.writeHead(302, { Location: "http://example.com/evil.zip" });
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const quote = text => "'" + text.replaceAll("'", "''") + "'";
  const base = `http://127.0.0.1:${server.address().port}`;
  const truncatedOut = join(directory, "truncated.zip");
  const ignoreRangeOut = join(directory, "ignore-range.zip");
  const range416Out = join(directory, "range-416.zip");
  const flakyOut = join(directory, "flaky.zip");
  const stallOnceOut = join(directory, "stall-once.zip");
  const stallAlwaysOut = join(directory, "stall-always.zip");
  const missingOut = join(directory, "missing-404.zip");
  const oversizeOut = join(directory, "oversize.zip");
  const badRedirectOut = join(directory, "bad-redirect.zip");
  try {
    await promisify(execFile)(join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"), ["-NoProfile", "-Command", `
      ${loadInstallerScript(quote)}
      $size = ${full.length};
      Save-Download ([Uri]${quote(base + "/truncated.zip")}) ${quote(truncatedOut)} $size 5 10;
      Save-Download ([Uri]${quote(base + "/ignore-range.zip")}) ${quote(ignoreRangeOut)} $size 5 10;
      Save-Download ([Uri]${quote(base + "/range-416.zip")}) ${quote(range416Out)} $size 5 10;
      Save-Download ([Uri]${quote(base + "/flaky-503.zip")}) ${quote(flakyOut)} $size 5 10;
      Save-Download ([Uri]${quote(base + "/stall-once.zip")}) ${quote(stallOnceOut)} $size 5 10 1000 250;

      foreach ($case in @(
        @{ Path='/missing-404'; Target=${quote(missingOut)}; Size=0; Attempts=5; ReadTimeout=1000; Pattern='İndirme tamamlanamadı: /missing-404 (HTTP 404)' },
        @{ Path='/stall-always'; Target=${quote(stallAlwaysOut)}; Size=$size; Attempts=2; ReadTimeout=200; Pattern='İndirme tamamlanamadı: /stall-always (zaman aşımı)*' },
        @{ Path='/oversize.zip'; Target=${quote(oversizeOut)}; Size=$size; Attempts=5; ReadTimeout=1000; Pattern='İndirme tamamlanamadı: /oversize.zip (*boyut*)' },
        @{ Path='/bad-redirect'; Target=${quote(badRedirectOut)}; Size=$size; Attempts=5; ReadTimeout=1000; Pattern='İndirme tamamlanamadı: /bad-redirect (*HTTPS*)' }
      )) {
        $failed = $false
        try {
          Save-Download ([Uri](${quote(base)} + $case.Path)) $case.Target $case.Size $case.Attempts 10 1000 $case.ReadTimeout
        } catch {
          $failed = $true
          if ($_.Exception.Message -notlike $case.Pattern) {
            throw "Beklenen hata deseni '$($case.Pattern)', gelen: '$($_.Exception.Message)'"
          }
        }
        if (-not $failed) { throw "Hata bekleniyordu: $($case.Path)" }
        if ((Test-Path -LiteralPath $case.Target) -or (Test-Path -LiteralPath ($case.Target + '.part'))) {
          throw "Hata sonrası dosya bırakıldı: $($case.Target)"
        }
      }
    `], { windowsHide: true, timeout: 25000 });
    for (const file of [truncatedOut, ignoreRangeOut, range416Out, flakyOut, stallOnceOut]) {
      expect(await readFile(file)).toEqual(full);
      await expect(access(`${file}.part`)).rejects.toHaveProperty("code", "ENOENT");
    }
    expect(counts.get("/truncated.zip")).toBe(2);
    expect(counts.get("/ignore-range.zip")).toBe(2);
    expect(counts.get("/range-416.zip")).toBe(3);
    expect(counts.get("/flaky-503.zip")).toBe(2);
    expect(counts.get("/stall-once.zip")).toBe(2);
    expect(counts.get("/missing-404")).toBe(1);
    expect(counts.get("/stall-always")).toBe(2);
    expect(counts.get("/oversize.zip")).toBe(1);
    expect(counts.get("/bad-redirect")).toBe(1);
  } finally {
    for (const timer of timers) clearTimeout(timer);
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}, 30000);
