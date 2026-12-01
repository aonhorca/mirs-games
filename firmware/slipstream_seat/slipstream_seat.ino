// Adafruit ESP32 Feather V2. Each FSR divider should read higher under load.
constexpr int frontLeftPin = A2;
constexpr int frontRightPin = A3;
constexpr int backLeftPin = A4;
constexpr int backRightPin = A5;
constexpr unsigned long sampleIntervalMs = 20;
unsigned long lastSampleAt = 0;

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  for (int pin : {frontLeftPin, frontRightPin, backLeftPin, backRightPin}) {
    pinMode(pin, INPUT);
  }
  Serial.println("t_ms,fl,fr,bl,br");
}

void loop() {
  const unsigned long now = millis();
  if (now - lastSampleAt < sampleIntervalMs) {
    delay(1);
    return;
  }
  lastSampleAt = now;

  const int fl = analogRead(frontLeftPin);
  const int fr = analogRead(frontRightPin);
  const int bl = analogRead(backLeftPin);
  const int br = analogRead(backRightPin);
  Serial.printf("%lu,%d,%d,%d,%d\n", now, fl, fr, bl, br);
}
