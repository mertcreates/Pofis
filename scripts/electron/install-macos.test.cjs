const { test, expect } = require("bun:test");
const http = require("node:http");
const { existsSync } = require("node:fs");
const { execFile: execute } = require("./exec-file.cjs");
const { mkdtemp, writeFile, readFile, rm, access } = require("node:fs/promises");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");
const { UNIX_INSTALL_COMMAND } = require("./install-command.cjs");
const bash = process.platform === "darwin" ? "/bin/bash" : process.env.POFIS_TEST_BASH;
const shellTest = bash ? test.concurrent : test.skip;
const windowsCurl = process.platform === "win32" && process.env.SystemRoot
  ? join(process.env.SystemRoot, "System32/curl.exe") : null;
const curlTest = bash && (process.platform === "darwin" || (windowsCurl && existsSync(windowsCurl))) ? test.concurrent : test.skip;
const installer = resolve(__dirname, "install-macos.sh");
// Windows has the bundled Git shell; native macOS tests use /bin/bash unchanged.
const localCommand = script => process.platform === "win32"
  ? script.replaceAll("/bin/bash", "'" + bash.replaceAll("\\", "/") + "'") : script;
const command = (code, args = []) => execute(bash, ["-c", 'source "$1"; ' + code, "pofis-test", installer, ...args]);

const closeFixture = `
running=42; prompts=0; closes=0; kills=0
running_pids() { printf '%s' "$running"; }
wait_closed() { [[ -z "$running" ]]; }
request_close() { closes=$((closes + 1)); running=''; }
force_close() { kills=$((kills + 1)); running=''; }
`;

shellTest("macOS installer kapanış onayları, sürüm, arşiv yolu, HTTPS sınırı, başlangıç hatası ve aktivasyonu izole alt kabuklarda doğrular", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pofis-mac-unit-"));
  const posixDir = directory.replaceAll("\\", "/");
  try {
    const { stdout } = await command(`
      set -euo pipefail
      dir="$2"
      assert_fail() {
        local label="$1" pattern="$2" err
        err="$dir/err-$label.txt"
        if "$3" > /dev/null 2>"$err"; then
          printf 'unexpected success: %s\\n' "$label" >&2
          return 1
        fi
        if [[ -n "$pattern" ]] && ! grep -q "$pattern" "$err"; then
          printf 'missing pattern %s in %s: %s\\n' "$pattern" "$label" "$(cat "$err")" >&2
          return 1
        fi
      }

      # Kapanış onayları ve süreç sınırı (her senaryo yalıtılmış alt kabukta)
      (
        ${closeFixture}
        ! close_for_update 2>"$dir/unattended.err"
        grep -q "Onay alınamadı" "$dir/unattended.err"
      )
      (
        ${closeFixture}
        confirm_close() { prompts=$((prompts + 1)); return 1; }
        ! close_for_update 2>/dev/null
        [[ "$running" == 42 && "$prompts" == 1 && "$closes" == 0 && "$kills" == 0 ]]
      )
      (
        ${closeFixture}
        confirm_close() { prompts=$((prompts + 1)); return 0; }
        close_for_update
        [[ -z "$running" && "$prompts" == 1 && "$closes" == 1 && "$kills" == 0 ]]
        confirm_close() { return 1; }
        close_for_update
      )
      (
        ${closeFixture}
        request_close() { closes=$((closes + 1)); return 1; }
        confirm_close() { prompts=$((prompts + 1)); [[ "$prompts" == 1 ]]; }
        ! close_for_update 2>/dev/null
        [[ "$running" == 42 && "$prompts" == 2 && "$closes" == 1 && "$kills" == 0 ]]
      )
      (
        ${closeFixture}
        request_close() { closes=$((closes + 1)); }
        confirm_close() { prompts=$((prompts + 1)); return 0; }
        close_for_update
        [[ -z "$running" && "$prompts" == 2 && "$kills" == 1 ]]
        running=42
        force_close() { kills=$((kills + 1)); }
        ! close_for_update 2>/dev/null
        [[ "$running" == 42 && "$kills" == 2 ]]
      )
      (
        running_pids() { return 1; }
        confirm_close() { exit 99; }
        ! close_for_update 2>/dev/null
      )

      # Sürüm denetimi
      (
        valid_version 1.2.3
        valid_version 1.10.0
        older 1.9.9 1.10.0
        ! older 1.10.0 1.9.9
        ! older 1.0.0 1.0.0
        for v in "01.2.3" "1.2" "1.2.3-beta" "-1.2.3" "9999999.0.0" $'1.2.3\\n'; do
          ! valid_version "$v"
        done
      )

      # Arşiv yolları
      (
        entries="$dir/entries.txt"
        printf 'Pofis.app/Contents/MacOS/Pofis\n__MACOSX/Pofis.app/._Contents\n' > "$entries"
        assert_archive_paths "$entries"
        for bad in "../escape" "/Pofis.app/Contents/a" "Pofis.app/../escape" "Pofis.app/./a" "other.app/a" 'Pofis.app/a\\b'; do
          printf '%s\n' "$bad" > "$entries"
          ! assert_archive_paths "$entries" 2>/dev/null
        done
      )

      # Güvensiz adresler
      (
        for url in "http://example.com/package.zip" "file:///tmp/package.zip" "ftp://example.com/package.zip"; do
          ! download "$url" /dev/null 2>"$dir/url.err"
          grep -q "HTTPS" "$dir/url.err"
        done
      )

      # Başlangıç hatası ve requestId doğrulaması
      (
        json() {
          case "$2" in
            schemaVersion) echo 1 ;;
            requestId) echo request ;;
            version) echo 1.2.3 ;;
            status) echo error ;;
            message) echo "Pofis sunucusu kapandı (kod: 23)." ;;
          esac
        }
        ! assert_startup_result ignored request 1.2.3 2>"$dir/startup1.err"
        grep -q "Pofis sunucusu kapandı (kod: 23)" "$dir/startup1.err"
        ! assert_startup_result ignored other 1.2.3 2>"$dir/startup2.err"
        grep -q "açılış sonucu doğrulanamadı" "$dir/startup2.err"
      )

      # Geçici sürüm temizliği
      (
        install_root="$dir/cleanup-valid"
        keep="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        old="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
        mkdir -p "$install_root/versions/$keep" "$install_root/versions/$old"
        clear_staging_versions
        [[ ! -e "$install_root/versions/$keep" && ! -e "$install_root/versions/$old" ]]

        install_root="$dir/cleanup-unknown"
        mkdir -p "$install_root/versions/unknown"
        ! clear_staging_versions 2>/dev/null
        [[ -d "$install_root/versions/unknown" ]]
      )

      # Paket aktivasyonu ve geri alma
      (
        base="$dir/activate-ok"
        install_root="$base"; work="$base/download"; stage="$base/versions/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"; app_path="$base/Applications/Pofis.app"
        mkdir -p "$work" "$stage/Pofis.app" "$app_path" "$install_root/versions"
        echo old > "$app_path/version"; echo new > "$stage/Pofis.app/version"; echo manifest > "$work/manifest.json"
        activate
        [[ "$(cat "$app_path/version")" == new && "$(cat "$stage/previous.app/version")" == old && "$switching" == false ]]
        clear_staging_versions
        [[ ! -e "$stage" && ! -L "$app_path" ]]
      )
      (
        base="$dir/activate-fail"
        install_root="$base/missing"; work="$base/download"; stage="$base/versions/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"; app_path="$base/Applications/Pofis.app"
        mkdir -p "$work" "$stage/Pofis.app" "$app_path"
        echo old > "$app_path/version"; echo new > "$stage/Pofis.app/version"; echo manifest > "$work/manifest.json"
        ! activate 2>/dev/null
        [[ "$(cat "$app_path/version")" == old && "$(cat "$stage/Pofis.app/version")" == new ]]
      )
      (
        base="$dir/activate-trap"
        install_root="$base"; work="$base/download"; stage="$base/versions/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"; app_path="$base/Applications/Pofis.app"
        mkdir -p "$work" "$stage/Pofis.app" "$app_path"
        echo old > "$app_path/version"; echo new > "$stage/Pofis.app/version"; echo manifest > "$work/manifest.json"
        set +e
        (
          locked=false; switching=true
          mv "$app_path" "$stage/previous.app"
          mv "$stage/Pofis.app" "$app_path"
          trap cleanup EXIT
          exit 143
        )
        rc=$?
        set -e
        [[ "$rc" -eq 143 && "$(cat "$app_path/version")" == old ]]
      )
      printf 'PASS: all subshells\n'
    `, [posixDir]);
    expect(stdout).toContain("PASS: all subshells");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

shellTest("kısa kurulum komutu installer argümanlarını ve hata kodunu korur", async () => {
  const host = Bun.serve({ hostname: "127.0.0.1", port: 0,
    fetch: () => new Response('printf "%s" "$1"; exit 23\n') });
  try {
    const script = UNIX_INSTALL_COMMAND.replace("https://pofis.app/install.sh", `http://127.0.0.1:${host.port}/install.sh`) + ' -s -- "iki kelime"';
    const failure = await execute(bash, ["-c", localCommand(script)]).then(() => null, error => error);
    expect(failure?.code).toBe(23);
    expect(failure?.stdout).toBe("iki kelime");
    expect(failure?.stderr).not.toContain("indirilemedi");
  } finally { host.stop(true); }
});

shellTest("macOS indirmesi paket ve manifest bayraklarını ayırır; zaman aşımı, HTTP/2 ve HTTP hatalarını işler", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pofis-mac-download-stub-"));
  const posixDir = directory.replaceAll("\\", "/");
  try {
    await command(`
      dir="$2"
      log="$dir/calls.log"
      sleeps="$dir/sleeps.log"
      count_file="$dir/count"
      find_out() {
        local prev=""
        for arg in "$@"; do
          if [[ "$prev" == --output ]]; then printf '%s' "$arg"; return; fi
          prev="$arg"
        done
      }
      next_attempt() {
        local n=0
        if [[ -f "$count_file" ]]; then n="$(cat "$count_file")"; fi
        n=$((n + 1))
        printf '%s' "$n" > "$count_file"
        printf '%s' "$n"
      }
      sleep_retry() { printf '%s\n' "$1" >> "$sleeps"; }
      curl_fetch() {
        local out
        out="$(find_out "$@")"
        printf '%s\n' "$*" >> "$log"
        printf 'ok' > "$out"
        printf '200'
      }
      download "https://pofis.app/latest.json" "$dir/manifest.json"
      download "https://pofis.app/Pofis.zip" "$dir/package.zip" package
      calls="$(cat "$log")"
      [[ "$calls" == *"--max-time 60"* ]]
      [[ "$calls" == *"--speed-limit 1024 --speed-time 90 --max-time 1800"* ]]
      [[ "$calls" != *"--max-time 180 "* && "$calls" != *"--max-time 180"$'\n'* ]]
      [[ "$calls" == *"-A Pofis-Installer/1.1"* ]]

      # HTTP/2 stream error (92) retries with --http1.1
      : > "$count_file"; : > "$log"; : > "$sleeps"
      curl_fetch() {
        local n; n="$(next_attempt)"
        printf '%s\n' "$*" >> "$log"
        if (( n == 1 )); then printf '000'; return 92; fi
        local out; out="$(find_out "$@")"; printf 'http1-ok' > "$out"; printf '200'
      }
      download "https://pofis.app/Pofis.zip" "$dir/http2.zip" package
      [[ "$(cat "$count_file")" == 2 && "$(cat "$dir/http2.zip")" == http1-ok ]]
      [[ "$(tail -n 1 "$log")" == *"--http1.1"* ]]
      [[ "$(cat "$sleeps")" == "2" ]]

      # Transient 503 retries and succeeds
      : > "$count_file"; : > "$log"; : > "$sleeps"
      curl_fetch() {
        local n; n="$(next_attempt)"
        printf '%s\n' "$*" >> "$log"
        if (( n == 1 )); then printf '503'; return 22; fi
        local out; out="$(find_out "$@")"; printf 'recovered' > "$out"; printf '200'
      }
      download "https://pofis.app/Pofis.zip" "$dir/flaky.zip" package
      [[ "$(cat "$count_file")" == 2 && "$(cat "$dir/flaky.zip")" == recovered ]]

      # Non-retryable 404 fails on first attempt without sleep
      : > "$count_file"; : > "$sleeps"
      curl_fetch() { next_attempt > /dev/null; printf '404'; return 22; }
      err="$(download "https://pofis.app/missing.zip" "$dir/missing.zip" package 2>&1 || true)"
      [[ "$(cat "$count_file")" == 1 && ! -s "$sleeps" && "$err" == *"HTTP 404"* && ! -e "$dir/missing.zip" ]]

      # Repeated timeout (28) exhausts 5 attempts and reports timeout
      : > "$count_file"; : > "$sleeps"
      curl_fetch() {
        next_attempt > /dev/null
        local out; out="$(find_out "$@")"; printf 'partial' >> "$out"
        printf '000'; return 28
      }
      err="$(download "https://pofis.app/slow.zip" "$dir/slow.zip" package 2>&1 || true)"
      [[ "$(cat "$count_file")" == 5 && "$err" == *"zaman aşımı"* && ! -e "$dir/slow.zip" ]]
      [[ "$(tr '\n' ' ' < "$sleeps")" == "2 4 8 16 " ]]
    `, [posixDir]);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

curlTest("macOS indirmesi gerçek curl ile yarım dosyayı sürdürür, Range yoksayıldığında sıfırlar ve HTTP hatasını bildirir", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pofis-mac-curl-"));
  const full = Buffer.alloc(128 * 1024);
  for (let i = 0; i < full.length; i++) full[i] = (i * 17 + 3) & 0xff;
  const counts = new Map();
  const hit = key => {
    const next = (counts.get(key) || 0) + 1;
    counts.set(key, next);
    return next;
  };
  const server = http.createServer((req, res) => {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    const count = hit(path);
    const range = req.headers.range;
    if (path === "/truncated") {
      if (count === 1) {
        res.writeHead(200, { "Content-Length": String(full.length) });
        res.write(full.subarray(0, 32768), () => req.socket.destroy());
        return;
      }
      expect(range).toBe("bytes=32768-");
      const rest = full.subarray(32768);
      res.writeHead(206, { "Content-Length": String(rest.length), "Content-Range": `bytes 32768-${full.length - 1}/${full.length}` });
      res.end(rest);
      return;
    }
    if (path === "/ignore-range") {
      if (count === 1) {
        res.writeHead(200, { "Content-Length": String(full.length) });
        res.write(full.subarray(0, 16384), () => req.socket.destroy());
        return;
      }
      if (count === 2) {
        expect(range).toBe("bytes=16384-");
        res.writeHead(200, { "Content-Length": String(full.length) });
        res.end(full);
        return;
      }
      expect(range).toBeUndefined();
      res.writeHead(200, { "Content-Length": String(full.length) });
      res.end(full);
      return;
    }
    if (path === "/range-416") {
      if (count === 1) {
        res.writeHead(200, { "Content-Length": String(full.length) });
        res.write(full.subarray(0, 8192), () => req.socket.destroy());
        return;
      }
      if (count === 2) {
        expect(range).toBe("bytes=8192-");
        res.writeHead(416);
        res.end();
        return;
      }
      expect(range).toBeUndefined();
      res.writeHead(200, { "Content-Length": String(full.length) });
      res.end(full);
      return;
    }
    if (path === "/flaky-503") {
      if (count === 1) {
        res.writeHead(503);
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Length": String(full.length) });
      res.end(full);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const curlOverride = process.platform === "win32"
    ? `curl_fetch() { '/c/Windows/System32/curl.exe' "$@"; }; ` : "";
  const out = name => join(directory, name).replaceAll("\\", "/");
  try {
    const { stdout } = await command(`${curlOverride}sleep_retry() { :; }
      download "$2/truncated" "$3" package
      download "$2/ignore-range" "$4" package
      download "$2/range-416" "$5" package
      download "$2/flaky-503" "$6" package
      set +e
      download "$2/missing-404" "$7" package 2>"$8"
      rc=$?
      set -e
      printf 'MISSING_CODE=%d\n' "$rc"
    `, [base, out("truncated.zip"), out("ignore.zip"), out("416.zip"), out("503.zip"), out("missing.zip"), out("missing.err")]);
    expect(stdout).toContain("MISSING_CODE=1");
    expect(await readFile(join(directory, "missing.err"), "utf8")).toContain("İndirme tamamlanamadı (HTTP 404)");
    for (const name of ["truncated.zip", "ignore.zip", "416.zip", "503.zip"]) {
      expect(await readFile(join(directory, name))).toEqual(full);
    }
    await expect(access(join(directory, "missing.zip"))).rejects.toHaveProperty("code", "ENOENT");
    expect(counts.get("/truncated")).toBe(2);
    expect(counts.get("/ignore-range")).toBe(3);
    expect(counts.get("/range-416")).toBe(3);
    expect(counts.get("/flaky-503")).toBe(2);
    expect(counts.get("/missing-404")).toBe(1);
  } finally {
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}, 20000);
