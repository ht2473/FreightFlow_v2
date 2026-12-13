import { useEffect, useState } from "react";
import { toast } from "./ui/toast";

const defaults = { fold: false, density: "standard", motion: false, history: true };
type Options = typeof defaults;
function read(key: string): Options {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
  } catch {
    return defaults;
  }
}
export function useWorkspace(id: string | undefined) {
  const key = "ff.workspace." + id;
  const [prefs, setPrefs] = useState(() => read(key));
  useEffect(() => {
    const sync = () => setPrefs(read(key));
    sync();
    window.addEventListener("ff-workspace", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("ff-workspace", sync);
      window.removeEventListener("storage", sync);
    };
  }, [key]);
  function change(patch: Partial<Options>) {
    try {
      localStorage.setItem(key, JSON.stringify({ ...read(key), ...patch }));
      window.dispatchEvent(new Event("ff-workspace"));
    } catch {
      toast.error("Браузер запрещает сохранять настройки");
    }
  }
  return { prefs, change, reset: () => change(defaults) };
}
export function keepHistory(id: string) {
  return read("ff.workspace." + id).history;
}
