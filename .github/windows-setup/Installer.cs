using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading;
using Microsoft.Win32;

internal sealed class Installer
{
    const string ZipName = "Toptick-Portable-Windows-x64.zip";
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Toptick";
    static readonly string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Toptick");
    static readonly string Current = Path.Combine(Root, "Current");
    public static readonly string Exe = Path.Combine(Current, "Toptick.exe");
    static readonly string Here = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
    readonly string partial = Path.Combine(Root, Release.Version + ".zip.part");
    readonly Action<string, int> report;
    readonly CancellationToken cancel;
    readonly Dictionary<string, string> expected = new Dictionary<string, string>(StringComparer.Ordinal);
    readonly byte[] buffer = new byte[512 * 1024];
    string step;

    public Installer(Action<string, int> report, CancellationToken cancel)
    {
        this.report = report;
        this.cancel = cancel;
        // File names and hashes come only from the verified full installer at build time.
        using (var src = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("files"))) {
            string row;
            while ((row = src.ReadLine()) != null) expected.Add(row.Substring(65), row.Substring(0, 64));
        }
    }

    public static string Failure(Exception e)
    {
        string message = e.Message;
        if (e is UnauthorizedAccessException) message = "Windows denied access. Check permissions on your local Programs folder.";
        if ((e.HResult & 65535) == 112) message = "Free 5 GB of disk space and click Retry.";
        if (message.Length > 195) message = message.Substring(0, 192) + "...";
        return (e.Data["step"] ?? "Setup") + " stopped (" + e.HResult.ToString("X8") + "). " + message;
    }

    void CheckSpace(long needed)
    {
        var drive = new DriveInfo(Path.GetPathRoot(Root));
        if (drive.AvailableFreeSpace < needed + 250000000L)
            throw new IOException("Free " + Math.Ceiling((needed + 250000000L) / 1e9) + " GB on " + drive.Name + " and click Retry.");
    }

    void CheckTarget()
    {
        if (File.Exists(Exe)) {
            var binary = FileVersionInfo.GetVersionInfo(Exe);
            var prior = new Version(binary.FileMajorPart, binary.FileMinorPart, binary.FileBuildPart, binary.FilePrivatePart);
            if (prior > new Version(Release.Numeric))
                throw new IOException("A newer Toptick is installed. Open Toptick from Start.");
            try {
                using (File.Open(Exe, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) {}
            } catch (IOException) {
                throw new IOException("Close Toptick, wait for updates to finish and click Retry.");
            }
        }
        if (Directory.Exists(Current) && (File.GetAttributes(Current) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("The current installation folder is a link. Choose a regular Windows profile.");
    }

    // Only resume a response at the byte requested. A server may ignore Range and send the entire ZIP.
    void Download()
    {
        step = "Download";
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        var source = new Uri("https://github.com/PopetoNM/Toptick/releases/download/windows-v" + Release.Version + "/" + ZipName);
        using (var dest = new FileStream(partial, FileMode.OpenOrCreate, FileAccess.Write, FileShare.None)) {
            if (dest.Length > Release.Bytes) dest.SetLength(0);
            CheckSpace(Release.Unpacked + Release.Bytes - dest.Length);
            if (dest.Length == Release.Bytes) return;
            long offset = dest.Length;
            Uri url = source;
            for (int i = 0; i < 5; i++) {
                cancel.ThrowIfCancellationRequested();
                var req = (HttpWebRequest)WebRequest.Create(url);
                req.AllowAutoRedirect = false;
                req.UserAgent = "Toptick-Setup/" + Release.Version;
                req.Timeout = req.ReadWriteTimeout = 45000;
                if (offset > 0) req.AddRange(offset);
                using (cancel.Register(req.Abort))
                using (var response = (HttpWebResponse)req.GetResponse()) {
                    int code = (int)response.StatusCode;
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                        url = new Uri(url, response.Headers["Location"]);
                        if (url.Scheme != "https" || !url.IsDefaultPort || url.UserInfo != "" ||
                            (url.Host != "release-assets.githubusercontent.com" && url.Host != "objects.githubusercontent.com" && url.Host != "github.com"))
                            throw new IOException("Unexpected GitHub redirect. Try again later.");
                        continue;
                    }
                    if (code == 200) { offset = 0; dest.SetLength(0); }
                    else if (code != 206 || response.Headers["Content-Range"] != "bytes " + offset + "-" + (Release.Bytes - 1) + "/" + Release.Bytes)
                        throw new IOException("Could not resume the download.");
                    if (response.ContentLength >= 0 && response.ContentLength != Release.Bytes - offset)
                        throw new IOException("Unexpected file size from GitHub.");
                    dest.Position = offset;
                    using (var input = response.GetResponseStream()) {
                        int n, last = -1;
                        while ((n = input.Read(buffer, 0, buffer.Length)) > 0) {
                            cancel.ThrowIfCancellationRequested();
                            if (dest.Position + n > Release.Bytes) throw new IOException("Unexpected download size.");
                            dest.Write(buffer, 0, n);
                            int pct = (int)(dest.Position * 100 / Release.Bytes);
                            if (pct != last) {
                                report("Downloading Toptick from GitHub   " + pct + "%\r\n" + dest.Position / 1000000 + " of " + Release.Bytes / 1000000 + " MB", pct * 60 / 100);
                                last = pct;
                            }
                        }
                    }
                    if (dest.Length != Release.Bytes) throw new IOException("Download interrupted. Click Retry to resume.");
                    return;
                }
            }
            throw new IOException("Too many redirects from GitHub.");
        }
    }

    string Hash(Stream input, Stream output)
    {
        using (var sha = SHA256.Create()) {
            int n;
            while ((n = input.Read(buffer, 0, buffer.Length)) != 0) {
                cancel.ThrowIfCancellationRequested();
                if (output != null) output.Write(buffer, 0, n);
                sha.TransformBlock(buffer, 0, n, null, 0);
            }
            sha.TransformFinalBlock(new byte[0], 0, 0);
            return BitConverter.ToString(sha.Hash).Replace("-", "");
        }
    }

    void Extract(Stream zip, string stage)
    {
        step = "Extract";
        zip.Position = 0;
        using (var archive = new ZipArchive(zip, ZipArchiveMode.Read, true)) {
            var seen = new HashSet<string>();
            long written = 0;
            foreach (var entry in archive.Entries) {
                string name = entry.FullName;
                if (!expected.ContainsKey(name) || !seen.Add(name)) throw new InvalidDataException("Unexpected file in Toptick.");
                string file = Path.Combine(stage, name);
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                using (var input = entry.Open())
                using (var output = new FileStream(file, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                    if (Hash(input, output) != expected[name]) throw new InvalidDataException("File verification failed for " + name);
                }
                written += entry.Length;
                report("Installing and checking " + seen.Count + " of " + expected.Count + " files…", 70 + (int)(written * 27 / Release.Unpacked));
            }
            if (seen.Count != expected.Count || written != Release.Unpacked) throw new InvalidDataException("Incomplete archive.");
        }
        using (var input = Assembly.GetExecutingAssembly().GetManifestResourceStream("uninstaller"))
        using (var output = File.Create(Path.Combine(stage, "Uninstall.exe"))) input.CopyTo(output);
    }

    static string LinkPath()
    {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Toptick.lnk");
    }

    static void Register()
    {
        string shortcut = LinkPath();
        Directory.CreateDirectory(Path.GetDirectoryName(shortcut));
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
        dynamic link = shell.CreateShortcut(shortcut);
        link.TargetPath = Exe;
        link.WorkingDirectory = Current;
        link.IconLocation = Exe + ",0";
        link.Save();
        if (!File.Exists(shortcut)) throw new IOException("Unable to create the Start menu shortcut.");
        using (var key = Registry.CurrentUser.CreateSubKey(UninstallKey)) {
            key.SetValue("DisplayName", "Toptick");
            key.SetValue("DisplayVersion", Release.Version);
            key.SetValue("Publisher", "Toptick");
            key.SetValue("DisplayIcon", Exe);
            key.SetValue("InstallLocation", Current);
            key.SetValue("UninstallString", "\"" + Path.Combine(Current, "Uninstall.exe") + "\"");
            key.SetValue("EstimatedSize", (int)(Release.Unpacked / 1024));
            key.SetValue("NoModify", 1);
            key.SetValue("NoRepair", 1);
        }
    }

    // Only delete known application files. Never recursively erase a previous installation.
    void Retire(string folder)
    {
        if (!Directory.Exists(folder)) return;
        try {
            var dirs = new HashSet<string>();
            foreach (var name in expected.Keys.Concat(new [] { "Uninstall.exe" })) {
                string path = folder;
                foreach (string part in name.Split('/')) {
                    path = Path.Combine(path, part);
                    if (Directory.Exists(path)) {
                        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0) return;
                        dirs.Add(path);
                    }
                }
                // An interrupted install may be missing entire directories.
                if (File.Exists(path)) File.Delete(path);
            }
            foreach (var path in dirs.OrderByDescending(d => d.Length))
                if (!Directory.EnumerateFileSystemEntries(path).Any()) Directory.Delete(path);
            Directory.Delete(folder);
        } catch (IOException) {} catch (UnauthorizedAccessException) {}
    }

    void Commit(string stage, string backup)
    {
        step = "Install";
        CheckTarget();
        report("Creating the Start menu shortcut…", 98);
        bool prior = Directory.Exists(Current);
        if (prior) Directory.Move(Current, backup);
        try {
            Directory.Move(stage, Current);
            try { Register(); }
            catch {
                Directory.Move(Current, stage);
                throw;
            }
        } catch {
            if (prior && !Directory.Exists(Current)) Directory.Move(backup, Current);
            throw;
        }
        Retire(backup);
    }

    public void Run()
    {
        string stage = Path.Combine(Root, "Installing-" + Guid.NewGuid().ToString("N"));
        string backup = Path.Combine(Root, "BeforeSetup");
        step = "Prepare";
        try {
            Directory.CreateDirectory(Root);
            if (!Directory.Exists(Current)) {
                if (File.Exists(Path.Combine(backup, "Toptick.exe"))) Directory.Move(backup, Current);
                else if (File.Exists(Path.Combine(Root, "Previous", "Toptick.exe"))) Directory.Move(Path.Combine(Root, "Previous"), Current);
            }
            CheckTarget();
            if (Directory.Exists(backup)) backup = backup + "-" + Guid.NewGuid().ToString("N");
            report("Checking for an existing download…", 0);
            string local = Path.Combine(Here, ZipName);
            bool extracted = false;
            if (File.Exists(local) && new FileInfo(local).Length == Release.Bytes) {
                step = "Verify local ZIP";
                report("Checking the portable ZIP beside Setup…", 15);
                using (var input = File.OpenRead(local)) {
                    if (Hash(input, null) == Release.Sha256) {
                        CheckSpace(Release.Unpacked);
                        Extract(input, stage);
                        extracted = true;
                    }
                }
            }
            if (!extracted) {
                report("Connecting to GitHub…", 0);
                Download();
                step = "Verify download";
                report("Checking the download…", 63);
                bool verified;
                using (var zip = File.OpenRead(partial)) {
                    verified = Hash(zip, null) == Release.Sha256;
                    if (verified) Extract(zip, stage);
                }
                if (!verified) {
                    File.Delete(partial);
                    throw new InvalidDataException("Download verification failed. Click Retry to download a fresh copy.");
                }
            }
            cancel.ThrowIfCancellationRequested();
            Commit(stage, backup);
            try { File.Delete(partial); } catch (IOException) {} catch (UnauthorizedAccessException) {}
        } catch (WebException ex) {
            cancel.ThrowIfCancellationRequested();
            var response = ex.Response as HttpWebResponse;
            var reason = response == null ? ex.Status.ToString() : "HTTP " + (int)response.StatusCode;
            if (response != null) response.Dispose();
            throw new IOException("GitHub download interrupted (" + reason + "). Check your connection and click Retry to resume.");
        } catch (Exception ex) {
            cancel.ThrowIfCancellationRequested();
            ex.Data["step"] = step;
            throw;
        } finally {
            try { if (Directory.Exists(stage)) Directory.Delete(stage, true); } catch (IOException) {} catch (UnauthorizedAccessException) {}
        }
    }
}
