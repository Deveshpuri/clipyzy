/**
 * `@apescoding/ffmpeg-kit-react-native` is a fork of the archived
 * `ffmpeg-kit-react-native` and ships its `src/index.d.ts` as a single
 * `declare module 'ffmpeg-kit-react-native' { ... }` block — the ambient
 * module name was never updated to match the new npm package name. Because
 * of that mismatch, TypeScript can't use it as the type root when resolving
 * `import ... from '@apescoding/ffmpeg-kit-react-native'` (confirmed via
 * `tsc --noEmit`: "File ... is not a module").
 *
 * This shim declares only the subset of the runtime API this app actually
 * calls (see `src/services/videoProcessor.ts`), typed against the real
 * package's `src/index.d.ts` shape.
 */
declare module '@apescoding/ffmpeg-kit-react-native' {
  export class Statistics {
    getSessionId(): number;
    getVideoFrameNumber(): number;
    getVideoFps(): number;
    getVideoQuality(): number;
    getSize(): number;
    getTime(): number;
    getBitrate(): number;
    getSpeed(): number;
  }

  export type StatisticsCallback = (statistics: Statistics) => void;
  export type LogCallback = (log: { getMessage(): string; getLevel(): number }) => void;

  export class ReturnCode {
    static readonly SUCCESS: number;
    static readonly CANCEL: number;
    static isSuccess(returnCode: ReturnCode): boolean;
    static isCancel(returnCode: ReturnCode): boolean;
    getValue(): number;
    isValueSuccess(): boolean;
    isValueError(): boolean;
    isValueCancel(): boolean;
  }

  export enum SessionState {
    CREATED = 0,
    RUNNING = 1,
    FAILED = 2,
    COMPLETED = 3,
  }

  export class FFmpegSession {
    getSessionId(): number;
    getCommand(): string;
    getArguments(): Array<string>;
    getState(): Promise<SessionState>;
    getReturnCode(): Promise<ReturnCode>;
    getFailStackTrace(): Promise<string>;
    getOutput(): Promise<string>;
    getAllLogsAsString(waitTimeout?: number): Promise<string>;
    getLogsAsString(): Promise<string>;
    cancel(): Promise<void>;
  }

  export type FFmpegSessionCompleteCallback = (session: FFmpegSession) => void;

  export class FFmpegKit {
    static execute(command: string): Promise<FFmpegSession>;
    static executeAsync(
      command: string,
      completeCallback?: FFmpegSessionCompleteCallback,
      logCallback?: LogCallback,
      statisticsCallback?: StatisticsCallback
    ): Promise<FFmpegSession>;
    static executeWithArguments(commandArguments: string[]): Promise<FFmpegSession>;
    static executeWithArgumentsAsync(
      commandArguments: string[],
      completeCallback?: FFmpegSessionCompleteCallback,
      logCallback?: LogCallback,
      statisticsCallback?: StatisticsCallback
    ): Promise<FFmpegSession>;
    static cancel(sessionId?: number): Promise<void>;
    static listSessions(): Promise<FFmpegSession[]>;
  }

  export class StreamInformation {
    getType(): string | undefined;
    getCodec(): string | undefined;
    getWidth(): number | undefined;
    getHeight(): number | undefined;
    getAverageFrameRate(): string | undefined;
  }

  export class MediaInformation {
    getDuration(): string | undefined;
    getFormat(): string | undefined;
    getSize(): string | undefined;
    getBitrate(): string | undefined;
    getStreams(): StreamInformation[] | undefined;
  }

  export class MediaInformationSession {
    getSessionId(): number;
    getReturnCode(): Promise<ReturnCode>;
    getMediaInformation(): MediaInformation | undefined;
  }

  export class FFprobeKit {
    static getMediaInformation(path: string, waitTimeout?: number): Promise<MediaInformationSession>;
  }
}
