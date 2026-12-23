import { connectLambda } from "@netlify/blobs";
import { refreshLiveIndex } from "../../server/live-index-sync.mjs";

export const handler = async (event) => {
  if (event.blobs) connectLambda(event);
  try {
    const result = await refreshLiveIndex();
    return { statusCode: 200, body: JSON.stringify(result) };
  } catch {
    return { statusCode: 502, body: "Previous live catalogue retained." };
  }
};
