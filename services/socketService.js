const { startSimulation, updateBusLocationOnly, isRunning, getSnapshot } = require("./simulationService");
const RouteModel = require("../models/BusRouteInfo");

const isRouteId = (value) => typeof value === "string" && /^[\w-]{1,20}$/.test(value);

function setupSockets(io, config) {
  io.on("connection", (socket) => {
    console.log("[INFO] Socket connected:", socket.id);

    socket.on("subscribe", (routeId) => {
      if (!isRouteId(routeId)) return;
      socket.join(routeId);
      // Tell the newcomer straight away whether a bus is out, and where it is.
      socket.emit("simulationStatus", { routeId, running: isRunning(routeId) });
      const snapshot = getSnapshot(routeId);
      if (snapshot) {
        socket.emit("busStopInfo", snapshot.stops);
        socket.emit("locationUpdate", snapshot.location);
      }
    });

    socket.on("unsubscribe", (routeId) => {
      if (isRouteId(routeId)) socket.leave(routeId);
    });

    socket.on("startSimulation", async (payload) => {
      const routeId = payload && payload.routeId;
      try {
        if (!isRouteId(routeId)) throw new Error("Invalid route");
        const routeDoc = await RouteModel.findOne({ Route: routeId }).lean();
        if (!routeDoc) throw new Error("Route not found");
        await startSimulation(routeDoc, { ...config, io });
        socket.emit("simulationStarted", { routeId, busId: routeId });
      } catch (err) {
        console.error(`[ERROR] Failed to start simulation for route ${routeId}:`, err.message || err);
        socket.emit("error", { message: err.message || "Could not start the bus" });
      }
    });

    socket.on("updateBusLocation", (payload) => {
      const { routeId, coords, speedKmh } = payload || {};
      try {
        if (!isRouteId(routeId)) throw new Error("Invalid route");
        socket.emit("ok", updateBusLocationOnly(routeId, io, { coords, speedKmh }, config.BUS_SPEED_KMH));
      } catch (err) {
        socket.emit("error", { message: err.message });
      }
    });

    socket.on("disconnect", () => console.log("[INFO] Socket disconnected:", socket.id));
  });
}

module.exports = { setupSockets };
