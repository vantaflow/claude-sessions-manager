---
titre: Find your sessions on another computer
resume: Turn on sync, add a second computer, share a folder and change the code.
groupe: Several computers
ordre: 1
---
Sync copies your sessions and their conversations between your computers. You start on one, you continue on the other. Everything is encrypted before it is sent: the server cannot read your conversations.

## Two codes you should not mix up

| Code | What it is for |
|---|---|
| **Access code** (16 characters) | Open your account, only once. It comes with the [subscription](abonnement.md) |
| **Sync code** (20 characters) | Link your computers together. Keep it secret |

## On the first computer

1. Open **Settings › Sync**.
2. If the **Access code** field appears, paste your access code.
3. Click **Create a code**.
4. Your sync code appears. Click **Copy**.
5. Write it on paper too. Nobody can find it for you.

## On the second computer

1. Install Kalyxo Sessions.
2. Open **Settings › Sync**.
3. Under **I already have a code**, paste the sync code.
4. Click **Turn on**. Do not create a second code.

It is ready when both computers show “✓ Synced”. Sessions from another computer have the ⇄ sign. Click one of them, then **Resume**.

## Move from one computer to the other

Shut down the first computer, then open Kalyxo on the second one. The sessions that were open reopen by themselves, one after the other (12 at most). It takes about 30 seconds, or 2 to 3 minutes if the computer was cut off abruptly.

Nothing reopens while the other computer is on: two Claudes would write in the same conversation. Closed, paused, sleeping or locked sessions do not reopen. Both computers need version 3.134 or later.

To turn this off: **Settings › Sessions › At startup, reopen the other computer's sessions**.

## The shared folder

The **Kalyxo Drive** folder is in your home folder. What you put there arrives on your other computers. Before version 3.131, it is called “CSM Partage”: it changes its name by itself. The limit is 30 MB per file.

Deleting a file here also deletes it elsewhere. To open the folder: **Settings › Sync › Open the folder**.

## Change the code

Do this if someone else knows your code, or if a computer is lost.

1. In **Settings › Sync**, open **Advanced**.
2. Open **Couper l'accès d'une machine** (Cut a machine's access).
3. Click **Change code…**, then confirm.
4. Enter the new code on your other computers.

## Without sync: use a file

1. On the old computer: **Settings › Maintenance › Export sessions…**. Choose a password.
2. Copy the file to the new computer.
3. There, on the same page: **Choose a .csmx file…**, then **Import**.

## If it does not work

- **“code de synchro refusé” (sync code refused)**: it has probably changed. Copy the new one from another of your computers.
- **A machine to approve**: go to **Settings › Security** on a computer already linked. Accept only if the two short codes are identical.
- **“empty duplicate sessions”** at the bottom of the list: two sessions have the same name, and one is empty. Click it, then confirm to remove the empty one from all your computers. **Cancel** keeps it.

## Learn more

[Sync, in the full guide](guide-en.html#16-bis-synchroniser-la-liste-entre-machines)
