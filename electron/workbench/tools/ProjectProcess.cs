// The supervisor enters a kill-on-close job before launching any project code.
// Its stdin belongs exclusively to Electron. EOF also covers renderer host death.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Text;
using System.Text.RegularExpressions;

static class ProjectProcess {
    [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr attrs, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int kind, IntPtr data, int bytes);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    static string Quote(string value) {
        string inner = Regex.Replace(value, "(\\\\*)\"", m => m.Groups[1].Value + m.Groups[1].Value + "\\\"");
        return "\"" + Regex.Replace(inner, @"\\+$", m => m.Value + m.Value) + "\"";
    }
    static int Main(string[] args) {
        if (IntPtr.Size != 8 || args.Length < 1) return 125;
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        byte[] info = new byte[144]; // JOBOBJECT_EXTENDED_LIMIT_INFORMATION, x64
        info[17] = 0x20; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        IntPtr buffer = Marshal.AllocHGlobal(info.Length);
        Marshal.Copy(info, 0, buffer, info.Length);
        if (job == IntPtr.Zero || !SetInformationJobObject(job, 9, buffer, info.Length) ||
            !AssignProcessToJobObject(job, Process.GetCurrentProcess().Handle)) return 125;
        Marshal.FreeHGlobal(buffer);
        var watch = new Thread(() => { try { Console.OpenStandardInput().ReadByte(); } finally { Environment.Exit(130); } });
        watch.IsBackground = true;
        watch.Start();
        try {
            var line = new StringBuilder();
            for (int i=1; i<args.Length; i++) line.Append(Quote(args[i])).Append(" ");
            using (var child = Process.Start(new ProcessStartInfo(args[0], line.ToString()) {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true
            })) {
                child.StandardInput.Close();
                child.WaitForExit();
                return child.ExitCode;
            }
        } catch { return 126; }
    }
}
