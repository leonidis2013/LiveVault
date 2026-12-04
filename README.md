# LiveVault

A multitrack library. Host your multitrack sessions in one place, keep every change as a version, download what you need, and log bus mixes for review.

- Runs in one Docker container, controlled entirely from a web page.
- **One standard format:** every track is stored as 96 kHz / 24-bit WAV, the SQ-5's USB rate. Files at other rates are converted on import. The original file is kept too (you can turn that off).
- **Stored once:** each audio file is stored by its content hash. A track that appears in ten versions takes the space of one, and uploading the same file twice costs nothing.
- **Versions:** edits (new tracks, new audio for a track, renames, track order, reference or not) collect as unsaved changes. Saving them makes a new major.minor.patch version with a note, and the history shows what changed. Any old version can be viewed, downloaded or restored.
- **Organizing:** band/artist, type (service, rehearsal, purchased, training pack, studio), recorded date, key, tempo, difficulty, tags, "listen for" notes and training notes. The library filters by band, type, tags and difficulty (with counts) and sorts by name, date or band.
- **Licenses:** mark purchased sessions with who holds the license and its terms.
- **One sign-in:** LiveVault has a single account, made the first time you open it. Change its name and password under your name at the top right.
- **Preview player:** waveforms for every track, play the whole session in the browser with mute and solo, and A/B against the reference mix.
- **Download several tracks at once:** tick the tracks you want (or Select all) and download them as one zip, as 96 kHz WAV or as the original files. The files are named in track order (`01 Kick.wav`, `REF Full Mix.wav`).
- **Bus mixes for review:** upload a bus mix (an L/R recording off the desk, a stem bus, a student's mix; WAV, MP3 or most other formats) to a session, linked to the version it is a mix of. It plays in the browser with an A/B against that version's reference mix at the same point, with a review notes field for feedback.
- **Import your master folder:** mount it read-only at `/import` and use Library > Import > From the master folder. LiveVault finds the songs even when the folder is not organized the same way throughout (a song is a folder with audio in it, or one whose subfolders are parts of a song such as Stems, Drums or Click), takes the band from the folder above a song, shows the plan, and imports on the server without uploading anything. Folders already imported are marked.
- **Track tools:** tracks are sorted into instrument groups (drums, percussion, bass, guitars, keys, vocals, click & tracks) with colors, silent tracks are flagged and start as Not used; tracks that are a different length from the rest are pointed out. Rename by clicking a name, reorder by dragging, and everything else is in each track's ⋯ menu. Changes save as a new version with the number chosen for you (new or replaced audio: minor; names, order, groups: patch).
- **Drop folders in the browser:** drag a folder of tracks, a folder of song folders, or loose files onto the library (or pick a folder). LiveVault shows what becomes a session (each folder of tracks, each song folder with its subfolders, or all one session) before uploading, then saves version 1.0.0 once the tracks have converted. Dropping a folder onto a session's track list adds everything in it.
- **Recorded date:** each session has the date it was recorded, filled in from the oldest file (the modified date for files dropped in the browser, which is all a browser can see; the creation date for the watch folder). Change it by hand any time; the library can sort newest first.
- **Watch folder:** drop a folder of tracks (or a zip) into a shared folder and it becomes a session with version 1.0.0 on its own. Interleaved multichannel files are split into one track per channel.

## Install

```
docker compose up -d
```

Open **https://<server IP>:9543**, accept the certificate warning once, and create the account.

For TrueNAS, paste `truenas-app.yaml` into Apps > Discover Apps > Custom App > Install via YAML.

LiveVault keeps the audio in the library dataset (below) and everything else (sessions, users, previews, certificate) in the `livevault-data` volume. Port 9580 is plain http, for a reverse proxy.

### Audio library on a drive

The YAML mounts two folders: the library dataset at `/library` (LiveVault's audio, below) and your master multitrack folder at `/import`, read-only (LiveVault only reads from it). The library: LiveVault keeps all audio there (tracks and bus mixes), and everything else (users, settings, previews) in the `livevault-data` volume. Each session gets a readable folder:

```
Goodness of God (2026-03-01)/
  v1.0.0/01 Kick.wav, 02 Bass.wav, … REF Full Mix.wav
  v1.0.1/…
  Bus mixes/2026-11-14 Sunday LR (v1.0.1).wav
.livevault/          the one stored copy of every file (LiveVault's own; leave it alone)
```

The version folders are hard links to the stored copy, so a track that is in five versions takes the space of one. LiveVault owns these folders: it renames them when a session is renamed and removes them when a session is deleted, so share the dataset over SMB **read-only** and make changes in LiveVault. The stored files are read-only too, so a hard-linked track cannot be changed by accident.

On TrueNAS: create a dataset (for example `tank/LiveVault Library`), give user ID 1000 Modify permission in its ACL (that is the user LiveVault runs as), put its path on the left of the `/library` line, and add a read-only SMB share for it. Without a `/library` mount, the audio stays in the volume as before. When you add the mount later, LiveVault moves the existing audio to the drive the next time it starts (Settings > Storage shows where it is).

### Watch folder (optional)

The watch folder needs to be a folder you can drop files into from other computers, so it is a dataset too. Share a dataset over SMB and mount it at `/watch` (see the commented line in the YAML). The container runs as user 1000, so give that user write access to the share; imported folders are then moved into `_imported`. LiveVault waits until a folder has stopped changing for 30 seconds before importing it, so a slow copy is fine.

## Good to know

- 96 kHz / 24-bit is large: about 17 MB per mono track per minute. A one-hour, 32-track service recording is about 33 GB. **Settings > Storage** shows the totals and the free space.
- Deleting sessions and discarding uploads leaves their audio on disk until you press **Clean up unused audio** in Settings.
- There is no password recovery. If you forget the password, stop the app, delete `users.json` from the `livevault-data` volume and start it again: LiveVault asks you to create the account again, and your sessions and audio are untouched.

## Updating from 2.0

2.1 has one account. The first time it starts, it keeps the first admin account (the one made at setup) and removes the others. Version history still shows who saved each version.

## Updating from 1.x

2.0 removes the LiveWebMixer connection. The first time 2.0 starts it deletes the mixer's 48 kHz copies, the saved LiveWebMixer mixes, the Main LR takes, song sections and access tokens. Tracks, versions and everything else stay as they are. LiveWebMixer can no longer open sessions from LiveVault.

## Updating

Versions are major.minor.patch in `package.json`. A push to `main` builds and publishes `ghcr.io/leonidis2013/livevault` (`latest` and the version tag).

`npm test` runs an end-to-end test of the server (no packages to install; the audio parts need ffmpeg).
