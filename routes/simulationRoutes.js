const express = require("express");
const router = express.Router();
const RouteModel = require("../models/BusRouteInfo");
const { startSimulation, updateBusLocationOnly, isRunning } = require("../services/simulationService");

module.exports = (io, config) => {
  router.get("/:routeId/status", (req, res) => {
    res.json({ ok: true, routeId: req.params.routeId, running: isRunning(req.params.routeId) });
  });

  router.post("/:routeId/start", async (req, res) => {
    try {
      const routeDoc = await RouteModel.findOne({ Route: req.params.routeId }).lean();
      if (!routeDoc) return res.status(404).json({ ok: false, error: "Route not found" });
      const meta = await startSimulation(routeDoc, { ...config, io });
      res.json({ ok: true, meta });
    } catch (err) {
      console.error(`[ERROR] Failed to start simulation for route ${req.params.routeId}:`, err.message || err);
      res.status(500).json({ ok: false, error: "Could not start the bus" });
    }
  });

  router.post("/:routeId/location", (req, res) => {
    try {
      const { coords, speedKmh } = req.body || {};
      if (!coords || coords.length !== 2) return res.status(400).json({ ok: false, error: "coords required" });
      res.json({ ok: true, emitted: updateBusLocationOnly(req.params.routeId, io, { coords, speedKmh }, config.BUS_SPEED_KMH) });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  return router;
};
