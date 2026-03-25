/**
 * Audio Resampler
 * Handles sample rate conversion between providers
 * OpenAI uses 24kHz, Gemini uses 16kHz input
 */

export class AudioResampler {
  /**
   * Resample PCM16 audio from 24kHz to 16kHz (for Gemini input)
   */
  static downsampleTo16k(audioBase64: string): string {
    return this.resample(audioBase64, 24000, 16000);
  }

  /**
   * Resample PCM16 audio from 16kHz to 24kHz (if needed)
   */
  static upsampleTo24k(audioBase64: string): string {
    return this.resample(audioBase64, 16000, 24000);
  }

  /**
   * Resample PCM16 audio using linear interpolation
   */
  static resample(inputBase64: string, fromRate: number, toRate: number): string {
    if (fromRate === toRate) return inputBase64;

    // Decode base64 to bytes
    const binaryString = atob(inputBase64);
    const inputBytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      inputBytes[i] = binaryString.charCodeAt(i);
    }

    // Convert to Int16 samples
    const inputSamples = new Int16Array(inputBytes.buffer);

    // Calculate output size
    const ratio = toRate / fromRate;
    const outputLength = Math.floor(inputSamples.length * ratio);
    const outputSamples = new Int16Array(outputLength);

    // Linear interpolation resampling
    for (let i = 0; i < outputLength; i++) {
      const srcIndex = i / ratio;
      const srcFloor = Math.floor(srcIndex);
      const srcCeil = Math.min(srcFloor + 1, inputSamples.length - 1);
      const fraction = srcIndex - srcFloor;

      outputSamples[i] = Math.round(
        inputSamples[srcFloor] * (1 - fraction) + inputSamples[srcCeil] * fraction
      );
    }

    // Convert back to base64
    const outputBytes = new Uint8Array(outputSamples.buffer);
    let binary = '';
    for (let i = 0; i < outputBytes.length; i++) {
      binary += String.fromCharCode(outputBytes[i]);
    }
    return btoa(binary);
  }
}
