# Waypoint Quayside

Unload eight crates from the tugboat. Lean to steer the harbour crane, squeeze to lift, and relax over the chalk X to set the crate down. Open [Quayside](http://127.0.0.1:4174/games/quayside/) from the [MIRS Games server](../../README.md).

## Play

- **Solo** assigns both controls to one player. **Crew** splits the seat and grip between two players, with a shared score and a slower difficulty ramp.
- Each role can use a Feather over Bluetooth or USB, or the keyboard. Arrows steer and two arrows select a diagonal. For the active bearing, the arrows aim at the crate’s target depth. Hold **W** or **S** to raise or lower the simulated grip. The level stays where you leave it when you release those keys. You can also hold a point on the harbour to steer and use the grip buttons on a touch screen.
- Bring the hook to the crate and hold the knot in the coloured band for half a second. Hold that level as you move to the X. Relax inside the X, then return to the deck for the next crate. **Space** pauses or resumes. **Esc** returns to setup.
- The **Comfort settings** control the release threshold (10% by default) and optional automatic placement after two seconds with the hook steady and the grip in band inside the X. The displayed band starts at or above the release threshold.
- Crates return gently to the deck after a slip or an early release. On fragile cargo, each new over-grip adds one crack, and three cracks break the lanterns. A crate times out after 25 seconds. A carry with a band extending above 40% ends after 10 seconds, and a round ends within three minutes. The game offers a break after three rounds.

## Feather setup

Use desktop Chrome over localhost or HTTPS. Use one Adafruit ESP32 Feather V2 for four seat FSRs and a second for four grip FSRs. Wire the voltage dividers so ADC readings rise under pressure. The four seat corners can be connected in any order.

| Feather pin | Seat | Grip |
| --- | --- | --- |
| A2 | CH1 | g1 |
| A3 | CH2 | g2 |
| A4 | CH3 | g3 |
| A5 | CH4 | g4 |

1. Select **Adafruit Feather ESP32 V2** in Arduino IDE with Espressif's ESP32 Arduino core 4 or later. Flash [quayside_feather.ino](../../firmware/quayside_feather/quayside_feather.ino) with `QUAYSIDE_SEAT` set to `0` for the grip Feather and `1` for the seat Feather. You can use the existing [Beacon seat firmware](../../firmware/beacon_seat/beacon_seat.ino) with USB. Beacon also accepts the tagged Quayside seat stream over USB.
2. The new sketch sends `module,t_ms,a,b,c,d` rows at about 50 Hz over the Nordic UART Service and USB serial at 115200 baud. The Bluetooth devices advertise as **Waypoint Seat** and **Waypoint Grip**. Close the Arduino Serial Monitor before connecting over USB.
3. Choose the transport for each role, then connect each selected Feather. In calibration, sit upright for three seconds and hold each comfortable forward, back, left, and right lean for two seconds. Start each hold when in position. Quayside learns the corner assignments from these holds. For the grip, capture a relaxed hand and two comfortable squeezes with a five-second rest between squeezes. The last step is holding the knot around 30% for three seconds.
4. The game pauses if the seat load falls below half its calibration baseline or a selected module stops reporting for over 500 ms. It resumes after a second of healthy readings. Use the reconnect button if a Feather disconnects.

USB also accepts four untimestamped ADC readings from the module selected for that role. The game timestamps them on receipt. Bluetooth continues to use the module tag.

Verify seat and grip readings, Bluetooth pairing, and end-to-end latency on the assembled modules before recording team sessions.

## Results

The manifest lists each attempted crate and its destination, outcome and score. Successful placements score up to 100 points from accuracy, time in band, grip steadiness and hook steadiness. The last 30 rounds are saved in the browser. Download the round as nested JSON or one-row-per-crate CSV. Both identify the role inputs so keyboard and hardware trials can be filtered. Grip values are percentages of the comfortable range. Distances and CoP metrics are fractions of calibrated seat range. Each player's next round in the same mode and input combination starts two levels below their last finishing level, with a floor of zero.
