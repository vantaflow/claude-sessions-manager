---
titre: The vault
resume: Keep your passwords and tokens safe, and give them to Claude without copying them into the conversation.
groupe: Security
ordre: 2
---
The vault keeps the secrets Claude needs to work. Most of the time, these are **tokens**: long access codes given by a service, such as GitHub. Claude uses them without you pasting them into the conversation.

## Add a secret

1. Click the **Vault** icon (a key), at the bottom left.
2. In **Type**, type the name of the service, for example “GitHub”, and choose it in the list.
3. The **Name** fills in by itself. For another service, choose **Other secret** and give a name without spaces.
4. Paste the token into **Value**.
5. Click **Add to vault**.

New sessions receive it automatically. For sessions already open, click **Load into open sessions**.

## See, change or delete

Each secret has its icons. Move the mouse over them to read their names:

- **Show** displays the value. A second click hides it.
- **Copy** puts it in the clipboard, after you confirm.
- **Replace** changes the value.
- **Delete** erases it, here and on your other computers.

## Where secrets are kept

- On Mac: in the system keychain.
- On Windows: encrypted by Windows, for your account only.
- With sync: they follow you to your other computers, encrypted. The server cannot read them.

A session shared with a contact never receives the vault.

## Good to know

Sessions receive your secrets in order to work. Put in the vault only what Claude needs. Keep your other passwords in a real password manager.

Did you paste a token into a session? Ask Claude: “put it in the vault”.

## If it does not work

- **Claude does not see the secret**: click **Load into open sessions**, or restart the session.
- **“different value on…”**: the secret changed on two computers. Choose the right value with **Keep this one** or **Take the one from…**.
- **“Use here too”**: a secret comes from another computer. Click it only if you recognize it.
- **The service refuses the token**: it may have expired. Create a new one with that service, then click **Replace**.

## Learn more

[The vault, in the full guide](guide-en.html#g16-reglages)
