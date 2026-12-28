import { type StressInput, type StressReply, stress } from "./resilience";

self.onmessage = ({ data }: MessageEvent<StressInput>) => {
  let result: StressReply;
  try {
    result = { rows: stress(data) };
  } catch (e) {
    result = { error: e instanceof Error ? e.message : "Не удалось проверить перекрытия." };
  }
  self.postMessage(result);
};
