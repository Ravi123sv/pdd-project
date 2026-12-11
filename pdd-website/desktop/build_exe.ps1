$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    throw "C# compiler not found at $csc"
}

$src = Join-Path $PSScriptRoot "NeuroSignalLauncher.cs"
$outWeb = Join-Path $PSScriptRoot "..\frontend\public\downloads\neurosignal.exe"
$outApp = Join-Path $PSScriptRoot "..\..\pdd-app\frontend\public\downloads\neurosignal.exe"

& $csc /nologo /target:winexe /optimize+ /platform:anycpu /out:$outWeb /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.dll $src
if ($LASTEXITCODE -ne 0) {
    throw "Compilation failed with exit code $LASTEXITCODE"
}

Copy-Item $outWeb $outApp -Force
Write-Output "Built: $outWeb ($((Get-Item $outWeb).Length) bytes)"
