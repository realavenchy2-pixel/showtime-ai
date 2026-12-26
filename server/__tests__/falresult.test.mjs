import { describe, expect, it } from 'vitest';

import { createBroll } from '../src/broll.mjs';
import { createUpscale } from '../src/upscale.mjs';

// How a job on fal ends when it doesn't end well. It's COMPLETED either way, so what matters is that a job
// that was refused is said to have failed (its money goes back, and the next try is a new job) and that a bad
// moment on the line is not.

const id = (kind, where) => `${kind}:${btoa(JSON.stringify([`https://queue.fal.run/x/requests/${where}/status`, `https://queue.fal.run/x/requests/${where}`])).replace(/=+$/, '')}`;
const answers = (status, result) => async (url) => {
  const [body, code = 200] = String(url).endsWith('/status') ? [status] : result;
  return Response.json(body, { status: code });
};
const listed = (msg, type) => ({ detail: [{ loc: ['body', 'prompt'], msg, type, input: 'x' }] });
const DONE = { status: 'COMPLETED' };

const ways = [
  ['a cutaway or an anime shot', (fetch) => createBroll({ falKey: 'k', fetch }).status(id('f', 'a')), { video: { url: 'https://v3.fal.media/a.mp4' } }],
  ['sound', (fetch) => createBroll({ falKey: 'k', fetch }).sfxStatus(id('f', 'a')), { audio: [{ url: 'https://v3.fal.media/a.mp4' }] }],
  ['a changed part', (fetch) => createBroll({ falKey: 'k', fetch }).fillStatus(id('f', 'a')), { video: { url: 'https://v3.fal.media/a.mp4' } }],
  ['a bigger size', (fetch) => createUpscale({ falKey: 'k', fetch }).status(id('u', 'a')), { video: { url: 'https://v3.fal.media/a.mp4' } }],
];

describe.each(ways)('%s', (_, read, good) => {
  it('is ready with its file', async () => {
    expect(await read(answers(DONE, [good]))).toMatchObject({ status: 'ready', url: 'https://v3.fal.media/a.mp4' });
    expect(await read(answers(DONE, [{}]))).toMatchObject({ status: 'failed' });
  });

  it('stopped by a content check, it failed, and they hear what to do about it', async () => {
    const out = await read(answers(DONE, [listed('The content could not be processed because it contained material flagged by a content checker.', 'content_policy_violation'), 422]));
    expect(out).toMatchObject({ status: 'failed', error: 'The safety check stopped that one. Say it another way.' });
  });

  it('broken down on their side, it failed', async () => {
    expect(await read(answers({ ...DONE, error: 'Request timed out', error_type: 'request_timeout' }, [good]))).toMatchObject({ status: 'failed', error: 'Request timed out' });
    expect(await read(answers(DONE, [listed('Internal server error', 'internal_server_error'), 500]))).toMatchObject({ status: 'failed' });
  });

  it('a bad moment on the line is not a failed job', async () => {
    await expect(read(answers(DONE, [{ detail: 'Bad gateway' }, 502]))).rejects.toThrow(/Bad gateway/);
    await expect(read(answers(DONE, [{ detail: 'Too many requests' }, 429]))).rejects.toThrow(/Too many/);
  });
});
