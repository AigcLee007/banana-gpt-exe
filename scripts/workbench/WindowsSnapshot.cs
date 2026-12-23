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

    // The job owner holds every directory handle. Only the checked file can be shared.
    public sealed class WorkspaceGuard : IDisposable {
        SafeFileHandle held;
        readonly Snapshot original = new Snapshot();

        public WorkspaceGuard() {
            held = Open("workspace", true);
            try {
                if (Inspect(held, true, out original.ancestor) != null ||
                    CaptureProject(null, original, null) != "initial") throw new IOException();
            } catch {
                Dispose();
                throw;
            }
        }

        public void ReleaseForReview() {
            held.Dispose();
            held = null;
        }

        public string Recheck(Action<FileStream> locked) {
            if (held != null) throw new InvalidOperationException();
            try {
                held = Open("workspace", true);
                var current = new Snapshot();
                if (Inspect(held, true, out current.ancestor) != null ||
                    !Same(original.ancestor, current.ancestor)) return "ancestor";
            } catch (IOException) { return "ancestor"; }
              catch (UnauthorizedAccessException) { return "ancestor"; }
            // Only translate failures before handoff. A transport error must stop the job.
            bool matched = false;
            try {
                return CaptureProject(original, new Snapshot(), stream => {
                    matched = true;
                    locked(stream);
                });
            } catch (IOException) {
                if (matched) throw;
                return "unavailable";
            } catch (UnauthorizedAccessException) {
                if (matched) throw;
                return "unavailable";
            }
        }

        public void Dispose() {
            if (held != null) held.Dispose();
        }
    }

    // Keep every checked component open until the caller finishes its lock checks.
    static string Capture(Snapshot previous, Snapshot current, bool pause = false) {
        using (var ancestor = Open("workspace", true)) {
            var reason = Inspect(ancestor, true, out current.ancestor);
            if (reason != null) return reason;
            if (previous != null && !Same(previous.ancestor, current.ancestor)) return "ancestor";
            if (pause) {
                Console.WriteLine("ancestor-held");
                if (Console.ReadLine() != "check") return "error";
            }
            return CaptureProject(previous, current, null);
        }
    }

    static string CaptureProject(Snapshot previous, Snapshot current, Action<FileStream> locked) {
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
                            stream.Position = 0;
                            locked(stream);
                            return "released";
                        }
                        Console.WriteLine("match");
                        return Console.ReadLine() == "release" ? "released" : "error";
                    }
                }
            }
        }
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
            try { result = Capture(first, new Snapshot(), command == "pause"); }
            catch (IOException) { result = "unavailable"; }
            catch (UnauthorizedAccessException) { result = "unavailable"; }
            if (result == "released") return 0;
            Console.WriteLine(result);
            return Console.ReadLine() == "release" ? 0 : 5;
        } catch (IOException) { return 6; }
          catch (UnauthorizedAccessException) { return 7; }
    }
}
