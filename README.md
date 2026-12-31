<p align="center">
  <img src="docs/banner.png" alt="Elobrother for CS2 players on FACEIT: club lobbies in one click, private player notes, a clean matchroom" width="100%">
</p>

<h1 align="center">Elobrother - FACEIT</h1>

<p align="center">
  <b>Chrome extension for CS2 on faceit.com.</b><br>
  Turn your party into a club lobby in one click, add private notes on players and get a clean matchroom with key stats.
</p>

<p align="center">
  <a href="https://github.com/SaSascha95/elobrother-faceit/raw/main/download/elobrothers-convert-lobby.zip"><img src="docs/download.svg" alt="Download ZIP" width="240"></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#install">Install</a> ·
  <a href="#update">Update</a> ·
  <a href="#player-notes-and-backup">Notes backup</a> ·
  <a href="PRIVACY.md">Privacy</a>
</p>

## Features

### Convert Lobby: from party to club in one click

<img src="docs/convert-lobby.png" alt="Convert Lobby button with its settings menu" width="100%">

Click the logo button on any page of faceit.com. The extension:

1. reads the players of your current party,
2. creates a new party in your club with your settings (skill level, verification, voice, Party Finder),
3. invites your teammates,
4. makes a player of your choice party leader as soon as they have joined, if you want that.

You can follow each step at the logo button. Hover it to choose your club and change the settings, or drag it anywhere in the window. While it waits for the new party leader (up to 10 minutes), click it to stop waiting and keep the current leader.

### Private notes: never forget a player

<img src="docs/player-notes.png" alt="Private note on a player in the matchroom" width="100%">

Add a short note (up to 50 characters) right below any other player. It shows up again, with its date, when you meet them in a later match. Only you can see it.

### The matchroom, made clear

<img src="docs/matchroom.png" alt="Matchroom with stats, flags, party lines, Elo and notes" width="100%">

- **Total matches, average kills** and **damage per round (ADR)**, coloured from red to green
- **Played before:** an icon shows how many of your last 50 matches you played with or against a player. Hover over it for map, date and result.
- **Country flags** next to the player names
- **Coloured party lines** that show who queued together
- **Elo** of each player below the level, also for players who left
- **Average Elo** of both teams and the difference between them
- **Elo estimate** for a win or a loss, and your actual change after the match

Average kills and ADR cover the last 30 matches.

The **Match History** entry in FACEIT's left sidebar takes you straight to your own matches.

### Know your best map

<img src="docs/map-win-rates.png" alt="Win rates of both teams next to each map" width="100%">

See the win rates of both teams next to every map during the map vote. Hover over a map to see the win rate of each player. Based on the last 30 matches of every player.

### Ready before the first round

<img src="docs/automation.png" alt="Map Positions options and automation messages" width="100%">

- **Auto-accept match** accepts a found match after 5 seconds. Keep a FACEIT tab open.
- **Auto-copy server IP** copies the connect command as soon as the match server is ready.
- **Map Positions** sends your own text for each map to the team chat once the map is decided. Leave a map empty to send nothing.

Auto-accept and auto-copy are off until you switch them on. Click the extension icon in the Chrome toolbar to find all options. Changes are saved automatically.

## Install

1. **[Download the ZIP](https://github.com/SaSascha95/elobrother-faceit/raw/main/download/elobrothers-convert-lobby.zip)** and unpack it into its own folder. Keep that folder, Chrome loads the extension from it.
2. Open `chrome://extensions` and switch on **Developer mode** (top right).
3. Click **Load unpacked** and select the folder.
4. Reload faceit.com, hover the logo button and choose your club.

## Update

1. Download the new ZIP and replace the files in **the same folder**.
2. Click the reload arrow of the extension on `chrome://extensions`.
3. Reload faceit.com. After bigger updates, the logo button shows you what is new. You can read all patch notes under **What's new** in the extension menu.

> [!IMPORTANT]
> Do not remove the extension and do not load it from another folder. Your player notes would be missing.

## Player notes and backup

Notes are stored only in your browser. To save them as a file, click the extension icon, then **Overlay** > **Player** > **Back up or restore**. The file opens in any browser and lists your notes player by player.

<details>
<summary><b>Languages</b></summary>

The extension is available in 26 languages. It follows the language of your FACEIT page, or you pick one under **Settings** > **Language**.

Creating a lobby has been tested on the live site with FACEIT in English and German. It is built to work with the other FACEIT languages too.

</details>

<details>
<summary><b>Permissions</b></summary>

| Permission | Why it is needed |
| --- | --- |
| `storage` | Saves your options, map texts and notes in your browser |
| `debugger` | Performs real mouse clicks on faceit.com. Chrome shows a "debugging" bar while this runs. |
| `clipboardWrite` | Copies the server IP |

The extension runs only on `www.faceit.com` and exchanges data only with FACEIT. See the [privacy policy](PRIVACY.md).

</details>

## Credits

Made by elobrother taiZen. If you like it, you can [buy me a coffee](https://buymeacoffee.com/taizenn).

Flag images: [country-flag-icons](https://gitlab.com/catamphetamine/country-flag-icons) (MIT, see [license](faceit-big-lobby/flags/LICENSE.txt)). This is an unofficial fan project and is not affiliated with or endorsed by FACEIT.
