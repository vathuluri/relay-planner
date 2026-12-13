import { getStore } from "@netlify/blobs";
import { createMobileScheduleHandler } from "../../server/mobile-auth.mjs";
export default createMobileScheduleHandler({
  identityOrigin: "https://relay-planner.netlify.app",
  getStore: () => getStore({ name: "relay-schedules", consistency: "strong" }),
});
