const { test, expect } = require("bun:test");
const { execFile } = require("./exec-file.cjs");
const { createHash } = require("node:crypto");
const { mkdtemp, mkdir, writeFile, readFile, access, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { version } = require("../../package.json");
const { readChangelog } = require("./prepare-site.cjs");
const { assertVersion } = require("./ci-build.cjs");
const { assertManifest, assertPublicChanges, assertNoDowngrade, verifyDownload, writeVerifiedDownload, targetFor,
  readAsset, recover, releaseBody, assertRelease, cleanupDraft, verifyLiveOnce, beginRelease } = require("./publish.cjs");

test("yayın doğrulamaları sürüm, hedef manifesti, public dosya sınırları ve sürüm yükseltme kurallarını uygular", () => {
  {
    expect(() => assertVersion("1.2.3", "1.2.3")).not.toThrow();
    for (const bad of ["01.2.3", "v1.2.3", "1.2.3-beta", "1.2.4", "1.2.3\n"]) {
      expect(() => assertVersion(bad, "1.2.3")).toThrow();
    }
    expect(() => assertVersion("9007199254740992.0.0", "9007199254740992.0.0")).toThrow();
    expect(() => assertVersion("1.2.3\n", "1.2.3\n")).toThrow();
  }
  {
    const issues = [];
    const mustThrow = (label, fn) => {
      try { fn(); issues.push(`${label}: hata bekleniyordu`); } catch {}
    };
    for (const id of ["win32-x64", "darwin-arm64", "darwin-x64", "linux-x64"]) {
      const { platform, arch, archiveExtension } = targetFor(id);
      const manifest = { schemaVersion: 1, platform, arch, version: "1.2.3", size: 50,
        sha256: "a".repeat(64),
        url: `https://github.com/mertcreates/pofis-landing/releases/download/v1.2.3/Pofis-1.2.3-${id}.${archiveExtension}` };
      assertManifest(manifest, "1.2.3", id);
      assertManifest({ ...manifest, size: 2 ** 31 - 1 }, "1.2.3", id);
      for (const invalid of [{ url: "https://example.com/package.zip" }, { size: 0 }, { size: 2 ** 31 },
        { version: "1.2.4" }, { arch: "ia32" }, { sha256: "bad" }]) {
        mustThrow(`${id} ${JSON.stringify(invalid)}`, () => assertManifest({ ...manifest, ...invalid }, "1.2.3", id));
      }
      for (const badVersion of ["01.2.3", "9007199254740992.0.0", "1.2.3\n"]) {
        const url = `https://github.com/mertcreates/pofis-landing/releases/download/v${badVersion}/Pofis-${badVersion}-${id}.${archiveExtension}`;
        mustThrow(`${id} v=${JSON.stringify(badVersion)}`, () => assertManifest({ ...manifest, version: badVersion, url }, badVersion, id));
      }
    }
    expect(issues).toEqual([]);
    expect(() => targetFor("linux-arm64")).toThrow();
  }
  {
    expect(() => assertPublicChanges(["public/install.ps1", "public/install.sh", "public/releases/windows/latest.json",
      "public/releases/macos/arm64/latest.json", "public/releases/macos/x64/latest.json"])).not.toThrow();
    for (const path of ["src/app/page.tsx", ".env", "public/source.zip", "package.json", "../Pofis/secret"]) {
      expect(() => assertPublicChanges([path])).toThrow();
    }
  }
  {
    expect(() => assertNoDowngrade("1.9.0", "1.10.0")).not.toThrow();
    expect(() => assertNoDowngrade("1.10.0", "1.10.0")).not.toThrow();
    expect(() => assertNoDowngrade("1.10.0", "1.9.9")).toThrow();
    expect(() => assertNoDowngrade("2.0.0", "1.99.99")).toThrow();
  }
});

test("indirme doğrulama, diske güvenli yazma ve octet-stream asset okuma sözleşmesi korunur", async () => {
  {
    const bytes = Buffer.from("gerçek indirme bütünlüğü");
    const manifest = { size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
    const saved = [];
    await verifyDownload(new Response(bytes), manifest, chunk => saved.push(Buffer.from(chunk)));
    expect(Buffer.concat(saved)).toEqual(bytes);
    await expect(verifyDownload(new Response(bytes.subarray(1)), manifest)).rejects.toThrow();
    await expect(verifyDownload(new Response(Buffer.concat([bytes, bytes])), manifest)).rejects.toThrow();
    await expect(verifyDownload(new Response(Buffer.alloc(bytes.length)), manifest)).rejects.toThrow();
    await expect(verifyDownload(new Response("", { status: 404 }), manifest)).rejects.toThrow();
  }
  {
    const directory = await mkdtemp(join(tmpdir(), "pofis-write-verified-"));
    const chunks = [Buffer.alloc(70 * 1024, 0x41), Buffer.alloc(70 * 1024, 0x42), Buffer.from("son-parca")];
    const full = Buffer.concat(chunks);
    const manifest = { size: full.length, sha256: createHash("sha256").update(full).digest("hex") };
    const streamFrom = parts => new ReadableStream({
      start(controller) {
        for (const part of parts) controller.enqueue(part);
        controller.close();
      },
    });
    const okPath = join(directory, "valid.zip");
    const badPath = join(directory, "corrupt.zip");
    try {
      await writeVerifiedDownload(new Response(streamFrom(chunks)), manifest, okPath);
      expect(await readFile(okPath)).toEqual(full);
      const corrupt = Buffer.from(full);
      corrupt[0] ^= 0xff;
      await expect(writeVerifiedDownload(new Response(streamFrom([corrupt.subarray(0, 4096), corrupt.subarray(4096)])), manifest, badPath))
        .rejects.toThrow("SHA-256");
      await expect(access(badPath)).rejects.toHaveProperty("code", "ENOENT");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
  {
    const previousFetch = globalThis.fetch;
    const token = process.env.GH_TOKEN;
    process.env.GH_TOKEN = "isolated-test-token";
    const manifest = { version: "1.2.3" };
    try {
      globalThis.fetch = async (url, options) => {
        expect(url).toBe("https://api.github.com/repos/mertcreates/pofis-landing/releases/assets/42");
        expect(options.headers.Accept).toBe("application/octet-stream");
        return Response.json(manifest);
      };
      const release = { assets: [{ name: "manifest.json", id: 42, state: "uploaded" }] };
      expect(await readAsset(release, "manifest.json")).toEqual(manifest);
      expect(await readAsset(release, "manifest.json", true)).toBeInstanceOf(Response);
      await expect(readAsset(release, "missing.json")).rejects.toThrow();
    } finally {
      globalThis.fetch = previousFetch;
      if (token === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = token;
    }
  }
});

test("release doğrulama, tekrar çalıştırma ve eksik asset koruması kaynak commit ve notları korur", async () => {
  {
    const previousFetch = globalThis.fetch;
    let called = false;
    try {
      globalThis.fetch = async () => { called = true; throw new Error("Ağ çağrısı beklenmiyordu"); };
      const assets = [{ name: "Pofis-1.2.3-darwin-arm64.zip", id: 42, state: "uploaded" }];
      await expect(recover("1.2.3", "darwin-arm64", { draft: true, assets }, false)).rejects.toThrow("eksik");
      await expect(recover("1.2.3", "darwin-arm64", { draft: false, assets })).rejects.toThrow("eksik");
      expect(called).toBe(false);
    } finally { globalThis.fetch = previousFetch; }
  }
  {
    const previous = process.env.GITHUB_SHA;
    try {
      process.env.GITHUB_SHA = "a".repeat(40);
      const release = { tag_name: "v1.2.3", body: releaseBody("1.2.3", "Katalog notları.") };
      expect(() => assertRelease(release, "1.2.3")).not.toThrow();
      release.body = release.body.replace("Katalog notları.", "Elle düzeltilmiş sürüm notları.");
      expect(() => assertRelease(release, "1.2.3")).not.toThrow();
      expect(() => assertRelease({ ...release, tag_name: "v1.2.4" }, "1.2.3")).toThrow("kaynak commit");
      expect(() => assertRelease({ ...release, body: "metadata yok" }, "1.2.3")).toThrow("kaynak commit");
      process.env.GITHUB_SHA = "b".repeat(40);
      expect(() => assertRelease(release, "1.2.3")).toThrow();
    } finally {
      if (previous === undefined) delete process.env.GITHUB_SHA; else process.env.GITHUB_SHA = previous;
    }
  }
  {
    const previousFetch = globalThis.fetch;
    const token = process.env.GH_TOKEN;
    const sha = process.env.GITHUB_SHA;
    const { stdout } = await execFile("git", ["rev-parse", "HEAD"], { cwd: join(__dirname, "../.."), windowsHide: true });
    process.env.GH_TOKEN = "isolated-test-token";
    process.env.GITHUB_SHA = stdout.trim();
    const entry = (await readChangelog(version))[0];
    let releases = Array.from({ length: 100 }, () => ({ tag_name: "v0.0.0" }));
    const calls = [];
    try {
      globalThis.fetch = async (url, options) => {
        calls.push([url, options.method]);
        if (options.method === "POST") {
          const draft = JSON.parse(options.body);
          expect(draft.tag_name).toBe(`v${version}`);
          expect(draft.draft).toBe(true);
          for (const [group, title] of [["features", "Yenilikler"], ["fixes", "Düzeltmeler"], ["maintenance", "Bakım"]]) {
            if (!entry[group]) continue;
            expect(draft.body).toContain(`## ${title}\n\n`);
            for (const note of entry[group]) {
              const text = note.trim().replace(/\s*\r?\n\s*/g, " ").replaceAll("&", "&amp;")
                .replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/[\\`*_[\]()!#]/g, "\\$&");
              expect(draft.body).toContain(`- ${text}`);
            }
          }
          expect(draft.body).toContain(`Kaynak commit: ${process.env.GITHUB_SHA}`);
          releases = [{ ...draft, body: draft.body.replace(`Pofis ${version}\n\n`, `Pofis ${version}\n\nİncelenmiş notlar.\n\n`) }];
          return Response.json(draft);
        }
        const page = Number(new URL(url).searchParams.get("page"));
        return Response.json(releases.slice((page - 1) * 100, page * 100));
      };
      await beginRelease(version);
      await beginRelease(version);
      expect(calls.some(([url]) => url.endsWith("page=2"))).toBe(true);
      expect(releases[0].body).toContain("İncelenmiş notlar.");
      expect(calls.filter(([, method]) => method === "POST")).toHaveLength(1);
      process.env.GITHUB_SHA = "f".repeat(40);
      await expect(beginRelease(version)).rejects.toThrow("kaynak commit");
      expect(calls.filter(([, method]) => method !== "GET")).toHaveLength(1);
      releases = [];
      await expect(beginRelease(version)).rejects.toThrow("kaynak commit'i checkout");
      expect(calls.filter(([, method]) => method === "POST")).toHaveLength(1);
    } finally {
      globalThis.fetch = previousFetch;
      if (token === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = token;
      if (sha === undefined) delete process.env.GITHUB_SHA; else process.env.GITHUB_SHA = sha;
    }
  }
});

test("eksik draft temizliği ve başarısız build temizliği yalnız ilgili platform asset'ini veya aynı commit draftını siler", async () => {
  {
    const previousFetch = globalThis.fetch;
    const token = process.env.GH_TOKEN;
    const output = process.env.GITHUB_OUTPUT;
    process.env.GH_TOKEN = "isolated-test-token";
    delete process.env.GITHUB_OUTPUT;
    const calls = [];
    try {
      globalThis.fetch = async (url, options) => {
        calls.push([url, options.method]);
        return new Response(null, { status: 204 });
      };
      expect(await recover("1.2.3", "darwin-arm64", { draft: true, assets: [
        { name: "Pofis-1.2.3-darwin-arm64.zip", id: 42, state: "uploaded" },
        { name: "Pofis-1.2.3-darwin-x64.zip", id: 43, state: "uploaded" },
        { name: "manual-notes.txt", id: 44, state: "uploaded" },
      ] })).toBe(false);
      expect(calls).toEqual([["https://api.github.com/repos/mertcreates/pofis-landing/releases/assets/42", "DELETE"]]);
    } finally {
      globalThis.fetch = previousFetch;
      if (token === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = token;
      if (output === undefined) delete process.env.GITHUB_OUTPUT; else process.env.GITHUB_OUTPUT = output;
    }
  }
  {
    const previousFetch = globalThis.fetch;
    const token = process.env.GH_TOKEN;
    const sha = process.env.GITHUB_SHA;
    process.env.GH_TOKEN = "isolated-test-token";
    process.env.GITHUB_SHA = "a".repeat(40);
    const calls = [];
    let releases = [];
    let deleteStatus = 204;
    try {
      globalThis.fetch = async (url, options) => {
        calls.push([url, options.method]);
        return options.method === "DELETE"
          ? new Response(null, { status: deleteStatus }) : Response.json(releases);
      };
      const list = ["https://api.github.com/repos/mertcreates/pofis-landing/releases?per_page=100&page=1", "GET"];
      const deletion = ["https://api.github.com/repos/mertcreates/pofis-landing/releases/42", "DELETE"];
      await cleanupDraft("1.2.3");
      expect(calls.splice(0)).toEqual([list]);

      const draft = { id: 42, tag_name: "v1.2.3", draft: true, body: releaseBody("1.2.3", "Katalog notları.") };
      releases = [{ ...draft, draft: false }];
      await cleanupDraft("1.2.3");
      expect(calls.splice(0)).toEqual([list]);

      releases = [{ ...draft, body: draft.body.replace("a".repeat(40), "b".repeat(40)) }];
      await expect(cleanupDraft("1.2.3")).rejects.toThrow("kaynak commit");
      expect(calls.splice(0)).toEqual([list]);

      releases = [{ ...draft, tag_name: "v1.2.4" }];
      await cleanupDraft("1.2.3");
      expect(calls.splice(0)).toEqual([list]);

      releases = [draft];
      await cleanupDraft("1.2.3");
      expect(calls.splice(0)).toEqual([list, deletion]);

      deleteStatus = 403;
      await expect(cleanupDraft("1.2.3")).rejects.toThrow("HTTP 403");
      expect(calls.splice(0)).toEqual([list, deletion]);
    } finally {
      globalThis.fetch = previousFetch;
      if (token === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = token;
      if (sha === undefined) delete process.env.GITHUB_SHA; else process.env.GITHUB_SHA = sha;
    }
  }
});

test("HTTPS kontrolü CRLF/LF farkını kabul eder; değişen içerik ve eksik başlıkları reddeder", async () => {
  const site = await mkdtemp(join(tmpdir(), "pofis-live-"));
  const previousFetch = globalThis.fetch;
  const manifests = new Map();
  let installer = "Write-Output 'Pofis'\n";
  let cache = "no-store";
  let catalogue = await readChangelog(version);
  let catalogueHeaders = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  try {
    for (const id of ["win32-x64", "darwin-arm64", "darwin-x64", "linux-x64"]) {
      const target = targetFor(id);
      const path = `releases/${target.releaseDirectory.replaceAll("\\", "/")}/latest.json`;
      const manifest = { schemaVersion: 1, platform: target.platform, arch: target.arch, version,
        size: 50, sha256: "a".repeat(64),
        url: `https://github.com/mertcreates/pofis-landing/releases/download/v${version}/Pofis-${version}-${id}.${target.archiveExtension}` };
      manifests.set(path, manifest);
      await mkdir(join(site, "public", "releases", target.releaseDirectory), { recursive: true });
      await writeFile(join(site, "public", path), JSON.stringify(manifest));
    }
    await writeFile(join(site, "public/install.ps1"), "Write-Output 'Pofis'\r\n");
    await writeFile(join(site, "public/install.sh"), "#!/bin/bash\necho Pofis\n");
    globalThis.fetch = async url => {
      const path = new URL(url).pathname.slice(1);
      if (manifests.has(path)) return Response.json(manifests.get(path), { headers: { "Cache-Control": "no-store" } });
      if (path === "releases/changelog.json") return Response.json(catalogue, { headers: catalogueHeaders });
      if (path === "") return new Response("<html></html>", { headers: { "Content-Type": "text/html" } });
      if (path === "install.ps1" || path === "install.sh") return new Response(
        path === "install.ps1" ? installer : "#!/bin/bash\necho Pofis\n",
        { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": path === "install.ps1" ? cache : "no-store" } });
      throw new Error(`Beklenmeyen adres: ${url}`);
    };
    await verifyLiveOnce(site, version);
    installer = "Write-Output 'Başka içerik'\n";
    await expect(verifyLiveOnce(site, version)).rejects.toThrow("içeriği farklı: install.ps1");
    installer = "Write-Output 'Pofis'\n";
    cache = "public, max-age=3600";
    await expect(verifyLiveOnce(site, version)).rejects.toThrow("HTTP başlıkları hazır değil: install.ps1");
    cache = "no-store";
    catalogue = catalogue.slice(1);
    await expect(verifyLiveOnce(site, version)).rejects.toThrow("kaynak katalogla eşleşmiyor");
    catalogue = await readChangelog(version);
    catalogueHeaders = { "Cache-Control": "no-store", "X-Content-Type-Options": "" };
    await expect(verifyLiveOnce(site, version)).rejects.toThrow("Canlı sürüm geçmişi veya başlıkları hazır değil");
    catalogueHeaders = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

    let inFlight = 0;
    let peak = 0;
    let releaseGate;
    const gate = new Promise(resolve => { releaseGate = resolve; });
    const safetyTimer = setTimeout(releaseGate, 500);
    globalThis.fetch = async url => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      if (inFlight === 8) releaseGate();
      await gate;
      inFlight--;
      const path = new URL(url).pathname.slice(1);
      if (manifests.has(path)) return Response.json(manifests.get(path), { headers: { "Cache-Control": "no-store" } });
      if (path === "releases/changelog.json") return Response.json(catalogue, { headers: catalogueHeaders });
      if (path === "") return new Response("<html></html>", { headers: { "Content-Type": "text/html" } });
      if (path === "install.ps1" || path === "install.sh") return new Response(
        path === "install.ps1" ? installer : "#!/bin/bash\necho Pofis\n",
        { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": cache } });
      throw new Error(`Beklenmeyen adres: ${url}`);
    };
    try { await verifyLiveOnce(site, version); }
    finally { clearTimeout(safetyTimer); }
    expect(peak).toBe(8);
  } finally {
    globalThis.fetch = previousFetch;
    await rm(site, { recursive: true, force: true });
  }
});
