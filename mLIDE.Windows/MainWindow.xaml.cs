using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.UI;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Input;
using Microsoft.UI.Text;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Shapes;
using Windows.Storage.Pickers;
using Windows.System;
using Windows.UI;
using Windows.UI.Core;
using DispatcherQueueTimer = Microsoft.UI.Dispatching.DispatcherQueueTimer;

namespace MLide;

public sealed record Example(string es, string en, string codeES, string codeEN)
{
    public string Name => L.Spanish ? es : en;
    public string Code => L.Spanish ? codeES : codeEN;
}

public sealed partial class MainWindow : Window
{
    private readonly Board board;
    private readonly DispatcherQueueTimer timer;
    private readonly DispatcherQueueTimer recolor;
    private readonly List<Example> examples = LoadExamples();
    private readonly Ellipse?[] lamps = new Ellipse?[30];
    private readonly StringBuilder console = new();
    private string program = "";   // the editor text, with "\n" line ends
    private string saved = "";
    private string? file;
    private bool running, dialogOpen, closing;
    private int errorLine, ticks;

    public MainWindow()
    {
        InitializeComponent();
        SystemBackdrop = new MicaBackdrop();
        AppWindow.SetIcon(System.IO.Path.Combine(AppContext.BaseDirectory, "mlide.ico"));
        AppWindow.Resize(new Windows.Graphics.SizeInt32(1280, 820));
        board = new Board(Say, Print, BoardChanged);

        Words();
        BuildMenus();
        BuildPins();
        BuildStartMenu();

        timer = DispatcherQueue.CreateTimer();
        timer.Interval = TimeSpan.FromMilliseconds(33);
        timer.Tick += (_, _) => Tick();
        timer.Start();
        recolor = DispatcherQueue.CreateTimer();
        recolor.Interval = TimeSpan.FromMilliseconds(300);
        recolor.IsRepeating = false;
        recolor.Tick += (_, _) => Highlight();

        AppWindow.Closing += OnClosing;
        Root.ActualThemeChanged += (_, _) => Highlight();
        Root.Loaded += async (_, _) =>
        {
            var args = Environment.GetCommandLineArgs();
            SetProgram(examples.Count > 0 ? examples[0].Code : "");
            board.Look();
            if (args.Length > 1 && File.Exists(args[1])) { await Load(args[1]); StartMenu.Visibility = Visibility.Collapsed; }
            else ShowStart();
        };
    }

    private static List<Example> LoadExamples()
    {
        try { return JsonSerializer.Deserialize<List<Example>>(File.ReadAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "Examples.json"))) ?? new(); }
        catch (Exception e) when (e is IOException or JsonException) { return new(); }
    }

    private void Words()
    {
        MenuButton.Content = L.T("Menú", "Menu");
        SendButton.Content = L.T("Enviar a la placa", "Send to board");
        ConsoleTab.Text = L.T("Consola", "Console");
        PinsTab.Text = L.T("Pines", "Pins");
        ClearButton.Content = L.T("Limpiar", "Clear");
        CommandLine.PlaceholderText = L.T("Orden para la placa", "Command for the board");
        Buttons();
        Title_();
    }
    private void Title_() => Title = (file == null ? L.T("sin nombre", "untitled") : System.IO.Path.GetFileName(file)) + (program != saved ? " •" : "") + " — mLIDE";
    private void Buttons()
    {
        RunButton.Content = running ? L.T("■ Detener", "■ Stop") : L.T("▶ Probar", "▶ Run");
        SendButton.IsEnabled = board == null || !board.Busy;
        BoardButton.Content = board?.Connected == true ? "● " + Picos.NameOf(board.Current) : L.T("Placa", "Board");
    }
    private void BoardChanged()
    {
        Buttons();
        if (StartMenu.Visibility == Visibility.Visible) BuildStartMenu();
    }

    // ---- Menus / menús ----

    private static MenuFlyoutItem Item(string text, Action run, VirtualKey key = VirtualKey.None, VirtualKeyModifiers with = VirtualKeyModifiers.Control)
    {
        var item = new MenuFlyoutItem { Text = text };
        item.Click += (_, _) => run();
        if (key != VirtualKey.None) item.KeyboardAccelerators.Add(new KeyboardAccelerator { Key = key, Modifiers = with });
        return item;
    }
    private void Menu(string title, params MenuFlyoutItemBase[] items)
    {
        var menu = new MenuBarItem { Title = title };
        foreach (var item in items) menu.Items.Add(item);
        Menus.Items.Add(menu);
    }
    private void BuildMenus()
    {
        Menu(L.T("Archivo", "File"),
            Item(L.T("Nuevo", "New"), () => _ = NewProgram(""), VirtualKey.N),
            Item(L.T("Abrir…", "Open…"), () => _ = Open(), VirtualKey.O),
            Item(L.T("Guardar", "Save"), () => _ = Save(false), VirtualKey.S),
            Item(L.T("Guardar como…", "Save as…"), () => _ = Save(true)),
            new MenuFlyoutSeparator(),
            Item(L.T("Menú de inicio", "Start menu"), ShowStart, VirtualKey.M),
            Item(L.T("Salir", "Exit"), () => _ = Quit()));
        Menu(L.T("Programa", "Program"),
            Item(L.T("Probar o detener", "Run or stop"), ToggleRun, VirtualKey.F5, VirtualKeyModifiers.None),
            Item(L.T("Enviar a la placa", "Send to board"), Send, VirtualKey.U));
        Menu(L.T("Placa", "Board"),
            Item(L.T("Mis Picos…", "My Picos…"), () => _ = ShowPicos(), VirtualKey.P),
            new MenuFlyoutSeparator(),
            Item(L.T("Conectar", "Connect"), () => { if (!board.Busy) board.Connect(); }),
            Item(L.T("Desconectar", "Disconnect"), () => { if (board.Connected) board.Disconnect(true); }, VirtualKey.D),
            Item(L.T("Detener el programa", "Stop the program"), () => board.Order(0x10)),
            Item(L.T("Reiniciar el programa", "Restart the program"), () => board.Order(0x11)),
            Item(L.T("Reiniciar la placa", "Reboot the board"), () => board.Order(0x12)),
            Item(L.T("Actualizar MicroLoop", "Update MicroLoop"), () => { ShowConsole(); board.Update(); }),
            Item(L.T("Volver a la versión anterior", "Go back to the previous version"), () => { ShowConsole(); board.Rollback(); }));
        Menu(L.T("Ejemplos", "Examples"), examples.Select(e => (MenuFlyoutItemBase)Item(e.Name, () => _ = NewProgram(e.Code))).ToArray());
        Menu(L.T("Ayuda", "Help"), Item(L.T("Documentación", "Documentation"), Docs, VirtualKey.F1, VirtualKeyModifiers.None));
    }
    private void OnBoardMenu(object? sender, object e)
    {
        BoardMenu.Items.Clear();
        foreach (var id in board.Plugged)
        {
            var item = new ToggleMenuFlyoutItem { Text = Picos.NameOf(id), IsChecked = board.Connected && board.Current == id };
            item.Click += (_, _) => board.Choose(id);
            BoardMenu.Items.Add(item);
        }
        if (board.Plugged.Count > 0) BoardMenu.Items.Add(new MenuFlyoutSeparator());
        BoardMenu.Items.Add(Item(L.T("Mis Picos…", "My Picos…"), () => _ = ShowPicos()));
        BoardMenu.Items.Add(board.Connected
            ? Item(L.T("Desconectar", "Disconnect"), () => board.Disconnect(true))
            : Item(L.T("Conectar", "Connect"), () => board.Connect()));
    }
    private async void Docs() => await Launcher.LaunchUriAsync(new Uri("https://edu.cokistudios.com/mlide/docs.html#" + (L.Spanish ? "es" : "en")));

    // ---- Start menu / menú de inicio ----

    private void ShowStart()
    {
        BuildStartMenu();
        StartMenu.Visibility = Visibility.Visible;
        (StartItems.Children.OfType<Button>().FirstOrDefault())?.Focus(FocusState.Programmatic);
    }
    private void HideStart()
    {
        StartMenu.Visibility = Visibility.Collapsed;
        Editor.Focus(FocusState.Programmatic);
    }
    private void BuildStartMenu()
    {
        string[] titles = {
            L.T("Programa nuevo", "New program"), L.T("Abrir un archivo…", "Open a file…"),
            L.T("Empezar con un ejemplo", "Start from an example"), L.T("Mis Picos", "My Picos"), L.T("Documentación", "Documentation") };
        if (StartItems.Children.Count == 0)
        {
            StartItems.Children.Add(new TextBlock { Text = "mLIDE", FontSize = 30, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 0, 0, 8) });
            for (int i = 0; i < titles.Length; i++)
            {
                int which = i + 1;
                var button = new Button { Content = $"{which}    {titles[i]}", HorizontalAlignment = HorizontalAlignment.Stretch, HorizontalContentAlignment = HorizontalAlignment.Left, Padding = new Thickness(12, 10, 12, 10) };
                if (which == 3)
                {
                    var flyout = new MenuFlyout();
                    foreach (var example in examples) flyout.Items.Add(Item(example.Name, async () => { HideStart(); await NewProgram(example.Code); }));
                    button.Flyout = flyout;
                }
                else button.Click += (_, _) => Pick(which);
                StartItems.Children.Add(button);
            }
            var close = new HyperlinkButton { Content = L.T("Cerrar", "Close"), HorizontalAlignment = HorizontalAlignment.Right };
            close.Click += (_, _) => HideStart();
            StartItems.Children.Add(close);
            StartItems.Children.Add(new TextBlock { Opacity = 0.7, TextWrapping = TextWrapping.Wrap });
        }
        ((TextBlock)StartItems.Children[^1]).Text = board.Plugged.Count == 0
            ? L.T("Ninguna Pico conectada.", "No Pico plugged in.")
            : L.T("Conectadas: ", "Plugged in: ") + string.Join(", ", board.Plugged.Select(Picos.NameOf));
    }
    private async void Pick(int which)
    {
        HideStart();
        if (which == 1) await NewProgram("");
        if (which == 2) await Open();
        if (which == 4) await ShowPicos();
        if (which == 5) Docs();
    }
    private void OnStartKey(object sender, KeyRoutedEventArgs e)
    {
        int which = e.Key is >= VirtualKey.Number1 and <= VirtualKey.Number5 ? e.Key - VirtualKey.Number0
            : e.Key is >= VirtualKey.NumberPad1 and <= VirtualKey.NumberPad5 ? e.Key - VirtualKey.NumberPad0 : 0;
        if (e.Key == VirtualKey.Escape) HideStart();
        else if (which == 3 && StartItems.Children[3] is Button b) b.Flyout.ShowAt(b);
        else if (which > 0) Pick(which);
        else return;
        e.Handled = true;
    }
    private void OnStartMenu(object sender, RoutedEventArgs e) => ShowStart();

    // ---- My Picos / mis Picos ----

    private async Task<ContentDialogResult> Show(ContentDialog dialog)
    {
        if (dialogOpen) return ContentDialogResult.None;
        dialogOpen = true;
        dialog.XamlRoot = Root.XamlRoot;
        try { return await dialog.ShowAsync(); }
        finally { dialogOpen = false; }
    }
    private async Task ShowPicos()
    {
        board.Look();
        var rows = new StackPanel { Spacing = 12, MinWidth = 440 };
        var dialog = new ContentDialog
        {
            Title = L.T("Mis Picos", "My Picos"),
            CloseButtonText = L.T("Cerrar", "Close"),
            Content = new ScrollViewer { Content = rows },
        };
        void Fill()
        {
            rows.Children.Clear();
            rows.Children.Add(new TextBlock
            {
                Text = L.T("Ponle nombre a cada Pico y di de quién es: una persona, un aula o una mesa. Conéctala para que aparezca.",
                           "Name each Pico and say whose it is: a person, a classroom or a table. Plug it in to see it here."),
                TextWrapping = TextWrapping.Wrap, Opacity = 0.7,
            });
            var ids = Picos.All.OrderBy(p => p.Group).ThenBy(p => p.Name).Select(p => p.Id).ToList();
            ids.AddRange(board.Plugged.Where(id => !ids.Contains(id)));
            if (ids.Count == 0) rows.Children.Add(new TextBlock { Text = L.T("No hay ninguna Pico todavía.", "No Picos yet.") });
            foreach (var id in ids)
            {
                bool here = board.Plugged.Contains(id);
                var name = new TextBox { Text = Picos.Find(id)?.Name ?? "", PlaceholderText = Picos.NameOf(id), Width = 190 };
                var group = new TextBox { Text = Picos.Find(id)?.Group ?? "", PlaceholderText = L.T("Persona o aula", "Person or classroom"), Width = 190 };
                name.TextChanged += (_, _) => { Picos.Get(id).Name = name.Text; Picos.Save(); Buttons(); };
                group.TextChanged += (_, _) => { Picos.Get(id).Group = group.Text; Picos.Save(); };
                var use = new Button { Content = L.T("Usar", "Use"), IsEnabled = here };
                use.Click += (_, _) => { board.Choose(id); dialog.Hide(); };
                var blink = new Button { Content = L.T("Parpadear", "Blink"), IsEnabled = here && !board.Busy };
                blink.Click += (_, _) => board.Identify(id);
                var forget = new Button { Content = L.T("Olvidar", "Forget"), IsEnabled = Picos.Find(id) != null };
                forget.Click += (_, _) => { Picos.All.RemoveAll(p => p.Id == id); Picos.Save(); Buttons(); Fill(); };
                var top = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
                top.Children.Add(name);
                top.Children.Add(group);
                var bottom = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
                bottom.Children.Add(use);
                bottom.Children.Add(blink);
                bottom.Children.Add(forget);
                bottom.Children.Add(new TextBlock { Text = (here ? L.T("Conectada · ", "Plugged in · ") : "") + id, Opacity = 0.6, VerticalAlignment = VerticalAlignment.Center });
                var row = new StackPanel { Spacing = 6 };
                row.Children.Add(top);
                row.Children.Add(bottom);
                rows.Children.Add(row);
            }
        }
        Fill();
        await Show(dialog);
    }

    // ---- Files / archivos ----

    private void Init(object picker) => WinRT.Interop.InitializeWithWindow.Initialize(picker, WinRT.Interop.WindowNative.GetWindowHandle(this));

    private async Task<bool> Save(bool ask)
    {
        var path = file;
        if (ask || path == null)
        {
            var picker = new FileSavePicker { SuggestedFileName = L.T("programa", "program") };
            picker.FileTypeChoices.Add("MicroLoop", new List<string> { ".mloop" });
            Init(picker);
            var chosen = await picker.PickSaveFileAsync();
            if (chosen == null) return false;
            path = chosen.Path;
        }
        try { File.WriteAllText(path, program); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Say(L.T("No se pudo guardar el archivo.", "Could not save the file."));
            return false;
        }
        file = path;
        saved = program;
        Title_();
        return true;
    }
    // Asks before losing changes / pregunta antes de perder cambios
    private async Task<bool> MayDiscard()
    {
        if (program == saved) return true;
        var answer = await Show(new ContentDialog
        {
            Title = L.T("¿Guardar los cambios?", "Save the changes?"),
            PrimaryButtonText = L.T("Guardar", "Save"),
            SecondaryButtonText = L.T("No guardar", "Do not save"),
            CloseButtonText = L.T("Cancelar", "Cancel"),
        });
        return answer == ContentDialogResult.Secondary || (answer == ContentDialogResult.Primary && await Save(false));
    }
    private async Task NewProgram(string code)
    {
        if (!await MayDiscard()) return;
        file = null;
        SetProgram(code);
    }
    private async Task Open()
    {
        if (!await MayDiscard()) return;
        var picker = new FileOpenPicker();
        picker.FileTypeFilter.Add(".mloop");
        picker.FileTypeFilter.Add(".txt");
        Init(picker);
        var chosen = await picker.PickSingleFileAsync();
        if (chosen != null) await Load(chosen.Path);
    }
    private async Task Load(string path)
    {
        try
        {
            if (new FileInfo(path).Length > 100_000) return;
            var text = (await File.ReadAllTextAsync(path)).Replace("\r\n", "\n");
            file = path;
            SetProgram(text);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Say(L.T("No se pudo abrir el archivo.", "Could not open the file."));
        }
    }
    private async Task Quit()
    {
        if (!await MayDiscard()) return;
        closing = true;
        Core.sim_stop();
        if (!board.Busy) board.Disconnect(false);
        Close();
    }
    private void OnClosing(AppWindow sender, AppWindowClosingEventArgs args)
    {
        if (closing) return;
        args.Cancel = true;
        _ = Quit();
    }

    // ---- Editor ----

    private string EditorText()
    {
        Editor.Document.GetText(TextGetOptions.None, out var text);
        if (text.EndsWith('\r')) text = text[..^1]; // the paragraph mark rich edit adds
        return text.Replace('\r', '\n').Replace('\v', '\n');
    }
    private void SetProgram(string code)
    {
        program = saved = code;
        errorLine = 0;
        Editor.Document.SetText(TextSetOptions.None, code.Replace("\n", "\r"));
        Editor.Document.ClearUndoRedoHistory();
        Highlight();
        Title_();
    }
    private void OnTextChanged(object sender, RoutedEventArgs e)
    {
        var text = EditorText();
        if (text == program) return; // only the colors changed
        program = text;
        errorLine = 0;
        Title_();
        recolor.Stop();
        recolor.Start();
    }

    private static readonly (Regex rule, int color)[] Rules =
    {
        (new Regex(@"\b(0x[0-9a-fA-F_]+|0b[01_]+|\d[\d_]*(\.\d+)?)\b"), 0),
        (new Regex(@"[A-Za-z_][\w.]*(?=[ \t]*\()"), 1),
        (new Regex(@"\b(let|mut|val|var|fn|if|else|loop|repeat|while|for|in|step|return|break|continue|try|catch|throw|pio|and|or|not|true|false|nil|match)\b"), 2),
        (new Regex("\"(\\\\.|[^\"\\\\\\n])*\"?|'(\\\\.|[^'\\\\\\n])*'?"), 3),
        (new Regex(@"(//|#)[^\n]*"), 4),
    };

    private void Highlight()
    {
        bool dark = Root.ActualTheme == ElementTheme.Dark;
        Color Rgb(byte r, byte g, byte b) => Color.FromArgb(255, r, g, b);
        Color[] colors = dark
            ? new[] { Rgb(251, 191, 36), Rgb(125, 211, 252), Rgb(196, 181, 253), Rgb(110, 231, 183), Rgb(123, 138, 160) }
            : new[] { Rgb(162, 75, 0), Rgb(3, 105, 161), Rgb(109, 40, 217), Rgb(4, 120, 87), Rgb(100, 116, 139) };
        var text = EditorText();
        var document = Editor.Document;
        document.BatchDisplayUpdates();
        var all = document.GetRange(0, text.Length);
        all.CharacterFormat.ForegroundColor = dark ? Colors.White : Colors.Black;
        all.CharacterFormat.BackgroundColor = Colors.Transparent;
        foreach (var (rule, color) in Rules)
            foreach (Match m in rule.Matches(text))
                document.GetRange(m.Index, m.Index + m.Length).CharacterFormat.ForegroundColor = colors[color];
        if (errorLine > 0)
        {
            var lines = text.Split('\n');
            if (errorLine <= lines.Length)
            {
                int from = lines.Take(errorLine - 1).Sum(l => l.Length + 1);
                document.GetRange(from, from + lines[errorLine - 1].Length).CharacterFormat.BackgroundColor =
                    dark ? Rgb(96, 32, 32) : Rgb(254, 202, 202);
            }
        }
        document.ApplyDisplayUpdates();
    }

    private static bool Down(VirtualKey key) => InputKeyboardSource.GetKeyStateForCurrentThread(key).HasFlag(CoreVirtualKeyStates.Down);

    // Tab writes four spaces, Enter keeps the indentation, Ctrl+Z skips the coloring steps
    private void OnEditorKey(object sender, KeyRoutedEventArgs e)
    {
        var selection = Editor.Document.Selection;
        void Type(string text)
        {
            selection.SetText(TextSetOptions.None, text);
            selection.Collapse(false);
            e.Handled = true;
        }
        if (Down(VirtualKey.Control))
        {
            if (e.Key != VirtualKey.Z) return;
            var before = EditorText();
            while (Editor.Document.CanUndo() && EditorText() == before) Editor.Document.Undo();
            e.Handled = true;
        }
        else if (e.Key == VirtualKey.Tab && !Down(VirtualKey.Shift)) Type("    ");
        else if (e.Key == VirtualKey.Enter)
        {
            var text = EditorText();
            var line = text[..Math.Min(selection.StartPosition, text.Length)].Split('\n')[^1];
            var indent = new string(' ', line.TakeWhile(c => c == ' ').Count());
            if (line.TrimEnd().EndsWith('{')) indent += "    ";
            Type("\r" + indent);
        }
    }

    // ---- Simulator, console, pins / simulador, consola, pines ----

    private void Print(string text)
    {
        console.Append(text);
        if (console.Length > 20000) console.Remove(0, console.Length - 15000);
        ConsoleText.Text = console.ToString();
        ConsoleScroll.UpdateLayout();
        ConsoleScroll.ChangeView(null, ConsoleScroll.ScrollableHeight, null, true);
    }
    private void Say(string line) => Print((console.Length > 0 && console[^1] != '\n' ? "\n" : "") + line + "\n");
    private void OnClear(object sender, RoutedEventArgs e)
    {
        console.Clear();
        ConsoleText.Text = "";
    }
    private void ShowConsole() => Side.SelectedItem = ConsoleTab;
    private void OnSide(SelectorBar sender, SelectorBarSelectionChangedEventArgs args)
    {
        bool pins = sender.SelectedItem == PinsTab;
        if (PinsScroll == null) return;
        PinsScroll.Visibility = pins ? Visibility.Visible : Visibility.Collapsed;
        ConsoleScroll.Visibility = CommandRow.Visibility = pins ? Visibility.Collapsed : Visibility.Visible;
    }

    private bool Ready()
    {
        if (string.IsNullOrWhiteSpace(program)) Say(L.T("El programa está vacío.", "The program is empty."));
        else if (Encoding.UTF8.GetByteCount(program) > 16 * 1024) Say(L.T("El programa pasa de 16 KB.", "The program is over 16 KB."));
        else return true;
        return false;
    }
    private void ToggleRun()
    {
        if (running) { Core.sim_stop(); return; }
        if (!Ready()) return;
        OnClear(this, new RoutedEventArgs());
        errorLine = 0;
        Highlight();
        Side.SelectedItem = PinsTab;
        Core.sim_start(Core.CString(program));
        running = true;
        Buttons();
    }
    private void OnRun(object sender, RoutedEventArgs e) => ToggleRun();
    private void Send()
    {
        if (board.Busy || !Ready()) return;
        ShowConsole();
        board.Send(program);
    }
    private void OnSend(object sender, RoutedEventArgs e) => Send();
    private void OnCommandKey(object sender, KeyRoutedEventArgs e)
    {
        if (e.Key != VirtualKey.Enter || CommandLine.Text.Length == 0) return;
        board.Ask(CommandLine.Text);
        CommandLine.Text = "";
        e.Handled = true;
    }

    private void Tick()
    {
        var buffer = new byte[4096];
        int n = Core.sim_take_output(buffer, buffer.Length);
        if (n > 0)
        {
            // Lines that start with \1 are bus notes of the simulator
            var text = Encoding.UTF8.GetString(buffer, 0, n);
            if (text.Contains('\u0001')) text = string.Join('\n', text.Split('\n').Where(l => !l.StartsWith('\u0001')));
            if (text.Length > 0) Print(text);
        }
        board.Tick();
        if (running)
        {
            var level = new int[30];
            var mode = new int[30];
            Core.sim_pins(level, mode);
            var on = new SolidColorBrush(Color.FromArgb(255, 255, 213, 74));
            var off = new SolidColorBrush(Color.FromArgb(255, 12, 61, 36));
            for (int i = 0; i < 30; i++)
                if (lamps[i] is { } lamp) lamp.Fill = level[i] > 0 ? on : off;
        }
        var message = new byte[200];
        if (Core.sim_take_end(out int error, out int line, message, message.Length))
        {
            running = false;
            Buttons();
            var parts = Core.Text(message).Split(" / ");
            if (error == 0) Say(L.T("Terminó.", "Finished."));
            else if (error == 7) Say(L.T("Detenido.", "Stopped."));
            else
            {
                var what = L.Spanish ? parts[^1] : parts[0];
                errorLine = line;
                Highlight();
                ShowConsole();
                Say(L.T($"Línea {line}: {what}", $"Line {line}: {what}"));
            }
        }
        if (++ticks % 30 == 1) board.Look();
    }

    private void BuildPins()
    {
        string[] left = { "GP0", "GP1", "GND", "GP2", "GP3", "GP4", "GP5", "GND", "GP6", "GP7", "GP8", "GP9", "GND", "GP10", "GP11", "GP12", "GP13", "GND", "GP14", "GP15" };
        string[] right = { "VBUS", "VSYS", "GND", "3V3_EN", "3V3", "VREF", "GP28", "GND", "GP27", "GP26", "RUN", "GP22", "GND", "GP21", "GP20", "GP19", "GP18", "GND", "GP17", "GP16" };
        PinsPanel.Children.Add(new TextBlock
        {
            Text = L.T("Al probar, mantén presionado un pin para conectarlo a GND, como un botón.", "While running, hold a pin to connect it to GND, like a button."),
            TextWrapping = TextWrapping.Wrap, Opacity = 0.7,
        });
        var white = new SolidColorBrush(Colors.White);
        var grid = new Grid { RowSpacing = 2 };
        grid.ColumnDefinitions.Add(new ColumnDefinition());
        grid.ColumnDefinitions.Add(new ColumnDefinition());
        for (int i = 0; i <= 20; i++) grid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(20) });

        void Leg(string name, int pin, int row, int column)
        {
            var lamp = new Ellipse { Width = 12, Height = 12, Fill = new SolidColorBrush(Color.FromArgb(255, 12, 61, 36)) };
            var label = new TextBlock { Text = name, Foreground = white, FontSize = 11, FontFamily = new FontFamily("Cascadia Mono, Consolas"), Opacity = pin < 0 ? 0.5 : 1 };
            var panel = new StackPanel
            {
                Orientation = Orientation.Horizontal, Spacing = 6, Background = new SolidColorBrush(Colors.Transparent),
                HorizontalAlignment = column == 0 ? HorizontalAlignment.Left : HorizontalAlignment.Right,
            };
            panel.Children.Add(column == 0 ? lamp : label);
            panel.Children.Add(column == 0 ? label : lamp);
            if (pin >= 0)
            {
                lamps[pin] = lamp;
                if (pin != 25) // holding it connects the pin to GND
                {
                    panel.PointerPressed += (_, e) => { panel.CapturePointer(e.Pointer); Core.sim_set_pin(pin, 0); };
                    panel.PointerReleased += (_, _) => { panel.ReleasePointerCaptures(); Core.sim_set_pin(pin, 2); };
                    panel.PointerCaptureLost += (_, _) => Core.sim_set_pin(pin, 2);
                }
            }
            Grid.SetRow(panel, row);
            Grid.SetColumn(panel, column);
            grid.Children.Add(panel);
        }
        int Number(string name) => name.StartsWith("GP") ? int.Parse(name[2..]) : -1;
        Leg("LED", 25, 0, 0);
        for (int i = 0; i < 20; i++)
        {
            Leg(left[i], Number(left[i]), i + 1, 0);
            Leg(right[i], Number(right[i]), i + 1, 1);
        }
        PinsPanel.Children.Add(new Border { Child = grid, Padding = new Thickness(10), CornerRadius = new CornerRadius(10), Background = new SolidColorBrush(Color.FromArgb(255, 20, 96, 58)) });
        for (int channel = 0; channel < 3; channel++)
        {
            int ch = channel;
            var slider = new Slider { Header = "GP" + (26 + ch), Minimum = 0, Maximum = 4095, Value = 2048 };
            slider.ValueChanged += (_, e) => Core.sim_set_adc(ch, (int)e.NewValue);
            PinsPanel.Children.Add(slider);
        }
    }
}
