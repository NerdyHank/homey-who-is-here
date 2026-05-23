# Homey Who Is Here

[![GitHub release](https://img.shields.io/github/v/release/SkyTechNerds/homey-who-is-here?style=flat-square)](https://github.com/SkyTechNerds/homey-who-is-here/releases)
[![License](https://img.shields.io/github/license/SkyTechNerds/homey-who-is-here?style=flat-square)](https://github.com/SkyTechNerds/homey-who-is-here/blob/main/LICENSE)

**Person detection helpers for Homey** — inspired by Home Assistant's `who-is-home` sensor. Tracks which persons are present in which zones and exposes helpers + Flow triggers for automations.

---

## ✨ Features

- 👤 **Person tracking** — BLE, smartphone, smartwatch, any device as a person proxy
- 🏠 **Zone presence** — which persons are currently in which room/zone
- ⏱️ **Timeout-based** — configurable presence timeout (default 120s) before marking someone "away"
- 💬 **Reason string** — why the zone is occupied / empty
- 🔥 **Flow triggers** — `person_arrived`, `person_left`, `someone_arrived`, `zone_became_empty`
- 🔥 **Flow conditions** — `zone_is_occupied`, `person_is_in_zone`, `who_is_here_is`
- ⚡ **Flow actions** — `set_zone_presence`, `clear_zone_presence`
- 🖥️ **Setup wizard** — no YAML required

---

## 🚀 Installation

### Manual

1. Download or clone this repository
2. Open the [Homey Developer Tools](https://developer.athom.com/)
3. **Apps → Import App** → select `app.json`
4. Click **Install** to deploy to your Homey

---

## ⚙️ Setup

### Step 1 — Add Person Trackers

1. **Devices → Add Device**
2. Select **Person Tracker**
3. Enter the person's name (e.g. `Christian`)
4. Select the device that represents this person (phone, watch, BLE tag)
5. Set presence timeout (default 120s — how long without activity before "away")

Repeat for each household member.

### Step 2 — Add Zone Presence Devices

1. **Devices → Add Device**
2. Select **Zone Presence**
3. Pick the Homey zone to track (e.g. `Arbeitszimmer Christian`)

Each zone device exposes two capabilities:
- `who_is_here` — comma-separated list of present persons, or `"nobody"`
- `who_is_here_reason` — human-readable explanation

---

## 📐 Architecture

```
lib/
  PresenceEngine.js   — Pure zone/person tracking logic (no Homey dependency)
  engine.js           — Homey integration layer (Flow triggers, app lifecycle)
app.js                — App init, zone registration, interval management
drivers/
  zone-presence/      — Zone presence device driver
  person-tracker/     — Person tracker device driver
```

**PresenceEngine** maintains:
- Which persons are in which zones
- Per-person `lastSeen` timestamps
- Automatic timeout-based "away" detection

---

## 🔥 Flow Examples

### When Christian arrives in Arbeitszimmer → lights on (if dark)

```
IF  Zone Presence → Person is in zone (zone: Arbeitszimmer Christian, person: Christian)
AND Solar Integration → Sun is below horizon
THEN Philips Hue → Turn on Arbeitszimmer lights
```

### When Arbeitszimmer becomes empty → lights off

```
IF  Zone Presence → Zone became empty (zone: Arbeitszimmer Christian)
THEN Philips Hue → Turn off Arbeitszimmer lights
```

### When someone (anyone) arrives after dark → welcome light

```
IF  Zone Presence → Someone arrived in zone (zone: Wohnzimmer)
AND Sun → Sun is below horizon
THEN Philips Hue → Set lights to warm white, brightness 80%
```

### Only if Christian is NOT home → enable away mode

```
IF  Zone Presence → Zone is occupied (zone: Haus)
AND Zone Presence → Zone is empty (zone: Einfahrt)
THEN Home Assistant → Set away mode
```

### Presence check in condition

```
IF  Zone Presence → Who is here equals (zone: Arbeitszimmer Christian, person: Christian)
AND Time → Time is between 22:00 and 07:00
THEN Philips Hue → Night light mode, 5% brightness
```

---

## 🛠️ Automation: Licht an wenn Christian im Arbeitszimmer + dunkel

### Prerequisites

1. **Install** this app (Who Is Here)
2. **Install** [Homey Soft Presence](https://github.com/SkyTechNerds/homey-soft-presence) — or use any presence sensor
3. **Add Zone Presence device** for `Arbeitszimmer Christian`
4. **Add Person Tracker** for `Christian`
5. Have a **sun/solar integration** (Homey has built-in Sun Position app)
6. Have **lights** controllable via Homey

### Flow 1: Licht an bei Anwesenheit + Dunkelheit

```
Trigger:
  Zone Presence → Person is in zone
    zone:  Arbeitszimmer Christian
    person: Christian

Conditions (ALL must be true):
  ☀ Sun is below horizon         ← (Homey Sun Position app)
  OR
  🌑 Blinds are down             ← (cover entity, position < 20%)

Action:
  💡 Philips Hue / Light → Turn on
  OR
  💡 Set light to warm white, brightness 80%
```

### Flow 2: Licht aus bei Abwesenheit

```
Trigger:
  Zone Presence → Zone became empty
    zone: Arbeitszimmer Christian

Action:
  💡 Philips Hue / Light → Turn off
```

### Flow 3: Anwesenheits-Helper in Home Assistant setzen

If you want to mirror the zone presence to Home Assistant:

```
Trigger:
  Zone Presence → Person is in zone
    zone: Arbeitszimmer Christian
    person: Christian

Action:
  🌐 HTTP Request → POST to HA API
    URL: http://homeassistant:8123/api/states/input_boolean.arbeitszimmer_christian_is_here
    Headers: Authorization: Bearer <HA_TOKEN>
             Content-Type: application/json
    Body: {"state": "on", "attributes": {"friendly_name": "Arbeitszimmer Christian Is Here"}}
```

Then in Home Assistant automations:

```yaml
automation:
  - alias: "AZ Licht an — Christian da + dunkel"
    trigger:
      - platform: state
        entity_id: input_boolean.arbeitszimmer_christian_is_here
        to: 'on'
    condition:
      - condition: or
        conditions:
          - condition: sun
            after: sunset
            after_offset: "-00:30"
          - condition: numeric_state
            entity_id: cover.arbeitszimmer_blinds
            below: 20
    action:
      - service: light.turn_on
        target:
          entity_id: light.arbeitszimmer
        data:
          brightness_pct: 80
          color_name: warmwhite
```

---

## 📋 API Reference

### Capabilities

| Capability | Type | Description |
|------------|------|-------------|
| `who_is_here` | string | Comma-separated person names, or `"nobody"` |
| `who_is_here_reason` | string | Why the zone is occupied / empty |

### Settings per Zone Device

| Setting | Type | Description |
|---------|------|-------------|
| `zone_id` | string | Homey zone ID to track |
| `zone_name` | string | Display name |
| `tracked_persons` | JSON array | Device IDs to track in this zone |

### Settings per Person Tracker Device

| Setting | Type | Description |
|---------|------|-------------|
| `person_name` | string | Display name |
| `device_id` | string | Device ID to track |
| `presence_timeout` | number | Seconds before marking "away" |

---

## 🐛 Issues & Support

[Open an issue](https://github.com/SkyTechNerds/homey-who-is-here/issues)

---

## 📄 License

MIT — [SkyTechNerds](https://github.com/SkyTechNerds)