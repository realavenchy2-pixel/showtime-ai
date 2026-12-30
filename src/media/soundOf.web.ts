// The sound of a video, by itself: for somebody who only has their song in one. It's copied out just as it was written, a
// piece at a time, so nothing's lost and a phone never has to hold the whole video.

/** The sound of this video as a file of its own. Undefined when it has none. */
export async function soundOf(video: File): Promise<File | undefined> {
  const mb = await import('mediabunny');
  const input = new mb.Input({ source: new mb.BlobSource(video), formats: mb.ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    const codec = track && (await track.getCodec());
    if (!track || !codec) return undefined;
    const mp4 = new mb.Mp4OutputFormat({ fastStart: 'in-memory' });
    // Some cameras write plain sound, and that goes in a WAV.
    const wav = new mb.WavOutputFormat();
    const format = mp4.getSupportedAudioCodecs().includes(codec) ? mp4 : wav.getSupportedAudioCodecs().includes(codec) ? wav : undefined;
    const config = await track.getDecoderConfig();
    if (!format || !config) return undefined;
    const target = new mb.BufferTarget();
    const output = new mb.Output({ format, target });
    const sound = new mb.EncodedAudioPacketSource(codec);
    output.addAudioTrack(sound);
    try {
      await output.start();
      const first = await track.getFirstTimestamp();
      let n = 0;
      for await (const packet of new mb.EncodedPacketSink(track).packets()) {
        await sound.add(packet.clone({ timestamp: Math.max(0, packet.timestamp - first) }), n++ === 0 ? { decoderConfig: config } : undefined);
      }
      sound.close();
      if (!n) throw new Error('It never says anything.');
      await output.finalize();
    } catch (err) {
      await output.cancel().catch(() => undefined);
      throw err;
    }
    if (!target.buffer) return undefined;
    const [type, extension] = format === mp4 ? ['audio/mp4', 'm4a'] : ['audio/wav', 'wav'];
    return new File([target.buffer], `${video.name.replace(/\.[a-z0-9]+$/i, '')}.${extension}`, { type });
  } finally {
    input.dispose();
  }
}
