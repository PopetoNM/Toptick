using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Cache;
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
    readonly Stopwatch progress = Stopwatch.StartNew();
    const long ChunkBytes = 32L * 1024 * 1024;
    const int MaxRetries = 5;
    static readonly Uri Source = new Uri("https://github.com/PopetoNM/Toptick/releases/download/windows-v" + Release.Version + "/" + ZipName);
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
        if (message.Contains("://")) message = "Click Retry to try again.";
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

    void ShowProgress(string title, long bytes, long total, int start, int span)
    {
        report(title + "   " + (bytes * 100 / total) + "%\r\n" +
            bytes / 1000000 + " of " + total / 1000000 + " MB", start + (int)(bytes * span / total));
        progress.Restart();
    }

    // Treat only network reads as retryable. Local disk errors must reach the user immediately.
    int ReadNetwork(Stream input)
    {
        cancel.ThrowIfCancellationRequested();
        try { return input.Read(buffer, 0, buffer.Length); }
        catch (IOException ex) {
            throw new WebException("Connection interrupted.", ex, WebExceptionStatus.ReceiveFailure, null);
        }
    }

    void Receive(HttpWebResponse response, FileStream dest, long end)
    {
        long offset = dest.Position;
        string range = response.Headers["Content-Range"];
        if (response.StatusCode == HttpStatusCode.OK && range == null) {
            // A proxy can ignore Range. Never append a full ZIP to a prefix or lose
            // saved bytes on another disconnect. The final SHA-256 covers both parts.
            offset = 0;
            end = Release.Bytes - 1;
        } else if (response.StatusCode != HttpStatusCode.PartialContent ||
            range != String.Format(CultureInfo.InvariantCulture, "bytes {0}-{1}/{2}", offset, end, Release.Bytes)) {
            throw new IOException("Unexpected download range from GitHub. Click Retry to resume.");
        }
        if (response.ContentLength != end - offset + 1 ||
            (!String.IsNullOrEmpty(response.ContentEncoding) && !String.Equals(response.ContentEncoding, "identity", StringComparison.OrdinalIgnoreCase)))
            throw new IOException("Unexpected ZIP size or encoding from GitHub. Click Retry to resume.");

        using (var input = response.GetResponseStream()) {
            while (offset <= end) {
                int n = ReadNetwork(input);
                cancel.ThrowIfCancellationRequested();
                if (n == 0) throw new WebException("Incomplete download.", WebExceptionStatus.ConnectionClosed);
                if (offset + n > end + 1) throw new IOException("Unexpected download size. Click Retry to resume.");
                int skip = (int)Math.Min(n, dest.Position - offset);
                if (n > skip) dest.Write(buffer, skip, n - skip);
                offset += n;
                if (progress.ElapsedMilliseconds >= 250 || offset > end) {
                    if (offset < dest.Position) ShowProgress("Skipping already saved bytes", offset, dest.Position, (int)(dest.Position * 60 / Release.Bytes), 0);
                    else ShowProgress("Downloading Toptick", dest.Position, Release.Bytes, 0, 60);
                }
            }
        }
    }

    void RequestRange(FileStream dest, long end, ref Uri url)
    {
        for (int i = 0; i < 5; i++) {
            cancel.ThrowIfCancellationRequested();
            var req = (HttpWebRequest)WebRequest.Create(url);
            req.AllowAutoRedirect = false;
            req.CachePolicy = new HttpRequestCachePolicy(HttpRequestCacheLevel.NoCacheNoStore);
            req.UserAgent = "Toptick-Setup/" + Release.Version;
            req.Timeout = req.ReadWriteTimeout = 30000;
            req.AddRange(dest.Position, end);
            using (cancel.Register(req.Abort))
            using (var response = (HttpWebResponse)req.GetResponse()) {
                int code = (int)response.StatusCode;
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    Uri next;
                    string location = response.Headers["Location"];
                    if (String.IsNullOrEmpty(location) || !Uri.TryCreate(url, location, out next) ||
                        next.Scheme != "https" || !next.IsDefaultPort || next.UserInfo != "" ||
                        (next.Host != "release-assets.githubusercontent.com" && next.Host != "objects.githubusercontent.com" && next.Host != "github.com"))
                        throw new IOException("Unexpected GitHub redirect. Try again later.");
                    url = next;
                    continue;
                }
                Receive(response, dest, end);
                return;
            }
        }
        throw new IOException("Too many redirects from GitHub.");
    }

    // Keep the signed asset URL in memory only. An expired link needs a fresh
    // GitHub redirect, while ordinary disconnects can retry the same asset.
    void Download(FileStream dest, bool repair)
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        Uri url = Source;
        dest.Position = dest.Length;
        while (dest.Position < Release.Bytes) {
            long end = Math.Min(Release.Bytes, dest.Position + ChunkBytes) - 1;
            for (int retry = 0; ; retry++) {
                cancel.ThrowIfCancellationRequested();
                string title = repair ? "Saved ZIP damaged. Downloading again" : "Connecting to GitHub";
                ShowProgress(dest.Position == 0 ? title : "Downloading Toptick", dest.Position, Release.Bytes, 0, 60);
                try {
                    RequestRange(dest, end, ref url);
                    break;
                } catch (WebException ex) {
                    int code = 0, wait = 1 << retry;
                    using (var response = ex.Response as HttpWebResponse) {
                        if (response != null) {
                            code = (int)response.StatusCode;
                            int delay;
                            if (Int32.TryParse(response.Headers["Retry-After"], out delay))
                                wait = Math.Max(wait, Math.Min(delay, 30));
                        }
                    }
                    cancel.ThrowIfCancellationRequested();
                    bool expired = url != Source && (code == 400 || code == 401 || code == 403 || code == 404 || code == 410 || code == 618);
                    bool transient = (code == 0 && ex.Status != WebExceptionStatus.TrustFailure) ||
                        code == 408 || code == 429 || (code >= 500 && code < 600);
                    string reason = code == 0 ? ex.Status.ToString() : "HTTP " + code;
                    if (retry >= MaxRetries || (!expired && !transient))
                        throw new IOException("GitHub download interrupted (" + reason + "). Check your connection and click Retry to resume.");
                    if (expired) url = Source;
                    for (; wait > 0; wait--) {
                        report("Download interrupted (" + reason + "). " + dest.Position / 1000000 + " MB saved.\r\n" +
                            "Resuming in " + wait + " s (attempt " + (retry + 1) + " of " + MaxRetries + ")…", (int)(dest.Position * 60 / Release.Bytes));
                        if (cancel.WaitHandle.WaitOne(1000)) cancel.ThrowIfCancellationRequested();
                    }
                    // A full-body 200 can advance beyond this range before disconnecting.
                    if (dest.Position > end) break;
                }
            }
        }
    }

    bool Verify(Stream zip, bool local)
    {
        step = local ? "Verify local ZIP" : "Verify download";
        string title = local ? "Checking the portable ZIP" : "Checking the download";
        zip.Position = 0;
        Action<long> show = bytes => ShowProgress(title, bytes, Release.Bytes, local ? 0 : 60, local ? 70 : 10);
        show(0);
        bool verified = Hash(zip, null, show) == Release.Sha256;
        show(Release.Bytes);
        return verified;
    }

    internal void DownloadAndVerify(FileStream dest)
    {
        if (dest.Length > Release.Bytes) dest.SetLength(0);
        bool resumed = dest.Length != 0;
        for (int attempt = 0; ; attempt++) {
            cancel.ThrowIfCancellationRequested();
            step = "Download";
            CheckSpace(Release.Unpacked + Release.Bytes - dest.Length);
            Download(dest, attempt != 0);
            if (Verify(dest, false)) return;
            dest.SetLength(0);
            if (!resumed || attempt != 0)
                throw new InvalidDataException("Download verification failed. Click Retry to download a fresh copy.");
        }
    }

    string Hash(Stream input, Stream output, Action<long> show)
    {
        using (var sha = SHA256.Create()) {
            long bytes = 0;
            int n;
            while ((n = input.Read(buffer, 0, buffer.Length)) != 0) {
                cancel.ThrowIfCancellationRequested();
                if (output != null) output.Write(buffer, 0, n);
                sha.TransformBlock(buffer, 0, n, null, 0);
                bytes += n;
                if (progress.ElapsedMilliseconds >= 250) show(bytes);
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
                    string title = "Installing and checking " + seen.Count + " of " + expected.Count + " files";
                    Action<long> show = bytes => ShowProgress(title, written + bytes, Release.Unpacked, 70, 27);
                    if (seen.Count == 1) show(0);
                    if (Hash(input, output, show) != expected[name]) throw new InvalidDataException("File verification failed for " + name);
                    if (seen.Count == expected.Count) show(entry.Length);
                }
                written += entry.Length;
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
                using (var input = File.OpenRead(local)) {
                    if (Verify(input, true)) {
                        CheckSpace(Release.Unpacked);
                        Extract(input, stage);
                        extracted = true;
                    }
                }
            }
            if (!extracted) {
                step = "Download";
                using (var zip = new FileStream(partial, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None)) {
                    DownloadAndVerify(zip);
                    Extract(zip, stage);
                }
            }
            cancel.ThrowIfCancellationRequested();
            Commit(stage, backup);
            try { File.Delete(partial); } catch (IOException) {} catch (UnauthorizedAccessException) {}
        } catch (Exception ex) {
            cancel.ThrowIfCancellationRequested();
            ex.Data["step"] = step;
            throw;
        } finally {
            try { if (Directory.Exists(stage)) Directory.Delete(stage, true); } catch (IOException) {} catch (UnauthorizedAccessException) {}
        }
    }
}
