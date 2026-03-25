/**
 * Widget Audio Processor Script
 * AudioWorklet for converting microphone audio to PCM16 format
 */

/**
 * Generate the audio processor worklet script
 * @returns {string} - AudioWorklet JavaScript code
 */
export function getAudioProcessorScript() {
  return `
class PCMProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(0);
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    if (input.length > 0) {
      const channelData = input[0];

      // Accumulate samples
      const newBuffer = new Float32Array(this.buffer.length + channelData.length);
      newBuffer.set(this.buffer);
      newBuffer.set(channelData, this.buffer.length);
      this.buffer = newBuffer;

      // Send chunks of ~20ms (480 samples at 24kHz)
      const chunkSize = 480;
      while (this.buffer.length >= chunkSize) {
        const chunk = this.buffer.slice(0, chunkSize);
        this.buffer = this.buffer.slice(chunkSize);

        // Convert Float32 to Int16 (PCM16)
        const pcm16 = new Int16Array(chunk.length);
        for (let i = 0; i < chunk.length; i++) {
          const s = Math.max(-1, Math.min(1, chunk[i]));
          pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
        }

        this.port.postMessage({
          type: 'audio',
          buffer: pcm16.buffer
        }, [pcm16.buffer]);
      }
    }

    return true;
  }
}

registerProcessor('pcm-processor', PCMProcessor);
`.trim();
}
