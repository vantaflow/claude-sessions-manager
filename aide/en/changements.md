---
titre: See and undo changes
resume: Check what Claude changed, go back, and keep the work of each session separate.
groupe: Working
ordre: 4
---
Kalyxo shows you each file changed by Claude. You can check, save or go back. Your folder must be tracked by **git**, the tool that keeps the history of a project.

## See what changed

1. Open the session.
2. Click the **Files changed by the session** icon, at the top. Shortcut: Ctrl+Alt+G, or Ctrl+Option+G on Mac.
3. Click a file. Added and removed lines appear in color.

The **Timeline** tab lists what Claude read, changed and ran, in order.

## Save a step

A **commit** is a step saved in the history of the project.

1. Click **Review** so that Claude looks for mistakes. Nothing is changed.
2. Read the suggested message, or click **Suggest a message**.
3. Click **Commit all**.

The commit stays on your computer until you push it.

## Go back

**A single file**: click ↺ next to its name, then confirm. Its unsaved changes are lost.

**Everything that followed a request**:

1. Wait until Claude has finished.
2. Open the **Prompts** tab.
3. Next to the request, click **Go back before**.
4. Read the list of affected files, then confirm.

Changed your mind? Click **Undo the last go-back**.

## Have two sessions work on the same project

Two sessions in one folder can get in each other's way. A **worktree** is a working copy of the project, reserved for one session.

1. Click **+ New** and choose the project folder.
2. Tick **Work in a dedicated git worktree**, then click **Launch session**.
3. When the work is ready, make a commit.
4. Click **Merge into…** to bring the work back into the project.

When you close the session, Kalyxo asks what to do with this copy. **Close and keep the worktree** is the safe choice.

## If it does not work

- **“is not a git repository”**: ask Claude “initialize git in this folder”.
- **No Go back before button**: you need git 2.40 or later. The last 40 requests are kept.
- **The merge is refused**: read the reason shown. Often, a commit is missing. If there is a conflict, nothing is changed.

## Learn more

- [Changes panel](guide-en.html#g8-panneau-modifications-chronologie-consommation)
- [Worktrees](guide-en.html#g7-worktrees-git-plusieurs-claude-sur-le-meme-depot)
