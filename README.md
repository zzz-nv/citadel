<p align="center">
  <img src="docs/icon.png" width="96" alt="citadel" />
</p>

<h1 align="center">citadel</h1>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4" alt="platform" />
  <img src="https://img.shields.io/badge/license-MIT-green" alt="license" />
  <img src="https://img.shields.io/badge/Electron-43-47848F" alt="electron" />
  <img src="https://img.shields.io/badge/Next.js-16-black" alt="next" />
</p>

<p align="center">
  A private self-hostable communication app for small groups.
</p>

<p align="center">
  <a href="SETUP.md">Setup</a> ·
  <a href="SCREENSHOTS.md">Screenshots</a> ·
  <a href="NOTES.md">Build notes</a> ·
  <a href="../../releases/latest">Download</a>
</p>

<p align="center">
  <img src="docs/home.png" width="900" alt="citadel home screen" />
</p>

<br />

## What it is

citadel is a self-hostable chat and voice app for small groups. It gives you
channels, DMs, calls and screen sharing in one desktop app, while the backend
(database, storage and voice) lives in your own Supabase and LiveKit projects,
created by the built-in setup wizard. Your data belongs to you.

<br />

## Features

- **Setup wizard** — in-app setup, no SQL, no CLI
- **Channels and DMs** — text, images, attachments
- **Voice rooms** — join with one click, per person volume
- **Screen share** — with system audio
- **Presence** — see who's online and who's talking
- **Your own backend** — no server bills, no shared hosting, no one else's rules

<br />
<br />

## Get started

**Joining a citadel someone already hosts**

1. Download the installer from [Releases](../../releases/latest)
2. Run it
3. Choose **Join**, paste the invite code you were sent

**Hosting your own**

You need a [Supabase](https://supabase.com) account and a
[LiveKit](https://livekit.io) account. Then run the setup wizard, which creates
the database, deploys the functions and checks everything before the app opens.

Full walkthrough with screenshots: **[SETUP.md](SETUP.md)**

<br />
<br />

<p align="center">
  <img src="docs/setup-host-join.png" width="900" alt="Host or join" />
</p>

<br />
<br />

## Screenshots

<p align="center">
  <img src="docs/chat.png" width="900" alt="Channels, messages and image sharing" />
</p>

| | |
|---|---|
| <img src="docs/call.png" alt="DM voice call" /> | <img src="docs/screen-share.png" alt="Watching a screen share" /> |
| Direct message call | Screen share with system audio |

More: **[SCREENSHOTS.md](SCREENSHOTS.md)**

<br />

## Requirements

- Windows 10 or 11, 64-bit
- A Supabase account (free tier is enough **for most people**)
- A LiveKit account (free tier is enough **for testing**)

<br />

## Security

What's actually protected: data is locked down with row-level security; the only
person who can delete channels is the owner; the setup token and LiveKit secret
are used once during setup and never stored; the invite code contains only your
project URL and public key.

<br />

## License and Credits

MIT, see [LICENSE](LICENSE).

UI sounds from [UI SFX](https://uisfx.com) by [Romain Simon](https://github.com/romainsimon),
released under CC0 1.0.

<br />

## Notes

If you want to know more about how citadel was built: [NOTES.md](NOTES.md).
