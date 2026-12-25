---
titre: Knowledge
resume: Search your documents and your memory, or ask Claude a question and get an answer with its sources.
groupe: Working
ordre: 9
---
**Knowledge** brings together your document folders, the [memory of your sessions](memoire.md) and your conversations with Claude. You search in one place. You can also ask a question: Claude answers by citing your documents. You need version 3.138 or later.

## Create your Knowledge

1. Open the palette: Ctrl+K on Windows, ⌘+K on Mac.
2. Type “knowledge”, then press Enter.
3. Click **Create my Knowledge, step by step**.
4. Say what it is for, choose your folders, then where to keep it.
5. Try one of the suggested questions.

The assistant needs version 3.140 or later. You can start it again in **My folders**, with the **Assistant** button.

## Add a folder

1. Open the palette: Ctrl+K on Windows, ⌘+K on Mac.
2. Type “knowledge”, then press Enter.
3. Click **Choose a folder…**.
4. Look at what will be read, then click **Add this folder**.

The folder must be inside your home folder. Changed files are read again every ten minutes.

## Search or ask

- **Search**: type a few words. Click a result to read it in full.
- **Ask**: write a question, then click **Ask Claude**. The sources appear under the answer. Each question counts toward your Claude quota.

The menu next to the search limits it to documents, memory or **Conversations** (version 3.141 or later). Your conversations are never sent to your server.

In a session, write for example: “search my Knowledge for the notice period of the contract”.

## Read a page by topic

Claude can write a page for each topic of your sessions: where you are, what is decided, what is left to do. You need version 3.141 or later, and [memory](memoire.md) turned on.

1. In Knowledge, click **Pages**.
2. Choose a topic, then click **Create the page**. Allow about one minute.
3. A mistake? Write it in **Your note**, then click **Rewrite the page**. Claude never erases your note.

Tick **Keep my pages up to date every night** to stop thinking about it. Only pages already created that changed are rewritten, ten at most. Each page counts towards your Claude quota.

A topic appears when at least three sessions talk about it. A forgotten or locked session disappears from the page.

## What is read, and what is not

| Read | Not read |
|---|---|
| PDF, Word, Excel, PowerPoint, LibreOffice (up to 15 MB) | Images, scanned PDFs without text, old .doc and .xls files |
| Notes, text, Markdown, web pages, CSV tables, code (up to 512 KB) | Larger files, or files protected by a password |
| The folders you chose | Hidden files, and files named like a password or a key |

Keys and tokens recognized in a text are masked. A folder with a locked session gives no result.

## Where do my documents go?

By default, your documents stay on your computer. Choose your folders on each computer. Excerpts go to Claude in two cases: you ask it a question, or a session searches your Knowledge.

To stop, open **My folders**, then click **Remove**. Your files are not touched.

## Find it everywhere

This option appears if your server offers it to your account, and if your [online memory](memoire.md) is turned on.

In **My folders**, tick **Also on my server** for a folder. You then find it from your other computers, and from Claude, ChatGPT or Mistral.

- **Your server can read these documents.** Do not tick a confidential folder.
- Azure DevOps projects are never sent.
- You can write forbidden words: a document that contains one stays on your computer.
- Untick the folder: its documents are removed from the server.

## If it does not work

- **“This folder cannot be added”**: choose a specific folder, not your whole home folder.
- **A document is missing**: check its type and size in the table, then click **Read again now**.
- **The answer is wrong**: open the source to check. Claude can make mistakes.
