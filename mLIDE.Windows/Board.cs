using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace MLide;

// The board over CS SeriaLink: send, orders, updates. Same steps as the Mac app.
internal sealed class Board
{
    private readonly Action<string> say;
    private readonly Action<string> print;
    private readonly Action changed;
    private readonly StringBuilder heard = new();
    private bool quiet; // hides the echo while sending or updating

    public bool Connected { get; private set; }
    public bool Busy { get; private set; }
    public string Current { get; private set; } = "";
    public string Version { get; private set; } = "";
    public List<string> Plugged { get; private set; } = new();

    public Board(Action<string> say, Action<string> print, Action changed)
    {
        this.say = say;
        this.print = print;
        this.changed = changed;
    }

    public void Look()
    {
        var buffer = new byte[2048];
        Core.board_list(buffer, buffer.Length);
        var found = Core.Text(buffer).Split('\n', StringSplitOptions.RemoveEmptyEntries).ToList();
        if (found.SequenceEqual(Plugged)) return;
        Plugged = found;
        changed();
    }

    // Called thirty times a second
    public void Tick()
    {
        var buffer = new byte[4096];
        int n = Core.board_take(buffer, buffer.Length);
        if (n > 0)
        {
            string text = Encoding.UTF8.GetString(buffer, 0, n).Replace("\r", "");
            heard.Append(text);
            if (heard.Length > 8000) heard.Remove(0, heard.Length - 4000);
            if (!quiet) print(text);
        }
        if (Connected && !Busy && !Core.board_connected())
        {
            Core.board_close();
            Connected = false;
            say(L.T("La placa se desconectó.", "The board was unplugged."));
            changed();
        }
    }

    public bool Connect()
    {
        if (Connected && Core.board_connected()) return true;
        Look();
        if (!Plugged.Contains(Current)) Current = Plugged.FirstOrDefault() ?? "";
        if (!Core.board_open(Core.CString(Current)))
        {
            say(L.T("No encuentro la placa. Conéctala y cierra mLIDE web, Bloques u otro programa que la use.",
                    "No board found. Plug it in and close mLIDE web, Blocks or any program using it."));
            return false;
        }
        Connected = true;
        var buffer = new byte[16];
        Version = Core.board_version(buffer, buffer.Length) ? Core.Text(buffer) : "";
        say(L.T($"{Picos.NameOf(Current)} conectada. MicroLoop {Version}.", $"{Picos.NameOf(Current)} connected. MicroLoop {Version}."));
        changed();
        return true;
    }

    public void Disconnect(bool announce)
    {
        if (Busy) return;
        Core.board_close();
        Connected = false;
        if (announce) say(L.T("Placa libre: ya puede leerla otro programa.", "The board is free: another program can read it now."));
        changed();
    }

    public void Choose(string id)
    {
        if (Busy) return;
        if (Connected) Disconnect(false);
        Current = id;
        Connect();
    }

    private static bool Write(byte[] data) => Core.board_write(data, data.Length);
    private static bool Write(string text) => Write(Encoding.UTF8.GetBytes(text));

    // Waits until the board says something that matches
    private async Task<string?> Wait(string pattern, double seconds)
    {
        var end = DateTime.UtcNow.AddSeconds(seconds);
        while (DateTime.UtcNow < end)
        {
            var found = Regex.Match(heard.ToString(), pattern);
            if (found.Success) return found.Value;
            await Task.Delay(20);
        }
        return null;
    }

    private async void Work(Func<Task> job)
    {
        if (Busy) return;
        Busy = true;
        changed();
        try { await job(); }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException or IOException)
        {
            say(L.T("No hay conexión con la nube.", "The cloud cannot be reached."));
        }
        finally
        {
            quiet = false;
            Busy = false;
            Connected = Core.board_connected();
            changed();
        }
    }

    public void Send(string code)
    {
        if (Busy || !Connect()) return;
        Work(async () =>
        {
            string deaf = L.T("La placa no respondió. Desconéctala y vuelve a conectarla.", "The board did not answer. Unplug it and plug it back in.");
            quiet = true;
            heard.Clear();
            Write("\u0003");
            if (await Wait("mloop> $", 1.5) == null)
            {
                Write("\u0003"); // it had just been plugged in
                if (await Wait("mloop> $", 2.5) == null) { say(deaf); return; }
            }
            heard.Clear();
            Write(":edit\n");
            if (await Wait(":edit\n", 1.5) == null) { say(deaf); return; }
            var bytes = Encoding.UTF8.GetBytes(code.EndsWith('\n') ? code : code + "\n");
            for (int at = 0; at < bytes.Length; at += 512) Write(bytes[at..Math.Min(at + 512, bytes.Length)]);
            Write(":end\n");
            var said = await Wait("Saved|Too long|Empty|Flash error", 10);
            if (said != "Saved") { say(said == null ? deaf : L.T($"La placa no lo guardó: {said}.", $"The board did not save it: {said}.")); return; }
            if (await Wait("mloop> $", 2) == null) { say(deaf); return; }
            say(L.T("Guardado en la placa.", "Saved on the board."));
            quiet = false;
            Write(":run\n");
        });
    }

    public void Ask(string line)
    {
        if (!Busy && Connect()) Write(line + "\n");
    }

    public void Order(byte order)
    {
        if (Busy || !Connect()) return;
        if (!Core.board_order(order)) say(L.T("Esta placa no acepta esa orden.", "This board does not take that order."));
    }

    // Blinks its light to know which one it is; the saved program starts again
    public void Identify(string id)
    {
        Choose(id);
        if (!Connected) return;
        Work(async () =>
        {
            quiet = true;
            Write("\u0003");
            await Task.Delay(300);
            Write("repeat 8 { led(HIGH)\n sleep(150)\n led(LOW)\n sleep(150) }\n");
            await Task.Delay(2900);
            Core.board_order(0x11);
        });
    }

    private async Task ComeBack()
    {
        await Task.Delay(4000);
        Core.board_close();
        Connected = false;
        for (int i = 0; i < 50 && !Core.board_open(Core.CString(Current)); i++) await Task.Delay(200);
        if (Core.board_connected()) Connect();
        else say(L.T("Desconecta y vuelve a conectar la placa.", "Unplug the board and plug it back in."));
    }

    public void Rollback()
    {
        if (Busy || !Connect()) return;
        Work(async () =>
        {
            quiet = true;
            heard.Clear();
            if (!Core.board_order(0x16) || await Wait("SLU (done|error \\w+)\n", 20) != "SLU done\n")
            {
                say(L.T("No hay una versión anterior guardada.", "There is no previous version saved."));
                return;
            }
            await ComeBack();
        });
    }

    public void Update()
    {
        if (Busy || !Connect()) return;
        Work(async () =>
        {
            string failed = L.T("No se pudo actualizar. La placa sigue como estaba.", "The update failed. The board is as it was.");
            using var http = new HttpClient { BaseAddress = new Uri("https://edu.cokistudios.com/blocks/"), Timeout = TimeSpan.FromSeconds(30) };
            using var cloud = JsonDocument.Parse(await http.GetStringAsync("mloop.json"));
            if (!System.Version.TryParse(cloud.RootElement.GetProperty("version").GetString(), out var theirs) ||
                !System.Version.TryParse(Version, out var mine)) { say(failed); return; }
            if (theirs <= mine) { say(L.T($"La placa ya tiene la última versión ({Version}).", $"The board already has the latest version ({Version}).")); return; }
            if (mine < new System.Version(0, 5)) { say(L.T("Instala mloop.uf2 con BOOTSEL: esta versión no se actualiza sola.", "Install mloop.uf2 with BOOTSEL: this version cannot update itself.")); return; }
            var bin = cloud.RootElement.GetProperty("bin");
            var image = await http.GetByteArrayAsync(bin.GetProperty("file").GetString());
            if (image.Length != bin.GetProperty("size").GetInt32() ||
                Convert.ToHexString(SHA256.HashData(image)).ToLowerInvariant() != bin.GetProperty("sha256").GetString()) { say(failed); return; }

            const string answer = "SLU (ready|next|done|error \\w+)\n";
            quiet = true;
            heard.Clear();
            if (!Core.board_order(0x15) || await Wait(answer, 10) != "SLU ready\n") { say(failed); return; }
            var header = BitConverter.GetBytes((uint)image.Length).Concat(BitConverter.GetBytes(Crc32(image))).ToArray();
            heard.Clear();
            if (!Write(header) || await Wait(answer, 10) != "SLU next\n") { say(failed); return; }
            int shown = 0;
            for (int at = 0; at < image.Length; at += 4096)
            {
                int end = Math.Min(at + 4096, image.Length);
                heard.Clear();
                if (!Write(image[at..end]) || await Wait("SLU next\n", 10) == null) { say(failed); return; }
                int percent = end * 100 / image.Length;
                if (percent >= shown + 20 || end == image.Length) say(L.T($"Actualizando: {shown = percent} %", $"Updating: {shown = percent} %"));
            }
            if (await Wait("SLU done\n", 10) == null) { say(failed); return; }
            await ComeBack();
        });
    }

    private static uint Crc32(byte[] data)
    {
        uint crc = 0xffffffff;
        foreach (byte b in data)
        {
            crc ^= b;
            for (int k = 0; k < 8; k++) crc = (crc >> 1) ^ (0xedb88320 & (uint)-(int)(crc & 1));
        }
        return ~crc;
    }
}

// Spanish or English, after the language of Windows
internal static class L
{
    public static readonly bool Spanish = System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "es";
    public static string T(string es, string en) => Spanish ? es : en;
}
