# Lampa Desktop 1.6.0-ac3.24: Windows startup QA

## Scope and evidence

This QA branch is based on the exact `ARST113/electron` tag
`v44.4.4-ac3-eac3` (288793f5c59cdb1507024a80803f75f49e812700),
not the current Lampa Desktop main branch or its Tauri migration.

The supplied startup diagnostic showed two failures after BrowserWindow creation.
Both reached Electron's HTTP response callback and Node's Undici
`Headers.set`. A response header could not be represented as a ByteString.
The log does not identify a particular header, host or plugin.

The change in `lib/browser/api/net-fetch.ts` catches a rejected header
conversion, aborts that request and rejects its fetch promise instead of
allowing a synchronous exception to escape the response callback.
Valid headers are unchanged. This is containment, not a guarantee of
successful navigation if the rejected response is essential for the page.

On Node 24, with the original Electron function and a mock request transport,
three tests passed and the containment regression failed. With this change, all
four passed (normal response and body, valid Latin-1 metadata, rejection
without an escaping exception followed by another successful request, HEAD).
The test does not send network requests.

Historical release CI established a clean Windows startup:
https://github.com/ARST113/lampa-desktop/actions/runs/38455301770/job/115496383276

A fresh native Windows run of the original archive and a rebuilt patched
Electron has not been completed. Do not equate the offline tests with a fixed
Windows executable.

## Windows Coding Agent: required checks

Use a separate temporary workspace. Do not replace an installed Lampa,
delete/modify the user's LampaData, push to main, release a package, change
CI workflows, or open a third-party issue.

### 1. Run the exact offline regression (Node.js 24)

From the repository root on this branch:

```powershell
node --version
git rev-parse HEAD
git hash-object lib/browser/api/net-fetch.ts
node --test qa/lampa-net-fetch/check-net-fetch.cjs
```

Expected patched source blob: `976cfc046776850805f596d1320aa620bd48074f`;
all four tests pass.

To confirm baseline behaviour without changing the branch, export
the parent commit's original source to a temporary UTF-8 test file, then tell
the test to use it:

```powershell
$baseline = Join-Path ([System.IO.Path]::GetTempPath()) ("electron-net-fetch-" + [guid]::NewGuid().ToString() + ".ts")
$originalLines = git show HEAD^:lib/browser/api/net-fetch.ts
if ($LASTEXITCODE -ne 0) { throw "Cannot read original source" }
[IO.File]::WriteAllText($baseline, (($originalLines -join "`n") + "`n"), [Text.UTF8Encoding]::new($false))
try {
    $env:QA_NET_FETCH_SOURCE = $baseline
    node --test qa/lampa-net-fetch/check-net-fetch.cjs
    Write-Host "Baseline test exit code: $LASTEXITCODE (expected 1)"
} finally {
    Remove-Item Env:QA_NET_FETCH_SOURCE
    Remove-Item -LiteralPath $baseline
}
```

On the baseline the invalid-metadata case must fail with TypeError from
Headers.set; the other three pass.

### 2. Run the actual original Windows Portable ZIP

Release: https://github.com/ARST113/lampa-desktop/releases/tag/v1.6.0-ac3.24

Asset: `lampa-portable-zip-x64-1.6.0-ac3.24.zip`.
Size: 227125358 bytes.
SHA-256: `a27299d03d152fb86bddcc4cac7f4e36f82c9383c6d68acae89d650dda12bd35`.

The ZIP's `version` must be `44.4.4`, `ffmpeg.dll` SHA-256 must be
`5bc90fdd2831b324f2d902bf21c728d0f9e5a93c4340ba2e7271760ad14d0c93`.

```powershell
$qa = Join-Path ([System.IO.Path]::GetTempPath()) ("lampa-ac3-qa-" + [guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $qa | Out-Null
$zip = Join-Path $qa 'original.zip'
$url = 'https://github.com/ARST113/lampa-desktop/releases/download/v1.6.0-ac3.24/lampa-portable-zip-x64-1.6.0-ac3.24.zip'
curl.exe --fail --location --output $zip $url
if ($LASTEXITCODE -ne 0) { throw 'Download failed' }
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne 'a27299d03d152fb86bddcc4cac7f4e36f82c9383c6d68acae89d650dda12bd35') { throw 'ZIP checksum mismatch' }
$unpacked = Join-Path $qa 'original'
Expand-Archive -LiteralPath $zip -DestinationPath $unpacked
if ((Get-Content (Join-Path $unpacked 'version')).Trim() -ne '44.4.4') { throw 'Version mismatch' }
if ((Get-FileHash -LiteralPath (Join-Path $unpacked 'ffmpeg.dll') -Algorithm SHA256).Hash -ne '5bc90fdd2831b324f2d902bf21c728d0f9e5a93c4340ba2e7271760ad14d0c93') { throw 'Codec library checksum mismatch' }
```

If an existing Lampa is running, coordinate a safe close with the owner, or use
a separate Windows user/VM to avoid the single-instance lock. Do not terminate
the user's process without approval.
In this new directory launch `Lampa.exe` interactively, with a clean LampaData
(no profile copied). Watch the window for at least 60 seconds and record
whether the real Lampa page appears and remains responsive. Repeat using
another new unpacking or a separate untouched copy.

For each run record UTC start time, app version, visible result and relevant
lines from `%LOCALAPPDATA%\Lampa-NextGen\diagnostics\startup.log` (use a
time boundary to distinguish old entries). The portable profile will be the
new unpacked directory's LampaData. Do not publish raw profiles, credentials,
header values, cookies or logs containing personal details. No media download
is needed for startup QA. If failures occur only with a specific existing
profile, do not overwrite or reset it; request a minimal redacted description
of the relevant server/network setting.

### 3. Build and verify the patched Electron, only if local tooling is ready

The fork's `.github/workflows/custom-windows-ac3-eac3.yml` documents the
existing self-hosted AC3/EAC3 build configuration. This branch does not
modify or dispatch that workflow. Its scripted revision is the stock
`v44.4.4`; running it unmodified would not establish that the fix is in
the resulting binary.

Prefer the existing, idle Windows Chromium/Electron build environment and
cached sources (Visual Studio Build Tools, Windows SDK, depot_tools, fork
configuration, current build-tools wrapper). Avoid modifying global machine
settings; ask before installing toolchains or consuming major disk space or
changing an in-use build tree. Do not disable Defender or change its rules.

Use a separate checkout/snapshot based on the existing version-pinned build,
sync the corresponding Chromium dependencies and make the Electron checkout
contain this branch's exact `net-fetch.ts`. After source synchronization
verify the patched file's blob SHA and run all four tests inside that Electron
checkout. Keep the existing AC3/EAC3 arguments, including
`enable_platform_ac3_eac3_audio=true`,
`proprietary_codecs=true`, `ffmpeg_branding="Chrome"`,
and the pinned runtime version.
Build the `electron:electron_dist_zip` target with the existing Electron
build-tools configuration. Verify that the build really consumed the patched
file; do not assume that a same-version binary contains it.

For an isolated application smoke test use another copy of the exact Lampa
Portable ZIP, replacing its matching runtime files together with the rebuilt
distribution, never touching installed Lampa or another portable copy. Keep the
original packaged Lampa `resources/app.asar`, subtitle tools, app resources
and `portable.flag`. Verify the v44.4.4 runtime and AC3/EAC3 configuration.
Launch under the same conditions as step 2 with another clean profile; test
normal UI/navigation, restart, and capture only minimal redacted diagnostics.
Do not claim AC3 audio playback unless actually checked using authorized test
material.

Deliver separate results for original Windows startup, offline regression,
patched Windows startup, and any unverified playback. A newly built ZIP is not
a passing result until actually launched.
