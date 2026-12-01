// Adafruit ESP32 Feather V2. Each FSR divider should read higher under load.
constexpr int sensorPins[] = {A2, A3, A4, A5};
constexpr unsigned long sampleIntervalMs = 20;
unsigned long lastSampleAt = 0;

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  for (int pin : sensorPins) {
    pinMode(pin, INPUT);
  }
  Serial.println("t_ms,ch1,ch2,ch3,ch4");
}

void loop() {
  const unsigned long now = millis();
  if (now - lastSampleAt < sampleIntervalMs) {
    delay(1);
    return;
  }
  lastSampleAt = now;

  const int ch1 = analogRead(sensorPins[0]);
  const int ch2 = analogRead(sensorPins[1]);
  const int ch3 = analogRead(sensorPins[2]);
  const int ch4 = analogRead(sensorPins[3]);
  Serial.printf("%lu,%d,%d,%d,%d\n", now, ch1, ch2, ch3, ch4);
}
