# popn@asphyxia

[한국어](README.ko.md)

Plugin version: **v4.6.0**

[Purpose]
An Asphyxia CORE plugin that lets a pnm cabinet keep its cards, records and settings on your own server.
It started from the community `popn@asphyxia` plugin and was extended for one goal: the newest version, High Cheers, should behave on a private server the way it does online, and the older versions should keep working beside it on the same cards.
1. One card, every version: records carry over between versions.
2. What the game saves is sent back the way the game expects it; nothing is guessed.

[Supported versions]
- 19 Tune Street
- 20 fantasia
- Sunny Park
- Lapistoria
- éclale
- Usagi to Neko to Shōnen no Yume
- peace
- Kaimei riddles
- UniLab
- Jam&Fizz
- High Cheers

[Requirements]
- High Cheers: tested with Asphyxia CORE **v1.60b**.
- Older versions: CORE **v1.31** or later.
- CORE **v1.70b** also loads the plugin, including its developer mode (`--dev`).

[Install]
1. Copy the `popn@asphyxia` folder into the `plugins` folder of Asphyxia CORE.
2. Start CORE. The plugin's settings appear on the WebUI.
3. Point the game at the server as usual.

[Settings]
| Setting | What it does |
|---|---|
| Score sharing | Your own records are shared between versions. Rivals always show their records of the version being played. |
| Unlock all songs | Force unlock (Tune Street town mode songs, Lapistoria and later). In Jam&Fizz and High Cheers this also lists the license songs the game keeps locked. |
| Sunny Park event | Which Sunny Park event is running. |
| Game Data Directory | The High Cheers game folder. Needed only for the WebUI Asset Update and the Custom IFS Builder. |
| Cardless login (High Cheers) | Shows a 2D code on the entry screen (see below). |
| Cardless login address | The address a phone should open, when the automatic one is wrong. |
| Option screen tutorial (High Cheers) | first play only / always / never. |
| PLAY SHARE (High Cheers) | Shows the PLAY SHARE button on the result screen. |

[High Cheers]
- Migration from Jam&Fizz: offered once, never over existing High Cheers progress. Records and per-chart options carry over; the pop'n class does not (the game resets it).
- Both records per chart are sent: BEST (all versions) and VER BEST (High Cheers only). Charts 4 to 6 come from High Cheers records only.
- The per-song EX gauge and clear level, the serial code state and the NAVI-kun data are kept once the game saved them.
- Event phases are sent at their last state.
- Popular characters and most played songs come from the cards of this server.
- Course results (`write_course`, `update_ranking`) are answered with the rankings of this server.
- A new card starts with the game's own defaults (no character and no song chosen, lane brightness 100, key beam 100).
- The clear with LONG POP off (medal 12) ranks between the EASY clear and the plain clear, and older versions show it as their EASY clear.

[Cardless login]
With `Cardless login` on, the High Cheers entry screen offers a 2D code. A phone on the same network opens it with its camera, the player picks a profile, and the cabinet logs in the card registered to that profile. The PIN is still entered on the cabinet.
- The WebUI must be reachable from the phone: set `bind` in `config.ini` to the server's LAN address or `0.0.0.0`.
- If the code shows the wrong address, set `Cardless login address`, for example `http://192.168.0.4:8083`.
- Only profiles that already have a card can be picked: log in with the card once first.
- Not yet confirmed on a real cabinet.

[PLAY SHARE]
With `PLAY SHARE` on, the result screen shows the PLAY SHARE button. A shared result is kept in the "play share" tab of the WebUI profile page as a downloadable card (1200 x 800) laid out like the official picture: card name, clear word, chart and level, song banner, rank, gauge, score, judgements and options. The pictures on the card are prepared by the Asset Update.

[WebUI]
- Play data: records and medals per version.
- Play options: the profile's options grouped as on the game's option screen, and the options saved per chart, which can be edited or removed one chart at a time. A change made while the card is playing is kept when the credit ends.
- Option Defaults: server-wide defaults for options a card never saved.
- Customization: decorations, touch theme and play customize.
- Asset Update: reads the song and character catalogs and the pictures straight from the game folder (`Game Data Directory`). It runs in the background and the server keeps answering meanwhile. The song banners alone are about 2,150 pictures (206 MB).
- Custom IFS Builder: crops your own pictures and builds touch panel and lane cover archives. It needs no Python or external tools. It keeps the original slot 0001 archive beside the game file as `.asphyxia-original`. Restore the original before updating the game data: the plugin refuses to replace files that no longer match its recorded state.

[Older versions]
- Tune Street: Town Mode and saved customization. Net Taisen is CPU only.
- Usaneko, peace, Kaimei riddles: Omnimix songs (id 3000 and up), daily missions.
- Tune Street to UniLab: play counts, course records, daily missions, riddles, NAVI-kun and conversion were checked against bemaniutils and corrected.
- Data from plugin v1.x is converted automatically.

[Not included]
- Net battle between cabinets.
- The High Cheers weekly ranking.
- Rivals in Tune Street.
- Some statistics.

[Not checked]
- Cardless login on a real cabinet.
- Everything here was developed against the game's requests and its client code; not every screen of every version has been played through on hardware.
