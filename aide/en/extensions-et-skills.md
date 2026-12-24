---
titre: Extensions and skills
resume: Give Claude ready-made know-how and add screens suited to your trade.
groupe: Working
ordre: 7
---
A **skill** is know-how that Claude applies when you call it, such as “review my work”. An **agent** is a specialized assistant that Claude puts to work separately. An **extension** adds templates, prompts and dedicated screens to Kalyxo.

## Where do the skills in your list come from?

| Group in the Skills window | Where it comes from |
|---|---|
| **Provided by Kalyxo** | Included with the application: the Chantier method and the `/kalyxo:…` skills |
| **Added by the extension…** | Came with an extension you installed |
| **Personal** | Created or installed by you |
| **Added by the Claude Code plugin…** | Came with a Claude Code plugin |

Before version 3.131, the groups are simply called “Plugin…”.

So an extension can add skills and agents. For that, it must come inside a Claude Code plugin. A simple `.csm.json` file does not add any.

To remove them, type `/plugin` in a session, then remove the plugin.

## Use a skill

1. Open a session.
2. Click the **Skills** icon (a puzzle piece), at the top left.
3. Search by word, then read the description.
4. Click **Run**. The name of the skill is written in your session.
5. Add your request, then press Enter.

Kalyxo provides several. Here are four useful ones:

| Type | To |
|---|---|
| `/kalyxo:relire` | Have the changes reviewed before you save them |
| `/kalyxo:tests` | Find and run the project's tests |
| `/kalyxo:reprise` | Know where you were in this folder |
| `/kalyxo:memoire` | Search what has already been done |

## Give a skill a shortcut

In the same window, click ⌨ next to the skill. It gets a shortcut, from Ctrl+Shift+1 to Ctrl+Shift+9. On Mac too, it is the Ctrl key.

## Create your skill

1. Click **＋ Create**.
2. Give a short **Name**, without spaces.
3. In **Description**, say when to use it.
4. In **Instructions**, explain the work to do, step by step.
5. Click **Save**.

## Install from the store

1. Open **Settings › Library › Extensions**.
2. Under **Store**, choose an extension.
3. Click **Install**.
4. Open **New session**: its templates are there.

The extensions in the store are made and signed by Kalyxo. They are free. The store needs version 3.136 or later.

## Install an extension you received

1. Open **Settings › Library › Extensions**.
2. Click **Import a file…** and choose the `.csm.json` file you received.
3. Do you have a link instead? Paste it, then click **Import link**.

Its templates then appear in **New session**. If it asks for a token, a window explains where to find it.

An extension runs nothing in Kalyxo, but it gives instructions to Claude. Install only extensions from a person you trust.

## Update or remove

An extension installed from a link updates itself. If it asks for new access, Kalyxo waits for your agreement. Then click **View**.

To turn it off, untick it in the list. To remove it, click **Delete**.

## If it does not work

- **“Open or select a session”**: a skill needs an open session.
- **An extension from another computer does nothing**: it arrives turned off. Tick it to turn it on.

## Learn more

- [Skills](guide-en.html#g8-panneau-modifications-chronologie-consommation)
- [Extensions](guide-en.html#g12-modeles-de-session)
