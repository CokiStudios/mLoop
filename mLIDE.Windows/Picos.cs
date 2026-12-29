using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace MLide;

// A Pico the person named. The id is the chip's, the same that cpu.id() gives.
public sealed class Pico
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Group { get; set; } = ""; // whose it is: a person, a classroom, a table
}

internal static class Picos
{
    private static readonly string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "mLIDE");
    private static string FilePath => Path.Combine(Folder, "picos.json");
    public static List<Pico> All { get; } = Load();

    private static List<Pico> Load()
    {
        try { return JsonSerializer.Deserialize<List<Pico>>(File.ReadAllText(FilePath)) ?? new(); }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { return new(); }
    }
    public static void Save()
    {
        try
        {
            Directory.CreateDirectory(Folder);
            File.WriteAllText(FilePath, JsonSerializer.Serialize(All));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }
    public static Pico? Find(string id) => All.FirstOrDefault(p => p.Id == id);
    public static Pico Get(string id)
    {
        var pico = Find(id);
        if (pico == null) All.Add(pico = new Pico { Id = id });
        return pico;
    }
    public static string NameOf(string id)
    {
        var pico = Find(id);
        return !string.IsNullOrWhiteSpace(pico?.Name) ? pico!.Name : "Pico " + (id.Length > 4 ? id[^4..] : id);
    }
}
