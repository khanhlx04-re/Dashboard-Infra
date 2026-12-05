# Build compact map geometry (data/geo-<city>.json) from raw Overpass dumps in raw/.
# Usage: powershell -File tools/build-geo.ps1
# Output shape: { bounds, boundary:[line], rivers:[{n,c}], roads:[{n,k,c}], rails:[{n,k,c}], stations:[{n,p}], places:[{n,t,p}] }
# c = polyline [[lat,lon],...] rounded to 4 decimals, simplified (Douglas-Peucker).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

function Get-PerpDist($p, $a, $b) {
  $dx = $b[1] - $a[1]; $dy = $b[0] - $a[0]
  if ($dx -eq 0 -and $dy -eq 0) { return [math]::Sqrt([math]::Pow($p[1]-$a[1],2)+[math]::Pow($p[0]-$a[0],2)) }
  $t = (($p[1]-$a[1])*$dx + ($p[0]-$a[0])*$dy) / ($dx*$dx + $dy*$dy)
  if ($t -lt 0) { $t = 0 } elseif ($t -gt 1) { $t = 1 }
  $x = $a[1] + $t*$dx; $y = $a[0] + $t*$dy
  return [math]::Sqrt([math]::Pow($p[1]-$x,2)+[math]::Pow($p[0]-$y,2))
}

function Get-Simplified($pts, [double]$tol) {
  $n = $pts.Count
  if ($n -le 2) { return ,$pts }
  $keep = New-Object bool[] $n; $keep[0] = $true; $keep[$n-1] = $true
  $stack = New-Object System.Collections.Stack
  $stack.Push(@(0, ($n-1)))
  while ($stack.Count -gt 0) {
    $s = $stack.Pop(); $i0 = $s[0]; $i1 = $s[1]
    $max = 0; $idx = -1
    for ($i = $i0 + 1; $i -lt $i1; $i++) {
      $d = Get-PerpDist $pts[$i] $pts[$i0] $pts[$i1]
      if ($d -gt $max) { $max = $d; $idx = $i }
    }
    if ($max -gt $tol -and $idx -gt 0) { $keep[$idx] = $true; $stack.Push(@($i0,$idx)); $stack.Push(@($idx,$i1)) }
  }
  $out = New-Object System.Collections.ArrayList
  for ($i = 0; $i -lt $n; $i++) { if ($keep[$i]) { [void]$out.Add($pts[$i]) } }
  return ,$out.ToArray()
}

function ConvertTo-Line($geometry, [double]$tol) {
  $pts = @($geometry | ForEach-Object { ,@([math]::Round($_.lat,4), [math]::Round($_.lon,4)) })
  return ,(Get-Simplified $pts $tol)
}

foreach ($city in 'hn','hcm') {
  $lines = (Get-Content -Raw -Encoding UTF8 "$root\raw\$($city)_lines.json" | ConvertFrom-Json).elements
  $base  = (Get-Content -Raw -Encoding UTF8 "$root\raw\$($city)_base.json"  | ConvertFrom-Json).elements
  $roads = New-Object System.Collections.ArrayList
  $rails = New-Object System.Collections.ArrayList
  $stations = New-Object System.Collections.ArrayList
  $seen = @{}
  foreach ($e in $lines) {
    $t = $e.tags
    if ($e.type -eq 'node') { [void]$stations.Add([ordered]@{ n = $t.name; p = @([math]::Round($e.lat,4), [math]::Round($e.lon,4)) }); continue }
    if ($e.type -ne 'way' -or -not $e.geometry -or $seen[$e.id]) { continue }
    $seen[$e.id] = $true
    if ($t.highway -match '_link$' -or $t.construction -match '_link$') { continue }
    $c = ConvertTo-Line $e.geometry 0.0004
    if ($t.railway) {
      $k = if ($t.railway -eq 'construction') { 'construction' } else { $t.railway }
      [void]$rails.Add([ordered]@{ n = "$($t.name)"; k = $k; c = $c })
    } else {
      $k = if ($t.highway -eq 'construction') { 'construction' } else { $t.highway }
      [void]$roads.Add([ordered]@{ n = "$($t.name)"; k = $k; c = $c })
    }
  }
  $boundary = New-Object System.Collections.ArrayList
  $rivers = New-Object System.Collections.ArrayList
  $places = New-Object System.Collections.ArrayList
  # City boundary: join outer member ways end-to-end into closed rings.
  $relId = @{ hn = 1903516; hcm = 1973756 }[$city]
  $rel = (Get-Content -Raw -Encoding UTF8 "$root\raw\bnd_$relId.json" | ConvertFrom-Json).elements[0]
  $segs = New-Object System.Collections.ArrayList
  foreach ($m in $rel.members) {
    if ($m.type -eq 'way' -and $m.role -eq 'outer' -and $m.geometry) {
      [void]$segs.Add((New-Object System.Collections.ArrayList (, @($m.geometry | ForEach-Object { ,@($_.lat, $_.lon) }))))
    }
  }
  while ($segs.Count -gt 0) {
    $ring = $segs[0]; $segs.RemoveAt(0)
    $grew = $true
    while ($grew) {
      $grew = $false
      $end = $ring[$ring.Count - 1]
      for ($i = 0; $i -lt $segs.Count; $i++) {
        $s = $segs[$i]; $a = $s[0]; $b = $s[$s.Count - 1]
        if ($a[0] -eq $end[0] -and $a[1] -eq $end[1]) { $ring.AddRange($s.GetRange(1, $s.Count - 1)); $segs.RemoveAt($i); $grew = $true; break }
        if ($b[0] -eq $end[0] -and $b[1] -eq $end[1]) { $s.Reverse(); $ring.AddRange($s.GetRange(1, $s.Count - 1)); $segs.RemoveAt($i); $grew = $true; break }
      }
    }
    $pts = @($ring | ForEach-Object { ,@([math]::Round($_[0],4), [math]::Round($_[1],4)) })
    $simp = Get-Simplified $pts 0.0015
    if ($simp.Count -gt 3) { [void]$boundary.Add($simp) }
  }
  foreach ($e in $base) {
    $t = $e.tags
    if ($e.type -eq 'way' -and $t.name) {
      [void]$rivers.Add([ordered]@{ n = $t.name; c = (ConvertTo-Line $e.geometry 0.0008) })
    } elseif ($e.type -eq 'node' -and $t.name -and $t.place -match 'city|town|suburb') {
      [void]$places.Add([ordered]@{ n = $t.name; t = $t.place; p = @([math]::Round($e.lat,4), [math]::Round($e.lon,4)) })
    }
  }
  $obj = [ordered]@{ boundary = $boundary; rivers = $rivers; roads = $roads; rails = $rails; stations = $stations; places = $places }
  $json = $obj | ConvertTo-Json -Depth 8 -Compress
  [IO.File]::WriteAllText("$root\data\geo-$city.json", $json, (New-Object Text.UTF8Encoding $false))
  "{0}: boundary {1}, rivers {2}, roads {3}, rails {4}, stations {5}, places {6}, {7:N0} KB" -f $city, $boundary.Count, $rivers.Count, $roads.Count, $rails.Count, $stations.Count, $places.Count, ($json.Length/1KB)
}
