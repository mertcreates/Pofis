[CmdletBinding()]
param(
    [string]$ManifestUrl = 'https://pofis.app/releases/windows/latest.json',
    [string]$InstallRoot = (Join-Path $env:LOCALAPPDATA 'Programs\Pofis'),
    [string]$ShortcutPath = (Join-Path ([Environment]::GetFolderPath('Programs')) 'Pofis.lnk'),
    [string]$UserDataDir = (Join-Path $env:APPDATA 'Pofis'),
    [string]$RegistryPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Pofis'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Get-DownloadUri([string]$Value, [Uri]$Base) {
    $uri = if ($Base) { [Uri]::new($Base, $Value) } else { [Uri]$Value }
    if (-not $uri.IsAbsoluteUri -or $uri.UserInfo -or
        ($uri.Scheme -ne 'https' -and -not ($uri.Scheme -eq 'http' -and $uri.IsLoopback))) {
        throw 'İndirme adresi HTTPS olmalı. Yerel testte yalnız loopback HTTP kullanılabilir.'
    }
    return $uri
}

function Save-Download(
    [Uri]$Uri,
    [string]$Target,
    [long]$ExpectedSize = 0,
    [int]$MaxAttempts = 5,
    [int]$BaseRetryDelayMs = 2000,
    [int]$TimeoutMs = 0,
    [int]$ReadWriteTimeoutMs = 0
) {
    if ([IO.File]::Exists($Target)) { throw "İndirme tamamlanamadı: $($Uri.AbsolutePath) (hedef dosya zaten var)" }
    $part = "$Target.part"
    if ([IO.File]::Exists($part)) { [IO.File]::Delete($part) }
    $connectTimeout = if ($TimeoutMs -gt 0) { $TimeoutMs } elseif ($ExpectedSize -gt 0) { 120000 } else { 30000 }
    $readTimeout = if ($ReadWriteTimeoutMs -gt 0) { $ReadWriteTimeoutMs } elseif ($ExpectedSize -gt 0) { 90000 } else { 30000 }
    $interactive = $false
    if ($ExpectedSize -gt 0) { try { $interactive = -not [Console]::IsOutputRedirected } catch {} }
    $resume = $ExpectedSize -gt 0
    $offset = [long]0
    $completed = $false
    $lastReason = 'bağlantı kesildi'
    $lastTimeout = $false
    try {
        for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
            if (-not $resume) {
                $offset = [long]0
                if ([IO.File]::Exists($part)) { [IO.File]::Delete($part) }
            } elseif ([IO.File]::Exists($part)) {
                $offset = ([IO.FileInfo]::new($part)).Length
            } else {
                $offset = [long]0
            }
            $response = $null; $inputStream = $null; $outputStream = $null
            $wroteProgress = $false
            $retryable = $false
            $discardPart = $false
            try {
                # Stream via HttpWebRequest to inherit Windows proxy/TLS settings without buffering in memory.
                $currentUri = $Uri
                for ($hop = 0; $hop -lt 10; $hop++) {
                    $request = [Net.HttpWebRequest]::Create($currentUri)
                    $request.AllowAutoRedirect = $false
                    $request.UserAgent = 'Pofis-Installer/1.1'
                    $request.Timeout = $connectTimeout
                    $request.ReadWriteTimeout = $readTimeout
                    if ($offset -gt 0) { $request.AddRange($offset) }
                    $candidate = $request.GetResponse()
                    $status = [int]$candidate.StatusCode
                    if ($status -in @(301, 302, 303, 307, 308)) {
                        $location = $candidate.Headers['Location']
                        $candidate.Dispose()
                        if ([string]::IsNullOrWhiteSpace($location)) { throw 'Yönlendirme adresi eksik.' }
                        $nextUri = Get-DownloadUri $location $currentUri
                        if ($currentUri.Scheme -eq 'https' -and $nextUri.Scheme -ne 'https') {
                            throw 'İndirme yönlendirmesi HTTPS olmalı.'
                        }
                        $currentUri = $nextUri
                        continue
                    }
                    $response = $candidate
                    break
                }
                if ($null -eq $response) { throw 'Çok fazla yönlendirme.' }
                $null = Get-DownloadUri $response.ResponseUri.AbsoluteUri $null
                $status = [int]$response.StatusCode
                $fileMode = [IO.FileMode]::Create
                if ($offset -gt 0) {
                    $contentRange = $response.Headers['Content-Range']
                    if ($status -eq 206 -and $contentRange -match ('^bytes\s+' + $offset + '-')) {
                        $fileMode = [IO.FileMode]::Append
                    } else {
                        $resume = $false
                        $offset = [long]0
                    }
                }
                $expectedRemaining = $response.ContentLength
                $inputStream = $response.GetResponseStream()
                $outputStream = [IO.File]::Open($part, $fileMode)
                $buffer = New-Object byte[] 65536
                $written = [long]0
                $total = $offset
                $lastReport = [DateTime]::MinValue
                while ($true) {
                    $read = $inputStream.Read($buffer, 0, $buffer.Length)
                    if ($read -le 0) { break }
                    $total += $read
                    if ($ExpectedSize -gt 0 -and $total -gt $ExpectedSize) {
                        throw [InvalidOperationException]::new('İndirilen dosya beklenen boyutu aşıyor.')
                    }
                    $outputStream.Write($buffer, 0, $read)
                    $written += $read
                    if ($interactive) {
                        $now = [DateTime]::UtcNow
                        if (($now - $lastReport).TotalMilliseconds -ge 500 -or $total -eq $ExpectedSize) {
                            $percent = [Math]::Min(100, [int][Math]::Floor(($total * 100.0) / $ExpectedSize))
                            Write-Host -NoNewline ("`r  {0}% ({1:N1} / {2:N1} MB)   " -f $percent, ($total / 1MB), ($ExpectedSize / 1MB))
                            $wroteProgress = $true
                            $lastReport = $now
                        }
                    }
                }
                if ($wroteProgress) { Write-Host ''; $wroteProgress = $false }
                if ($expectedRemaining -ge 0 -and $written -ne $expectedRemaining) {
                    throw [IO.IOException]::new('İndirme bağlantısı tamamlanmadan kesildi.')
                }
                $completed = $true
                break
            } catch {
                if ($wroteProgress) { Write-Host '' }
                $ex = $_.Exception
                while ($ex -is [Management.Automation.MethodInvocationException] -and $ex.InnerException) {
                    $ex = $ex.InnerException
                }
                $lastTimeout = $false
                if ($ex -is [Net.WebException]) {
                    if ($ex.Response -is [Net.HttpWebResponse]) {
                        $httpStatus = [int]$ex.Response.StatusCode
                        $ex.Response.Dispose()
                        $lastReason = "HTTP $httpStatus"
                        if ($httpStatus -eq 416 -and $resume) {
                            $discardPart = $true
                            $retryable = $true
                        } elseif ($httpStatus -in @(408, 429, 500, 502, 503, 504)) {
                            $retryable = $true
                        }
                    } else {
                        $lastTimeout = $ex.Status -eq [Net.WebExceptionStatus]::Timeout
                        $lastReason = if ($lastTimeout) { 'zaman aşımı' } else { $ex.Message }
                        $retryable = $ex.Status -ne [Net.WebExceptionStatus]::TrustFailure
                    }
                } elseif ($ex -is [IO.IOException]) {
                    $inner = $ex.InnerException
                    while ($inner) {
                        if ($inner -is [Net.Sockets.SocketException] -and $inner.SocketErrorCode -eq [Net.Sockets.SocketError]::TimedOut) {
                            $lastTimeout = $true
                            break
                        }
                        $inner = $inner.InnerException
                    }
                    $lastReason = if ($lastTimeout) { 'zaman aşımı' } else { $ex.Message }
                    $retryable = $true
                } else {
                    $lastReason = $ex.Message
                }
            } finally {
                if ($outputStream) { $outputStream.Dispose() }
                if ($inputStream) { $inputStream.Dispose() }
                if ($response) { $response.Dispose() }
            }
            if ($retryable -and $attempt -lt $MaxAttempts) {
                if ($discardPart -and [IO.File]::Exists($part)) { [IO.File]::Delete($part) }
                Write-Host "İndirme kesildi, yeniden deneniyor ($($attempt + 1)/$MaxAttempts)…"
                $delayMs = [int]($BaseRetryDelayMs * [Math]::Pow(2, $attempt - 1))
                if ($delayMs -gt 0) { Start-Sleep -Milliseconds $delayMs }
                continue
            }
            break
        }
        if ($completed) {
            [IO.File]::Move($part, $Target)
            return
        }
        if ($lastTimeout) {
            throw "İndirme tamamlanamadı: $($Uri.AbsolutePath) (zaman aşımı). Ağ bağlantını kontrol edip yeniden dene."
        }
        throw "İndirme tamamlanamadı: $($Uri.AbsolutePath) ($lastReason)"
    } finally {
        if ([IO.File]::Exists($part)) { [IO.File]::Delete($part) }
    }
}

function Write-AtomicJson([string]$Path, $Value) {
    $temporary = "$Path.$([Guid]::NewGuid().ToString('N')).tmp"
    try {
        [IO.File]::WriteAllText($temporary, ($Value | ConvertTo-Json -Depth 8), [Text.UTF8Encoding]::new($false))
        for ($attempt = 0; $attempt -lt 5; $attempt++) {
            try {
                if (Test-Path -LiteralPath $Path) { [IO.File]::Replace($temporary, $Path, [NullString]::Value) }
                else { [IO.File]::Move($temporary, $Path) }
                return
            } catch {
                $cause = $_.Exception
                while ($cause.InnerException) { $cause = $cause.InnerException }
                $code = $cause.HResult -band 0xFFFF
                # Sharing/lock violations and ERROR_UNABLE_TO_REMOVE_REPLACED can be transient.
                if ($code -notin @(32, 33, 1175) -or $attempt -eq 4) {
                    throw "Kurulum kaydı yenilenemedi ($([IO.Path]::GetFileName($Path)), Windows $code): $($cause.Message)"
                }
                Start-Sleep -Milliseconds 150
            }
        }
    } finally {
        if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) }
    }
}

function Assert-RequiredFiles([string]$Directory, [string]$Version) {
    foreach ($relative in @('Pofis.exe', 'resources\app\package.json',
        'resources\app\electron\main.cjs', 'resources\app\electron\server-entry.cjs',
        'resources\app\electron\server.cjs', 'resources\app\electron\startup.cjs', 'resources\app\electron\platform.cjs',
        'resources\app\electron\uninstall.ps1',
        'resources\app\server\server.js', 'release.json')) {
        if (-not [IO.File]::Exists((Join-Path $Directory $relative))) { throw "Paket eksik: $relative" }
    }
    # Current Windows bundles seal the server and dependencies in one ASAR file.
    # Keep validating older unpacked installations during same-version reuse.
    if (-not [IO.File]::Exists((Join-Path $Directory 'resources\app\server.asar'))) {
        foreach ($relative in @('resources\app\server\.next\BUILD_ID', 'resources\app\server\node_modules\next\package.json')) {
            if (-not [IO.File]::Exists((Join-Path $Directory $relative))) { throw "Paket eksik: $relative" }
        }
    }
    $release = Get-Content -LiteralPath (Join-Path $Directory 'release.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $app = Get-Content -LiteralPath (Join-Path $Directory 'resources\app\package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($release.version -ne $Version -or $app.version -ne $Version -or
        $release.platform -ne 'win32' -or $release.arch -ne 'x64') { throw 'Paket sürümü veya mimarisi manifestle eşleşmiyor.' }
    foreach ($relative in @('Pofis.exe')) {
        $stream = [IO.File]::OpenRead((Join-Path $Directory $relative))
        $reader = [IO.BinaryReader]::new($stream)
        try {
            if ($reader.ReadUInt16() -ne 0x5A4D) { throw 'Paket geçerli bir Windows uygulaması içermiyor.' }
            $stream.Position = 0x3C
            $offset = $reader.ReadInt32()
            $stream.Position = $offset
            if ($reader.ReadUInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne 0x8664) { throw 'Paket Windows x64 ile uyumlu değil.' }
        } finally { $reader.Dispose() }
    }
}

function Expand-VerifiedArchive([string]$Archive, [string]$Directory) {
    $zip = [IO.Compression.ZipFile]::OpenRead($Archive)
    $prefix = [IO.Path]::GetFullPath($Directory).TrimEnd('\') + '\'
    try {
        $files = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        foreach ($entry in $zip.Entries) {
            if ($entry.FullName.Contains(':') -or (($entry.ExternalAttributes -shr 16) -band 0xF000) -eq 0xA000) {
                throw 'Pakette desteklenmeyen dosya yolu var.'
            }
            $target = [IO.Path]::GetFullPath([IO.Path]::Combine($Directory, $entry.FullName))
            if (-not $target.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Paket kurulum dizininin dışına yazmaya çalışıyor.' }
            if ($entry.Name -and -not $files.Add($target)) { throw 'Pakette aynı dosya yolu birden fazla kez bulunuyor.' }
            if ($entry.Name -and [IO.File]::Exists(('\\?\' + $target))) { throw 'Paket açılacak dizinde aynı dosya bulunuyor.' }
        }
        # Validate the whole archive before handing it to Windows' native extractor.
        $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
        if ([IO.File]::Exists($tar)) {
            & $tar -x -k -f $Archive -C $Directory
            if ($LASTEXITCODE -ne 0) { throw 'Paket açılamadı. Kurulum komutunu yeniden çalıştırabilirsin.' }
            return
        }
        foreach ($entry in $zip.Entries) {
            $target = [IO.Path]::GetFullPath([IO.Path]::Combine($Directory, $entry.FullName))
            # Normalize and check containment before applying the Windows long-path prefix.
            $target = '\\?\' + $target
            if (-not $entry.Name) { [IO.Directory]::CreateDirectory($target) | Out-Null; continue }
            [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
            $inputStream = $entry.Open()
            $outputStream = [IO.File]::Open($target, [IO.FileMode]::CreateNew)
            try { $inputStream.CopyTo($outputStream) } finally { $inputStream.Dispose(); $outputStream.Dispose() }
        }
    } finally { $zip.Dispose() }
}

function Get-InstalledProcess {
    $prefix = (Join-Path $InstallRoot 'versions').TrimEnd('\') + '\'
    @(Get-Process -ErrorAction Stop | Where-Object {
        try { $_.Path -and $_.Path.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) } catch { $false }
    })
}

function Confirm-PofisClose([string]$Message, [switch]$ForceClose) {
    Write-Host ''
    Write-Host '------------------------------------------------------------'
    Write-Host '   /\_/\'
    if ($ForceClose) { Write-Host '  ( o.o )   Pofis | Zorla kapatma onayı' -ForegroundColor Yellow }
    else { Write-Host '  ( o.o )   Pofis | Uygulama açık' -ForegroundColor Cyan }
    Write-Host '   > ^ <'
    Write-Host '------------------------------------------------------------'
    Write-Host $Message
    Write-Host ''
    if ($ForceClose) { Write-Host '  e = Uygulamayı zorla kapat ve güncellemeye devam et' }
    else { Write-Host '  e = Uygulamayı kapat ve güncellemeye devam et' }
    Write-Host '  h veya Enter = Güncellemeyi iptal et'
    Write-Host ''
    try { $answer = Read-Host 'Seçimin [e/H]' }
    catch { throw "Pofis açık. Onay alınamadı. Pofis’i kapatıp komutu yeniden çalıştırabilirsin." }
    return $answer -imatch '^(e|evet)$'
}

function Wait-PofisClosed {
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    $pollMs = if ((Test-Path Variable:script:CloseWaitPollMs) -and $script:CloseWaitPollMs -gt 0) { [int]$script:CloseWaitPollMs } else { 200 }
    do {
        if (@(Get-InstalledProcess).Count -eq 0) { return $true }
        Start-Sleep -Milliseconds $pollMs
    } while ([DateTime]::UtcNow -lt $deadline)
    return $false
}

function Close-PofisForUpdate {
    if (@(Get-InstalledProcess).Count -eq 0) { return }
    if (-not (Confirm-PofisClose 'Yeni sürüm hazır. Devam etmek için açık Pofis kapanacak.')) {
        throw 'Güncelleme iptal edildi. Kurulu sürüm aynı kaldı.'
    }
    $quitRequested = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($process in @(Get-InstalledProcess)) {
        # New versions hide on close. Ask the exact executable/profile to quit before the legacy window fallback.
        if ($process.PSObject.Properties['Path'] -and $process.Path -and
            [IO.Path]::GetFileName($process.Path) -ieq 'Pofis.exe' -and
            (Test-Path -LiteralPath $process.Path) -and $quitRequested.Add($process.Path)) {
            $null = Start-Process -FilePath $process.Path -WindowStyle Hidden `
                -ArgumentList @('--pofis-quit', ('--user-data-dir="' + $UserDataDir + '"')) -PassThru
        }
        if (-not $process.HasExited -and $process.MainWindowHandle -ne 0) { $null = $process.CloseMainWindow() }
    }
    if (Wait-PofisClosed) { return }
    if (-not (Confirm-PofisClose "Pofis henüz kapanmadı. Zorla kapatılsın mı?`nKaydedilmemiş değişiklikler kaybolabilir." -ForceClose)) {
        throw "Güncelleme iptal edildi. Kurulu sürüm aynı kaldı. Pofis’i kapatıp yeniden deneyebilirsin."
    }
    # Enumerate again after consent and terminate individual processes, never all matching names.
    foreach ($process in @(Get-InstalledProcess)) {
        if (-not $process.HasExited) { $process.Kill() }
    }
    if (-not (Wait-PofisClosed)) { throw 'Pofis kapanmadığı için güncelleme durdu. Kurulu sürüm aynı kaldı.' }
}

function Set-PofisShortcutIdentity([string]$Path) {
    if (-not ('Pofis.ShortcutIdentity' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace Pofis {
    public static class ShortcutIdentity {
        [StructLayout(LayoutKind.Sequential)] struct PropertyKey { public Guid format; public uint id; }
        [StructLayout(LayoutKind.Explicit, Size=24)] struct PropVariant {
            [FieldOffset(0)] public ushort type;
            [FieldOffset(8)] public IntPtr value;
        }
        [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IPropertyStore {
            [PreserveSig] int GetCount(out uint count);
            [PreserveSig] int GetAt(uint index, out PropertyKey key);
            [PreserveSig] int GetValue(ref PropertyKey key, out PropVariant value);
            [PreserveSig] int SetValue(ref PropertyKey key, ref PropVariant value);
            [PreserveSig] int Commit();
        }
        [DllImport("shell32.dll", CharSet=CharSet.Unicode, PreserveSig=true)]
        static extern int SHGetPropertyStoreFromParsingName(string path, IntPtr context, uint flags, ref Guid iid, out IPropertyStore store);
        public static void Set(string path) {
            Guid iid = typeof(IPropertyStore).GUID;
            IPropertyStore store;
            Marshal.ThrowExceptionForHR(SHGetPropertyStoreFromParsingName(path, IntPtr.Zero, 2, ref iid, out store));
            var key = new PropertyKey { format = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), id = 5 };
            var value = new PropVariant { type = 31, value = Marshal.StringToCoTaskMemUni("app.pofis.client") };
            try {
                Marshal.ThrowExceptionForHR(store.SetValue(ref key, ref value));
                Marshal.ThrowExceptionForHR(store.Commit());
            } finally {
                Marshal.FreeCoTaskMem(value.value);
                Marshal.ReleaseComObject(store);
            }
        }
    }
}
'@
    }
    [Pofis.ShortcutIdentity]::Set($Path)
}

function Update-PofisAutoStart([string]$Executable) {
    $runKey = $null
    try {
        $runKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\Microsoft\Windows\CurrentVersion\Run', $true)
        if ($null -eq $runKey) { return }
        $prefix = (Join-Path $InstallRoot 'versions').TrimEnd('\') + '\'
        foreach ($name in $runKey.GetValueNames()) {
            $raw = [string]$runKey.GetValue($name, '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
            $trimmed = $raw.Trim()
            $target = if ($trimmed.StartsWith('"')) {
                $end = $trimmed.IndexOf('"', 1)
                if ($end -gt 1) { $trimmed.Substring(1, $end - 1) } else { $trimmed.Trim('"') }
            } else { $trimmed }
            if ($target.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
                $newValue = '"' + $Executable + '" --user-data-dir="' + $UserDataDir + '"'
                $runKey.SetValue($name, $newValue, [Microsoft.Win32.RegistryValueKind]::String)
            }
        }
    } finally {
        if ($null -ne $runKey) { $runKey.Dispose() }
    }
}

function Set-PofisShortcut([string]$Executable) {
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($ShortcutPath)) | Out-Null
    $shell = New-Object -ComObject WScript.Shell
    $temporary = [IO.Path]::Combine([IO.Path]::GetDirectoryName($ShortcutPath), ([Guid]::NewGuid().ToString('N') + '.lnk'))
    try {
        $shortcut = $shell.CreateShortcut($temporary)
        $shortcut.TargetPath = $Executable
        $shortcut.WorkingDirectory = [IO.Path]::GetDirectoryName($Executable)
        $shortcut.Arguments = '--user-data-dir="' + $UserDataDir + '"'
        $shortcut.IconLocation = "$Executable,0"
        $shortcut.Description = 'Pofis'
        $shortcut.Save()
        Set-PofisShortcutIdentity $temporary
        Move-Item -LiteralPath $temporary -Destination $ShortcutPath -Force
    } finally { [Runtime.InteropServices.Marshal]::ReleaseComObject($shell) | Out-Null }
}

function Start-VerifiedPofis([string]$Executable, [string]$Version) {
    Write-Host 'Pofis açılıyor…'
    $id = [Guid]::NewGuid().ToString('N')
    $resultPath = Join-Path $UserDataDir "launch-results\$id.json"
    $process = Start-Process -FilePath $Executable -WorkingDirectory ([IO.Path]::GetDirectoryName($Executable)) -WindowStyle Normal `
        -ArgumentList @("--startup-id=$id", ('--user-data-dir="' + $UserDataDir + '"')) -PassThru
    $deadline = [DateTime]::UtcNow.AddSeconds(45)
    $verified = $false
    try {
        while ([DateTime]::UtcNow -lt $deadline) {
            if (Test-Path -LiteralPath $resultPath) {
                $result = Get-Content -LiteralPath $resultPath -Raw -Encoding UTF8 | ConvertFrom-Json
                if ($result.requestId -ne $id -or $result.schemaVersion -ne 1) { throw 'Açılış sonucu doğrulanamadı.' }
                if ($result.status -ne 'ready') { throw $result.message }
                $running = Get-Process -Id $result.pid -ErrorAction SilentlyContinue
                if (-not $running -or $result.version -ne $Version -or -not $result.windowReady -or
                    -not $running.Path.Equals($Executable, [StringComparison]::OrdinalIgnoreCase)) {
                    throw 'Çalışan Pofis sürümü doğrulanamadı. Açık Pofis pencerelerini kapatıp yeniden dene.'
                }
                Write-Host 'Pofis hazır'
                $verified = $true
                return
            }
            Start-Sleep -Milliseconds 150
            $process.Refresh()
            # A secondary instance may exit before the primary writes its result.
        }
        throw 'Pofis penceresi 45 saniye içinde hazır olmadı. Açık Pofis pencerelerini kapatıp yeniden dene.'
    } finally {
        # Allow a failed Electron process to release its single-instance lock before retry.
        if (-not $verified) { $null = $process.WaitForExit(10000) }
        if (Test-Path -LiteralPath $resultPath) { Remove-Item -LiteralPath $resultPath -Force }
    }
}

function Register-Pofis([string]$Directory, [string]$Version) {
    $uninstaller = Join-Path $InstallRoot 'uninstall.ps1'
    # Windows PowerShell 5.1 reads local scripts using the system code page without a BOM.
    [IO.File]::WriteAllText($uninstaller, [IO.File]::ReadAllText((Join-Path $Directory 'resources\app\electron\uninstall.ps1')), [Text.UTF8Encoding]::new($true))
    $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $command = '"' + $powershell + '" -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $uninstaller + '"'
    New-Item -Path $RegistryPath -Force | Out-Null
    foreach ($entry in @{
        DisplayName = 'Pofis'; DisplayVersion = $Version; Publisher = 'Mert Ercan';
        URLInfoAbout = 'https://pofis.app';
        InstallLocation = $InstallRoot; DisplayIcon = (Join-Path $Directory 'Pofis.exe'); UninstallString = $command
    }.GetEnumerator()) {
        New-ItemProperty -LiteralPath $RegistryPath -Name $entry.Key -Value $entry.Value -PropertyType String -Force | Out-Null
    }
    foreach ($name in @('NoModify', 'NoRepair')) {
        New-ItemProperty -LiteralPath $RegistryPath -Name $name -Value 1 -PropertyType DWord -Force | Out-Null
    }
}

$lock = $null
$stage = $null
$archive = $null
$manifestFile = $null
$previous = $null
$exitCode = 0
try {
    Write-Host 'Pofis kurulumu başlatılıyor…'
    Write-Host 'Sistem kontrol ediliyor…'
    if ([Environment]::OSVersion.Platform -ne 'Win32NT' -or [Environment]::OSVersion.Version.Major -lt 10) { throw 'Windows 10 veya üzeri gerekli.' }
    $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    if ($arch -ne 'AMD64') { throw 'Bu dağıtım Windows x64 içindir. Bu mimari henüz desteklenmiyor.' }
    Write-Host 'Windows x64 bulundu'
    $InstallRoot = [IO.Path]::GetFullPath($InstallRoot)
    $UserDataDir = [IO.Path]::GetFullPath($UserDataDir)
    $ShortcutPath = [IO.Path]::GetFullPath($ShortcutPath)
    if ($RegistryPath -notmatch '^HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Pofis(?:-[a-f0-9]{32})?$') {
        throw 'Kaldırma kaydı geçersiz.'
    }
    if ($UserDataDir.StartsWith($InstallRoot.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase) -or $UserDataDir -eq $InstallRoot) {
        throw 'Kullanıcı verileri kurulum dizininden ayrı tutulmalı.'
    }
    [IO.Directory]::CreateDirectory($InstallRoot) | Out-Null
    try { $lock = [IO.File]::Open((Join-Path $InstallRoot 'install.lock'), [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None) }
    catch { throw 'Kurulum dizinine yazılamıyor veya başka bir Pofis kurulumu çalışıyor.' }
    $versions = Join-Path $InstallRoot 'versions'
    [IO.Directory]::CreateDirectory($versions) | Out-Null
    $statePath = Join-Path $InstallRoot 'installed.json'
    if (Test-Path -LiteralPath $statePath) { $previous = Get-Content -LiteralPath $statePath -Raw -Encoding UTF8 | ConvertFrom-Json }
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $source = Get-DownloadUri $ManifestUrl $null
    $manifestFile = Join-Path $InstallRoot ([Guid]::NewGuid().ToString('N') + '.json')
    Save-Download $source $manifestFile
    $manifest = Get-Content -LiteralPath $manifestFile -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($manifest.schemaVersion -ne 1 -or $manifest.platform -ne 'win32' -or $manifest.arch -ne 'x64' -or
        $manifest.version -notmatch '^\d+\.\d+\.\d+$' -or $manifest.sha256 -notmatch '^[a-fA-F0-9]{64}$' -or $manifest.size -le 0) {
        throw 'Dağıtım manifesti geçersiz.'
    }
    if ($previous) {
        if ($previous.version -notmatch '^\d+\.\d+\.\d+$' -or $previous.directory -notmatch '^[a-f0-9]{32}$') { throw 'Mevcut kurulum kaydı geçersiz.' }
        if ([Version]$manifest.version -lt [Version]$previous.version) { throw 'Dağıtım kurulu sürümden eski. Sürüm düşürülmedi.' }
        if ($previous.version -eq $manifest.version) {
            if ($previous.sha256 -ne $manifest.sha256) { throw 'Aynı sürümün paket içeriği değişmiş. Yeni bir sürüm numarası gerekli.' }
            $current = Join-Path $versions $previous.directory
            Assert-RequiredFiles $current $previous.version
            Write-Host "Pofis güncel ($($previous.version))"
            Set-PofisShortcut (Join-Path $current 'Pofis.exe')
            Update-PofisAutoStart (Join-Path $current 'Pofis.exe')
            Register-Pofis $current $previous.version
            # Load the verified package's cleanup functions without executing a local script file.
            . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $InstallRoot 'uninstall.ps1'))))
            Remove-PofisVersions $InstallRoot $previous.directory
            Start-VerifiedPofis (Join-Path $current 'Pofis.exe') $previous.version
            return
        }
    }
    Write-Host 'Pofis indiriliyor…'
    $archive = Join-Path $InstallRoot ([Guid]::NewGuid().ToString('N') + '.zip')
    Save-Download (Get-DownloadUri $manifest.url $source) $archive $manifest.size
    Write-Host 'Paket doğrulanıyor…'
    if ((Get-Item -LiteralPath $archive).Length -ne $manifest.size -or
        (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $manifest.sha256) { throw 'Paket bütünlüğü doğrulanamadı. Mevcut kurulum korundu.' }
    $directory = [Guid]::NewGuid().ToString('N')
    # Prepare an inactive version in place. The atomic installed.json write activates it;
    # Directory.Move on deeply nested Next output fails under Windows PowerShell 5.1.
    $stage = Join-Path $versions $directory
    [IO.Directory]::CreateDirectory($stage) | Out-Null
    Expand-VerifiedArchive $archive $stage
    Assert-RequiredFiles $stage $manifest.version
    Close-PofisForUpdate
    $target = $stage
    $state = @{ schemaVersion = 1; version = $manifest.version; sha256 = $manifest.sha256; directory = $directory
        installRoot = $InstallRoot; shortcutPath = $ShortcutPath; registryPath = $RegistryPath }
    Write-AtomicJson $statePath $state
    $stage = $null
    Set-PofisShortcut (Join-Path $target 'Pofis.exe')
    Update-PofisAutoStart (Join-Path $target 'Pofis.exe')
    Register-Pofis $target $manifest.version
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $InstallRoot 'uninstall.ps1'))))
    Remove-PofisVersions $InstallRoot $directory
    Start-VerifiedPofis (Join-Path $target 'Pofis.exe') $manifest.version
    Write-Host "Kurulum tamamlandı · Pofis $($manifest.version)"
} catch {
    $exitCode = 1
    Write-Host "Pofis: $($_.Exception.Message)" -ForegroundColor Red
} finally {
    foreach ($temporary in @($archive, $manifestFile, $stage)) {
        if ($temporary -and (Test-Path -LiteralPath $temporary)) {
            $resolved = [IO.Path]::GetFullPath($temporary)
            if (-not $resolved.StartsWith($InstallRoot.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Geçici dosya temizleme sınırı aşıldı.' }
            if ([IO.Directory]::Exists($resolved)) { [IO.Directory]::Delete(('\\?\' + $resolved), $true) }
            else { [IO.File]::Delete($resolved) }
        }
    }
    if ($lock) { $lock.Dispose() }
}
if ($exitCode -ne 0) { throw 'Pofis kurulumu tamamlanamadı. Yukarıdaki açıklamayı izleyip yeniden dene.' }
