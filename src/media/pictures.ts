// Pictures made small enough to send, and kept on this device. Anime snippets draw in the web app
// (pictures.web.ts); the phone app doesn't yet.

export async function pictureData(_source: Blob | string, _longest: number, _quality = 0.88): Promise<string> {
  throw new Error('Drawing runs in the web app for now.');
}

/** Keeps a drawing on this device. `thumb`: a tiny copy that can live with the project itself. */
export async function keepPicture(_dataUrl: string, _opts: { thumb?: boolean } = {}): Promise<{ mediaId: string; thumb?: string }> {
  throw new Error('Drawing runs in the web app for now.');
}
