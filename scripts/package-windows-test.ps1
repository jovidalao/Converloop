# Only the disposable hosted VM may trust the test identity, never an end user's PC.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Windows test signing requires a GitHub-hosted runner'
}

$publicFile = Join-Path $env:RUNNER_TEMP 'Converloop-Test.cer'
if ($env:GITHUB_REF -eq 'refs/heads/main' -or $env:GITHUB_REF -like 'refs/tags/v*') {
    if (!$env:WINDOWS_CERTIFICATE -or !$env:WINDOWS_CERTIFICATE_PASSWORD) {
        throw 'Missing Windows test signing secrets'
    }
    $cert = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new(
        [Convert]::FromBase64String($env:WINDOWS_CERTIFICATE),
        $env:WINDOWS_CERTIFICATE_PASSWORD,
        [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::EphemeralKeySet
    )
    [IO.File]::WriteAllBytes($publicFile, $cert.Export('Cert'))
    $cert.Dispose()
    if ((Get-FileHash $publicFile).Hash -ne '0A900F60482C71AF01E4AB5F29189E6F4143C8A95415E47B1AFA2764B201B934') {
        throw 'Unexpected Windows test signer'
    }
} else {
    # PRs exercise the same packaging path with a disposable, unrelated key.
    $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject 'CN=Converloop PR Test' `
        -CertStoreLocation Cert:\CurrentUser\My -KeyExportPolicy Exportable -NotAfter (Get-Date).AddDays(1)
    try {
        $env:WINDOWS_CERTIFICATE_PASSWORD = [Guid]::NewGuid().ToString('N')
        $env:WINDOWS_CERTIFICATE = [Convert]::ToBase64String($cert.Export('Pfx', $env:WINDOWS_CERTIFICATE_PASSWORD))
        [IO.File]::WriteAllBytes($publicFile, $cert.Export('Cert'))
    } finally {
        Remove-Item "Cert:\CurrentUser\My\$($cert.Thumbprint)" -DeleteKey
    }
}

$trusted = Import-Certificate -FilePath $publicFile -CertStoreLocation Cert:\LocalMachine\Root
try {
    node scripts/package-mygo.mjs --signed
    if ($LASTEXITCODE -ne 0) { throw 'Self-signed packaging failed' }
    Remove-Item Env:WINDOWS_CERTIFICATE, Env:WINDOWS_CERTIFICATE_PASSWORD
    ./scripts/package-smoke.ps1 -ExpectedSigner $trusted.Thumbprint
} finally {
    Remove-Item "Cert:\LocalMachine\Root\$($trusted.Thumbprint)"
}
