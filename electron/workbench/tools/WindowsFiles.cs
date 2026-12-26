// The host validates the relative name and sends only an approved operation.
// Hold every ancestor against substitution and compare the *opened* file in
// the same NTFS transaction that applies the change. No nontransactional retry.
using System;
using System.IO;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32.SafeHandles;
using Time = System.Runtime.InteropServices.ComTypes.FILETIME;

static class WindowsFiles {
    sealed class TransactionsUnavailable : Exception { }
    [StructLayout(LayoutKind.Sequential)]
    struct Info {
        public FileAttributes flags;
        public Time created, accessed, written;
        public uint disk, high, low, links, idHigh, idLow;
    }
    const uint NoFollow = 0x00200000, DirectoryFlag = 0x02000000;
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern SafeFileHandle CreateFile(string path, uint access, FileShare share, IntPtr security,
        FileMode mode, uint flags, IntPtr template);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern SafeFileHandle CreateFileTransacted(string path, uint access, FileShare share, IntPtr security,
        FileMode mode, uint flags, IntPtr template, SafeFileHandle tx, IntPtr context, IntPtr extended);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetFileInformationByHandle(SafeFileHandle file, out Info info);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool DeleteFileTransacted(string path, SafeFileHandle tx);
    [DllImport("ktmw32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern SafeFileHandle CreateTransaction(IntPtr security, IntPtr guid, int options, int level,
        int flags, int timeout, string description);
    [DllImport("ktmw32.dll", SetLastError=true)]
    static extern bool CommitTransaction(SafeFileHandle tx);

    static ulong Pair(uint hi, uint lo) { return ((ulong)hi << 32) | lo; }
    static long Ns(Time t) {
        return ((long)Pair((uint)t.dwHighDateTime, (uint)t.dwLowDateTime) - 116444736000000000L) * 100L;
    }
    static string Identity(SafeFileHandle h, bool dir) {
        Info i;
        if (h.IsInvalid || !GetFileInformationByHandle(h, out i) ||
            (i.flags & FileAttributes.ReparsePoint) != 0 ||
            ((i.flags & FileAttributes.Directory) != 0) != dir ||
            (!dir && (i.links != 1 || i.high != 0 || i.low > 524288 ||
                (i.flags & (FileAttributes.ReadOnly | FileAttributes.Encrypted | FileAttributes.System)) != 0)))
            throw new IOException();
        return i.disk + ":" + Pair(i.idHigh, i.idLow) + ":" + Ns(i.created);
    }
    static void Mutate(string file, string expected, string digest, byte[] bytes, bool remove) {
        var zero = IntPtr.Zero;
        using (var tx = CreateTransaction(zero, zero, 0, 0, 0, 3000, null)) {
            if (tx.IsInvalid) throw new TransactionsUnavailable();
            bool create = expected == "new";
            if (create && remove) throw new IOException();
            string identity;
            using (var h = CreateFileTransacted(file, 0xc0000000, FileShare.None, zero,
                create ? FileMode.CreateNew : FileMode.Open, NoFollow, zero, tx, zero, zero)) {
                identity = Identity(h, false);
                if (!create && identity != expected) throw new IOException();
                using (var s = new FileStream(h, FileAccess.ReadWrite))
                using (var sha = SHA256.Create()) {
                    if (!create && Convert.ToBase64String(sha.ComputeHash(s)) != digest) throw new IOException();
                    if (!remove) {
                        s.Position = 0;
                        s.Write(bytes, 0, bytes.Length);
                        s.SetLength(bytes.Length);
                        s.Flush(true);
                    }
                }
            }
            if (remove && !DeleteFileTransacted(file, tx)) throw new IOException();
            if (!CommitTransaction(tx)) throw new IOException();
            Console.WriteLine(identity);
        }
    }
    // Four create-only files in one transaction. Names never contain folders.
    static void Site(string file) {
        var names = new [] { "index", "hero", "product", "film" };
        var paths = new List<string>();
        var payloads = new List<byte[]>();
        long total = 0;
        foreach (var stem in names) {
            var name = Console.ReadLine();
            var formats = stem == "film" ? "mp4 webm ogg quicktime" : stem == "index" ? "html" : "png jpeg webp gif avif";
            if (!Array.Exists(formats.Split(' '), ext => name == stem + "." + ext)) throw new IOException();
            var target = Path.Combine(Path.GetDirectoryName(file),name);
            if (stem == "index" && file != target) throw new IOException();
            int count = Int32.Parse(Console.ReadLine());
            total += count;
            if (count < 1 || total > 129L * 1024 * 1024) throw new IOException();
            var bytes = new byte[count];
            int position = 0;
            while(position < count) {
                var block = Convert.FromBase64String(Console.ReadLine());
                if (block.Length == 0 || block.Length > count-position) throw new IOException();
                Buffer.BlockCopy(block,0,bytes,position,block.Length);
                position += block.Length;
            }
            paths.Add(target);
            payloads.Add(bytes);
        }
        var zero = IntPtr.Zero;
        using (var tx = CreateTransaction(zero,zero,0,0,0,30000,null)) {
            if (tx.IsInvalid) throw new TransactionsUnavailable();
            for (int i=0;i<paths.Count;i++) {
                using (var h = CreateFileTransacted(paths[i],0xc0000000,FileShare.None,zero,
                    FileMode.CreateNew,NoFollow,zero,tx,zero,zero)) {
                    Identity(h,false);
                    using (var stream = new FileStream(h,FileAccess.ReadWrite))
                    using (var hash = SHA256.Create()) {
                        var data = payloads[i];
                        stream.Write(data,0,data.Length);
                        stream.Flush(true);
                        stream.Position=0;
                        if (stream.Length != data.Length ||
                            Convert.ToBase64String(hash.ComputeHash(stream)) != Convert.ToBase64String(hash.ComputeHash(data)))
                            throw new IOException();
                    }
                }
            }
            if (!CommitTransaction(tx)) throw new IOException();
            Console.WriteLine("site");
        }
    }
    static int Main() {
        var held = new List<SafeFileHandle>();
        try {
            string path = Encoding.UTF8.GetString(Convert.FromBase64String(Console.ReadLine()));
            var names = path.Split('\\');
            string[] dirs = Console.ReadLine().Split('/');
            if (names.Length < 3 || names.Length != dirs.Length + 2 || names[0].Length != 2 ||
                names[0][1] != ':' || Path.GetFullPath(path) != path) return 2;
            string current = names[0] + "\\";
            if (!String.Equals(new DriveInfo(current).DriveFormat, "NTFS", StringComparison.OrdinalIgnoreCase)) return 6;
            for (int k = 0; k < dirs.Length; k++) {
                current = Path.Combine(current, names[k + 1]);
                var h = CreateFile(current, 0x81, FileShare.Read, IntPtr.Zero, FileMode.Open,
                    NoFollow | DirectoryFlag, IntPtr.Zero);
                held.Add(h);
                if (Identity(h, true) != dirs[k]) return 3;
            }
            string expected = Console.ReadLine();
            if (expected == "site") { Site(path); return 0; }
            string digest = Console.ReadLine(), data = Console.ReadLine();
            if (data == null || data.Length > 700000) return 4;
            bool remove = data == "remove";
            Mutate(path, expected, digest, remove ? null : Convert.FromBase64String(data), remove);
            return 0;
        } catch (TransactionsUnavailable) {
            return 6;
        } catch (Exception) {
            Console.Error.WriteLine(Marshal.GetLastWin32Error());
            return 5;
        } finally { foreach (var h in held) h.Dispose(); }
    }
}
