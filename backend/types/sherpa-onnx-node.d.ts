// Minimal typings for the sherpa-onnx-node addon, which ships no declarations.
// Only the offline-recognition and VAD surface the app uses is described; the
// field names match the native addon's camelCase config keys.
declare module "sherpa-onnx-node" {
  export interface OfflineTransducerConfig {
    encoder: string;
    decoder: string;
    joiner: string;
  }

  export interface Qwen3AsrConfig {
    convFrontend: string;
    encoder: string;
    decoder: string;
    /** Directory holding vocab.json / merges.txt / tokenizer_config.json. */
    tokenizer: string;
    maxNewTokens?: number;
  }

  export interface OfflineRecognizerConfig {
    featConfig?: { sampleRate?: number; featureDim?: number };
    modelConfig?: {
      transducer?: OfflineTransducerConfig;
      qwen3Asr?: Qwen3AsrConfig;
      tokens?: string;
      numThreads?: number;
      debug?: boolean;
      provider?: string;
    };
  }

  export interface OfflineRecognizerResult {
    text?: string;
    lang?: string;
    tokens?: string[];
  }

  export class OfflineStream {
    acceptWaveform(waveform: {
      samples: Float32Array;
      sampleRate: number;
    }): void;
  }

  export class OfflineRecognizer {
    constructor(config: OfflineRecognizerConfig);
    static createAsync(
      config: OfflineRecognizerConfig,
    ): Promise<OfflineRecognizer>;
    createStream(hotwords?: string): OfflineStream;
    decode(stream: OfflineStream): void;
    decodeAsync(stream: OfflineStream): Promise<OfflineRecognizerResult>;
    getResult(stream: OfflineStream): OfflineRecognizerResult;
  }

  export interface SileroVadConfig {
    model: string;
    threshold?: number;
    minSilenceDuration?: number;
    minSpeechDuration?: number;
    windowSize?: number;
    maxSpeechDuration?: number;
  }

  export interface VadConfig {
    sileroVad: SileroVadConfig;
    sampleRate?: number;
    numThreads?: number;
    debug?: boolean;
  }

  /** One detected speech run: `start` is a sample index into the fed audio. */
  export interface SpeechSegment {
    start: number;
    samples: Float32Array;
  }

  export class Vad {
    constructor(config: VadConfig, bufferSizeInSeconds: number);
    acceptWaveform(samples: Float32Array): void;
    isEmpty(): boolean;
    isDetected(): boolean;
    front(enableExternalBuffer?: boolean): SpeechSegment | null;
    pop(): void;
    clear(): void;
    reset(): void;
    flush(): void;
  }
}
