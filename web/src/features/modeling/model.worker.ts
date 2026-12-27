import { type ModelRequest, type Reply, simulate } from "./model";

self.onmessage = (event: MessageEvent<ModelRequest>) => {
  let result: Reply;
  try {
    result = simulate(event.data);
  } catch (e) {
    result = { error: e instanceof Error ? e.message : "Не удалось выполнить расчёт." };
  }
  self.postMessage(result);
};
