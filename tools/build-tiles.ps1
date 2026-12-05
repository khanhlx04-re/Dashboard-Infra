# Cut the Protomaps (OpenStreetMap) basemap for each city into tiles/{city}.pmtiles and fetch fonts/sprites into assets/.
# Needs the pmtiles CLI (https://github.com/protomaps/go-pmtiles/releases) on PATH or passed with -Pmtiles.
# Max zoom 14 keeps each file under the artifact's 32 MiB per-file limit (~28 MB each); MapLibre overzooms past 14.
param([string]$Build = '', [string]$Pmtiles = 'pmtiles')
$root = Split-Path -Parent $PSScriptRoot
if (-not $Build) { $Build = ((Invoke-RestMethod https://build-metadata.protomaps.dev/builds.json) | Select-Object -Last 1).key }
$src = "https://build.protomaps.com/$Build"
# Keep these boxes in step with CITY_BOX in src/app.js.
$box = @{ hn = '105.25,20.53,106.06,21.42'; hcm = '106.3,10.3,107.62,11.55' }
New-Item -ItemType Directory -Force (Join-Path $root 'tiles') | Out-Null
foreach ($c in $box.Keys) { & $Pmtiles extract $src (Join-Path $root "tiles/$c.pmtiles") "--bbox=$($box[$c])" --maxzoom=14 }
$assets = 'https://raw.githubusercontent.com/protomaps/basemaps-assets/main'
foreach ($f in 'Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic') {
  $dir = Join-Path $root ('assets/fonts/' + $f.ToLower().Replace(' ', '-')); New-Item -ItemType Directory -Force $dir | Out-Null
  # Latin, Latin Extended A/B, combining marks, Vietnamese (Latin Extended Additional), punctuation
  foreach ($r in '0-255', '256-511', '512-767', '768-1023', '7680-7935', '8192-8447') { Invoke-WebRequest "$assets/fonts/$([uri]::EscapeDataString($f))/$r.pbf" -OutFile (Join-Path $dir "$r.pbf") }
}
$sp = Join-Path $root 'assets/sprites'; New-Item -ItemType Directory -Force $sp | Out-Null
foreach ($e in 'dark.json', 'dark.png', 'dark@2x.json', 'dark@2x.png') { Invoke-WebRequest "$assets/sprites/v4/$e" -OutFile (Join-Path $sp $e) }
"Built from $Build"
& (Join-Path $PSScriptRoot "pack-tiles.ps1")
