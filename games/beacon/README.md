# Beacon

Keep a lighthouse on an icy island. Lean to sweep its beam across the fog, hold the tip within a boat’s ring, and return upright before the next foghorn.

Start the server from the [MIRS Games project root](../../README.md), then open [Beacon](http://127.0.0.1:4174/games/beacon/). **Night Watch** presents one boat per compass direction in random order. **Storm Night** uses three holds at 60% of calibrated range on the same icebreaker. The default is 30 seconds per hold and the setup accepts 5–120 seconds. All rounds end after three minutes, including time paused, so long settings can leave time for fewer than three holds.

## Play without hardware

Choose **Keyboard**. Hold an arrow for a cardinal bearing or two arrows for a diagonal. The keyboard automatically uses the active ring’s depth. For free aim at any depth, press and hold on the chart with a mouse or finger. Release to centre. Space pauses, R restarts, and Esc returns to setup.

## Set up the Feather seat

Use an Adafruit ESP32 Feather V2, with one force-sensitive resistor voltage divider per seat quadrant. The ADC value should rise under pressure. The four corners can be connected in any order.

| Channel | Feather pin | GPIO |
| --- | --- | --- |
| CH1 | A2 | 34 |
| CH2 | A3 | 39 |
| CH3 | A4 | 36 |
| CH4 | A5 | 4 |

1. In Arduino IDE, select **Adafruit Feather ESP32 V2** and flash [beacon_seat.ino](../../firmware/beacon_seat/beacon_seat.ino).
2. Check that the sketch streams `t_ms,ch1,ch2,ch3,ch4` at 115200 baud and about 50 Hz, and that all four readings respond to load. Close the Serial Monitor afterward. Beacon also accepts four untimestamped ADC readings in the same channel order and timestamps them on receipt.
3. In desktop Chrome choose **Feather seat** and **Connect Feather**, select the USB port, and follow the gull’s prompts. Sit upright for three seconds, then hold a comfortable forward, back, left and right lean for two seconds each. Start each capture once in position. The game learns and displays the four corner assignments from the holds. Return upright to begin.
4. Play pauses when the total load drops below half of baseline or readings stop. One second back above the threshold resumes the watch. Use Space for a manual pause during calibration or play.

Measure end-to-end response and verify calibration on the assembled seat before recording team sessions.

## Results

The harbour chart shows boats guided or holds completed, mean time to reach, score and direction-by-direction reach and steadiness. The latest 30 rounds are saved in the local browser and can be selected under **Saved rounds**. Export each round as JSON or CSV. A watch interrupted by returning to setup or restarting is also saved once its first target has appeared. Keep keyboard and Feather results separate in analysis by filtering `input_mode`.

CSV has `session`, `boat` and `direction` rows. The JSON keeps the same values nested under calibration, events and summary. Reach and ring distances are fractions of calibrated range, time fields ending in `_ms` are milliseconds and `wobble` is the two-axis standard deviation of the smoothed CoP while inside the ring. The keyboard logs the simulated beam position in place of CoP and has no seat calibration. For Night Watch, a previously saved player, mode and input combination starts two levels below its previous finishing level, with a floor of zero.

[Beacon PRD](../../docs/MIRS%20Beacon%20%E2%80%93%20PRD.md)
