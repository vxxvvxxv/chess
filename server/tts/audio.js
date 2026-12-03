/** Unknown-length marker for a WAV that is streamed while it is synthesized. */
export const WAV_STREAMING_SIZE = 0xffffffff;

/** 44-byte PCM16 mono WAV header. `dataBytes` defaults to "unknown" (stream). */
export const wavHeader = (sampleRate, dataBytes = WAV_STREAMING_SIZE) => {
  const header = Buffer.alloc(44);
  const riffSize =
    dataBytes === WAV_STREAMING_SIZE ? WAV_STREAMING_SIZE : dataBytes + 36;
  header.write("RIFF", 0);
  header.writeUInt32LE(riffSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // fmt chunk size
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36);
  header.writeUInt32LE(dataBytes, 40);
  return header;
};

/** Float32 samples in [-1, 1] → little-endian PCM16. */
export const float32ToPcm16 = (samples) => {
  const buffer = Buffer.alloc(samples.length * 2);
  for (let index = 0; index < samples.length; index += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[index]));
    buffer.writeInt16LE(Math.round(clamped * 32767), index * 2);
  }
  return buffer;
};

/** Replace the "unknown" sizes of a streamed WAV with the real ones (for the cache). */
export const finalizeStreamedWav = (buffer) => {
  if (buffer.length < 44 || buffer.toString("ascii", 0, 4) !== "RIFF") {
    return buffer;
  }
  const fixed = Buffer.from(buffer);
  fixed.writeUInt32LE(fixed.length - 8, 4);
  fixed.writeUInt32LE(fixed.length - 44, 40);
  return fixed;
};
