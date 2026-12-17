require("dotenv").config();

const DEFAULT_ORIGINS = ["http://localhost:3000", "https://mapgoex.vercel.app"];

const config = {
  PORT: process.env.PORT || 8000,
  MONGODB_URI: process.env.MONGODB_URI,
  ORS_API_KEY: process.env.ORS_API_KEY,
  ORS_BASE_URL: process.env.ORS_BASE_URL || "https://api.heigit.org/openrouteservice",
  TICK_MS: parseInt(process.env.TICK_MS || "1000", 10),
  BUS_SPEED_KMH: parseFloat(process.env.BUS_SPEED_KMH || "40"),
  // Comma-separated list of web origins allowed to connect, on top of the defaults.
  ALLOWED_ORIGINS: [...DEFAULT_ORIGINS, ...(process.env.ALLOWED_ORIGINS || "").split(",").map((o) => o.trim()).filter(Boolean)],
};

if (!config.MONGODB_URI) {
  console.error("[ERROR] MONGODB_URI not set in environment variables");
  process.exit(1);
}
if (!config.ORS_API_KEY) {
  console.warn("[WARN] ORS_API_KEY not set. Routes will come from the public OSRM server instead.");
}

module.exports = config;
