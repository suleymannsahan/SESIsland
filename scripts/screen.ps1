# Ada - lets the voice assistant see and use the screen, in plain sight: the real mouse pointer
# moves, the real keyboard types. One JSON command per line on stdin, one JSON answer per line:
#   {"id":1,"c":"look","screen":-1}   -1 = the screen with the window in front
#        -> {"id":1,"ok":true,"jpg":"<base64>","ox":0,"oy":0,"scale":0.7,"w":1344,"h":756,"screen":0,"screens":2,"title":"..."}
#   {"id":2,"c":"click","x":10,"y":20,"button":"left|right","count":1}      physical pixels
#   {"id":3,"c":"drag","x":1,"y":2,"x2":3,"y2":4}   {"id":4,"c":"scroll","x":1,"y":2,"n":-3}
#   {"id":5,"c":"type","text":"..."}  (refused while a password box has the focus)
#   {"id":6,"c":"keys","keys":"ctrl+s"}
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
# Ada escapes everything outside ASCII (\uXXXX), so stdin's code page does not matter

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class AdaScreen {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] public struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public UNION u; }
  delegate bool MonProc(IntPtr m, IntPtr dc, ref RECT r, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonProc f, IntPtr p);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint c, uint t);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] i, int size);

  public static void Dpi() { try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { } }
  static List<RECT> rects; static List<IntPtr> mons;
  public static int[] Screens() {   // x, y, w, h of each
    Dpi(); rects = new List<RECT>(); mons = new List<IntPtr>();
    MonProc f = delegate(IntPtr m, IntPtr dc, ref RECT r, IntPtr p) { rects.Add(r); mons.Add(m); return true; };
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, f, IntPtr.Zero);
    var o = new List<int>();
    foreach (RECT r in rects) { o.Add(r.L); o.Add(r.T); o.Add(r.R - r.L); o.Add(r.B - r.T); }
    return o.ToArray();
  }
  public static int FrontScreen() { return Math.Max(0, mons.IndexOf(MonitorFromWindow(GetForegroundWindow(), 2))); }
  public static string FrontTitle() { var s = new StringBuilder(256); GetWindowText(GetForegroundWindow(), s, 256); return s.ToString(); }

  static void Mouse(uint flags, int data) {
    var i = new INPUT[1]; i[0].type = 0; i[0].u.mi.dwFlags = flags; i[0].u.mi.mouseData = unchecked((uint)data);
    if (SendInput(1, i, Marshal.SizeOf(typeof(INPUT))) == 0) throw new Exception("blocked");
  }
  // glide there, so the person can follow it; quick when the person's own finger did it on the phone
  public static bool Quick = false;
  // ghost: Ada draws a pointer of its own, so the real one jumps there and back again
  public static bool Ghost = false;
  static POINT Here() { Dpi(); POINT p; GetCursorPos(out p); return p; }
  static void Back(POINT p) { if (Ghost) { Thread.Sleep(50); SetCursorPos(p.X, p.Y); } }
  public static void Glide(int x, int y) { Glide(x, y, Ghost ? 1 : Quick ? 2 : 6); }
  static void Glide(int x, int y, int N) {
    Dpi(); POINT p; GetCursorPos(out p);
    for (int i = 1; i <= N; i++) {
      double t = (double)i / N; t = t * t * (3 - 2 * t);
      SetCursorPos((int)Math.Round(p.X + (x - p.X) * t), (int)Math.Round(p.Y + (y - p.Y) * t));
      Thread.Sleep(10);
    }
    Thread.Sleep(30);
  }
  public static void Click(int x, int y, bool right, int count) {
    POINT o = Here(); Glide(x, y);
    bool swap = GetSystemMetrics(23) != 0;      // left-handed: Windows swaps injected buttons too
    bool r = right != swap;
    for (int i = 0; i < count; i++) { Mouse(r ? 8u : 2u, 0); Thread.Sleep(20); Mouse(r ? 16u : 4u, 0); Thread.Sleep(40); }
    Back(o);
  }
  public static void Drag(int x, int y, int x2, int y2) {
    POINT o = Here(); Glide(x, y); bool swap = GetSystemMetrics(23) != 0;
    Mouse(swap ? 8u : 2u, 0); Thread.Sleep(120);
    try { Glide(x2, y2, Quick ? 2 : 14); } finally { Mouse(swap ? 16u : 4u, 0); }
    Back(o);
  }
  public static void Scroll(int x, int y, int n) { POINT o = Here(); Glide(x, y); for (int i = 0; i < Math.Abs(n); i++) { Mouse(0x800, n > 0 ? 120 : -120); Thread.Sleep(35); } Back(o); }

  static void Key(ushort vk, ushort scan, uint flags) {
    var i = new INPUT[1]; i[0].type = 1; i[0].u.ki.wVk = vk; i[0].u.ki.wScan = scan; i[0].u.ki.dwFlags = flags;
    if (SendInput(1, i, Marshal.SizeOf(typeof(INPUT))) == 0) throw new Exception("blocked");
  }
  static uint Ext(ushort vk) { return (vk >= 0x21 && vk <= 0x28) || vk == 0x2C || vk == 0x2D || vk == 0x2E || vk == 0x5B ? 1u : 0u; }
  public static void Press(ushort[] keys) {
    int n = 0;
    try { for (; n < keys.Length; n++) { Key(keys[n], (ushort)MapVirtualKey(keys[n], 0), Ext(keys[n])); Thread.Sleep(15); } }
    finally { for (n = n - 1; n >= 0; n--) { Key(keys[n], (ushort)MapVirtualKey(keys[n], 0), Ext(keys[n]) | 2u); Thread.Sleep(10); } }
  }
  public static void TypeText(string s) {
    int k = 0;
    foreach (char c in s) {
      if (c == '\r') continue;
      if (c == '\n') Press(new ushort[] { 0x0D });
      else if (c == '\t') Press(new ushort[] { 0x09 });
      else if (c == '\b') Press(new ushort[] { 0x08 });
      else { Key(0, c, 4); Key(0, c, 6); }
      if (++k % 4 == 0) Thread.Sleep(3);   // one sleep is about 15 ms, whatever is asked
    }
  }
}
'@

$VK = @{ ctrl = 0x11; control = 0x11; alt = 0x12; shift = 0x10; win = 0x5B; enter = 0x0D; return = 0x0D; esc = 0x1B; escape = 0x1B; tab = 0x09; space = 0x20
  backspace = 0x08; delete = 0x2E; del = 0x2E; insert = 0x2D; home = 0x24; end = 0x23; pageup = 0x21; pagedown = 0x22; left = 0x25; up = 0x26; right = 0x27; down = 0x28; printscreen = 0x2C
  plus = 0xBB; minus = 0xBD; comma = 0xBC; period = 0xBE }
1..12 | ForEach-Object { $VK["f$_"] = 0x6F + $_ }

function Answer($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }

function Test-PasswordFocus {
  try {
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    return [bool][System.Windows.Automation.AutomationElement]::FocusedElement.Current.IsPassword
  } catch { return $false }
}

function Look($j) {
  Add-Type -AssemblyName System.Drawing
  $r = [AdaScreen]::Screens()
  $n = [int]($r.Length / 4)
  $i = if ($null -ne $j.screen -and [int]$j.screen -ge 0 -and [int]$j.screen -lt $n) { [int]$j.screen } else { [AdaScreen]::FrontScreen() }
  $x = $r[4 * $i]; $y = $r[4 * $i + 1]; $w = $r[4 * $i + 2]; $h = $r[4 * $i + 3]
  $full = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($full)
  $g.CopyFromScreen($x, $y, 0, 0, $full.Size)
  $g.Dispose()
  $scale = [Math]::Min(1.0, 1400.0 / [Math]::Max($w, $h))
  $sw = [int][Math]::Round($w * $scale); $sh = [int][Math]::Round($h * $scale)
  $small = New-Object System.Drawing.Bitmap $sw, $sh
  $g = [System.Drawing.Graphics]::FromImage($small)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($full, 0, 0, $sw, $sh)
  $g.Dispose(); $full.Dispose()
  $enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
  $ep = New-Object System.Drawing.Imaging.EncoderParameters 1
  $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]75)
  $ms = New-Object System.IO.MemoryStream
  $small.Save($ms, $enc, $ep); $small.Dispose()
  return @{ id = $j.id; ok = $true; jpg = [Convert]::ToBase64String($ms.ToArray()); ox = $x; oy = $y; scale = $scale; w = $sw; h = $sh; screen = $i; screens = $n; title = [AdaScreen]::FrontTitle() }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  if (-not $line.Trim()) { continue }
  $id = 0
  try {
    $j = $line | ConvertFrom-Json
    $id = $j.id
    [AdaScreen]::Quick = [bool]$j.quick
    [AdaScreen]::Ghost = [bool]$j.ghost
    switch ($j.c) {
      'look'   { Answer (Look $j) }
      'focus'  {
        Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
        $f = [System.Windows.Automation.AutomationElement]::FocusedElement
        $t = $f.Current.ControlType.ProgrammaticName -replace '^ControlType\.', ''
        $edit = -not $f.Current.IsPassword -and $f.Current.IsKeyboardFocusable -and ($t -eq 'Edit' -or $t -eq 'Document')
        $vp = $null
        if ($edit -and $f.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp) -and $vp.Current.IsReadOnly) { $edit = $false }
        Answer @{ id = $id; ok = $true; edit = [bool]$edit }
      }
      'click'  { [AdaScreen]::Click([int]$j.x, [int]$j.y, ($j.button -eq 'right'), [Math]::Max(1, [Math]::Min(3, [int]$j.count))); Answer @{ id = $id; ok = $true } }
      'drag'   { [AdaScreen]::Drag([int]$j.x, [int]$j.y, [int]$j.x2, [int]$j.y2); Answer @{ id = $id; ok = $true } }
      'scroll' { [AdaScreen]::Scroll([int]$j.x, [int]$j.y, [Math]::Max(-20, [Math]::Min(20, [int]$j.n))); Answer @{ id = $id; ok = $true } }
      'type'   {
        if (Test-PasswordFocus) { Answer @{ id = $id; ok = $false; error = 'password' } }
        else { [AdaScreen]::TypeText([string]$j.text); Answer @{ id = $id; ok = $true } }
      }
      'keys'   {
        $codes = @()
        foreach ($k in ([string]$j.keys).ToLowerInvariant().Split('+')) {
          $k = $k.Trim()
          if ($VK.ContainsKey($k)) { $codes += [uint16]$VK[$k] }
          elseif ($k -cmatch '^[a-z0-9]$') { $codes += [uint16][char]($k.ToUpperInvariant()) }
          else { throw "key:$k" }
        }
        [AdaScreen]::Press([uint16[]]$codes)
        Answer @{ id = $id; ok = $true }
      }
      default  { throw 'unknown' }
    }
  } catch {
    Answer @{ id = $id; ok = $false; error = "$($_.Exception.Message)" }
  }
}
