# MIRS Games

Browser games for the Modular Interactive Rehabilitation System (MIRS). The library opens all four games from a single local server.

## Run

From the project root, start the server and open the [game library](http://127.0.0.1:4174/).

```sh
python3 -m http.server 4174 --bind 127.0.0.1
```

Keyboard and pointer controls work without hardware. For Feather controls, use desktop Chrome over localhost or HTTPS. Close the Arduino Serial Monitor before connecting over USB.

Start any game and select **Full screen** in the play area’s upper-right controls. Select it again or press **Esc** to return to the regular view.

| Game | Controls | Game guide |
| --- | --- | --- |
| [Slipstream](http://127.0.0.1:4174/games/slipstream/) | Four seat FSRs, keyboard, or touch | [Slipstream README](games/slipstream/README.md) |
| [Beacon](http://127.0.0.1:4174/games/beacon/) | Four seat FSRs, keyboard, or pointer | [Beacon README](games/beacon/README.md) |
| [Waypoint Quayside](http://127.0.0.1:4174/games/quayside/) | Four seat FSRs and four grip FSRs over USB or Bluetooth, keyboard, or touch | [Quayside README](games/quayside/README.md) |
| [Waypoint Haul](http://127.0.0.1:4174/games/haul/) | Four grip FSRs over USB or Bluetooth, keyboard, or touch | [Haul README](games/haul/README.md) |

## Project layout

- `games/` contains one folder per game, each with its own entry point and gameplay code.
- `shared/` holds the visual assets, sea drawing code, common styles and USB serial reader.
- `firmware/` contains the game-specific Arduino sketches.
- `docs/` contains the game PRDs and art references.
