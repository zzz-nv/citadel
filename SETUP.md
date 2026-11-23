# Hosting a citadel

You need about 10 minutes and two free accounts. The app does the work; this
page is here for the parts that aren't obvious.

**Jump to**

- [Before you start](#before-you-start)
- [1. Create a Supabase project](#1-create-a-supabase-project)
- [2. Create an access token](#2-create-an-access-token)
- [3. Create a LiveKit project](#3-create-a-livekit-project)
- [4. Run the setup wizard](#4-run-the-setup-wizard)
- [5. Create your account](#5-create-your-account)
- [6. The check](#6-the-check)
- [7. Invite friends](#7-invite-friends)
- [Troubleshooting](#troubleshooting)
- [Repairing or starting over](#repairing-or-starting-over)

<br />

## Before you start

- Windows 10 or 11, 64-bit
- A [Supabase](https://supabase.com) account
- A [LiveKit](https://cloud.livekit.io) account

> [!NOTE]
> While the Supabase free tier covers most people, the LiveKit free tier is very
> limited. If you plan to use citadel with people on a daily basis, I'd advise
> renting a cheap VPS or subscribing to LiveKit.

> [!TIP]
> You can also install citadel and choose **Join** instead. That skips all of
> this, but you need an invite code from whoever hosts.

<br />

## 1. Create a Supabase project

Open the [Supabase dashboard](https://supabase.com/dashboard/new) and create a
blank project, in any region near you. The database is empty on purpose; the
wizard fills it in.

> [!IMPORTANT]
> Wait until the project says **Active** before moving on. A project that is
> still provisioning will make the first wizard step fail.

<br />

## 2. Create an access token

Go to [Account → Access tokens](https://supabase.com/dashboard/account/tokens)
and press **Generate new token**.

<img src="docs/supabase-accesstoken.png" width="900" alt="Generate access token dialog" />

Fill it in like this:

- **Name** — anything, for example `citadel setup`
- **Expires in** — `7 days` is plenty
- **Resource access** — **Project**, then pick the organization your project is in
- **Permissions** — **Full access**

> [!IMPORTANT]
> Permissions default to **No access**. The wizard needs **Full access**: it
> creates the schema, deploys the functions and reads your project's API keys.
> With the default, step 1 connects and every step after it fails.

> [!IMPORTANT]
> The token starts with `sbp_`. It is **not** the publishable key.

> [!TIP]
> The token is used once and never stored. You can delete it after setup.

<br />

## 3. Create a LiveKit project

In [LiveKit Cloud](https://cloud.livekit.io), create a project and open
**Settings → Keys**. Copy the **URL**, the **API key** and the **API secret**.

> [!WARNING]
> The secret is shown once. If you lose it, create a new key; the old one keeps
> working anywhere it is already used.

<br />

## 4. Run the setup wizard

Five steps. You can close the app and come back; it resumes where you left off.

### Database

<img src="docs/setup-database.png" width="900" alt="Setup step 1, Database" />

Paste the token, press **Connect**, pick your project, then press
**Use this project**.

### Schema

<img src="docs/setup-schema.png" width="900" alt="Setup step 2, Schema" />

Press **Set up the database** and wait until every row says ready. This creates
the tables and policies, and seeds `#general` and `voice-1`.

### Functions

<img src="docs/setup-functions.png" width="900" alt="Setup step 3, Functions" />

Press **Deploy functions** and wait for both rows: `livekit-token` for voice and
`storage-sign` for image uploads.

### LiveKit

<img src="docs/setup-livekit.png" width="900" alt="Setup step 4, LiveKit" />

Paste the three values from step 3 and press **Save to Supabase**.

### Sign-ups

<img src="docs/setup-signups.png" width="900" alt="Setup step 5, Sign-ups" />

Press **Allow sign-ups without email**, then continue to the sign-in screen.

<br />

## 5. Create your account

Sign in and create your account.

> [!IMPORTANT]
> The first account becomes the **owner** of this citadel. The owner is the only
> one with the **join code** and can **delete channels**.

<br />

## 6. The check

Before the app opens, citadel runs one last check: voice and image upload. If a
row fails, the app tells you which half is broken, and it does not let you in
until both pass.

<br />

## 7. Invite friends

In the app, open **Settings → Setup** and press **Copy invite code**. Send that
to whoever is joining. They install citadel, choose **Join**, and paste it.

> [!NOTE]
> The code contains only your project URL and public key. It is not a password
> and it does not contain your access token or LiveKit secret.

<br />

## Troubleshooting

<details>
<summary>Windows says "unknown publisher"</summary>

The build is unsigned, so Windows warns on first run. Press **More info**, then
**Run anyway**.

If Windows **Smart App Control** blocks it instead, the app cannot be installed
while that setting is on. You have to turn Smart App Control off in Windows
Security to run an unsigned build.

</details>

<details>
<summary>"This project already belongs to a citadel"</summary>

The project already has accounts. If it is yours, choose **I am the owner** and
the wizard continues in repair mode. If it is not yours, go back and choose
**Join** with an invite code instead.

</details>

<details>
<summary>"Supabase rejected the access token"</summary>

You are pasting the wrong key. The wizard wants a personal access token, which
starts with `sbp_`, from
[Account → Access tokens](https://supabase.com/dashboard/account/tokens). The
publishable key from Project Settings → API is a different thing and will be
rejected.

Also check the token belongs to the account that owns the project.

</details>

<details>
<summary>The check fails on voice</summary>

LiveKit is misconfigured. Open **Settings → Setup** in the app, start a repair
run, and re-paste the URL, API key and secret from LiveKit → Settings → Keys.
The usual cause is a secret from a key you deleted.

</details>

<details>
<summary>The check fails on image upload</summary>

The `storage-sign` function is missing or failed to deploy. Start a repair run
and redeploy the functions in step 3.

</details>

<details>
<summary>Nothing responds, or the wizard cannot find your project</summary>

The Supabase project is probably paused. Free projects pause after a period of
inactivity. Open the [dashboard](https://supabase.com/dashboard), resume it, and
try again.

</details>

<details>
<summary>A schema step fails, then works on retry</summary>

That is a cache race on the Supabase side, not your setup. Press the button
again; it succeeds the second time.

</details>

<br />

## Repairing or starting over

To change LiveKit keys or redeploy the backend, open **Settings → Setup** and
start a repair run. It keeps your messages and accounts.

To leave this citadel on this device only, use the **Danger zone** in the same
tab. That clears the saved backend and signs you out here; it does not delete
anything on the server.
