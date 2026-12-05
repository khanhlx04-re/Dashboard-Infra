# Pack basemap binaries into text the artifact can serve (it refuses .pmtiles/.pbf):
#  tiles/{city}.pmtiles -> tiles/{city}-{i}.txt (base64 of ~12 MB slices) + tiles/tiles.json manifest
#  assets/fonts/{font}/{range}.pbf -> assets/fonts.json { "font/range": base64 }
param([int]$SliceMB = 12)
$root = Split-Path -Parent $PSScriptRoot
$manifest = [ordered]@{}
foreach ($c in 'hn', 'hcm') {
  Get-ChildItem (Join-Path $root "tiles") -Filter "$c-*.txt" | Remove-Item
  $bytes = [IO.File]::ReadAllBytes((Join-Path $root "tiles/$c.pmtiles")); $n = [Math]::Ceiling($bytes.Length / ($SliceMB * 1MB)); $step = [Math]::Ceiling($bytes.Length / $n)
  for ($i = 0; $i -lt $n; $i++) {
    $len = [Math]::Min($step, $bytes.Length - $i * $step)
    [IO.File]::WriteAllText((Join-Path $root "tiles/$c-$i.txt"), [Convert]::ToBase64String($bytes, $i * $step, $len))
  }
  $manifest[$c] = [ordered]@{ parts = $n; bytes = $bytes.Length }
}
[IO.File]::WriteAllText((Join-Path $root 'tiles/tiles.json'), ($manifest | ConvertTo-Json -Compress))
$fonts = [ordered]@{}
Get-ChildItem (Join-Path $root 'assets/fonts') -Recurse -Filter *.pbf | Sort-Object FullName | ForEach-Object { $fonts[$_.Directory.Name + '/' + $_.BaseName] = [Convert]::ToBase64String([IO.File]::ReadAllBytes($_.FullName)) }
[IO.File]::WriteAllText((Join-Path $root 'assets/fonts.json'), ($fonts | ConvertTo-Json -Compress))
Get-Content (Join-Path $root 'tiles/tiles.json')
