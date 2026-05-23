"use strict";

/**
 * PresenceEngine — pure tracking logic, no Homey dependency
 * Tracks which persons are in which zones based on device activity.
 *
 * Zones are tracked by their Homey zone objects (id, name).
 * Persons are tracked by their device IDs.
 *
 * State shape:
 * {
 *   zones: { [zoneId]: { name, persons: Set<personId>, lastActivity: Map<personId, timestamp> } },
 *   persons: { [personId]: { name, currentZoneId, lastSeen } },
 * }
 */

const PRESENCE_TIMEOUT_MS = (timeoutSec) => timeoutSec * 1000;

class PresenceEngine {
  constructor(options = {}) {
    this._timeout = options.presenceTimeout || 120;
    this._onPersonZoneChange = options.onPersonZoneChange || null;
    this._onZoneChange = options.onZoneChange || null;
    this._log = options.log || (() => {});

    this._zones = {};      // { [zoneId]: { name, persons: Set, lastActivity: Map } }
    this._persons = {};    // { [personId]: { name, currentZoneId, lastSeen } }
  }

  // ─── Public API ─────────────────────────────────────────────────────────────

  /**
   * Register a zone
   * @param {string} zoneId
   * @param {string} name
   */
  registerZone(zoneId, name) {
    if (!this._zones[zoneId]) {
      this._zones[zoneId] = { name, persons: new Set(), lastActivity: new Map() };
    }
  }

  /**
   * Register a person device
   * @param {string} personId  — device ID
   * @param {string} name
   */
  registerPerson(personId, name) {
    if (!this._persons[personId]) {
      this._persons[personId] = { name, currentZoneId: null, lastSeen: null };
    }
  }

  /**
   * Report activity from a person's device
   * @param {string} personId
   * @param {string} zoneId  — current zone the device is in
   */
  reportActivity(personId, zoneId) {
    const now = Date.now();
    const person = this._persons[personId];
    if (!person) return;

    const prevZone = person.currentZoneId;
    person.lastSeen = now;
    person.currentZoneId = zoneId;

    // Update zone's last activity
    if (zoneId && this._zones[zoneId]) {
      this._zones[zoneId].lastActivity.set(personId, now);
    }

    // Check if person moved zones
    if (prevZone !== zoneId) {
      if (prevZone && this._zones[prevZone]) {
        this._zones[prevZone].persons.delete(personId);
        this._firePersonZoneChange(personId, prevZone, zoneId, "left");
      }
      if (zoneId && this._zones[zoneId]) {
        this._zones[zoneId].persons.add(personId);
        this._firePersonZoneChange(personId, prevZone, zoneId, "arrived");
      }
      this._fireZoneChange(prevZone, zoneId);
    }
  }

  /**
   * Tick — mark stale persons as away
   * Call this every refresh interval.
   * @returns {Object} change summary
   */
  tick() {
    const now = Date.now();
    const changes = { leftZones: [], becameEmpty: [] };

    for (const [personId, person] of Object.entries(this._persons)) {
      if (!person.lastSeen) continue;

      const elapsed = now - person.lastSeen;
      const prevZone = person.currentZoneId;

      if (elapsed > PRESENCE_TIMEOUT_MS(this._timeout) && prevZone !== null) {
        // Mark as away
        if (prevZone && this._zones[prevZone]) {
          this._zones[prevZone].persons.delete(personId);
          this._zones[prevZone].lastActivity.delete(personId);
          changes.leftZones.push({ personId, zoneId: prevZone });
        }
        person.currentZoneId = null;

        // Fire zone became empty?
        if (prevZone && this._zones[prevZone] && this._zones[prevZone].persons.size === 0) {
          changes.becameEmpty.push(prevZone);
        }

        this._firePersonZoneChange(personId, prevZone, null, "away");
        this._fireZoneChange(prevZone, null);
      }
    }

    return changes;
  }

  /**
   * Get who is in a specific zone
   * @param {string} zoneId
   * @returns {Array<{personId, name, lastSeen}>}
   */
  getWhoIsHere(zoneId) {
    const zone = this._zones[zoneId];
    if (!zone) return [];
    return Array.from(zone.persons).map(id => ({
      personId: id,
      name: this._persons[id]?.name || id,
      lastSeen: this._persons[id]?.lastSeen || null,
    }));
  }

  /**
   * Get a summary for a zone device
   * @returns {{whoIsHere: string, reason: string, occupied: boolean}}
   */
  getZoneSummary(zoneId) {
    const zone = this._zones[zoneId];
    if (!zone || zone.persons.size === 0) {
      return { whoIsHere: "nobody", reason: "no devices detected", occupied: false };
    }

    const persons = this.getWhoIsHere(zoneId);
    const names = persons.map(p => p.name);
    const whoIsHere = names.join(", ");
    const reason = `${persons.length} device${persons.length > 1 ? "s" : ""} active: ${whoIsHere}`;

    return { whoIsHere, reason, occupied: true };
  }

  /**
   * Check if a specific person is in a zone
   */
  isPersonInZone(personId, zoneId) {
    const zone = this._zones[zoneId];
    if (!zone) return false;
    return zone.persons.has(personId);
  }

  /**
   * Check if zone is occupied
   */
  isZoneOccupied(zoneId) {
    const zone = this._zones[zoneId];
    return !!(zone && zone.persons.size > 0);
  }

  getPersonInfo(personId) {
    return this._persons[personId] || null;
  }

  getState() {
    return {
      zones: Object.fromEntries(
        Object.entries(this._zones).map(([id, z]) => [
          id,
          { name: z.name, persons: Array.from(z.persons), count: z.persons.size },
        ])
      ),
      persons: this._persons,
    };
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  _firePersonZoneChange(personId, prevZone, newZone, event) {
    if (!this._onPersonZoneChange) return;
    try {
      this._onPersonZoneChange({
        personId,
        personName: this._persons[personId]?.name || personId,
        prevZone,
        newZone,
        event,
        now: Date.now(),
      });
    } catch (e) { this._log("onPersonZoneChange error:", e.message); }
  }

  _fireZoneChange(prevZone, newZone) {
    if (!this._onZoneChange) return;
    try {
      this._onZoneChange({ prevZone, newZone });
    } catch (e) { this._log("onZoneChange error:", e.message); }
  }
}

module.exports = PresenceEngine;