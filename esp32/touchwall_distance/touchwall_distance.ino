// TouchWall distance sensor: an ESP32 with an ultrasonic sensor (HC-SR04 type) by the wall,
// facing the room, on USB to the wall computer. bridge/distance.js reads what it prints at
// 115200 baud, one line per reading:
//
//   123.45    the distance in cm (0 = no echo, nothing in range)
//   BUTTON    the push button was pressed (not used by the wall)
//
// The LEDs show the distance on the board itself; the wall only uses the serial lines.

#define TRIG_PIN 5
#define ECHO_PIN 17


const int buttonPin = 2;
const int ledPin = 6;

// afstandslampjes
const int led13 = 8;
const int led5 = 18;
const int led10 = 4;
const int led15 = 12;
const int led3 = 15;


int buttonState = 0;
int lastButtonState = 0;

void setup() {
Serial.begin(115200);


pinMode(buttonPin, INPUT);
pinMode(ledPin, OUTPUT);


pinMode(TRIG_PIN, OUTPUT);
pinMode(ECHO_PIN, INPUT);

// Afstandslampjes
pinMode(led3, OUTPUT);
pinMode(led5, OUTPUT);
pinMode(led10, OUTPUT);
pinMode(led13, OUTPUT);
pinMode(led15, OUTPUT);
}

void loop() {
// --- KNOP ---
buttonState = digitalRead(buttonPin);
digitalWrite(ledPin, (buttonState == HIGH) ? HIGH : LOW);

// Send button press (only on rising edge)
if (buttonState == HIGH && lastButtonState == LOW) {
Serial.println("BUTTON");
}
lastButtonState = buttonState;

// --- AFSTANDSSENSOR ---
long duration;
float distance;

digitalWrite(TRIG_PIN, LOW);
delayMicroseconds(2);
digitalWrite(TRIG_PIN, HIGH);
delayMicroseconds(10);
digitalWrite(TRIG_PIN, LOW);

duration = pulseIn(ECHO_PIN, HIGH);
distance = duration * 0.034 / 2;

// Send only the distance value
Serial.println(distance);

// --- AFSTANDSLAMPJES ---
digitalWrite(led3, (distance > 3) ? HIGH : LOW);
digitalWrite(led5, (distance > 5) ? HIGH : LOW);
digitalWrite(led10, (distance > 10) ? HIGH : LOW);
digitalWrite(led13, (distance > 13) ? HIGH : LOW);
digitalWrite(led15, (distance > 15) ? HIGH : LOW);

delay(100);
}
