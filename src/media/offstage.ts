/** Only a browser needs its players readied by a tap (`offstage.web.ts`). */
export function readyOnTaps(): () => void {
  return () => {};
}
