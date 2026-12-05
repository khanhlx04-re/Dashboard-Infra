# Runs tests/run.html in headless Edge and prints the result text. Exit 1 on failure.
$root = Split-Path -Parent $PSScriptRoot
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
$url = 'file:///' + (Join-Path $root 'tests\run.html').Replace('\', '/')
$tmp = Join-Path $env:TEMP 'infra-dash-edge-profile'
$dom = & $edge --headless=new --disable-gpu --no-first-run "--user-data-dir=$tmp" --virtual-time-budget=5000 --dump-dom $url 2>$null | Out-String
$m = [regex]::Match($dom, '<pre id="out">([\s\S]*?)</pre>')
$text = [System.Net.WebUtility]::HtmlDecode($m.Groups[1].Value)
$text
if ($text -notmatch 'ALL PASS') { exit 1 }
