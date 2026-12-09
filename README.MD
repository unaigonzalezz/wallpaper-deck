<h1 align="center">
  <br>
  <a><img src="./com.unai-gonzalez.wallpaper-deck.sdPlugin/imgs/wallpaper-deck-logo.png" alt="Wallpaper Deck Logo" height="200px"></a>
</h1>

<h3 align="center">Switch Wallpaper Engine wallpapers directly from your Stream Deck.</h3>

<p align="center">
  <a href="#key-features">Key Features</a> •
  <a href="#actions">Actions</a> •
  <a href="#setup">Setup</a> •
  <a href="#requirements">Requirements</a> •
  <a href="#download">Download</a> •
  <a href="#support">Support</a> •
  <a href="#license">License</a>
</p>

<h1 align="center">
  <img src="./com.unai-gonzalez.wallpaper-deck.sdPlugin/imgs/previews/1.png" alt="KOReadeck Banner">
</h1>

[![Get it on Marketplace](./com.unai-gonzalez.wallpaper-deck.sdPlugin/imgs/previews/marketplace.png "Get KOReadeck on Marketplace")](https://marketplace.elgato.com/product/wallpaper-deck-103d0c18-cddf-44b6-a324-e0f0c3307351)

**Wallpaper Deck** is a Stream Deck plugin that lets you switch [Wallpaper Engine](https://www.wallpaperengine.io/) wallpapers, playlists, and random picks instantly with a single button press, no alt-tabbing, no digging through menus. Every key shows a live preview of what it activates, turning your Stream Deck into a visual wallpaper gallery, and a built in search with favorites keeps your go to wallpapers one click away. Target a specific monitor or clone the wallpaper across all of them, right from the same button. On top of that, Wallpaper Deck works as a remote control for Wallpaper Engine (play, pause, mute, stop, previous and next) and can show what is on your desktop right now, including your wallpaper split across several keys.

---

## Key Features

- **Instant wallpaper switching**, press a key, change your wallpaper.
- **Wallpaper preview on the button**, the key image shows the actual preview thumbnail of the wallpaper assigned to it.
- **Animated previews**, GIF wallpapers animate directly on the Stream Deck key. Can be toggled off per action.
- **Random wallpaper**, pick a random wallpaper from your entire collection with a single press. The property inspector shows the last picked wallpaper's preview.
- **Playlist support**, load and activate a Wallpaper Engine playlist from a single key, with a combined preview of every wallpaper in it.
- **Search and favorites**, filter the wallpaper list by title and mark your favorites so they always show up first. Favorites are stored locally by the plugin and are independent from the ones you mark inside Wallpaper Engine, since those depend on Steam.
- **Playback controls**, play / pause, mute / unmute, stop and show / hide desktop icons, with keys that reflect the current state.
- **Previous and next in playlists**, go back to the previous wallpaper or skip to the next one without stopping the active playlist, something Wallpaper Engine has no shortcut for.
- **Now playing keys**, show the wallpaper currently on a monitor and the position of the active playlist (`3 / 12`). They update by themselves whenever the wallpaper changes.
- **Wallpaper mosaic**, place several keys together and they show your desktop wallpaper as one big picture, animated when possible.
- **Long press**, hold a wallpaper key to open its Steam Workshop page or to apply it to every monitor.
- **Customizable overlays**, choose whether wallpaper keys show the Wallpaper Deck logo or a small icon, the monitor badge, both or nothing.
- **Multi-monitor support**, target the default monitor, a specific screen, or clone the wallpaper to every detected monitor, per action.
- **Auto-detects your installation**, finds Wallpaper Engine and your Steam Workshop folder automatically via the Windows registry. No manual path configuration needed in most cases.
- **Works on Windows 10 and 11.**

---

## Actions

### Change Wallpaper

> _One press. One wallpaper._

Assigns a Wallpaper Engine wallpaper to a Stream Deck key. Pressing the key instantly activates that wallpaper on your desktop. The key displays the wallpaper's preview thumbnail so you always know what each button does at a glance.

Supports animated GIF previews on the key, toggle the **Animate** setting to disable it if you prefer a static thumbnail.

The wallpaper dropdown includes a search field to filter by title, and a favorite toggle next to it. Favorites are shown first in the list and are stored locally by the plugin, independent from Steam.

**Long press**, holding the key for half a second can do something else, picked in the **Long press** setting:

- **Open in Steam Workshop** (default), opens the wallpaper's Workshop page in Steam. Only for wallpapers downloaded from the Workshop.
- **Apply to all monitors**, applies the wallpaper on every monitor, whatever the key's monitor setting is.
- **Nothing**, no long press, the wallpaper is applied as soon as the key is pressed.

With a long press set, a short press applies the wallpaper when the key is released.

---

### Load Playlist

> _One press. Full playlist._

Loads and activates a Wallpaper Engine playlist from a single key. The key shows a combined preview of the wallpapers in the playlist, and the playlist order is displayed as a read only reference in the property inspector.

Playlists themselves (which wallpapers they contain, their order, and the switch timing) are managed inside Wallpaper Engine, under Wallpaper, Playlists.

---

### Random Wallpaper

> _One press. Random wallpaper._

Picks a random wallpaper from your Steam Workshop collection and activates it immediately. Each time you press the key a different wallpaper is selected.

---

### Playback Controls

> _Your Wallpaper Engine remote._

- **Play / Pause**, pauses or resumes every wallpaper.
- **Mute / Unmute**, mutes or unmutes every wallpaper.
- **Show / Hide desktop icons**, toggles the icons on your desktop.
- **Stop wallpaper**, stops every wallpaper (press Play to resume), or closes the wallpaper on a single monitor.

The toggle keys switch their icon to show the current state. Wallpaper Engine doesn't report its state to plugins, so if you change it from the Wallpaper Engine app the key can get out of sync, one press fixes it.

---

### Previous / Next Wallpaper

> _Browse your playlist from the deck._

Moves through the active playlist without stopping it:

- With an **in order** playlist, they step to the previous or next item of the list.
- With a **shuffled** playlist, **Previous** goes back to the wallpaper shown before and **Next** redoes it, or picks the next one. The history starts when the plugin starts.

Both can target all monitors or a specific one.

---

### Current Wallpaper

> _What's on my desktop?_

Shows the preview of the wallpaper currently on a monitor, optionally with its title. The key updates by itself whenever the wallpaper changes, pressing it forces a refresh and holding it opens the wallpaper's Steam Workshop page.

The key shows the wallpaper's preview image, not the live wallpaper, so changes you make to the wallpaper itself (colors, properties, edits) won't show up on it.

---

### Playlist Position

> _Where am I in the playlist?_

Shows which position of the active playlist is playing on a monitor, like `3 / 12`, optionally with the playlist name.

---

### Wallpaper Mosaic

> _Your desktop, on your deck._

Place this action on several keys and together they show your desktop wallpaper as one big picture, split by the position of each key. GIF previews animate across all of them. The **Key spacing** option skips the strip of picture hidden behind the gap between keys, so lines continue straight across them.

Like Current Wallpaper, it uses the wallpaper's preview image, not the live wallpaper.

---

#### Key overlays

Change Wallpaper, Load Playlist and Current Wallpaper share the same **Overlay display mode** setting, which controls what is drawn on top of the preview:

- **Logo** or **Icon**, the full Wallpaper Deck logo or a small icon in the bottom left corner.
- **Monitor**, a badge in the top right corner with the target monitor.
- Any combination of both, or **Nothing** for a clean preview.

---

#### Monitor selection

Change Wallpaper, Load Playlist and Random Wallpaper include a **Monitor** setting with three modes:

- **Default monitor**, activates the wallpaper using Wallpaper Engine's own default behavior.
- **Specific monitor**, opens the wallpaper only on the screen you pick from the detected monitor list.
- **Clone to all monitors**, opens the same wallpaper independently on every detected screen.

> **Note:** "Specific monitor" and "Clone to all monitors" both require Wallpaper Engine's display mode to be set to **Wallpaper per monitor** (in the Wallpaper Engine app: monitor icon, Choose Monitor, Wallpaper per monitor). If it is set to "Stretch single wallpaper" or "Clone single wallpaper" instead, the key will show an error and the wallpaper won't change. This setting has to be switched manually inside Wallpaper Engine, there is no command-line way for the plugin to do it for you.

---

## Requirements

- **Stream Deck** 7.1 or later
- **Windows** 10 or 11
- **Wallpaper Engine** installed via Steam

---

## Download

Get the latest release from the [Stream Deck Marketplace](https://marketplace.elgato.com) or the [GitHub Releases page](https://github.com/unaigonzalezz/wallpaper-deck/releases).

---

## Setup

1. **Install the plugin** from the Stream Deck Marketplace or from the Releases page.
2. **Drag an action** onto any key on your Stream Deck:
   - **Change Wallpaper**, select a specific wallpaper from the dropdown.
   - **Load Playlist**, select a Wallpaper Engine playlist from the dropdown.
   - **Random Wallpaper**, activates a random wallpaper from your collection on each press.
   - **Playback controls** and **Previous / Next**, work out of the box. Stop, Previous and Next can optionally target a single monitor.
   - **Current Wallpaper**, **Playlist Position** and **Wallpaper Mosaic**, pick the monitor to show.
3. **Press the key** to activate the wallpaper.

> **Note:** Wallpaper Deck auto-detects Wallpaper Engine and your Steam Workshop folder on first use. If detection fails, the Advanced section in the property inspector lets you set the paths manually.

---

## Support

If you would like to support development:

<a href="https://ko-fi.com/unaigonzalez" target="_blank">
  <img src="https://user-images.githubusercontent.com/7586345/125668092-55af2a45-aa7d-4795-93ed-de0a9a2828c5.png" width="160">
</a>

If you can't donate, leaving a ⭐ on the repo goes a long way, it genuinely makes my day.

---

## Future improvements

Feel free to suggest new features in the Discussions tab.

---

## Contributing

Pull requests are welcome. For major changes, open an issue first to discuss what you would like to improve.

---

## Thanks

- [Wallpaper Engine](https://www.wallpaperengine.io/) for the wallpaper platform that made this possible.
- [Google](https://google.com) for Material Icons.
- [Phosphor Icons](https://phosphoricons.com/) for the action icons.

---

## License

[MIT](https://choosealicense.com/licenses/mit/)

---
