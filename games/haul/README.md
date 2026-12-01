# Waypoint Haul

Start the [arcade’s local server](../../README.md) and open Haul. Choose **Keyboard** for a hardware-free turn, then hold ↑ or ↓ to adjust grip. On a touch screen, hold **+ Grip** or **− Grip**. Press **Space** to pause while connecting, calibrating or fishing.

## Grip Feather

Use desktop Chrome on localhost or HTTPS. Select **Feather USB** or **Feather Bluetooth**, start the round and choose **Connect grip**. The existing [Waypoint Feather sketch](../../firmware/quayside_feather/quayside_feather.ino) runs on the grip module, with `QUAYSIDE_SEAT` set to `0`. It sends four grip readings at 50 Hz over USB at 115200 baud and advertises as **Waypoint Grip** over Bluetooth. USB also accepts four ADC readings with no timestamp and timestamps them on receipt. Close any serial monitor before connecting.

Capture the relaxed grip and two comfortable squeezes when prompted. Follow the moving band for six seconds. Haul can reuse a calibration captured by Haul or Quayside in the last 30 minutes for the same player ID in the same browser. Use **Recalibrate grip** before the first bite to make a fresh capture. The round freezes when the stream drops out and resumes after a second of continuous readings.

## Fishing

Keep your grip relaxed until the float dips. Squeeze into the band within two seconds, then follow it to drain stamina. A fish tires after you spend 67% of its allotted fight time in the band. A slack line lets the fish swim away and three fray marks snap the line. Relax into the release zone within three seconds to land the fish. The round ends after six catches or three minutes of active play.

**Pass the rod** supports two to four players on the same grip. Give each player a distinct ID to load their own calibration and level. The common seed gives each turn the same fish and pull pattern by attempt number. Individual level changes band width and slack grace at half the solo ramp. A keyboard player can join between grip players.

## Results

The catch board shows points, mean time in band, RMS tracking error and estimated lag. Each catch earns up to 100 points. Time in band accounts for 60 points, RMS error for 25 and absolute lag for 15. When lag is unmeasurable, the first two measures are scaled to 100. Lag is estimated within ±1 second after the flat starting band. A positive value means grip followed the target.

Recent rounds are saved in the browser. **JSON** includes events, calibration and 30 Hz traces. **Results CSV** contains one row per fish attempt. **Trace CSV** contains individual grip and target samples. Open **Fight trace** to view a specific fight and download the plot as a PNG.
