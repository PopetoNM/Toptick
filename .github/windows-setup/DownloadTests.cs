// Candidate-only executable. RegisterPrefix affects this process only. The real
// HttpWebRequest and Installer run against a scripted, loopback-only TCP server.
using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

internal static class Release
{
    public const string Version = "0.0.1-preview.1", Numeric = "0.0.1.1";
    public const int Bytes = 32 * 1024 * 1024 + 512 * 1024 + 73;
    public const long Unpacked = Bytes;
    public static readonly byte[] Data = new byte[Bytes];
    public static readonly string Sha256;

    static Release()
    {
        new Random(281).NextBytes(Data);
        using (var sha = SHA256.Create()) Sha256 = BitConverter.ToString(sha.ComputeHash(Data)).Replace("-", "");
    }
}

internal sealed class DownloadTests : IWebRequestCreate
{
    const int Chunk = 32 * 1024 * 1024, Last = Release.Bytes - 1;
    const string Marker = "fixture-link-should-stay-private";
    readonly TcpListener server = new TcpListener(IPAddress.Loopback, 0);
    Task download;

    public WebRequest Create(Uri uri)
    {
        string path = uri.Host == "github.com" ? "/release" : uri.AbsolutePath;
        var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + ((IPEndPoint)server.LocalEndpoint).Port + path);
        req.Proxy = null;
        return req;
    }

    void Reply(string path, int from, int to, string status, int length = 0, int send = 0, int dataStart = 0)
    {
        var accept = server.AcceptTcpClientAsync();
        if (Task.WaitAny(new Task[] { accept, download }, 15000) != 0) {
            if (download.IsCompleted) download.GetAwaiter().GetResult();
            throw new Exception("Missing request for " + path + " at " + from);
        }
        using (var client = accept.Result) {
            client.SendTimeout = client.ReceiveTimeout = 10000;
            using (var stream = client.GetStream())
            using (var reader = new StreamReader(stream, Encoding.ASCII)) {
                if (reader.ReadLine() != "GET /" + path + " HTTP/1.1") throw new Exception("Wrong asset route, expected " + path);
                string header, range = null;
                while (!String.IsNullOrEmpty(header = reader.ReadLine()))
                    if (header.StartsWith("Range:", StringComparison.OrdinalIgnoreCase)) range = header.Substring(6).Trim();
                if (range != "bytes=" + from + "-" + to) throw new Exception("Wrong resume range " + range + ", expected " + from + "-" + to);
                byte[] headers = Encoding.ASCII.GetBytes("HTTP/1.1 " + status + "\r\nConnection: close\r\nContent-Length: " + length + "\r\n\r\n");
                stream.Write(headers, 0, headers.Length);
                if (send != 0) stream.Write(Release.Data, dataStart, send);
                // Closing before the advertised length deliberately interrupts the response.
            }
        }
    }

    void Redirect(int from, int to, string asset)
    {
        Reply("release", from, to, "302 Found\r\nLocation: https://release-assets.githubusercontent.com/" + asset + "?signature=" + Marker);
    }

    void Range(string path, int from, int to, int send)
    {
        Reply(path, from, to, "206 Partial Content\r\nContent-Range: bytes " + from + "-" + to + "/" + Release.Bytes,
            to - from + 1, send, from);
    }

    void Start(FileStream zip, int prefix, CancellationTokenSource stopOnRetry = null)
    {
        zip.SetLength(0);
        zip.Position = 0;
        zip.Write(Release.Data, 0, prefix);
        var installer = new Installer(delegate(string message, int percent) {
            if (message.Contains(Marker) || message.Contains("://")) throw new Exception("Asset URL leaked in progress");
            if (stopOnRetry != null && message.Contains("Resuming in")) stopOnRetry.Cancel();
        }, stopOnRetry == null ? CancellationToken.None : stopOnRetry.Token);
        download = Task.Run(() => installer.DownloadAndVerify(zip));
    }

    void Finish()
    {
        if (Task.WaitAny(new Task[] { download }, 15000) != 0) throw new Exception("Download did not finish");
        download.GetAwaiter().GetResult();
    }

    void Reject(FileStream zip, string response, int length)
    {
        Start(zip, 23);
        Reply("release", 23, Chunk + 22, response, length);
        try { Finish(); }
        catch (IOException ex) {
            if (zip.Length != 23 || zip.Position != 23 || Installer.Failure(ex).Contains(Marker)) throw;
            return;
        }
        throw new Exception("Accepted invalid response");
    }

    void Run(FileStream zip)
    {
        const int cut = Release.Bytes / 2;
        Start(zip, 0);
        Redirect(0, Chunk - 1, "first");
        Range("first", 0, Chunk - 1, cut);
        Reply("first", cut, Chunk - 1, "403 Forbidden");
        Redirect(cut, Chunk - 1, "fresh");
        Range("fresh", cut, Chunk - 1, Chunk - cut);
        Range("fresh", Chunk, Last, Release.Bytes - Chunk);
        Finish();
        if (zip.Length != Release.Bytes) throw new Exception("Wrong final size");
        Console.WriteLine("PASS forced mid-transfer EOF, exact resume at byte " + cut + ", expired redirect refresh, reuse and SHA-256");

        const int pastEnd = Chunk + 789;
        Start(zip, 213);
        Reply("release", 213, Chunk + 212, "200 OK", Release.Bytes, pastEnd);
        Range("release", pastEnd, Last, Release.Bytes - pastEnd);
        Finish();
        Console.WriteLine("PASS ignored Range, disconnect past range end and exact resume");

        // Corrupt the completed file and require an automatic clean restart.
        zip.Position = 0;
        zip.WriteByte((byte)(Release.Data[0] ^ 1));
        var installer = new Installer(delegate {}, CancellationToken.None);
        download = Task.Run(() => installer.DownloadAndVerify(zip));
        Reply("release", 0, Chunk - 1, "200 OK", Release.Bytes, Release.Bytes);
        Finish();
        Console.WriteLine("PASS damaged saved ZIP replaced and verified");

        Reject(zip, "206 Partial Content\r\nContent-Range: bytes 0-" + (Chunk - 1) + "/" + Release.Bytes, Chunk);
        Reject(zip, "206 Partial Content\r\nContent-Range: bytes 23-" + (Chunk + 22) + "/" + Release.Bytes, Chunk - 1);
        Reject(zip, "200 OK", Chunk);
        Reject(zip, "302 Found\r\nLocation: https://example.invalid/" + Marker, 0);
        Console.WriteLine("PASS invalid range, length, full response and untrusted redirect rejected");

        using (var stop = new CancellationTokenSource()) {
            Start(zip, 23, stop);
            Reply("release", 23, Chunk + 22, "503 Unavailable\r\nRetry-After: 30");
            try { Finish(); }
            catch (OperationCanceledException) {
                if (zip.Length != 23 || !stop.IsCancellationRequested) throw;
                Console.WriteLine("PASS canceled during retry backoff with saved prefix intact");
                return;
            }
            throw new Exception("Cancellation ignored");
        }
    }

    static int Main()
    {
        var tests = new DownloadTests();
        try {
            if (!WebRequest.RegisterPrefix("https://github.com/", tests) ||
                !WebRequest.RegisterPrefix("https://release-assets.githubusercontent.com/", tests))
                throw new Exception("Could not register loopback test routes");
            tests.server.Start();
            using (var zip = new FileStream(Path.GetTempFileName(), FileMode.Truncate, FileAccess.ReadWrite,
                FileShare.None, 4096, FileOptions.DeleteOnClose)) tests.Run(zip);
            return 0;
        } catch (Exception ex) {
            Console.Error.WriteLine(ex);
            return 1;
        } finally { tests.server.Stop(); }
    }
}
