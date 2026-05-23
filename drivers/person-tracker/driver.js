"use strict";

const Homey = require("homey");
const { getEngine } = require("../../lib/engine");

class PersonTrackerDriver extends Homey.Driver {
  async onInit() {
    this.log("PersonTrackerDriver initialized");
  }

  onPairListDevices() {
    return [];
  }

  async onPair(session) {
    let personConfig = {};

    session.setHandler("showView", async (viewId) => {
      if (viewId === "loading") await session.next();
    });

    session.setHandler("select_person_device", async (data) => {
      personConfig.device_id = data.device_id;
      personConfig.person_name = data.person_name || "Person";
      return { done: false, nextStep: 2 };
    });

    session.setHandler("configure", async (data) => {
      personConfig = { ...personConfig, ...data };
      return { done: true };
    });

    session.setHandler("done", async () => {
      const engine = getEngine(this.homey);
      engine.registerPerson(personConfig.device_id, personConfig.person_name || "Person");

      const device = await this.homey.devices.createDevice({
        name: personConfig.person_name || "Person Tracker",
        driver: "person-tracker",
        settings: {
          device_id: personConfig.device_id,
          person_name: personConfig.person_name || "Person",
          presence_timeout: personConfig.presence_timeout || 120,
        },
      });

      return { done: true, deviceId: device.id };
    });
  }
}

module.exports = PersonTrackerDriver;