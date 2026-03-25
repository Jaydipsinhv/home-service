/**
 * Audio processing utilities for Cloudflare Workers
 * Handles PCM16 audio for web calls
 */

export class AudioProcessor {
  /**
   * Check if a PCM16 packet is silent
   */
  static isPCM16PacketSilent(packetData: string, silenceThreshold: number = 100): boolean {
    if (!packetData) return true;

    const binaryString = atob(packetData);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    // PCM16 is 16-bit samples (2 bytes each)
    const samples = new Int16Array(bytes.buffer);
    let maxAmplitude = 0;

    for (let i = 0; i < samples.length; i++) {
      const amplitude = Math.abs(samples[i]);
      if (amplitude > maxAmplitude) {
        maxAmplitude = amplitude;
      }
    }

    return maxAmplitude < silenceThreshold;
  }

  /**
   * Concatenate PCM16 audio packets into a single buffer
   */
  static concatenatePCM16Packets(packets: any[], skipSilence: boolean = false): Uint8Array {
    const audioBuffers: Uint8Array[] = [];

    for (const packet of packets) {
      if (packet.data) {
        if (skipSilence && this.isPCM16PacketSilent(packet.data)) {
          continue;
        }

        const binaryString = atob(packet.data);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        audioBuffers.push(bytes);
      }
    }

    const totalLength = audioBuffers.reduce((sum, buf) => sum + buf.length, 0);
    const concatenated = new Uint8Array(totalLength);

    let offset = 0;
    for (const buffer of audioBuffers) {
      concatenated.set(buffer, offset);
      offset += buffer.length;
    }

    return concatenated;
  }

  /**
   * Create a WAV file from PCM16 data
   */
  static createWavFromPCM16(pcm16Data: Uint8Array, sampleRate: number = 24000): Uint8Array {
    const numChannels = 1;
    const bitsPerSample = 16;
    const bytesPerSample = bitsPerSample / 8;
    const blockAlign = numChannels * bytesPerSample;
    const byteRate = sampleRate * blockAlign;

    const wavHeader = new ArrayBuffer(44);
    const view = new DataView(wavHeader);

    // RIFF header
    view.setUint32(0, 0x52494646, false); // "RIFF"
    view.setUint32(4, 36 + pcm16Data.length, true); // File size - 8
    view.setUint32(8, 0x57415645, false); // "WAVE"

    // fmt chunk
    view.setUint32(12, 0x666d7420, false); // "fmt "
    view.setUint32(16, 16, true); // Chunk size
    view.setUint16(20, 1, true); // Audio format: 1 = PCM
    view.setUint16(22, numChannels, true); // Number of channels
    view.setUint32(24, sampleRate, true); // Sample rate
    view.setUint32(28, byteRate, true); // Byte rate
    view.setUint16(32, blockAlign, true); // Block align
    view.setUint16(34, bitsPerSample, true); // Bits per sample

    // data chunk
    view.setUint32(36, 0x64617461, false); // "data"
    view.setUint32(40, pcm16Data.length, true); // Data size

    const wavFile = new Uint8Array(44 + pcm16Data.length);
    wavFile.set(new Uint8Array(wavHeader), 0);
    wavFile.set(pcm16Data, 44);

    return wavFile;
  }

  /**
   * Create audio file from PCM16 packets
   */
  static async createPCM16AudioFile(conversationPackets: any[], format: string = 'wav', sampleRate: number = 24000): Promise<Uint8Array> {
    const sortedPackets = conversationPackets.sort((a, b) => a.sequence - b.sequence);
    const pcm16Data = this.concatenatePCM16Packets(sortedPackets, true);

    if (format === 'wav') {
      return this.createWavFromPCM16(pcm16Data, sampleRate);
    } else if (format === 'raw') {
      return pcm16Data;
    } else {
      throw new Error(`Unsupported format: ${format}. Use 'wav' or 'raw'`);
    }
  }

  /**
   * Create separate audio files for user and AI
   */
  static async createSeparateAudioFiles(conversationPackets: any[], sampleRate: number = 24000): Promise<any> {
    const userPackets = conversationPackets.filter(p => p.type === 'user');
    const aiPackets = conversationPackets.filter(p => p.type === 'ai');

    const userAudio = userPackets.length > 0
      ? await this.createPCM16AudioFile(userPackets, 'wav', sampleRate)
      : null;
    const aiAudio = aiPackets.length > 0
      ? await this.createPCM16AudioFile(aiPackets, 'wav', sampleRate)
      : null;
    const combined = conversationPackets.length > 0
      ? await this.createPCM16AudioFile(conversationPackets, 'wav', sampleRate)
      : null;

    return { user: userAudio, ai: aiAudio, combined };
  }

  /**
   * Estimate audio duration from packet count
   */
  static estimateDuration(packetCount: number, packetDurationMs: number = 20): number {
    return (packetCount * packetDurationMs) / 1000;
  }
}

