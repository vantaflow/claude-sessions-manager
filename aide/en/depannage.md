---
titre: Troubleshooting
resume: Quickly find the solution to a problem, sorted by topic.
groupe: Help
ordre: 2
---
Look for your problem in the tables. Text in quotation marks is a message shown by Kalyxo. Some messages exist only in French: the translation follows.

## Installation and launch

| Problem | Solution |
|---|---|
| Windows: “Windows protected your PC” | Click **More info**, then **Run anyway** |
| Mac: the application does not open | **System Settings › Privacy & Security › Open Anyway** |
| Mac: the application is said to be “damaged” | In Terminal, paste `xattr -cr "/Applications/Kalyxo Sessions.app"`, then open it again |
| “Claude Code est introuvable sur cette machine” (Claude Code not found on this machine) | Copy the command shown into PowerShell or Terminal, then click **Restart** |
| “Local server unreachable” | Wait a few seconds: Kalyxo restarts by itself |
| “Le serveur local ne démarre pas” (the local server does not start) | Restart the computer. If it continues, write to us |
| Black or frozen window | Wait, or reload: F5 on Windows, ⌘+R on Mac |

## Sessions

| Problem | Solution |
|---|---|
| A session is no longer in the list | Click the filter that is on, above the list, to show everything |
| I closed a session by mistake | Click **History**, then the conversation |
| “Dossier de travail introuvable” (working folder not found) | Put the folder back in its place, then click **Restart** |
| “asleep” | Click the session: it wakes up |
| “open on…” | It is running on another computer. Pause it there first |
| The session is slow | The conversation is very long. Type `/compact`, or open a new session |
| “fichier trop gros (30 Mo max)” (file too large, 30 MB max) | Make the file smaller, or put it in the project folder |
| “… modifient le même fichier” (… are changing the same file) | Two sessions get in each other's way. Pause one, or use a [worktree](changements.md) |

## Claude

| Problem | Solution |
|---|---|
| The 🔑 banner appears, or “Please run /login” | Click **Renew** and sign in. Without a banner, search for “Renew” with Ctrl+K (⌘+K on Mac) |
| The queue no longer moves | Your 5-hour limit is close. Everything starts again when it resets |
| Claude remembers nothing | Check that **AI memory** is ticked in **Settings › Memory** |
| Claude does not see a token from the vault | Open the **Vault**, then **Load into open sessions** |

## Changes in files

| Problem | Solution |
|---|---|
| “is not a git repository” | Ask Claude to initialize git in this folder |
| git is not found | Ask Claude to help you install git, then restart Kalyxo |
| No **Go back before** button | Update git: you need version 2.40 or later |
| “Claude travaille dans cette session” (Claude is working in this session) | Wait until it has finished answering, then try again |
| “conflit de fusion” (merge conflict) | Nothing was changed. Ask Claude to solve the conflict |

## Sync

| Problem | Solution |
|---|---|
| “code de synchro refusé par le serveur” (sync code refused by the server) | Copy the new code from another computer: **Settings › Sync** |
| “This is an access code (16 characters)” | Paste it into **Access code**, then click **Create a code** |
| “machine to approve” | On a computer already linked: **Settings › Security › Approve** |
| “machine limit reached” | Remove an old computer in **Settings › Security**, or change your plan |
| “accès terminé” (access ended) | The subscription is over. Your data stays on your computers |
| “espace de synchro plein” (sync space full) | Untick **Conversations** to stop sending them, or write to us |
| “This computer's clock…” | Set the computer to the right time |
| A file in Kalyxo Drive does not arrive | It is over 30 MB, or it is open in another program |
| “files of the shared folder vanished” | In **Settings › Sync**, click **Bring them back** |

## Passwords

| Problem | Solution |
|---|---|
| Forgotten session password | It cannot be recovered. You can still read the conversation outside Kalyxo: in a terminal, type `claude --resume` |
| Forgotten master password | It cannot be recovered either. Write to us before you uninstall anything |
| “Trop d'essais” (too many attempts) | Wait for the number of seconds shown |
| Lost sync code | Read it on a computer that is still linked. Otherwise, nobody can find it |

## Notifications

| Problem | Solution |
|---|---|
| Nothing appears | **Settings › Notifications › Test notification**, then follow the advice shown |
| No sound | Sound is off at first. Choose one on the same page |
| Icon not visible on Windows 11 | Click the **^** arrow near the clock |

## Ask for help

1. Open **Settings › Maintenance › Diagnostics**.
2. Click **Copy report**.
3. Read it first: it contains names of folders and sessions.
4. Send it to hello@kalyxo.cc, with a sentence about what you were doing.

You can also [describe the problem on GitHub](https://github.com/vantaflow/kalyxo-sessions/issues). That page is public: first remove anything private.

The state of the sync service is shown on [status.kalyxo.cc](https://status.kalyxo.cc).

## Learn more

[Troubleshooting, in the full guide](guide-en.html#g20-depannage)
