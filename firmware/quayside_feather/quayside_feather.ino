// Adafruit ESP32 Feather V2, Arduino ESP32 core 4 or later.
// Set to 1 on the seat Feather. Leave at 0 on the grip Feather.
#ifndef QUAYSIDE_SEAT
#define QUAYSIDE_SEAT 0
#endif

#include <BLE.h>

constexpr const char *moduleTag = QUAYSIDE_SEAT ? "seat" : "grip";
constexpr const char *deviceName = QUAYSIDE_SEAT ? "Waypoint Seat" : "Waypoint Grip";
constexpr int sensorPins[] = {A2, A3, A4, A5};  // Channels 1–4. Seat orientation is learned in the game.
constexpr unsigned long sampleIntervalMs = 20;

BLEStream bluetooth;
unsigned long lastSampleAt = 0;

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  for (const int pin : sensorPins) {
    pinMode(pin, INPUT);
  }
  Serial.println("module,t_ms,a,b,c,d");
  bluetooth.begin(deviceName);
}

void loop() {
  const unsigned long now = millis();
  if (now - lastSampleAt < sampleIntervalMs) {
    delay(1);
    return;
  }
  lastSampleAt = now;
  int readings[4];
  for (int index = 0; index < 4; index++) {
    readings[index] = analogRead(sensorPins[index]);
  }
  char line[48];
  const int length = snprintf(line, sizeof(line), "%s,%lu,%d,%d,%d,%d\n", moduleTag, now,
                              readings[0], readings[1], readings[2], readings[3]);
  const auto bytes = reinterpret_cast<const uint8_t *>(line);
  Serial.write(bytes, length);
  if (bluetooth.isConnected()) {
    bluetooth.write(bytes, length);
  }
}
