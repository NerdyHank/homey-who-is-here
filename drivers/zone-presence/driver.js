"use strict";

const Homey = require("homey");
const { getEngine } = require("../../lib/engine");

class ZonePresenceDriver extends Homey.Driver {
  async onInit() {
    this.log("ZonePresenceDriver initialized");
    this._registerFlowCards();
  }

  onPairListDevices() {
    // Return existing zone-presence devices + a "Add new zone" option
    return [
      {
        name: "Arbeitszimmer Christian (Zone)",
        data: { id: "zone-presence:arbeitszimmer-christian" },
      },
      {
        name: "Wohnzimmer (Zone)",
        data: { id: "zone-presence:wohnzimmer" },
      },
    ];
  }

  async onPair(session) {
    let selectedZone = null;

    session.setHandler("list_zones", async () => {
      const zones = await this.homey.zones.getZones();
      return zones.map((z) => ({ id: z.id, name: z.name }));
    });

    session.setHandler("select_zone", async (zoneId) => {
      const zones = await this.homey.zones.getZones();
      selectedZone = zones.find((z) => z.id === zoneId);
      if (!selectedZone) throw new Error("Zone not found: " + zoneId);
      return { done: true, zoneId: selectedZone.id, zoneName: selectedZone.name };
    });

    session.setHandler("done", async () => {
      if (!selectedZone) throw new Error("No zone selected");
      const engine = getEngine(this.homey);
      engine.registerZone(selectedZone.id, selectedZone.name);

      const device = await this.homey.devices.createDevice({
        name: `Zone: ${selectedZone.name}`,
        driver: "zone-presence",
        settings: { zone_id: selectedZone.id, zone_name: selectedZone.name },
      });

      // Start tracking for this device
      this._startZoneDevice(device);

      return { done: true, deviceId: device.id };
    });
  }

  async onDeviceUninit(device) {
    // Stop interval
    const intervals = this._app?._zoneIntervals || new Map();
    const handle = intervals.get(device.id);
    if (handle) {
      clearInterval(handle);
      intervals.delete(device.id);
    }
  }

  _startZoneDevice(device) {
    const zoneId = device.getSettings().zone_id;
    const engine = getEngine(this.homey);
    const interval = this.homey.settings.get("global_refresh_interval") || 15;

    // Register zone in engine if not already
    const zoneName = device.getSettings().zone_name || zoneId;
    engine.registerZone(zoneId, zoneName);

    // Tick to update capabilities
    const handle = setInterval(async () => {
      try {
        const summary = engine.getZoneSummary(zoneId);
        await device.setCapabilityValue("who_is_here", summary.whoIsHere);
        await device.setCapabilityValue("who_is_here_reason", summary.reason);
      } catch (err) {
        this.log("Zone tick error:", err.message);
      }
    }, interval * 1000);

    if (!this._app) this._app = this.homey;
    if (!this._app._zoneIntervals) this._app._zoneIntervals = new Map();
    this._app._zoneIntervals.set(device.id, handle);
  }

  _registerFlowCards() {
    const trigger = this.homey.flow.getTriggerCard("specific_person_in_zone");
    if (trigger) {
      trigger
        .registerRunListener(async (args, state) => {
          const engine = getEngine(this.homey);
          const zoneId = args.zone.getSettings().zone_id;
          const who = engine.getWhoIsHere(zoneId);
          return who.some((p) => p.name === args.person_name);
        })
        .registerArgumentAutocompleteListener("person_name", async (query, args) => {
          const engine = getEngine(this.homey);
          const names = Object.values(engine._persons).map((p) => p.name);
          return names.filter((n) => n.toLowerCase().includes(query.toLowerCase())).map((n) => ({ name: n }));
        });
    }

    const condition = this.homey.flow.getConditionCard("who_is_here_is");
    if (condition) {
      condition
        .registerRunListener(async (args, state) => {
          const engine = getEngine(this.homey);
          const zoneId = args.zone.getSettings().zone_id;
          const who = engine.getWhoIsHere(zoneId);
          return who.some((p) => p.name === args.person_name);
        })
        .registerArgumentAutocompleteListener("person_name", async (query, args) => {
          const engine = getEngine(this.homey);
          const names = Object.values(engine._persons).map((p) => p.name);
          return names.filter((n) => n.toLowerCase().includes(query.toLowerCase())).map((n) => ({ name: n }));
        });
    }

    const clearAction = this.homey.flow.getActionCard("clear_zone_presence");
    if (clearAction) {
      clearAction.registerRunListener(async (args) => {
        const engine = getEngine(this.homey);
        const zoneId = args.zone.getSettings().zone_id;
        // Force all persons in this zone to "leave"
        const who = engine.getWhoIsHere(zoneId);
        for (const p of who) {
          engine.reportActivity(p.personId, null);
        }
      });
    }
  }
}

module.exports = ZonePresenceDriver;