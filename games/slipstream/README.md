# Slipstream

A browser game for the MIRS seat module. Steer a red tugboat through the frozen strait with four force-sensitive resistors or the arrow keys. The game and voyage exports run in the browser.

## Run locally

Run this command from the MIRS Games project root.

```sh
python3 -m http.server 4174 --bind 127.0.0.1
```

Open [Slipstream on localhost](http://127.0.0.1:4174/games/slipstream/) in desktop Chrome. Choose **Keyboard** and **Start voyage** to play immediately. Use ← and → to steer, Space to pause, R to restart, and Esc to return to the harbour. On-screen steering also works by touch. Static hosting over HTTPS is supported for Web Serial.

## Set up the Feather

Connect one force-sensitive resistor voltage divider per seat quadrant. Each reading should rise with pressure.

| Quadrant | Feather pin |
| --- | --- |
| Front left | A2 |
| Front right | A3 |
| Back left | A4 |
| Back right | A5 |

1. In Arduino IDE, select **Adafruit Feather ESP32 V2** and upload [slipstream_seat.ino](../../firmware/slipstream_seat/slipstream_seat.ino). Reflash boards running the older two-sensor sketch to enable the rear inputs.
2. Use a USB data cable and check for `t_ms,fl,fr,bl,br` in the Serial Monitor at 115200 baud. The sketch samples all four sensors at 50 Hz as raw 12-bit readings. Check that each channel responds to pressure in the corresponding quadrant. Close the Serial Monitor before connecting in Chrome.
3. In Slipstream, choose **Feather seat**, select **Connect Feather**, and select the board’s USB serial port. Start with your normal weight on the seat. The upright hold records your own baseline pressure. Shift left and right for the next holds and watch the four live readings to confirm the sensors respond. Return upright for the departure countdown.

Slipstream adds the front and back readings on each side to steer. It also accepts the tagged `seat,t_ms,fl,fr,bl,br` stream from the [Waypoint sketch](../../firmware/quayside_feather/quayside_feather.ino) when that sketch is configured for the seat. It also accepts four ADC readings without a board timestamp, in `fl,fr,bl,br` order, and timestamps them on receipt. You can use the same four-sensor seat across Slipstream, Beacon and Quayside over USB.

The voyage pauses when seat pressure drops or the sensor stream stops. Put weight back on the seat to resume. Select **Disconnect Feather** in the harbour to release the port.

[Adafruit Feather V2 pinout](https://learn.adafruit.com/adafruit-esp32-feather-v2/pinouts) · [Chrome Web Serial documentation](https://developer.chrome.com/docs/capabilities/serial/)

## Collect results

Enter a player ID before starting. The voyage chart shows distance, narrowest gap, bumps by side, rows passed, and time in the wake. Download **JSON** for the nested run log or **CSV** for analysis. In CSV, filter `record_type` for `session`, `row`, or `dock`. Channel widths, boat positions, and row errors are fractions of the calibrated lane. Wake time is a percentage of active voyage time. Distance includes the wake multiplier, while `rows_passed` counts each passed row once.

The browser retains the latest voyage and a small list of per-player best levels on this device. Export every run you want to keep. The next voyage starts three levels below that player’s best for the selected input mode.

The ESP32 sketch compiles for the Feather V2. Check the actual load range and end-to-end steering latency on the assembled seat before the demo.

<details>
<summary>Title artwork</summary>

[The Frozen Strait](../../shared/assets/frozen-strait.jpg) was created with the built-in ImageGen tool. The supplied blue board-game, basketball poster, and top-down game images were used as references for the ice palette, cast shadows, and hand-drawn linework.

**Generation prompt**

> Create an original landscape 4:3 illustrated video game title-screen background, edge to edge, with NO words, UI, letters, typography, border or landmarks from those games. Inputs are loose art references only: the blue boardgame references give ink linework and icy palette; the basketball poster gives long graphic shadows; the top-down forest reference gives tactile hand-painted game art. Entire camera top-down like a map. An arctic blue sea with thick white ice floes along both side edges, hand-drawn dark navy thin outline and blue geometric shadow on each floe. A curved clear channel of medium muted rich icy blue runs down the central third. A small but prominent bright vermilion RED TUGBOAT viewed directly overhead sails toward the top, placed at 52% x and 62% y, with black hull outline, warm ivory cabin roof, mast and ribbon-like white curved wakes flowing below and behind it. In the upper right off to the edge, one tiny red/ivory striped lighthouse on a large floe, with a very long diagonal dark blue shadow cast down and left. Smaller scattered icy shapes frame the central route. The top center (top 32% height, between 18–82% width) is clear medium deep blue water with just scattered fine short wave strokes, to leave room for cream title typography. Lower 12% also primarily blue water with ripple marks. Palette strictly rich desaturated denim blue #3f809c, deep ink navy #132c37, light ice blue, ivory white and warm vermilion #bb493b. Cozy and tactile, inked gouache or screen print, dark outline around every floe, irregular quiet paper grain, subtle cross-hatching and small dashed ripple lines. Clean readable shapes, sophisticated independent tabletop game packaging art, low-contrast dark line texture within the sea, generous use of color, no gradients, nothing photoreal. No labels. Do not overcrowd the middle.

</details>
