// PDF 편집기 설치 프로그램 (pdfEdit-setup.exe)
// 만들기: installer\build.cmd  — 앱 파일 ZIP(app.zip)을 이 exe 안에 넣어 둔다.
// 쓰는 법: 두 번 누르면 설치 창 / "/silent" 창 없이 설치 / "/uninstall" 지우기 (+ "/silent" 묻지 않고 지우기)
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

static class Setup
{
    const string Title = "PDF 편집기";
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\pdfEdit";
    static readonly string InstallDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\pdfEdit");
    static readonly string Desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
    static readonly string Programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);

    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args)
    {
        bool silent = Array.IndexOf(args, "/silent") >= 0;
        bool uninstall = Array.IndexOf(args, "/uninstall") >= 0;
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        try
        {
            if (uninstall) return Uninstall(silent, Array.IndexOf(args, "/confirmed") >= 0);
            if (silent) { Install(); return 0; }
            Application.Run(new SetupForm());
            return 0;
        }
        catch (Exception e)
        {
            if (!silent) MessageBox.Show("문제가 생겨 멈췄습니다.\n" + e.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            else Console.Error.WriteLine(e);
            return 1;
        }
    }

    static Stream AppZip() { return Assembly.GetExecutingAssembly().GetManifestResourceStream("app.zip"); }

    // 버전은 ZIP 안 changelog.js의 첫 "version" 값
    public static string Version()
    {
        using (var zip = new ZipArchive(AppZip()))
        using (var r = new StreamReader(zip.GetEntry("changelog.js").Open()))
            return Regex.Match(r.ReadToEnd(), "\"version\"\\s*:\\s*\"([^\"]+)\"").Groups[1].Value;
    }

    static string EdgePath()
    {
        foreach (var root in new[] { Registry.CurrentUser, Registry.LocalMachine })
            using (var k = root.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe"))
            {
                var p = k == null ? null : k.GetValue("") as string;
                if (p != null && File.Exists(p)) return p;
            }
        return null;
    }

    public static string IndexPath { get { return Path.Combine(InstallDir, "index.html"); } }

    public static void Install()
    {
        string version = Version();
        // 예전 임시 설치(%LOCALAPPDATA%\pdfEdit, 설치.cmd 방식)를 치운다
        string old = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "pdfEdit");
        if (Directory.Exists(old)) Directory.Delete(old, true);
        File.Delete(Path.Combine(Programs, Title + " 제거.lnk"));

        if (Directory.Exists(InstallDir)) Directory.Delete(InstallDir, true);
        Directory.CreateDirectory(InstallDir);
        using (var zip = new ZipArchive(AppZip())) zip.ExtractToDirectory(InstallDir);
        string uninstaller = Path.Combine(InstallDir, "uninstall.exe");
        File.Copy(Assembly.GetExecutingAssembly().Location, uninstaller);

        string edge = EdgePath();
        foreach (string dir in new[] { Desktop, Programs })
            MakeShortcut(Path.Combine(dir, Title + ".lnk"), edge);

        long bytes = 0;
        foreach (var f in new DirectoryInfo(InstallDir).GetFiles("*", SearchOption.AllDirectories)) bytes += f.Length;
        using (var k = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            k.SetValue("DisplayName", Title);
            k.SetValue("DisplayVersion", version);
            k.SetValue("Publisher", "KimJin777");
            k.SetValue("InstallLocation", InstallDir);
            k.SetValue("UninstallString", "\"" + uninstaller + "\" /uninstall");
            k.SetValue("DisplayIcon", edge ?? uninstaller);
            k.SetValue("NoModify", 1, RegistryValueKind.DWord);
            k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            k.SetValue("EstimatedSize", (int)(bytes / 1024), RegistryValueKind.DWord);
        }
    }

    // Edge 앱 창(--app: 탭·주소창 없는 창)으로 연다. Edge가 없으면 index.html을 바로 연다.
    static void MakeShortcut(string lnkPath, string edge)
    {
        Type t = Type.GetTypeFromProgID("WScript.Shell");
        object shell = Activator.CreateInstance(t);
        object lnk = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
        Type lt = lnk.GetType();
        Action<string, string> set = (name, value) => lt.InvokeMember(name, BindingFlags.SetProperty, null, lnk, new object[] { value });
        if (edge != null)
        {
            set("TargetPath", edge);
            set("Arguments", "--app=\"" + new Uri(IndexPath).AbsoluteUri + "\"");
        }
        else set("TargetPath", IndexPath);
        set("WorkingDirectory", InstallDir);
        set("Description", "인터넷 없이 내 PC에서 쓰는 PDF 편집기");
        lt.InvokeMember("Save", BindingFlags.InvokeMethod, null, lnk, null);
        Marshal.FinalReleaseComObject(lnk);
        Marshal.FinalReleaseComObject(shell);
    }

    public static void OpenApp()
    {
        Process.Start(Path.Combine(Desktop, Title + ".lnk"));
    }

    // 설치 폴더 안의 uninstall.exe는 실행 중에 자기 폴더를 지울 수 없어, %TEMP%에 복사해 그 복사본이 지운다.
    static int Uninstall(bool silent, bool confirmed)
    {
        if (!silent && !confirmed && MessageBox.Show("PDF 편집기를 지울까요?", Title, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
            return 0;
        string self = Assembly.GetExecutingAssembly().Location;
        if (self.StartsWith(InstallDir + "\\", StringComparison.OrdinalIgnoreCase))
        {
            string tmp = Path.Combine(Path.GetTempPath(), "pdfEdit-uninstall.exe");
            File.Copy(self, tmp, true);
            Process.Start(new ProcessStartInfo(tmp, "/uninstall /confirmed" + (silent ? " /silent" : "")) { WorkingDirectory = Path.GetTempPath() });
            return 0;
        }
        File.Delete(Path.Combine(Desktop, Title + ".lnk"));
        File.Delete(Path.Combine(Programs, Title + ".lnk"));
        Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false);
        for (int i = 0; Directory.Exists(InstallDir); i++)  // 앞의 uninstall.exe가 끝나기를 잠깐 기다린다
        {
            try { Directory.Delete(InstallDir, true); }
            catch (IOException) { if (i == 20) throw; Thread.Sleep(500); }
            catch (UnauthorizedAccessException) { if (i == 20) throw; Thread.Sleep(500); }
        }
        if (!silent) MessageBox.Show("지웠습니다. 만들어 둔 PDF 파일은 그대로 있습니다.", Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
        return 0;
    }
}

class SetupForm : Form
{
    public SetupForm()
    {
        Text = "PDF 편집기 설치";
        Font = new Font("Malgun Gothic", 10f);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = MinimizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        Padding = new Padding(16);
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);

        var main = new FlowLayoutPanel { FlowDirection = FlowDirection.TopDown, AutoSize = true, WrapContents = false };
        var heading = new Label { Text = "PDF 편집기 " + Setup.Version(), AutoSize = true, Font = new Font(Font.FontFamily, 14f, FontStyle.Bold) };
        var info = new Label
        {
            AutoSize = true,
            Margin = new Padding(3, 8, 3, 8),
            Text = "인터넷 없이 내 PC에서 쓰는 PDF 편집기를 설치합니다.\n관리자 권한은 필요 없습니다.\n\n설치 위치:\n" + Path.GetDirectoryName(Setup.IndexPath),
        };
        var openNow = new CheckBox { Text = "지금 PDF 편집기 열기", Checked = true, AutoSize = true, Visible = false };
        var buttons = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, AutoSize = true, Anchor = AnchorStyles.Right, Margin = new Padding(0, 8, 0, 0) };
        var cancel = new Button { Text = "취소", AutoSize = true, MinimumSize = new Size(90, 32) };
        var install = new Button { Text = "설치", AutoSize = true, MinimumSize = new Size(90, 32) };
        buttons.Controls.Add(cancel);
        buttons.Controls.Add(install);
        main.Controls.Add(heading);
        main.Controls.Add(info);
        main.Controls.Add(openNow);
        main.Controls.Add(buttons);
        Controls.Add(main);
        AcceptButton = install;
        CancelButton = cancel;

        bool done = false;
        cancel.Click += (s, e) => Close();
        install.Click += (s, e) =>
        {
            if (done)
            {
                if (openNow.Checked) Setup.OpenApp();
                Close();
                return;
            }
            install.Enabled = cancel.Enabled = false;
            Cursor = Cursors.WaitCursor;
            try { Setup.Install(); }
            catch (Exception ex)
            {
                Cursor = Cursors.Default;
                MessageBox.Show("설치하지 못했습니다.\n" + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
                return;
            }
            Cursor = Cursors.Default;
            done = true;
            info.Text = "설치했습니다.\n\n바탕 화면과 시작 메뉴의 \"PDF 편집기\"를 눌러 여세요.\n지우려면 Windows 설정 → 앱 → 설치된 앱에서 \"PDF 편집기\"를 제거하세요.";
            openNow.Visible = true;
            cancel.Visible = false;
            install.Text = "마침";
            install.Enabled = true;
        };
    }
}
