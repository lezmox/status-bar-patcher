# Status bar patcher

**Know if your AI usage will last until it resets.**

![Three usage bars, green, yellow and red, each with a white line showing the time left](images/cover.png)

Orca's usage bars tell you how much is left. They don't tell you if that is *enough*. This plugin adds a pace line to Orca's own bars, so one look answers it.

![The same two usage bars before and after the patch](images/compare.png)

<img width="1183" height="407" alt="image" src="https://github.com/user-attachments/assets/a5fcb83d-6abe-4d15-bf20-2d27cf2f7699" />

## What you get

- **A pace line** on every usage bar: the white line shows how much time is left before the reset.
- **Stripes** when you are using it too fast. The longer they are, the further ahead you are.
- **Solid yellow after the line** when you are under pace. That is your headroom.
- **Colour by pace:** green when you are on pace, yellow when you are using it too fast, red when you have less than half of what you need until the reset.
- **Orca's own bars**, in the status bar, the Usage popup and the details. No extra widget.

![How to read the bars: under pace, on pace, too fast and almost out](images/guide.png)

## Install

You need Orca on Windows, 1.4.300 or newer. Tested with Orca 1.4.324 and 1.4.326 to 1.4.329.

1. Run `orca plugin install lezmox/status-bar-patcher`, or find **Status bar patcher** in Orca's plugin directory.
2. Open **Status bar patcher** in the right sidebar and press **Patch**.
3. Press `Ctrl+Shift+R` when your agents are idle. This reloads Orca's window.

## Read this before you patch

This plugin is unofficial. Orca has no plugin API for its usage bars, so **Patch edits five to seven of Orca's installed interface files**. That is why it needs full access.

- **Nothing changes until you press Patch.**
- **Your originals are saved first**, in `.orca-status-bar-patcher` in your user folder. **Remove patch** puts them back exactly.
- **It refuses if your Orca version doesn't match** what it expects, and changes nothing.
- **Orca updates undo the patch.** Press Patch again afterwards. A new Orca version may need a new version of this plugin.
- **Remove the patch** before you uninstall the plugin, or before you report a bug to Orca.
- It makes no network requests and collects nothing.

### If Orca doesn't open

Run `Undo patch.cmd` from the plugin's folder, under `%APPDATA%\orca\plugins\lezmox.status-bar-patcher`. It needs Node.js 22.18 or newer. Reinstalling Orca also removes the patch.

## Good to know

- If Orca is set to show usage *used* instead of *left*, you get the line, colours and stripes, but no yellow headroom.
- The pictures use example numbers.

## Development

```sh
orca plugin types .
orca plugin test .
orca plugin validate .
```

`src/bar.js` is the bar, `src/patch.ts` puts it into Orca's files.

## Credits

The pace line is inspired by the usage meter in T3 Code. Not affiliated with Orca or T3 Code.

[MIT](LICENSE)
