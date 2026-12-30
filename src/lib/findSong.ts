/**
 * Said to somebody who opened their files and came back without a song. It's almost never lost: it's in a text or an email,
 * and a browser can only open what's been saved.
 */
export function whereSongsAre(ua: string): string {
  if (/iPhone|iPad|iPod/i.test(ua)) return "Can't find it? In a text, an email or Voice Memos, share it and tap Save to Files. Then it's in there.";
  if (/Android/i.test(ua)) return "Can't find it? If it's in a text or an email, download it first. Then it's in there.";
  return "Can't find it? It has to be saved on this computer: an MP3, WAV or M4A.";
}
