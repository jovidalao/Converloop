# Only run on a clean CI runner. Never uninstall an existing user copy.
$ErrorActionPreference = 'Stop'
$base = Join-Path $env:LOCALAPPDATA 'Programs\Converloop MyGo'
if (Test-Path $base) { throw "Refusing to replace $base" }
$installer = Get-Item 'release/mygo/Converloop-v*-windows-x64.exe'
if (@($installer).Count -ne 1) { throw 'Expected one installer' }
foreach ($phase in 'install','upgrade') {
    $process = Start-Process -FilePath $installer.FullName -ArgumentList '/S' -PassThru -Wait
    if ($process.ExitCode -ne 0) { throw "Failed $phase, exit $($process.ExitCode)" }
    foreach ($name in 'Converloop.exe','node.exe','worker.cjs','Uninstall.exe') {
        if (!(Test-Path "$base\$name")) { throw "Missing $name" }
    }
    foreach ($dll in 'vcruntime140.dll','vcruntime140_1.dll','msvcp140.dll') {
        $signature = Get-AuthenticodeSignature -FilePath "$base\$dll"
        if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation,') {
            throw "Invalid Microsoft runtime signature for $dll"
        }
    }
    Push-Location $base
    try {
        'require("@napi-rs/keyring");require("sherpa-onnx-node");import("pdfjs-dist/legacy/build/pdf.mjs").then(()=>{if(!globalThis.DOMMatrix)process.exitCode=1})' | & .\node.exe -
        if ($LASTEXITCODE -ne 0) { throw 'Installed runtime failed' }
    } finally {
        Pop-Location
    }
}
$process = Start-Process -FilePath "$base\Uninstall.exe" -ArgumentList '/S' -Wait -PassThru
if ($process.ExitCode -ne 0 -or (Test-Path $base)) { throw 'Failed uninstall' }
