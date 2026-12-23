---
titre: Updates
resume: How Kalyxo updates itself, how to stay in control and what to do if it gets stuck.
groupe: Help
ordre: 1
---
Kalyxo updates itself, on Mac and on Windows. Your sessions and settings are kept.

## What happens

1. Kalyxo looks for a new version at launch, then every 30 minutes.
2. It downloads it in the background.
3. It installs it when you are not using it, and never while a session is working.
4. The application restarts and your sessions come back.

Quitting the application also installs the version that is ready.

## Install right away

A banner appears when a version is ready.

- Click **Restart to update** to install it now.
- Click **Later** to close the banner. The version will be installed the next time you open Kalyxo.

## Check your version

1. Open **Settings › About**. The number is at the top.
2. Click **Check for updates**.

## Stay in control

1. Open **Settings › General**.
2. Untick **Install the update and restart on its own** to avoid automatic restarts.
3. Untick **Automatic updates** to receive nothing at all.

The second choice is not recommended: you no longer receive security fixes.

If you have several computers, keep the same version everywhere.

## Install by hand

1. Download the latest version from the [download page](https://github.com/vantaflow/kalyxo-sessions/releases/latest).
2. Quit Kalyxo: right-click its icon near the clock, then **Quitter** (Quit). On Mac, it is in the menu bar.
3. Install the new version over the old one, like the [first time](installer.md).

## If it does not work

- **“Checking for updates…” never ends**: install the latest version by hand.
- **“The server is running an old version”**: click **Restart server**. This is the part of Kalyxo that runs your sessions. They come back afterwards.
- **“Update check failed”**: check your internet connection, then try again.
- **The Mac asks for your password**: the application was installed by another account. It will ask only once.

## Learn more

- [Updates, in the full guide](guide-en.html#g17-mises-a-jour)
- [Version history](https://github.com/vantaflow/kalyxo-sessions/blob/main/CHANGELOG.md)
