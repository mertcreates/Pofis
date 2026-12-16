const { app, BrowserWindow, session } = require("electron");
const { createServer } = require("node:http");
const assert = require("node:assert/strict");
const { createDesktopTransport } = require("../transport.cjs");
const { isolateAcceptanceAnalytics } = require("../acceptance-network.cjs");
const { ORIGIN } = require("../server.cjs");

const profile = app.commandLine.getSwitchValue("user-data-dir");
if (profile) app.setPath("userData", profile);

app.whenReady().then(async () => {
  const serverOrigin = process.argv.find(arg => arg.startsWith("--fixture-origin="))?.slice(17);
  session.defaultSession.protocol.handle("http", createDesktopTransport({ serverOrigin,
    fetch: (url, options) => session.defaultSession.fetch(url, options) }));
  const window = new BrowserWindow({ show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  await window.loadURL(ORIGIN);
  const result = await window.webContents.executeJavaScript(`(async () => {
    await document.fonts.ready;
    const response = await fetch('/echo?probe=1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"fixture":true}' });
    const data = await response.json();
    return { origin: location.origin, fontLoaded: [...document.fonts].some(font => font.family.replace(/^["']|["']$/g, '') === 'Figtree Variable' && font.status === 'loaded'),
      data, cookieVisible: document.cookie.includes('transport_fixture=') };
  })()`);
  assert.equal(result.origin, ORIGIN);
  assert.equal(result.fontLoaded, true);
  assert.equal(result.data.cookie, "transport_fixture=isolated");
  assert.equal(result.data.body, '{"fixture":true}');
  assert.equal(result.data.url, "/echo?probe=1");
  assert.equal(result.cookieVisible, false);
  console.log("PASS: mapped font, fixed origin, HttpOnly cookie and POST body");

  const isolated = session.fromPartition("acceptance-network");
  isolateAcceptanceAnalytics(isolated, true);
  const loopback = createServer((_request, response) => response.end("fixture"));
  await new Promise(resolve => loopback.listen(0, "127.0.0.1", resolve));
  try {
    for (const url of [
      "https://www.googletagmanager.com/gtag/js?id=fixture",
      "https://www.google-analytics.com/g/collect",
      "https://region1.google-analytics.com/g/collect",
      "https://google-analytics.com/g/collect",
      "https://analytics.google.com/g/collect",
    ]) {
      await assert.rejects(isolated.fetch(url), /ERR_BLOCKED_BY_CLIENT/);
    }
    const response = await isolated.fetch(`http://127.0.0.1:${loopback.address().port}/api/health`);
    assert.equal(await response.text(), "fixture");
    console.log("PASS: analytics blocked; loopback available");
  } finally {
    await new Promise(resolve => loopback.close(resolve));
  }
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
