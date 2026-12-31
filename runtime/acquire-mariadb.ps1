$ErrorActionPreference = 'Stop'
$version = '10.11.15'
$archiveName = "mariadb-$version-winx64.zip"
$baseUrl = "https://archive.mariadb.org/mariadb-$version/winx64-packages/"
$toolRoot = Join-Path $PSScriptRoot 'tools\mariadb'
New-Item -ItemType Directory -Force -Path $toolRoot | Out-Null
$checksumFile = Join-Path $toolRoot 'sha256sums.txt'
Invoke-WebRequest -Uri ($baseUrl + 'sha256sums.txt') -OutFile $checksumFile -TimeoutSec 30
$entry = @(Get-Content -LiteralPath $checksumFile | Where-Object { $_ -match ('\s+(\./)?' + [regex]::Escape($archiveName) + '$') })
if ($entry.Count -ne 1) { throw 'Official SHA256 manifest must contain exactly one matching ZIP entry' }
$expectedHash = ($entry[0] -split '\s+')[0].ToLowerInvariant()
if ($expectedHash -ne '857224ef39f6c52a14073578b30416784434208e18e26e2a72797acc3d7f3965') {
    throw 'Official manifest differs from the recorded MariaDB checksum; review before downloading'
}
$archivePath = Join-Path $toolRoot $archiveName
$valid = (Test-Path -LiteralPath $archivePath -PathType Leaf) -and ((Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash -eq $expectedHash)
if (!$valid) {
    & curl.exe --fail --location --max-time 180 --silent --show-error --output $archivePath ($baseUrl + $archiveName)
    if ($LASTEXITCODE -ne 0) { throw 'Official MariaDB portable ZIP download failed' }
}
if ((Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash -ne $expectedHash) { throw 'Official MariaDB SHA256 verification failed' }
$installRoot = Join-Path $toolRoot "mariadb-$version-winx64"
if (!(Test-Path -LiteralPath (Join-Path $installRoot 'bin\mariadbd.exe') -PathType Leaf)) {
    Expand-Archive -LiteralPath $archivePath -DestinationPath $toolRoot -Force
}
@{ version=$version; archive_url=($baseUrl + $archiveName); checksum_url=($baseUrl + 'sha256sums.txt'); sha256=$expectedHash; root=$installRoot } |
    ConvertTo-Json | Set-Content -LiteralPath (Join-Path $toolRoot 'verified-install.json') -Encoding utf8
Write-Output "Verified portable MariaDB $version at $installRoot"
Write-Output 'No Windows service installed; no database initialized or server started.'
