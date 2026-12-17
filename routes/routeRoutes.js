const express = require("express");
const router = express.Router();
const RouteModel = require("../models/BusRouteInfo");
const { fetchBusLine } = require("../services/orsService");

module.exports = (config) => {
  router.get("/:routeId/geojson", async (req, res) => {
    try {
      const routeDoc = await RouteModel.findOne({ Route: req.params.routeId }).lean();
      if (!routeDoc) return res.status(404).json({ ok: false, error: "Route not found" });
      const geometry = await fetchBusLine(routeDoc, config);
      res.json({ ok: true, geometry });
    } catch (err) {
      console.error(`[ERROR] Failed to fetch geojson for route ${req.params.routeId}:`, err.message || err);
      res.status(502).json({ ok: false, error: "Could not load the route geometry" });
    }
  });

  return router;
};
