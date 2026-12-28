import { T } from '../T';

/**
 * The line sung over a shot and what happens in it. The line comes first, because the shot is made for it. In
 * nonstop action (`wild`) what happens comes first, and the line is only what's playing over it.
 */
export function ShotWords({ line, beat, wild, dim }: { line?: string; beat: string; wild?: boolean; dim?: boolean }) {
  const sung = line ? (
    <T v={wild ? 'caption' : 'label'} c={dim || wild ? 'ash' : 'chalk'} numberOfLines={3}>
      {`“${line}”`}
    </T>
  ) : null;
  const happens = (
    <T v={wild ? 'label' : 'body'} c={dim ? 'ash' : line && !wild ? 'smoke' : 'chalk'}>
      {beat}
    </T>
  );
  return wild ? (
    <>
      {happens}
      {sung}
    </>
  ) : (
    <>
      {sung}
      {happens}
    </>
  );
}
