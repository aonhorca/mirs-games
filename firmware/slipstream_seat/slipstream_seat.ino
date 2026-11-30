// Adafruit ESP32 Feather V2. Each FSR divider should read higher under load.
constexpr unsigned long sampleIntervalMs = 20;
unsigned long lastSampleAt = 0;

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  pinMode(A2, INPUT);
  pinMode(A3, INPUT);
  Serial.println("t_ms,fl,fr,bl,br");
}

void loop() {
  const unsigned long now = millis();
  if (now - lastSampleAt < sampleIntervalMs) {
    delay(1);
    return;
  }
  lastSampleAt = now;

  const int left = analogRead(A2);
  const int right = analogRead(A3);
  Serial.printf("%lu,%d,%d,0,0\n", now, left, right);
}
