const { app, BrowserWindow, session } = require('electron');
app.on('window-all-closed', event => event.preventDefault());
app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !details.url.startsWith('file:') }));
  const fixtures = process.argv.filter(arg => arg.startsWith('--fixture=')).map(arg => arg.slice(10));
  const results = [];
  for (let i = 0; i < fixtures.length; i++) {
    if (i > 0) await session.defaultSession.clearStorageData();
    const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    await window.loadFile(fixtures[i]);
    results.push(await window.webContents.executeJavaScript('window.runLifecycle()'));
    window.destroy();
  }
  console.log('RESULT:' + JSON.stringify(fixtures.length === 1 ? results[0] : results));
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
