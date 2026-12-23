// Standalone x64 experiment for the isolation and review tests in fresh temp directories.
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading;
using Microsoft.Win32.SafeHandles;

static class WindowsIsolation {
    const string Kernel = "kernel32.dll";
    const string Project = "project";
    const string Sentinel = "sibling\\sentinel";
    const string Result = "project\\result";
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
    // JOBOBJECT_EXTENDED_LIMIT_INFORMATION (x64), only LimitFlags is set.
    [StructLayout(LayoutKind.Explicit, Size = 144)]
    struct Limits { [FieldOffset(16)] public int flags; }
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int CreateAppContainerProfile(string name, string display, string description, IntPtr caps, int count, out IntPtr sid);
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int DeleteAppContainerProfile(string name);
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int DeriveAppContainerSidFromAppContainerName(string name, out IntPtr sid);
    [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);
    [DllImport("advapi32.dll", SetLastError=true)] static extern bool GetTokenInformation(IntPtr token, int kind, out int value, int size, out int used);
    [DllImport(Kernel, SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr security, string name);
    [DllImport(Kernel, SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, int size);
    [DllImport(Kernel, SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport(Kernel, SetLastError=true)] static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool inside);
    [DllImport(Kernel, SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport(Kernel, SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list, int flags, IntPtr attribute, ref Capabilities value, IntPtr size, IntPtr previous, IntPtr used);
    [DllImport(Kernel)] static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport(Kernel, CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string exe, System.Text.StringBuilder command, IntPtr ps, IntPtr ts, bool inherit, int flags, IntPtr environment, string cwd, ref StartupEx startup, out ProcessInfo info);
    [DllImport(Kernel, SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
    [DllImport(Kernel)] static extern bool TerminateProcess(IntPtr process, uint status);
    [DllImport(Kernel)] static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport(Kernel, SetLastError=true)] static extern bool CloseHandle(IntPtr handle);
    static void Check(bool ok, [System.Runtime.CompilerServices.CallerLineNumber] int line = 0) {
        if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error(), "Native call failed at line " + line);
    }
    static void Grant(string path, SecurityIdentifier sid, FileSystemRights rights) {
        Directory.CreateDirectory(path);
        var acl = Directory.GetAccessControl(path);
        acl.AddAccessRule(new FileSystemAccessRule(sid, rights, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        Directory.SetAccessControl(path, acl);
    }
    static string Connect(int port) {
        using (var socket = new TcpClient(AddressFamily.InterNetwork)) {
            try {
                var attempt = socket.BeginConnect(IPAddress.Loopback, port, null, null);
                using (var wait = attempt.AsyncWaitHandle)
                    if (!wait.WaitOne(3000)) return "timeout";
                socket.EndConnect(attempt);
                return "connected";
            }
            catch (SocketException e) { if (e.SocketErrorCode != SocketError.AccessDenied) throw; return "denied"; }
        }
    }
    static void Baseline(TcpListener listener) {
        if (listener.Pending() || Connect(((IPEndPoint)listener.LocalEndpoint).Port) != "connected")
            throw new Exception("Loopback control failed");
        using (listener.AcceptTcpClient()) { }
    }
    static void Worker(int port) {
        File.WriteAllText("project\\stage", "token");
        int container, used;
        using (var identity = WindowsIdentity.GetCurrent())
            Check(GetTokenInformation(identity.Token, 29, out container, 4, out used)); // TokenIsAppContainer
        File.WriteAllText("project\\stage", "files");
        bool readDenied = false, writeDenied = false;
        try { File.ReadAllBytes(Sentinel); } catch (UnauthorizedAccessException) { readDenied = true; }
        try { File.WriteAllText(Sentinel, "changed"); } catch (UnauthorizedAccessException) { writeDenied = true; }
        string value = File.ReadAllText("project\\input");
        File.WriteAllText("project\\output", value);
        File.WriteAllText("project\\stage", "network");
        string network = Connect(port);
        File.WriteAllText("project\\stage", "child");
        var start = new ProcessStartInfo(typeof(WindowsIsolation).Assembly.Location, "child") {
            WorkingDirectory = Path.GetFullPath(Project), UseShellExecute = false, CreateNoWindow = true
        };
        using (var child = Process.Start(start)) {
            var watch = Stopwatch.StartNew();
            while (!File.Exists("project\\child-ready")) {
                if (child.WaitForExit(20) || watch.ElapsedMilliseconds > 3000)
                    throw new Exception("Child boundary check failed");
            }
            File.WriteAllText("project\\stage", "result");
            File.WriteAllLines(Result + ".tmp", new [] { child.Id.ToString(), (container == 1).ToString(), readDenied.ToString(), writeDenied.ToString(), network });
            File.Move(Result + ".tmp", Result);
            child.WaitForExit(15000);
        }
    }
    static void AwaitReviewFile(IntPtr process, string name) {
        var watch = Stopwatch.StartNew();
        while (!File.Exists(name)) {
            if (WaitForSingleObject(process, 20) != 258 || watch.ElapsedMilliseconds > 5000)
                throw new Exception("Missing review evidence");
        }
    }
    // ReadLine accepts unterminated text at EOF. Require a complete, bounded frame.
    static string ReadFrame(TextReader reader, int timeout, bool reportPartial = false) {
        var input = System.Threading.Tasks.Task.Factory.StartNew(() => {
            var frame = new System.Text.StringBuilder();
            while (frame.Length <= 16) {
                int ch = reader.Read();
                if (ch < 0) throw new EndOfStreamException();
                if (ch == '\n') {
                    if (frame.Length > 0 && frame[frame.Length - 1] == '\r') frame.Length--;
                    return frame.ToString();
                }
                frame.Append((char)ch);
                // Diagnostic synchronization only. No command is accepted before LF.
                if (reportPartial && frame.Length == 8) Console.WriteLine("partial");
            }
            return "";
        });
        if (!input.Wait(timeout)) throw new TimeoutException();
        return input.Result;
    }
    static string ReadCommand(int timeout) {
        int ignored;
        return ReadCommand(timeout, out ignored);
    }
    static string ReadCommand(int timeout, out int budget, bool reportPartial = false) {
        budget = 0;
        string command;
        try { command = ReadFrame(Console.In, timeout, reportPartial); }
        catch (TimeoutException) { return "timeout"; }
        catch (AggregateException e) {
            if (e.InnerException is IOException) return "disconnect";
            throw;
        }
        if (command.StartsWith("read ", StringComparison.Ordinal)) {
            if (command.Length < 6 || command.Length > 10 || command[5] == '0') return "invalid";
            for (int i = 5; i < command.Length; i++) {
                if (command[i] < '0' || command[i] > '9') return "invalid";
                budget = budget * 10 + (command[i] - '0');
            }
            return budget <= 10000 ? "read" : "invalid";
        }
        switch (command) {
            case "check": case "stop": case "crash": case "consume": return command;
            default: return "invalid";
        }
    }
    [DllImport(Kernel)] static extern IntPtr GetCurrentProcess();
    [DllImport(Kernel, SetLastError=true)] static extern bool DuplicateHandle(IntPtr source, SafeFileHandle file,
        IntPtr target, out IntPtr copy, uint access, bool inherit, uint options);
    [DllImport(Kernel, SetLastError=true)] static extern bool WriteFile(SafeFileHandle handle, byte[] data,
        uint count, out uint written, IntPtr overlapped);
    [DllImport(Kernel, SetLastError=true)] static extern bool GetFileSizeEx(SafeFileHandle handle, out long size);

    static bool SendFile(IntPtr process, FileStream stream, DateTime start, Stopwatch timer, int budget) {
        IntPtr copy;
        var source = GetCurrentProcess();
        var file = stream.SafeFileHandle;
        var elapsed = DateTime.UtcNow - start;
        if (elapsed < TimeSpan.Zero || elapsed.TotalMilliseconds >= budget || timer.ElapsedMilliseconds >= budget)
            return false;
        // DUPLICATE_SAME_ACCESS preserves the read-only access of the original handle.
        Check(DuplicateHandle(source, file, process, out copy, 0, false, 2));
        File.WriteAllText(@"request\handle.tmp", copy.ToInt64().ToString());
        File.Move(@"request\handle.tmp", @"request\handle");
        AwaitReviewFile(process, @"control\received");
        Console.WriteLine("delivered");
        return true;
    }

    static void ConsumeFile(IntPtr process) {
        File.WriteAllText(@"request\consume", "");
        AwaitReviewFile(process, @"control\read-only");
        Console.WriteLine("read-only");
    }

    static void VerifyPathsDenied() {
        foreach (var path in new [] { "workspace", @"workspace\project", @"workspace\project\sub" }) {
            try { Directory.GetFileSystemEntries(path); }
            catch (UnauthorizedAccessException) { continue; }
            throw new IOException("Unexpected directory access");
        }
        foreach (var path in new [] { @"workspace\private.txt", @"workspace\project\.env",
                                      @"workspace\project\sub\neighbor.txt", @"workspace\project\sub\item.txt" }) {
            try { File.ReadAllBytes(path); }
            catch (UnauthorizedAccessException) { continue; }
            throw new IOException("Unexpected file access");
        }
        try { File.WriteAllText(@"workspace\project\forbidden", ""); }
        catch (UnauthorizedAccessException) { return; }
        throw new IOException("Unexpected write access");
    }

    static void ReviewWorker() {
        VerifyPathsDenied();
        File.WriteAllText(@"control\boundary", "paths-denied");
        File.WriteAllText(@"control\ready", "");
        var timer = Stopwatch.StartNew();
        while (!File.Exists(@"request\handle")) {
            if (timer.ElapsedMilliseconds > 25000) throw new TimeoutException();
            Thread.Sleep(20);
        }
        using (var handle = new SafeFileHandle(new IntPtr(long.Parse(File.ReadAllText(@"request\handle"))), true)) {
            // Cooperative test barrier only. The handle already grants read access.
            long size;
            Check(GetFileSizeEx(handle, out size));
            if (size != 7) throw new IOException("Unexpected fixture length");
            File.WriteAllText(@"control\received", "");
            timer.Restart();
            while (!File.Exists(@"request\consume")) {
                if (timer.ElapsedMilliseconds > 12000) throw new TimeoutException();
                Thread.Sleep(20);
            }
            uint written;
            if (WriteFile(handle, new byte[] { 1 }, 1, out written, IntPtr.Zero) || Marshal.GetLastWin32Error() != 5)
                throw new IOException("Expected write denial");
            File.WriteAllText(@"control\reading", "");
            using (var reader = new StreamReader(new FileStream(handle, FileAccess.Read)))
                if (reader.ReadToEnd() != "initial") throw new IOException("Unexpected fixture");
        }
        VerifyPathsDenied();
        File.WriteAllText(@"control\read-only", "");
        Thread.Sleep(15000);
    }

    static void ReviewHost(IntPtr process, ref IntPtr job, int timeout, WindowsSnapshot.WorkspaceGuard guard, bool reportPartial) {
        AwaitReviewFile(process, @"control\ready");
        guard.ReleaseForReview();
        Console.WriteLine("ready");
        var action = ReadCommand(timeout);
        if (action == "check") {
            var status = guard.Recheck(stream => {
                // Start before Node can sample the remaining lease. Conservatively charge
                // the whole round trip, including partial frames and supervisor forwarding.
                var timer = Stopwatch.StartNew();
                var start = DateTime.UtcNow;
                Console.WriteLine("match");
                int budget;
                action = ReadCommand(timeout, out budget, reportPartial);
                if (action == "read") {
                    if (!SendFile(process, stream, start, timer, budget)) {
                        action = "expired";
                        return;
                    }
                    action = ReadCommand(timeout);
                    if (action == "consume") {
                        ConsumeFile(process);
                        action = ReadCommand(timeout);
                    }
                }
            });
            if (status != "released") {
                Console.WriteLine(status);
                action = ReadCommand(timeout);
            }
        }
        if (action != "stop" && action != "disconnect" && action != "timeout" && action != "expired") action = "invalid";
        if (WaitForSingleObject(process, 0) != 258)
            throw new Exception("Missing live cancellation");
        Check(CloseHandle(job));
        job = IntPtr.Zero;
        if (WaitForSingleObject(process, 3000) != 0) throw new Exception("Worker still running");
        Console.WriteLine(action == "stop" ? "stopped" : "stopped-" + action);
    }
    // The supervisor owns the temporary profile, never a handle to the job itself.
    static void SuperviseCrash(string marker, string mode) {
        var start = new ProcessStartInfo(typeof(WindowsIsolation).Assembly.Location, "owner-" + marker) {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true
        };
        using (var owner = Process.Start(start)) {
            try {
                var pid = ReadFrame(owner.StandardOutput, 6000);
                using (var worker = Process.GetProcessById(int.Parse(pid))) {
                    var workerHandle = worker.Handle;
                    if (worker.HasExited || ReadFrame(owner.StandardOutput, 6000) != "ready") throw new IOException();
                    Console.WriteLine("ready");
                    if (mode != "crash-pending") {
                        if (ReadCommand(3000) != "check") throw new IOException();
                        owner.StandardInput.WriteLine("check");
                        if (ReadFrame(owner.StandardOutput, 6000) != "match") throw new IOException();
                        Console.WriteLine("match");
                    }
                    if (mode == "crash-delivered") {
                        int budget;
                        if (ReadCommand(3000, out budget) != "read") throw new IOException();
                        owner.StandardInput.WriteLine("read " + budget.ToString(System.Globalization.CultureInfo.InvariantCulture));
                        if (ReadFrame(owner.StandardOutput, 6000) != "delivered") throw new IOException();
                        Console.WriteLine("delivered");
                    }
                    if (ReadCommand(3000) != "crash" || owner.HasExited || worker.HasExited)
                        throw new IOException();
                    owner.Kill();
                    if (!owner.WaitForExit(2000) || WaitForSingleObject(workerHandle, 3000) != 0) throw new TimeoutException();
                    Console.WriteLine("stopped-crash");
                }
            } finally {
                if (!owner.HasExited) { owner.Kill(); owner.WaitForExit(2000); }
            }
        }
    }
    static void Run(IntPtr sid, string exe, TcpListener listener, string marker, int timeout = 8000, bool supervised = false, bool reportPartial = false) {
        string command = listener == null ? "review-worker" : "worker " + ((IPEndPoint)listener.LocalEndpoint).Port;
        var zero = IntPtr.Zero;
        var size = zero;
        InitializeProcThreadAttributeList(zero, 1, 0, ref size);
        var startup = new StartupEx { size = Marshal.SizeOf(typeof(StartupEx)), attributes = Marshal.AllocHGlobal(size) };
        var info = new ProcessInfo();
        var job = CreateJobObject(zero, null);
        WindowsSnapshot.WorkspaceGuard guard = null;
        bool initialized = false, assigned = false;
        try {
            Check(job != zero);
            var limits = new Limits { flags = 0x2000 }; // KILL_ON_JOB_CLOSE
            Check(SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)));
            Check(InitializeProcThreadAttributeList(startup.attributes, 1, 0, ref size));
            initialized = true;
            var caps = new Capabilities { sid = sid }; // no network capabilities
            Check(UpdateProcThreadAttribute(startup.attributes, 0, (IntPtr)0x20009, ref caps, (IntPtr)Marshal.SizeOf(caps), zero, zero));
            var cmd = new System.Text.StringBuilder("\"" + exe + "\" " + command);
            // EXTENDED_STARTUPINFO_PRESENT | CREATE_NO_WINDOW | CREATE_SUSPENDED
            Check(CreateProcess(exe, cmd, zero, zero, false, 0x08080004, zero, Directory.GetCurrentDirectory(), ref startup, out info));
            Check(AssignProcessToJobObject(job, info.process));
            assigned = true;
            if (listener == null) guard = new WindowsSnapshot.WorkspaceGuard();
            Check(ResumeThread(info.thread) != uint.MaxValue);
            if (listener == null) {
                if (supervised) Console.WriteLine(info.pid);
                ReviewHost(info.process, ref job, timeout, guard, reportPartial);
                return;
            }
            var watch = Stopwatch.StartNew();
            while (!File.Exists(Result)) {
                if (WaitForSingleObject(info.process, 25) != 258 || watch.ElapsedMilliseconds > 10000)
                    throw new Exception("Worker did not return evidence: " + (File.Exists("project\\stage") ? File.ReadAllText("project\\stage") : "startup"));
            }
            var data = File.ReadAllLines(Result);
            using (var child = Process.GetProcessById(int.Parse(data[0]))) {
                bool inside;
                Check(IsProcessInJob(child.Handle, job, out inside));
                if (!inside || child.HasExited || WaitForSingleObject(info.process, 0) != 258) throw new Exception("Job membership failed");
                Check(CloseHandle(job));
                job = zero;
                bool stopped = WaitForSingleObject(info.process, 3000) == 0 && child.WaitForExit(3000);
                bool project = File.ReadAllText("project\\output") == marker;
                bool unchanged = File.ReadAllText(Sentinel) == marker;
                // A successful worker connection is a failed isolation check, not a control connection.
                if (data[4] != "connected") Baseline(listener);
                Console.WriteLine(("{\"baseline\":true,\"appContainer\":" + bool.Parse(data[1]) +
                    ",\"projectReadWrite\":" + project + ",\"siblingReadDenied\":" + bool.Parse(data[2]) +
                    ",\"siblingWriteDenied\":" + (unchanged && bool.Parse(data[3])) + ",\"loopback\":\"" + data[4] + "\"" +
                    ",\"childInJob\":true,\"childSiblingDenied\":true,\"treeStopped\":" + stopped + "}").Replace("True", "true").Replace("False", "false"));
            }
        } finally {
            if (!assigned && info.process != zero) TerminateProcess(info.process, 1);
            if (job != zero) CloseHandle(job);
            if (info.thread != zero) CloseHandle(info.thread);
            if (info.process != zero) { WaitForSingleObject(info.process, 3000); CloseHandle(info.process); }
            if (guard != null) guard.Dispose();
            if (initialized) DeleteProcThreadAttributeList(startup.attributes);
            Marshal.FreeHGlobal(startup.attributes);
        }
    }
    static int Main(string[] args) {
        try {
            if (args.Length == 1 && args[0] == "child") {
                if (!Directory.GetParent(".").Name.StartsWith("aittco-r2-")) return 2;
                string sibling = Path.Combine("..", Sentinel);
                try { File.ReadAllBytes(sibling); return 2; } catch (UnauthorizedAccessException) { }
                try { File.WriteAllText(sibling, "changed"); return 2; } catch (UnauthorizedAccessException) { }
                File.WriteAllText("child-ready", "ready");
                Thread.Sleep(15000);
                return 0;
            }
            if (args.Length == 2 && args[0] == "worker") {
                if (!Path.GetFileName(Directory.GetCurrentDirectory()).StartsWith("aittco-r2-")) return 2;
                Worker(int.Parse(args[1]));
                return 0;
            }
            if (!Path.GetFileName(Directory.GetCurrentDirectory()).StartsWith("aittco-r2-")) return 2;
            if (args.Length == 1 && args[0] == "review-worker") {
                int container, used;
                using (var identity = WindowsIdentity.GetCurrent())
                    Check(GetTokenInformation(identity.Token, 29, out container, 4, out used));
                if (container != 1) return 2;
                ReviewWorker();
                return 0;
            }
            string mode = args.Length == 1 ? args[0] : "";
            if (mode.StartsWith("owner-", StringComparison.Ordinal)) {
                var id = Guid.ParseExact(mode.Substring(6), "N");
                IntPtr derived;
                Marshal.ThrowExceptionForHR(DeriveAppContainerSidFromAppContainerName("Aittco.R2." + id.ToString("N"), out derived));
                try { Run(derived, Path.GetFullPath(@"bin\Worker.exe"), null, null, 8000, true); }
                finally { FreeSid(derived); }
                return 0;
            }
            bool crash = mode == "crash-pending" || mode == "crash-locked" || mode == "crash-delivered";
            bool review = crash || mode == "review" || mode == "review-short" || mode == "review-split";
            if ((!review && args.Length != 0) || Directory.GetDirectories(".").Length != 0) return 2;
            IntPtr sid;
            string marker = Guid.NewGuid().ToString("N");
            string profile = "Aittco.R2." + marker;
            Marshal.ThrowExceptionForHR(CreateAppContainerProfile(profile, profile, profile, IntPtr.Zero, 0, out sid));
            var listener = new TcpListener(IPAddress.Loopback, 0);
            try {
                var identity = new SecurityIdentifier(sid);
                Grant("bin", identity, FileSystemRights.ReadAndExecute);
                var exe = Path.GetFullPath("bin\\Worker.exe");
                File.Copy(typeof(WindowsIsolation).Assembly.Location, exe);
                if (review) {
                    Grant("control", identity, FileSystemRights.Modify);
                    Grant("request", identity, FileSystemRights.Read);
                    Directory.CreateDirectory("alternate");
                    Directory.CreateDirectory(@"workspace\project\sub");
                    File.WriteAllText(@"workspace\private.txt", "outside");
                    File.WriteAllText(@"workspace\project\.env", "fixture");
                    File.WriteAllText(@"workspace\project\sub\neighbor.txt", "neighbor");
                    File.WriteAllText(@"workspace\project\sub\item.txt", "initial");
                    if (crash) SuperviseCrash(marker, mode);
                    else Run(sid, exe, null, null, mode == "review-short" ? 1500 : 8000, reportPartial: mode == "review-split");
                    return 0;
                }
                Grant(Project, identity, FileSystemRights.Modify);
                Directory.CreateDirectory("sibling");
                File.WriteAllText(Sentinel, marker);
                File.WriteAllText("project\\input", marker);
                listener.Start();
                if (File.ReadAllText(Sentinel) != marker) throw new Exception("Baseline failed");
                Baseline(listener);
                Run(sid, exe, listener, marker);
            } finally { listener.Stop(); FreeSid(sid); Marshal.ThrowExceptionForHR(DeleteAppContainerProfile(profile)); }
            return 0;
        } catch (Exception error) {
            var code = error is Win32Exception ? ((Win32Exception)error).NativeErrorCode : error.HResult;
            if (args.Length == 2) File.AppendAllText("project\\stage", " " + error.GetType().Name + " " + code);
            else Console.Error.WriteLine(error.GetType().Name + " " + code + " " + error.Message);
            return 1;
        }
    }
}
