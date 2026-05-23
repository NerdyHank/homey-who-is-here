"use strict";

const Homey = require("homey");
const { getEngine } = require("./lib/engine");

class WhoIsHereApp extends Homey.App {
  /** @type {Map<string, any>} zone device id → interval handle */
  _zoneIntervals = new Map();

  async onInit() {
    this.log("Who Is Here app initializing...");

    // Initialize presence engine
    const engine = getEngine(this.homey);

    // Register all zones from Homey
    await this._registerHomeyZones();

    // Register all person devices
    await this._registerPersonDevices();

    // Start zone presence tracking for all zone-presence devices
    await this._startAllZoneDevices();

    // Register flow card listeners
    this._registerFlowCards();

    // Global settings change handler
    this.homey.settings.on("set", (key) => {
      if (key === "global_refresh_interval") {
        this.log("Refresh interval changed:", this.homey.settings.get(key));
      }
    });

    this.log("Who Is Here app ready");
  }

  // ─── Zone Registration ─────────────────────────────────────────────────────

  async _registerHomeyZones() {
    const engine = getEngine(this.homey);
    try {
      const zones = await this.homey.zones.getZones();
      for (const zone of zones) {
        engine.registerZone(zone.id, zone.name);
        this.log("Registered zone:", zone.name, zone.id);
      }
    } catch (err) {
      this.log("Error registering zones:", err.message);
    }
  }

  async _registerPersonDevices() {
    const engine = getEngine(this.homey);
    try {
      const devices = await this.homey.devices.getDevices();
      for (const [id, dev] of Object.entries(devices)) {
        // Auto-register any device that acts like a person tracker
        const settings = dev.getSettings ? dev.getSettings() : {};
        if (settings.person_name && settings.device_id) {
          engine.registerPerson(id, settings.person_name);
        }
      }
    } catch (err) {
      this.log("Error registering persons:", err.message);
    }
  }

  // ─── Zone Presence Device Management ────────────────────────────────────────

  async _startAllZoneDevices() {
    const engine = getEngine(this.homey);
    const devices = await this.homey.devices.getDevices();
    for (const [id, dev] of Object.entries(devices)) {
      if (dev.driverId === "zone-presence") {
        this._startZoneDevice(dev);
      }
    }
  }

  _startZoneDevice(device) {
    const zoneId = device.getSettings().zone_id;
    if (!zoneId) return;

    const engine = getEngine(this.homey);
    const zoneName = device.getSettings().zone_name || zoneId;
    engine.registerZone(zoneId, zoneName);

    const interval = this.homey.settings.get("global_refresh_interval") || 15;

    // Tick every refresh interval
    const intervalHandle = setInterval(async () => {
      try {
        const summary = engine.getZoneSummary(zoneId);
        await device.setCapabilityValue("who_is_here", summary.whoIsHere);
        await device.setCapabilityValue("who_is_here_reason", summary.reason);
      } catch (err) {
        this.log("Zone tick error:", err.message);
      }
    }, interval * 1000);

    this._zoneIntervals.set(device.id, intervalHandle);
    this.log("Started zone tracking for:", zoneName);
  }

  _stopZoneDevice(deviceId) {
    const handle = this._zoneIntervals.get(deviceId);
    if (handle) {
      clearInterval(handle);
      this._zoneIntervals.delete(deviceId);
    }
  }

  // ─── Presence Reporting (called by Person Tracker devices) ─────────────────

  async reportPersonActivity(personDeviceId, currentZoneId) {
    const engine = getEngine(this.homey);
    engine.reportActivity(personDeviceId, currentZoneId);
  }

  // ─── Flow Cards ─────────────────────────────────────────────────────────────

  _registerFlowCards() {
    // Trigger: specific person arrived
    const personArrivedTrigger = this.homey.flow.getTriggerCard("person_arrived");
    if (personArrivedTrigger) {
      personArrivedTrigger.registerRunListener(async (args, state) => {
        return args.person_name === state.person_name;
      });
    }

    // Trigger: someone arrived
    const someoneArrivedTrigger = this.homey.flow.getTriggerCard("someone_arrived");
    if (someoneArrivedTrigger) {
      someoneArrivedTrigger.registerRunListener(async (args, state) => {
        return true;
      });
    }

    // Trigger: zone became empty
    const becameEmptyTrigger = this.homey.flow.getTriggerCard("zone_became_empty");
    if (becameEmptyTrigger) {
      becameEmptyTrigger.registerRunListener(async (args, state) => {
        const engine = getEngine(this.homey);
        const zoneId = args.zone.getSettings().zone_id;
        return !engine.isZoneOccupied(zoneId);
      });
    }

    // Condition: zone is occupied
    const zoneOccupiedCondition = this.homey.flow.getConditionCard("zone_is_occupied");
    if (zoneOccupiedCondition) {
      zoneOccupiedCondition.registerRunListener(async (args, state) => {
        const engine = getEngine(this.homey);
        const zoneId = args.zone.getSettings().zone_id;
        return engine.isZoneOccupied(zoneId);
      });
    }

    // Condition: person is in zone
    const personInZoneCondition = this.homey.flow.getConditionCard("person_is_in_zone");
    if (personInZoneCondition) {
      personInZoneCondition
        .registerRunListener(async (args, state) => {
          const engine = getEngine(this.homey);
          const zoneId = args.zone.getSettings().zone_id;
          // Find person by name
          const devices = await this.homey.devices.getDevices();
          for (const [id, dev] of Object.entries(devices)) {
            const settings = dev.getSettings ? dev.getSettings() : {};
            if (settings.person_name === args.person_name) {
              return engine.isPersonInZone(id, zoneId);
            }
          }
          return false;
        })
        .registerArgumentAutocompleteListener("person_name", async (query, args) => {
          const engine = getEngine(this.homey);
          const persons = Object.values(engine._persons).map(p => p.name);
          return persons.filter((n) => n.toLowerCase().includes(query.toLowerCase())).map((n) => ({ name: n }));
        });
    }

    // Action: set zone presence
    const setPresenceAction = this.homey.flow.getActionCard("set_zone_presence");
    if (setPresenceAction) {
      setPresenceAction
        .registerRunListener(async (args) => {
          const engine = getEngine(this.homey);
          const zoneId = args.zone.getSettings().zone_id;
          // Find person device by name
          const devices = await this.homey.devices.getDevices();
          for (const [id, dev] of Object.entries(devices)) {
            const settings = dev.getSettings ? dev.getSettings() : {};
            if (settings.person_name === args.person_name) {
              engine.reportActivity(id, zoneId);
            }
          }
        })
        .registerArgumentAutocompleteListener("person_name", async (query, args) => {
          const engine = getEngine(this.homey);
          const persons = Object.values(engine._persons).map((p) => p.name);
          return persons.filter((n) => n.toLowerCase().includes(query.toLowerCase())).map((n) => ({ name: n }));
        });
    }
  }
}

module.exports = WhoIsHereApp;