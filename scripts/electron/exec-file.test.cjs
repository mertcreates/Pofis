const { test, expect } = require("bun:test");
const { mkdtemp, realpath, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { execFile } = require("./exec-file.cjs");

test.concurrent("çalıştırıcı sıfır çıkışta stdout/stderr, cwd ve çalışma zamanı env değerlerini korur", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "pofis-exec-file-")));
  const previousEnv = process.env.POFIS_EXEC_FILE_RUNTIME;
  process.env.POFIS_EXEC_FILE_RUNTIME = "runtime-env-ok";
  try {
    const [{ stdout, stderr }, inherited] = await Promise.all([
      execFile(process.execPath, [
        "-e",
        'console.log(JSON.stringify({ cwd: process.cwd(), runtime: process.env.POFIS_EXEC_FILE_RUNTIME, custom: process.env.POFIS_CUSTOM })); console.error("uyarı");',
      ], { cwd: directory, env: { ...process.env, POFIS_CUSTOM: "custom-ok" } }),
      execFile(process.execPath, [
        "-e",
        'console.log(process.env.POFIS_EXEC_FILE_RUNTIME ?? "");',
      ]),
    ]);
    expect(JSON.parse(stdout.trim())).toEqual({
      cwd: directory,
      runtime: "runtime-env-ok",
      custom: "custom-ok",
    });
    expect(stderr).toContain("uyarı");
    expect(inherited.stdout.trim()).toBe("runtime-env-ok");
  } finally {
    if (previousEnv === undefined) delete process.env.POFIS_EXEC_FILE_RUNTIME;
    else process.env.POFIS_EXEC_FILE_RUNTIME = previousEnv;
    await rm(directory, { recursive: true, force: true });
  }
});

test.concurrent("hızlı sıfır dışı çıkışta kod, stdout, stderr ve hata mesajını korur", async () => {
  const failure = await execFile(process.execPath, [
    "-e",
    'process.stdout.write("kısmi çıktı"); process.stderr.write("HTTPS gerekli"); process.exit(23);',
  ]).then(() => null, error => error);
  expect(failure).not.toBeNull();
  expect(failure.code).toBe(23);
  expect(failure.stdout).toBe("kısmi çıktı");
  expect(failure.stderr).toBe("HTTPS gerekli");
  expect(failure.message).toContain("HTTPS gerekli");
});

test.concurrent("zaman aşımı bekleyen süreci sonlandırıp ETIMEDOUT ve killed döndürür", async () => {
  const failure = await execFile(process.execPath, [
    "-e",
    "setInterval(() => {}, 1000);",
  ], { timeout: 100 }).then(() => null, error => error);
  expect(failure).not.toBeNull();
  expect(failure.code).toBe("ETIMEDOUT");
  expect(failure.killed).toBe(true);
});

test.concurrent("olmayan çalıştırılabilir dosya ENOENT hatasıyla reddedilir", async () => {
  const failure = await execFile(join(tmpdir(), "pofis-missing-executable-never-exists"))
    .then(() => null, error => error);
  expect(failure).not.toBeNull();
  expect(failure.code).toBe("ENOENT");
});
