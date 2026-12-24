---
titre: Chantier method and party mode
resume: Give Claude a complete development, or make several AIs debate before you decide.
groupe: Working
ordre: 8
---
Two tools for big topics. The **Chantier** method runs a development from start to finish. **Party mode** makes several AIs debate, then you decide.

## Start a chantier

1. Click **+ New**, then **Start a chantier**.
2. Write your idea, or add your documents.
3. Choose the project folder, then click **Start**.

Before version 3.136, open a session in the project and type `/chantier` followed by what you need. This still works.

Claude follows eight steps: scope, design, split, build, audit, fix, check, deliver. It asks you no questions along the way. It writes its choices and its evidence in the project's `docs/chantiers` folder.

An action that erases something or leaves the project still needs your agreement.

To follow the progress, open the palette (Ctrl+K, ⌘+K on Mac) and type “chantiers”. The screen shows the projects of your sessions.

- **Resume a stopped chantier**: click **Resume**, or type `/chantier` in its session.
- **Change a decision**: open **Choices made for you**, then click **Change**.

A chantier uses a lot of quota. For a small fix, a normal request is enough. You can also set a [cap](limites-claude.md).

## Turn on party mode

1. Open **Settings › Party mode**.
2. Tick **Enable party mode**.
3. Click **Open party mode…**.

Claude is enough for a debate. To invite Mistral too, another AI, click **AI**, then **Install Mistral Vibe…**. You will need a Mistral account.

## Invite Codex or Antigravity

**Codex** comes from OpenAI, **Antigravity** comes from Google. Kalyxo uses your account and your quotas with them. This part is still experimental.

1. Install the program from its website, then sign in from a terminal.
2. In party mode, click **AI**.
3. Next to its name, click **Check**.

Kalyxo then tries to make it leave the folder. If it can, it is refused and receives nothing.

## Start a debate

1. Click **+ New debate**.
2. Write the question in **Topic**.
3. Choose the **Folder** the AIs can read.
4. Check the **Agents**. Each one has a role, such as Architect or Devil's advocate.
5. Read the estimate, then click **Start the debate**.

The AIs make proposals, criticize each other, then give their final position. A summary shows where they agree and disagree. Nothing is changed in your folder.

During the debate, you can write a message or click **Pause**. At the end, choose **Copy**, **Save as .md** or **Send to a session…**.

The files they read are sent to the provider of each AI: Anthropic for Claude, Mistral for Vibe, OpenAI for Codex, Google for Antigravity. Antigravity can also run a Google search: its answer then says “searched the web”.

## If it does not work

- **“dossier trop gros” (folder too large)**: choose a subfolder. The limit is 200 MB.
- **Mistral is not connected**: click **AI** and follow the steps shown, then click **Check**.
- **Codex or Antigravity is “to check”**: click **Check**. The check is done again after each new version of the program.
- **Antigravity is “refused” because of your settings**: they already let it read other folders. Remove those `read_file` rules from the Antigravity settings.
- **“Soft consensus”**: nobody contradicted anybody. Click **One more round**.

## Learn more

[Chantier and party mode, in the full guide](guide-en.html#g8-panneau-modifications-chronologie-consommation)
