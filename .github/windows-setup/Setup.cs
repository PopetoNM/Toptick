using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("Toptick Setup for Windows")]
[assembly: System.Reflection.AssemblyProduct("Toptick")]
[assembly: System.Reflection.AssemblyCompany("Toptick")]

internal sealed class Setup : Form
{
    readonly Label status = new Label { Left = 25, Top = 78, Width = 480, Height = 96 };
    readonly ProgressBar progress = new ProgressBar { Left = 26, Top = 184, Width = 475, Height = 10 };
    readonly Button install = new Button { Left = 344, Top = 218, Width = 157, Height = 36, Text = "Install" };
    readonly Button cancel = new Button { Left = 234, Top = 218, Width = 100, Height = 36, Text = "Cancel" };
    CancellationTokenSource active;
    bool complete;

    [STAThread]
    static int Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        if (Environment.OSVersion.Version.Major < 10) {
            MessageBox.Show("Toptick requires 64-bit Windows 10 or later.", "Toptick Setup");
            return 1;
        }
        bool first;
        using (var mutex = new Mutex(true, @"Local\Toptick.Windows.Setup", out first)) {
            if (!first) {
                MessageBox.Show("Setup is already open. Switch to it with Alt+Tab.", "Toptick Setup");
                return 1;
            }
            using (var window = new Setup()) {
                Application.Run(window);
                return window.complete ? 0 : 1;
            }
        }
    }

    Setup()
    {
        Text = "Toptick Setup";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font("Segoe UI", 10);
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(528, 278);
        StartPosition = FormStartPosition.CenterScreen;
        MaximizeBox = false;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        Controls.Add(new Label {
            Text = "Install Toptick", Font = new Font("Segoe UI", 18, FontStyle.Bold),
            Left = 22, Top = 20, Width = 480, Height = 47
        });
        Controls.AddRange(new Control[] { status, progress, install, cancel });
        status.Text = "Close Toptick first. Setup uses the portable ZIP beside this installer or downloads it from GitHub. Allow 5 GB free.\r\n\r\nYour replays, drawings and journal stay on this PC.";
        AcceptButton = install;
        CancelButton = cancel;
        install.Click += ClickInstall;
        cancel.Click += delegate { Close(); };
        FormClosing += delegate(object sender, FormClosingEventArgs e) {
            if (active == null) return;
            e.Cancel = true;
            cancel.Enabled = false;
            status.Text = "Canceling…";
            active.Cancel();
        };
    }

    void Report(string message, int percent)
    {
        Invoke(new Action(delegate {
            if (active.IsCancellationRequested) return;
            status.Text = message;
            progress.Value = Math.Min(100, Math.Max(0, percent));
        }));
    }

    async void ClickInstall(object sender, EventArgs e)
    {
        if (complete) {
            try {
                Process.Start(new ProcessStartInfo(Installer.Exe) {
                    UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(Installer.Exe)
                });
                Close();
            } catch (Exception ex) {
                status.Text = "Installed. Try Start → Toptick. Windows reported\r\n" + ex.Message;
            }
            return;
        }
        install.Enabled = false;
        install.Text = "Installing…";
        cancel.Text = "Cancel";
        active = new CancellationTokenSource();
        bool close = false;
        try {
            var job = new Installer(Report, active.Token);
            await Task.Run((Action)job.Run);
            complete = true;
            progress.Value = 100;
            status.Text = "Installed for this Windows account. Open Toptick here or from Start.\r\n\r\nApp updates install on normal exit when Automatic App Updates is on.";
            install.Text = "Open Toptick";
            cancel.Text = "Close";
        } catch (OperationCanceledException) {
            close = true;
        } catch (Exception ex) {
            status.Text = Installer.Failure(ex);
            install.Text = "Retry";
            cancel.Text = "Close";
        } finally {
            active.Dispose();
            active = null;
            cancel.Enabled = install.Enabled = true;
            if (close) Close();
        }
    }
}
