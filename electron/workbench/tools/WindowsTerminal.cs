// Windows x64 owner for a single disposable snapshot. The worker can write
// only to its own project and AppContainer profile. Never inherit the host IPC.
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;

static class WindowsTerminal {
    const string K = "kernel32.dll";
    static readonly IntPtr None = IntPtr.Zero;
    const int OutputLimit = 65536;
    [StructLayout(LayoutKind.Sequential)]
    struct PipeSecurity { public int size; public IntPtr descriptor; public int inherit; }
    [StructLayout(LayoutKind.Sequential)]
    struct Capabilities { public IntPtr sid, list; public int count, reserved; }
    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo { public IntPtr process, thread; public int pid, tid; }
    [StructLayout(LayoutKind.Sequential)]
    struct StartupEx {
        public int size;
        public IntPtr reserved, desktop, title;
        public int x, y, width, height, cols, rows, fill, flags;
        public short show, reservedSize;
        public IntPtr data, input, output, error, attributes;
    }
    [StructLayout(LayoutKind.Explicit, Size = 144)]
    struct Limits {
        [FieldOffset(16)] public int flags;
        [FieldOffset(40)] public int active;
        [FieldOffset(120)] public long memory;
    }
    [StructLayout(LayoutKind.Explicit, Size = 48)]
    struct Accounting { [FieldOffset(40)] public int active; }
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int CreateAppContainerProfile(string name, string display, string description, IntPtr caps, int count, out IntPtr sid);
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int DeleteAppContainerProfile(string name);
    [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);
    [DllImport("advapi32.dll", SetLastError=true)] static extern bool OpenProcessToken(IntPtr process, int access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError=true)] static extern bool GetTokenInformation(IntPtr token, int kind, IntPtr data, int size, out int used);
    [DllImport(K, SetLastError=true)] static extern bool CreatePipe(out IntPtr read, out IntPtr write, ref PipeSecurity security, int size);
    [DllImport(K, SetLastError=true)] static extern bool PeekNamedPipe(IntPtr pipe, IntPtr data, int size, IntPtr count, out int available, IntPtr left);
    [DllImport(K, SetLastError=true)] static extern bool ReadFile(IntPtr pipe, byte[] data, int length, out int count, IntPtr overlapped);
    [DllImport(K, SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr security, string name);
    [DllImport(K, SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, int size);
    [DllImport(K, SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job, int kind, out Accounting info, int size, IntPtr used);
    [DllImport(K, SetLastError=true)] static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool inside);
    [DllImport(K, SetLastError=true)] static extern bool TerminateJobObject(IntPtr job, uint code);
    [DllImport(K, SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport(K, SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list, int flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr used);
    [DllImport(K)] static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport(K, CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string exe, StringBuilder command, IntPtr ps, IntPtr ts, bool inherit, int flags, string environment, string cwd, ref StartupEx startup, out ProcessInfo info);
    [DllImport(K, SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
    [DllImport(K, SetLastError=true)] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
    [DllImport(K, SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process, out int code);
    [DllImport(K, SetLastError=true)] static extern bool CloseHandle(IntPtr handle);

    static void Check(bool ok, [System.Runtime.CompilerServices.CallerLineNumber] int line=0) {
        if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error(), "Native call " + line);
    }
    static void Close(ref IntPtr h) {
        if (h != None) { CloseHandle(h); h = None; }
    }
    static void Grant(string dir, SecurityIdentifier sid, FileSystemRights rights) {
        var acl = Directory.GetAccessControl(dir);
        acl.AddAccessRule(new FileSystemAccessRule(sid, rights,
            InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        Directory.SetAccessControl(dir, acl);
    }
    static void Verify(IntPtr process, IntPtr job, SecurityIdentifier sid) {
        bool inside;
        Check(IsProcessInJob(process, job, out inside) && inside);
        IntPtr token;
        Check(OpenProcessToken(process, 8, out token));
        var data = Marshal.AllocHGlobal(4096);
        try {
            int bytes;
            // TokenIsAppContainer, TokenAppContainerSid, TokenCapabilities
            Check(GetTokenInformation(token, 29, data, 4096, out bytes) && Marshal.ReadInt32(data) == 1);
            Check(GetTokenInformation(token, 31, data, 4096, out bytes) && sid.Equals(new SecurityIdentifier(Marshal.ReadIntPtr(data))));
            Check(GetTokenInformation(token, 30, data, 4096, out bytes));
            // Windows may add the parent-package identity to a child container.
            // Match that identity exactly. No optional capabilities are allowed.
            if (Marshal.ReadInt32(data) != 0) {
                var parts = sid.Value.Split('-');
                Check(Marshal.ReadInt32(data) == 1 && parts.Length == 15);
                var parent = "S-1-15-3-" + string.Join("-", parts, 4, 7);
                Check(new SecurityIdentifier(Marshal.ReadIntPtr(data, 8)).Value == parent);
            }
        } finally { Close(ref token); Marshal.FreeHGlobal(data); }
    }
    static void StopTree(IntPtr job) {
        Check(TerminateJobObject(job, 1));
        var watch = Stopwatch.StartNew();
        for (;;) {
            Accounting info;
            Check(QueryInformationJobObject(job, 1, out info, Marshal.SizeOf(typeof(Accounting)), None));
            if (info.active == 0) return;
            if (watch.ElapsedMilliseconds > 3000) throw new TimeoutException();
            Thread.Sleep(10);
        }
    }
    // Frame raw bytes outside the worker so script output cannot impersonate
    // lifecycle messages. Poll both pipes, retaining a single shared byte cap.
    static bool Pump(IntPtr pipe, string key, ref int total) {
        int available, count;
        if (!PeekNamedPipe(pipe, None, 0, None, out available, None)) {
            if (Marshal.GetLastWin32Error() == 109) return false; // broken pipe
            Check(false);
        }
        if (available == 0) return false;
        var buffer = new byte[Math.Min(4096, available)];
        Check(ReadFile(pipe, buffer, buffer.Length, out count, None));
        var accepted = Math.Min(count, OutputLimit - total);
        if (accepted > 0) Console.WriteLine(key + " " + Convert.ToBase64String(buffer, 0, accepted));
        total += count;
        return count > 0;
    }
    static volatile bool cancelled;
    static string Run(IntPtr sid, int timeout, string[] args) {
        var exe = Path.GetFullPath(@"runtime\node.exe");
        var cwd = Path.GetFullPath("project");
        // Node's realpath walk would require access to every parent starting at
        // the volume root. Keep the logical snapshot paths instead.
        var cmd = new StringBuilder("\"" + exe + "\" --preserve-symlinks --preserve-symlinks-main");
        // Node admits no quotes, backslashes or control characters here.
        for (int i = 1; i < args.Length; i++) {
            string value = Encoding.UTF8.GetString(Convert.FromBase64String(args[i]));
            if (value.IndexOfAny(new [] { '"', '\\', '\0', '\r', '\n' }) >= 0) throw new IOException();
            // The test runner's per-file IPC pipes are not accessible inside
            // AppContainer. Keep the whole suite in this disposable process.
            if (i == 1 && value == "--test") cmd.Append(" --test-isolation=none");
            cmd.Append(" \"").Append(value).Append("\"");
        }
        var windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        var env = "APPDATA=" + cwd + "\0ELECTRON_RUN_AS_NODE=1\0HOME=" + cwd + "\0LOCALAPPDATA=" + cwd
            + "\0NO_COLOR=1\0PATH=" + Path.GetDirectoryName(exe)
            + "\0SystemRoot=" + windows + "\0TEMP=" + cwd + "\0TMP=" + cwd + "\0USERPROFILE=" + cwd + "\0windir=" + windows + "\0\0";
        var identity = new SecurityIdentifier(sid);
        Grant("runtime", identity, FileSystemRights.ReadAndExecute);
        Grant("project", identity, FileSystemRights.Modify);
        var security = new PipeSecurity { size = Marshal.SizeOf(typeof(PipeSecurity)), inherit = 1 };
        var startup = new StartupEx { size = Marshal.SizeOf(typeof(StartupEx)), flags = 0x100 };
        IntPtr output = None, error = None, input = None, caps = None, handles = None, jobs = None;
        var info = new ProcessInfo();
        var job = CreateJobObject(None, null);
        bool initialized = false;
        try {
            Check(job != None);
            // KILL_ON_JOB_CLOSE | JOB_MEMORY | ACTIVE_PROCESS | DIE_ON_UNHANDLED_EXCEPTION
            var limits = new Limits { flags = 0x2608, active = 16, memory = 768L * 1024 * 1024 };
            Check(SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)));
            Check(CreatePipe(out output, out startup.output, ref security, 0));
            Check(CreatePipe(out error, out startup.error, ref security, 0));
            Check(CreatePipe(out startup.input, out input, ref security, 0));
            Close(ref input);
            var size = None;
            InitializeProcThreadAttributeList(None, 3, 0, ref size);
            startup.attributes = Marshal.AllocHGlobal(size);
            Check(InitializeProcThreadAttributeList(startup.attributes, 3, 0, ref size));
            initialized = true;
            caps = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(Capabilities)));
            Marshal.StructureToPtr(new Capabilities { sid = sid }, caps, false);
            Check(UpdateProcThreadAttribute(startup.attributes, 0, (IntPtr)0x20009, caps, (IntPtr)Marshal.SizeOf(typeof(Capabilities)), None, None));
            handles = Marshal.AllocHGlobal(3 * IntPtr.Size);
            Marshal.Copy(new [] { startup.input, startup.output, startup.error }, 0, handles, 3);
            Check(UpdateProcThreadAttribute(startup.attributes, 0, (IntPtr)0x20002, handles, (IntPtr)(3 * IntPtr.Size), None, None));
            // Job list is applied at creation, including if the owner dies during setup.
            jobs = Marshal.AllocHGlobal(IntPtr.Size);
            Marshal.WriteIntPtr(jobs, job);
            Check(UpdateProcThreadAttribute(startup.attributes, 0, (IntPtr)0x2000d, jobs, (IntPtr)IntPtr.Size, None, None));
            if (cancelled) return "cancelled 0";
            Check(CreateProcess(exe, cmd, None, None, true, 0x08080404, env, cwd, ref startup, out info));
            Close(ref startup.input); Close(ref startup.output); Close(ref startup.error);
            Verify(info.process, job, identity);
            var clock = Stopwatch.StartNew();
            if (!cancelled) Check(ResumeThread(info.thread) != uint.MaxValue);
            int total = 0, code = 0;
            string status;
            for (;;) {
                if (cancelled) { status = "cancelled"; break; }
                if (clock.ElapsedMilliseconds >= timeout) { status = "timeout"; break; }
                bool active = Pump(output, "out", ref total) | Pump(error, "err", ref total);
                if (total > OutputLimit) { status = "truncated"; break; }
                var waiting = WaitForSingleObject(info.process, active ? 0u : 10u);
                if (waiting == 0) {
                    Check(GetExitCodeProcess(info.process, out code));
                    status = "exit";
                    break;
                }
                Check(waiting == 258);
            }
            StopTree(job);
            while (total <= OutputLimit && (Pump(output, "out", ref total) | Pump(error, "err", ref total))) { }
            if (total > OutputLimit && status == "exit") status = "truncated";
            return status + " " + code;
        } finally {
            Close(ref job); Close(ref info.thread); Close(ref info.process);
            Close(ref startup.input); Close(ref startup.output); Close(ref startup.error);
            Close(ref input); Close(ref output); Close(ref error);
            if (initialized) DeleteProcThreadAttributeList(startup.attributes);
            Marshal.FreeHGlobal(startup.attributes); Marshal.FreeHGlobal(jobs);
            Marshal.FreeHGlobal(handles); Marshal.FreeHGlobal(caps);
        }
    }
    static int Main(string[] args) {
        try {
            if (IntPtr.Size != 8 || args.Length < 2 || !Path.GetFileName(Directory.GetCurrentDirectory()).StartsWith("aittco-terminal-")) return 2;
            int timeout = int.Parse(args[0]);
            if (timeout < 1 || timeout > 60000) return 2;
            // EOF (including parent loss) revokes the job. No interactive stdin.
            var stop = new Thread(() => { try { Console.In.Read(); } catch { } cancelled = true; });
            stop.IsBackground = true;
            stop.Start();
            var profile = "AittcoTerminal" + Guid.NewGuid().ToString("N");
            IntPtr sid;
            Marshal.ThrowExceptionForHR(CreateAppContainerProfile(profile, profile, profile, None, 0, out sid));
            string result;
            try { result = Run(sid, timeout, args); }
            finally { FreeSid(sid); Marshal.ThrowExceptionForHR(DeleteAppContainerProfile(profile)); }
            Console.WriteLine("end " + result);
            return 0;
        } catch (Exception e) {
            var err = e as Win32Exception;
            Console.Error.WriteLine(err == null ? e.GetType().Name + " " + e.HResult : err.Message + " " + err.NativeErrorCode);
            return 1;
        }
    }
}
