# Ada - window actions for the voice assistant.
# Reads one JSON command per line from stdin and answers each with one JSON line:
#   {"id":1,"c":"get"}                      -> {"id":1,"ok":true,"hwnd":"123","title":"..."}
#   {"id":2,"c":"minimize|maximize|left|right|close","hwnd":"123"}
#   {"id":3,"c":"desktop|screenshot"}
#   {"id":4,"c":"windows"} -> {"items":[["hwnd","process","title"], ...]}   {"id":5,"c":"front","hwnd":"123"}
# "close" only asks the window to close (WM_CLOSE), so the program can still offer to save.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class AdaVoiceWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  // Win + key; the arrow and PrintScreen keys are "extended" keys
  public static void WinKey(byte vk, bool ext) {
    uint e = ext ? 1u : 0u;
    keybd_event(0x5B, 0, 1, UIntPtr.Zero);
    keybd_event(vk, 0, e, UIntPtr.Zero);
    keybd_event(vk, 0, e | 2, UIntPtr.Zero);
    keybd_event(0x5B, 0, 3, UIntPtr.Zero);
  }
}
'@

function Answer($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }

while ($null -ne ($line = [Console]::In.ReadLine())) {
  if (-not $line.Trim()) { continue }
  $id = 0
  try {
    $j = $line | ConvertFrom-Json
    $id = $j.id
    if ($j.c -eq 'get') {
      $h = [AdaVoiceWin]::GetForegroundWindow()
      $t = New-Object System.Text.StringBuilder 256
      $k = New-Object System.Text.StringBuilder 64
      $null = [AdaVoiceWin]::GetWindowText($h, $t, 256)
      $null = [AdaVoiceWin]::GetClassName($h, $k, 64)
      # the desktop and the taskbar are not windows to act on
      if ($h -eq [IntPtr]::Zero -or @('Progman', 'WorkerW', 'Shell_TrayWnd') -contains $k.ToString()) { Answer @{ id = $id; ok = $false; error = 'none' }; continue }
      Answer @{ id = $id; ok = $true; hwnd = $h.ToInt64().ToString(); title = $t.ToString() }
      continue
    }
    if ($j.c -eq 'desktop') { [AdaVoiceWin]::WinKey(0x44, $false); Answer @{ id = $id; ok = $true }; continue }
    if ($j.c -eq 'screenshot') { [AdaVoiceWin]::WinKey(0x2C, $true); Answer @{ id = $id; ok = $true }; continue }
    if ($j.c -eq 'bright') {
      $m = Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightness | Select-Object -First 1
      if ($null -eq $m) { throw 'nobright' }
      $v = if ($null -ne $j.to) { [int]$j.to } else { [int]$m.CurrentBrightness + [int]$j.by }
      $v = [Math]::Max(0, [Math]::Min(100, $v))
      $was = [int]$m.CurrentBrightness
      $s = Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods | Select-Object -First 1
      $null = $s.WmiSetBrightness(1, [byte]$v)
      Answer @{ id = $id; ok = $true; v = $v; was = $was }
      continue
    }
    if ($j.c -eq 'windows') {
      $items = @(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | ForEach-Object { , @($_.MainWindowHandle.ToInt64().ToString(), $_.ProcessName, $_.MainWindowTitle) })
      [Console]::Out.WriteLine((@{ id = $id; ok = $true; items = $items } | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush()
      continue
    }
    $w = [IntPtr]::new([long]$j.hwnd)
    if (-not [AdaVoiceWin]::IsWindow($w)) { Answer @{ id = $id; ok = $false; error = 'gone' }; continue }
    switch ($j.c) {
      'minimize' { $null = [AdaVoiceWin]::ShowWindow($w, 6) }
      'maximize' { $null = [AdaVoiceWin]::ShowWindow($w, 3) }
      'restore'  { $null = [AdaVoiceWin]::ShowWindow($w, 9) }
      'left'     { $null = [AdaVoiceWin]::SetForegroundWindow($w); [AdaVoiceWin]::WinKey(0x25, $true) }
      'right'    { $null = [AdaVoiceWin]::SetForegroundWindow($w); [AdaVoiceWin]::WinKey(0x27, $true) }
      'front'    {
        if ([AdaVoiceWin]::IsIconic($w)) { $null = [AdaVoiceWin]::ShowWindow($w, 9) }
        [AdaVoiceWin]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)   # Alt lets us take the foreground
        $null = [AdaVoiceWin]::SetForegroundWindow($w)
        [AdaVoiceWin]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
      }
      'close'    { $null = [AdaVoiceWin]::PostMessage($w, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) }
      default    { throw 'unknown' }
    }
    Answer @{ id = $id; ok = $true }
  } catch {
    Answer @{ id = $id; ok = $false; error = "$($_.Exception.Message)" }
  }
}
