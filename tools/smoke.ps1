# Smoke test: load index.html in headless Edge (file access allowed) and print key rendered regions.
param([string]$Hash = 'map')
$root = Split-Path -Parent $PSScriptRoot
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
$url = 'file:///' + (Join-Path $root 'index.html').Replace('\', '/') + '#' + $Hash
$tmp = Join-Path $env:TEMP 'infra-dash-edge-profile'
$dom = & $edge --headless=new --disable-gpu --no-first-run --allow-file-access-from-files "--user-data-dir=$tmp" --window-size=1400,900 --virtual-time-budget=15000 --dump-dom $url 2>$null | Out-String
function Show($label, $pattern) { $m = [regex]::Match($dom, $pattern); "$label : " + ([regex]::Replace($m.Groups[1].Value, '<[^>]+>', ' ') -replace '\s+', ' ').Trim().Substring(0, [Math]::Min(400, ([regex]::Replace($m.Groups[1].Value, '<[^>]+>', ' ') -replace '\s+', ' ').Trim().Length)) }
"DOM length: $($dom.Length)"
"Loading still present: " + ($dom -match 'id="loading"')
Show 'KPIs' '<div class="kpis" id="kpis">([\s\S]*?)</div>\s*</header>'
Show 'Side' '<div id="side">([\s\S]{0,3000})'
"Leaflet canvas present: " + ($dom -match 'leaflet-zoom-animated')
"Gantt rows: " + ([regex]::Matches($dom, 'class="g-row"').Count)
"List rows: " + ([regex]::Matches($dom, '<tr data-id=').Count) + " / RE rows: " + ([regex]::Matches($dom, '<tr data-re=').Count)
"Year cols: " + ([regex]::Matches($dom, 'class="col"').Count) + " / matrix cells d1: " + ([regex]::Matches($dom, 'class="d1"').Count)
Show 'Foot' '<p class="foot" id="foot">([\s\S]*?)</p>'
