# Ada - names and places of the buttons, boxes and links of the window in front, from Windows' own
# accessibility tree (UI Automation). Much quicker and more exact than looking at a picture.
#   {"id":1,"max":300} -> {"id":1,"ok":true,"title":"...","items":[["Button","Kaydet",x,y,w,h], ...]}
# Physical pixels. Runs in its own process: a program that answers slowly holds up nothing else.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class AdaUia {
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static void Dpi() { try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { } }
  public static string Title(IntPtr h) { var s = new StringBuilder(256); GetWindowText(h, s, 256); return s.ToString(); }
}
'@
[AdaUia]::Dpi()
function Answer($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }

$ready = $false
try {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $AE = [System.Windows.Automation.AutomationElement]
  $CT = [System.Windows.Automation.ControlType]
  $types = @($CT::Button, $CT::Edit, $CT::CheckBox, $CT::RadioButton, $CT::ComboBox, $CT::ListItem, $CT::MenuItem, $CT::TabItem, $CT::Hyperlink, $CT::TreeItem, $CT::SplitButton, $CT::DataItem)
  $conds = [System.Windows.Automation.Condition[]]($types | ForEach-Object { New-Object System.Windows.Automation.PropertyCondition ($AE::ControlTypeProperty), $_ })
  $kind = New-Object System.Windows.Automation.OrCondition (,$conds)
  $seen = New-Object System.Windows.Automation.PropertyCondition ($AE::IsOffscreenProperty), $false
  $cond = New-Object System.Windows.Automation.AndCondition ([System.Windows.Automation.Condition[]]@($kind, $seen))
  $cache = New-Object System.Windows.Automation.CacheRequest
  foreach ($prop in @($AE::NameProperty, $AE::ControlTypeProperty, $AE::BoundingRectangleProperty, $AE::IsEnabledProperty, $AE::AutomationIdProperty)) { $cache.Add($prop) }
  $cache.AutomationElementMode = [System.Windows.Automation.AutomationElementMode]::None
  $ready = $true
} catch { $why = "$($_.Exception.Message)" }

while ($null -ne ($line = [Console]::In.ReadLine())) {
  if (-not $line.Trim()) { continue }
  $id = 0
  try {
    $j = $line | ConvertFrom-Json
    $id = $j.id
    if (-not $ready) { throw $why }
    $h = [AdaUia]::GetForegroundWindow()
    if ($h -eq [IntPtr]::Zero) { throw 'none' }
    $root = $AE::FromHandle($h)
    $scope = $cache.Activate()
    try { $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond) } finally { $scope.Dispose() }
    $max = [Math]::Max(1, [int]$j.max)
    $items = New-Object System.Collections.ArrayList
    foreach ($e in $all) {
      if ($items.Count -ge $max) { break }
      $c = $e.Cached
      $r = $c.BoundingRectangle
      if ($r.IsEmpty -or $r.Width -lt 2 -or $r.Height -lt 2 -or -not $c.IsEnabled) { continue }
      $name = [string]$c.Name
      $type = $c.ControlType.ProgrammaticName -replace '^ControlType\.', ''
      if (-not $name) { if ($type -eq 'Edit') { $name = [string]$c.AutomationId } else { continue } }
      if ($name.Length -gt 90) { $name = $name.Substring(0, 90) }
      $null = $items.Add(@($type, $name, [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height))
    }
    Answer @{ id = $id; ok = $true; title = [AdaUia]::Title($h); items = $items.ToArray() }
  } catch {
    Answer @{ id = $id; ok = $false; error = "$($_.Exception.Message)" }
  }
}
