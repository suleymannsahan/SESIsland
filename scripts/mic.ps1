# Ada - lends the virtual cable to the call program as Windows' default microphone, and gives the old one back.
#   mic.ps1 cable            -> {"ok":true,"was":["<id>","<id>"]}   (default, communications)
#   mic.ps1 back <id> <id>   -> {"ok":true}
param([string]$what, [string]$a = '', [string]$b = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential)] public struct MKEY { public Guid fmtid; public int pid; }
[StructLayout(LayoutKind.Explicit, Size = 24)] public struct MVAR { [FieldOffset(0)] public short vt; [FieldOffset(8)] public IntPtr p; }
[Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMStore { [PreserveSig] int GetCount(out int c); [PreserveSig] int GetAt(int i, out MKEY k); [PreserveSig] int GetValue(ref MKEY k, out MVAR v); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMDev {
  [PreserveSig] int Activate(ref Guid id, int ctx, IntPtr p, out IntPtr o);
  [PreserveSig] int OpenPropertyStore(int access, out IMStore s);
  [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  [PreserveSig] int GetState(out int state);
}
[Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMList { [PreserveSig] int GetCount(out int n); [PreserveSig] int Item(int i, out IMDev d); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMEnum {
  [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IMList l);
  [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMDev d);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MEnumCom { }
// not documented by Microsoft; the same call the sound settings use
[Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPolicy {
  void a(); void b(); void c(); void d(); void e(); void f(); void g(); void h(); void i(); void j();
  [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
}
[ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")] class PolicyCom { }

public static class AdaMic {
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref MVAR v);
  static IMEnum En() { return (IMEnum)(object)new MEnumCom(); }
  public static string Default(int role) { IMDev d; if (En().GetDefaultAudioEndpoint(1, role, out d) != 0 || d == null) return ""; string id; d.GetId(out id); return id; }
  static string Name(IMDev d) {
    IMStore s; if (d.OpenPropertyStore(0, out s) != 0) return "";
    MKEY k = new MKEY(); k.fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"); k.pid = 14;
    MVAR v; if (s.GetValue(ref k, out v) != 0) return "";
    string n = v.vt == 31 ? Marshal.PtrToStringUni(v.p) : ""; PropVariantClear(ref v); return n ?? "";
  }
  public static string Cable() {
    IMList l; if (En().EnumAudioEndpoints(1, 1, out l) != 0) return "";
    int n; l.GetCount(out n);
    for (int i = 0; i < n; i++) { IMDev d; if (l.Item(i, out d) != 0) continue; if (Name(d).IndexOf("CABLE Output", StringComparison.OrdinalIgnoreCase) >= 0) { string id; d.GetId(out id); return id; } }
    return "";
  }
  public static bool Set(string id, int role) { return ((IPolicy)(object)new PolicyCom()).SetDefaultEndpoint(id, role) == 0; }
}
'@
try {
  if ($what -eq 'cable') {
    $id = [AdaMic]::Cable()
    if (-not $id) { throw 'yok' }
    $was = @([AdaMic]::Default(0), [AdaMic]::Default(2))
    $ok = [AdaMic]::Set($id, 0) -and [AdaMic]::Set($id, 1) -and [AdaMic]::Set($id, 2)
    @{ ok = $ok; cable = $id; was = $was } | ConvertTo-Json -Compress
  } elseif ($what -eq 'back') {
    # only when it is still ours: a microphone chosen by hand meanwhile stays
    $id = [AdaMic]::Cable()
    if ($a -and $a -ne $id -and [AdaMic]::Default(0) -eq $id) { [void][AdaMic]::Set($a, 0); [void][AdaMic]::Set($a, 1) }
    if ($b -and $b -ne $id -and [AdaMic]::Default(2) -eq $id) { [void][AdaMic]::Set($b, 2) }
    '{"ok":true}'
  }
} catch { @{ ok = $false; error = "$_" } | ConvertTo-Json -Compress }
