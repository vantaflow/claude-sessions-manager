---
titre: Install Kalyxo Sessions
resume: Install the application on Mac or Windows, with Claude Code, and get past the first launch warning.
groupe: Getting started
ordre: 1
---
Kalyxo Sessions brings all your Claude Code sessions together in a single window. The application is free. You need a Claude account, with your own subscription.

Claude Code is the Anthropic program that makes Claude work on your files. Kalyxo is independent from Anthropic.

## On Windows

1. Open the [download page](https://github.com/vantaflow/kalyxo-sessions/releases/latest).
2. Download the `Kalyxo-Sessions-Setup-….exe` file.
3. Double-click it.
4. Windows shows “Windows protected your PC”. Click **More info**.
5. Click **Run anyway**.

The application installs by itself, without administrator rights.

## On Mac

1. Check your chip: Apple menu › **About This Mac**.
2. Open the [download page](https://github.com/vantaflow/kalyxo-sessions/releases/latest).
3. Apple chip (M1 or later): take the file that ends with `arm64.dmg`. Intel processor: `x64.dmg`.
4. Open the file and drag **Kalyxo Sessions** into **Applications**.
5. Open the application. macOS blocks it the first time: this is normal.
6. Open **System Settings › Privacy & Security**.
7. Scroll down to the message about Kalyxo Sessions, then click **Open Anyway**.

Why this warning? The application is not signed with Microsoft or Apple yet. Download it only from the page above.

## Install Claude Code

At first launch, the **Welcome to Kalyxo Sessions** window checks your computer.

1. If Claude Code is missing, click **Copy** next to the command shown.
2. Open **PowerShell** (Windows) or **Terminal** (Mac), paste the command and press Enter.
3. Wait until it finishes, then click **Check again** in Kalyxo.
4. If Claude Code is not signed in, click **Sign in to Claude**. Your browser opens: sign in and authorize.

The window also tells you if `git` is missing. Git keeps the history of a project's versions. It is optional, but useful to [follow changes](changements.md).

## If it does not work

- **Claude Code is still not found**: close and reopen the terminal, type `claude --version`, then click **Check again**.
- **The Mac still refuses to open the application**: start again from step 5. The **Open Anyway** button appears only after one try.

## Learn more

[Installation, in the full guide](guide-en.html#g1-installation)
