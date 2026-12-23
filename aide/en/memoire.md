---
titre: Session memory
resume: What Claude remembers from one session to the next, and how to read, correct or erase it.
groupe: Working
ordre: 6
---
Without memory, Claude starts from zero in each new session. Kalyxo keeps a summary of your work and gives it to the next session in the same folder.

## How it works

The **AI memory** is on from installation. After an answer from Claude, it waits for three quiet minutes. Then it writes an entry: the request, where things stand, what comes next and the decisions.

This work uses a small part of your Claude quota.

## Read the memory of a session

1. Right-click the session › **Session memory**.
2. Read the entry, in the right panel.
3. If you do not want to wait, click **Analyse now**.

At the top of the panel, the **Project card** shows the instructions Claude reads at each start. Click **Edit** to change them, or **Create CLAUDE.md** if there are none.

## Search or correct

1. Open **Settings › Memory**.
2. Type a word in **Search…**, or choose a folder.
3. Click an entry.
4. Change its title then click **Save**, or remove a wrong line with ✕.
5. To erase it, click **Forget this session**.

A forgotten entry is no longer given to Claude, here or on your other computers. The conversation itself stays.

The drop-down list to the left of the search also gives the **Claude Code notes**. These are the notes Claude writes itself. You can edit or delete them.

## Ask Claude to search

Simply write in a session: “search the memory for what we decided about the home page”.

## Share with your computers and other AIs

- **Your computers**: with [sync](synchro.md), the memory follows you everywhere, encrypted (the server cannot read it).
- **Other AIs**: the **Shared memory** box lets ChatGPT or Claude.ai search it. It is unticked at first.

Be careful: with the **Shared memory**, the administrator of the sync server can read your entries. Read the confirmation carefully before you accept.

## Turn everything off

In **Settings › Memory**, untick **AI memory (recommended)**. Kalyxo then keeps a simple log of the sessions.

## If it does not work

- **No entry**: wait three minutes after an answer. A session with a single exchange is not analysed.
- **“Analyses paused”**: click **Resume**, in **Settings › Memory**.

## Learn more

- [Memory, in the full guide](guide-en.html#g16-reglages)
- [Memory the server can read](guide-en.html#mémoire-lisible-par-le-serveur)
