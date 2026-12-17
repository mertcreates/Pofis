// Run against a native package folder; no Playwright or installed Node is needed.
const { spawn, execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { mkdtemp, rm, mkdir, readdir, readFile } = require("node:fs/promises");
const { randomBytes } = require("node:crypto");
const { join, resolve } = require("node:path");
const assert = require("node:assert/strict");
const { stopProcessTree, ORIGIN } = require("../../electron/server.cjs");
const { platformTarget } = require("../../electron/platform.cjs");
const { UPDATE_BRIDGE_KEYS } = require("../../electron/update-bridge.cjs");
const { connect } = require("./cdp.cjs");
const { readStoredPlans } = require("../../src/lib/plan-storage.js");
const { createSessionStorage } = require("../../src/server/session-storage.js");
const { CookieJar } = require("tough-cookie");
const { until, fetchLocal: fetch } = require("./acceptance-wait.cjs");

async function run() {
  const root = resolve(__dirname, "../..");
  const target = platformTarget();
  const packages = join(root, "dist", target.outputDirectory);
  const sourceMode = process.argv[2] === "--source";
  const folder = sourceMode ? join(root, "node_modules", "electron", "dist")
    : process.argv[2] ? resolve(process.argv[2])
    : join(packages, (await readdir(packages)).filter(name => name.startsWith(`Pofis-${target.id}-`)).sort().at(-1));
  const executable = join(folder, sourceMode ? target.electronExecutable : target.executable);
  const appArgs = sourceMode ? [root] : [];
  const env = { ...process.env, PATH: target.platform === "win32" ? join(process.env.SystemRoot, "System32") : "/usr/bin:/bin:/usr/sbin:/sbin" };
  env.POFIS_TEST_BLOCK_ANALYTICS = "1";
  env.POFIS_SMOKE_SERVER_STDERR = "1";
  delete env.ELECTRON_RUN_AS_NODE;
  const fromIndex = process.argv.indexOf("--from");
  const previous = fromIndex === -1 ? null : resolve(process.argv[fromIndex + 1]);
  assert.ok(!previous || !sourceMode, "--from iki paket klasörüyle kullanılır.");
  const checks = join(root, "dist", "electron", "checks");
  await mkdir(checks, { recursive: true });
  const profile = await mkdtemp(join(checks, "profile-"));
  let child;
  let cdp;
  let debugOrigin;
  let mainDebugUrl;
  let mainWindowId;
  let serverOrigin;
  let occupied;
  const launch = async (packageFolder = folder) => {
    let outputHead = "";
    let outputTail = "";
    let outputTruncated = false;
    let spawnError = null;
    debugOrigin = undefined;
    const appendOutput = chunk => {
      const text = String(chunk);
      if (!outputTruncated && outputHead.length + text.length <= 16384) {
        outputHead += text;
        return;
      }
      if (!outputTruncated) {
        outputTruncated = true;
        outputTail = outputHead.slice(4096) + text;
        outputHead = outputHead.slice(0, 4096);
      } else {
        outputTail += text;
      }
      if (outputTail.length > 12288) outputTail = outputTail.slice(-12288);
    };
    const combinedOutput = () => (outputTruncated ? `${outputHead}\n...[truncated]...\n${outputTail}` : outputHead);
    const id = randomBytes(16).toString("hex");
    child = spawn(packageFolder === folder ? executable : join(packageFolder, target.executable),
      [...appArgs, `--user-data-dir=${profile}`, `--startup-id=${id}`, "--remote-debugging-port=0", "--inspect=127.0.0.1:0"],
      { env, cwd: packageFolder, windowsHide: false, stdio: ["ignore", "ignore", "pipe"] });
    child.stderr.on("data", appendOutput);
    child.on("error", error => {
      spawnError = error;
      appendOutput(error.message);
    });
    const assertChildAlive = () => {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`Pofis süreci beklenmeden kapandı (kod=${child.exitCode}, sinyal=${child.signalCode}).`);
      }
    };
    let stage = "spawn";
    try {
      stage = "devtools";
      const address = await until(() => {
        const match = combinedOutput().match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
        if (match) return match;
        assertChildAlive();
        return false;
      }, 30000, "Pofis açılışında DevTools adresi zaman aşımına uğradı.");
      debugOrigin = address.replace(/^ws:/, "http:").split("/devtools/")[0];
      stage = "debugger";
      mainDebugUrl = await until(() => {
        const match = combinedOutput().match(/Debugger listening on (ws:\/\/[^\s]+)/)?.[1];
        if (match) return match;
        assertChildAlive();
        return false;
      }, 30000, "Pofis açılışında ana süreç hata ayıklayıcı adresi zaman aşımına uğradı.");
      stage = "page-target";
      const pageTarget = await until(async signal => {
        assertChildAlive();
        const targets = await (await fetch(`${debugOrigin}/json/list`, { signal })).json();
        return targets.find(target => target.type === "page" && target.url === `${ORIGIN}/`);
      }, 30000, `Pofis açılışında ana pencere hedefi (${ORIGIN}/) zaman aşımına uğradı.`);
      stage = "cdp-connect";
      cdp = await connect(pageTarget.webSocketDebuggerUrl);
      // A CDP target URL can be assigned while its document is still about:blank.
      stage = "document-ready";
      await until(async () => {
        assertChildAlive();
        const result = await cdp.send("Runtime.evaluate", {
          expression: `location.origin === ${JSON.stringify(ORIGIN)} && document.readyState === 'complete' && !!document.body`,
          returnByValue: true,
        });
        return result.result?.value === true;
      }, 30000, `Pofis açılışında ana sayfa yüklemesi (${ORIGIN}) zaman aşımına uğradı.`);
      stage = "launch-receipt";
      const receipt = await until(async () => {
        const found = await readFile(join(profile, "launch-results", `${id}.json`), "utf8").then(JSON.parse, () => false);
        if (found) return found;
        assertChildAlive();
        return false;
      }, 30000, "Pofis açılış kaydı (launch-results) zaman aşımına uğradı.");
      assert.equal(receipt.status, "ready", receipt.message || "Pofis açılış kaydı hazır değil.");
      serverOrigin = receipt.origin;
      stage = "window-visible";
      const mainDebugger = await connect(mainDebugUrl);
      try {
        mainWindowId = await until(async () => {
          assertChildAlive();
          const state = await mainDebugger.send("Runtime.evaluate", {
            expression: `(() => {
              const { app, BrowserWindow } = process.mainModule.require('electron');
              const window = BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === ${JSON.stringify(`${ORIGIN}/`)});
              return window && window.isVisible() && !window.isMinimized() && (process.platform !== 'darwin' || !app.isHidden()) ? window.id : false;
            })()`, returnByValue: true,
          });
          assert.equal(state.exceptionDetails, undefined);
          return state.result.value;
        }, 30000, "Pofis açılışında pencere gizli veya küçültülmüş kaldı.");
      } finally { mainDebugger.close(); }
    } catch (error) {
      if (child?.stderr && !child.stderr.readableEnded && (child.exitCode !== null || child.signalCode !== null)) {
        await Promise.race([
          new Promise(done => child.stderr.once("end", done)),
          new Promise(done => setTimeout(done, 100)),
        ]);
      }
      console.error(`[smoke launch diagnostics] stage=${stage} pid=${child?.pid ?? "none"} exitCode=${child?.exitCode ?? "null"} signalCode=${child?.signalCode ?? "null"} debugOrigin=${debugOrigin || "none"}`);
      const receiptText = await readFile(join(profile, "launch-results", `${id}.json`), "utf8").catch(() => null);
      if (receiptText !== null) console.error(`[smoke launch diagnostics] launch-results: ${receiptText}`);
      if (debugOrigin && child && child.exitCode === null && child.signalCode === null) {
        try {
          const targets = await (await fetch(`${debugOrigin}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
          console.error(`[smoke launch diagnostics] targets: ${targets.map(item => `${item.type}:${item.url}`).join(", ") || "(yok)"}`);
        } catch (fetchError) {
          console.error(`[smoke launch diagnostics] targets okunamadı: ${fetchError.message}`);
        }
      }
      const stderrTail = combinedOutput().trim().slice(-4000);
      console.error(`[smoke launch diagnostics] stderr:\n${stderrTail || "(boş)"}`);
      if (target.platform === "darwin" && child?.pid && child.exitCode === null && child.signalCode === null) {
        try {
          const samplePath = join(profile, `sample-${child.pid}.txt`);
          await promisify(execFile)("/usr/bin/sample", [String(child.pid), "1", "-file", samplePath], { timeout: 8000 });
          const sample = await readFile(samplePath, "utf8");
          const start = sample.indexOf("Call graph:");
          console.error(`[smoke launch diagnostics] sample PID ${child.pid}:\n${sample.slice(start < 0 ? 0 : start).split("\n").slice(0, 65).join("\n")}`);
        } catch (sampleError) {
          console.error(`[smoke launch diagnostics] macOS sample alınamadı: ${sampleError.message}`);
        }
      }
      throw error;
    }
  };
  const evaluate = async expression => {
    const result = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const close = async () => {
    // Renderer window.close() destroys WebContents without the native close event.
    // Use the test-only main inspector to exercise the title-bar close path.
    const mainDebugger = await connect(mainDebugUrl);
    try {
      const evaluateMain = async expression => {
        const result = await mainDebugger.send("Runtime.evaluate", { expression, returnByValue: true });
        assert.equal(result.exceptionDetails, undefined);
        return result.result.value;
      };
      const windowId = mainWindowId;
      await evaluateMain(`process.mainModule.require('electron').BrowserWindow.fromId(${windowId}).show()`);
      await until(async () => (await evaluateMain(
        `process.mainModule.require('electron').BrowserWindow.fromId(${windowId}).isVisible()`)) === true,
      30000, "Pofis native penceresi kapatma kabulü öncesinde gösterilemedi.");
      await evaluateMain(`process.mainModule.require('electron').BrowserWindow.fromId(${windowId}).close()`);
      // Native visibility is the close-to-background contract; renderer visibility
      // also depends on Chromium occlusion and background painting policies.
      await until(async () => (await evaluateMain(`(() => {
            const window = process.mainModule.require('electron').BrowserWindow.fromId(${windowId});
            if (!window || window.isDestroyed()) throw new Error('Pofis penceresi gizlenmek yerine yok edildi.');
            if (window.webContents.isDestroyed()) throw new Error('Pofis renderer süreci kapandı.');
            return !window.isVisible();
          })()`)) === true, 30000, "Pofis native penceresi kapatma sonrasında gizlenmedi.");
    } finally { mainDebugger.close(); }
    assert.equal(child.exitCode, null, "Pencere kapatması uygulamayı sonlandırmamalı.");
    const health = await fetch(`${serverOrigin}/api/health`, { signal: AbortSignal.timeout(1000) });
    assert.equal(health.ok, true);
    assert.equal((await health.json()).status, "ok");
    assert.equal(child.signalCode, null, "Pencere kapatması uygulamaya çıkış sinyali göndermemeli.");
    const quit = spawn(executable, [...appArgs, `--user-data-dir=${profile}`, "--pofis-quit"],
      { env, cwd: folder, windowsHide: true, stdio: "ignore" });
    await until(() => quit.exitCode !== null || quit.signalCode !== null, 15000, "Pofis çıkış komutu zaman aşımına uğradı.");
    await until(() => child.exitCode !== null || child.signalCode !== null, 15000, "Pofis ana süreci kapanış isteğinde zaman aşımına uğradı.");
    cdp.close();
    cdp = null;
    assert.equal(await fetch(`${serverOrigin}/api/health`, { signal: AbortSignal.timeout(500) }).then(() => true, () => false), false);
  };
  const plan = JSON.stringify({ defaultPlan: [480, 480, 480, 480, 420, 0, 0],
    weekOverrides: { "2026-10-19": [480, 480, 0, 480, 0, 0, 0] },
    weekTargets: { "2026-10-19": 144000 }, weekLeaves: { "2026-10-19": [2] },
    weekZeroOpenDays: { "2026-10-19": [4] } });
  const demoPlan = JSON.stringify({ defaultPlan: [360, 360, 360, 360, 360, 0, 0], weekOverrides: {} });
  const token = randomBytes(32).toString("hex");
  const currentToken = randomBytes(32).toString("hex");
  const sessionPath = join(profile, "sessions", `${token}.json`);
  const currentSessionPath = join(profile, "sessions", `${currentToken}.json`);
  const transitionAccount = "a".repeat(64);
  const planPath = join(profile, "work-plans", `${transitionAccount}.json`);
  const accountA = randomBytes(32).toString("hex");
  const accountB = randomBytes(32).toString("hex");
  const sessionA = randomBytes(32).toString("hex");
  const sessionB = randomBytes(32).toString("hex");
  const sessionAAgain = randomBytes(32).toString("hex");
  const requestPlan = (id, options = {}) => fetch(`${serverOrigin}/api/work-plans`, {
    ...options, headers: { ...options.headers, Cookie: `pofis_session=${id}` },
  });
  const readPlan = async id => {
    const response = await requestPlan(id);
    assert.equal(response.status, 200);
    return response.json();
  };
  const exerciseAccountPlans = async () => {
    const storage = createSessionStorage(join(profile, "sessions"));
    const jar = new CookieJar().serializeSync();
    for (const [id, key] of [[sessionA, accountA], [sessionB, accountB], [sessionAAgain, accountA]])
      await storage.save(id, { expiresAt: Date.now() + 3600000, jar,
        self: { accountKey: key }, lastRequestAt: Date.now() });
    const firstA = await readPlan(sessionA);
    const firstB = await readPlan(sessionB);
    assert.deepEqual(firstA.plans.defaultPlan, [480, 480, 480, 480, 480, 0, 0]);
    assert.deepEqual(firstB.plans, firstA.plans);
    const write = async (id, previous, plans) => {
      const response = await requestPlan(id, { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...previous, plans }) });
      assert.equal(response.status, 200);
      return response.json();
    };
    await write(sessionA, firstA, readStoredPlans(plan));
    await write(sessionB, firstB, readStoredPlans(demoPlan));
    const logout = await fetch(`${serverOrigin}/api/session`, { method: "DELETE",
      headers: { Cookie: `pofis_session=${sessionA}` } });
    assert.equal(logout.status, 200);
    assert.equal((await requestPlan(sessionA)).status, 401);
    const restored = await readPlan(sessionAAgain);
    assert.deepEqual(restored.plans, readStoredPlans(plan));
    assert.notEqual(restored.session, firstA.session);
    assert.deepEqual((await readPlan(sessionB)).plans, readStoredPlans(demoPlan));
  };
  const checkAccountPlans = async () => {
    assert.deepEqual((await readPlan(sessionAAgain)).plans, readStoredPlans(plan));
    assert.deepEqual((await readPlan(sessionB)).plans, readStoredPlans(demoPlan));
  };
  // Scope the synthetic cookie away from UI requests, which could otherwise contact real PDKS.
  const cookieUrl = `${ORIGIN}/transition-check`;
  let sessionRecord;
  let currentSessionRecord;
  let transitionPlanSaved = false;
  const checkTransition = async (currentPackage = false) => {
    await until(() => evaluate("document.documentElement.dataset.theme === 'dark'"), 30000, "Geçiş kabulünde koyu tema uygulanmadı.");
    assert.equal(await evaluate("localStorage.getItem('pofis:theme:v1')"), "dark");
    assert.equal(await evaluate("localStorage.getItem('pofis:work-plans:v1')"), plan);
    assert.equal(await evaluate("localStorage.getItem('demo:pofis:work-plans:v1')"), demoPlan);
    const cookies = (await cdp.send("Network.getCookies", { urls: [cookieUrl] })).cookies;
    const cookie = cookies.find(cookie => cookie.name === "pofis_session");
    assert.equal(cookie?.value, token);
    assert.equal(cookie.httpOnly, true);
    assert.equal(cookie.sameSite, "Strict");
    assert.ok(Math.abs(cookie.expires - sessionRecord.expiresAt / 1000) < 1);
    const readSession = async id => (await fetch(`${serverOrigin}/api/session`, {
      headers: { Cookie: `pofis_session=${id}` },
    })).json();
    const legacy = await readSession(token);
    const current = await readSession(currentToken);
    if (currentPackage) assert.deepEqual([legacy.connected, current.connected], [false, true]);
    else assert.notEqual(legacy.connected, current.connected, "Önceki paket bir oturum biçimini kabul etmeli.");
    const connected = current.connected ? current : legacy;
    assert.match(connected.notificationSession.accountId, /^[a-f0-9]{64}$/);
    assert.equal(connected.notificationSession.expiresAt, sessionRecord.expiresAt);
    assert.deepEqual(JSON.parse(await readFile(sessionPath, "utf8")), sessionRecord);
    assert.deepEqual(JSON.parse(await readFile(currentSessionPath, "utf8")), currentSessionRecord);
    if (current.connected) {
      assert.match(current.workPlanSession, /^[a-f0-9]{64}$/);
      const snapshot = await readPlan(currentToken);
      assert.equal(snapshot.session, current.workPlanSession);
      if (transitionPlanSaved) {
        assert.deepEqual(snapshot.plans, readStoredPlans(plan));
        assert.deepEqual(readStoredPlans(await readFile(planPath, "utf8")), readStoredPlans(plan));
      } else {
        assert.deepEqual(snapshot.plans.defaultPlan, [480, 480, 480, 480, 480, 0, 0]);
        assert.deepEqual(snapshot.plans.weekOverrides, {});
        const response = await requestPlan(currentToken, { method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...snapshot, plans: readStoredPlans(plan) }) });
        assert.equal(response.status, 200);
        transitionPlanSaved = true;
      }
    }
  };
  try {
    if (previous) {
      const execute = promisify(execFile);
      const engines = [];
      for (const directory of [previous, folder]) {
        const pkg = JSON.parse(await readFile(join(directory, target.resources, "app/package.json"), "utf8"));
        const { stdout } = await execute(join(directory, target.executable), ["-p", "JSON.stringify(process.versions)"],
          { env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, windowsHide: true, timeout: 15000 });
        const versions = JSON.parse(stdout);
        console.log(`${target.id}: Pofis ${pkg.version}; Electron ${versions.electron}; Chromium ${versions.chrome}; Node ${versions.node}; ABI ${versions.modules}`);
        engines.push(versions.electron);
      }
      assert.notEqual(engines[0], engines[1], "Motor geçişi için iki farklı gerçek Electron paketi gerekli.");
      assert.equal(engines[1], require("../../package.json").devDependencies.electron);
      readStoredPlans(plan); readStoredPlans(demoPlan);
      const jar = new CookieJar();
      jar.setCookieSync("fixture=preserved; Path=/; HttpOnly", "https://fixture.invalid");
      await createSessionStorage(join(profile, "sessions")).save(token, {
        expiresAt: Date.now() + 3600000, jar: jar.serializeSync(),
        self: { pofiKey: "desktop-transition-fixture", planKey: transitionAccount }, lastRequestAt: Date.now(),
      });
      sessionRecord = JSON.parse(await readFile(sessionPath, "utf8"));
      await createSessionStorage(join(profile, "sessions")).save(currentToken, {
        ...sessionRecord, self: { accountKey: transitionAccount },
      });
      currentSessionRecord = JSON.parse(await readFile(currentSessionPath, "utf8"));
      await launch(previous);
      await evaluate(`localStorage.setItem('pofis:theme:v1','dark'); localStorage.setItem('pofis:work-plans:v1',${JSON.stringify(plan)}); localStorage.setItem('demo:pofis:work-plans:v1',${JSON.stringify(demoPlan)}); true`);
      await cdp.send("Network.setCookie", { url: cookieUrl, path: "/transition-check", name: "pofis_session",
        value: token, httpOnly: true, sameSite: "Strict", expires: sessionRecord.expiresAt / 1000 });
      await cdp.send("Page.reload");
      await checkTransition();
      await close();
    }
    await launch();
    if (previous) await checkTransition(true);
    // Direct fixture cookies are never installed in the renderer and cannot trigger real PDKS requests.
    await exerciseAccountPlans();
    console.log("PASS: yerel sunucuda hesap planları, çıkış ve A → B → A ayrımı.");
    const image = await fetch(`${serverOrigin}/pofi/pofi-mark-256.png`);
    assert.equal(image.status, 200);
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), await readFile(join(root, "public/pofi/pofi-mark-256.png")));
    assert.equal((await fetch(`${serverOrigin}/_next/image?url=%2Fpofi%2Fpofi-mark-256.png&w=256&q=75`)).status, 404);
    console.log("PASS: paketli görsel aynı baytlarla sunuluyor; görseller doğrudan yükleniyor.");
    await until(() => evaluate("!!document.querySelector('input[name=username]') && !document.querySelector('input[name=username]').disabled"), 30000, "Pofis giriş ekranındaki kullanıcı adı alanı hazır olmadı.");
    assert.equal(await evaluate("typeof require + ':' + typeof process"), "undefined:undefined");
    assert.equal(await evaluate("typeof window.pofisScenario"), "undefined");
    assert.equal(await evaluate("typeof window.pofisUpdates"), "object");
    assert.equal(await evaluate("typeof window.pofisNotifications"), "object");
    assert.equal((await evaluate("window.pofisNotifications.get()")).active, false);
    if (target.platform === "darwin" && !sourceMode) {
      await evaluate("window.pofisNotifications.refreshNativePermission()");
      const permission = await evaluate("window.pofisNotifications.get().then(status => status.nativePermission)");
      assert.ok(["authorized", "denied", "undetermined"].includes(permission), "Pofis macOS bildirim iznini okuyamadı.");
    }
    if (!sourceMode) {
      assert.deepEqual(await evaluate("Object.keys(window.pofisUpdates).sort()"), UPDATE_BRIDGE_KEYS);
      // Read through the real packaged authorization gate without changing the system clipboard.
      assert.equal(await evaluate("window.pofisUpdates.get().then(() => true)"), true);
    }
    const health = await fetch(`${ORIGIN}/api/health`);
    const identity = health.headers.get("X-Pofis-Desktop");
    assert.ok(identity);
    const session = await evaluate("fetch('/api/session').then(r => r.json())");
    assert.equal(session.connected, false);
    assert.equal(await evaluate("fetch('/api/session', {method:'POST', headers:{'Content-Type':'application/json'}, body:'{}'}).then(r => r.status)"), 400);
    await cdp.send("Network.setCookie", { url: ORIGIN, name: "pofis_session", value: "a".repeat(64), httpOnly: true, sameSite: "Strict" });
    assert.equal(await evaluate("fetch('/api/report?person=self&from=2026-10-12&to=2026-10-18').then(r => r.status)"), 401);
    assert.equal((await cdp.send("Network.getCookies", { urls: [ORIGIN] })).cookies.some(cookie => cookie.name === "pofis_session"), true);
    assert.equal(await evaluate("fetch('/api/session', {method:'DELETE'}).then(r => r.status)"), 200);
    assert.equal((await cdp.send("Network.getCookies", { urls: [ORIGIN] })).cookies.some(cookie => cookie.name === "pofis_session"), false);
    await evaluate("localStorage.setItem('desktop-smoke', 'persisted'); true");
    const second = spawn(executable, [...appArgs, `--user-data-dir=${profile}`],
      { env, cwd: folder, windowsHide: true, stdio: "ignore" });
    await until(() => second.exitCode !== null || second.signalCode !== null, 10000, "Tek örnek kabulünde ikinci Pofis süreci kapanmadı.");
    assert.equal(child.exitCode, null);
    assert.equal((await fetch(`${ORIGIN}/api/health`)).headers.get("X-Pofis-Desktop"), identity);
    const targets = await (await fetch(`${debugOrigin}/json/list`)).json();
    assert.equal(targets.filter(target => target.type === "page" && target.url === `${ORIGIN}/`).length, 1);
    await evaluate("window.open('https://example.invalid'); true");
    await evaluate("location.href = 'https://example.invalid'; true");
    await Bun.sleep(200);
    assert.equal(await evaluate("location.origin"), ORIGIN);
    const checkFont = async () => {
      const fontLoaded = await evaluate(`document.fonts.ready.then(() =>
        [...document.fonts].some(font => font.family.replace(/^["']|["']$/g, '') === 'Figtree Variable' && font.status === 'loaded'))`);
      assert.equal(fontLoaded, true, "Figtree fontu yüklenmeli.");
    };
    await checkFont();
    await cdp.send("Page.navigate", { url: `${ORIGIN}/demo` });
    await until(() => evaluate("!!document.body && (!!document.querySelector('.dashboard') || document.body.innerText.includes('Kayıtlı süre'))"), 30000, "Pofis demo sayfası zaman aşımına uğradı.");
    await checkFont();
    // Open the actual native mini window, inspect its isolated renderer and exercise both IPC actions.
    const miniMain = await connect(mainDebugUrl);
    let miniPage;
    try {
      const toggle = await miniMain.send("Runtime.evaluate", {
        expression: "process.mainModule.require('electron').app.emit('pofis:acceptance:mini')",
        returnByValue: true,
      });
      assert.equal(toggle.exceptionDetails, undefined);
      assert.equal(toggle.result.value, true);
      const miniTarget = await until(async signal => {
        const pages = await (await fetch(`${debugOrigin}/json/list`, { signal })).json();
        return pages.find(page => page.type === "page" && page.url === `${ORIGIN}/mini`);
      }, 30000, "Pofi Mini native pencere hedefi yüklenmedi.");
      miniPage = await connect(miniTarget.webSocketDebuggerUrl);
      await until(async () => {
        const result = await miniPage.send("Runtime.evaluate", {
          expression: "document.readyState === 'complete' && !!document.querySelector('.pofi-mini') && typeof window.pofisMini?.pin === 'function'",
          returnByValue: true,
        });
        return result.result?.value === true;
      }, 30000, "Pofi Mini arayüzü veya güvenli IPC köprüsü yüklenmedi.");
      await until(async () => {
        const state = await miniMain.send("Runtime.evaluate", {
          expression: `process.mainModule.require('electron').BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === ${JSON.stringify(`${ORIGIN}/mini`)})?.isVisible()`,
          returnByValue: true,
        });
        return state.result?.value === true;
      }, 30000, "Pofi Mini penceresi açılmadı.");
      // Wait until React hydration attaches the real click handler before clicking.
      await until(async () => {
        const result = await miniPage.send("Runtime.evaluate", {
          expression: `(() => {
            const button = document.querySelector('.pofi-mini-pin');
            if (!button) return false;
            const key = Object.keys(button).find(name => name.startsWith('__reactProps$'));
            return key ? typeof button[key]?.onClick === 'function' : false;
          })()`,
          returnByValue: true,
        });
        return result.result?.value === true;
      }, 10000, "Pofi Mini sabitleme düğmesi etkileşime hazır olmadı.");
      const pinBefore = await miniPage.send("Runtime.evaluate", {
        expression: "window.pofisMini.get()", awaitPromise: true, returnByValue: true,
      });
      assert.equal(pinBefore.exceptionDetails, undefined);
      assert.deepEqual(pinBefore.result.value, { pinned: false });
      const pinClick = await miniPage.send("Runtime.evaluate", {
        expression: "document.querySelector('.pofi-mini-pin').click(); true",
        returnByValue: true,
      });
      assert.equal(pinClick.exceptionDetails, undefined);
      await until(async () => {
        const state = await miniPage.send("Runtime.evaluate", {
          expression: "document.querySelector('.pofi-mini-pin')?.getAttribute('aria-pressed') === 'true'",
          returnByValue: true,
        });
        return state.result?.value === true;
      }, 10000, "Pofi Mini sabitleme düğmesinin etkin durumu güncellenmedi.");
      const pin = await miniPage.send("Runtime.evaluate", {
        expression: "window.pofisMini.get()", awaitPromise: true, returnByValue: true,
      });
      assert.equal(pin.exceptionDetails, undefined);
      assert.deepEqual(pin.result.value, { pinned: true });
      const nativePin = await miniMain.send("Runtime.evaluate", {
        expression: `process.mainModule.require('electron').BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === ${JSON.stringify(`${ORIGIN}/mini`)})?.isAlwaysOnTop()`,
        returnByValue: true,
      });
      assert.equal(nativePin.exceptionDetails, undefined);
      assert.equal(nativePin.result.value, true, "Sabitlenen Mini diğer pencerelerin üzerinde kalmalı.");
      const opened = await miniPage.send("Runtime.evaluate", {
        expression: "document.querySelector('.pofi-mini-open').click(); true", returnByValue: true,
      });
      assert.equal(opened.exceptionDetails, undefined);
      assert.equal(opened.result.value, true);
      await until(async () => {
        const state = await miniMain.send("Runtime.evaluate", {
          expression: `(() => {
            const { BrowserWindow } = process.mainModule.require('electron');
            const main = BrowserWindow.fromId(${mainWindowId});
            const mini = BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === ${JSON.stringify(`${ORIGIN}/mini`)});
            return !!main && main.isVisible() && !!mini && !mini.isVisible();
          })()`,
          returnByValue: true,
        });
        return state.result?.value === true;
      }, 30000, "Mini ana pencereye döndüğünde gizlenmedi.");
      console.log("PASS: gerçek Pofi Mini penceresi, UI/IPC, sabitleme ve ana pencereye dönüş.");
    } finally { miniPage?.close(); miniMain.close(); }
    await close();
    occupied = Bun.serve({ hostname: "127.0.0.1", port: 3210, fetch: () => new Response("another app") });
    await launch();
    assert.notEqual(serverOrigin, ORIGIN);
    await checkAccountPlans();
    assert.equal(await evaluate("fetch('/api/health').then(r => r.json()).then(b => b.status)"), "ok");
    assert.equal(await evaluate("fetch('/api/session', {method:'POST', headers:{'Content-Type':'application/json'}, body:'{}'}).then(r => r.status)"), 400);
    assert.equal(await evaluate("localStorage.getItem('desktop-smoke')"), "persisted");
    const fallbackIdentity = (await fetch(`${serverOrigin}/api/health`)).headers.get("X-Pofis-Desktop");
    const fallbackSecond = spawn(executable, [...appArgs, `--user-data-dir=${profile}`], { env, cwd: folder, windowsHide: true, stdio: "ignore" });
    await until(() => fallbackSecond.exitCode !== null || fallbackSecond.signalCode !== null, 30000, "Alternatif portta ikinci Pofis süreci kapanmadı.");
    assert.equal((await fetch(`${serverOrigin}/api/health`)).headers.get("X-Pofis-Desktop"), fallbackIdentity);
    assert.equal(await (await fetch(ORIGIN)).text(), "another app");
    await close();
    assert.equal(await (await fetch(ORIGIN)).text(), "another app");
    occupied.stop(true); occupied = null;
    await launch();
    assert.equal(serverOrigin, ORIGIN);
    await checkAccountPlans();
    assert.equal(await evaluate("localStorage.getItem('desktop-smoke')"), "persisted");
    if (previous) {
      await checkTransition(true);
      console.log("PASS: motor geçişi ve yeniden açılış; tema, tarayıcı kayıtları, hesap planı, HttpOnly çerez ve güncel oturum korundu; eski oturum reddedildi.");
    }
    await close();
    if (target.platform === "darwin" && !sourceMode) {
      await promisify(execFile)("/usr/bin/codesign",
        ["--verify", "--deep", "--strict", "--verbose=3", join(folder, "Pofis.app")]);
      console.log("PASS: açılış, demo ve yeniden başlatma sonrasında uygulama imzası geçerli.");
    }
    console.log(`PASS: ${target.id}; ${sourceMode ? "Kaynak" : "Pofis paketi"}; Node/Bun içermeyen PATH; giriş ekranı/API doğrulaması; demo; tek örnek; gezinme sınırı; kalıcı profil; üç açılış/kapanışta port temizliği.`);
    console.log("PASS: başka uygulama 3210'da kalırken boş port; portlar arasında kalıcı ayarlar; alternatif portta tek örnek; HTTP POST ve HttpOnly çerez temizleme.");
  } finally {
    cdp?.close();
    await stopProcessTree(child);
    occupied?.stop(true);
    await until(() => rm(profile, { recursive: true, force: true }).then(() => true, error => {
      if (error.code !== "EBUSY" && error.code !== "EPERM" && error.code !== "ENOTEMPTY") throw error;
      return false;
    }), 10000, "Smoke test profili temizlenemedi.");
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
