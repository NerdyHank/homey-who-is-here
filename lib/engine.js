"use strict";

const PresenceEngine = require("../lib/PresenceEngine");

// Global engine instance (shared across app)
let engine = null;

/**
 * Get or create the global PresenceEngine
 * @param {Homey} homey
 * @returns {PresenceEngine}
 */
function getEngine(homey) {
  if (engine) return engine;

  const interval = homey.settings.get("global_refresh_interval") || 15;

  engine = new PresenceEngine({
    presenceTimeout: 120,
    log: (...args) => homey.log("[PresenceEngine]", ...args),
    onPersonZoneChange: (data) => {
      // Fire Homey Flow triggers
      firePersonZoneTriggers(homey, data);
    },
    onZoneChange: (data) => {
      // Additional zone change handling
    },
  });

  return engine;
}

/**
 * Fire Flow triggers for person zone transitions
 * @param {Homey} homey
 * @param {Object} data
 */
function firePersonZoneTriggers(homey, { personId, personName, prevZone, newZone, event }) {
  try {
    const triggerCard = homey.flow.getTriggerCard(event === "arrived" ? "person_arrived" : "person_left");
    if (triggerCard) {
      triggerCard.trigger({
        person_name: { type: "string", value: personName },
      }).catch((err) => homey.log("Trigger error:", err.message));
    }

    if (event === "arrived" && newZone) {
      const someoneTrigger = homey.flow.getTriggerCard("someone_arrived");
      if (someoneTrigger) {
        someoneTrigger.trigger({}).catch(() => {});
      }
    }

    if (event === "left" && prevZone) {
      const trigger = homey.flow.getTriggerCard("zone_became_empty");
      if (trigger) {
        trigger.trigger({}).catch(() => {});
      }
    }
  } catch (err) {
    homey.log("Error firing flow triggers:", err.message);
  }
}

module.exports = { getEngine };