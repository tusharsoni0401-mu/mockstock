import { useEffect, useRef, useState } from "react";

type Dir = "pos" | "neg";

/**
 * Returns an auto-clearing CSS class ("flash-pos" / "flash-neg") that turns on
 * for ~600ms whenever `value` changes, then clears itself. Direction defaults to
 * the sign of the delta; pass `getDir` to override (e.g. book rows). Rapid
 * changes reset the timer rather than stacking. The duration matches --dur-flash.
 */
export function useFlash(
  value: number | null | undefined,
  getDir?: (prev: number, next: number) => Dir,
): string {
  const prev = useRef<number | null | undefined>(value);
  const [cls, setCls] = useState("");

  useEffect(() => {
    const p = prev.current;
    prev.current = value;
    if (p == null || value == null || value === p) return;
    const dir: Dir = getDir ? getDir(p, value) : value > p ? "pos" : "neg";
    setCls(dir === "pos" ? "flash-pos" : "flash-neg");
    const id = setTimeout(() => setCls(""), 600);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return cls;
}
