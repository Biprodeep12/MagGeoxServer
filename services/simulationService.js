const turf = require("@turf/turf");
const { fetchBusLine } = require("./orsService");

// routeId -> { intervalId, meta, snapshot }
const simulations = new Map();
// Trips being prepared (waiting on the routing provider), so a double click starts only one bus.
const starting = new Map();

const TIME_FORMAT = { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" };
const clock = (ms) => new Date(ms).toLocaleTimeString("en-US", TIME_FORMAT);

function isRunning(routeId) {
  return simulations.has(routeId) || starting.has(routeId);
}

/** The latest position and arrival times of a running bus, for riders who join mid-trip. */
function getSnapshot(routeId) {
  const sim = simulations.get(routeId);
  return sim ? sim.snapshot : null;
}

async function startSimulation(routeDoc, config) {
  const routeId = routeDoc.Route;
  if (simulations.has(routeId)) return simulations.get(routeId).meta;
  if (starting.has(routeId)) return starting.get(routeId);

  const pending = prepareAndRun(routeDoc, config).finally(() => starting.delete(routeId));
  starting.set(routeId, pending);
  return pending;
}

async function prepareAndRun(routeDoc, { io, options = {}, TICK_MS, BUS_SPEED_KMH, ...routing }) {
  const routeId = routeDoc.Route;
  console.log(`[INFO] Starting simulation for route: ${routeId}`);

  // The bus drives the same line riders see on the map.
  const geometry = await fetchBusLine(routeDoc, routing);
  const line = turf.lineString(geometry.coordinates);
  const totalLengthKm = turf.length(line, { units: "kilometers" });

  // Where each stop sits along the line. A stop never comes before the one in front of it.
  let furthest = 0;
  const stops = (routeDoc.busStops || []).map((s, index, all) => {
    let alongKm = turf.nearestPointOnLine(line, turf.point(s.coords), { units: "kilometers" }).properties.location;
    if (index === 0) alongKm = 0;
    if (index === all.length - 1) alongKm = totalLengthKm;
    alongKm = Math.max(alongKm, furthest);
    furthest = alongKm;
    return { stopId: s.stopId, name: s.name, coords: s.coords, alongKm, reached: false, reachedAt: null };
  });

  const speedKmh = options.speedKmh || BUS_SPEED_KMH;
  const stepKm = (speedKmh / 3600) * (TICK_MS / 1000);
  const busId = routeId;
  const meta = { routeId, busId, speedKmh, totalLengthKm, startedAt: new Date() };
  const sim = { intervalId: null, meta, snapshot: null };
  let distanceAlongKm = 0;

  const tick = () => {
    distanceAlongKm = Math.min(totalLengthKm, distanceAlongKm + stepKm);
    const finished = distanceAlongKm >= totalLengthKm;
    const now = Date.now();

    const currentPoint = turf.along(line, distanceAlongKm, { units: "kilometers" });
    const coords = currentPoint.geometry.coordinates;
    const heading = finished ? null : turf.bearing(currentPoint, turf.along(line, Math.min(totalLengthKm, distanceAlongKm + 0.01), { units: "kilometers" }));

    const stopETAs = stops.map((stop) => {
      if (!stop.reached && distanceAlongKm >= stop.alongKm - 0.02) {
        stop.reached = true;
        stop.reachedAt = now;
        io.to(routeId).emit("stopReached", { routeId, busId, stopId: stop.stopId, stopName: stop.name, coords: stop.coords });
      }
      if (stop.reached) return { stopId: stop.stopId, eta: clock(stop.reachedAt), etaSeconds: null, reached: true };
      const etaSeconds = Math.round(((stop.alongKm - distanceAlongKm) / speedKmh) * 3600);
      return { stopId: stop.stopId, eta: clock(now + etaSeconds * 1000), etaSeconds, reached: false };
    });

    sim.snapshot = {
      stops: { routeId, busId, stops: stopETAs, timestamp: now },
      location: { routeId, busId, coords, heading, speedKmh, distanceAlongKm, finished, timestamp: now },
    };
    io.to(routeId).emit("busStopInfo", sim.snapshot.stops);
    io.to(routeId).emit("locationUpdate", sim.snapshot.location);

    if (finished) {
      clearInterval(sim.intervalId);
      simulations.delete(routeId);
      console.log(`[INFO] Simulation finished for route: ${routeId}`);
      io.to(routeId).emit("simulationFinished", { busId, routeId, timestamp: now });
      io.to(routeId).emit("simulationStatus", { routeId, running: false });
    }
  };

  sim.intervalId = setInterval(tick, TICK_MS);
  simulations.set(routeId, sim);
  // Everyone watching the route hears about the new bus, not only whoever started it.
  io.to(routeId).emit("simulationStarted", { routeId, busId });
  io.to(routeId).emit("simulationStatus", { routeId, running: true });
  console.log(`[INFO] Simulation running for route ${routeId} (${totalLengthKm.toFixed(1)} km, ${stops.length} stops)`);
  return meta;
}

function updateBusLocationOnly(routeId, io, payload, BUS_SPEED_KMH) {
  if (!payload.coords || payload.coords.length !== 2) throw new Error("Invalid coordinates");
  const msg = {
    routeId,
    busId: routeId,
    coords: payload.coords,
    speedKmh: payload.speedKmh || BUS_SPEED_KMH,
    manual: true,
    timestamp: Date.now(),
  };
  io.to(routeId).emit("locationUpdate", msg);
  return msg;
}

module.exports = { startSimulation, updateBusLocationOnly, isRunning, getSnapshot };
