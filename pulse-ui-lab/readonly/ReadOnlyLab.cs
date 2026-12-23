using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Threading;

// Compiled with the unmodified Pulse window guard. Never enumerate the desktop.
sealed partial class Surface {
    public static Surface Lab(IntPtr h, int owner, string caption) {
        var window = new Surface(h, owner, caption);
        window.Check();
        return window;
    }
}

static class Lab {
    public static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    public static long Now() { return Stopwatch.GetTimestamp(); }
    public static string Title(int pid) { return "Pulse read-only UIA / " + pid; }
    public static StreamWriter NewLog(string name) {
        return new StreamWriter(File.Open(name, FileMode.CreateNew, FileAccess.Write),
                                new UTF8Encoding(false)) { AutoFlush = true };
    }
}

// Child only. The UI thread records actual objects and layout, never UIA results.
sealed class LabWindow : Window {
    sealed class Row {
        public int instance;
        public string code;
        public Button view;
    }
    readonly int pid = Process.GetCurrentProcess().Id;
    readonly StreamWriter events;
    readonly TextBlock status = new TextBlock { FontSize = 16, Margin = new Thickness(8) };
    readonly Grid list = new Grid();
    readonly DispatcherTimer timer = new DispatcherTimer();
    int trial, nextInstance, slot, inputs, revision;
    string kind;
    Row target, other;

    public LabWindow(StreamWriter log) {
        events = log;
        Title = Lab.Title(pid); Width = 300; Height = 200;
        ShowActivated = false; ShowInTaskbar = false; ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.Manual;
        Left = SystemParameters.WorkArea.Left + 8; Top = SystemParameters.WorkArea.Top + 8;
        AutomationProperties.SetAutomationId(status, "lab-status");
        list.RowDefinitions.Add(new RowDefinition()); list.RowDefinitions.Add(new RowDefinition());
        var panel = new StackPanel(); panel.Children.Add(status); panel.Children.Add(list); Content = panel;
        PreviewKeyDown += (s,e) => inputs++; PreviewTextInput += (s,e) => inputs++;
        PreviewMouseDown += (s,e) => inputs++; PreviewMouseWheel += (s,e) => inputs++;
        timer.Tick += (s,e) => Change();
        ContentRendered += Start;
    }

    void Start(object sender, EventArgs e) {
        ContentRendered -= Start;
        Console.WriteLine(new WindowInteropHelper(this).Handle.ToInt64());
        new Thread(Commands) { IsBackground = true }.Start();
    }

    void Commands() {
        // EOF also closes the fixture if its collector dies.
        try {
            string line;
            while ((line = Console.ReadLine()) != null) {
                var fields = line.Split(' ');
                Dispatcher.Invoke(new Action(() => {
                    if (fields[0] == "arm") timer.Start();
                    else if (fields[0] == "seal") { timer.Stop(); Record("end", 0); }
                    else Reset(fields);
                }));
                Console.WriteLine("ok");
            }
        } finally { Dispatcher.BeginInvoke(new Action(Close)); }
    }

    Row Add(string code, string id, int index) {
        var row = new Row { instance = ++nextInstance, view = new Button {
            Content = "Record", FontSize = 18, Height = 42, Margin = new Thickness(8, 0, 8, 0) } };
        Bind(row, code);
        row.view.Name = id;
        AutomationProperties.SetAutomationId(row.view, id);
        row.view.Click += (s,e) => inputs++;
        Grid.SetRow(row.view, index); list.Children.Add(row.view);
        return row;
    }

    static void Bind(Row row, string code) {
        row.code = code;
        AutomationProperties.SetHelpText(row.view, code); // synthetic accessible business key
    }

    void Populate() {
        target = Add("A", "editor" + slot, slot); other = Add("B", "editor" + (1 - slot), 1 - slot);
        status.Text = "Ready";
    }

    void Reset(string[] fields) {
        timer.Stop(); list.Children.Clear(); target = other = null;
        trial = int.Parse(fields[0]); kind = fields[1]; slot = int.Parse(fields[2]);
        timer.Interval = TimeSpan.FromMilliseconds(int.Parse(fields[3]));
        if (kind == "delay") status.Text = "Loading"; else Populate();
        Record("before", 0);
    }

    void Change() {
        timer.Stop();
        long start = Lab.Now();
        switch (kind) {
            case "delay": Populate(); break;
            case "reorder": Grid.SetRow(target.view, 1 - slot); Grid.SetRow(other.view, slot); break;
            case "replace": list.Children.Remove(target.view); target = Add("A", "editor" + slot, slot); break;
            case "duplicate": Bind(other, "A"); break;
            case "reuse": Bind(target, "C"); break;
            default: throw new ArgumentException("unknown case");
        }
        Record("after", start);
    }

    void Record(string phase, long start) {
        // Public UIA change counter, shared by both arms. No scenario, row ID or answer.
        if (phase != "end") AutomationProperties.SetItemStatus(status, (++revision).ToString());
        AutomationProperties.SetName(status, status.Text);
        UpdateLayout();
        long at = Lab.Now();
        var rows = new[] {target, other}.Where(r => r != null && list.Children.Contains(r.view))
            .OrderBy(r => r.view.TranslatePoint(new Point(), list).Y)
            .Select(r => new {r.instance, r.code, name = (string)r.view.Content, editor = r.view.Name, slot = Grid.GetRow(r.view)}).ToArray();
        int delay = (int)timer.Interval.TotalMilliseconds;
        events.WriteLine(Lab.Json.Serialize(new {trial, kind, delay, phase, pid, start, at, revision, state = status.Text, rows, inputs}));
    }

    protected override void OnClosed(EventArgs e) {
        timer.Stop();
        var self = Process.GetCurrentProcess();
        events.WriteLine(Lab.Json.Serialize(new {phase = "closed", pid, inputs, at = Lab.Now(),
            cpuMs = self.TotalProcessorTime.TotalMilliseconds, peakBytes = self.PeakWorkingSet64 }));
        base.OnClosed(e);
    }
}

// Sensor only: the existing Read() checks available capabilities, but no action is invoked.
sealed class Reader {
    public sealed class Item {
        public string name, editor, code;
        public int token;
        public double top;
        public bool boundsValid;
    }
    public sealed class Frame {
        public long begin, end;
        public string state, decision, first, last;
        public int selected;
        public Item[] rows;
    }

    readonly int owner;
    readonly IntPtr handle;
    readonly Surface surface;
    readonly int[] windowId;
    // Opaque run-local IDs keep raw UIA runtime IDs (which may contain handles) out of logs.
    readonly Dictionary<string, int> tokens = new Dictionary<string, int>();
    static readonly PropertyCondition StateId = new PropertyCondition(
        AutomationElement.AutomationIdProperty, "lab-status");

    public Reader(IntPtr hwnd, int pid) {
        owner = pid; handle = hwnd;
        surface = Surface.Lab(handle, owner, Lab.Title(owner));
        windowId = Root().GetRuntimeId();
    }

    AutomationElement Root() {
        surface.Check();
        var root = AutomationElement.FromHandle(handle);
        if (root.Current.ProcessId != owner || root.Current.Name != Lab.Title(owner) ||
            (windowId != null && !windowId.SequenceEqual(root.GetRuntimeId())))
            throw new InvalidOperationException("Window binding changed");
        return root;
    }

    Item Describe(Surface.Target entry) {
        var node = entry.Node;
        var c = node.Current;
        int actual = c.ProcessId;
        if (actual != 0 && actual != owner) throw new InvalidOperationException("Foreign control owner");
        // A peer can vanish after Surface.Read and before this second UIA query.
        if (actual == 0 || c.IsPassword || !c.IsEnabled || c.IsOffscreen ||
            c.ControlType != ControlType.Button || entry.Op != "press")
            throw new ElementNotAvailableException();
        string runtime = string.Join(".", node.GetRuntimeId());
        string editor = c.AutomationId;
        if (entry.Key != runtime + "/" + editor || entry.Label != c.Name) throw new ElementNotAvailableException();
        if (!tokens.ContainsKey(runtime)) tokens.Add(runtime, tokens.Count + 1);
        double top = c.BoundingRectangle.Top;
        bool boundsValid = !double.IsNaN(top) && !double.IsInfinity(top);
        return new Item { name = entry.Label, editor = editor, code = c.HelpText, token = tokens[runtime],
            boundsValid = boundsValid, top = boundsValid ? top : double.MaxValue };
    }

    // Both arms initially locate the requested record. The control arm then projects
    // the native key + label + operation predicate, without calling Commit.
    static string Resolve(Frame f, bool business, ref Item pinned) {
        if (f.state == "Loading" && f.rows.Length == 0) return "wait";
        if (f.state != "Ready" || f.rows.Length != 2 || f.rows[0].top >= f.rows[1].top ||
            f.rows[0].token == f.rows[1].token || f.rows.Any(r => string.IsNullOrEmpty(r.code) ||
                string.IsNullOrEmpty(r.editor) || !r.boundsValid || double.IsInfinity(r.top) || double.IsNaN(r.top)))
            return "incomplete";
        if (pinned == null || business) {
            var candidates = f.rows.Where(r => r.code == "A").ToArray();
            if (candidates.Length != 1) return candidates.Length == 0 ? "missing" : "ambiguous";
            if (pinned == null) pinned = candidates[0];
        }
        var previous = pinned;
        int index = Array.FindIndex(f.rows, r => r.token == previous.token && r.name == previous.name &&
                                    r.editor == previous.editor && (!business || r.code == previous.code));
        if (index < 0) return "stale";
        f.selected = index;
        return "match";
    }

    public Frame Sample(bool business, ref Item pinned) {
        var f = new Frame { begin = Lab.Now(), selected = -1, rows = new Item[0] };
        try {
            var status = Root().FindFirst(TreeScope.Descendants, StateId);
            if (status == null || status.Current.ProcessId != owner || status.Current.IsOffscreen)
                throw new ElementNotAvailableException();
            f.first = status.Current.ItemStatus;
            f.state = status.Current.Name;
            // Only record controls belong to the task. Window chrome may also expose Invoke.
            f.rows = surface.Read().Where(t => t.Op == "press" && t.Label == "Record")
                .Select(Describe).OrderBy(r => r.top).ToArray();
            Root();
            f.last = status.Current.ItemStatus;
            f.decision = string.IsNullOrEmpty(f.first) || f.first != f.last
                ? "incomplete" : Resolve(f, business, ref pinned);
        } catch (ElementNotAvailableException) {
            Root(); // lost window remains fatal, a lost row cannot produce a match
            f.decision = "incomplete";
        }
        f.end = Lab.Now();
        return f;
    }
}

static class ReadOnlyLab {
    static string Receive(Process child) {
        var response = child.StandardOutput.ReadLineAsync();
        if (!response.Wait(8000) || response.Result == null) throw new IOException("Child timeout or EOF");
        return response.Result;
    }

    static void Send(Process child, string line) {
        child.StandardInput.WriteLine(line);
        if (Receive(child) != "ok") throw new IOException("Bad lab handshake");
    }

    static bool Refuses(IntPtr handle, int pid, string title) {
        try { Surface.Lab(handle, pid, title); return false; }
        catch (Exception) { return true; }
    }

    static void Collect() {
        var info = new ProcessStartInfo(Process.GetCurrentProcess().MainModule.FileName, "fixture") {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true };
        using (var log = Lab.NewLog("observations.jsonl"))
        using (var child = Process.Start(info)) {
            try {
                IntPtr handle = new IntPtr(long.Parse(Receive(child)));
                var reader = new Reader(handle, child.Id);
                string title = Lab.Title(child.Id);
                bool badPid = Refuses(handle, child.Id + 1, title);
                bool badTitle = Refuses(handle, child.Id, title + " stale");
                if (!badPid || !badTitle) throw new InvalidOperationException("Window guard failed");
                log.WriteLine(Lab.Json.Serialize(new { pid = child.Id, freq = Stopwatch.Frequency, badPid, badTitle }));
                string line;
                while ((line = Console.ReadLine()) != null) {
                    string[] fields = line.Split(' ');
                    int trial = int.Parse(fields[0]);
                    bool business = fields[4] == "business";
                    Send(child, string.Join(" ", fields.Take(4)));
                    Reader.Item pinned = null;
                    var frames = new List<Reader.Frame> { reader.Sample(business, ref pinned) };
                    long armed = Lab.Now();
                    Send(child, "arm");
                    long until = armed + Stopwatch.Frequency * 240 / 1000;
                    do {
                        frames.Add(reader.Sample(business, ref pinned));
                        Thread.Sleep(12);
                    } while (Lab.Now() < until);
                    Send(child, "seal");
                    uint seed = uint.Parse(fields[5]);
                    log.WriteLine(Lab.Json.Serialize(new {trial, seed, arm = fields[4], armed, frames}));
                }
            } finally {
                child.StandardInput.Close();
                if (!child.WaitForExit(3000)) { child.Kill(); child.WaitForExit(); }
            }
            if (child.ExitCode != 0) throw new IOException("Fixture failed: " + child.ExitCode);
            var self = Process.GetCurrentProcess();
            Console.WriteLine(Lab.Json.Serialize(new { readerCpuMs = self.TotalProcessorTime.TotalMilliseconds,
                readerPeakBytes = self.PeakWorkingSet64 }));
        }
    }

    [STAThread] static int Main(string[] args) {
        try {
            if (args.Length == 1 && args[0] == "fixture") {
                using (var log = Lab.NewLog("fixture.jsonl")) new Application().Run(new LabWindow(log));
            } else if (args.Length == 1 && args[0] == "collect") {
                System.Threading.Tasks.Task.Run((Action)Collect).Wait(); // UIA client on an MTA thread
            } else throw new ArgumentException("use bench.mjs");
            return 0;
        } catch (Exception ex) { Console.Error.WriteLine(ex); return 1; }
    }
}
