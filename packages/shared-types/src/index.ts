export type * from "./generated";

/** First line the engine prints on stdout. */
export interface EngineHandshake {
  event: "ready";
  port: number;
  token: string;
  version: string;
  pid: number;
}

/** Where a client finds the engine, and the token every request must carry. */
export interface EngineConnection {
  url: string;
  token: string;
}
