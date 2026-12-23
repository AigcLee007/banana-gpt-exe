// Standalone Windows x64 experiment, fixed paths under a disposable test fixture only.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using Microsoft.Win32.SafeHandles;

static class WindowsSnapshot {
    const uint OpenReparsePoint = 0x00200000, BackupSemantics = 0x02000000;
    const uint ListDirectory = 0x1, ReadAttributes = 0x80, GenericRead = 0x80000000;
    [StructLayout(LayoutKind.Sequential)]
    struct FileInfoByHandle {
        public FileAttributes attributes;
        public System.Runtime.InteropServices.ComTypes.FILETIME created, accessed, written;
        public uint volume, sizeHigh, sizeLow, links, indexHigh, indexLow;
    }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern SafeFileHandle CreateFile(string path, uint access, FileShare share,
        IntPtr security, FileMode mode, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetFileInformationByHandle(SafeFileHandle file, out FileInfoByHandle info);

    static SafeFileHandle Open(string path, bool directory) {
        // An attributes-only handle did not prevent a rename before opening a child.
        var handle = CreateFile(path, directory ? ReadAttributes | ListDirectory : GenericRead, FileShare.Read,
            IntPtr.Zero, FileMode.Open, OpenReparsePoint | BackupSemantics, IntPtr.Zero);
        if (handle.IsInvalid) throw new IOException();
        return handle;
    }

    static string Inspect(SafeFileHandle handle, bool directory, out FileInfoByHandle info) {
        if (!GetFileInformationByHandle(handle, out info)) return "metadata";
        if ((info.attributes & FileAttributes.ReparsePoint) != 0) return "reparse";
        if (((info.attributes & FileAttributes.Directory) != 0) != directory) return "type";
        if (info.indexHigh == 0 && info.indexLow == 0) return "identity";
        if (!directory && info.links != 1) return "links";
        if (!directory && (info.sizeHigh != 0 || info.sizeLow > 65536)) return "size";
        return null;
    }

    static bool Same(FileInfoByHandle a, FileInfoByHandle b) {
        return a.volume == b.volume && a.indexHigh == b.indexHigh && a.indexLow == b.indexLow &&
            a.created.dwHighDateTime == b.created.dwHighDateTime && a.created.dwLowDateTime == b.created.dwLowDateTime;
    }

    sealed class Snapshot {
        public FileInfoByHandle ancestor, project, parent, file;
        public string digest;
    }

    // Only the job owner opens the ancestor. The worker never receives this handle.
    public sealed class WorkspaceGuard : IDisposable {
        SafeFileHandle held;
        FileInfoByHandle original;

        public WorkspaceGuard() {
            held = Open("workspace", true);
            if (Inspect(held, true, out original) != null) {
                Dispose();
                throw new IOException();
            }
        }

        public void ReleaseForReview() {
            held.Dispose();
            held = null;
        }

        public bool Recheck() {
            if (held != null) throw new InvalidOperationException();
            try {
                held = Open("workspace", true);
                FileInfoByHandle current;
                return Inspect(held, true, out current) == null && Same(original, current);
            } catch (IOException) { return false; }
              catch (UnauthorizedAccessException) { return false; }
        }

        public void Dispose() {
            if (held != null) held.Dispose();
        }
    }

    // Keep every checked component open until the caller finishes its lock checks.
    static string Capture(Snapshot previous, Snapshot current, Action locked = null, bool pause = false) {
        using (var ancestor = Open("workspace", true)) {
            var reason = Inspect(ancestor, true, out current.ancestor);
            if (reason != null) return reason;
            if (previous != null && !Same(previous.ancestor, current.ancestor)) return "ancestor";
            if (pause) {
                Console.WriteLine("ancestor-held");
                if (Console.ReadLine() != "check") return "error";
            }
            return CaptureProject(previous, current, locked);
        }
    }

    static string CaptureProject(Snapshot previous, Snapshot current, Action locked) {
        using (var project = Open(@"workspace\project", true)) {
            var reason = Inspect(project, true, out current.project);
            if (reason != null) return reason;
            if (previous != null && !Same(previous.project, current.project)) return "project";
            using (var parent = Open(@"workspace\project\sub", true)) {
                reason = Inspect(parent, true, out current.parent);
                if (reason != null) return reason;
                if (previous != null && !Same(previous.parent, current.parent)) return "parent";
                using (var file = Open(@"workspace\project\sub\item.txt", false)) {
                    reason = Inspect(file, false, out current.file);
                    if (reason != null) return reason;
                    if (previous != null && !Same(previous.file, current.file)) return "file";
                    using (var stream = new FileStream(file, FileAccess.Read))
                    using (var sha = SHA256.Create()) {
                        current.digest = Convert.ToBase64String(sha.ComputeHash(stream));
                        if (stream.Position != current.file.sizeLow) return "size";
                        if (previous == null) return "initial";
                        if (previous.digest != current.digest) return "content";
                        if (locked != null) {
                            locked();
                            return "released";
                        }
                        Console.WriteLine("match");
                        return Console.ReadLine() == "release" ? "released" : "error";
                    }
                }
            }
        }
    }

    public static void Review() {
        var first = new Snapshot();
        if (CaptureProject(null, first, null) != "initial") throw new IOException();
        File.WriteAllText(@"control\ready", "");
        var timer = System.Diagnostics.Stopwatch.StartNew();
        while (!File.Exists(@"request\check")) {
            if (timer.ElapsedMilliseconds > 12000) throw new TimeoutException();
            System.Threading.Thread.Sleep(20);
        }
        Action<string> publish = status => {
            File.WriteAllText(@"control\status.tmp", status);
            File.Move(@"control\status.tmp", @"control\status");
            System.Threading.Thread.Sleep(15000);
        };
        string result = CaptureProject(first, new Snapshot(), () => publish("match"));
        if (result != "released") publish(result);
    }

    static int Main() {
        try {
            var fixture = new DirectoryInfo(Directory.GetCurrentDirectory());
            if (!fixture.Name.StartsWith("case-") || !fixture.Parent.Name.StartsWith("aittco-handles-")) return 2;
            var first = new Snapshot();
            if (Capture(null, first) != "initial") return 3;
            Console.WriteLine("ready");
            var command = Console.ReadLine();
            if (command != "check" && command != "pause") return 4;
            string result;
            try { result = Capture(first, new Snapshot(), null, command == "pause"); }
            catch (IOException) { result = "unavailable"; }
            catch (UnauthorizedAccessException) { result = "unavailable"; }
            if (result == "released") return 0;
            Console.WriteLine(result);
            return Console.ReadLine() == "release" ? 0 : 5;
        } catch (IOException) { return 6; }
          catch (UnauthorizedAccessException) { return 7; }
    }
}
