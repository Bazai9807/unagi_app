$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$work = Join-Path $env:TEMP ("unagi-play-" + [guid]::NewGuid())
if ($work -match '[^\x00-\x7f]') { throw 'Set TEMP to a directory with an ASCII path.' }
foreach ($name in 'google-play-upload.json','google-play-upload.p12') {
  if (!(Test-Path -LiteralPath (Join-Path $HOME ".unagi/$name"))) { throw "Missing upload file: $name" }
}
New-Item -ItemType Directory -Path $work | Out-Null
Write-Host "Release workspace $work"
foreach ($path in 'android','lib','assets','pubspec.yaml','pubspec.lock') {
  if (Test-Path -LiteralPath "$root/$path" -PathType Leaf) {
    Copy-Item -LiteralPath "$root/$path" -Destination $work
  } else {
    robocopy "$root/$path" "$work/$path" /E /XD .gradle .kotlin build .idea /XF local.properties *.iml /NFL /NDL /NJH /NJS
    if ($LASTEXITCODE -ge 8) { throw 'Copy failed' }
  }
}
Push-Location $work
try {
  flutter pub get --enforce-lockfile
  if ($LASTEXITCODE) { throw 'Dependency resolution failed' }
  flutter build appbundle --release --no-pub
  if ($LASTEXITCODE) { throw 'Bundle build failed' }
  $bundle = 'build/app/outputs/bundle/release/app-release.aab'
  jarsigner -verify $bundle
  if ($LASTEXITCODE) { throw 'Signature check failed' }
  if (!(jar tf $bundle | Select-String '^META-INF/.*\.(RSA|DSA|EC)$')) { throw 'Unsigned bundle' }
  $out = Join-Path $root 'build/app/outputs/bundle/release'
  New-Item -ItemType Directory -Force -Path $out | Out-Null
  Copy-Item -LiteralPath $bundle -Destination $out
  Copy-Item -LiteralPath 'build/app/outputs/mapping/release/mapping.txt' -Destination $out
  Write-Host "Verified bundle and mapping saved in $out"
} finally { Pop-Location }