using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.PauseScreen;

/// <summary>Server-wide defaults. Each user can override them from the video player.</summary>
public class PluginConfiguration : BasePluginConfiguration
{
    public bool Enabled { get; set; } = true;

    public double DelaySeconds { get; set; } = 4;

    public string Position { get; set; } = "middle-left";

    public string Effect { get; set; } = "fade";

    public int EffectMilliseconds { get; set; } = 400;

    public int DimPercent { get; set; } = 65;

    public bool HideControls { get; set; } = true;

    public bool ReturnAfterInput { get; set; } = true;
}
