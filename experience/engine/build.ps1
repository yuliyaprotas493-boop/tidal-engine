$ErrorActionPreference = 'Stop'
$Manifest = Join-Path $PSScriptRoot 'Cargo.toml'
$EngineRoot = Split-Path $PSScriptRoot -Parent
$Web = Join-Path $EngineRoot 'web'
$DataSample = Join-Path $EngineRoot 'data\terrain\finland-129x129.f32'
if (-not (Test-Path -LiteralPath $DataSample)) {
    $DataScript = Join-Path $PSScriptRoot 'scripts\fetch_terrarium.py'
    python $DataScript
    if ($LASTEXITCODE -ne 0) { throw 'Terrarium sample fetch/decoding failed' }
}
$HostLine = (rustc -vV | Select-String '^host:').ToString()
$HostTriple = $HostLine -replace '^host:\s*', ''
$CargoArgs = @()
if ($HostTriple -eq 'x86_64-pc-windows-gnu') {
    $Sysroot = (rustc --print sysroot).Trim()
    $Linker = Join-Path $Sysroot 'lib\rustlib\x86_64-pc-windows-gnu\bin\rust-lld.exe'
    if (-not (Test-Path -LiteralPath $Linker)) { throw "rust-lld not found: $Linker" }
    $ToolDir = Join-Path $PSScriptRoot '.tools'
    New-Item -ItemType Directory -Force -Path $ToolDir | Out-Null
    $Config = Join-Path $ToolDir 'cargo-host-linker.toml'
    $LinkerToml = $Linker.Replace('\', '\\')
    $NL = [Environment]::NewLine
    $ConfigText = '[target.x86_64-pc-windows-gnu]' + $NL + 'linker = "' + $LinkerToml + '"' + $NL
    Set-Content -LiteralPath $Config -Value $ConfigText -Encoding utf8NoBOM
    $CargoArgs += @('--config', $Config)
}
$CargoArgs += @('build', '--locked', '--release', '--target', 'wasm32-unknown-unknown', '--manifest-path', $Manifest)
& cargo @CargoArgs
if ($LASTEXITCODE -ne 0) { throw 'WASM build failed' }
$ReleaseDir = Join-Path $PSScriptRoot 'target\wasm32-unknown-unknown\release'
$Wasm = Join-Path $ReleaseDir 'tidal_engine.wasm'
if (-not (Test-Path -LiteralPath $Wasm)) { throw "Expected WASM artifact missing: $Wasm" }

# Post-processing: binaryen wasm-opt -Oz. Resolved from PATH first, then the
# project-local install under experience/engine/.tools/binaryen (npm package
# `binaryen@132.0.0`). Only the wasm features rustc emits for this target are
# enabled (NOT --all-features, which writes GC/compact-import encodings that
# wasm-bindgen 0.2.130 rejects). If wasm-opt is missing this step is skipped and
# reported as skipped; sizes printed at the end are always measured from disk.
$WasmOpt = $null
$OnPath = Get-Command wasm-opt -ErrorAction SilentlyContinue
if ($OnPath) { $WasmOpt = $OnPath.Source } else {
    $LocalOpt = Join-Path $PSScriptRoot '.tools\binaryen\node_modules\.bin\wasm-opt.cmd'
    if (Test-Path -LiteralPath $LocalOpt) { $WasmOpt = $LocalOpt }
}
$WasmFeatures = @(
    '--enable-sign-ext', '--enable-bulk-memory', '--enable-mutable-globals',
    '--enable-nontrapping-float-to-int', '--enable-reference-types', '--enable-multivalue'
)
function Optimize-Wasm([string]$InputPath, [string]$OutputPath) {
    & $WasmOpt @WasmFeatures -Oz $InputPath -o $OutputPath
    return ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $OutputPath))
}
# cargo hard-links release\tidal_engine.wasm to deps\<crate>-<hash>.wasm, so the
# pristine cargo output is first copied for the size record; the release file
# itself is handed to wasm-bindgen unchanged.
# NOTE: running wasm-opt -Oz on the raw (stripped) cargo wasm BEFORE
# wasm-bindgen produced a 1.24 MB module that compiled fine but trapped at
# runtime with `RuntimeError: unreachable` inside start() in Chrome 159
# (wasm-bindgen 0.2.130 warns that the stripped module has no target_features
# section). That pre-pass is therefore NOT run; wasm-opt is applied only to the
# wasm-bindgen output below, which was verified to load and render in Chrome.
$CargoCopy = Join-Path $ReleaseDir 'tidal_engine.cargo.wasm'
Copy-Item -LiteralPath $Wasm -Destination $CargoCopy -Force
$CargoBytes = (Get-Item -LiteralPath $CargoCopy).Length
Remove-Item -LiteralPath (Join-Path $ReleaseDir 'tidal_engine.opt.wasm') -Force -ErrorAction SilentlyContinue

$LocalBindgen = Join-Path $PSScriptRoot '.tools\wasm-bindgen-0.2.130\wasm-bindgen-0.2.130-x86_64-pc-windows-msvc\wasm-bindgen.exe'
if (Test-Path -LiteralPath $LocalBindgen) { $Bindgen = $LocalBindgen } else {
    $Command = Get-Command wasm-bindgen -ErrorAction SilentlyContinue
    if (-not $Command) { throw 'Install official wasm-bindgen 0.2.130 under experience/engine/.tools or add it to PATH' }
    $Bindgen = $Command.Source
}
$Version = (& $Bindgen --version).Trim()
if ($Version -ne 'wasm-bindgen 0.2.130') { throw "Expected wasm-bindgen 0.2.130, found $Version" }
$Pkg = Join-Path $Web 'pkg'
New-Item -ItemType Directory -Force -Path $Pkg | Out-Null
# Input must be named tidal_engine.wasm: wasm-bindgen derives tidal_engine.js and
# tidal_engine_bg.wasm from the input file stem.
& $Bindgen $Wasm --target web --out-dir $Pkg
if ($LASTEXITCODE -ne 0) { throw 'wasm-bindgen step failed' }

# Second wasm-opt pass on the wasm-bindgen output (the file the page downloads).
$PairCheck = Join-Path $PSScriptRoot '../../tools/release/check-pair.mjs'
$PkgGlue = Join-Path $Pkg 'tidal_engine.js'
$PkgWasm = Join-Path $Pkg 'tidal_engine_bg.wasm'
if ($WasmOpt -and (Test-Path -LiteralPath $PkgWasm)) {
    $BindgenBytes = (Get-Item -LiteralPath $PkgWasm).Length
    $PkgOpt = Join-Path $Pkg 'tidal_engine_bg.opt.wasm'
    if (Optimize-Wasm $PkgWasm $PkgOpt) {
        $PkgOptBytes = (Get-Item -LiteralPath $PkgOpt).Length
        $CandidateOK = $false
        if ($PkgOptBytes -lt $BindgenBytes) {
            & node $PairCheck $PkgGlue $PkgOpt start set_biome
            $CandidateOK = ($LASTEXITCODE -eq 0)
        }
        if ($CandidateOK) {
            Copy-Item -LiteralPath $PkgOpt -Destination $PkgWasm -Force
            Write-Output ("wasm-opt -Oz applied to wasm-bindgen output: {0} -> {1} bytes" -f $BindgenBytes, $PkgOptBytes)
        } else {
            Write-Output ("optimized WASM did not shrink or failed initialization ({0} -> {1}); kept bindgen output" -f $BindgenBytes, $PkgOptBytes)
        }
        Remove-Item -LiteralPath $PkgOpt -Force -ErrorAction SilentlyContinue
    }
}

& node $PairCheck $PkgGlue $PkgWasm start set_biome
if ($LASTEXITCODE -ne 0) { throw 'WASM/glue initialization failed; not releasing' }
# Synchronize the text-only fallback after the last optimization (ASCII, no BOM).
[IO.File]::WriteAllText("$PkgWasm.b64", [Convert]::ToBase64String(
    [IO.File]::ReadAllBytes($PkgWasm), [Base64FormattingOptions]::InsertLineBreaks),
    [Text.Encoding]::ASCII)

# Real artifact size report (bytes measured on disk after this build).
foreach ($f in @($CargoCopy, $Wasm, $PkgWasm, (Join-Path $Pkg 'tidal_engine.js'))) {
    if (Test-Path -LiteralPath $f) {
        $len = (Get-Item -LiteralPath $f).Length
        Write-Output ("artifact {0}: {1} bytes ({2:N2} MiB, {3:N2} MB)" -f (Split-Path $f -Leaf), $len, ($len / 1MB), ($len / 1e6))
    }
}