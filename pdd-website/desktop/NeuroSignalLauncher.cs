using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("NeuroSignal Clinical Workstation")]
[assembly: AssemblyDescription("NeuroSignal Enterprise AI Desktop Launcher")]
[assembly: AssemblyCompany("NeuroSignal Enterprise AI")]
[assembly: AssemblyProduct("NeuroSignal Clinical Workstation")]
[assembly: AssemblyVersion("6.8.5.0")]

namespace NeuroSignalDesktop
{
    public class LauncherForm : Form
    {
        private const string CLOUD_APP_URL = "https://ravi123sv.github.io/pdd-project/";
        private const string CLOUD_HEALTH_URL = "https://neurosignal-clinical-hub.onrender.com/api/health";
        private const string LOCAL_APP_URL = "http://localhost:3000/";

        private Label lblCloudStatus;
        private Label lblLocalStatus;
        private Button btnLaunchCloud;
        private Button btnLaunchLocal;
        private Button btnRefresh;
        private ProgressBar progressBar;

        public LauncherForm()
        {
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | SecurityProtocolType.Tls;

            Text = "NeuroSignal Enterprise AI - Desktop Workstation";
            Size = new Size(540, 390);
            MinimumSize = new Size(540, 390);
            MaximumSize = new Size(540, 390);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(15, 23, 42);
            ForeColor = Color.White;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;

            BuildUi();
            Shown += delegate { CheckEndpointsAsync(); };
        }

        private void BuildUi()
        {
            Label lblBrand = new Label();
            lblBrand.Text = "NEUROSIGNAL ENTERPRISE AI";
            lblBrand.Font = new Font("Segoe UI", 16, FontStyle.Bold);
            lblBrand.ForeColor = Color.White;
            lblBrand.Location = new Point(30, 26);
            lblBrand.AutoSize = true;
            Controls.Add(lblBrand);

            Label lblSub = new Label();
            lblSub.Text = "CLINICAL WORKSTATION DESKTOP NODE (v6.8)";
            lblSub.Font = new Font("Segoe UI", 8.5f, FontStyle.Bold);
            lblSub.ForeColor = Color.FromArgb(96, 165, 250);
            lblSub.Location = new Point(32, 58);
            lblSub.AutoSize = true;
            Controls.Add(lblSub);

            Panel statusCard = new Panel();
            statusCard.BackColor = Color.FromArgb(30, 41, 59);
            statusCard.Location = new Point(30, 95);
            statusCard.Size = new Size(465, 105);
            Controls.Add(statusCard);

            lblCloudStatus = new Label();
            lblCloudStatus.Text = "Cloud Hub (Render): Checking...";
            lblCloudStatus.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
            lblCloudStatus.ForeColor = Color.FromArgb(148, 163, 184);
            lblCloudStatus.Location = new Point(18, 18);
            lblCloudStatus.AutoSize = true;
            statusCard.Controls.Add(lblCloudStatus);

            lblLocalStatus = new Label();
            lblLocalStatus.Text = "Local Node (localhost:3000): Checking...";
            lblLocalStatus.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
            lblLocalStatus.ForeColor = Color.FromArgb(148, 163, 184);
            lblLocalStatus.Location = new Point(18, 50);
            lblLocalStatus.AutoSize = true;
            statusCard.Controls.Add(lblLocalStatus);

            progressBar = new ProgressBar();
            progressBar.Location = new Point(18, 82);
            progressBar.Size = new Size(428, 8);
            progressBar.Style = ProgressBarStyle.Marquee;
            statusCard.Controls.Add(progressBar);

            btnLaunchCloud = new Button();
            btnLaunchCloud.Text = "LAUNCH CLOUD WORKSTATION";
            btnLaunchCloud.Font = new Font("Segoe UI", 10, FontStyle.Bold);
            btnLaunchCloud.BackColor = Color.FromArgb(37, 99, 235);
            btnLaunchCloud.ForeColor = Color.White;
            btnLaunchCloud.FlatStyle = FlatStyle.Flat;
            btnLaunchCloud.FlatAppearance.BorderSize = 0;
            btnLaunchCloud.Location = new Point(30, 220);
            btnLaunchCloud.Size = new Size(465, 48);
            btnLaunchCloud.Cursor = Cursors.Hand;
            btnLaunchCloud.Click += delegate { LaunchAppWindow(CLOUD_APP_URL); };
            Controls.Add(btnLaunchCloud);

            btnLaunchLocal = new Button();
            btnLaunchLocal.Text = "OPEN LOCAL WORKSTATION (localhost:3000)";
            btnLaunchLocal.Font = new Font("Segoe UI", 9, FontStyle.Bold);
            btnLaunchLocal.BackColor = Color.FromArgb(30, 41, 59);
            btnLaunchLocal.ForeColor = Color.White;
            btnLaunchLocal.FlatStyle = FlatStyle.Flat;
            btnLaunchLocal.FlatAppearance.BorderColor = Color.FromArgb(51, 65, 85);
            btnLaunchLocal.Location = new Point(30, 280);
            btnLaunchLocal.Size = new Size(340, 42);
            btnLaunchLocal.Cursor = Cursors.Hand;
            btnLaunchLocal.Click += delegate { LaunchAppWindow(LOCAL_APP_URL); };
            Controls.Add(btnLaunchLocal);

            btnRefresh = new Button();
            btnRefresh.Text = "RECHECK";
            btnRefresh.Font = new Font("Segoe UI", 9, FontStyle.Bold);
            btnRefresh.BackColor = Color.FromArgb(30, 41, 59);
            btnRefresh.ForeColor = Color.FromArgb(148, 163, 184);
            btnRefresh.FlatStyle = FlatStyle.Flat;
            btnRefresh.FlatAppearance.BorderColor = Color.FromArgb(51, 65, 85);
            btnRefresh.Location = new Point(382, 280);
            btnRefresh.Size = new Size(113, 42);
            btnRefresh.Cursor = Cursors.Hand;
            btnRefresh.Click += delegate { CheckEndpointsAsync(); };
            Controls.Add(btnRefresh);
        }

        private void CheckEndpointsAsync()
        {
            SetCheckingUi(true);
            Thread t = new Thread(delegate()
            {
                bool cloudUp = ProbeUrl(CLOUD_HEALTH_URL, 15000);
                bool localUp = ProbeUrl(LOCAL_APP_URL, 2500);

                if (!IsDisposed)
                {
                    BeginInvoke((MethodInvoker)delegate
                    {
                        lblCloudStatus.Text = cloudUp
                            ? "Cloud Hub (Render): ONLINE"
                            : "Cloud Hub (Render): Waking / Offline (Click Launch to retry)";
                        lblCloudStatus.ForeColor = cloudUp
                            ? Color.FromArgb(52, 211, 153)
                            : Color.FromArgb(251, 191, 36);

                        lblLocalStatus.Text = localUp
                            ? "Local Node (localhost:3000): ONLINE"
                            : "Local Node (localhost:3000): Not Running";
                        lblLocalStatus.ForeColor = localUp
                            ? Color.FromArgb(52, 211, 153)
                            : Color.FromArgb(148, 163, 184);

                        SetCheckingUi(false);
                    });
                }
            });
            t.IsBackground = true;
            t.Start();
        }

        private void SetCheckingUi(bool checking)
        {
            progressBar.Visible = checking;
            btnRefresh.Enabled = !checking;
        }

        private static bool ProbeUrl(string url, int timeoutMs)
        {
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                req.Method = "GET";
                req.Timeout = timeoutMs;
                req.ReadWriteTimeout = timeoutMs;
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    int code = (int)resp.StatusCode;
                    return code >= 200 && code < 400;
                }
            }
            catch
            {
                return false;
            }
        }

        private static string FindDesktopWebRuntime()
        {
            string[] candidates = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Google", "Chrome", "Application", "chrome.exe")
            };

            for (int i = 0; i < candidates.Length; i++)
            {
                if (File.Exists(candidates[i]))
                {
                    return candidates[i];
                }
            }
            return null;
        }

        public static void LaunchAppWindow(string url)
        {
            string browser = FindDesktopWebRuntime();
            if (!string.IsNullOrEmpty(browser))
            {
                string profileDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "NeuroSignal",
                    "DesktopProfile"
                );
                Directory.CreateDirectory(profileDir);

                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = browser;
                psi.Arguments = string.Format("--app=\"{0}\" --user-data-dir=\"{1}\" --new-window", url, profileDir);
                psi.UseShellExecute = false;
                Process.Start(psi);
            }
            else
            {
                Process.Start(url);
            }
        }

        [STAThread]
        public static int Main(string[] args)
        {
            if (args != null && args.Length > 0)
            {
                if (string.Equals(args[0], "--smoke-test", StringComparison.OrdinalIgnoreCase))
                {
                    return 0;
                }
                if (string.Equals(args[0], "--cloud", StringComparison.OrdinalIgnoreCase))
                {
                    LaunchAppWindow(CLOUD_APP_URL);
                    return 0;
                }
                if (string.Equals(args[0], "--local", StringComparison.OrdinalIgnoreCase))
                {
                    LaunchAppWindow(LOCAL_APP_URL);
                    return 0;
                }
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new LauncherForm());
            return 0;
        }
    }
}
