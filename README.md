# MIRS Games

Browser games for the Modular Interactive Rehabilitation System (MIRS). The library opens either game from a single local server.

## Run

From the project root, start the server and open the [game library](http://127.0.0.1:4174/).

```sh
python3 -m http.server 4174 --bind 127.0.0.1
```

Keyboard and pointer controls work without hardware. For the Feather seat, use desktop Chrome over localhost or HTTPS and connect via a USB data cable. Close the Arduino Serial Monitor before connecting in the game.

| Game | Controls | Game guide |
| --- | --- | --- |
| [Slipstream](http://127.0.0.1:4174/games/slipstream/) | Two seat FSRs, keyboard, or touch | [Slipstream README](games/slipstream/README.md) |
| [Beacon](http://127.0.0.1:4174/games/beacon/) | Four seat FSRs, keyboard, or pointer | [Beacon README](games/beacon/README.md) |

## Project layout

- `games/` contains one folder per game, each with its own entry point and gameplay code.
- `shared/` holds the visual assets, sea drawing code, common styles and USB serial reader.
- `firmware/` contains the game-specific Arduino sketches.
- `docs/` contains the game PRDs and art references.
