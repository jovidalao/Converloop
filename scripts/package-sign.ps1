param([Parameter(Mandatory=$true)][string]$File)
$ErrorActionPreference = 'Stop'
# Use the SDK for RFC 3161 SHA-256 timestamps. A temporary per-user store lets
# SignTool select the identity without passing a PFX password on its command line.
$tool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" |
    Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
if (!$tool) { throw 'Install SignTool from the Windows SDK' }
$storeName = 'ConverloopBuild-' + [Guid]::NewGuid().ToString('N')
$store = [System.Security.Cryptography.X509Certificates.X509Store]::new($storeName, 'CurrentUser')
$cert = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new(
    [Convert]::FromBase64String($env:WINDOWS_CERTIFICATE),
    $env:WINDOWS_CERTIFICATE_PASSWORD,
    [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::UserKeySet
)
Remove-Item Env:WINDOWS_CERTIFICATE, Env:WINDOWS_CERTIFICATE_PASSWORD
try {
    $store.Open('ReadWrite')
    $store.Add($cert)
    & $tool sign /s $storeName /sha1 $cert.Thumbprint /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 $File
    if ($LASTEXITCODE -ne 0) { throw "Signing failed for $File" }
    & $tool verify /pa /tw $File
    if ($LASTEXITCODE -ne 0) { throw "Authenticode verification failed for $File" }
} finally {
    $store.Close()
    $cert.Dispose()
    if (Test-Path "Cert:\CurrentUser\$storeName") {
        Remove-Item "Cert:\CurrentUser\$storeName" -Recurse -Force
    }
}
