import { getStore } from "@netlify/blobs";
import {
  passageRequest,
  reservePassageBudget,
} from "../../server/passage-assist.mjs";
export default async (request, context) => {
  const response = await passageRequest(request, {
    ip: context.ip,
    reserve: () =>
      reservePassageBudget(
        getStore({
          name: "mlibrary-reading-ai-budget-v1",
          consistency: "strong",
        }),
      ),
  });
  response.headers.set("X-MLibrary-Function", "passage-assist");
  return response;
};
