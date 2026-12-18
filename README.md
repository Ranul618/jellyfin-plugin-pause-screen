# Pause Screen for Jellyfin

![Pause Screen logo](images/logo.png)

Shows the title logo, year, runtime, rating, age rating and description when a movie or episode is paused.

## Install

Needs Jellyfin 12.

1. Dashboard > Plugins > Repositories > add:
   `https://raw.githubusercontent.com/Ranul618/jellyfin-plugin-pause-screen
/main/manifest.json`
2. Find **Pause Screen** in the plugin catalog and install it.
3. Restart Jellyfin, then refresh the web page with Ctrl+F5.

## Settings

- **For each user:** play something and press the **(i)** button in the player controls.
  Choices are saved in that browser.
- **Defaults for everyone:** Dashboard > Plugins > Pause Screen.

Options: on/off, delay (default 4 s), position (9 places), how it disappears
(fade, slide left/right/up/down, zoom, instant), speed, darkness,
hide player controls, and whether it comes back after you stop moving the mouse.

## Where it works

The web player (browsers, and apps that play through the web interface, such as the desktop app).
It does **not** work on Android TV, Roku, Swiftfin or other apps with their own native player.

## Build it yourself

`build.ps1` builds and installs into a native Windows Jellyfin (needs the .NET 10 SDK, run as administrator).

## Uninstall

Uninstall it from Dashboard > Plugins and restart Jellyfin.

## License

GPL-3.0. See [LICENSE](LICENSE).
